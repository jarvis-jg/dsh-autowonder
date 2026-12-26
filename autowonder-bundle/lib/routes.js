/**
 * HTTP route handlers as pure functions: `handle(request, deps) → { code, body }`.
 *
 * The Host adapter in index.js only translates req/res into and out of this, so
 * every route can be unit-tested without a web server. `deps` carries the store
 * functions and the workspace list so tests can inject fakes.
 */
import { basename, join } from 'node:path'
import { existsSync } from 'node:fs'
import {
  board, readTicket, initTicket, loadSquads, resolveWorkspace, resolveAssumption, readLessonsIndex, lossless,
} from './ticket-store.js'
import {
  listProjects, saveProject, deleteProject, readProject,
  prepareWorkspace, previewStart, previewStop, previewStatus, validateProject,
} from './project-store.js'

const BAD = (msg) => ({ code: 400, body: { error: msg } })

/** Default deps bound to the real store; tests pass their own. */
export function defaultDeps(ctx) {
  return {
    board, readTicket, initTicket, loadSquads, resolveWorkspace, resolveAssumption,
    squadsFor: (ws) => loadSquads(join(ws, 'squads')),
    readLessons: (ws) => readLessonsIndex(ws),
    // WI-2026-0014 injection points (8): projects registry + workspace copy + preview lifecycle
    listProjects, saveProject, deleteProject, readProject,
    prepareWorkspace, previewStart, previewStop, previewStatus,
    defaultWorkspace: () => ctx?.get?.('workingDirectory')?.cwd || process.cwd(),
    listWorkspaces: () => {
      const list = ctx?.get?.('workspaceRegistry')?.list?.() || []
      return list.map((w) => ({ path: w.path || w.directory || w.cwd, title: w.title })).filter((w) => w.path)
    },
  }
}

/**
 * @param {{method:string, path:string, query:URLSearchParams, body?:any}} request
 * @param {ReturnType<typeof defaultDeps>} deps
 * @returns {Promise<{code:number, body:any}>}
 */
export async function handle(request, deps) {
  const { method, path: sub, query, body } = request
  const r = (code, body) => ({ code, body: lossless(body) })

  if (method === 'POST' && sub === '/assumption') {
    const b = body || {}
    if (!b.workspace || !b.id || b.n == null) return BAD('workspace, id, n required')
    return r(200, await deps.resolveAssumption(deps.resolveWorkspace(b.workspace), b.id, {
      n: b.n, decision: b.decision, note: b.note, newTitle: b.newTitle, newSquad: b.newSquad,
    }))
  }

  if (method === 'POST' && sub === '/ticket') {
    const b = body || {}
    if (!b.workspace || !b.title || !b.squad || !b.repo) return BAD('workspace, title, squad, repo required')
    const workspace = deps.resolveWorkspace(b.workspace)
    return r(200, await deps.initTicket(workspace, await deps.squadsFor(workspace), b))
  }

  if (method === 'GET' && sub === '/board-all') {
    const groups = []
    for (const w of deps.listWorkspaces()) {
      if (!w.path || !existsSync(w.path)) continue
      try {
        const b = await deps.board(deps.resolveWorkspace(w.path))
        if (b.tickets.length) groups.push({ workspace: w.path, title: w.title || basename(w.path), tickets: b.tickets })
      } catch { /* workspace dir unreadable: skip */ }
    }
    return r(200, { groups })
  }

  if (method === 'GET' && sub === '/lessons') {
    const q = (query?.get('q') || '').toLowerCase().trim()
    const kind = query?.get('kind') || ''
    const idx = await deps.readLessons(deps.resolveWorkspace(query?.get('workspace') || deps.defaultWorkspace?.()))
    const items = idx.items
      .filter((x) => !kind || x.kind === kind)
      .filter((x) => !q || `${x.title} ${x.body} ${x.from}`.toLowerCase().includes(q))
    return r(200, { tickets: idx.tickets, total: idx.items.length, items })
  }

  if (method === 'GET' && sub === '/board') {
    const workspace = query?.get('workspace')
    if (!workspace) return BAD('workspace required')
    return r(200, await deps.board(deps.resolveWorkspace(workspace)))
  }

  if (method === 'GET' && sub === '/ticket') {
    const workspace = query?.get('workspace')
    const id = query?.get('id')
    if (!workspace || !id) return BAD('workspace and id required')
    return r(200, await deps.readTicket(deps.resolveWorkspace(workspace), id))
  }

  /* ───────────────────────── WI-2026-0014: projects / preview / workspace ───────────────────────── */

  if (method === 'GET' && sub === '/projects') {
    const workspace = query?.get('workspace')
    if (!workspace) return BAD('workspace required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, { workspace: wsx, projects: await deps.listProjects(wsx) })
  }

  if (method === 'POST' && sub === '/projects') {
    const b = body || {}
    if (!b.workspace || !b.project) return BAD('workspace, project required')
    const wsx = deps.resolveWorkspace(b.workspace)
    const project = await validateProject(wsx, b.project) // save-time validation → store errors surface as 400
    if (b.dryRun === true) return r(200, { ok: true, project, warnings: project.warnings }) // A-3: board 校验按钮
    return r(200, await deps.saveProject(wsx, project))
  }

  if (method === 'DELETE' && sub === '/projects') {
    const workspace = query?.get('workspace')
    const id = query?.get('id')
    if (!workspace || !id) return BAD('workspace and id required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, await deps.deleteProject(wsx, id))
  }

  if (method === 'POST' && sub === '/preview') {
    const b = body || {}
    if (!b.workspace || !b.id || !b.action) return BAD('workspace, id, action required')
    const wsx = deps.resolveWorkspace(b.workspace)
    if (b.action === 'start') return r(200, await deps.previewStart(wsx, b.id, b.options || {}))
    if (b.action === 'stop') return r(200, await deps.previewStop(wsx, b.id))
    return BAD(`ERR_BAD_ACTION: action 不合法：${b.action}（可用：start / stop）`)
  }

  if (method === 'GET' && sub === '/preview') {
    const workspace = query?.get('workspace')
    const id = query?.get('id')
    if (!workspace || !id) return BAD('workspace and id required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, await deps.previewStatus(wsx, id))
  }

  if (method === 'POST' && sub === '/workspace') {
    const b = body || {}
    if (!b.workspace || !b.id) return BAD('workspace, id required')
    const wsx = deps.resolveWorkspace(b.workspace)
    return r(200, await deps.prepareWorkspace(wsx, b.id, { project: b.project, force: b.options?.force }))
  }

  return { code: 404, body: { error: 'not found' } }
}

/** Catch store errors into a 400 so the adapter stays a one-liner. */
export async function handleSafe(request, deps) {
  try {
    return await handle(request, deps)
  } catch (err) {
    return { code: 400, body: { error: err instanceof Error ? err.message : String(err) } }
  }
}
