import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { readTicketRoster, foldAll, attribute, workspaceSessionDir } from './lib/fold.js'
import { resolveDailyBudget, budgetView } from './lib/budget.js'

export const name = 'ticket-usage'
export const inject = ['webServer']

const ROUTE_PREFIX = '/ticket-usage'
const REFRESH_MS = 60_000

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

export async function apply(ctx, config) {
  const home = homedir()
  const workspacePath = typeof config?.workspacePath === 'string' && config.workspacePath.trim()
    ? config.workspacePath.trim()
    : process.cwd()
  const stateDir = typeof config?.stateDir === 'string' && config.stateDir.trim()
    ? config.stateDir.trim()
    : join(home, '.dsh', 'ticket-usage')
  if (!existsSync(stateDir)) mkdirSync(stateDir, { recursive: true })
  const cacheFile = join(stateDir, 'fold-cache.json')
  const ticketsDir = join(workspacePath, 'tickets')
  const sessionsDir = workspaceSessionDir(home, workspacePath)

  /** sessionId -> { mtime, record } */
  const cache = new Map()
  try {
    if (existsSync(cacheFile)) {
      const parsed = JSON.parse(readFileSync(cacheFile, 'utf8'))
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v.mtime === 'number' && v.record && typeof v.record === 'object') cache.set(k, v)
        }
      }
    }
  } catch {
    // corrupt cache: start cold
  }

  let snapshot = null
  let snapshotAt = 0
  let inflight = null
  let lastError = null
  let lastBudgetWarn = null

  function persistCache() {
    try {
      const obj = Object.fromEntries(cache)
      const tmp = `${cacheFile}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(obj))
      renameSync(tmp, cacheFile)
    } catch (err) {
      ctx.logger?.warn?.(`ticket-usage: cache persist failed: ${String(err)}`)
    }
  }

  async function rebuild(reason = 'manual') {
    const started = Date.now()
    const roster = readTicketRoster(ticketsDir)
    const { sessions, scanned } = foldAll({ sessionsDir, roster, cache })
    const result = attribute(sessions, roster)
    // Daily budget is read where the summary is assembled, so an env change
    // takes effect on the next rebuild. Warn only when the rejected value
    // changes, so a stale bad env does not spam the log every minute.
    const cfg = resolveDailyBudget(process.env?.DAILY_BUDGET_TOKENS, (msg) => {
      if (msg === lastBudgetWarn) return
      lastBudgetWarn = msg
      ctx.logger?.warn?.(`ticket-usage: ${msg}`)
    })
    const budget = budgetView(result.days, cfg.budget)
    snapshot = {
      generatedAt: new Date().toISOString(),
      buildMs: Date.now() - started,
      reason,
      scanned,
      cached: cache.size,
      workspacePath,
      sessionsDir,
      ticketsDir,
      ...result,
      budget,
      exceeded: budget.ratio >= 1,
      // WI-2026-0047: explicit circuit-breaker field for the dispatcher side
      // (SKILL reads this name; same >= edge as `exceeded`, kept for the
      // WI-2026-0032 watch-loop consumers).
      budgetExceeded: budget.ratio >= 1,
    }
    snapshotAt = Date.now()
    lastError = null
    persistCache()
    return snapshot
  }

  function current(force) {
    if (force || !snapshot || Date.now() - snapshotAt > REFRESH_MS) {
      if (!inflight) {
        inflight = rebuild(force ? 'refresh' : 'auto').catch((err) => {
          lastError = err instanceof Error ? err.message : String(err)
          ctx.logger?.warn?.(`ticket-usage: rebuild failed: ${lastError}`)
          return null
        }).finally(() => {
          inflight = null
        })
      }
      return inflight.then((next) => next || snapshot)
    }
    return Promise.resolve(snapshot)
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: ROUTE_PREFIX,
    handler: async (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, { error: 'owner access required' })
        return
      }
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const subpath = url.pathname.slice(ROUTE_PREFIX.length) || '/'
      try {
        if (req.method === 'GET' && subpath === '/summary') {
          const force = url.searchParams.get('refresh') === '1'
          const data = await current(force)
          if (!data) {
            sendJson(res, 503, { error: lastError || 'usage snapshot unavailable' })
            return
          }
          sendJson(res, 200, data)
          return
        }
        if (req.method === 'GET' && subpath === '/export.csv') {
          const data = await current(false)
          if (!data) {
            sendJson(res, 503, { error: lastError || 'usage snapshot unavailable' })
            return
          }
          const esc = (v) => {
            let s = String(v ?? '')
            if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
            return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
          }
          const head = ['ticket', 'title', 'size', 'status', 'runs', 'input_tokens', 'output_tokens', 'calls', 'pm_in', 'dev_in', 'reviewer_in', 'qa_in', 'release_in', 'first', 'last']
          const lines = [head.join(',')]
          for (const t of data.tickets) {
            const r = t.roles || {}
            lines.push([
              t.id, t.meta.title, t.meta.size, t.meta.status, t.runs.length,
              t.inputTokens, t.outputTokens, t.calls,
              r.pm?.inputTokens ?? 0, r.dev?.inputTokens ?? 0, r.reviewer?.inputTokens ?? 0, r.qa?.inputTokens ?? 0, r.release?.inputTokens ?? 0,
              t.first ? new Date(t.first).toISOString() : '', t.last ? new Date(t.last).toISOString() : '',
            ].map(esc).join(','))
          }
          res.statusCode = 200
          res.setHeader('content-type', 'text/csv; charset=utf-8')
          res.setHeader('content-disposition', 'attachment; filename="ticket-usage.csv"')
          res.setHeader('cache-control', 'no-store')
          res.end(lines.join('\n'))
          return
        }
        sendJson(res, 404, { error: `Unknown ticket-usage route: ${req.method} ${subpath}` })
      } catch (err) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) })
      }
    },
  }), 'ticket-usage: http routes')

  // Warm the cache in the background so the first panel open is instant.
  current(false).catch(() => {})
}
