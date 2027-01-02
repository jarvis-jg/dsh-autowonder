/**
 * Ticket store: files are the ticket. Every write is atomic (tmp + rename) and
 * serialized per ticket so two tool calls never interleave edits.
 *
 * Layout:
 *   tickets/<id>/TICKET.md     frontmatter (YAML) + body
 *   tickets/<id>/HANDOFF.md    append-only ledger, one "## n. role · step · time" section per handoff
 *   tickets/<id>/LOG.md        append-only table, one row per transition
 *   tickets/<id>/evidence/     role outputs; evidence/_stale/ holds archived runs
 *   squads/<name>.yaml         optional squad declarations (fallback: built-in)
 */
import { readFile, writeFile, rename, copyFile, unlink, mkdir, readdir, stat, rm, cp } from 'node:fs/promises'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { join, resolve, basename, isAbsolute } from 'node:path'
import { randomBytes } from 'node:crypto'
import { promisify } from 'node:util'

const execFileP = promisify(execFile)

/** WI-2026-0089（0088 QA 观察项）导出：test-ledger 等模块层工具与 readTicket 同源共用一份 WI-ID 口径。 */
export const WID_RE = /^WI-\d{4}-\d{3,}$/
const STATUSES = ['intake', 'clarifying', 'planning', 'implementing', 'reviewing', 'testing', 'releasing', 'done', 'blocked', 'cancelled']
const ASSIGNEES = ['dispatcher', 'pm', 'architect', 'ui-designer', 'dev', 'reviewer', 'qa', 'release', 'human']
const SQUADS = ['solo', 'dev-review', 'standard', 'fullchain']
const SIZES = ['S', 'M', 'L']
const TYPES = ['feature', 'bug', 'task', 'spike']
const PREFIXES = ['D', 'R', 'DR', 'DEF', 'A', 'Q']
const BLOCKING_PREFIXES = ['R', 'DEF', 'Q']

/** Does an open registry item block progression? R/DEF/Q block unless marked `minor`; A/DR/D never block. */
export function isBlocking(r) {
  if (r.status !== 'open') return false
  if (r.severity === 'minor' || r.severity === 'info') return false
  return BLOCKING_PREFIXES.includes(r.prefix)
}

/** Built-in sequences; squads/*.yaml may override. */
export const BUILTIN_SQUADS = {
  solo:      { steps: ['implement', 'testing', 'releasing'],            roles: ['dev', 'qa', 'release'] },
  'dev-review': { steps: ['implement', 'reviewing', 'testing', 'releasing'], roles: ['dev', 'reviewer', 'qa', 'release'] },
  standard:  { steps: ['design+plan', 'implement', 'reviewing', 'testing', 'releasing'], roles: ['architect', 'dev', 'reviewer', 'qa', 'release'] },
  fullchain: { steps: ['clarifying', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'], roles: ['architect', 'pm', 'dev', 'reviewer', 'qa', 'release'] },
}
const STEP_ROLE = {
  clarifying: 'pm', prototype: 'ui-designer', 'design+plan': 'architect', implement: 'dev', reviewing: 'reviewer', testing: 'qa', releasing: 'release', close: 'dispatcher',
}
const STEP_STATUS = {
  intake: 'intake', clarifying: 'clarifying', prototype: 'planning', 'design+plan': 'planning', implement: 'implementing',
  reviewing: 'reviewing', testing: 'testing', releasing: 'releasing', close: 'done',
}

/* ───────────────────────── path helpers ───────────────────────── */

export function resolveWorkspace(p) {
  const r = resolve(p)
  if (!existsSync(r)) throw new Error(`ERR_WORKSPACE_MISSING: 工作区不存在：${r}`)
  return r
}
const ticketsDir = (ws) => join(ws, 'tickets')
const ticketDir = (ws, id) => {
  if (!WID_RE.test(id)) throw new Error(`ERR_BAD_TICKET_ID: 工单 ID 不合法：${id}（应为 WI-YYYY-NNNN）`)
  return join(ticketsDir(ws), id)
}
const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00')
const nowLocal = () => {
  const d = new Date()
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  const pad = (n) => String(Math.abs(n)).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`
}

/* ───────────────────────── per-ticket lock ───────────────────────── */

const locks = new Map()
async function withLock(key, fn) {
  const prev = locks.get(key) || Promise.resolve()
  let release
  const next = new Promise((r) => { release = r })
  locks.set(key, prev.then(() => next))
  await prev
  try { return await fn() } finally { release(); if (locks.get(key) === prev.then(() => next)) locks.delete(key) }
}

/* ───────────────────────── atomic write ───────────────────────── */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Atomic write: tmp + rename, serialized by the callers' locks. W6 (WI-2026-0019): on Windows the
 * rename can fail with EPERM/EACCES while the target is briefly held (AV scan, editor handle) —
 * retry up to 3 × 50 ms, then fall back to copyFile+unlink. Non-lock errors and a failed fallback
 * surface the ORIGINAL error unchanged (never a fabricated success — the write either landed or
 * threw). Already exported via this module's bottom export list (project-store imports it);
 * WI-2026-0019 adds the injectable `io` so the retry/fallback branches are unit-testable — every
 * internal call site keeps the default real-fs behavior.
 */
async function atomicWrite(file, content, io = {}) {
  const {
    writeFile: wf = writeFile, rename: rn = rename, copyFile: cf = copyFile, unlink: ul = unlink,
    sleep: zzz = sleep, attempts = 3, delayMs = 50,
  } = io
  await mkdir(join(file, '..'), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`
  await wf(tmp, content, 'utf8')
  let lastErr = null
  for (let i = 0; i < attempts; i++) {
    try { await rn(tmp, file); return } catch (e) {
      lastErr = e
      if (!(e && (e.code === 'EPERM' || e.code === 'EACCES'))) throw e // not a Windows lock → rethrow as-is
      if (i < attempts - 1) await zzz(delayMs)
    }
  }
  // rename exhausted on lock errors → copy+delete fallback (same observable end state)
  try {
    await cf(tmp, file)
    await ul(tmp).catch(() => {}) // the target already has the content; tmp cleanup is best-effort
  } catch {
    throw lastErr // fallback failed too → the original rename error is the diagnosis
  }
}

/* ───────────────────────── frontmatter ───────────────────────── */

/**
 * Parse simple YAML frontmatter: flat scalars + block lists. Returns ordered map.
 * WI-2027-0019 — 块列表承接：键值为空且其后紧跟 `- item` 行时该键转为数组（`scopes:` 式样）；空值键未被列表
 * 跟随时仍是 ''（frontmatter-contract 契约：`blocked_reason: ""` → ''），任何非列表行清空承接键防串键。
 */
export function parseFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!m) return null
  const fm = {}
  const order = []
  let listKey = null
  for (const line of m[1].split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/)
    if (kv) {
      const v = fmUnquote(kv[2].trim())
      fm[kv[1]] = v
      order.push(kv[1])
      listKey = v === '' ? kv[1] : null
      continue
    }
    const li = line.match(/^\s*-\s+(.*?)\s*$/)
    if (li && listKey) {
      if (!Array.isArray(fm[listKey])) fm[listKey] = []
      fm[listKey].push(fmUnquote(li[1]))
      continue
    }
    listKey = null
  }
  return { fm, order, body: m[2].replace(/^\n+/, '') }
}

const fmUnquote = (v) => ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) ? v.slice(1, -1) : v
const fmNeedsQuote = (v) => /[:#]\s|^\s|\s$|^["']|^[|>&*!%@`]|^(true|false|null|~|\d+(\.\d+)?)$/.test(v) || v === ''
const fmScalar = (v) => {
  const s = String(v)
  return fmNeedsQuote(s) ? JSON.stringify(s) : s
}
/** 数组值 → YAML 块列表（两空格缩进）；其余走标量。空数组退化为 "" （读侧 normalizeScopes 归 []）。 */
const fmLine = (k, v) => (Array.isArray(v) && v.length
  ? `${k}:\n${v.map((x) => `  - ${fmScalar(x)}`).join('\n')}`
  : `${k}: ${fmScalar(v)}`)

export function serializeFrontmatter(fm, order, body) {
  const seen = new Set()
  const lines = []
  for (const k of order) { if (k in fm && !seen.has(k)) { seen.add(k); lines.push(fmLine(k, fm[k])) } }
  for (const k of Object.keys(fm)) { if (!seen.has(k)) { seen.add(k); lines.push(fmLine(k, fm[k])) } }
  return `---\n${lines.join('\n')}\n---\n\n${body.replace(/^\n+/, '')}`
}

// WI-2026-0014: `project`/`code_root` slot in right after `branch` (design §4.2). serializeFrontmatter
// only emits keys present in fm, so old tickets without them serialize byte-for-byte unchanged.
// WI-2026-0030: `mode` slots in right after `squad` — same mechanism, same byte-compat guarantee.
// WI-2027-0019: `scopes` slots in right after `mode`（design §3：0014/0030 式样；缺省空不写键，旧票字节不变）。
export const FM_ORDER = ['id', 'title', 'type', 'squad', 'mode', 'scopes', 'size', 'status', 'assignee', 'step', 'priority', 'repo', 'branch',
  'project', 'code_root', 'base_commit', 'head_commit', 'review_round', 'test_round', 'deploy_target', 'blocked_reason',
  'blocked_from', 'created', 'updated']

/* ───────────────────────── scopes（WI-2027-0019 跨票互斥三层，advisory 级） ───────────────────────── */

/** 在途票口径（需求方拍板③）：持有未合入改动面的状态才参与两两 scopes 检测；intake/reviewing/done 不参与。 */
export const SCOPE_INFLIGHT_STATUSES = ['implementing', 'testing', 'releasing', 'blocked']

/**
 * scopes 单一归一口径（声明层 initTicket / 读侧 board·transition 共用）：非字符串项丢弃；逐项 trim、剥 `./` 与 `/`
 * 前缀（scopes 恒相对 repo）、去重保序。initTicket 的硬校验（ERR_BAD_SCOPES）发生在归一之前——归一只负责
 * 「读回来可用」，不替调用方掩盖类型错误。字符串形态容忍：JSON 流式 `["a/"]` 解析；裸字符串视为单项。
 */
export function normalizeScopes(v) {
  if (Array.isArray(v)) {
    const out = []
    for (const raw of v) {
      if (typeof raw !== 'string') continue
      const s = raw.trim().replace(/^(?:\.\/|\/)+/, '')
      if (s && !out.includes(s)) out.push(s)
    }
    return out
  }
  if (typeof v === 'string') {
    const s = v.trim()
    if (!s) return []
    if (s.startsWith('[')) { try { return normalizeScopes(JSON.parse(s)) } catch { return [] } }
    return normalizeScopes([s])
  }
  return []
}

/**
 * 两个 scope 的前缀交集（DR-5：前缀语义，按路径段边界而非裸字符串前缀）：同文件 → 该文件；父子目录 → 更深者；
 * 兄弟目录 / 任一为空 → null。无尾斜杠的目录声明按目录处理（`lib` ≡ `lib/`），故 `lib/` 与 `libx/` 不冲突。
 */
export function scopeIntersection(x, y) {
  if (!x || !y) return null
  if (x === y) return x
  const under = (child, parent) => child.startsWith(parent.endsWith('/') ? parent : `${parent}/`)
  if (under(y, x)) return y
  if (under(x, y)) return x
  return null
}

/**
 * 两两检测：entries = [{id, scopes}]（调用方已按在途口径与目标票过滤；输入序即 a/b 序——board 传票号升序，
 * transition 传 [本票, ...他票]），输出 [{a, b, paths}]：paths = 该票对全部 scopes 交集中的更深路径，去重保序。
 * 无声明（空 scopes）的票不参与；无冲突 → []。
 */
export function pairwiseScopeConflicts(entries) {
  const list = entries.map((e) => ({ id: e.id, scopes: normalizeScopes(e.scopes) })).filter((e) => e.scopes.length)
  const out = []
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const paths = []
      for (const sx of list[i].scopes) {
        for (const sy of list[j].scopes) {
          const hit = scopeIntersection(sx, sy)
          if (hit && !paths.includes(hit)) paths.push(hit)
        }
      }
      if (paths.length) out.push({ a: list[i].id, b: list[j].id, paths })
    }
  }
  return out
}

/**
 * 读侧轻量扫描（transition 用）：只解析各票 TICKET.md frontmatter，取在途票的 scopes；excludeId 排除迁移中的本票
 * （其 implementing 状态刚写入，不得与自身冲突）。单票不可读跳过——告警面不拖累状态机。
 */
async function listInflightScopes(ws, excludeId) {
  const root = ticketsDir(ws)
  if (!existsSync(root)) return []
  const ids = (await readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory() && WID_RE.test(e.name)).map((e) => e.name).sort()
  const out = []
  for (const id of ids) {
    if (id === excludeId) continue
    try {
      const file = join(root, id, 'TICKET.md')
      if (!existsSync(file)) continue
      const parsed = parseFrontmatter(await readFile(file, 'utf8'))
      if (!parsed || !SCOPE_INFLIGHT_STATUSES.includes(parsed.fm.status || '')) continue
      out.push({ id, scopes: normalizeScopes(parsed.fm.scopes) })
    } catch { /* 单票不可读：跳过 */ }
  }
  return out
}

/* ───────────────────────── read ───────────────────────── */

export async function readTicket(ws, id) {
  const dir = ticketDir(ws, id)
  const file = join(dir, 'TICKET.md')
  if (!existsSync(file)) return null
  const text = await readFile(file, 'utf8')
  const parsed = parseFrontmatter(text)
  if (!parsed) throw new Error(`${file} 缺少 frontmatter`)
  const registry = await readRegistry(dir)
  const log = await readLog(dir)
  const handoff = await readHandoff(dir)
  const evDir = join(dir, 'evidence')
  let evidence = []
  if (existsSync(evDir)) {
    evidence = (await readdir(evDir)).filter((f) => f.endsWith('.md')).sort()
    // WI-2026-0088 (报告 P0-2) — 测试总账 JSON 产物（cases/results/gate.json）随证据列出，看板可见：
    // 只收 evidence/test 一层 *.json（条目前缀 test/），_stale/ 等子目录不动（重置归档不回列）。
    const evTest = join(evDir, 'test')
    if (existsSync(evTest)) {
      evidence = evidence.concat((await readdir(evTest)).filter((f) => f.endsWith('.json')).sort().map((f) => `test/${f}`))
    }
  }
  return {
    id, dir, fm: parsed.fm, body: parsed.body, registry, log, handoff, evidence,
    openItems: registry.filter((r) => r.status === 'open'),
    blockingOpen: registry.filter(isBlocking),
  }
}

async function readRegistry(dir) {
  const file = join(dir, 'registry.json')
  if (!existsSync(file)) return []
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return [] }
}
async function writeRegistry(dir, reg) {
  await atomicWrite(join(dir, 'registry.json'), `${JSON.stringify(reg, null, 2)}\n`)
}
async function readLog(dir) {
  const file = join(dir, 'LOG.md')
  if (!existsSync(file)) return ''
  return readFile(file, 'utf8')
}
async function readHandoff(dir) {
  const file = join(dir, 'HANDOFF.md')
  if (!existsSync(file)) return ''
  return readFile(file, 'utf8')
}

/* ───────────────────────── board ───────────────────────── */

/* ─────────────── output activity (WI-2026-0020) ─────────────── */

/** Statuses where output should be flowing; activityStale only judges these. */
const ACTIVE_STATUSES = ['clarifying', 'planning', 'implementing', 'reviewing', 'testing', 'releasing']
/** Stalled = no output for more than ACTIVITY_FACTOR × the step's expectedMinutes. */
const ACTIVITY_FACTOR = 2

/** Newest mtime (unix seconds) among entries directly inside <dir>/evidence; null when unreadable/empty. */
function evidenceMtime(dir) {
  let entries
  try { entries = readdirSync(join(dir, 'evidence'), { withFileTypes: true }) } catch { return null }
  let max = null
  for (const e of entries) {
    try {
      const m = statSync(join(dir, 'evidence', e.name)).mtimeMs
      if (max === null || m > max) max = m
    } catch { /* entry vanished mid-scan: skip it */ }
  }
  return max === null ? null : Math.floor(max / 1000)
}

/** HEAD commit time (unix seconds) of tickets/<id>/code; null without code/.git, an empty repo, or git failure. */
async function codeHeadTime(dir) {
  const code = join(dir, 'code')
  if (!existsSync(join(code, '.git'))) return null
  try {
    const { stdout } = await execFileP('git', ['-C', code, 'log', '-1', '--format=%ct'], { timeout: 3000 })
    const sec = Number.parseInt(String(stdout).trim(), 10)
    return Number.isFinite(sec) ? sec : null
  } catch { return null }
}

/**
 * WI-2026-0020 — latest output-activity instant for a ticket (unix seconds):
 * max(evidence/ newest mtime, code/ git HEAD commit time); null when neither is readable
 * (code/ absent → evidence only). Board budget ≤50 ms per ticket: one readdir + per-entry
 * stat on a single evidence level, one `git log -1` execFile, both wrapped so a bad ticket
 * dir can never turn its board row into an error row.
 */
async function lastActivityAt(dir) {
  const [ev, gitAt] = await Promise.all([evidenceMtime(dir), codeHeadTime(dir)])
  if (ev === null && gitAt === null) return null
  return Math.max(ev ?? -Infinity, gitAt ?? -Infinity)
}

export async function board(ws) {
  const root = ticketsDir(ws)
  if (!existsSync(root)) return { workspace: ws, tickets: [], scopeConflicts: [] }
  const ids = (await readdir(root, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && WID_RE.test(e.name))
    .map((e) => e.name).sort()
  const tickets = []
  for (const id of ids) {
    try {
      const t = await readTicket(ws, id)
      if (!t) continue
      const created = Date.parse(t.fm.created || '')
      const updated = Date.parse(t.fm.updated || '')
      /** Only lossless-JSON values: tool output rejects undefined / NaN / Infinity. */
      const row = {
        id, title: t.fm.title || '', squad: t.fm.squad || '', size: t.fm.size || '',
        status: t.fm.status || '', step: t.fm.step || '', assignee: t.fm.assignee || '',
        priority: t.fm.priority || '', repo: t.fm.repo || '',
        project: t.fm.project || '', branch: t.fm.branch || '', // WI-2026-0014; '' on old tickets, client hides empty
        scopes: normalizeScopes(t.fm.scopes), // WI-2027-0019: 跨票互斥声明（无声明 → []，lossless）
        minutes: Number.isFinite(created) && Number.isFinite(updated) ? Math.round((updated - created) / 60000) : null,
        // WI-2026-0021 V-a — creation instant (Date.parse ms) for the board sort selector;
        // null when `created` is missing/unparseable (client sinks those tickets last).
        // isFinite form over `Date.parse(...) || null` so a hypothetical 0 stays 0, not null.
        createdAt: Number.isFinite(created) ? created : null,
        openItems: t.openItems.length, blockingOpen: t.blockingOpen.length,
        evidence: t.evidence.length,
      }
      if (t.fm.blocked_reason) row.blocked_reason = t.fm.blocked_reason
      // Watchdog (ROADMAP 6.3): how long the ticket has sat in its current step, against the
      // size-scaled expectation. `stale` = more than 2× expected; the board tints those cards.
      const stepMin = Number.isFinite(updated) ? Math.round((Date.now() - updated) / 60000) : null
      row.stepMinutes = stepMin
      const exp = expectedStepMinutes(t.fm.step, t.fm.size)
      if (exp && stepMin != null && !['done', 'cancelled', 'intake', 'blocked'].includes(t.fm.status)) {
        row.expectedMinutes = exp
        if (stepMin > 2 * exp) row.stale = true
      }
      // WI-2026-0020 — output activity, parallel to the wall-clock watchdog above (both flags
      // may be true; neither replaces the other): lastActivity = newest evidence mtime / code
      // HEAD commit time; activityStale = in-progress and no output beyond 2× expected minutes.
      row.lastActivity = await lastActivityAt(t.dir)
      if (
        exp && row.lastActivity !== null && ACTIVE_STATUSES.includes(t.fm.status) &&
        Date.now() - row.lastActivity * 1000 > ACTIVITY_FACTOR * exp * 60_000
      ) row.activityStale = true
      tickets.push(row)
    } catch (err) {
      tickets.push({ id, error: err instanceof Error ? err.message : String(err) })
    }
  }
  // WI-2027-0019 — 检测层：在途票（implementing/testing/releasing/blocked）两两 scopes 前缀交集 → [{a,b,paths}]，
  // a/b 按票号升序（ids 已 sort）；无声明/无冲突 → []（字段恒在场）。advisory：只报不拦。
  const scopeConflicts = pairwiseScopeConflicts(tickets.filter((r) => SCOPE_INFLIGHT_STATUSES.includes(r.status)))
  return { workspace: ws, tickets, scopeConflicts }
}

/** Strip keys whose value is undefined so every tool result is lossless JSON. */
export function lossless(v) {
  if (Array.isArray(v)) return v.map(lossless)
  if (v && typeof v === 'object') {
    const out = {}
    for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = lossless(x)
    return out
  }
  return v
}

/**
 * Structured view of tickets/_lessons/index.md for the board's 经验 tab: every lesson with its
 * kind (K/P), source ticket and header, plus per-ticket counts. Not filtered by relevance —
 * this is the browsing surface, `relevantLessons` is the injection surface.
 */
export async function readLessonsIndex(ws) {
  const file = LESSONS_FILE(ws)
  if (!existsSync(file)) return { file, tickets: [], items: [] }
  const text = await readFile(file, 'utf8')
  const parts = text.split(/<!-- ([^:]+):begin -->/).slice(1)
  const items = []
  const tickets = []
  for (let i = 0; i < parts.length; i += 2) {
    const from = parts[i]
    const body = parts[i + 1] || ''
    const title = (body.match(/^## (.*)$/m) || [])[1]?.replace(/^.*? — /, '').trim() || ''
    const header = (body.match(/^(squad=.*)$/m) || [])[1] || ''
    const ls = extractLessons(body)
    for (const it of ls) items.push({ ...it, kind: it.id[0], from })
    tickets.push({ id: from, title, header, count: ls.length, k: ls.filter((x) => x.id.startsWith('K')).length, p: ls.filter((x) => x.id.startsWith('P')).length })
  }
  return { file, tickets, items }
}

/* ───────────────────────── watchdog ───────────────────────── */
/** Expected minutes per step for size S (from the dispatcher skill); M ≈ 2×, L ≈ 4×. */
const STEP_MINUTES_S = { clarifying: 2, 'design+plan': 3, implement: 10, reviewing: 3, testing: 5, releasing: 5, close: 3 }
const SIZE_FACTOR = { S: 1, M: 2, L: 4 }
export const SIZE_BASES = ['bytes', 'lines']
export function expectedStepMinutes(step, size) {
  const base = STEP_MINUTES_S[step]
  return base ? base * (SIZE_FACTOR[size] || 1) : null
}

/**
 * WI-2026-0051 — size basis (规模口径) declared on the mode's carrier, so a document-carrier mode
 * (decision: ADR products) can talk in LINES while the ticket carrier keeps BYTES (公约 §7 evidence
 * ≤5KB 尺不适用文档类，0022 实测 decision.md 64 行 / ≈8.5KB). Unknown carrier / unknown values →
 * null (hard errors live in initTicket and mode-store.validateMode).
 */
export function carrierSizeBasis(mode) {
  const c = mode && typeof mode === 'object' && !Array.isArray(mode) ? mode.carrier : null
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null
  return SIZE_BASES.includes(c.sizeBasis) ? c.sizeBasis : null
}

/* ───────────────────────── squads ───────────────────────── */
async function squadOf(ws, name) {
  try { return (await loadSquads(join(ws, 'squads')))[name] || BUILTIN_SQUADS.standard } catch { return BUILTIN_SQUADS.standard }
}

/**
 * Is `{status, step}` a legal next move for a ticket currently at `fm` (squad sequence `sq`)?
 * Returns true, or a human-readable reason. Rules:
 *  - intake → first step, blocked, cancelled
 *  - a step → the next step in the sequence, or an earlier step (打回), or blocked/cancelled
 *  - last step → close (done)
 *  - blocked → back to the step it was blocked from (fm.blocked_from), or cancelled
 *  - done/cancelled are terminal (reset via ticket_init)
 *  - status must agree with step (STEP_STATUS), and the assignee must be the step's role or dispatcher/human
 */
export function legalTransition(fm, to, sq) {
  const steps = sq.steps
  const idx = (s) => steps.indexOf(s)
  const terminal = ['done', 'cancelled']
  if (fm.status === 'done' || fm.status === 'cancelled') return `工单已 ${fm.status}，不能迁移（重跑请用 ticket_init reset）`
  // blocked / cancelled are control states, not pipeline steps: any current step may enter them.
  if (to.status === 'cancelled') return true
  if (to.status === 'blocked') return true
  const expectedStatus = STEP_STATUS[to.step]
  if (expectedStatus === undefined) return `step 不合法：${to.step}`
  if (to.status !== expectedStatus) return `status=${to.status} 与 step=${to.step} 不匹配（应为 ${expectedStatus}）`
  // ROADMAP 10.3 — role guard: a step may only be assigned to its own role (or dispatcher / human).
  const expectedRole = STEP_ROLE[to.step]
  if (expectedRole && to.assignee && to.assignee !== expectedRole && !['dispatcher', 'human'].includes(to.assignee)) {
    return `assignee=${to.assignee} 与 step=${to.step} 的岗位（${expectedRole}）不匹配——${to.step} 只能由 ${expectedRole} 做`
  }
  if (to.step === 'close') {
    if (fm.step !== steps[steps.length - 1]) return `只有完成最后一步 ${steps[steps.length - 1]} 才能 close（当前 ${fm.step}）`
    return true
  }
  if (to.step === 'intake') return fm.step === 'intake' ? true : `不能回到 intake（当前 ${fm.step}）`
  if (idx(to.step) < 0) return `step ${to.step} 不在 ${fm.squad} 序列中（${steps.join(' → ')}）`
  if (fm.status === 'blocked') {
    const back = fm.blocked_from || fm.step
    if (to.step !== back) return `解除阻塞应回到 ${back}（当前目标 ${to.step}）`
    return true
  }
  if (fm.step === 'intake') {
    if (to.step !== steps[0]) return `intake 后必须先做 ${steps[0]}（目标 ${to.step}）`
    return true
  }
  const cur = idx(fm.step)
  const next = idx(to.step)
  if (next === cur + 1) return true // forward one step
  if (next <= cur) return true // 打回 or re-run same step
  return `不能从 ${fm.step} 跳到 ${to.step}（序列：${steps.join(' → ')}）`
}

export async function loadSquads(squadsDir) {
  const squads = { ...BUILTIN_SQUADS }
  if (squadsDir && existsSync(squadsDir)) {
    for (const f of await readdir(squadsDir)) {
      if (!/\.(ya?ml|json)$/i.test(f)) continue
      const name = basename(f).replace(/\.(ya?ml|json)$/i, '')
      if (!/^[a-z][a-z0-9-]*$/.test(name)) continue
      try {
        const text = await readFile(join(squadsDir, f), 'utf8')
        const parsed = /\.json$/i.test(f) ? JSON.parse(text) : parseMiniYaml(text)
        if (Array.isArray(parsed?.steps) && parsed.steps.length) {
          squads[name] = {
            steps: parsed.steps.map(String),
            roles: Array.isArray(parsed.roles) ? parsed.roles.map(String) : [],
            // WI-2026-0051 — stepHints（每步一句话语义提示，UI 侧 squads yaml 已有真实文案；零代码
            // 载体靠它补「这一步该做什么」的缝）。Hints are positional (one per step); extras dropped.
            ...(Array.isArray(parsed.stepHints) ? { stepHints: parsed.stepHints.map(String).slice(0, parsed.steps.length) } : {}),
          }
        }
      } catch { /* skip malformed */ }
    }
  }
  return squads
}

/** Minimal YAML subset for squad files: `key: value` and `- item` lists. */
function parseMiniYaml(text) {
  const out = {}
  let listKey = null
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+#.*$/, '')
    if (!line.trim() || line.trim().startsWith('#')) continue
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/)
    if (kv) {
      listKey = kv[1]
      if (kv[2]) { out[kv[1]] = coerce(kv[2].trim()); listKey = null }
      else out[kv[1]] = []
      continue
    }
    const li = line.match(/^\s*-\s+(.*)$/)
    if (li && listKey) out[listKey].push(coerce(li[1].trim()))
  }
  return out
}
const coerce = (v) => (/^\d+$/.test(v) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v.replace(/^["']|["']$/g, ''))

/* ───────────────────────── init / reset ───────────────────────── */

/**
 * WI-2026-0025 — 「## 需求特性判定」节：调用方按 A 模板给的 markdown 原样落盘（五行表
 * ①产物/②确定性/③变更面/④风险/⑤时效 + 判定结论 + 置信由模板保证），工具只负责加节标题；
 * 位置由调用点保证在「## 现状确认」之前——判定审计先于现状（intake 纪律的机器侧）。
 */
const judgementSection = (md) => `## 需求特性判定\n\n${String(md).trim()}\n`

export async function initTicket(ws, squads, args, modes) {
  // Auto-number when id is omitted (board form leaves it blank): WI-<year>-NNNN.
  if (!args.id && !args.reset) args = { ...args, id: nextTicketId(ws, args.likeId) }
  const { id } = args
  const dir = ticketDir(ws, id)
  return withLock(dir, async () => {
    const exists = existsSync(join(dir, 'TICKET.md'))
    // WI-2026-0030 DEC-3 — mode whitelist. `modes` is caller-injected (routes / ticket_init both
    // pass loadModes(ws)); when omitted the check is skipped entirely so legacy callers keep
    // byte-identical behavior. Default mode = it; unknown mode → ERR; squad outside the mode's
    // squads whitelist → ERR listing the available ones. fm.mode is written only for a non-it
    // mode (缺省 it 不写键 — old tickets stay byte-for-byte unchanged).
    let fmMode, fmSizeBasis // 0051：规模口径按载体选定（bytes 缺省 | lines），随 init 返回 out.sizeBasis
    if (exists && !args.reset) {
      const t = await readTicket(ws, id)
      return { action: 'exists', id, dir, status: t.fm.status, step: t.fm.step, hint: '已存在；要重置请传 reset:true' }
    }
    if (!exists) {
      const missing = []
      if (!args.title) missing.push('title')
      if (!args.squad) missing.push('squad')
      if (!args.repo) missing.push('repo')
      if (args.squad && !squads[args.squad]) missing.push(`squad（未知模式 "${args.squad}"，可用：${Object.keys(squads).join(' / ')}）`)
      if (missing.length) throw new Error(`ERR_MISSING_FIELD: 创建工单缺少必填项：${missing.join('、')}`)
      const repo = resolve(args.repo)
      if (!existsSync(repo)) throw new Error(`ERR_REPO_MISSING: repo 不存在：${repo}`)
      if (Array.isArray(modes)) {
        const modeId = String(args.mode || 'it').trim() || 'it'
        const entry = modes.find((m) => m && m.id === modeId)
        if (!entry) throw new Error(`ERR_UNKNOWN_MODE: 未知模式 "${modeId}"（modes 配置里没有；可用：${modes.map((m) => m?.id).filter(Boolean).join(' / ')}）`)
        if (!(Array.isArray(entry.squads) && entry.squads.includes(args.squad))) {
          throw new Error(`ERR_MODE_SQUAD: squad "${args.squad}" 不在模式 "${modeId}" 的可用流水线里（可用：${(entry.squads || []).join(' / ')}）`)
        }
        // WI-2026-0051 — carrier.sizeBasis declared but invalid → hard error at intake (规模校验按
        // 载体选口径：'bytes' 缺省，文档类载体声明 'lines'；写错的口径在创建工单时被拦下)。
        if (entry.carrier && typeof entry.carrier === 'object' && !Array.isArray(entry.carrier)
          && entry.carrier.sizeBasis != null && String(entry.carrier.sizeBasis).trim() !== ''
          && !SIZE_BASES.includes(entry.carrier.sizeBasis)) {
          throw new Error(`ERR_BAD_SIZE_BASIS: 模式 "${modeId}" 的 carrier.sizeBasis 不合法：${entry.carrier.sizeBasis}（可用：${SIZE_BASES.join(' / ')}）`)
        }
        fmSizeBasis = entry.carrier && typeof entry.carrier === 'object' && !Array.isArray(entry.carrier)
          && SIZE_BASES.includes(entry.carrier.sizeBasis) ? entry.carrier.sizeBasis : 'bytes'
        if (modeId !== 'it') fmMode = modeId
      }
    }
    // WI-2027-0019 — scopes 声明层：文件/目录前缀数组（相对 repo）→ frontmatter `scopes:` 块列表（FM_ORDER 插 mode 后）；
    // 缺省/空数组不写键（旧票字节不变，0014/0030 式样）。类型错误在 intake 硬拦（独立 ERR_BAD_SCOPES）——不让
    // 「看起来声明了」的伪声明进票后静默漏检。reset 传 scopes 则覆盖（空数组=撤销声明）。
    if (args.scopes !== undefined && (!Array.isArray(args.scopes) || args.scopes.some((s) => typeof s !== 'string' || !s.trim()))) {
      throw new Error('ERR_BAD_SCOPES: scopes 不合法：须为非空字符串数组（文件/目录前缀，相对 repo，如 ["autowonder-bundle/lib/", ".agents/roles/"]）')
    }
    const fmScopes = normalizeScopes(args.scopes)
    const ts = nowLocal()
    let fm, body
    const warnings = []
    if (exists) {
      const t = await readTicket(ws, id)
      fm = { ...t.fm }
      body = t.body
      // archive evidence
      const evDir = join(dir, 'evidence')
      if (existsSync(evDir)) {
        const files = (await readdir(evDir)).filter((f) => f.endsWith('.md'))
        if (files.length) {
          const stale = join(evDir, '_stale', ts.replace(/[:+]/g, '-'))
          await mkdir(stale, { recursive: true })
          for (const f of files) await rename(join(evDir, f), join(stale, f))
        }
      }
      Object.assign(fm, { status: 'intake', step: 'intake', assignee: 'dispatcher', updated: ts })
      for (const k of ['base_commit', 'head_commit', 'review_round', 'test_round', 'blocked_reason', 'blocked_from']) delete fm[k]
      if (args.scopes !== undefined) { if (fmScopes.length) fm.scopes = fmScopes; else delete fm.scopes }
      await writeRegistry(dir, [])
      // WI-2026-0025 — reason（错在①~⑤：<说明>）随重置行入 LOG，判断错误可按维度归因；
      // 无 reason 时重置行与既有格式逐字一致（行为不变）。表格安全：竖线转义、截断 300 字。
      const reason = args.reason ? String(args.reason).replace(/\|/g, '\\|').slice(0, 300) : ''
      await appendLog(dir, `| ${ts} | dispatcher | 重置重跑 | ${reason ? `错在①~⑤：${reason}；` : ''}evidence 已归档到 _stale/，frontmatter 回到 intake |`)
    } else {
      fm = {
        id, title: args.title, type: args.type || 'feature', squad: args.squad,
        ...(fmMode ? { mode: fmMode } : {}),
        ...(fmScopes.length ? { scopes: fmScopes } : {}),
        ...(args.size ? { size: args.size } : {}),
        status: 'intake', assignee: 'dispatcher', step: 'intake',
        priority: args.priority || 'P2', repo: resolve(args.repo),
        ...(args.project ? { project: args.project } : {}),
        branch: args.branch || (args.project ? `aw/${id}` : `wi/${id}`), ...(args.deploy_target ? { deploy_target: args.deploy_target } : {}),
        created: ts, updated: ts,
      }
      body = (args.body || '').trim() || `# ${args.title}\n\n（正文待补：背景 / 目标 / 范围 / 验收标准 / 约束）\n`
      // Optional structured intake fields (course lesson: 现状确认第零步 + 不做清单).
      const extra = []
      // WI-2026-0025 — judgement（A 模板 markdown）→「## 需求特性判定」节，unshift 到 extras
      // 首位，故先于「## 现状确认」落盘；不传 → 无该节（向后兼容）。body 已手写该节则不重复写
      // （与现状确认/不做清单同款防重手法）；非字符串拒写并给出 warning，不让 "[object Object]" 进票。
      const judgement = typeof args.judgement === 'string' ? args.judgement.trim() : ''
      if (args.judgement != null && !judgement) warnings.push('judgement 参数应为 markdown 字符串，已忽略')
      if (judgement && !/## 需求特性判定/.test(body)) extra.unshift(judgementSection(judgement))
      else if (judgement) warnings.push('body 已含「## 需求特性判定」节，judgement 参数未重复写入')
      if (args.currentState) extra.push(`## 现状确认\n- current_state: ${args.currentState}\n`)
      if (Array.isArray(args.outOfScope) && args.outOfScope.length) extra.push(`## 不做清单（out_of_scope）\n${args.outOfScope.map((x) => `- ${x}`).join('\n')}\n`)
      if (Array.isArray(args.decisions) && args.decisions.length) extra.push(`## 待决策（decisions）\n${args.decisions.map((x) => `- ${x}`).join('\n')}\n`)
      if (extra.length && !/## 现状确认|## 不做清单/.test(body)) body = body.trimEnd() + '\n\n' + extra.join('\n')
      await mkdir(join(dir, 'evidence'), { recursive: true })
      await atomicWrite(join(dir, 'HANDOFF.md'), `# 交接账本 — ${id}\n\n> 每一棒一条记录（由 ticket_handoff 写入）；编号登记在 registry.json。\n`)
      await atomicWrite(join(dir, 'LOG.md'), `# 流水账 — ${id}\n\n| 时间 | 角色 | 动作 | 结果 |\n|---|---|---|---|\n`)
      await appendLog(dir, `| ${ts} | dispatcher | 创建工单 | status: intake；squad=${args.squad}；repo=${fm.repo} |`)
    }
    await atomicWrite(join(dir, 'TICKET.md'), serializeFrontmatter(fm, FM_ORDER, body))
    if (args.note) await appendLog(dir, `| ${ts} | dispatcher | 备注 | ${args.note.replace(/\|/g, '\\|')} |`)
    notifyTicketChanged({ kind: 'init', id, status: fm.status, step: fm.step })
    const squad = squads[fm.squad]
    if (fm.type && !TYPES.includes(fm.type)) warnings.push(`type "${fm.type}" 非标准（${TYPES.join('/')}）`)
    if (fm.size && !SIZES.includes(fm.size)) warnings.push(`size "${fm.size}" 非标准（S/M/L）`)
    warnings.push(...titleScopeWarnings(fm.title, body))
    const out = {
      action: exists ? 'reset' : 'created', id, dir, fm, squad: { name: fm.squad, ...squad }, warnings,
      next: '调度员：判定规模写入 size；核对 repo 工作区干净与测试命令；记下项目指令；然后开始第一步',
    }
    // WI-2026-0051 — 规模口径按载体选定（ticket 载体缺省 bytes；decision 等文档载体 lines），
    // 调度员按 out.sizeBasis 谈 S/M 的含义（公约 §7 字节尺 vs 文档行数尺，0022 实测缝隙）。
    if (fmSizeBasis) out.sizeBasis = fmSizeBasis
    // Past lessons relevant to this squad/type/repo, for the dispatcher to fold into task packages.
    try {
      const hints = await relevantLessons(ws, { squad: fm.squad, type: fm.type, repo: fm.repo, roles: (squads[fm.squad]?.roles) || [] })
      if (hints.length) out.lessonHints = hints
    } catch { /* index missing: fine */ }
    return out
  })
}

/* ───────────────────────── transition ───────────────────────── */

export async function transition(ws, args) {
  const { id } = args
  const dir = ticketDir(ws, id)
  return withLock(dir, async () => {
    const t = await readTicket(ws, id)
    if (!t) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${id}（先用 ticket_board 看可用工单）`)
    const { status, step, assignee, summary } = args
    if (!STATUSES.includes(status)) throw new Error(`ERR_BAD_STATUS: status 不合法：${status}（${STATUSES.join(' / ')}）`)
    if (!ASSIGNEES.includes(assignee)) throw new Error(`ERR_BAD_ASSIGNEE: assignee 不合法：${assignee}（${ASSIGNEES.join(' / ')}）`)
    if (status === 'blocked' && !args.blocked_reason) throw new Error('ERR_BLOCKED_NEEDS_REASON: status=blocked 必须给 blocked_reason，并在 blocked_reason 写明原因与所需决策')
    // Deterministic state machine (ROADMAP 6.1): the target step must be a legal move from the
    // current one within the ticket's squad sequence. Keeps a real dispatcher session (or a
    // confused one) from skipping review/testing or landing on done before releasing.
    if (!args.skipGuards) {
      const verdict = legalTransition(t.fm, { status, step, assignee }, await squadOf(ws, t.fm.squad))
      if (verdict !== true) throw new Error(`ERR_ILLEGAL_TRANSITION: 非法迁移：${verdict}。先用 ticket_board 看当前 step/squad 序列，再按 sdlc-pipeline 的合法迁移走`)
    }
    // WI-2026-0112（《优化方向.md》表 #2）— A-n 定稿门禁：planning→implementing（fm.step=design+plan →
    // to.step=implement，即 standard/fullchain/greenfield/standard-ui 序列的进实现迁移）前，待确认假设
    // 必须清零或已获需求方裁决。实证 WI-2026-0001/0002：A-n 拖到工单末尾才闭环。精确判定点（实读
    // legalTransition 与 squads yaml 后定）：solo/dev-review/quickfix 无 design+plan 步、decision/nurse-mgmt
    // 的 design+plan 后不接 implement——条件在这六类序列恒为假，自然不触发；打回/解除阻塞（next≤cur 或
    // fm.status=blocked）也不触发。门禁独立于 skipGuards：假设清零是需求方拍板动作（宪法 #7 人工停点
    // 语义），逃生舱不得绕过。
    if (t.fm.step === 'design+plan' && step === 'implement') {
      const pending = (await readRegistry(dir)).filter((r) => r.prefix === 'A' && r.status === 'open')
      if (pending.length) {
        throw new Error(`ERR_ASSUMPTIONS_OPEN: 进 implement 前待确认假设未清零：${pending.map((r) => `A-${r.n}`).join('、')}——请需求方在看板详情抽屉「接受/推翻」闭环后再推进（WI-2026-0112，《优化方向.md》表 #2；推翻可另开后续工单）`)
      }
    }
    const ts = nowLocal()
    const fm = { ...t.fm }
    const from = { status: fm.status, step: fm.step, assignee: fm.assignee }
    Object.assign(fm, { status, step, assignee, updated: ts })
    if (args.size) { if (!SIZES.includes(args.size)) throw new Error(`ERR_BAD_SIZE: size 不合法：${args.size}（S / M / L）`); fm.size = args.size }
    if (args.rounds) {
      if (args.rounds.review_round != null) fm.review_round = String(Math.max(0, Math.floor(args.rounds.review_round)))
      if (args.rounds.test_round != null) fm.test_round = String(Math.max(0, Math.floor(args.rounds.test_round)))
    }
    if (args.commits) {
      if (args.commits.base_commit) fm.base_commit = args.commits.base_commit
      if (args.commits.head_commit) fm.head_commit = args.commits.head_commit
    }
    if (args.blocked_reason) { fm.blocked_reason = args.blocked_reason; fm.blocked_from = from.step }
    else if (status !== 'blocked') delete fm.blocked_reason
    await atomicWrite(join(dir, 'TICKET.md'), serializeFrontmatter(fm, FM_ORDER, t.body))
    const clean = (s) => String(s || '').replace(/\|/g, '\\|').replace(/\n+/g, ' ').slice(0, 300)
    await appendLog(dir, `| ${ts.slice(11, 19)} | ${assignee} | ${step} | ${clean(summary)} |`)
    const reg = await readRegistry(dir)
    const blocking = reg.filter(isBlocking)
    const out = {
      id, from, to: { status, step, assignee }, at: ts,
      blockingOpen: blocking.map((r) => `${r.prefix}-${r.n}`),
      canProceed: blocking.length === 0,
    }
    if (blocking.length) out.hint = `仍有 ${blocking.length} 个阻塞编号未核销：${blocking.map((r) => `${r.prefix}-${r.n}`).join(', ')}；按公约不得推进到 done`
    // WI-2026-0112 — 条数标记：迁移成功输出「已确认 N 条假设」（accepted 数——closed 且 decision=accept；
    // 被推翻的 A-n 已裁决闭环、放行但不计入已确认）。仅当登记表存在 A-n 条目时输出；完全无假设的工单
    // 返回零变化（AC2 回归边界：字段缺省 = 旧行为）。
    if (reg.some((r) => r.prefix === 'A')) out.assumptionsConfirmed = reg.filter((r) => r.prefix === 'A' && r.status === 'closed' && r.decision === 'accept').length
    // WI-2026-0051 — stepHints consumption: the squad yaml's positional hint for the target step
    // (UI 侧真实文案) travels with the transition result, so the next baton sees 「这一步该做什么」
    // without opening the yaml. Built-in squads / no hint at that position → key omitted (旧返回不变).
    {
      const sqNow = await squadOf(ws, t.fm.squad).catch(() => null)
      const hi = sqNow?.steps ? sqNow.steps.indexOf(step) : -1
      if (Array.isArray(sqNow?.stepHints) && hi >= 0 && sqNow.stepHints[hi]) out.nextHint = sqNow.stepHints[hi]
    }
    // WI-2027-0019 — transition 告警层（advisory）：进 implementing 时与在途票（implementing/testing/releasing/blocked）
    // scopes 前缀交集 → out.warning{level, scopeConflicts, hint} + LOG 行「scope 冲突告警（advisory）」。**不拦**：
    // canProceed / blockingOpen 语义不变（scope 冲突不是 R/DEF 编号；硬锁另票，DR-5 前缀精度稳定后升）。
    // 本票刚写入的 implementing 在扫描时按 id 排除，不会与自身冲突；a=本票、b=他票（输入序即 a/b 序）。
    // DEF-1（QA）：pairwise 是全量两两，必须再按本票过滤——他票间的冲突对是 board 的职责，不得报给无关票
    // （无 scopes / 不重叠票进 implementing 零 warning；a/b 任一为本票都算，不依赖输入序）。
    if (status === 'implementing') {
      const conflicts = pairwiseScopeConflicts([{ id, scopes: normalizeScopes(fm.scopes) }, ...await listInflightScopes(ws, id)])
        .filter((c) => c.a === id || c.b === id)
      if (conflicts.length) {
        const others = [...new Set(conflicts.map((c) => c.b))]
        out.warning = {
          level: 'advisory',
          scopeConflicts: conflicts,
          hint: `与在途票 scopes 重叠：合并前查 ticket_board.scopeConflicts，按 release-finish K-2 作用域 stash（仅重叠文件）→merge→pop，禁 add -A；或在任务包注明「等 ${others.join('、')} 合入」（WI-2027-0019）`,
        }
        await appendLog(dir, `| ${ts.slice(11, 19)} | ${assignee} | scope 冲突告警（advisory） | ${clean(conflicts.map((c) => `与 ${c.b} 重叠：${c.paths.join('、')}`).join('；'))}（不拦截；合并前按 release-finish K-2 作用域 stash） |`)
      }
    }
    // On close, fold this ticket's lessons.md into the workspace-wide index.
    notifyTicketChanged({ kind: 'transition', id, status, step })
    if (status === 'done') {
      try {
        const r = await indexLessons(ws, id)
        out.lessonsIndexed = r.indexed
      } catch (err) {
        out.lessonsIndexed = 0
        out.lessonsIndexError = err instanceof Error ? err.message : String(err)
      }
      // ROADMAP 10.7 flywheel: a lesson recurring across tickets is promoted into the role's SKILL.md.
      try {
        const promo = await promoteRecurringLessons(ws, id)
        if (promo.promoted?.length) out.lessonsPromoted = promo.promoted
      } catch (err) {
        out.promoteError = err instanceof Error ? err.message : String(err)
      }
      const openGaps = await listRuleGaps(ws)
      if (openGaps.length) out.ruleGapsOpen = openGaps.length
    }
    return out
  })
}

async function appendLog(dir, row) {
  const file = join(dir, 'LOG.md')
  const cur = existsSync(file) ? await readFile(file, 'utf8') : `# 流水账\n\n| 时间 | 角色 | 动作 | 结果 |\n|---|---|---|---|\n`
  await atomicWrite(file, cur.endsWith('\n') ? cur + row + '\n' : cur + '\n' + row + '\n')
}

/* ───────────────────────── handoff ───────────────────────── */

export async function handoff(ws, args) {
  const { id } = args
  const dir = ticketDir(ws, id)
  return withLock(dir, async () => {
    const t = await readTicket(ws, id)
    if (!t) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${id}（先用 ticket_board 看可用工单）`)
    // ROADMAP 10.3 — a handoff record must come from the role that owns the step (dispatcher may note anything).
    const expectedRole = STEP_ROLE[args.step]
    if (expectedRole && args.role !== expectedRole && args.role !== 'dispatcher') {
      throw new Error(`ERR_ROLE_MISMATCH: handoff 的 role=${args.role} 与 step=${args.step} 的岗位（${expectedRole}）不匹配——只有该岗位或 dispatcher 能登记这一棒`)
    }
    const reg = [...t.registry]
    const ts = nowLocal()
    const opened = []
    const closed = []
    const notes = args.close_notes || {}

    const nextN = (prefix) => reg.filter((r) => r.prefix === prefix).reduce((m, r) => Math.max(m, r.n), 0) + 1
    /** "D:desc" (auto-number), "D-3:desc" (explicit), or "R:minor: desc" / "R-2:major: desc" with a severity.
     *  Severity defaults to 'major' for R/DEF/Q (blocking) and 'info' for A/DR/D. `minor` never blocks. */
    const parseItem = (s) => {
      const m = String(s).match(/^\s*([A-Z]+)(?:-(\d+))?\s*:\s*(.*)$/i)
      if (!m) throw new Error(`opens 条目格式应为 "前缀:描述"、"前缀-编号:描述" 或 "前缀:severity:描述"（severity ∈ minor/major/blocker/info），收到：${s}`)
      const prefix = m[1].toUpperCase()
      if (!PREFIXES.includes(prefix)) throw new Error(`ERR_UNKNOWN_PREFIX: 未知编号前缀 ${prefix}（可用：${PREFIXES.join('/')}）`)
      // Optional "severity: " lead. Anything that looks like a severity word (any `word:` lead) must be one.
      let rest = m[3].trim()
      let severity = BLOCKING_PREFIXES.includes(prefix) ? 'major' : 'info'
      const sm = rest.match(/^([A-Za-z]+)\s*:\s*(.*)$/)
      if (sm && !/^(?:the|a|an|note|todo|fix|bug|dev|qa|pm)\b/i.test(sm[1])) {
        const SEV = ['minor', 'major', 'blocker', 'info']
        const ALIAS = { low: 'minor', tiny: 'minor', 轻微: 'minor', 提示: 'minor', critical: 'major', 严重: 'major', 阻塞: 'major', p0: 'major', p1: 'major', high: 'major' }
        const rawSev = sm[1].toLowerCase()
        const canon = ALIAS[rawSev] ?? rawSev
        if (!SEV.includes(canon)) throw new Error(`ERR_BAD_SEVERITY: opens 条目 severity 不合法：${sm[1]}（可用：${SEV.join('/')}）；若 "${sm[1]}:" 是描述的一部分，请改写描述避免以 "词:" 开头`)
        severity = canon; rest = sm[2].trim()
      }
      return { prefix, n: m[2] ? Number(m[2]) : undefined, severity, desc: rest }
    }

    for (const raw of args.opens || []) {
      const { prefix, n: explicitN, severity, desc } = parseItem(raw)
      const n = explicitN ?? nextN(prefix)
      if (reg.some((r) => r.prefix === prefix && r.n === n)) throw new Error(`ERR_DUPLICATE_ITEM: 编号 ${prefix}-${n} 已登记（不要重开已有编号，用新号或 closes 核销）`)
      const item = { id: `${prefix}-${n}`, prefix, n, desc: desc.slice(0, 300), severity, by: args.role, step: args.step, at: ts, status: 'open', ...(prefix === 'A' ? { kind: 'assumption' } : {}) }
      reg.push(item); opened.push(item.id)
    }
    // assumptions (string list) → A-n. Callers may pass "A:desc" or "A-3:desc"; strip the prefix either way.
    for (const a of args.assumptions || []) {
      const n = nextN('A')
      const desc = String(a).replace(/^\s*A(?:-\d+)?\s*:\s*/, '').slice(0, 300)
      const item = { id: `A-${n}`, prefix: 'A', n, desc, by: args.role, step: args.step, at: ts, status: 'open', kind: 'assumption' }
      reg.push(item); opened.push(item.id)
    }
    // closes
    for (const raw of args.closes || []) {
      const cid = String(raw).trim().toUpperCase()
      const m = cid.match(/^([A-Z]+)-(\d+)$/)
      if (!m) throw new Error(`closes 条目应为编号如 "D-1"，收到：${raw}`)
      const item = reg.find((r) => r.prefix === m[1] && r.n === Number(m[2]))
      if (!item) throw new Error(`ERR_UNKNOWN_ITEM: 编号 ${cid} 未登记，无法核销（先 ticket_board 或读 registry.json 看登记表）`)
      if (item.status !== 'open') throw new Error(`ERR_ITEM_NOT_OPEN: 编号 ${cid} 已是 ${item.status}，无需再核销`)
      item.status = 'closed'; item.closed_by = args.role; item.closed_at = ts; item.close_note = String(notes[cid] || notes[item.id] || '').slice(0, 300)
      closed.push(cid)
    }
    await writeRegistry(dir, reg)

    // HANDOFF section
    const sections = (t.handoff.match(/^## \d+\./gm) || []).length
    const sec = [
      `## ${sections + 1}. ${args.role} · ${args.step} · ${ts.slice(0, 16)}`,
      '',
      `- **结论**：${args.verdict}`,
      args.version ? `- **版本**：${args.version}` : '- **版本**：—',
      args.evidence ? `- **证据**：${args.evidence}` : '- **证据**：—',
      opened.length ? `- **登记**：${opened.join('、')}` : '- **登记**：无',
      closed.length ? `- **核销**：${closed.map((c) => `${c}${notes[c] ? `（${notes[c]}）` : ''}`).join('、')}` : '- **核销**：无',
      args.next ? `- **给下一棒**：${args.next}` : '- **给下一棒**：—',
      '',
    ].join('\n')
    await atomicWrite(join(dir, 'HANDOFF.md'), t.handoff.replace(/\s+$/, '') + '\n\n' + sec)

    const open = reg.filter((r) => r.status === 'open')
    const blocking = open.filter(isBlocking)
    // Actionable open items for the dispatcher: exclude assumptions (A) and design risks (DR), which are informational.
    const openActions = open.filter((r) => r.prefix !== 'A' && r.prefix !== 'DR')
    const out = {
      id, section: sections + 1, opened, closed,
      open: open.map((r) => `${r.id} (${r.prefix}${r.kind === 'assumption' ? ' 假设' : ''})`),
      blockingOpen: blocking.map((r) => r.id),
      canProceed: blocking.length === 0,
      hint: blocking.length ? `阻塞编号未核销：${blocking.map((r) => r.id).join(', ')}——按公约应打回或 blocked` : '无阻塞编号，可推进',
    }
    notifyTicketChanged({ kind: 'handoff', id, status: t.fm.status, step: t.fm.step }) // 0114 ⑥=0112 P-1：曾重复两行（SSE 连推两条同 payload），去重为恰一次
    if (openActions.length) out.openActions = openActions.map((r) => r.id)
    // ROADMAP 10.2 — optional atomic advance: one call instead of handoff + transition.
    // Only when the caller asks (`autoAdvance: true`), the verdict is a pass-type, and nothing blocks.
    if (args.autoAdvance) {
      const verdictUp = String(args.verdict || '').toUpperCase()
      if (!['DONE', 'PASS'].includes(verdictUp)) {
        out.autoAdvance = { advanced: false, reason: `verdict=${args.verdict} 不是 DONE/PASS，不自动推进` }
      } else if (blocking.length > 0) {
        out.autoAdvance = { advanced: false, reason: `有未核销阻塞编号：${blocking.map((r) => r.id).join(', ')}` }
      } else {
        const sq = await squadOf(ws, t.fm.squad)
        const steps = sq.steps || []
        const cur = steps.indexOf(t.fm.step)
        const next = cur >= 0 ? steps[cur + 1] : undefined
        // WI-2026-0103（engine-r2/P-2）— autoAdvance 序列守卫：solo/quickfix 止于 testing。
        // 实证 0095/0097 跳步 + 0102 异常推进（调度员三次手动纠偏）：这两条序列没有 reviewing 步，
        // QA 在 testing PASS 后 autoAdvance 直落 releasing，跳过调度员的显式发布放行。
        // 含 reviewing 的序列（dev-review/standard/fullchain/greenfield/standard-ui）不受影响；
        // implement→testing 的推进保留（dev 完成→QA 接手是正常流转）。
        if (['solo', 'quickfix'].includes(t.fm.squad) && t.fm.step === 'testing' && next === 'releasing') {
          const reason = 'autoAdvance 序列守卫（WI-2026-0103，0095/0097/0102 三次实证）：solo/quickfix 序列止于 testing——QA 已核销，调度员请显式 handoff 放行 releasing（调度员放行，工具不代步）'
          out.autoAdvance = { advanced: false, reason }
          out.hint = reason
        } else {
          const to = next
            ? { status: STEP_STATUS[next], step: next, assignee: STEP_ROLE[next] }
            : { status: 'done', step: 'close', assignee: 'dispatcher' }
          const verdict = legalTransition(t.fm, to, sq)
          if (verdict !== true) out.autoAdvance = { advanced: false, reason: verdict }
          else {
            // WI-2026-0112（《优化方向.md》表 #2）— A-n 定稿门禁（与 transition() 同判据）：
            // architect handoff autoAdvance 从 design+plan 直落 implement 时，未决假设同拦——
            // autoAdvance 是独立写盘路径（不走 transition()），不拦即绕过 0001/0002 实证的定稿门禁。
            if (t.fm.step === 'design+plan' && to.step === 'implement') {
              const pending = reg.filter((r) => r.prefix === 'A' && r.status === 'open')
              if (pending.length) {
                const reason = `A-n 定稿门禁（WI-2026-0112，《优化方向.md》表 #2）：进 implement 前待确认假设未清零：${pending.map((r) => `A-${r.n}`).join('、')}——请需求方在看板详情抽屉「接受/推翻」闭环后再推进（推翻可另开后续工单）`
                out.autoAdvance = { advanced: false, reason }
                out.hint = reason
                return out
              }
            }
            const fm2 = { ...t.fm, ...to, updated: ts }
            delete fm2.blocked_reason
            delete fm2.blocked_from
            await atomicWrite(join(dir, 'TICKET.md'), serializeFrontmatter(fm2, FM_ORDER, t.body))
            await appendLog(dir, `| ${ts.slice(11, 19)} | ${to.assignee} | ${to.step} | 自动推进（handoff verdict=${args.verdict}） |`)
            out.autoAdvance = { advanced: true, to }
            // WI-2026-0112 — 条数标记：autoAdvance 推进成功同样输出「已确认 N 条假设」（accepted 数；
            // 仅当登记表存在 A-n 条目时输出，无假设工单零变化）。
            if (reg.some((r) => r.prefix === 'A')) out.assumptionsConfirmed = reg.filter((r) => r.prefix === 'A' && r.status === 'closed' && r.decision === 'accept').length
            if (to.status === 'done') {
              // WI-2026-0122 ⑤（0120 评审观察）— 折入失败不再静默：console.debug 留痕（式样随
              // project-store.js 的「[前缀] 消息」标签式样），返回形状零变化（lessonsIndexed=0
              // 与 transition() done 路径的 lessonsIndexError 上报口径互补，无新增输出字段）。
              try { out.lessonsIndexed = (await indexLessons(ws, id)).indexed } catch (err) {
                out.lessonsIndexed = 0
                console.debug(`[handoff] indexLessons 折入失败（${id}）：${err instanceof Error ? err.message : String(err)}`)
              }
            }
          }
        }
      }
    }
    return out
  })
}

/* ───────────────────────── title vs scope consistency ───────────────────────── */

/** Topic words whose presence in both the title and a "不包含" line is a contradiction worth flagging. */
const TOPIC_WORDS = ['查询串', 'query', '解析', '鉴权', '持久化', '缓存', 'method', '方法', '排序', '分页', '日志', '重试', '并发', '依赖', '迁移']

/**
 * Warn when the title asserts a topic the body explicitly excludes. Catches the
 * WI-2026-0004 class of defect: title said "返回查询串内容" while scope said "不解析查询串".
 */
export function titleScopeWarnings(title, body) {
  const t = String(title || '')
  const b = String(body || '')
  const excluded = []
  const re = /^\s*[-*]?\s*(?:\d+[.)]\s*)?不包含[：:]\s*(.+)$/gm
  let m
  while ((m = re.exec(b))) excluded.push(m[1])
  // Also a bare "不包含" bullet list: lines after a "不包含" heading until the next heading.
  const sec = b.match(/不包含[^\n]*\n((?:\s+[-*\d][^\n]*\n?)+)/)
  if (sec) excluded.push(...sec[1].split('\n').map((s) => s.replace(/^\s*[-*\d.)\s]+/, '').trim()).filter(Boolean))
  const warnings = []
  for (const word of TOPIC_WORDS) {
    if (!t.includes(word)) continue
    const hit = excluded.find((line) => line.includes(word))
    if (hit) warnings.push(`标题提到「${word}」但范围"不包含"也提到它（${hit.slice(0, 40)}）——确认标题与验收标准一致（WI-2026-0004 P-6）`)
  }
  return warnings
}

/* ───────────────────────── lessons index ───────────────────────── */

/** Parse a per-lesson tags attribute line — `<!-- tags: dev, qa -->` → ['dev','qa']; no attr → null. */
const parseTagsAttr = (line) => {
  const m = String(line || '').match(/^\s*<!--\s*tags:\s*(.*?)\s*-->\s*$/)
  if (!m) return null
  return [...new Set(m[1].split(/[,，;；\s]+/).map((t) => t.trim().toLowerCase()).filter(Boolean))]
}

/** Tags for a title's 「（role）」 markers — single 「（dev）」 and 「+」 compounds 「（dev + qa）」;
 *  non-role tokens (「跨岗位」「高」「owner」…) are dropped. WI-2026-0035. */
export function tagsFromTitle(title) {
  const known = Object.keys(SKILL_FOR_ROLE)
  const out = []
  for (const g of String(title || '').matchAll(/（([^）]*)）/g)) {
    for (const tok of g[1].split('+').map((t) => t.trim().toLowerCase())) {
      if (known.includes(tok) && !out.includes(tok)) out.push(tok)
    }
  }
  return out
}

/** Canonical tags attribute line under a lesson bullet (WI-2026-0035; empty list → `<!-- tags: -->`). */
const tagsAttrLine = (tags) => `  <!-- tags:${tags.length ? ` ${tags.join(', ')}` : ''} -->`

/**
 * Parse "- **K-n title**：body" / "- **P-n title**：body" bullets from a lessons.md. An optional
 * `  <!-- tags: … -->` attribute line right below a bullet is parsed into `tags`; without one, tags
 * are derived from the title's 「（role）」 marker. The title is kept verbatim (WI-2026-0035).
 */
export function extractLessons(text) {
  const out = []
  // NOTE: `^\s*` can swallow blank lines before the bullet, so the tags attribute is captured as a
  // named group — do NOT locate it by splitting m[0] on newlines.
  const re = /^\s*-\s*\*\*((?:K|P)-\d+)\s*([^*]*?)\*\*\s*[：:]\s*(.*)(?:\n(?<attr>[ \t]*<!--\s*tags:.*?-->))?[ \t]*$/gm
  let m
  while ((m = re.exec(String(text || '')))) {
    const explicit = m.groups?.attr ? parseTagsAttr(m.groups.attr) : null
    const title = m[2].trim().slice(0, 120)
    out.push({ id: m[1].toUpperCase(), title, body: m[3].replace(/\s+/g, ' ').trim().slice(0, 400), tags: explicit !== null ? explicit : tagsFromTitle(title) })
  }
  return out
}

const LESSONS_FILE = (ws) => join(ticketsDir(ws), '_lessons', 'index.md')

/** Merge one ticket's lessons into tickets/_lessons/index.md. Idempotent per (ticket, id). */
export async function indexLessons(ws, id) {
  const t = await readTicket(ws, id)
  const text = t ? await readFile(join(t.dir, 'evidence', 'lessons.md'), 'utf8').catch(() => '') : ''
  const items = extractLessons(text)
  if (!items.length) return { indexed: 0 }
  const file = LESSONS_FILE(ws)
  await mkdir(join(file, '..'), { recursive: true })
  const cur = existsSync(file) ? await readFile(file, 'utf8') : '# 经验库 — 按工单汇总（由 ticket_transition 在 done 时自动写入）\n\n'
  // Drop a previous block for this ticket, then append the fresh one.
  const begin = `<!-- ${id}:begin -->`, end = `<!-- ${id}:end -->`
  const stripped = cur.replace(new RegExp(`\\n*${escapeRe(begin)}[\\s\\S]*?${escapeRe(end)}\\n*`, 'g'), '\n')
  const block = [begin, `## ${id} — ${t.fm.title || ''}`, '', `squad=${t.fm.squad} size=${t.fm.size || '?'} repo=${t.fm.repo || '?'}`, '',
    // WI-2026-0035: every indexed lesson carries a tags attribute (explicit → derived from title marker).
    // The attribute lives on its own line under the bullet — never inline, or it pollutes the body.
    ...items.map((it) => {
      const tags = Array.isArray(it.tags) && it.tags.length ? it.tags : tagsFromTitle(it.title)
      return `- **${it.id} ${it.title}**：${it.body}\n` + tagsAttrLine(tags)
    }), '', end, ''].join('\n')
  await atomicWrite(file, stripped.replace(/\s+$/, '') + '\n\n' + block)
  // WI-2026-0120 — 采纳台账接线（收口标注的闭环落点）：lessons.md 带 adopted 属性行的条目，
  // 折入同时登记进 tickets/_lessons/adoption.md（同票重折幂等；失败不阻断折入，采纳计数回 0）。
  let adopted = 0
  try {
    adopted = (await recordAdoption(ws, id, extractAdopted(text).rows)).records
  } catch { adopted = 0 }
  return { indexed: items.length, file, adopted }
}

const RESOLVED_FILE = (ws) => join(ticketsDir(ws), '_lessons', 'resolved.json')

/**
 * WI-2026-0035 — one-time migration (idempotent): give every lesson bullet in _lessons/index.md a
 * canonical `<!-- tags: … -->` attribute derived from its title's 「（role）」 marker (an existing
 * attribute line is normalized). Before the first write the file is backed up to
 * index.md.bak-YYYYMMDD so the migration is reversible; a second run changes nothing and writes
 * no second backup.
 */
export async function migrateLessonTags(ws) {
  const file = LESSONS_FILE(ws)
  if (!existsSync(file)) return { total: 0, tagged: 0, empty: 0, changed: 0, backup: null }
  const text = await readFile(file, 'utf8')
  const lines = text.split('\n')
  const TAGS_LINE = /^\s*<!--\s*tags:.*-->\s*$/
  let total = 0, tagged = 0, empty = 0
  const out = []
  for (let i = 0; i < lines.length;) {
    const b = lines[i].match(/^\s*-\s*\*\*((?:K|P)-\d+)\s*([^*]*?)\*\*\s*[：:]/)
    if (!b) { out.push(lines[i]); i += 1; continue }
    const bulletAt = i
    total += 1
    let existing = null
    if (bulletAt + 1 < lines.length && TAGS_LINE.test(lines[bulletAt + 1])) { existing = parseTagsAttr(lines[bulletAt + 1]); i = bulletAt + 2 }
    else { i = bulletAt + 1 }
    const tags = existing !== null ? existing : tagsFromTitle(b[2].trim().slice(0, 120))
    if (tags.length) tagged += 1; else empty += 1
    out.push(lines[bulletAt], tagsAttrLine(tags))
  }
  const next = out.join('\n')
  if (next === text) return { total, tagged, empty, changed: 0, backup: null }
  const backupPath = join(file, '..', `index.md.bak-${nowLocal().slice(0, 10).replace(/-/g, '')}`)
  await copyFile(file, backupPath)
  await atomicWrite(file, next)
  return { total, tagged, empty, changed: 1, backup: backupPath }
}

/**
 * Lessons marked resolved: `{ "P-5@WI-2026-0003": { "by": "lead", "note": "...", "at": "..." } }`.
 * Keyed by `id@from`; a bare `"P-5"` key resolves every P-5 across tickets.
 */
export async function readResolved(ws) {
  const file = RESOLVED_FILE(ws)
  if (!existsSync(file)) return {}
  try { return JSON.parse(await readFile(file, 'utf8')) } catch { return {} }
}
export async function markResolved(ws, keys, note) {
  const file = RESOLVED_FILE(ws)
  await mkdir(join(file, '..'), { recursive: true })
  const cur = await readResolved(ws)
  const at = nowLocal()
  for (const k of keys) cur[k] = { by: 'lead', note: String(note || '').slice(0, 200), at }
  await atomicWrite(file, JSON.stringify(cur, null, 2) + '\n')
  return Object.keys(cur).length
}

/**
 * Lessons worth re-surfacing for a new ticket: filtered (not resolved), de-duplicated by title
 * (newest ticket wins), and scored by squad / type / repo mentions with type weighted higher so a
 * `bug` ticket sees debugging lessons before feature-planning ones.
 */
export async function relevantLessons(ws, { squad, type, repo, roles }, limit = 6) {
  const file = LESSONS_FILE(ws)
  if (!existsSync(file)) return []
  const [text, resolved] = await Promise.all([readFile(file, 'utf8'), readResolved(ws)])
  // ROADMAP 4.6. `scope: 'title'` means the keyword only counts when it appears in the lesson
  // title — a `bug` ticket must not pull in a lesson whose body merely says "修了两个 bug".
  const kws = [
    { k: String(squad || '').toLowerCase(), w: 2, scope: 'all' },
    { k: String(type || '').toLowerCase(), w: 3, scope: 'title' },
    { k: repo ? basename(repo).toLowerCase() : '', w: 1, scope: 'all' },
  ].filter((x) => x.k)
  // WI-2026-0035: role weighting reads structured tags (fallback: the legacy title marker keeps
  // unmigrated entries matching) instead of scanning the title for 「（role）」 substrings.
  const queryRoles = (Array.isArray(roles) ? roles : []).map((r) => String(r).toLowerCase())
  const isResolved = (it, from) => resolved[`${it.id}@${from}`] !== undefined || resolved[it.id] !== undefined
  const seenTitle = new Map()
  const parts = text.split(/<!-- (WI-[^:]+):begin -->/).slice(1)
  for (let i = 0; i < parts.length; i += 2) {
    const from = parts[i]
    const body = parts[i + 1] || ''
    const header = (body.match(/^(squad=.*)$/m) || [])[1] || ''
    for (const it of extractLessons(body)) {
      if (isResolved(it, from)) continue
      const hayAll = `${header} ${it.title} ${it.body}`.toLowerCase()
      const hayTitle = it.title.toLowerCase()
      const score = kws.reduce((s, { k, w, scope }) => s + ((scope === 'title' ? hayTitle : hayAll).includes(k) ? w : 0), 0)
        + (lessonRolesOf(it).some((r) => queryRoles.includes(r)) ? 2 : 0)
      if (score === 0) continue
      // Later blocks are newer tickets; same title → keep the newer.
      seenTitle.set(it.title.toLowerCase(), { ...it, from, score })
    }
  }
  return [...seenTitle.values()].sort((a, b) => b.score - a.score).slice(0, limit)
    .map(({ score: _s, ...rest }) => rest)
}

/**
 * ROADMAP 10.7 — the flywheel's "evolve the digital human" step.
 * A lesson whose NORMALIZED title has appeared in an earlier ticket block gets promoted into that
 * role's SKILL.md 「常见坑速查」 section (role from the title's （role） marker; K only).
 * Returns what was promoted. Promotion is append-only and deduped by a marker comment.
 */
const ROLE_OF_TITLE = /（([a-z]+)）/i
const digitalHumansDir = () => (process.env.HOME ? join(process.env.HOME, '.dsh', 'digital-humans') : null)
const SKILL_FOR_ROLE = { dispatcher: 'aw-dispatcher', pm: 'aw-pm', architect: 'aw-architect', 'ui-designer': 'ui-designer', dev: 'aw-dev', reviewer: 'aw-reviewer', qa: 'aw-qa', release: 'aw-release' }
const normTitle = (t) => String(t).toLowerCase().replace(/（[^）]*）/g, '').replace(/\s+/g, ' ').trim()

/** Roles a lesson counts for: structured tags when present, else the legacy title marker
 *  (WI-2026-0035 — the fallback replicates the old ROLE_OF_TITLE semantics so unmigrated entries
 *  keep matching during the gradual rollout). */
const lessonRolesOf = (it) => {
  const tags = Array.isArray(it?.tags) ? it.tags.map((r) => String(r).toLowerCase()).filter(Boolean) : []
  if (tags.length) return [...new Set(tags)]
  const m = String(it?.title || '').match(ROLE_OF_TITLE)
  return m ? [m[1].toLowerCase()] : []
}

export async function promoteRecurringLessons(ws, currentId) {
  const DIGITAL_HUMANS_DIR = digitalHumansDir()
  if (!DIGITAL_HUMANS_DIR) return { promoted: [], reason: 'no HOME' }
  const file = LESSONS_FILE(ws)
  if (!existsSync(file)) return { promoted: [] }
  const text = await readFile(file, 'utf8')
  const parts = text.split(/<!-- ([^:]+):begin -->/).slice(1)
  // first-seen bookkeeping: normalized title → first ticket that carried it
  const firstSeen = new Map()
  const recurrences = []
  for (let i = 0; i < parts.length; i += 2) {
    const from = parts[i]
    const body = parts[i + 1] || ''
    for (const it of extractLessons(body)) {
      if (!it.id.startsWith('K')) continue
      const key = normTitle(it.title)
      if (!key) continue
      if (!firstSeen.has(key)) { firstSeen.set(key, from);; continue }
      // seen in an earlier ticket → this is a recurrence
      if (firstSeen.get(key) !== from && !recurrences.some((r) => r.key === key && r.from === from)) {
        recurrences.push({ key, from, it })
      }
    }
  }
  const promoted = []
  for (const { key, from, it } of recurrences) {
    const roles = lessonRolesOf(it) // structured tags; legacy title marker as fallback (WI-2026-0035)
    const skillDirs = roles.length ? roles : Object.keys(SKILL_FOR_ROLE)
    for (const role of skillDirs) {
      const dh = SKILL_FOR_ROLE[role]
      if (!dh) continue
      const skillDir = join(DIGITAL_HUMANS_DIR, dh, 'skills')
      if (!existsSync(skillDir)) continue
      // append to every SKILL.md of that role (they share the 常见坑 section); dedup by marker
      // skills/<name>/SKILL.md — one directory per skill (WI-0010 discovered this structure).
      for (const sub of existsSync(skillDir) ? readdirSync(skillDir) : []) {
        const fp = join(skillDir, sub, 'SKILL.md')
        if (!existsSync(fp)) continue
        let skill = await readFile(fp, 'utf8')
        const marker = `<!-- flywheel: ${key} -->`
        if (skill.includes(marker)) continue
        const line = `- ${marker} [${it.id}@${from}] **${it.title.replace(ROLE_OF_TITLE, '').trim()}**：${it.body.slice(0, 200)}`
        if (skill.includes('## 常见坑速查')) {
          skill = skill.replace(/(## 常见坑速查[^\n]*\n)/, `$1${line}\n`)
        } else {
          skill = skill.replace(/---\s*$/, `$&\n\n## 常见坑速查（来自 lessons）\n${line}\n`)
        }
        await (await import('node:fs/promises')).writeFile(fp, skill, 'utf8')
        // WI-2026-0035 fix: this used an undefined `f` — every real promotion crashed at this push
        // (the file was already written, but the promoted list was lost via transition's catch).
        promoted.push({ lesson: `${it.id}@${from}`, skill: `${dh}/${sub.replace('.SKILL.md', '')}` })
      }
    }
  }
  return { promoted }
}

/* ───────────────────────── WI-2026-0120: 采纳台账 + lessons 健康体检（只读） ───────────────────────── */

const ADOPTION_FILE = (ws) => join(ticketsDir(ws), '_lessons', 'adoption.md')
// 契约（docs/lessons-health.md §2）：adopted 标记必须是独立属性行（tags 行之下），行内写法不计——
// 行内写会被 extractLessons 当正文折入，独立属性行才能被机器识别且不污染折叠。
const ADOPTED_LINE = /^\s*<!--\s*adopted:\s*([^>]+?)\s*-->\s*$/
const ADOPTED_REF_RE = /^[KP]-\d+@WI-\d{4}-\d{3,}$/
const ADOPTION_HEADER = [
  '# 采纳台账 — lessons 注入 → 采纳记录（WI-2026-0120 起）',
  '',
  '> 由 indexLessons 收口折入时自动维护（幂等：同票重折整块覆盖，内容未变不写盘）；契约见 autowonder-bundle/docs/lessons-health.md §2。',
  '> 链路：ticket_init 返回 lessonHints（注入面）→ 调度员写进任务包 → 岗位在收口 lessons.md 对应条目下写属性行 → 折入时本台账自动落行。',
  '> 行格式：| 收口票 | 本票条目 | 采纳的 hint（id@来源票） | 时间 |',
].join('\n')
const BULLET_RE = /^\s*-\s*\*\*((?:K|P)-\d+)\s*([^*]*?)\*\*\s*[：:]/

/**
 * Parse `<!-- adopted: K-3@WI-2026-0003, P-5@WI-2026-0002 -->` attribute lines out of a ticket's
 * lessons.md. Each marker attaches to the nearest preceding K/P bullet; malformed refs and
 * inline (non-attribute-line) markers are ignored, so a badly placed marker can never corrupt
 * the fold — it just records nothing.
 */
export function extractAdopted(text) {
  const rows = []
  let cur = null
  for (const line of String(text || '').split('\n')) {
    const b = line.match(BULLET_RE)
    if (b) { cur = b[1].toUpperCase(); continue }
    const m = line.match(ADOPTED_LINE)
    if (!m || !cur) continue
    const adopted = m[1].split(',').map((s) => s.trim()).filter((s) => ADOPTED_REF_RE.test(s))
    if (adopted.length) rows.push({ lesson: cur, adopted })
  }
  return { rows }
}

/**
 * Merge one ticket's adoption rows into tickets/_lessons/adoption.md — same block mechanics as
 * indexLessons (strip the ticket's previous block, append the fresh one). No rows or unchanged
 * content → no write at all, so re-folds stay read-only for the ledger too.
 */
export async function recordAdoption(ws, ticketId, rows) {
  const clean = (Array.isArray(rows) ? rows : [])
    .map((r) => ({ lesson: String(r?.lesson || '').toUpperCase(), adopted: Array.isArray(r?.adopted) ? [...new Set(r.adopted.filter((x) => ADOPTED_REF_RE.test(x)))] : [] }))
    .filter((r) => /^[KP]-\d+$/.test(r.lesson) && r.adopted.length)
  const records = clean.reduce((n, r) => n + r.adopted.length, 0)
  const file = ADOPTION_FILE(ws)
  // R-2（0120 评审轮 1）：零行也要走 strip 路径——lessons.md 已删 adopted 行的重折必须清掉本票旧块
  // （有→无迁移）；文件不在场且零行才是真正的零写盘。
  if (!existsSync(file)) {
    if (!records) return { records: 0, changed: 0 }
    await mkdir(join(file, '..'), { recursive: true })
  }
  const cur = existsSync(file) ? await readFile(file, 'utf8') : ADOPTION_HEADER
  const begin = `<!-- ${ticketId}:begin -->`, end = `<!-- ${ticketId}:end -->`
  const stripped = cur.replace(new RegExp(`\\n*${escapeRe(begin)}[\\s\\S]*?${escapeRe(end)}\\n*`, 'g'), '\n').replace(/\s+$/, '')
  let next = `${stripped}\n`
  if (clean.length) {
    const ts = nowLocal()
    const block = [begin, '| 收口票 | 本票条目 | 采纳的 hint（id@来源票） | 时间 |', '|---|---|---|---|',
      ...clean.flatMap((r) => r.adopted.map((ref) => `| ${ticketId} | ${r.lesson} | ${ref} | ${ts} |`)), end].join('\n')
    next = `${stripped}\n\n${block}\n`
  }
  if (next === cur) return { records, changed: 0 }
  await atomicWrite(file, next)
  return { records, changed: 1 }
}

/** Adoption ledger stats for the health surface: block count = tickets, table rows = records. */
export async function readAdoption(ws) {
  const file = ADOPTION_FILE(ws)
  if (!existsSync(file)) return null
  const text = await readFile(file, 'utf8')
  const parts = text.split(/<!-- ([^:]+):begin -->/).slice(1)
  let tickets = 0, records = 0
  for (let i = 0; i < parts.length; i += 2) {
    tickets += 1
    records += (parts[i + 1] || '').split('\n').filter((l) => /^\|\s*WI-/.test(l)).length
  }
  return { file, tickets, records }
}

/** Query budget (bundle convention): one index readFile + one tickets/ readdir for dead-link checks.
 *  Path staleness is stat-only (existsSync), capped so a pathological index cannot stall a call. */
const STALE_CHECK_CAP = 500
const WI_TOKEN = /WI-\d{4}-\d{3,}/g
const REL_PATH_TOKEN = /(?<![\w./@-])([\w-]+(?:\/[\w.-]+)+\.(?:md|json|ya?ml|js|mjs|cjs|ts|tsx|py|txt|html|svg|sh))(?![\w-])/g
const ABS_PATH_TOKEN = /(?<![\w.-])(\/(?:[\w.-]+\/)*[\w.-]+)(?![\w-])/g
const normTitleHealth = (t) => String(t || '').toLowerCase().replace(/（[^）]*）/g, '').replace(/\s+/g, ' ').trim()

/**
 * WI-2026-0120 — read-only health check of tickets/_lessons/index.md. Grades every entry into
 * duplicate / dead-link / stale / healthy and never writes (readFile + readdir + stat only).
 * 口径（docs/lessons-health.md §1）：
 *   重复 = 跨票同题（normalizedTitle 去（role）标记后相同）或同票同编号多次折入（以后折入条目命名）；
 *   死链 = 正文/头部引用的完整票号在 tickets/ 无目录（含索引块源票已消失，整块条目连坐不计健康）；
 *   过期 = 头部 repo= 路径失效（块级，不连坐条目——项目没了教训仍在）或工作区内可核验路径失效
 *          （相对路径首段须是工作区真实条目、绝对路径须位于工作区内；/tmp 与外来相对路径不核）。
 */
export async function lessonsHealth(ws) {
  const file = LESSONS_FILE(ws)
  const out = {
    workspace: resolve(ws), file, totalTickets: 0, totalItems: 0,
    counts: { duplicate: 0, deadLink: 0, stale: 0, healthy: 0, archived: 0 },
    duplicates: [], deadLinks: [], stale: [], archived: [], healthy: 0, checkedAt: nowLocal(),
  }
  if (!existsSync(file)) return out
  const text = await readFile(file, 'utf8')
  const ticketIds = new Set((await readdir(ticketsDir(ws)).catch(() => [])))
  const blocks = []
  const parts = text.split(/<!-- ([^:]+):begin -->/).slice(1)
  // WI-2026-0128：归档段感知（0122 评审 P-1）——段界=`## 归档（死链块…）` 标题行位置。
  // 归档段带=标题后至第一个常规工单块（WI-* begin）之间：indexLessons 折入块恒追加文末，
  // 真实索引里常规工单块会在归档段之后恢复（WI-0113 起），其后照常体检不误判 archived；
  // 无段标题时判据不生效（archived 恒 0）。split 丢位置，偏移另取。
  const begins = [...text.matchAll(/<!-- ([^:]+):begin -->/g)]
  const archiveAt = text.search(/^## 归档（死链块/m)
  const firstWiAfter = archiveAt >= 0 ? begins.find((b) => /^WI-/.test(b[1]) && b.index > archiveAt) : null
  const archiveEnd = firstWiAfter ? firstWiAfter.index : Infinity
  for (let i = 0; i < parts.length; i += 2) {
    const body = parts[i + 1] || ''
    const at = begins[i / 2].index
    const archived = archiveAt >= 0 && at > archiveAt && at < archiveEnd
    blocks.push({ from: parts[i], body, items: extractLessons(body), archived })
  }
  out.totalTickets = blocks.length

  const titleGroups = new Map() // normalizedTitle → items
  const idGroups = new Map() // `${from} ${id}` → items（同票同编号）
  const implicated = new Set() // `${id}@${from}` item keys with at least one finding
  let staleChecks = 0
  let capped = false
  const checkPath = (p) => {
    if (staleChecks >= STALE_CHECK_CAP) { capped = true; return true }
    staleChecks += 1
    return existsSync(p)
  }

  for (const { from, body, items, archived } of blocks) {
    out.totalItems += items.length
    // WI-2026-0128：归档段块单列 archived——死链已归档处置（0122），语义是「按设计死亡」不是病灶：
    // 不参与 deadLink/stale/duplicate/healthy 体检；totalTickets/totalItems 保持全集口径（含归档段）
    // 如实申报，healthy 口径=活跃段无病灶条目（归档条目既非健康也非病灶）。
    if (archived) {
      out.counts.archived += 1
      out.archived.push(from)
      continue
    }
    const itemsOf = (iid) => items.filter((it) => it.id === iid).map((it) => ({ id: it.id, from }))
    // 死链（源票）：索引块的来源票目录已消失 → 整块条目连坐（出处不可考）。
    if (!ticketIds.has(from)) {
      out.deadLinks.push({ from, ref: from, where: 'header' })
      out.counts.deadLink += 1
      for (const it of items) implicated.add(`${it.id}@${from}`)
    }
    // 头部 repo= 失效：块级过期，不连坐条目（repo=? 为旧格式缺省，跳过）。R-1（0120 评审轮 1）：
    // 相对 repo= 一律锚定工作区根解析（isAbsolute 守卫——join 对绝对第二参数是拼接不是原值返回），
    // 与宿主进程 cwd 无关；报告 path 保持原文写法。
    const repoRef = (body.match(/^squad=.*\brepo=(\S+)$/m) || [])[1]
    const repoAbs = repoRef && repoRef !== '?' ? (isAbsolute(repoRef) ? repoRef : join(ws, repoRef)) : null
    if (repoAbs && !checkPath(repoAbs)) {
      out.stale.push({ from, path: repoRef, where: 'header-repo' })
      out.counts.stale += 1
    }
    // 逐行扫描：bullet 行切换归属条目；头部行（squad=/##）归 header。
    let curItem = null
    const seenRefs = new Set()
    for (const line of body.split('\n')) {
      const b = line.match(BULLET_RE)
      if (b) curItem = b[1].toUpperCase()
      const isHeaderLine = curItem === null || /^squad=/.test(line)
      const where = curItem ? 'body' : 'header'
      for (const ref of line.match(WI_TOKEN) || []) {
        const key = `${ref}@${curItem || ''}`
        if (seenRefs.has(key) || ref === from) continue
        seenRefs.add(key)
        if (!ticketIds.has(ref)) {
          const finding = { from, ref, where, ...(curItem ? { item: curItem } : {}) }
          out.deadLinks.push(finding)
          out.counts.deadLink += 1
          if (curItem) implicated.add(`${curItem}@${from}`)
        }
      }
      if (!isHeaderLine) {
        for (const m of line.matchAll(REL_PATH_TOKEN)) {
          const p = m[1]
          const firstSeg = p.split('/')[0]
          if (checkPath(join(ws, firstSeg)) && !checkPath(join(ws, p))) {
            out.stale.push({ from, path: p, where: 'body-path', ...(curItem ? { item: curItem } : {}) })
            out.counts.stale += 1
            if (curItem) implicated.add(`${curItem}@${from}`)
          }
        }
        for (const m of line.matchAll(ABS_PATH_TOKEN)) {
          const p = m[1]
          if (!p.startsWith(ws) || checkPath(p)) continue
          out.stale.push({ from, path: p, where: 'abs-path', ...(curItem ? { item: curItem } : {}) })
          out.counts.stale += 1
          if (curItem) implicated.add(`${curItem}@${from}`)
        }
      }
    }
    // 重复分组
    for (const it of items) {
      const nt = normTitleHealth(it.title)
      if (nt) {
        if (!titleGroups.has(nt)) titleGroups.set(nt, [])
        titleGroups.get(nt).push({ id: it.id, from, title: it.title })
      }
      const ik = `${from} ${it.id}`
      if (!idGroups.has(ik)) idGroups.set(ik, [])
      idGroups.get(ik).push({ id: it.id, from, title: it.title })
    }
  }
  for (const [nt, group] of titleGroups) {
    const froms = [...new Set(group.map((g) => g.from))]
    // R-3（0120 评审轮 1）：①口径=「跨票同题」（docs 契约原文）——单票组不算（同票同编号同题由②接住，
    // 双计消除）；跨票组照旧整组入发现。
    if (group.length < 2 || froms.length < 2) continue
    out.duplicates.push({ normalizedTitle: nt, froms, items: group.map(({ id, from }) => ({ id, from })) })
    out.counts.duplicate += 1
    for (const g of group) implicated.add(`${g.id}@${g.from}`)
  }
  for (const group of idGroups.values()) {
    if (group.length < 2) continue
    out.duplicates.push({ normalizedTitle: normTitleHealth(group[group.length - 1].title), froms: [...new Set(group.map((g) => g.from))], items: group.map(({ id, from }) => ({ id, from })) })
    out.counts.duplicate += 1
    for (const g of group) implicated.add(`${g.id}@${g.from}`)
  }
  // 健康条数按 bullet 计：同票同编号重复折入的两条 bullet 共享同一 item 键，均计入病灶。
  // 归档段块不计 healthy（0128：既非健康也非病灶，见 archived 面）。
  let healthyBullets = 0
  for (const b of blocks) {
    if (b.archived) continue
    for (const it of b.items) if (!implicated.has(`${it.id}@${b.from}`)) healthyBullets += 1
  }
  out.healthy = healthyBullets
  out.counts.healthy = out.healthy
  if (capped) out.caps = `stale 路径检查达上限 ${STALE_CHECK_CAP}，其后路径本轮未核（下轮调用续查）`
  const adoption = await readAdoption(ws)
  if (adoption) out.adoption = adoption
  return out
}

/**
 * ROADMAP 10.7 — the flywheel's "improve the process" step.
 * ruleGaps: reviewer/QA declare which charter/skill/CLAUDE.md rule was missing when they opened an
 * R/DEF. Records land in tickets/_lessons/rule-gaps.json; unresolved gaps surface in board rows via
 * listRuleGaps so the dispatcher cannot "forget" to route them.
 */
const RULE_GAPS_FILE = (ws) => join(ticketsDir(ws), '_lessons', 'rule-gaps.json')
export async function recordRuleGaps(ws, ticketId, gaps) {
  const file = RULE_GAPS_FILE(ws)
  await mkdir(join(file, '..'), { recursive: true })
  const cur = existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : { gaps: [] }
  for (const g of Array.isArray(gaps) ? gaps : []) {
    cur.gaps.push({ ticket: ticketId, rule: String(g.rule || '').slice(0, 120), source: String(g.source || '公约').slice(0, 60), at: nowLocal(), status: 'open' })
  }
  await atomicWrite(file, JSON.stringify(cur, null, 2) + '\n')
  return cur.gaps.filter((g) => g.status === 'open').length
}
export async function listRuleGaps(ws) {
  const file = RULE_GAPS_FILE(ws)
  if (!existsSync(file)) return []
  try { return JSON.parse(await readFile(file, 'utf8')).gaps.filter((g) => g.status === 'open') } catch { return [] }
}
export async function resolveRuleGap(ws, ticket, rule, opts = {}) {
  const file = RULE_GAPS_FILE(ws)
  if (!existsSync(file)) return 0
  const cur = JSON.parse(await readFile(file, 'utf8'))
  let n = 0
  for (const g of cur.gaps) if (g.ticket === ticket && (!rule || g.rule === rule)) {
    g.status = 'routed'
    // WI-2026-0051 — machine-readable routing destination (0022 gap: the dispatcher used to edit
    // the entry by hand first, then resolve to keep it). Omitted → no new keys, so pre-0051
    // entries round-trip byte-identically.
    if (opts.routedTo != null && String(opts.routedTo).trim()) g.routed_to = String(opts.routedTo).trim().slice(0, 120)
    if (opts.note != null && String(opts.note).trim()) g.note = String(opts.note).trim().slice(0, 120)
    n++
  }
  await atomicWrite(file, JSON.stringify(cur, null, 2) + '\n')
  return n
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/* ───────────────────────── change notification (ROADMAP 10.4) ───────────────────────── */

/**
 * Change notification. The store is context-free, so the HTTP layer registers either a callback
 * (onTicketChanged, legacy private-listener path) or — since WI-2026-0018 ④ — a bus hook via
 * setChangeBus(fn): the composition root (index.js) bridges it to ctx.emit so OTHER plugins can
 * ctx.on('autowonder/ticket-changed', …) instead of polling files. With no hook set (the default)
 * behavior is byte-identical to the pre-④ store; the legacy callback path is untouched.
 */
let changeListeners = []
export function onTicketChanged(fn) { changeListeners.push(fn); return () => { changeListeners = changeListeners.filter((f) => f !== fn) } }
let changeBus = null
export function setChangeBus(fn) { const prev = changeBus; changeBus = fn; return () => { if (changeBus === fn) changeBus = prev } }
function notifyTicketChanged(payload) {
  for (const fn of changeListeners) { try { fn(payload) } catch { /* a dead subscriber must not break writes */ } }
  if (changeBus) { try { changeBus(payload) } catch { /* a dead bus must not break writes */ } }
}

/* ───────────────────────── assumptions: accept / reject ───────────────────────── */

/**
 * Close an assumption A-n on behalf of the requester.
 * decision 'accept' → closed (requester confirms the default). 'reject' → closed and, when
 * `newTitle` is given, a follow-up ticket is created carrying the rejection note in its body.
 * WI-2026-0030 R-1 — `modes` is caller-injected like initTicket's 4th param (one-way dependency
 * preserved): the follow-up ticket validates against the ORIGINAL ticket's fm.mode (default it),
 * failing with the same ERR semantics as ticket_init; omitted → legacy behavior unchanged.
 */
export async function resolveAssumption(ws, id, { n, decision, note, newTitle, newSquad }, modes) {
  const dir = ticketDir(ws, id)
  return withLock(dir, async () => {
    if (decision !== 'accept' && decision !== 'reject') throw new Error('ERR_BAD_DECISION: decision 必须是 accept 或 reject')
    const reg = await readRegistry(dir)
    const item = reg.find((r) => r.prefix === 'A' && r.n === Number(n))
    if (!item) throw new Error(`ERR_UNKNOWN_ASSUMPTION: 假设 A-${n} 未登记`)
    if (item.status !== 'open') throw new Error(`ERR_ASSUMPTION_CLOSED: 假设 A-${n} 已是 ${item.status}`)
    const ts = nowLocal()
    item.status = 'closed'
    item.closed_by = 'human'
    item.closed_at = ts
    item.decision = decision
    item.close_note = String(note || '').slice(0, 300)
    await writeRegistry(dir, reg)
    const t = await readTicket(ws, id)
    await appendLog(dir, `| ${ts.slice(11, 19)} | human | 假设 A-${n} | ${decision === 'accept' ? '接受' : '推翻'}${note ? '：' + String(note).replace(/\|/g, '\\|').slice(0, 120) : ''} |`)
    notifyTicketChanged({ kind: 'assumption', id, status: t.fm.status, step: t.fm.step })
    const out = { id, assumption: `A-${n}`, decision, closed: true, openAssumptions: reg.filter((r) => r.prefix === 'A' && r.status === 'open').length }
    if (decision === 'reject' && newTitle) {
      const squads = await loadSquads(join(ws, 'squads'))
      const nextId = nextTicketId(ws, id)
      // WI-2026-0030 R-1 — inherit the original ticket's fm.mode (absent = default it, which
      // initTicket never writes back as a key) so the follow-up cannot escape the whitelist.
      const created = await initTicket(ws, squads, {
        id: nextId, title: newTitle, type: 'feature', squad: newSquad || t.fm.squad || 'standard',
        mode: t.fm.mode,
        repo: t.fm.repo,
        body: `# ${newTitle}\n\n## 背景\n需求方推翻了 ${id} 的假设 A-${n}：「${item.desc}」。\n\n## 需求方的意见\n${note || '（未填写）'}\n\n## 目标\n（待补：按上面的意见改什么）\n\n## 范围\n- 包含：\n- 不包含：\n\n## 验收标准\n1. \n`,
      }, modes)
      out.followUp = { id: nextId, dir: created.dir }
    }
    return out
  })
}

/** Next free WI-<year>-NNNN id, continuing the series of `likeId`'s year (falls back to the current year). */
function nextTicketId(ws, likeId) {
  const root = ticketsDir(ws)
  const year = (WID_RE.test(String(likeId || '')) ? String(likeId).split('-')[1] : String(new Date().getFullYear()))
  const ids = existsSync(root) ? readdirSync(root).filter((x) => WID_RE.test(x) && x.startsWith(`WI-${year}`)) : []
  const max = ids.reduce((m, x) => Math.max(m, Number(x.split('-')[2]) || 0), 0)
  return `WI-${year}-${String(max + 1).padStart(4, '0')}`
}

export { withLock, atomicWrite, nowLocal, join as pathJoin, STATUSES, ASSIGNEES, SQUADS, SIZES, PREFIXES, BLOCKING_PREFIXES, SKILL_FOR_ROLE, parseMiniYaml }
