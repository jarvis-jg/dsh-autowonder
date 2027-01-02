/**
 * HTTP route handlers as pure functions: `handle(request, deps) → { code, body }`.
 *
 * The Host adapter in index.js only translates req/res into and out of this, so
 * every route can be unit-tested without a web server. `deps` carries the store
 * functions and the workspace list so tests can inject fakes.
 */
import { basename, join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import {
  board, readTicket, initTicket, transition, loadSquads, resolveWorkspace, resolveAssumption, readLessonsIndex, lossless,
  atomicWrite, withLock, nowLocal,
  listRuleGaps,
} from './ticket-store.js'
import {
  listProjects, saveProject, deleteProject, readProject,
  prepareWorkspace, previewStart, previewStop, previewStatus, validateProject,
} from './project-store.js'
import { loadModes, saveMode, deleteMode, validateMode } from './mode-store.js'
import { readConfig, saveConfig } from './autowonder-config.js'
// WI-2026-0110 — 工单配置全局单源（升级范围 2026-12-29）：readConfig/saveConfig 的默认绑定改为
// 全局版本（bundle 数据目录 .data/config.json + 旧 per-workspace 文件一次性迁移），契约见
// lib/global-config.js 与本票 evidence/design-notes.md §3。调用方（routes）按 defaultWorkspace
// 优先排序传入迁移候选；per-workspace autowonder-config.js 模块保留（迁移读旧文件复用其净化语义）。
import { readGlobalConfig, saveGlobalConfig } from './global-config.js'
// WI-2027-0003 — 管理面只读数据面（ADR-0007 R3-backend）：角色/技能扫描 store + 工作空间并发
// 覆盖层读半（契约=tickets/WI-2027-0002/evidence/api-contract.md §1；实现逐条对账见本票
// evidence/code-delivery.md）。
// WI-2027-0010 — 二期写面（契约 §3.1-3.4 详设）：角色文件备份原子写 + 流水线 yaml 校验写 +
// 覆盖写链（写半与 0003 读半同模块对称）；guardrails=校验拒写→备份先行（0137 式样）→原子写→
// 生效提示；契约逐条对账表见本票 evidence/code-delivery.md。
import { scanAgents, ROLES_REL_DIR, AGENT_ID_RE, agentStatusOf, groupOf, referencedModesOf, sectionsOf, skillRefsOf, delegationTargetsOf, fmValue, OVER_LIMIT_BYTES } from './agents-store.js'
import { scanSkills, SKILLS_REL_DIR } from './skills-store.js'
import { readWorkspaceOverride, saveWorkspaceOverride, resolvedConcurrency } from './workspace-config.js'
import { writeAgent } from './agents-write.js'
import { writeSquad } from './squads-write.js'

const BAD = (msg) => ({ code: 400, body: { error: msg } })

/* ───────────────────────── WI-2026-0065 (ADR-0004 D1): row domains ───────────────────────── */

/**
 * 路由子路径 → 所属 row 的域划分（一 bundle 多 row 的挂载真源）。
 * - 主行挂载传 `allow: mainRowSubs()`，可选行域不进主行 handler——关掉可选行后请求落回主行
 *   前缀（最长前缀匹配回退）时得到 404，不形成假开关；
 * - 可选行挂载传 `allow: ROW_SUBS.<row>`，各自只处理自己域内的子路径；
 * - `handle(request, deps)` 不传 opts 时行为与拆分前逐字节一致（全量路由，既有测试零改动）。
 */
export const ROW_SUBS = {
  projects: new Set(['/projects', '/preview', '/workspace']),
  modes: new Set(['/modes']),
  backlog: new Set(['/backlog', '/backlog/open']),
  // WI-2026-0067（ADR-0004 D3）：/config = 工单配置页读写（settings 行行域内，rows/settings.js 追加挂载前缀）。
  settings: new Set(['/concurrency', '/config']),
  // WI-2027-0003（ADR-0007 R3-backend）：管理面三页只读端点（rows/agents.js 挂载五前缀；
  // 关行 → 主行 allow 守卫 404，无假开关；契约 GET /agents/:id 记法适配为 GET /agent?id=）。
  // WI-2027-0010：+三写面子路径（/squad 单数=单实体写面，同 PUT /agent 记法；/config/resolved
  // 多段前缀经 row-mount remap slice('/autowonder') 全路径映射，先于 settings 行 /config 前缀
  // 最长前缀匹配命中）。
  admin: new Set(['/agents', '/agent', '/skills', '/squads', '/workspaces', '/squad', '/workspace-config', '/config/resolved']),
}

/** 主行（工单核心）的路由域：/rows 行状态 + 工单/看板/经验/规范缺口 + SSE /events（宿主层特判，域表收全）。 */
const MAIN_SUBS = new Set(['/rows', '/events', '/assumption', '/ticket', '/board-all', '/lessons', '/board', '/rule-gaps'])
export const mainRowSubs = () => MAIN_SUBS

/** Default deps bound to the real store; tests pass their own. */
export function defaultDeps(ctx) {
  return {
    board, readTicket, initTicket, loadSquads, resolveWorkspace, resolveAssumption,
    squadsFor: (ws) => loadSquads(join(ws, 'squads')),
    readLessons: (ws) => readLessonsIndex(ws),
    // WI-2026-0024: read-only rule-gap reader (open entries only, see ticket-store.js)
    listRuleGaps,
    // WI-2026-0014 injection points (8): projects registry + workspace copy + preview lifecycle
    listProjects, saveProject, deleteProject, readProject,
    prepareWorkspace, previewStart, previewStop, previewStatus,
    // WI-2026-0030 injection points: modes registry. `profileProbe` overrides the digital-human
    // existence probe (DR-1) for tests; production leaves it unset → the default probe reads
    // `<ws>/.agents/roles/<id>.md` (WI-2027-0021 真源切换，旧 ~/.dsh profile.json 探测退役).
    loadModes, saveMode, deleteMode, validateMode,
    // WI-2026-0067 injection points: 工单配置 store（workspace 根 autowonder.json，契约见该票
    // evidence/api-contract.md §1-2；WI-2026-0110 起绑定全局单源 lib/global-config.js）。Tests
    // inject fakes for readConfig/saveConfig; production keeps the real defaults below.
    // `notifyConfigChanged` 缺省不设——POST /config 成功后 typeof
    // 判定调用（index.js 注入 ctx.emit('autowonder/config-changed')，SSE 联动看板徽章）。
    readConfig: readGlobalConfig, saveConfig: saveGlobalConfig,
    // WI-2027-0003 injection points: 管理面只读 store（角色/技能扫描 + 工作空间覆盖层读半）。
    // Tests inject fakes or point scanAgents at fixture workspaces; production keeps the real
    // defaults below. E5 全局读走零参 readConfig（上同绑定）= 不触发迁移（0110 R-3 口径）。
    scanAgents, scanSkills, readWorkspaceOverride,
    // WI-2027-0010 injection points: 二期写面 store（角色文件备份原子写 + 流水线 yaml 校验写 +
    // 覆盖写链写半）。Tests inject fakes; production keeps the real defaults below.
    writeAgent, writeSquad, saveWorkspaceOverride,
    // WI-2026-0031 injection points: backlog markdown store (tickets/_backlog.md, 文件即状态) and
    // the open-trigger seam — initTicket + 首棒 transition with the same parameters the值守 S2
    // duty uses. Tests inject fakes for readBacklog/writeBacklog/initTicket/transition;
    // production keeps the defaults below.
    readBacklog, writeBacklog, transition,
    // WI-2026-0074 — defaultWorkspace 锚定 v3 注册表（workspaceRegistry → 主工作区 mainDirectory），
    // cwd 降为最终 fallback；解析不到注册表时宽容降级（与旧实现行为等价）。根因实锤：ctx.get
    // ('workingDirectory') 是 @deepseek-ai/dsh-working-directory 的 WorkingDirectoryService 实例——
    // 只有 defaultDirectory 属性与 get(session)/set/ensure/host 方法，没有 cwd 字段（cordis Service
    // 基类亦无）→ 旧写法 `?.cwd` 恒 undefined，恒走 process.cwd()；运行服务器语境下进程 cwd 是宿主
    // 启动目录而非注册工作区根 → /config、/lessons 等缺省解析错工作区（0067 配置页分区①空显 +
    // 配置落错目录的「项目/模式配置丢失」表象）。HTTP 路由无 session 语境（workingDirectory.get
    // (session) 是会话级语义），故锚定注册表是正解；legacy path/directory/cwd 字段兜底顺序与
    // listWorkspaces（WI-2026-0043）一致。mainDirectory 不做 existsSync 过滤——注册表是权威源，
    // 不可读时由各路由的读侧行为兜底（/board-all 式 skip 或 readConfig 报错），不在此吞错。
    // WI-2026-0110 — 默认锚点语义升级（两段：可解析优先，否则首条）。宿主 WorkspaceRegistry
    // default(resolveDirectory) 是 **async** API（app.asar 实读）：defaultWorkspaceId 可解析 →
    // 该实体；空悬 ID（设计内状态，schema 注释 "retained after its registration is deleted"）→
    // undefined **不回退**。resolver 传 throw——杜绝宿主全新空库分支创建 Documents 工作区的副作用，
    // 异常一律吸收回落首条。首条语义 = 持久注册序头部（追加工作区不改序 ⇒ 解析稳定，回归测试
    // test/workspace-default.test.js「追加不翻转」）。无注册表/异常仍宽容降级 process.cwd()（0074 保持）。
    defaultWorkspace: async () => {
      try {
        const reg = ctx?.get?.('workspaceRegistry')
        if (reg && typeof reg.default === 'function') {
          const entity = await reg.default(async () => { throw new Error('plugin never provides a default-directory resolver') })
          const envId = entity?.defaultEnvironmentId
          const main = envId ? reg?.environments?.mainDirectory?.(envId) : undefined
          for (const p of [main, entity?.path, entity?.directory, entity?.cwd]) {
            if (typeof p === 'string' && p) return p
          }
        }
      } catch { /* 空悬 ID / 宿主 default() 异常：回落首条，绝不把缺省解析变成 500 */ }
      try {
        const reg = ctx?.get?.('workspaceRegistry')
        const list = typeof reg?.list === 'function' ? reg.list() : []
        for (const w of Array.isArray(list) ? list : []) {
          const envId = w?.defaultEnvironmentId
          const main = envId ? reg?.environments?.mainDirectory?.(envId) : undefined
          for (const p of [main, w?.path, w?.directory, w?.cwd]) {
            if (typeof p === 'string' && p) return p
          }
        }
      } catch { /* 注册表不可用/抛异常：宽容降级，绝不把缺省解析变成 500 */ }
      return process.cwd()
    },
    // WI-2026-0043 — workspace storage v3 (DSH 0.4.0): Workspace.path is gone; the main
    // directory lives in the registry's environments table. Read the v3 canonical source
    // first, keep the legacy fields as fallbacks, and dedupe by path across workspaces
    // (v3 allows several workspaces to share one main directory → duplicate board groups).
    listWorkspaces: () => {
      const reg = ctx?.get?.('workspaceRegistry')
      const list = reg?.list?.() || []
      const byPath = new Map()
      for (const w of list) {
        const paths = new Set()
        const envId = w?.defaultEnvironmentId
        const main = envId ? reg?.environments?.mainDirectory?.(envId) : undefined
        if (typeof main === 'string' && main) paths.add(main)
        for (const legacy of [w?.path, w?.directory, w?.cwd]) {
          if (typeof legacy === 'string' && legacy) paths.add(legacy)
        }
        for (const path of paths) {
          if (!byPath.has(path)) byPath.set(path, { path, title: w.title })
        }
      }
      return [...byPath.values()]
    },
    // WI-2026-0065 — row 状态快照（GET /rows）：读 Cordis Loader 的当前行树，只披露 autowonder
    // 域的行。loader 服务由宿主根作用域 provide（cordis-plugin-loader），ctx.get 沿树向上解析，
    // 机会式读取（不进 inject：loader 未就绪时挂载会被 Intercept.await 拖住）。看板页据此过滤
    // 可选行页签（AC3：关行 → 页签消失，开行恢复）。
    rowsState: () => {
      const loader = ctx?.get?.('loader')
      if (!loader || typeof loader.entries !== 'function') return { available: false, rows: [] }
      const rows = []
      for (const entry of loader.entries()) {
        const id = entry?.options?.id
        if (typeof id !== 'string' || !(id === 'autowonder' || id.startsWith('autowonder-'))) continue
        if (entry.options.group) continue
        rows.push({ id, name: entry.options.name, enabled: !entry.disabled })
      }
      return { available: true, rows }
    },
  }
}

/* ───────────────────────── WI-2026-0024: rule gaps (read-only) ───────────────────────── */

/**
 * WI-2026-0024 — filter rule gaps by routing status. Canonical implementation; the web client
 * keeps a `__pure` inline copy only of the COUNT helper it needs (openGapTotalOf below), because
 * the server applies this filter before responding. status 'all' → a copy of every gap passed in;
 * anything else (default 'open') → only entries with status==='open'. Never throws on junk input.
 */
export function filterRuleGaps(gaps, status) {
  const list = Array.isArray(gaps) ? gaps : []
  return status === 'all' ? list.slice() : list.filter((g) => g && g.status === 'open')
}

/**
 * WI-2026-0024 — count open gaps from a /rule-gaps response payload: aggregate shape
 * {groups:[{gaps}]}, single-workspace shape {gaps} — or null when the shape is unusable so the
 * header badge can degrade silently (not rendered, board unaffected). The browser copy lives in
 * client.js `__pure`; test/rule-gaps.test.js drift-checks lib vs client on fixtures.
 */
export function openGapTotalOf(payload) {
  if (!payload || typeof payload !== 'object') return null
  if (Array.isArray(payload.groups)) {
    return payload.groups.reduce((n, g) => n + (g && Array.isArray(g.gaps) ? g.gaps.length : 0), 0)
  }
  if (Array.isArray(payload.gaps)) return payload.gaps.length
  return null
}

/* ───────────────────────── WI-2026-0036: global concurrency budget ───────────────────────── */

/**
 * WI-2026-0036 — 活跃模型流估算口径（**上界近似**，宁可高估不低报）：
 *   activeModelStreams = S 规模在途票数×1 + M/L 规模在途票数×1 + 常驻 1（值守会话，巡检已并入）。
 * 背景：DSH 的子代理树跨会话不可见——每个数字人会话看不到其他会话进程内的真实模型流，
 * 精确点数不可得；「票面在途票 + 常驻值守」是唯一可得的近似。偏保守是刻意的：已完成/取消
 * 的票不占流、票间存在排队等待，真实流数大概率低于该估计，所以绝不能低报。
 * 在途判定：status ≠ done 且 ≠ cancelled（含 intake/blocked，乃至缺 status 的错误行——同样
 * 的高估偏向）。S 与 M/L 同权重 1：SKILL 预算规则未按规模区分占流，口径里分开写只为保留
 * 日后改权重的位置。预算 5 来自 SKILL「全局并发预算与限流降速」：集中式水位 3 槽 + 专票
 * 会话同时活跃 ≤2，withinBudget 取 ≤（贴线 5/5 算在预算内）。
 */
export const CONCURRENCY_BUDGET = 5
export const RESIDENT_MODEL_STREAMS = 1

/** In-flight ticket count from one ticket list: status ≠ done/cancelled; junk entries skipped. */
export function inFlightOf(tickets) {
  return (Array.isArray(tickets) ? tickets : [])
    .filter((t) => t && t.status !== 'done' && t.status !== 'cancelled').length
}

/**
 * WI-2026-0036 — canonical estimation. Payload shapes: aggregate `{groups:[{tickets}]}` (what
 * GET /concurrency builds across workspaces) or single-board `{tickets}`. Unusable shape → null
 * so the header badge can degrade silently (same seam as openGapTotalOf above).
 */
export function activeModelStreamsOf(payload) {
  if (!payload || typeof payload !== 'object') return null
  const lists = Array.isArray(payload.groups)
    ? payload.groups.map((g) => (g && Array.isArray(g.tickets)) ? g.tickets : [])
    : Array.isArray(payload.tickets) ? [payload.tickets] : null
  if (!lists) return null
  return lists.reduce((n, ts) => n + inFlightOf(ts), 0) + RESIDENT_MODEL_STREAMS
}

/**
 * Board view-model: { activeModelStreams, budget, withinBudget } — or null when unusable.
 * WI-2026-0067（ADR-0004 D3 / 契约 §3）：budget 参数化——不传 = CONCURRENCY_BUDGET（默认 5，
 * 既有调用与测试零改动）；GET /concurrency 路由传「主工作区 autowonder.json 现读值」，估算
 * 口径（上界=在途+常驻 1）不变，徽章/KPI 客户端零改动联动。DR-4：budget 取主工作区配置值，
 * 聚合在途流跨工作区（单用户主工作区场景影响极小，徽章文案标「估算」）。
 */
export function concurrencyOf(payload, budget = CONCURRENCY_BUDGET) {
  const streams = activeModelStreamsOf(payload)
  if (streams == null) return null
  return { activeModelStreams: streams, budget, withinBudget: streams <= budget }
}

/* ───────────────────────── WI-2026-0031: backlog（tickets/_backlog.md，文件即状态） ───────────────────────── */

/**
 * 待办池是值守循环 S2 引擎的数据源（需求方往池里加需求=主要供给渠道）。格式契约：现有
 * markdown 表格解析与回写——两个受管区块（「## 待消化」S 条目表、「## 待专票会话」M 条目表）
 * 之外的所有行（标题/维护规则/暂存条件票/已完成归档）逐字保留；受管表格按原表头重排，
 * 缺表头/分隔行时补规范形。条目 id 是解析期位置号（S-1、M-1…），不落盘——单用户
 * owner-only 页面 + withLock 串行下，增删后 id 顺移是可接受取舍（evidence/QA 清单已注明）。
 * 「## 已开票」区是本票新增的格式扩展：`- ~~标题~~ → WI-xxxx（时间 开票）`，与文末归档区
 * 同款写法——「待开票/已开票→工单链接」的状态映射进文件本身，值守的维护习惯不变。
 */
export const backlogPath = (ws) => join(ws, 'tickets', '_backlog.md')
const BACKLOG_PRIOS = ['P0', 'P1', 'P2', 'P3']
const backlogPrio = (v) => (BACKLOG_PRIOS.includes(v) ? v : 'P2')
const BACKLOG_P_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 }
const BACKLOG_HEADER_S = '| 优先级 | 规模 | squad | 标题 | 来源 |'
const BACKLOG_SEP_S = '|---|---|---|---|---|'
const BACKLOG_HEADER_M = '| 优先级 | 规模 | 标题 | 说明 |'
const BACKLOG_SEP_M = '|---|---|---|---|'
/** 值守 S2 同款判定：P0 与授权类不自动开票（手动点击也守这条——票体约束）。 */
const BACKLOG_AUTH_RE = /授权/

const backlogSectionOf = (h) =>
  /^##\s*待消化/.test(h) ? 'S'
    : /^##\s*待专票会话/.test(h) ? 'M'
      : /^##\s*已开票/.test(h) ? 'opened' : null // 暂存/归档等区块不解析、不改写
const isTableRow = (line) => /^\s*\|/.test(line)
const isTableSep = (line) => /^\s*\|[\s:|-]+\|\s*$/.test(line)
const rowCells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
const unpipe = (s) => String(s ?? '').replace(/\\\|/g, '|')
const pipe = (s) => String(s ?? '').replace(/\|/g, '\\|')

/** 解析一条「已开票」登记行：`- ~~标题~~ → WI-2026-0000（… 开票）`；不匹配 → null。 */
function parseOpenedLine(line) {
  const m = line.match(/^\s*-\s+~~(.+?)~~\s*→\s*(WI-\d{4}-\d+)\s*(?:（(.*?)）)?\s*$/)
  return m ? { title: unpipe(m[1]), ticketId: m[2], at: m[3] || '' } : null
}

/**
 * Pure parser: markdown text → { lines, sections, entries, opened }。
 * entries：S/M 两表条目（id=区块内 1 起位置号，缺列容错）；opened：已开票登记行；
 * sections：受管区块行号区间（回写定位用）。未知区块（暂存/归档）不进任何输出。
 */
export function parseBacklog(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const headerIdx = []
  lines.forEach((l, i) => { if (/^##\s/.test(l)) headerIdx.push(i) })
  const sections = []
  headerIdx.forEach((start, k) => {
    const key = backlogSectionOf(lines[start])
    if (key) sections.push({ key, header: lines[start], start, end: (k + 1 < headerIdx.length ? headerIdx[k + 1] - 1 : lines.length - 1) })
  })
  const entries = []
  const opened = []
  let s = 0, m = 0
  for (const sec of sections) {
    for (let i = sec.start + 1; i <= sec.end; i++) {
      if (sec.key === 'opened') {
        const o = parseOpenedLine(lines[i])
        if (o) opened.push(o)
        continue
      }
      const line = lines[i]
      if (!isTableRow(line) || isTableSep(line)) continue
      const c = rowCells(line)
      if (c[0] === '优先级') continue // 表头行（容错：缺分隔行的表格）
      if (c.every((x) => x === '')) continue
      if (sec.key === 'S') entries.push({ id: `S-${++s}`, section: 'S', priority: backlogPrio(c[0]), size: c[1] || 'S', squad: c[2] || 'solo', title: unpipe(c[3]), source: unpipe(c[4] || ''), status: 'open' })
      else entries.push({ id: `M-${++m}`, section: 'M', priority: backlogPrio(c[0]), size: c[1] || 'M', title: unpipe(c[2]), note: unpipe(c[3] || ''), status: 'open' })
    }
  }
  return { lines, sections, entries, opened }
}

const backlogRowS = (e) => `| ${pipe(e.priority)} | ${pipe(e.size)} | ${pipe(e.squad)} | ${pipe(e.title)} | ${pipe(e.source)} |`
const backlogRowM = (e) => `| ${pipe(e.priority)} | ${pipe(e.size)} | ${pipe(e.title)} | ${pipe(e.note)} |`

/** 一个受管区块的规范形：原区块头 + 原表头（缺则补规范表头）+ 原分隔行（缺则补）+ 新数据行。 */
function rebuildBlock(lines, sec, rows) {
  const body = lines.slice(sec.start + 1, sec.end + 1)
  const oldHeader = body.find((l) => isTableRow(l) && rowCells(l)[0] === '优先级')
  const oldSep = body.find(isTableSep)
  return [
    lines[sec.start], '',
    oldHeader || (sec.key === 'S' ? BACKLOG_HEADER_S : BACKLOG_HEADER_M),
    oldSep || (sec.key === 'S' ? BACKLOG_SEP_S : BACKLOG_SEP_M),
    ...rows,
  ]
}

/**
 * 回写（pure）：S/M 受管区块原地重排；openedAppend 的登记行追加进「已开票」区（区块内最后
 * 一个非空行之后）——无该区时建在「## 已完成归档」前，连归档区也没有就追加文末。
 * 其余每一行逐字保留。sEntries/mEntries 缺省 = 沿用 parsed.entries（原位改写的场景）。
 */
export function serializeBacklog(parsed, { sEntries, mEntries, openedAppend = [] } = {}) {
  const lines = parsed.lines
  const managed = parsed.sections.filter((x) => x.key === 'S' || x.key === 'M').sort((a, b) => a.start - b.start)
  const openedSec = parsed.sections.find((x) => x.key === 'opened')
  const openedLines = openedAppend.map((o) => `- ~~${pipe(o.title)}~~ → ${o.ticketId}（${o.at} 开票）`)
  const out = []
  let cur = 0
  const emitTo = (i) => { while (cur < i) out.push(lines[cur++]) }
  for (const sec of managed) {
    emitTo(sec.start)
    const rows = sec.key === 'S'
      ? (sEntries ?? parsed.entries.filter((e) => e.section === 'S')).map(backlogRowS)
      : (mEntries ?? parsed.entries.filter((e) => e.section === 'M')).map(backlogRowM)
    out.push(...rebuildBlock(lines, sec, rows))
    // 保留区块尾部的空行（区块与下一标题之间的视觉分隔）
    let tail = sec.end
    while (tail > sec.start && lines[tail].trim() === '') out.push(lines[tail--])
    cur = sec.end + 1
  }
  if (openedLines.length && openedSec) {
    emitTo(openedSec.start)
    let insert = openedSec.start
    for (let i = openedSec.start + 1; i <= openedSec.end; i++) if (lines[i].trim() !== '') insert = i + 1
    emitTo(insert)
    out.push(...openedLines)
    cur = insert
  } else if (openedLines.length) {
    const archiveIdx = lines.findIndex((l) => /^##\s*已完成归档/.test(l))
    const at = archiveIdx >= 0 ? archiveIdx : lines.length
    emitTo(at)
    out.push('', '## 已开票', ...openedLines)
    cur = at
  }
  emitTo(lines.length)
  return out.join('\n')
}

const BACKLOG_SKELETON = `# 待办池（AutoWonder 看板维护）

> 维护规则：值守循环每轮按优先级取 S 条目自动开票（判定表齐备）全链推进；M 条目待需求方专票会话；【条件票】四出口 C 暂存；已完成条目移至文末归档。

## 待消化（S 条目，值守按序自动开票）

${BACKLOG_HEADER_S}
${BACKLOG_SEP_S}

## 待专票会话（M 条目，需求方看板按钮开启）

${BACKLOG_HEADER_M}
${BACKLOG_SEP_M}

## 已开票

## 已完成归档
`

/** 默认文件 IO：读不到 → null；写走 atomicWrite（tmp+rename）。测试可整对注入替换。 */
async function readBacklog(ws) {
  const f = backlogPath(ws)
  return existsSync(f) ? readFile(f, 'utf8') : null
}
function writeBacklog(ws, text) { return atomicWrite(backlogPath(ws), text) }

/** 写路径统一锁+解析+回写：mutate 原位改 parsed 并返回 serialize 计划与响应体；skip 则只读返回。 */
async function backlogWrite(ws, deps, mutate) {
  return withLock(`backlog:${ws}`, async () => {
    const raw = await deps.readBacklog(ws)
    const created = raw == null
    const parsed = parseBacklog(created ? BACKLOG_SKELETON : raw)
    const plan = mutate(parsed) || {}
    if (plan.skip) return plan.skip
    await deps.writeBacklog(ws, serializeBacklog(parsed, plan))
    return plan.out
  })
}

/** GET 视图：条目带状态（待开票/已开票→工单链接）+ 值守联动计数（在途/待消化）。 */
async function backlogView(ws, deps) {
  const raw = await deps.readBacklog(ws)
  const parsed = parseBacklog(raw ?? '')
  const openedByTitle = new Map(parsed.opened.map((o) => [o.title.trim(), o]))
  let tickets = []
  if (raw != null) { try { tickets = (await deps.board(ws)).tickets || [] } catch { /* board 不可用：状态降级为已开票登记行为准 */ } }
  const boardByTitle = new Map(tickets.filter((t) => t && t.title).map((t) => [t.title, t.id]))
  const entries = parsed.entries
    .map((e) => {
      const hit = openedByTitle.get(e.title.trim())
      if (hit) return { ...e, status: 'opened', ticketId: hit.ticketId }
      const bid = boardByTitle.get(e.title) // 值守/调度员在页面外开的同题票：也标已开票（best-effort）
      if (bid) return { ...e, status: 'opened', ticketId: bid, viaBoard: true }
      return e
    })
    .sort((a, b) => (a.section === b.section ? BACKLOG_P_RANK[a.priority] - BACKLOG_P_RANK[b.priority] : a.section === 'S' ? -1 : 1))
  return {
    workspace: ws, file: backlogPath(ws), fileMissing: raw == null,
    entries,
    counts: {
      total: entries.length,
      open: entries.filter((e) => e.status === 'open').length,
      digest: entries.filter((e) => e.section === 'S' && e.status === 'open').length,
      opened: entries.filter((e) => e.status === 'opened').length,
    },
    inFlight: inFlightOf(tickets),
  }
}

/** POST：加 S 条目（description 必填在路由层；priority/squad 缺省 P2/solo）。 */
async function backlogAdd(ws, { title, priority, squad, source }, deps) {
  const squadMap = await deps.squadsFor(ws)
  if (!squadMap[squad]) throw new Error(`ERR_UNKNOWN_SQUAD: 未知 squad：${squad}（可用：${Object.keys(squadMap).join(' / ')}）`)
  return backlogWrite(ws, deps, (parsed) => {
    const sEntries = parsed.entries.filter((e) => e.section === 'S')
    const entry = { id: `S-${sEntries.length + 1}`, section: 'S', priority, size: 'S', squad, title, source, status: 'open' }
    return { sEntries: [...sEntries, entry], out: { action: 'created', entry, total: sEntries.length + 1 + parsed.entries.filter((e) => e.section === 'M').length } }
  })
}

/** PATCH：改优先级/标题（至少一项在路由层；条目 id 不存在 → ERR_BACKLOG_UNKNOWN）。 */
async function backlogPatch(ws, id, patch, deps) {
  return backlogWrite(ws, deps, (parsed) => {
    const entry = parsed.entries.find((e) => e.id === id)
    if (!entry) throw new Error(`ERR_BACKLOG_UNKNOWN: 待办条目不存在：${id}（先 GET /backlog 看当前 id——增删后位置号会顺移）`)
    if (patch.priority != null) {
      const p = String(patch.priority)
      if (!BACKLOG_PRIOS.includes(p)) throw new Error(`ERR_BACKLOG_BAD_PRIORITY: 优先级不合法：${p}（${BACKLOG_PRIOS.join(' / ')}）`)
      entry.priority = p
    }
    if (patch.title != null) {
      const t = String(patch.title).trim()
      if (!t) throw new Error('ERR_BACKLOG_BAD_TITLE: 标题不能为空')
      entry.title = t
    }
    return { out: { action: 'updated', entry, total: parsed.entries.length } }
  })
}

/** DELETE：从池中移除一条（不影响已开的工单）。 */
async function backlogDelete(ws, id, deps) {
  return backlogWrite(ws, deps, (parsed) => {
    const idx = parsed.entries.findIndex((e) => e.id === id)
    if (idx < 0) throw new Error(`ERR_BACKLOG_UNKNOWN: 待办条目不存在：${id}（先 GET /backlog 看当前 id——增删后位置号会顺移）`)
    const [entry] = parsed.entries.splice(idx, 1)
    return { out: { action: 'deleted', id, total: parsed.entries.length } }
  })
}

/**
 * 「立即开票」（单次单条明确意图）：值守 S2 同参数开票路径——initTicket（auto 编号、repo=工作区、
 * squad/size/priority 取自条目、modes 注入同 POST /ticket）+ 首棒 transition（intake/intake/
 * dispatcher）。护栏（票体约束，手动点击也守）：P0/授权类拒绝（ERR_BACKLOG_AUTH_REQUIRED，走
 * 调度员专票）；已在「已开票」区的条目拒绝（ERR_BACKLOG_ALREADY_OPENED，防双击双开）。
 * M 条目 squad 缺省 fullchain（调度员 SKILL 惯例：squad 不确定 → fullchain）。开票成功后把
 * 登记行落进「已开票」区；登记落盘失败不吞票——带 marked:false 警告返回（避免重复开票）。
 */
async function backlogOpen(ws, id, deps) {
  return withLock(`backlog:${ws}`, async () => {
    const raw = await deps.readBacklog(ws)
    const parsed = parseBacklog(raw ?? BACKLOG_SKELETON)
    const entry = parsed.entries.find((e) => e.id === id)
    if (!entry) throw new Error(`ERR_BACKLOG_UNKNOWN: 待办条目不存在：${id}（先 GET /backlog 看当前 id——增删后位置号会顺移）`)
    const hit = parsed.opened.find((o) => o.title.trim() === entry.title.trim())
    if (hit) throw new Error(`ERR_BACKLOG_ALREADY_OPENED: 条目已开过票：${hit.ticketId}（单次单条，不重复开）`)
    if (entry.priority === 'P0' || BACKLOG_AUTH_RE.test(`${entry.title} ${entry.source || ''} ${entry.note || ''}`)) {
      throw new Error('ERR_BACKLOG_AUTH_REQUIRED: P0/授权类条目不自动开票（值守 S2 同款判定）——请在「交付调度员」会话里专票处理')
    }
    const squad = entry.section === 'M' ? 'fullchain' : (entry.squad || 'solo')
    const size = ['S', 'M', 'L'].includes(entry.size) ? entry.size : (entry.section === 'M' ? 'M' : 'S')
    const origin = entry.section === 'M' ? (entry.note || '') : (entry.source || '')
    const args = {
      title: entry.title, type: 'feature', squad, size, priority: entry.priority,
      repo: ws, // S2 同款：工作区即目标仓
      body: `# ${entry.title}\n\n## 背景\n- 来源：待办池 ${entry.id}（优先级 ${entry.priority}${origin ? `，${origin}` : ''}）\n\n## 目标\n- ${entry.title}\n`,
    }
    const created = await deps.initTicket(ws, await deps.squadsFor(ws), args, await deps.loadModes(ws))
    const first = await deps.transition(ws, { id: created.id, status: 'intake', step: 'intake', assignee: 'dispatcher', size, summary: `看板「立即开票」（值守 S2 同款）：来自待办池 ${entry.id}` })
    let marked = true, markError
    try {
      await deps.writeBacklog(ws, serializeBacklog(parsed, { openedAppend: [{ title: entry.title, ticketId: created.id, at: nowLocal() }] }))
    } catch (e) { marked = false; markError = e instanceof Error ? e.message : String(e) }
    const out = { action: 'opened', ticket: { id: created.id, title: entry.title }, squad, size, warnings: created.warnings || [], transition: { to: first.to, at: first.at } }
    if (!marked) { out.marked = false; out.warning = `开票成功但「已开票」登记落盘失败（请人工在 _backlog.md 补一行，否则页面仍显示待开票）：${markError}` }
    return out
  })
}

/**
 * @param {{method:string, path:string, query:URLSearchParams, body?:any}} request
 * @param {ReturnType<typeof defaultDeps>} deps
 * @param {{allow?: Set<string>, rows?: () => any}} [opts] — allow: 本挂载点的路由域（不传 =
 *   全量，兼容既有测试与直调）；rows: rowsState 注入点（缺省用 deps.rowsState）。
 * @returns {Promise<{code:number, body:any}>}
 */
export async function handle(request, deps, opts = {}) {
  const { method, path: sub, query, body } = request
  const r = (code, body) => ({ code, body: lossless(body) })

  // WI-2026-0065 — 行域守卫：本挂载点只处理自己域内的子路径。放在最前，域外一律 404
  //（与原尾部 not found 同形），既不泄漏其他行的路由，也不给关掉的行留兜底实现。
  const allow = opts.allow
  if (allow && !allow.has(sub)) return { code: 404, body: { error: 'not found' } }

  if (method === 'GET' && sub === '/rows') {
    const read = opts.rows || deps.rowsState
    return r(200, typeof read === 'function' ? await read() : { available: false, rows: [] })
  }

  if (method === 'POST' && sub === '/assumption') {
    const b = body || {}
    if (!b.workspace || !b.id || b.n == null) return BAD('workspace, id, n required')
    const workspace = deps.resolveWorkspace(b.workspace)
    // WI-2026-0030 R-1: inject modes so the reject+newTitle auto-ticket path validates like POST /ticket (DEC-3).
    return r(200, await deps.resolveAssumption(workspace, b.id, {
      n: b.n, decision: b.decision, note: b.note, newTitle: b.newTitle, newSquad: b.newSquad,
    }, await deps.loadModes(workspace)))
  }

  if (method === 'POST' && sub === '/ticket') {
    const b = body || {}
    if (!b.workspace || !b.title || !b.squad || !b.repo) return BAD('workspace, title, squad, repo required')
    const workspace = deps.resolveWorkspace(b.workspace)
    // WI-2026-0030: inject the modes registry so initTicket validates fm.mode → mode.squads (DEC-3).
    return r(200, await deps.initTicket(workspace, await deps.squadsFor(workspace), b, await deps.loadModes(workspace)))
  }

  if (method === 'GET' && sub === '/board-all') {
    // WI-2026-0110 — 默认锚点标记：defaultWorkspace() 可解析 → 值；不可解析 → null（绝不把
    // process.cwd() 降级值标成默认）。客户端据 defaultWorkspace 显示绑定；additive，旧客户端零影响。
    const defaultWs = await deps.defaultWorkspace?.()
    const defaultAnchor = typeof defaultWs === 'string' && defaultWs && defaultWs !== process.cwd() ? defaultWs : null
    const groups = []
    for (const w of deps.listWorkspaces()) {
      if (!w.path || !existsSync(w.path)) continue
      try {
        const b = await deps.board(deps.resolveWorkspace(w.path))
        if (b.tickets.length) groups.push({ workspace: w.path, title: w.title || basename(w.path), tickets: b.tickets })
      } catch { /* workspace dir unreadable: skip */ }
    }
    return r(200, { groups, defaultWorkspace: defaultAnchor })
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

  /* ───────────────────────── WI-2026-0024: GET /rule-gaps ───────────────────────── */

  /**
   * Read-only view of tickets/_lessons/rule-gaps.json via the injected listRuleGaps.
   * - `workspace` given → that workspace only: { workspace, status, total, gaps }
   * - `workspace` omitted → aggregate across registered workspaces (one fetch feeds the
   *   header badge, mirroring /board-all): { status, total, groups:[{ workspace, title, gaps }] }
   * `status` is 'open' (default) or 'all'; unreadable workspaces are skipped, never fatal.
   */
  if (method === 'GET' && sub === '/rule-gaps') {
    const status = query?.get('status') || 'open'
    if (status !== 'open' && status !== 'all') return BAD('ERR_BAD_STATUS: status 必须是 open 或 all')
    const workspace = query?.get('workspace')
    if (workspace) {
      const wsx = deps.resolveWorkspace(workspace)
      const gaps = filterRuleGaps(await deps.listRuleGaps(wsx), status)
      return r(200, { workspace: wsx, status, total: gaps.length, gaps })
    }
    const groups = []
    for (const w of deps.listWorkspaces()) {
      if (!w.path || !existsSync(w.path)) continue
      try {
        const gaps = filterRuleGaps(await deps.listRuleGaps(deps.resolveWorkspace(w.path)), status)
        groups.push({ workspace: w.path, title: w.title || basename(w.path), gaps })
      } catch { /* workspace unreadable: skip */ }
    }
    return r(200, { status, total: openGapTotalOf({ groups }), groups })
  }

  /* ───────────────────────── WI-2026-0036: GET /concurrency ───────────────────────── */

  /**
   * Global active-model-stream estimate for the board header badge, computed from the ticket
   * boards themselves (see the口径 comment on activeModelStreamsOf above). One aggregate pass
   * across registered workspaces mirroring /board-all: missing dirs and throwing boards are
   * skipped, never fatal. Takes no parameters; always 200 — an empty platform still reports
   * the resident streams.
   */
  if (method === 'GET' && sub === '/concurrency') {
    const groups = []
    for (const w of deps.listWorkspaces()) {
      if (!w.path || !existsSync(w.path)) continue
      try {
        const b = await deps.board(deps.resolveWorkspace(w.path))
        if (Array.isArray(b.tickets)) groups.push({ workspace: w.path, title: w.title || basename(w.path), tickets: b.tickets })
      } catch { /* workspace unreadable: skip */ }
    }
    // WI-2026-0067 — budget 值源 = 主工作区 autowonder.json 现读（契约 §3）：每次请求读文件，
    // 保存即时生效。读不到（无 defaultWorkspace）/文件缺失/损坏/语义垃圾 → 回落 CONCURRENCY_
    // BUDGET——徽章是 best-effort 数据面，配置损坏绝不把看板打成 400（静默降级契约）。
    let budget = CONCURRENCY_BUDGET
    try {
      // WI-2026-0110：值源升级=全局单源（lib/global-config.js 只读；此处零参调用=不带迁移候选，
      // 徽章路径不触发一次性迁移——迁移由配置页首读传旧路径候选时才触发，0110 R-3 措辞收窄）；
      // 任何读不到/损坏/语义垃圾 → 回落 CONCURRENCY_BUDGET——徽章 best-effort，配置损坏绝不把看板打成 400。
      const cfg = await deps.readConfig()
      if (Number.isInteger(cfg?.config?.concurrency)) budget = cfg.config.concurrency
    } catch { /* config 不可用 → 默认预算，徽章数据面从不阻断看板 */ }
    return r(200, concurrencyOf({ groups }, budget))
  }

  /* ───────────────────────── WI-2026-0067: GET/POST /config（工单配置，ADR-0004 D3） ───────────────────────── */

  /* WI-2026-0110 升级（需求方拍板 2026-12-29）：值源 = 插件全局单源（lib/global-config.js：
   * bundle 数据目录 .data/config.json；旧 per-workspace autowonder.json 一次性自动迁移+备份，
   * 旧文件只读兜底绝不删除）。契约演进：GET/POST 响应 { file, fileMissing, migrated?, stale?, config }
   * （workspace 字段移除——全局单源无归属）；GET query.workspace / POST body.workspace 兼容忽略
   * （旧客户端不炸）；写侧严格校验/损坏拒覆盖/SSE emit 语义与 0067 一致。 */

  /**
   * WI-2026-0067 — 工单配置读写（workspace 根 autowonder.json；契约 = tickets/WI-2026-0067/
   * evidence/api-contract.md §1-2，settings 行行域内）。归属 autowonder-settings 行：关该行 →
   * 前缀消失落回主行 → allow 守卫 404（无假开关）。
   * GET：workspace query 可选（缺省主工作区 deps.defaultWorkspace()）→ { workspace, file,
   * fileMissing, config }；缺失回落默认（A-⑤ concurrency 5 + sort id-desc）；损坏 → 400
   * ERR_CONFIG_CORRUPT（读侧拒绝，projects.json 同款）。
   * POST：{ workspace?, concurrency?, sort? } partial 读-并-写（withLock('config:<ws>')+
   * atomicWrite）；写侧严格白名单校验 → 400 ERR_CONFIG_BAD_*（DR-7 钳制 1..99）；成功后调
   * deps.notifyConfigChanged()（缺省 no-op；index.js 注入 ctx.emit('autowonder/config-changed')，
   * SSE 联动看板徽章——设计 §4 联动链第 1/4 环）。校验失败/损坏不 emit。
   */
  if (method === 'GET' && sub === '/config') {
    // 迁移候选=defaultWorkspace 优先排序的注册工作区（排序失败也不炸——列表顺序仅影响迁移取哪个旧文件）。
    let candidates = []
    try {
      const preferred = await deps.defaultWorkspace?.()
      candidates = deps.listWorkspaces().map((w) => w.path)
      if (typeof preferred === 'string' && preferred) {
        candidates = [preferred, ...candidates.filter((p) => p !== preferred)]
      }
    } catch { /* 注册表不可用：无候选 → 纯默认/既有全局 */ }
    return r(200, await deps.readConfig(candidates))
  }

  if (method === 'POST' && sub === '/config') {
    const b = body || {}
    void b.workspace // 兼容忽略（全局单源无归属）
    const out = await deps.saveConfig(b)
    if (typeof deps.notifyConfigChanged === 'function') deps.notifyConfigChanged()
    return r(200, out)
  }

  /* ───────────────────────── WI-2027-0003: 管理面只读 5 端点（ADR-0007，E1-E5） ───────────────────────── */

  /* 契约 = tickets/WI-2027-0002/evidence/api-contract.md §1（字段/错误码/无分页约定逐条对账）：
   * - 记法适配：契约 §0 `:id` 路径参数落为 query（sub 精确匹配口径，`GET /ticket?id=` 先例）；
   * - `workspace` query 可选（缺省 defaultWorkspace()）；不存在 → 400 ERR_WORKSPACE_MISSING；
   * - 目录缺失 = 200+空数组+dirMissing:true（空态引导非错误）；仅 JSON 损坏/参数非法才 400；
   * - 无分页：清单一次全量（≤百级），筛选/搜索客户端本地做；
   * - 二期写面端点（WI-2027-0010）：PUT /agent、PUT /squad、PUT /workspace-config、
   *   GET /config/resolved 按契约 §3.1-3.4 详设实施（见下方写面块）；技能启停（§3.5）
   *   形态待 Q-2 仍不实施——契约之外的字段/端点一律不实现。
   */

  /** admin 系共用的 workspace 解析：query 可选，缺省锚 defaultWorkspace（await 异步 API，非 /lessons 的同步误传）。 */
  async function adminWorkspace() {
    return deps.resolveWorkspace(query?.get('workspace') || (await deps.defaultWorkspace?.()))
  }

  /** modes 清单（读失败 → [] 空元数据，/projects 同款——列表是数据面不 500）。 */
  async function adminModes(wsx) {
    try { return await deps.loadModes(wsx) } catch { return [] }
  }

  /** squads/ 目录下的文件清单：id → 文件名（id 过滤与 loadSquads 同口径，仅小写 [a-z][a-z0-9-]*）。 */
  async function squadFiles(wsx) {
    const dir = join(wsx, 'squads')
    if (!existsSync(dir)) return { dirMissing: true, files: new Map() }
    const files = new Map()
    for (const f of await readdir(dir)) {
      const m = f.match(/^(.+)\.(ya?ml|json)$/i)
      if (!m) continue
      const id = m[1]
      if (!/^[a-z][a-z0-9-]*$/.test(id)) continue
      files.set(id, f)
    }
    return { dirMissing: false, files }
  }

  /** 流水线引用标注（契约 §1 E4）：mode.squads 含 → refType 'squads'；roleBindings 键命中 → refType 'roleBindings'。 */
  function squadReferencedModes(id, modes) {
    const out = []
    for (const mode of Array.isArray(modes) ? modes : []) {
      if (!mode || typeof mode.id !== 'string') continue
      if (Array.isArray(mode.squads) && mode.squads.includes(id)) out.push({ modeId: mode.id, refType: 'squads' })
      else if (mode.roleBindings && typeof mode.roleBindings === 'object' && Object.keys(mode.roleBindings).includes(id)) out.push({ modeId: mode.id, refType: 'roleBindings' })
    }
    return out
  }

  /**
   * E1 `GET /agents?workspace=`（PRD-1）：14 角色列表 + 状态 pill 推导。字段与推导规则见
   * agents-store.js 头注；squadRefs=文件流水线 yaml roles 含该角色 id（「流水线引用」标注）。
   */
  if (method === 'GET' && sub === '/agents') {
    const wsx = await adminWorkspace()
    const [modes, scan, sq] = await Promise.all([adminModes(wsx), deps.scanAgents(wsx), squadFiles(wsx)])
    // 文件流水线 roles（loadSquads 合并真源按文件 id 投影——内置 roles 用机器键，不进 squadRefs）。
    const mergedSquads = await deps.squadsFor(wsx)
    const fileSquadRoles = [...sq.files.keys()].map((id) => ({ id, roles: mergedSquads[id]?.roles || [] }))
    const agents = scan.agents.map((a) => ({
      id: a.id,
      name: fmValue(a.fm, 'name'),
      title: fmValue(a.fm, 'title'),
      description: fmValue(a.fm, 'description'),
      model: fmValue(a.fm, 'model'),
      status: agentStatusOf(a.fm),
      group: groupOf(a.id, modes),
      sizeBytes: a.sizeBytes,
      overLimit: a.sizeBytes > OVER_LIMIT_BYTES,
      mtime: a.mtime,
      referencedModes: referencedModesOf(a.id, modes),
      squadRefs: fileSquadRoles.filter((s) => s.roles.includes(a.id)).map((s) => s.id),
      softRefSkills: skillRefsOf(a.body),
    }))
    return r(200, { workspace: wsx, dirMissing: scan.dirMissing, total: agents.length, agents })
  }

  /**
   * E2 `GET /agent?id=`（PRD-2；契约 `GET /agents/:id` 记法适配）：单角色详情。
   * 错误分列：ERR_BAD_PARAMS（缺 id）/ ERR_AGENT_BAD_ID（不符白名单正则）/ ERR_AGENT_NOT_FOUND。
   */
  if (method === 'GET' && sub === '/agent') {
    const id = query?.get('id')
    if (!id) return BAD('ERR_BAD_PARAMS: id required')
    if (!AGENT_ID_RE.test(id)) return BAD(`ERR_AGENT_BAD_ID: 角色 id 不合法：${id}（应为 ^[a-z][a-z0-9-]*$）`)
    const wsx = await adminWorkspace()
    const scan = await deps.scanAgents(wsx)
    const hit = scan.agents.find((a) => a.id === id)
    if (!hit) return BAD(`ERR_AGENT_NOT_FOUND: 角色不存在：${id}（GET /agents 看清单）`)
    const modes = await adminModes(wsx)
    return r(200, {
      agent: {
        id: hit.id,
        name: fmValue(hit.fm, 'name'),
        title: fmValue(hit.fm, 'title'),
        description: fmValue(hit.fm, 'description'),
        model: fmValue(hit.fm, 'model'),
        status: agentStatusOf(hit.fm),
        path: `${ROLES_REL_DIR}/${hit.id}.md`,
        sizeBytes: hit.sizeBytes,
        overLimit: hit.sizeBytes > OVER_LIMIT_BYTES,
        mtime: hit.mtime,
        body: hit.body,
        sections: sectionsOf(hit.body),
        skillRefs: skillRefsOf(hit.body),
        delegationTargets: delegationTargetsOf(hit.body),
        referencedModes: referencedModesOf(hit.id, modes),
      },
    })
  }

  /**
   * E3 `GET /skills?workspace=`（PRD-3）：技能清单+分类+被引用数。角色扫描与技能扫描共享
   * scanAgents 一次 IO（skills-store 复用其 roleBodies）；无分页一次全量。
   */
  if (method === 'GET' && sub === '/skills') {
    const wsx = await adminWorkspace()
    const scan = await deps.scanAgents(wsx)
    const skills = await deps.scanSkills(wsx, scan.agents.map((a) => ({ id: a.id, body: a.body })))
    return r(200, {
      workspace: wsx,
      dirMissing: skills.dirMissing,
      scanRoot: SKILLS_REL_DIR,
      totalSkillDirs: skills.skills.filter((s) => s.category !== 'resource').length,
      totalResourceDirs: skills.skills.filter((s) => s.category === 'resource').length,
      skills: skills.skills,
    })
  }

  /**
   * E4 `GET /squads?workspace=`（PRD-4）：合并真源=BUILTIN_SQUADS+squads/*.yaml——包装
   * deps.squadsFor（loadSquads，**不改其签名**）加 source/file 标注；内置 file:null。
   * 「本工单在用/当前步」高亮不在本端点：客户端以 GET /board-all 在途票 squad+step 推导。
   */
  if (method === 'GET' && sub === '/squads') {
    const wsx = await adminWorkspace()
    const [modes, sq] = await Promise.all([adminModes(wsx), squadFiles(wsx)])
    const merged = await deps.squadsFor(wsx)
    const squads = Object.entries(merged).map(([id, s]) => {
      const file = sq.files.get(id)
      return {
        id,
        source: file ? 'file' : 'builtin',
        file: file ? `squads/${file}` : null,
        steps: Array.isArray(s.steps) ? s.steps : [],
        roles: Array.isArray(s.roles) ? s.roles : [],
        stepHints: Array.isArray(s.stepHints) ? s.stepHints : null,
        referencedModes: squadReferencedModes(id, modes),
      }
    })
    return r(200, {
      workspace: wsx,
      dirMissing: sq.dirMissing,
      squads,
      builtinCount: squads.filter((s) => s.source === 'builtin').length,
      fileCount: squads.filter((s) => s.source === 'file').length,
    })
  }

  /**
   * E5 `GET /workspaces`（PRD-5）：项目清单+并发三层视图数据。全局读走**零参 readConfig**（不触发
   * 迁移，0110 R-3 口径），stale 透传 DR① 观察值；override 读 `<ws>/autowonder.workspace.json`
   * （新文件名避开旧迁移链——0134 教训），损坏 → 400 ERR_CONFIG_CORRUPT；
   * effectiveConcurrency = override?.concurrency ?? global.concurrency（workspace-config 纯函数）。
   * DR-4：每请求 stat 全部工作区 override，量级 ≤10 不做缓存（现读=即时语义）。
   * defaultWorkspace 锚点语义与 /board-all 同款：可解析 → 值；不可解析（cwd 兜底）→ null。
   */
  if (method === 'GET' && sub === '/workspaces') {
    const g = await deps.readConfig()
    const globalView = {
      file: g.file,
      fileMissing: !!g.fileMissing,
      concurrency: g.config?.concurrency,
      stale: Array.isArray(g.stale) ? g.stale : [],
    }
    const defaultWs = await deps.defaultWorkspace?.()
    const defaultAnchor = typeof defaultWs === 'string' && defaultWs && defaultWs !== process.cwd() ? defaultWs : null
    const workspaces = []
    for (const w of deps.listWorkspaces()) {
      if (!w.path || !existsSync(w.path)) continue
      const wsx = deps.resolveWorkspace(w.path)
      const ov = await deps.readWorkspaceOverride(wsx)
      workspaces.push({
        path: wsx,
        title: w.title || basename(wsx),
        isDefault: defaultAnchor != null && wsx === defaultAnchor,
        override: ov.override,
        effectiveConcurrency: resolvedConcurrency(globalView.concurrency, ov.override),
      })
    }
    return r(200, { defaultWorkspace: defaultAnchor, global: globalView, workspaces })
  }

  /* ───────────────────────── WI-2027-0010: 二期写面 3 端点 + resolved（契约 §3.1-3.4 详设） ───────────────────────── */

  /* guardrails 链（store 层实现，路由只做参数分列）：校验拒写（形态 ERR_AGENT_BAD_BODY /
   * 骨架 ERR_SKELETON_INVALID / yaml ERR_YAML_INVALID）→ 备份先行（0137 式样：备份=改前原样
   * 复制 `${file}.bak`，备份失败即停 ERR_BACKUP_FAIL）→ 原子写（withLock + tmp+rename）→
   * 生效提示（角色/流水线 effectiveAfterRestart:true 需重启；配置类即时生效 false）。
   * workspace 均走 query（可缺省锚 defaultWorkspace），与 E1-E5 同款；PUT body 经 row-mount
   * 解析（WI-2027-0010 起 PUT 与 POST/PATCH 同解析 JSON body）。
   */

  /**
   * PUT /agent?id=（契约 §3.1）：角色文件备份原子写。错误码：ERR_BAD_PARAMS（缺 id）/
   * ERR_AGENT_BAD_ID / ERR_AGENT_NOT_FOUND / ERR_AGENT_BAD_BODY（content 缺/超 5KB）/
   * ERR_SKELETON_INVALID（frontmatter 键齐+fm.id 一致+五段标题齐）/ ERR_BACKUP_FAIL。
   */
  if (method === 'PUT' && sub === '/agent') {
    const id = query?.get('id')
    if (!id) return BAD('ERR_BAD_PARAMS: id required')
    if (!AGENT_ID_RE.test(id)) return BAD(`ERR_AGENT_BAD_ID: 角色 id 不合法：${id}（应为 ^[a-z][a-z0-9-]*$）`)
    const wsx = await adminWorkspace()
    return r(200, await deps.writeAgent(wsx, id, { content: (body || {}).content }))
  }

  /**
   * PUT /squad?id=（契约 §3.2，仅 file 源）：流水线 yaml 校验写。内置真源只读拒写
   * ERR_SQUAD_BUILTIN_READONLY（file:null 标记同源——0003 实证内置标记）；yaml 校验失败
   * ERR_YAML_INVALID 拒写（校验在前+原子写，「失败回滚」=零副作用）。
   */
  if (method === 'PUT' && sub === '/squad') {
    const id = query?.get('id')
    if (!id) return BAD('ERR_BAD_PARAMS: id required')
    const wsx = await adminWorkspace()
    return r(200, await deps.writeSquad(wsx, id, { content: (body || {}).content }))
  }

  /**
   * PUT /workspace-config?workspace=（契约 §3.3）：覆盖写链（withLock + 部分覆盖 merge——
   * 只写提供的键、文件其余键原样保留，全局默认不动；写侧严格 1..99）。错误码：ERR_BAD_PARAMS
   * （缺 concurrency）/ ERR_CONFIG_BAD_CONCURRENCY / ERR_CONFIG_CORRUPT（既有文件损坏拒覆盖）。
   */
  if (method === 'PUT' && sub === '/workspace-config') {
    const wsx = await adminWorkspace()
    return r(200, await deps.saveWorkspaceOverride(wsx, { concurrency: (body || {}).concurrency }))
  }

  /**
   * GET /config/resolved?workspace=（契约 §3.4）：全局⊕覆盖生效值计算——与 0003 E5 读链对称。
   * resolved = resolvedConcurrency（workspace-config 纯函数）；全局块零参 readConfig（0110 R-3
   * 口径不触发迁移）；覆盖损坏 → 400 ERR_CONFIG_CORRUPT（读半同款）。
   */
  if (method === 'GET' && sub === '/config/resolved') {
    const wsx = await adminWorkspace()
    const g = await deps.readConfig()
    const ov = await deps.readWorkspaceOverride(wsx)
    return r(200, {
      workspace: wsx,
      global: { file: g.file, fileMissing: !!g.fileMissing, concurrency: g.config?.concurrency, stale: Array.isArray(g.stale) ? g.stale : [] },
      override: { file: ov.file, fileMissing: !!ov.fileMissing, override: ov.override },
      resolved: { concurrency: resolvedConcurrency(g.config?.concurrency, ov.override) },
    })
  }

  /* ───────────────────────── WI-2026-0014: projects / preview / workspace ───────────────────────── */

  if (method === 'GET' && sub === '/projects') {
    const workspace = query?.get('workspace')
    if (!workspace) return BAD('workspace required')
    const wsx = deps.resolveWorkspace(workspace)
    // WI-2026-0110 — 模式元数据随响应（additive）：modes.json 数组序 = 面板组序（DR③）；
    // modes.json 缺失/损坏时 modes=[]（面板全部落未分组，读失败不 500——列表是数据面）。
    let modes = []
    try { modes = (await deps.loadModes(wsx)).map((m) => ({ id: m.id, name: m.name, enabled: m.enabled !== false })) } catch { /* 无模式清单 → 空元数据 */ }
    return r(200, { workspace: wsx, projects: await deps.listProjects(wsx), modes })
  }

  if (method === 'POST' && sub === '/projects') {
    const b = body || {}
    if (!b.workspace || !b.project) return BAD('workspace, project required')
    const wsx = deps.resolveWorkspace(b.workspace)
    const project = await validateProject(wsx, b.project) // save-time validation → store errors surface as 400
    // WI-2026-0110 DR② — modeIds 引用性校验（非阻塞）：未知/停用模式 id → warnings 点名 200。
    try {
      const byId = new Map((await deps.loadModes(wsx)).map((m) => [m?.id, m]))
      for (const mid of project.modeIds || []) {
        const m = byId.get(mid)
        if (!m) project.warnings.push(`modeIds 引用了不存在的模式 id（绑定保留，仅提示不阻断）：${mid}`)
        else if (m.enabled === false) project.warnings.push(`modeIds 引用了已停用的模式（绑定保留，仅提示不阻断）：${mid}（${m.name || mid}）`)
      }
    } catch { /* modes 清单不可读：跳过引用性校验（结构性校验已在 validateProject 完成） */ }
    if (b.dryRun === true) return r(200, { ok: true, project, warnings: project.warnings }) // A-3: board 校验按钮
    const out = await deps.saveProject(wsx, project)
    // WI-2026-0110 DR②：保存响应透出 warnings（store 侧剥 warnings 仅 caller-facing；引用性
    // 警告必须在保存响应可见——面板 toast 语义与 dryRun 一致）。
    return r(200, { ...out, warnings: project.warnings })
  }

  if (method === 'DELETE' && sub === '/projects') {
    const workspace = query?.get('workspace')
    const id = query?.get('id')
    if (!workspace || !id) return BAD('workspace and id required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, await deps.deleteProject(wsx, id))
  }

  /* ───────────────────────── WI-2026-0030: modes ───────────────────────── */

  if (method === 'GET' && sub === '/modes') {
    const workspace = query?.get('workspace')
    if (!workspace) return BAD('workspace required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, { workspace: wsx, modes: await deps.loadModes(wsx) })
  }

  if (method === 'POST' && sub === '/modes') {
    const b = body || {}
    if (!b.workspace || !b.mode) return BAD('workspace, mode required')
    const wsx = deps.resolveWorkspace(b.workspace)
    const probe = { profileExists: deps.profileProbe }
    if (b.dryRun === true) { // 看板「校验」按钮：validate-only，不落盘（同 projects dryRun 先例）
      const { mode, warnings } = await deps.validateMode(wsx, b.mode, probe)
      return r(200, { ok: true, mode, warnings })
    }
    return r(200, await deps.saveMode(wsx, b.mode, probe))
  }

  if (method === 'DELETE' && sub === '/modes') {
    const workspace = query?.get('workspace')
    const id = query?.get('id')
    if (!workspace || !id) return BAD('workspace and id required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, await deps.deleteMode(wsx, id))
  }

  /* ───────────────────────── WI-2026-0031: backlog（待办池） ───────────────────────── */

  if (method === 'GET' && sub === '/backlog') {
    const workspace = query?.get('workspace')
    if (!workspace) return BAD('workspace required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, await backlogView(wsx, deps))
  }

  if (method === 'POST' && sub === '/backlog') {
    const b = body || {}
    if (!b.workspace || !b.title || !String(b.title).trim()) return BAD('workspace, title required')
    const wsx = deps.resolveWorkspace(b.workspace)
    return r(200, await backlogAdd(wsx, {
      title: String(b.title).trim(),
      priority: backlogPrio(b.priority),
      squad: typeof b.squad === 'string' && b.squad.trim() ? b.squad.trim() : 'solo',
      source: String(b.source ?? '').trim(),
    }, deps))
  }

  if (method === 'PATCH' && sub === '/backlog') {
    const b = body || {}
    if (!b.workspace || !b.id) return BAD('workspace, id required')
    if (b.priority == null && b.title == null) return BAD('priority or title required')
    const wsx = deps.resolveWorkspace(b.workspace)
    return r(200, await backlogPatch(wsx, String(b.id), b, deps))
  }

  if (method === 'DELETE' && sub === '/backlog') {
    const workspace = query?.get('workspace')
    const id = query?.get('id')
    if (!workspace || !id) return BAD('workspace and id required')
    const wsx = deps.resolveWorkspace(workspace)
    return r(200, await backlogDelete(wsx, String(id), deps))
  }

  // 「立即开票」：单次单条明确意图，值守 S2 同参数开票路径（ticket_init + 首棒 transition）。
  // 护栏在 backlogOpen 内：P0/授权类拒绝、已开票防重（同 backlog 区块注释）。
  if (method === 'POST' && sub === '/backlog/open') {
    const b = body || {}
    if (!b.workspace || !b.id) return BAD('workspace, id required')
    const wsx = deps.resolveWorkspace(b.workspace)
    return r(200, await backlogOpen(wsx, String(b.id), deps))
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

/**
 * Catch store errors into a 400 so the adapter stays a one-liner.
 * WI-2026-0067 T-5（DR-2 / 0065 遗留缺陷修复）：第三参 opts 原样透传给 handle——此前本函数
 * 只收 2 参，index.js:452（主行 allow: mainRowSubs()）与 row-mount.js:43（各行 allow:
 * ROW_SUBS.<row>）传入的行域守卫被整体丢弃，「关掉可选行→其路由仍可达」的假开关从未真正
 * 生效。修复后与 handle 直调同形：传 allow → 域外 404；不传 opts → 全量路由（既有测试兼容）。
 */
export async function handleSafe(request, deps, opts = {}) {
  try {
    return await handle(request, deps, opts)
  } catch (err) {
    return { code: 400, body: { error: err instanceof Error ? err.message : String(err) } }
  }
}
