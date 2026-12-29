import { homedir } from 'node:os'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { aggregateAll, resolveWorkspaceList } from './lib/workspaces.js'
import { ticketsCsv } from './lib/csv.js'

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

  // WI-2026-0101 — 工作区清单与看板 /board-all 同源：机会式读宿主根作用域 workspaceRegistry
  //（同 autowonder-bundle lib/routes.js listWorkspaces 的访问式样，不 import 其内部模块）；
  // 注册表缺席/为空/异常 → 单工作区 fallback（config.workspacePath 或 cwd，AC2 兼容契约）。
  const workspaces = resolveWorkspaceList(ctx?.get?.('workspaceRegistry'), workspacePath)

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
    const result = aggregateAll({ home, workspaces, cache })
    const first = result.workspaces[0]
    snapshot = {
      generatedAt: new Date().toISOString(),
      buildMs: Date.now() - started,
      reason,
      scanned: result.scanned,
      cached: cache.size,
      // 兼容契约（WI-2026-0101）：单工作区语义字段保留——取注册表序第一区（fallback 即
      // config.workspacePath），foot.source 与旧消费方不变；多区全景看 workspaces[]。
      workspacePath,
      sessionsDir: first?.sessionsDir ?? null,
      ticketsDir: first?.ticketsDir ?? null,
      ...result,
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
          const csv = ticketsCsv(data)
          res.statusCode = 200
          res.setHeader('content-type', 'text/csv; charset=utf-8')
          res.setHeader('content-disposition', 'attachment; filename="ticket-usage.csv"')
          res.setHeader('cache-control', 'no-store')
          res.end(csv)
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
