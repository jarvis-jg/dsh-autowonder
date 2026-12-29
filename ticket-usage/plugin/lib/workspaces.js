/**
 * WI-2026-0101 — 流量统计全局化：多工作区清单解析与聚合。
 *
 * 工作区清单来源契约（AC5，与看板 /board-all 同源）：
 * autowonder-bundle lib/routes.js 的 listWorkspaces()（WI-2026-0043）机会式读宿主根作用域的
 * workspaceRegistry 服务（DSH v3 存储：reg.list() + reg.environments.mainDirectory(
 * w.defaultEnvironmentId)，legacy path/directory/cwd 字段兜底，按 path 去重）。本插件不
 * import autowonder-bundle 内部模块（插件边界），在 index.js 以同一访问式样
 * ctx.get('workspaceRegistry') 读取，解析逻辑收敛到 resolveWorkspaceList——两侧对齐方式：
 * 同一注册表服务 + 同一解析式样；注册表服务由宿主提供，两侧各自防御式读取，漂移由
 * ticket-usage 本测试与 bundle 侧测试分别锁定。
 *
 * 降级契约（AC2 兼容）：注册表缺席 / list 不是函数 / 清单为空 / 抛异常 / 条目全无可用 path
 * 时，退回单工作区 fallback（config.workspacePath，缺省 process.cwd()）——即本票之前的单区
 * 行为，绝不因注册表不可用而静默清零用量。
 *
 * 聚合语义契约（AC1）：逐工作区独立 readTicketRoster(tickets/)+foldAll(sessions)+attribute，
 * 产出按「工作区实例」扁平合并——每条工单带 workspace（展示标题）与 workspacePath（复合
 * 维度），跨工作区同票号（如两区各有 WI-2026-0001）= 两条实例，互不覆盖；棒次（runs）
 * 同样携带 workspace 维度。另附 workspaces[] 逐区摘要（path/title/目录/scanned/分区 summary）
 * 与全量 summary 求和、days 按日合并。
 *
 * 缓存契约：fold-cache 键按工作区 slug 加前缀（namespacedCache）——不同工作区的同名会话
 * 目录不共享记录，互不串写；cache.size 仍为全部条目数（index.js 的 cached 口径不变）。
 */
import { basename, join } from 'node:path'
import { workspaceSessionDir, workspaceSlug, readTicketRoster, foldAll, attribute } from './fold.js'

/**
 * Resolve the workspace list the same way board-all's listWorkspaces does.
 * @param {object|null} reg  the host workspaceRegistry service (v3) or null
 * @param {string} fallbackPath  config.workspacePath (or cwd) used when the registry is
 *   absent/empty/broken — preserves the pre-0101 single-workspace behavior
 * @returns {Array<{path:string, title:string}>}
 */
export function resolveWorkspaceList(reg, fallbackPath) {
  const entries = []
  try {
    const list = typeof reg?.list === 'function' ? reg.list() : []
    const byPath = new Map()
    for (const w of Array.isArray(list) ? list : []) {
      const paths = new Set()
      const envId = w?.defaultEnvironmentId
      const main = envId ? reg?.environments?.mainDirectory?.(envId) : undefined
      if (typeof main === 'string' && main) paths.add(main)
      for (const legacy of [w?.path, w?.directory, w?.cwd]) {
        if (typeof legacy === 'string' && legacy) paths.add(legacy)
      }
      for (const path of paths) {
        // title 归一化：注册表条目无 title 时回退目录名（aggregateAll/CSV 的展示值恒为字符串）
        if (!byPath.has(path)) byPath.set(path, { path, title: w.title || basename(path) })
      }
    }
    entries.push(...byPath.values())
  } catch {
    // 注册表不可用/抛异常：宽容降级，绝不把清单解析变成异常
  }
  if (entries.length) return entries
  return typeof fallbackPath === 'string' && fallbackPath
    ? [{ path: fallbackPath, title: basename(fallbackPath) }]
    : []
}

/** View of the shared fold cache namespaced by workspace slug (get/set only — foldAll's surface). */
export function namespacedCache(cache, prefix) {
  return {
    get: (key) => cache.get(prefix + key),
    set: (key, value) => cache.set(prefix + key, value),
  }
}

const SUMMARY_KEYS = ['sessions', 'ticketSessions', 'ticketInputTokens', 'ticketOutputTokens', 'ticketCalls', 'dispatcherSessions', 'dispatcherTokens', 'nonTicketSessions', 'nonTicketTokens']

/**
 * Fold + attribute every workspace independently, then merge into one snapshot payload.
 *
 * @param {object} opts
 * @param {string} opts.home  DSH home (~), session dirs derive as ~/.dsh/sessions/--<slug>--
 * @param {Array<{path:string, title?:string}>} opts.workspaces  from resolveWorkspaceList
 * @param {Map<string, {mtime:number, record:object}>} opts.cache  shared fold cache (namespaced per workspace)
 */
export function aggregateAll({ home, workspaces, cache }) {
  const list = (Array.isArray(workspaces) ? workspaces : [])
    .filter((w) => w && typeof w.path === 'string' && w.path)
  const tickets = []
  const days = new Map()
  const runs = { dispatcher: [], nonTicket: [], otherRoots: [] }
  const summary = {}
  for (const k of SUMMARY_KEYS) summary[k] = 0
  const perWorkspace = []
  let scanned = 0

  for (const w of list) {
    const title = w.title || basename(w.path)
    const sessionsDir = workspaceSessionDir(home, w.path)
    const ticketsDir = join(w.path, 'tickets')
    const roster = readTicketRoster(ticketsDir)
    const { sessions: raw, scanned: n } = foldAll({
      sessionsDir,
      roster,
      cache: namespacedCache(cache, `${workspaceSlug(w.path)}/`),
    })
    scanned += n
    // 复制后再盖工作区维度：foldAll 可能直接返回缓存共享的 record，绝不原地改缓存对象。
    const sessions = raw.map((s) => ({ ...s, workspace: title, workspacePath: w.path }))
    const result = attribute(sessions, roster)
    for (const t of result.tickets) tickets.push({ ...t, workspace: title, workspacePath: w.path })
    for (const d of result.days) {
      const acc = days.get(d.date)
      if (acc) {
        acc.ticketTokens += d.ticketTokens
        acc.ticketCalls += d.ticketCalls
        acc.dispatcherTokens += d.dispatcherTokens
        acc.otherTokens += d.otherTokens
      } else {
        days.set(d.date, { ...d })
      }
    }
    for (const k of SUMMARY_KEYS) summary[k] += result.summary[k] || 0
    runs.dispatcher.push(...result.runs.dispatcher)
    runs.nonTicket.push(...result.runs.nonTicket)
    runs.otherRoots.push(...result.runs.otherRoots)
    perWorkspace.push({ path: w.path, title, sessionsDir, ticketsDir, scanned: n, ...result.summary })
  }

  tickets.sort((a, b) => String(a.id).localeCompare(String(b.id)) || String(a.workspacePath).localeCompare(String(b.workspacePath)))
  return {
    tickets,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    summary,
    runs,
    workspaces: perWorkspace,
    scanned,
  }
}
