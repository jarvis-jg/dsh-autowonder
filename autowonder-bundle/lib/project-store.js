/**
 * Project store (WI-2026-0014): a projects.json registry (repo / prodBranch / preview commands),
 * per-ticket workspace copies (`tickets/<id>/code/`) and the preview server lifecycle.
 *
 * Patterns mirror ticket-store: ERR_* style errors, withLock serialization, atomicWrite durability.
 * One-way dependency: project-store → ticket-store (ticket-store never imports project-store, so
 * initTicket can stay free of project knowledge — §2.1 of the design).
 */
import { execFile, spawn } from 'node:child_process'
import { readFile, mkdir, rm, appendFile, open } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import net from 'node:net'
import { withLock, atomicWrite, nowLocal, readTicket, serializeFrontmatter, FM_ORDER } from './ticket-store.js'

/* ───────────────────────── shared helpers ───────────────────────── */

const WID_RE = /^WI-\d{4}-\d{3,}$/
const ticketDir = (ws, id) => {
  if (!WID_RE.test(id)) throw new Error(`ERR_BAD_TICKET_ID: 工单 ID 不合法：${id}（应为 WI-YYYY-NNNN）`)
  return join(ws, 'tickets', id)
}

/** Remote repo forms: http(s)/ssh/file URLs or scp-like git@host:path. Registration skips local checks for these (V3). */
const REMOTE_RE = /^(https?|ssh|file):\/\//i
const isRemoteRepo = (repo) => REMOTE_RE.test(repo) || repo.startsWith('git@')

/** Exported so tests can inject a mock via prepareWorkspace(…, { deps: { gitRun } }) (DEF-2). */
export function gitRun(cwd, args, timeout = 30000) {
  return new Promise((res) => {
    execFile('git', args, { cwd, timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      res({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Is `p` a usable git work tree (clone source)? Bare repos answer 'false' and are rejected too —
 * a project repo must be clonable as a working tree.
 */
export async function isGitWorkTree(p) {
  const r = await gitRun(p, ['rev-parse', '--is-inside-work-tree'], 10000)
  return r.code === 0 && r.stdout.trim() === 'true'
}

/** Does `branch` exist in `p`, locally or as origin/<branch>? */
export async function branchExists(p, branch) {
  for (const ref of [`${branch}^{commit}`, `origin/${branch}^{commit}`]) {
    const r = await gitRun(p, ['rev-parse', '--verify', '--quiet', ref], 10000)
    if (r.code === 0) return true
  }
  return false
}

/* ───────────────────────── registry CRUD ───────────────────────── */

export const PROJECT_ID_RE = /^[a-z][a-z0-9-]{0,31}$/
const projectsFile = (ws) => join(ws, 'projects.json')
const PREVIEW_KEYS = ['install', 'build', 'test', 'start', 'health']
/**
 * R-3 (WI-2026-0015): upper bound for preview.readyTimeout. verify's own git/test timeout is 180s and
 * does not cover the preview gate probe, so an unbounded readyTimeout would let verify be legally
 * held hostage by a pathological config — the gate probe deadline is clamped to the same bound.
 */
export const PREVIEW_READY_TIMEOUT_MAX = 180_000

async function readProjectsRaw(ws) {
  const f = projectsFile(ws)
  if (!existsSync(f)) return []
  let arr
  try { arr = JSON.parse(await readFile(f, 'utf8')) } catch (e) {
    throw new Error(`ERR_PROJECTS_CORRUPT: projects.json 解析失败：${e.message}（请人工修复后再写，避免静默清空数据）`)
  }
  if (!Array.isArray(arr)) throw new Error('ERR_PROJECTS_CORRUPT: projects.json 顶层应为数组')
  return arr
}

export async function listProjects(ws) {
  return readProjectsRaw(ws)
}

/** Not-found → null (never throws), so callers can branch on absence. */
export async function readProject(ws, id) {
  const arr = await readProjectsRaw(ws)
  return arr.find((p) => p && p.id === id) || null
}

/**
 * Normalize + validate a project input. Throws ERR_* on invalid input; never writes to disk.
 * Remote-URL repos skip local checks and carry a warning — validation is deferred to prepare (V3).
 */
export async function validateProject(ws, input) {
  const src = input && typeof input === 'object' ? input : {}
  const missing = []
  for (const k of ['id', 'name', 'repo', 'prodBranch']) {
    if (!src[k] || !String(src[k]).trim()) missing.push(k)
  }
  if (missing.length) throw new Error(`ERR_MISSING_FIELD: 项目缺少必填项：${missing.join('、')}`)
  const id = String(src.id).trim()
  if (!PROJECT_ID_RE.test(id)) throw new Error(`ERR_BAD_PROJECT_ID: 项目 id 不合法：${id}（应为 ^[a-z][a-z0-9-]{0,31}$）`)
  const name = String(src.name).trim()
  if (name.length > 80) throw new Error(`ERR_MISSING_FIELD: name 超长（≤80 字）`)
  const prodBranch = String(src.prodBranch).trim()

  const warnings = []
  const repoRaw = String(src.repo).trim()
  const repo = isRemoteRepo(repoRaw) ? repoRaw : resolve(repoRaw)
  if (isRemoteRepo(repoRaw)) {
    warnings.push('远程仓库留待 prepare 验证（注册不校验 repo 与分支，V3：不碰凭据）')
  } else {
    if (!existsSync(repo)) throw new Error(`ERR_PROJECT_REPO_MISSING: 仓库路径不存在：${repo}`)
    if (!(await isGitWorkTree(repo))) throw new Error(`ERR_NOT_GIT_REPO: 不是 git 工作树（bare 或普通目录）：${repo}`)
    if (!(await branchExists(repo, prodBranch))) throw new Error(`ERR_BRANCH_MISSING: 生产分支不存在（本地与 origin 均无）：${prodBranch}`)
  }

  const rawPreview = src.preview && typeof src.preview === 'object' ? src.preview : {}
  const num = (v, label) => {
    if (v == null || v === '') return null
    const n = Number(v)
    if (!Number.isInteger(n) || n < 0) throw new Error(`ERR_BAD_PREVIEW_CONFIG: preview.${label} 必须是 ≥0 的整数（收到 ${JSON.stringify(v)}）`)
    return n
  }
  const preview = {
    port: num(rawPreview.port, 'port') ?? 0,
    readyTimeout: num(rawPreview.readyTimeout, 'readyTimeout') ?? 30000,
  }
  if (preview.readyTimeout > PREVIEW_READY_TIMEOUT_MAX) {
    throw new Error(`ERR_BAD_PREVIEW_CONFIG: preview.readyTimeout 超上界：${preview.readyTimeout}ms > ${PREVIEW_READY_TIMEOUT_MAX}ms（180s）。`
      + `上界理由：verify 总超时 TIMEOUT=180s 不覆盖 preview_gate 健康探测，更大的值会让 gate 探测合法拖住 verify；`
      + `gate 侧已同步把探测 deadline 钳制到该上界（收到 ${preview.readyTimeout}）`)
  }
  for (const k of PREVIEW_KEYS) {
    const v = rawPreview[k] == null ? '' : String(rawPreview[k])
    if (v.length > 500) throw new Error(`ERR_BAD_PREVIEW_CONFIG: preview.${k} 超长（≤500 字符）`)
    preview[k] = v
  }

  const project = { id, name, repo, prodBranch, preview, warnings }
  return project
}

/** Upsert by id (same id → updated, createdAt kept). Serialized per workspace; atomic on disk. */
export async function saveProject(ws, project) {
  return withLock(`projects:${ws}`, async () => {
    const arr = await readProjectsRaw(ws)
    const clean = { ...project }
    delete clean.warnings // caller-facing only; never persisted
    const ts = nowLocal()
    const idx = arr.findIndex((p) => p && p.id === clean.id)
    if (idx >= 0) {
      clean.createdAt = arr[idx].createdAt || ts
      arr[idx] = clean
    } else {
      clean.createdAt = ts
      arr.push(clean)
    }
    clean.updatedAt = ts
    await atomicWrite(projectsFile(ws), `${JSON.stringify(arr, null, 2)}\n`)
    return { action: idx >= 0 ? 'updated' : 'created', project: clean, total: arr.length }
  })
}

export async function deleteProject(ws, id) {
  return withLock(`projects:${ws}`, async () => {
    const arr = await readProjectsRaw(ws)
    const idx = arr.findIndex((p) => p && p.id === id)
    if (idx < 0) throw new Error(`ERR_UNKNOWN_PROJECT: 项目不存在：${id}（先看板「项目」页注册）`)
    arr.splice(idx, 1)
    await atomicWrite(projectsFile(ws), `${JSON.stringify(arr, null, 2)}\n`)
    return { action: 'deleted', id, total: arr.length }
  })
}

/* ───────────────────────── per-ticket workspace copy ───────────────────────── */

const tail = (s, n = 400) => (String(s || '').length > n ? String(s).slice(-n) : String(s || ''))

/** Compare repo URLs/paths modulo trailing slashes and a trailing .git. */
const normRepo = (u) => {
  const s = String(u || '').trim().replace(/\/+$/, '')
  const noGit = s.replace(/\.git$/, '')
  return isRemoteRepo(noGit) ? noGit : resolve(noGit)
}

const errPrepare = (msg) => new Error(`ERR_PREPARE_FAILED: ${msg}（可安全重试；远程 clone 失败时 stderr 尾部如下）\n`)

/**
 * Idempotently materialize a ticket's working copy at tickets/<id>/code/:
 *  - fresh: clone (local `--local`, URL as-is) → branch `aw/<id>` at origin/<prodBranch> → frontmatter
 *    (a local `--local` clone that dies with EXDEV / "Invalid cross-device link" — source and target on
 *    different volumes — retries once as a plain clone; DEF-2)
 *  - existing valid code/ → reused:true with zero writes (dev's uncommitted work is preserved, A-2)
 *  - existing invalid code/ → ERR_CODE_ROOT_MISMATCH unless force:true (then rebuild)
 * Half-way clone/branch failures clean up the newly created code/ (V4).
 */
export async function prepareWorkspace(ws, ticketId, { project: projectArg, force, deps } = {}) {
  const gr = deps?.gitRun ?? gitRun
  const dir = ticketDir(ws, ticketId)
  const t = await readTicket(ws, ticketId)
  if (!t) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${ticketId}（先用 ticket_board 看可用工单）`)
  const projectId = projectArg || t.fm.project
  if (!projectId) throw new Error(`ERR_UNKNOWN_PROJECT: 未指定项目（开票时选择项目，或 prepare 传 options.project）`)
  const project = await readProject(ws, projectId)
  if (!project) throw new Error(`ERR_UNKNOWN_PROJECT: 项目不存在：${projectId}（可能已被删除——先重新注册或改用工单的其他项目，DR-7）`)
  const repo = project.repo
  const prodBranch = project.prodBranch
  const codeRoot = join(ws, 'tickets', ticketId, 'code')
  const branch = `aw/${ticketId}`

  // Step 3 — source repo sanity (local form only; remote URLs are validated by cloning itself).
  if (!isRemoteRepo(repo)) {
    if (!existsSync(repo)) throw new Error(`ERR_PROJECT_REPO_MISSING: 仓库路径不存在：${repo}`)
    if (!(await isGitWorkTree(repo))) throw new Error(`ERR_NOT_GIT_REPO: 不是 git 工作树（bare 或普通目录）：${repo}`)
    if (!(await branchExists(repo, prodBranch))) throw new Error(`ERR_BRANCH_MISSING: 生产分支不存在（本地与 origin 均无）：${prodBranch}`)
  }

  // Step 4 — reuse path: a valid existing code/ is returned untouched (idempotent exit).
  if (existsSync(codeRoot)) {
    const reasons = []
    if (!(await isGitWorkTree(codeRoot))) reasons.push('code/ 不是 git 工作树')
    else {
      const origin = await gitRun(codeRoot, ['remote', 'get-url', 'origin'], 10000)
      if (origin.code !== 0 || normRepo(origin.stdout) !== normRepo(repo)) reasons.push(`origin (${origin.stdout.trim() || '无'}) 与项目 repo (${repo}) 不一致`)
      const br = await gitRun(codeRoot, ['rev-parse', '--verify', '--quiet', `${branch}^{commit}`], 10000)
      if (br.code !== 0) reasons.push(`分支 ${branch} 缺失`)
    }
    if (reasons.length === 0) {
      const st = await gitRun(codeRoot, ['status', '--porcelain'], 10000)
      const dirty = st.stdout.trim() !== ''
      const baseCommit = t.fm.base_commit
        || (await gitRun(codeRoot, ['rev-parse', `origin/${prodBranch}^{commit}`], 10000)).stdout.trim()
      const out = { id: ticketId, project: projectId, repo, codeRoot, branch, baseCommit, reused: true }
      if (dirty) { out.dirty = true; out.detail = `code/ 有未提交改动，未做任何写操作；如需重建用 force:true` }
      return out
    }
    if (force !== true) {
      throw new Error(`ERR_CODE_ROOT_MISMATCH: tickets/${ticketId}/code/ 已存在但无效：${reasons.join('；')}。`
        + `为防误删未提交代码不会自动重建；确认后传 force:true（options.force）重建`)
    }
    await rm(codeRoot, { recursive: true, force: true })
  }

  // Steps 4b–5 — fresh clone + branch. Any failure cleans up the directory we just created.
  const createdHere = true
  let exdevFallback = false
  let exdevReason = ''
  const cleanup = async (stderr) => {
    await rm(codeRoot, { recursive: true, force: true }).catch(() => {})
    throw errPrepare(`${stderr}`)
  }
  let clone = isRemoteRepo(repo)
    ? await gr(ws, ['clone', repo, codeRoot], 180000)
    : await gr(ws, ['clone', '--local', repo, codeRoot], 180000)
  if (clone.code !== 0 && !isRemoteRepo(repo) && /EXDEV|Invalid cross-device link/i.test(clone.stderr)) {
    // DEF-2: --local hardlinks cannot cross filesystems; fall back to a plain clone (slower, always works).
    exdevFallback = true
    exdevReason = tail(clone.stderr)
    console.warn(`[prepareWorkspace] 本地 clone 跨设备失败（EXDEV），回退为普通 clone 重试：${repo} → ${codeRoot}`)
    clone = await gr(ws, ['clone', repo, codeRoot], 180000)
  }
  if (clone.code !== 0) {
    if (exdevFallback) {
      // n5 (WI-2026-0015): a failed --local attempt may leave a non-empty half-directory, so the
      // retry can die with "already exists and is not an empty directory" — report the cross-volume
      // fallback and the ORIGINAL reason, never the misleading directory symptom.
      await rm(codeRoot, { recursive: true, force: true }).catch(() => {})
      throw new Error(`ERR_PREPARE_FAILED: 跨卷 clone 回退也失败：原始原因 ${exdevReason}；回退重试 stderr 尾部：${tail(clone.stderr)}（可安全重试）\n`)
    }
    await cleanup(tail(clone.stderr))
  }
  const base = await gr(codeRoot, ['rev-parse', `origin/${prodBranch}^{commit}`], 30000)
  if (base.code !== 0) await cleanup(`取基点 origin/${prodBranch} 失败：${tail(base.stderr)}`)
  const co = await gr(codeRoot, ['checkout', '-B', branch, base.stdout.trim()], 30000)
  if (co.code !== 0) await cleanup(`建分支 ${branch} 失败：${tail(co.stderr)}`)

  // Step 6 — frontmatter bookkeeping (project id only; preview config stays in projects.json).
  try {
    await withLock(dir, async () => {
      const cur = await readTicket(ws, ticketId)
      if (!cur) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${ticketId}`)
      const fm = { ...cur.fm, project: projectId, base_commit: base.stdout.trim(), branch, code_root: codeRoot }
      await atomicWrite(join(dir, 'TICKET.md'), serializeFrontmatter(fm, FM_ORDER, cur.body))
    })
  } catch (e) {
    if (createdHere) await rm(codeRoot, { recursive: true, force: true }).catch(() => {})
    throw e
  }

  return {
    id: ticketId, project: projectId, repo, codeRoot, branch, baseCommit: base.stdout.trim(), reused: false,
    ...(exdevFallback ? { crossVolumeFallback: true, detail: '本地 clone 因跨设备硬链接失败（EXDEV），已回退为普通 clone 重试成功' } : {}),
  }
}

/* ───────────────────────── preview lifecycle ───────────────────────── */

const evidenceDir = (ws, ticketId) => join(ticketDir(ws, ticketId), 'evidence')
const pidFileOf = (ws, ticketId) => join(evidenceDir(ws, ticketId), 'preview.pid')
const logFileOf = (ws, ticketId) => join(evidenceDir(ws, ticketId), 'preview-server.log')
const isUrlHealth = (h) => /^https?:\/\//.test(String(h || ''))

const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const groupAlive = (pid) => { try { process.kill(-pid, 0); return true } catch { return false } }

/**
 * m3 (WI-2026-0015): when did `pid` actually start? `ps -o lstart=` (POSIX-only, DR-1) answers in the
 * local wall clock ("Sat Dec 26 19:51:38 2026"); null when the pid is gone or ps is unavailable.
 * Injectable via deps.processStart so tests can force a mismatch without a real pid-recycle window.
 */
function processStart(pid) {
  return new Promise((res) => {
    execFile('ps', ['-p', String(pid), '-o', 'lstart='], { timeout: 5000 }, (err, stdout) => {
      res(err ? null : (String(stdout || '').trim() || null))
    })
  })
}

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 }
const START_TIME_TOLERANCE_MS = 3000 // ps lstart has 1s granularity; the record is written at spawn

/** Parse ps lstart's local wall time → epoch ms; null when it does not match the expected shape. */
function parseLstart(s) {
  const m = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/.exec(String(s || '').trim())
  const month = m && MONTHS[m[1]]
  if (month == null) return null
  return new Date(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])).getTime()
}

/**
 * Does the live process behind `pid` match the pid file's recorded startedAt? A recycled pid
 * (machine reboot + stale preview.pid) must never be killed or reused as "our" preview. A mismatch
 * beyond the tolerance marks the pid stale; when either side is unverifiable (dead process, legacy
 * pid file without startedAt, ps unavailable) the check abstains and legacy behavior applies.
 */
async function pidMatchesStart(pid, startedAt, psStart = processStart) {
  const raw = await psStart(pid)
  if (!raw || !startedAt) return true
  const real = parseLstart(raw)
  const recorded = Date.parse(startedAt)
  if (real == null || !Number.isFinite(recorded)) return true
  return Math.abs(real - recorded) <= START_TIME_TOLERANCE_MS
}

async function readPidState(ws, ticketId) {
  const f = pidFileOf(ws, ticketId)
  if (!existsSync(f)) return null
  try { return JSON.parse(await readFile(f, 'utf8')) } catch { return { corrupt: true } }
}

/** Is `port` free right now? (listen probe; TOCTOU window is milliseconds — DR-4) */
function probePortFree(port) {
  return new Promise((res) => {
    const srv = net.createServer()
    srv.once('error', () => res(false))
    srv.listen({ port, host: '127.0.0.1' }, () => srv.close(() => res(true)))
  })
}

/** Ask the OS for a free port (listen(0)) — used when no explicit port is configured. */
function pickFreePort() {
  return new Promise((res, rej) => {
    const srv = net.createServer()
    srv.once('error', rej)
    srv.listen({ port: 0, host: '127.0.0.1' }, () => {
      const port = srv.address().port
      srv.close(() => res(port))
    })
  })
}

function runSh(cmd, cwd, timeout = 10000) {
  return new Promise((res) => {
    execFile('sh', ['-c', cmd], { cwd, timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      res({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}

/** One health probe: URL form → 2xx; command form → exit 0. 3s per-probe timeout (§7.3). */
async function probeHealth(health, url, cwd) {
  if (isUrlHealth(health)) {
    const ac = new AbortController()
    const timer = setTimeout(() => ac.abort(), 3000)
    try {
      const res = await fetch(url, { signal: ac.signal })
      return res.ok
    } catch { return false } finally { clearTimeout(timer) }
  }
  const r = await runSh(health, cwd, 10000)
  return r.code === 0
}

/** Poll health every 500 ms until ready, deadline, or early process death. */
async function waitHealthy(health, url, cwd, pid, readyTimeout) {
  const deadline = Date.now() + readyTimeout
  while (Date.now() < deadline) {
    if (!alive(pid)) return { ok: false, dead: true }
    if (await probeHealth(health, url, cwd)) return { ok: true }
    await sleep(500)
  }
  return { ok: false }
}

/**
 * Health probe for external callers (verifier preview_gate, DEF-1): poll `probeHealth` every 500 ms
 * until it succeeds or the deadline passes. Unlike waitHealthy there is no pid dead-check — a reused
 * instance may have a dead leader while surviving group members still serve (m2).
 */
export async function probeHealthUntil(health, url, cwd, readyTimeout) {
  const deadline = Date.now() + (Number(readyTimeout) > 0 ? Number(readyTimeout) : 30000)
  for (;;) {
    if (await probeHealth(health, url, cwd)) return { ok: true }
    if (Date.now() >= deadline) return { ok: false }
    await sleep(500)
  }
}

/**
 * Start the ticket's preview server (project.preview.start):
 *  - picks a port (explicit → ERR_PORT_IN_USE if occupied; 0 → OS-assigned), injects AW_PORT+PORT (A-4)
 *  - spawns `sh -c <start>` detached so the process becomes a group leader → kill(-pid) fells the tree
 *  - appends a `=== start` separator + server output to evidence/preview-server.log (V16)
 *  - writes evidence/preview.pid and polls the health check (URL or command form)
 * An alive pid file short-circuits to `reused:true` (never a second instance, V7). The check covers
 * the whole process group (m2): a dead leader with surviving members (e.g. `a & b` start commands)
 * still counts as running instead of double-starting; previewStop fells such a group as usual.
 */
/**
 * Start the ticket's preview server, serialized per ticket (m4, WI-2026-0015): concurrent starts
 * queue on an in-process lock (the ticket-store withLock promise chain) so exactly one of them
 * spawns — the loser observes the fresh pid file and reuses instead of double-starting.
 */
export async function previewStart(ws, ticketId, opts = {}) {
  return withLock(`preview:${ws}:${ticketId}`, () => previewStartOnce(ws, ticketId, opts))
}

async function previewStartOnce(ws, ticketId, { port: portOpt, readyTimeout: rtOpt, deps } = {}) {
  const dir = ticketDir(ws, ticketId)
  const t = await readTicket(ws, ticketId)
  if (!t) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${ticketId}（先用 ticket_board 看可用工单）`)
  const projectId = t.fm.project
  if (!projectId) throw new Error(`ERR_UNKNOWN_PROJECT: 工单 ${ticketId} 未关联项目（先 prepare 或开票时选项目）`)
  const project = await readProject(ws, projectId)
  if (!project) throw new Error(`ERR_UNKNOWN_PROJECT: 项目不存在：${projectId}（可能已被删除，DR-7）`)
  const preview = project.preview || {}
  const startCmd = preview.start || ''
  if (!startCmd) throw new Error(`ERR_PREVIEW_NO_START: 项目 ${projectId} 未配置 start 命令，无法起预览`)

  let staleNote = '' // m3: set when a recorded pid turned out to be recycled (never reused, never killed)

  // Reuse: pid file present and process alive → current state, zero new processes.
  const prev = await readPidState(ws, ticketId)
  if (prev && !prev.corrupt && Number.isInteger(Number(prev.pid)) && (alive(Number(prev.pid)) || groupAlive(Number(prev.pid)))) {
    if (await pidMatchesStart(Number(prev.pid), prev.startedAt, deps?.processStart)) {
      const st = { id: ticketId, project: projectId, running: true, reused: true, pid: Number(prev.pid), port: Number(prev.port), startedAt: prev.startedAt, log: 'evidence/preview-server.log' }
      if (isUrlHealth(preview.health)) st.url = String(preview.health).replace(/\{port\}/g, String(st.port))
      return st
    }
    // m3: the recorded pid no longer describes our process (recycled by the OS) — never reuse it.
    staleNote = `检测到陈旧 PID：pid 文件记录 startedAt=${prev.startedAt} 与实际进程启动时间不符（pid 疑似被系统复用），不复用，已清 pid 文件并新起实例`
    await rm(pidFileOf(ws, ticketId), { force: true }).catch(() => {})
  }

  // Port: explicit option > project config > auto.
  let port = portOpt != null ? Number(portOpt) : Number(preview.port ?? 0)
  if (!Number.isInteger(port) || port < 0) throw new Error(`ERR_BAD_PREVIEW_CONFIG: port 必须是 ≥0 的整数（收到 ${JSON.stringify(portOpt ?? preview.port)}）`)
  if (port > 0) {
    if (!(await probePortFree(port))) throw new Error(`ERR_PORT_IN_USE: 端口 ${port} 已被占用（换一个端口或配置 port:0 自动分配）`)
  } else {
    port = await pickFreePort()
  }

  const readyTimeout = rtOpt != null ? Number(rtOpt) : (Number(preview.readyTimeout) || 30000)
  const codeRoot = join(ws, 'tickets', ticketId, 'code')
  const cwd = existsSync(codeRoot) ? codeRoot : project.repo // A-6: fallback lets old-flow previews run unprepared
  const health = String(preview.health || '')
  const ts = nowLocal()

  const logPath = logFileOf(ws, ticketId)
  await mkdir(join(logPath, '..'), { recursive: true })
  await appendFile(logPath, `\n=== start ${ts} pid=pending port=${port} cmd=${startCmd} ===\n`)
  const fh = await open(logPath, 'a')
  let child
  try {
    // Windows (not implemented/tested this round, DR-1 TODO): spawn with windowsHide:true and kill
    // via execFile('taskkill', ['/PID', String(pid), '/T', '/F']).
    child = spawn('sh', ['-c', startCmd], {
      cwd,
      detached: true, // ★ new process group on POSIX: child.pid is the group leader
      stdio: ['ignore', fh.fd, fh.fd],
      env: { ...process.env, AW_PORT: String(port), PORT: String(port) },
    })
  } finally {
    await fh.close().catch(() => {})
  }
  child.on('error', () => { /* spawn races are surfaced by the health poll instead */ })
  child.unref()
  if (!child.pid) throw new Error(`ERR_PREVIEW_NO_START: 预览进程启动失败（cmd=${startCmd}）`)
  const pid = child.pid
  await atomicWrite(pidFileOf(ws, ticketId), `${JSON.stringify({ pid, port, startedAt: ts, cmd: startCmd, project: projectId }, null, 2)}\n`)

  const state = { id: ticketId, project: projectId, running: true, pid, port, startedAt: ts, log: 'evidence/preview-server.log' }
  if (isUrlHealth(health)) state.url = health.replace(/\{port\}/g, String(port))
  if (staleNote) state.detail = staleNote
  if (!health) { state.detail = state.detail ? `${state.detail}；未配置 health，未探测健康` : '未配置 health，未探测健康'; return state }
  if (!readyTimeout) { state.detail = state.detail ? `${state.detail}；readyTimeout=0，未探测健康` : 'readyTimeout=0，未探测健康'; return state }

  const r = await waitHealthy(health, state.url, cwd, pid, readyTimeout)
  if (r.ok) state.healthy = true
  else {
    state.healthy = false
    state.detail = r.dead
      ? `预览进程已提前退出（日志尾部可定位）；日志: evidence/preview-server.log`
      : `健康检查超时 ${readyTimeout}ms；进程保留便于排查；日志: evidence/preview-server.log`
  }
  if (staleNote) state.detail = `${staleNote}；${state.detail}`
  return state
}

/**
 * Kill the preview process tree. POSIX: detached spawn made the pid a group leader, so negative-pid
 * signals hit sh + node + every grandchild. SIGTERM → up to 2 s grace → SIGKILL. Idempotent:
 * no pid file → { stopped:false, reason:'no pid file' }, corrupt file → kept as evidence.
 */
export async function previewStop(ws, ticketId, { deps } = {}) {
  const dir = ticketDir(ws, ticketId)
  const prev = await readPidState(ws, ticketId)
  if (!prev) return { id: ticketId, stopped: false, reason: 'no pid file' }
  if (prev.corrupt || !Number.isInteger(Number(prev.pid))) return { id: ticketId, stopped: false, reason: 'pid file corrupt' }
  const pid = Number(prev.pid)

  if (!alive(pid) && !groupAlive(pid)) {
    await rm(pidFileOf(ws, ticketId), { force: true }).catch(() => {})
    return { id: ticketId, stopped: true, pid, killed: 'already-dead' }
  }
  if (!(await pidMatchesStart(pid, prev.startedAt, deps?.processStart))) {
    // m3: the pid file survived a reboot/pid recycle — killing would hit an unrelated process.
    await rm(pidFileOf(ws, ticketId), { force: true }).catch(() => {})
    return { id: ticketId, stopped: false, pid, reason: 'stale-pid',
      detail: `进程存活但启动时间与 pid 文件记录（${prev.startedAt}）不符——pid 疑似被系统复用，拒绝误杀无关进程，已清 pid 文件（如需清理请人工核对 pid=${pid}）` }
  }
  let viaSingle = false
  try { process.kill(-pid, 'SIGTERM') } catch (e) {
    if (!(e && e.code === 'ESRCH')) {
      try { process.kill(pid, 'SIGTERM'); viaSingle = true } catch { /* died in between */ }
    }
  }
  const deadline = Date.now() + 2000
  while (Date.now() < deadline) {
    if (!alive(pid) && !groupAlive(pid)) break
    await sleep(100)
  }
  if (alive(pid) || groupAlive(pid)) {
    try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
    await sleep(200)
  }
  await rm(pidFileOf(ws, ticketId), { force: true }).catch(() => {})
  return { id: ticketId, stopped: true, pid, killed: viaSingle ? 'single' : 'group' }
}

/** Read-only preview status. Dead process → running:false + stale:true, pid file kept as evidence. */
export async function previewStatus(ws, ticketId) {
  ticketDir(ws, ticketId)
  const prev = await readPidState(ws, ticketId)
  const base = { id: ticketId, running: false, log: 'evidence/preview-server.log' }
  if (!prev) return base
  if (prev.corrupt || !Number.isInteger(Number(prev.pid))) return { ...base, stale: true, reason: 'pid file corrupt' }
  const pid = Number(prev.pid)
  const running = alive(pid)
  const out = { ...base, running, pid, port: Number(prev.port), startedAt: prev.startedAt }
  if (!running) out.stale = true
  else {
    const startedMs = Date.parse(prev.startedAt || '')
    if (Number.isFinite(startedMs)) out.uptimeSec = Math.max(0, Math.round((Date.now() - startedMs) / 1000))
  }
  return out
}
