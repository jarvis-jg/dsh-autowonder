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
import { withLock, atomicWrite, nowLocal, readTicket, serializeFrontmatter } from './ticket-store.js'

/* ───────────────────────── shared helpers ───────────────────────── */

const WID_RE = /^WI-\d{4}-\d{3,}$/
const ticketDir = (ws, id) => {
  if (!WID_RE.test(id)) throw new Error(`ERR_BAD_TICKET_ID: 工单 ID 不合法：${id}（应为 WI-YYYY-NNNN）`)
  return join(ws, 'tickets', id)
}

/** Remote repo forms: http(s)/ssh/file URLs or scp-like git@host:path. Registration skips local checks for these (V3). */
const REMOTE_RE = /^(https?|ssh|file):\/\//i
const isRemoteRepo = (repo) => REMOTE_RE.test(repo) || repo.startsWith('git@')

function gitRun(cwd, args, timeout = 30000) {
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
