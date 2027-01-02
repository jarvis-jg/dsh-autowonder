import { join } from 'node:path'
import { existsSync } from 'node:fs' // WI-2026-0048: ws() 回退分支（L72/L75）探测 tickets/ 用

export const name = 'autowonder'
// workingDirectory / workspaceRegistry are read opportunistically via ctx.get() so the plugin
// activates without them; they only enrich workspace resolution and the board aggregation.
// WI-2026-0135：'agentPresets' 供模式预设注册接管使用（机会式——缺席时 init 跳过注册不炸，
// 见 apply 内守卫；数字人插件同款声明式样）。
export const inject = ['tools', 'webServer', 'agentPresets']

import {
  initTicket, transition, handoff, board, loadSquads, resolveWorkspace, lossless, lessonsHealth,
} from './lib/ticket-store.js'
import { ticketResume } from './lib/ticketResume.js'
import { ticketSpawn } from './lib/ticketSpawn.js'
import { verify } from './lib/verifier.js'
import { prepareWorkspace, previewStart, previewStop, previewStatus, readProject, probeHealthUntil, PREVIEW_READY_TIMEOUT_MAX } from './lib/project-store.js'
import { loadModes } from './lib/mode-store.js'
import { registerModePresetsWithRetry } from './lib/mode-preset-registrar.js'
import { registerRolePresets } from './lib/role-preset-registrar.js'
import { startSelfReload } from './lib/self-reload.js'
import { defaultDeps, handleSafe, mainRowSubs } from './lib/routes.js'
import { ticketTest } from './lib/test-ledger.js'
import { setChangeBus, recordRuleGaps, listRuleGaps } from './lib/ticket-store.js'

const JSON_OUT = (value) => [{ type: 'text', text: JSON.stringify(value, null, 1) }]

/**
 * WI-2026-0049 — 逐工具精确 output schema。
 *
 * 之前六个工具共用空 OBJ（`{type:'object',additionalProperties:false}` 且无 properties）：JSON-Schema
 * 语义下这只允许空对象返回，而各 handler 的真实返回一律带字段 → DSH 工具层每次调用都抛
 * ToolOutputError「返回输出违反 schema」，副作用（写盘 / 推进）却已经落盘（0038/0047 dev 实报）。
 *
 * 修声明，不弱化校验：字段集按 lib/ 各 handler 的实际 return 审计（差集清单见本票
 * evidence/code-delivery.md）；条件字段声明为 optional（运行时对「声明了但值缺失」的键跳过子校验）；
 * 可空字段用 oneOf 分支（运行时 type 为单值，不接受 `['number','null']` 数组形态）。
 * 契约测试 test/output-schema.test.js 把真实 execute 返回对下面的 schema 校验，锁住声明与实现漂移。
 */
const S = {
  str: { type: 'string' },
  bool: { type: 'boolean' },
  num: { type: 'number' },
  strArr: { type: 'array', items: { type: 'string' } },
  /** 时间戳类字段可能为 null（如 board 行 created 缺失/不可解析时）。 */
  numOrNull: { oneOf: [{ type: 'number' }, { type: 'null' }] },
  /** transition/handoff 共用的 {status,step,assignee} 位置快照。 */
  stepPos: {
    type: 'object', additionalProperties: false, required: ['status', 'step', 'assignee'],
    properties: { status: { type: 'string' }, step: { type: 'string' }, assignee: { type: 'string' } },
  },
  /** WI-2027-0019 — 跨票互斥冲突对 {a, b, paths}：board 顶层 scopeConflicts 与 transition warning.scopeConflicts 共用。 */
  scopeConflict: {
    type: 'object', additionalProperties: false, required: ['a', 'b', 'paths'],
    properties: { a: { type: 'string' }, b: { type: 'string' }, paths: { type: 'array', items: { type: 'string' } } },
  },
}

const BOARD_ROW = {
  type: 'object', additionalProperties: false,
  required: ['id', 'title', 'squad', 'size', 'status', 'step', 'assignee', 'priority', 'repo', 'project', 'branch', 'minutes', 'createdAt', 'openItems', 'blockingOpen', 'evidence', 'stepMinutes', 'lastActivity'],
  properties: {
    id: S.str, title: S.str, squad: S.str, size: S.str, status: S.str, step: S.str,
    assignee: S.str, priority: S.str, repo: S.str, project: S.str, branch: S.str,
    // WI-2027-0019：scopes=frontmatter 跨票互斥声明（无声明 → []）；minutes 等时间字段可空
    scopes: S.strArr,
    minutes: S.numOrNull, createdAt: S.numOrNull, stepMinutes: S.numOrNull, lastActivity: S.numOrNull,
    openItems: S.num, blockingOpen: S.num, evidence: S.num,
    // 条件字段（board 行按工单状态追加）
    blocked_reason: S.str, expectedMinutes: S.num, stale: S.bool, activityStale: S.bool,
  },
}
// 单票读失败时的降级行：只有 id + error。
const BOARD_ERROR_ROW = {
  type: 'object', additionalProperties: false, required: ['id', 'error'],
  properties: { id: S.str, error: S.str },
}
const BOARD_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['workspace', 'tickets'],
  // WI-2027-0019：scopeConflicts=在途票两两 scopes 前缀交集 [{a,b,paths}]（恒在场，无冲突 → []；advisory 不拦）
  properties: {
    workspace: S.str, tickets: { type: 'array', items: { oneOf: [BOARD_ROW, BOARD_ERROR_ROW] } },
    scopeConflicts: { type: 'array', items: S.scopeConflict },
  },
}

const TRANSITION_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['id', 'from', 'to', 'at', 'blockingOpen', 'canProceed'],
  properties: {
    id: S.str, from: S.stepPos, to: S.stepPos, at: S.str,
    blockingOpen: S.strArr, canProceed: S.bool,
    // 条件字段：hint=仍有阻塞时；lessons*/promoteError=status done 时；ruleGapsOpen=done 且有 open gaps；delegationHint=调用者无派工权时（index.js 补写）
    hint: S.str, delegationHint: S.str, lessonsIndexed: S.num, lessonsIndexError: S.str,
    lessonsPromoted: S.strArr, promoteError: S.str, ruleGapsOpen: S.num,
    // WI-2026-0112：assumptionsConfirmed=「已确认 N 条假设」条数标记（accepted 数；登记表存在 A-n 条目时
    // 由 ticket-store.js 补写，无假设工单字段缺省）——带提示载体漏声明即炸输出校验（0094 同族实证）。
    assumptionsConfirmed: S.num,
    // WI-2026-0095：nextHint=0051 的目标步 stepHints 回传（squads yaml 带提示时；ticket-store.js 补写）——
    // decision 等带提示载体漏声明即炸 transition 输出校验（0094 同族实证）。
    nextHint: S.str,
    // WI-2027-0019：warning=进 implementing 时与在途票 scopes 冲突的 advisory 告警（不拦，canProceed 不变；
    // ticket-store.js 补写）——漏声明即炸 transition 输出校验（0049 同族）。
    warning: {
      type: 'object', additionalProperties: false, required: ['level', 'scopeConflicts'],
      properties: { level: S.str, scopeConflicts: { type: 'array', items: S.scopeConflict }, hint: S.str },
    },
  },
}

const AUTO_ADVANCE = {
  type: 'object', additionalProperties: false, required: ['advanced'],
  properties: { advanced: S.bool, reason: S.str, to: S.stepPos }, // reason 与 to 互斥出现
}
const HANDOFF_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['id', 'section', 'opened', 'closed', 'open', 'blockingOpen', 'canProceed', 'hint'],
  properties: {
    id: S.str, section: S.num, opened: S.strArr, closed: S.strArr, open: S.strArr,
    blockingOpen: S.strArr, canProceed: S.bool, hint: S.str,
    // 条件字段：openActions=有可行动项时；autoAdvance=调用者要求时；lessonsIndexed=autoAdvance 推到 done 时；
    // ruleGapsRegistered/ruleGapsOpen=本棒登记了规范缺口时（index.js 补写）
    openActions: S.strArr, autoAdvance: AUTO_ADVANCE, lessonsIndexed: S.num,
    ruleGapsRegistered: S.num, ruleGapsOpen: S.strArr,
    // WI-2026-0112：assumptionsConfirmed=autoAdvance 推进成功时的「已确认 N 条假设」条数标记（同 transition；
    // 登记表存在 A-n 条目时补写）——漏声明即炸输出校验（0094 同族实证）。
    assumptionsConfirmed: S.num,
  },
}

// fm 键集 = initTicket 落盘的 frontmatter（reset 分支是旧 fm 拷贝，同键集）；全 string，optional（分支间有差异）。
// WI-2027-0019：scopes 为唯一列表值键（frontmatter `scopes:` 块列表 → fm.scopes string[]；缺省不写键）。
const FM_SCHEMA = {
  type: 'object', additionalProperties: false,
  properties: {
    id: S.str, title: S.str, type: S.str, squad: S.str, mode: S.str, size: S.str,
    scopes: S.strArr,
    status: S.str, assignee: S.str, step: S.str, priority: S.str, repo: S.str,
    project: S.str, branch: S.str, deploy_target: S.str, created: S.str, updated: S.str,
  },
}
const SQUAD_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['name', 'steps', 'roles'],
  properties: {
    name: S.str, steps: S.strArr, roles: S.strArr,
    // WI-2026-0095：stepHints=0051 loadSquads 解析的可选字段（squads yaml 每步一句话提示）——
    // init created/exists 分支 out.squad 会原样带出；decision 等带提示载体漏声明即炸输出校验（0094 实证）。
    stepHints: S.strArr,
  },
}
const LESSON_HINT = {
  type: 'object', additionalProperties: false, required: ['id', 'title', 'body', 'tags', 'from'],
  properties: { id: S.str, title: S.str, body: S.str, tags: S.strArr, from: S.str },
}
const INIT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['action', 'id', 'dir'],
  properties: {
    action: S.str, id: S.str, dir: S.str,
    // exists 分支：status/step/hint；created/reset 分支：fm/squad/warnings/next/lessonHints（历史经验命中时）
    status: S.str, step: S.str, hint: S.str,
    fm: FM_SCHEMA, squad: SQUAD_SCHEMA, warnings: S.strArr, next: S.str,
    lessonHints: { type: 'array', items: LESSON_HINT },
    sizeBasis: S.str, // WI-2026-0051：规模口径按载体选定（bytes 缺省 | lines），随 init 返回
  },
}

const VERIFY_CHECK = {
  type: 'object', additionalProperties: false, required: ['check', 'pass', 'detail'],
  properties: { check: S.str, pass: S.bool, detail: S.str, skipped: S.bool, warningOnly: S.bool },
}
const VERIFY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['id', 'pass', 'results'],
  properties: {
    id: S.str, pass: S.bool, results: { type: 'array', items: VERIFY_CHECK },
    // error=repo 缺失早退；failed=未过检查名；autoChecks=非显式 checks 时（step 可能缺——TICKET.md 不可读时）；
    // previewUrl/previewGateLog=跑了 preview_gate 时；evidenceLog=落盘成功时
    error: S.str, failed: S.strArr,
    autoChecks: { type: 'object', additionalProperties: false, required: ['checks', 'reason'], properties: { step: S.str, checks: S.strArr, reason: S.str } },
    previewUrl: S.str, previewGateLog: S.str, evidenceLog: S.str,
  },
}

// 四个 action 的返回并集：id 是唯一公共键，其余全部 optional。
const WORKSPACE_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['id'],
  properties: {
    id: S.str,
    // prepare：project/repo/codeRoot/branch/baseCommit/reused（+dirty/detail=复用且 code/ 脏；+crossVolumeFallback/detail=跨设备回退）
    project: S.str, repo: S.str, codeRoot: S.str, branch: S.str, baseCommit: S.str, reused: S.bool,
    dirty: S.bool, crossVolumeFallback: S.bool,
    // start / status：运行态（healthy 仅新起且探测后存在；reused 仅复用分支；uptimeSec 仅运行中）
    running: S.bool, pid: S.num, port: S.num, startedAt: S.str, log: S.str, url: S.str,
    healthy: S.bool, uptimeSec: S.num,
    // stop / status 条件：stopped/killed（stop）；reason/stale/detail（stop 拒绝误杀、status 死进程）
    stopped: S.bool, killed: S.str, reason: S.str, stale: S.bool, detail: S.str,
  },
}

/**
 * WI-2026-0088 (报告 P0-2) — ticket_test 三 action 的返回并集（0049 先例：新工具即精确声明，
 * 契约测试 test/output-schema.test.js 锁声明漂移）。id+action 公共；其余按键 optional。
 * WI-2026-0091 (报告 P0-4)：归因扩展——report 回执增 classification/classificationSource，
 * status 的 cases 行增 classification（0088 契约升级为托管字段，非 breaking）。
 */
const TEST_STATS = {
  type: 'object', additionalProperties: false, required: ['total', 'running', 'passed', 'failed', 'skipped'],
  properties: { total: S.num, running: S.num, passed: S.num, failed: S.num, skipped: S.num },
}
const TEST_CASE_ROW = {
  type: 'object', additionalProperties: false, required: ['caseId'],
  properties: {
    caseId: S.str, status: S.str, updatedAt: S.str, error: S.str, evidence: S.strArr,
    report: S.str, durationMs: S.num, commit: S.str, classification: S.str,
  },
}
/** WI-2026-0093 (报告 AW-T6)：stale 定向复测清单行（failed 待复测 + case_hash 过期，带 reason）。 */
const TEST_RERUN_ROW = {
  type: 'object', additionalProperties: false, required: ['caseId', 'reason'],
  properties: { caseId: S.str, status: S.str, reason: S.str },
}
const TEST_OUTPUT_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['id', 'action'],
  properties: {
    id: S.str, action: S.str,
    // report：本次上报回执
    caseId: S.str, status: S.str, previousStatus: S.str, updatedAt: S.str, resultsJson: S.str, remaining: S.num,
    classification: S.str, classificationSource: S.str,
    // stale / finalize（0093）：定向复测清单 + 回归记录表（四列 markdown）；report 的 caseHash = 用例级指纹
    rerun: { type: 'array', items: TEST_RERUN_ROW }, regression: S.str, caseHash: S.str,
    // status / finalize：总账统计（total/running/passed/failed/skipped）
    stats: TEST_STATS, cases: { type: 'array', items: TEST_CASE_ROW }, missing: S.strArr, orphans: S.strArr,
    skipped: S.bool, hint: S.str, casesJson: S.str,
    // finalize：全终态校验 + 渲染结果表 + test-report.md 用例覆盖核对（信息性）
    pass: S.bool, nonFinal: S.strArr, matrix: S.str, uncoveredAcs: S.strArr,
    reportExists: S.bool, reportMissingCaseIds: S.strArr, detail: S.str,
  },
}

/* WI-2026-0120 — ticket_lessons_health（只读体检）返回并集：分级报告 + adoption 台账统计面（可选）。
 * 精确声明照 0049 先例；item=条目编号（body/header 归属不到条目时缺省）；caps=stale 检查达上限提示；
 * archived=归档段（## 归档（死链块…））块源清单+计数、不入 deadLink（WI-2026-0128，0122 评审 P-1）。 */
const HEALTH_ITEM_REF = {
  type: 'object', additionalProperties: false, required: ['id', 'from'],
  properties: { id: S.str, from: S.str },
}
const HEALTH_DUPLICATE = {
  type: 'object', additionalProperties: false, required: ['normalizedTitle', 'froms', 'items'],
  properties: { normalizedTitle: S.str, froms: S.strArr, items: { type: 'array', items: HEALTH_ITEM_REF } },
}
const HEALTH_DEADLINK = {
  type: 'object', additionalProperties: false, required: ['from', 'ref', 'where'],
  properties: { from: S.str, ref: S.str, where: S.str, item: S.str },
}
const HEALTH_STALE = {
  type: 'object', additionalProperties: false, required: ['from', 'path', 'where'],
  properties: { from: S.str, path: S.str, where: S.str, item: S.str },
}
const ADOPTION_STATS = {
  type: 'object', additionalProperties: false, required: ['file', 'tickets', 'records'],
  properties: { file: S.str, tickets: S.num, records: S.num },
}
const HEALTH_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['workspace', 'file', 'totalTickets', 'totalItems', 'counts', 'duplicates', 'deadLinks', 'stale', 'healthy', 'checkedAt', 'archived'],
  properties: {
    workspace: S.str, file: S.str, totalTickets: S.num, totalItems: S.num, healthy: S.num, checkedAt: S.str,
    archived: S.strArr,
    counts: {
      type: 'object', additionalProperties: false, required: ['duplicate', 'deadLink', 'stale', 'healthy', 'archived'],
      properties: { duplicate: S.num, deadLink: S.num, stale: S.num, healthy: S.num, archived: S.num },
    },
    duplicates: { type: 'array', items: HEALTH_DUPLICATE },
    deadLinks: { type: 'array', items: HEALTH_DEADLINK },
    stale: { type: 'array', items: HEALTH_STALE },
    adoption: ADOPTION_STATS, caps: S.str,
  },
}

/* WI-2026-0121 — ticket_resume（只读恢复摘要）返回：五要素 + ended 式样。
 * handoffs=末两棒（who=role·step·时间缩写）；open/blocking=registry 未决编号与阻塞子集；
 * test={cmd,last}（last 无数字为 null）；remaining=剩余 AC/未完成项（ended 票恒 []）；
 * endedNote 仅 ended 票在场；next=一行「建议下一步」。字段按 lib/ticketResume.js 实际 return 审计（0049 先例）。 */
const RESUME_HANDOFF = {
  type: 'object', additionalProperties: false, required: ['who', 'verdict', 'ev'],
  properties: { who: S.str, verdict: S.str, ev: S.str },
}
const RESUME_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['id', 'ended', 'status', 'step', 'assignee', 'handoffs', 'open', 'blocking', 'test', 'remaining', 'next'],
  properties: {
    id: S.str, ended: S.bool, status: S.str, step: S.str, assignee: S.str,
    handoffs: { type: 'array', items: RESUME_HANDOFF },
    open: S.strArr, blocking: S.strArr,
    test: {
      type: 'object', additionalProperties: false, required: ['cmd', 'last'],
      properties: { cmd: S.str, last: { oneOf: [{ type: 'string' }, { type: 'null' }] } },
    },
    remaining: S.strArr, next: S.str, endedNote: S.str,
  },
}

/* WI-2027-0021 — ticket_spawn（专票会话排程，根会话专用）返回：{ id, mode, dispatcher, spawned, scheduleId, template }
 * template=专票启动模板首行（「【专票会话】WI-…」=转发器让位条款触发形）；dispatcher=让位目标（modes.json 当前模式
 * roleBindings.dispatcher）；条件字段：reason='exists'（幂等命中，spawned:false）/ scheduledAt+scheduledAtLocal（排程回执，
 * spawned:true）。字段按 lib/ticketSpawn.js 实际 return 审计（0049 先例）。 */
const SPAWN_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['id', 'mode', 'dispatcher', 'spawned', 'scheduleId', 'template'],
  properties: {
    id: S.str, mode: S.str, dispatcher: S.str, spawned: S.bool, scheduleId: S.str, template: S.str,
    reason: S.str, scheduledAt: S.str, scheduledAtLocal: S.str,
  },
}

/**
 * WI-2026-0018 ①: the checker layer takes the runtime layer through verify's third `deps`
 * argument, so this composition root owns the real bindings. lib/verifier.js itself imports
 * neither project-store nor anything else from the runtime; tests inject mocks instead.
 */
const VERIFY_DEPS = { readProject, previewStart, previewStop, probeHealthUntil, PREVIEW_READY_TIMEOUT_MAX }

/** WI-2026-0018 ④: the ticket-change event on the Cordis bus (讲03: namespace/action naming). */
const TICKET_CHANGED = 'autowonder/ticket-changed'
// WI-2026-0067（ADR-0004 D3 / 契约 §4）：工单配置保存事件——POST /config 成功后由 deps.
// notifyConfigChanged（下方注入）emit，SSE 透传给看板 onmessage refreshAll → loadConc 拉新
// 预算（联动链路径 a：跨窗口即时生效；路径 b = 切回看板 remount 必达，见 design.md §4）。
const CONFIG_CHANGED = 'autowonder/config-changed'

/**
 * Local shim for the compact tool DSL (`parameters: { name: { type, required, items, description } }`),
 * projecting it onto the raw JSON-Schema shape `ctx.tools.register` accepts — the same shape
 * `@local/dsh-digital-humans` uses. Keeps the five tool definitions below terse without
 * importing `@deepseek-ai/dsh-tools`, which is not resolvable from a linked bundle directory.
 */
function defineTool(def) {
  const props = {}
  const required = []
  for (const [key, spec] of Object.entries(def.parameters || {})) {
    const { required: req, items, ...rest } = spec
    props[key] = items ? { ...rest, items } : rest
    if (req) required.push(key)
  }
  return {
    name: def.name,
    description: def.description,
    parameters: { type: 'object', properties: props, additionalProperties: false, ...(required.length ? { required } : {}) },
    output: def.output,
    ...(def.isConcurrencySafe ? { isConcurrencySafe: def.isConcurrencySafe } : {}),
    execute: def.execute,
  }
}

/** Resolve the workspace directory for a call: explicit arg > agent's session cwd > process cwd (if it has tickets/) > error. */
function ws(ctx, args, exec) {
  if (typeof args.workspace === 'string' && args.workspace.trim()) return resolveWorkspace(args.workspace.trim())
  // Agent exposes its session via `.id` or `.session.header.id` (there is no `.sessionId`).
  const sid = exec?.agent?.sessionId ?? exec?.agent?.session?.header?.id ?? exec?.agent?.id
  if (sid) {
    try {
      const wd = ctx.get('workingDirectory')
      if (wd && typeof wd.get === 'function') {
        const dir = wd.get(sid)
        if (dir) return resolveWorkspace(dir)
      }
    } catch { /* fall through */ }
  }
  try {
    const wd2 = ctx.get('workingDirectory')
    const svcCwd = wd2 ? (wd2.cwd ?? (typeof wd2.current === 'function' ? wd2.current() : undefined)) : undefined
    if (typeof svcCwd === 'string' && existsSync(join(svcCwd, 'tickets'))) return resolveWorkspace(svcCwd)
  } catch { /* fall through */ }
  try {
    if (existsSync(join(process.cwd(), 'tickets'))) return resolveWorkspace(process.cwd())
  } catch { /* fall through */ }
  throw new Error('无法确定工作区：请显式传 workspace 参数（工作区绝对路径，其下应有 tickets/ 与 squads/）')
}

/** Wrap a store function so its result is always lossless JSON (no undefined / NaN). */
const lj = (fn) => async (...a) => lossless(await fn(...a))

/**
 * Can this caller hand work to role presets? Only a session composed under the dispatcher
 * preset has `subagent.agent_preset` (allowedAgentPresets). A root/lead session, or any
 * sub-agent (delegationDepth > 0), can only "act as" roles — which the dispatcher should
 * know so it can flag the ticket as degraded (WI-0004 P-1).
 */
function callerCapability(exec) {
  const h = exec?.agent?.session?.header
  const depth = h?.delegationDepth ?? 0
  const preset = h?.agentPreset ?? null
  const canDelegate = preset === 'dh-aw-dispatcher' && Number(depth) === 0
  return { canDelegate, depth, preset }
}

/**
 * WI-2027-0021 — 调用方委派深度，镜像宿主 delegationDepthOf(agent)=max(header.delegationDepth, agent.options.subagentDepth)
 * （dsh-subagent/src/depth.ts）：ticket_spawn 据此判根会话（research K-1：排程工具仅根会话可调）。
 */
function callerDepth(exec) {
  const agent = exec?.agent
  return Math.max(Number(agent?.session?.header?.delegationDepth ?? 0), Number(agent?.options?.subagentDepth ?? 0))
}

export function apply(ctx, config) {
  /** Squad declarations live at <workspace>/squads/*.yaml|json; built-ins are the fallback. */
  const squadsFor = (workspace) => loadSquads(join(workspace, 'squads'))

  // ④: every store write also goes out on the event bus, so other plugins can
  // ctx.on(TICKET_CHANGED, …) instead of polling files (ticket-usage did exactly that). With no
  // bus set the store behaves byte-identically to before; the hook resets when this plugin
  // unloads (讲01: registrations are effects owned by their context).
  const offBus = setChangeBus((e) => ctx.emit(TICKET_CHANGED, e))
  ctx.effect(() => offBus, 'autowonder: ticket change bus')

  // Linked-bundle hot reload: lib/ or index.js changes bump our patch so HMR recomposes.
  const stopReload = startSelfReload(ctx, { log: ctx.logger })
  ctx.effect(() => () => stopReload(), 'autowonder: self-reload')

  // WI-2026-0135 — 模式预设注册接管（ADR-0007 阶段3a，数字人插件退役前置）：init 时对
  // modes.json 的 enabled 模式逐个注册 dh-mode-<id> 影子预设
  // （persona=.agents/roles/<dispatcher>.md 全文新真源；技能面零注入 rank100 已全局）。
  // 并轨关键：数字人插件先注册同 id → registrar 捕获 Duplicate → warn+跳过先到先得（DR-1 同款），
  // 零破坏并轨；禁写宿主持久层（0131 §1③ 未知项不碰）。
  // WI-2026-0136（0108 同族）— 注册时序修复：workspaceRegistry 实体缓存经宿主 [Service.init]
  // 异步填充，0135 的单次 listWorkspaceDirs 在其完成前扑空（list() 恒空/抛错）→ cwd 兜底
  // （宿主进程目录无 modes.json）→ 两预设静默丢失。改为登记册状态机 + 有限退避重试
  // （默认 6 轮 / 200..3200ms / deadline 8s；config.modeScan 可覆盖+钳位）：ready 即终局扫完即停，
  // 超限显式 warn 不再静默；每轮全量重跑（Duplicate 捕获跳过=并轨期幂等）；单发 setTimeout+unref
  // 不常驻，插件卸载即止（ctx.effect 清理）。fire-and-forget 语义不变：首轮异常收敛 warn，
  // 绝不形成 unhandled rejection。
  // WI-2027-0007 — 角色 dispatch 预设（方案 1）：roleRegistrar 注入同一状态机，与模式预设
  // 同轮注册 aw-role-<id>（.agents/roles frontmatter capabilities.dispatch===true 才注册，
  // 试点=aw-reviewer/aw-qa/aw-release；组合行按声明裁剪，Duplicate 容错同款幂等）。
  if (ctx.agentPresets && typeof ctx.agentPresets.register === 'function') {
    registerModePresetsWithRetry({
      ctx,
      agentPresets: ctx.agentPresets,
      logger: ctx.logger,
      modeScan: config?.modeScan,
      roleRegistrar: registerRolePresets,
    }).catch((err) => ctx.logger?.warn?.(`autowonder: 模式预设注册扫描失败：${String(err?.message ?? err)}`))
  }

ctx.tools.register(defineTool({
    name: 'ticket_board',
    description: '列出工作区 tickets/ 下所有工单：ID、标题、squad 模式、规模、status、当前 step、assignee、已用时间、阻塞原因、未核销编号数。用于查看进度或选择下一张要处理的工单。只读。WI-2027-0019：行带 scopes（frontmatter 互斥声明，无声明 → []）；顶层 scopeConflicts=在途票（implementing/testing/releasing/blocked）两两 scopes 前缀交集 [{a,b,paths}]（同文件必冲突/父子目录算冲突/兄弟目录不冲突；advisory 只报不拦，无冲突 → []）。',
    parameters: { workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' } },
    output: { schema: BOARD_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return lj(board)(ws(ctx, args, exec))
    },
  }), 'autowonder: ticket_board')

  ctx.tools.register(defineTool({
    name: 'ticket_init',
    description: `创建或重置一张工单。创建：按模板生成 tickets/<id>/{TICKET.md,HANDOFF.md,LOG.md,evidence/}，校验 frontmatter 必填项，判定 squad 序列是否可用。重置（reset:true）：把 evidence/ 现有文件移到 evidence/_stale/，frontmatter 回到 intake，LOG 追加"重置重跑"一行，HANDOFF 保留历史。返回工单目录、校验结果和 squad 序列。`,
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID，形如 WI-2026-0004' },
      title: { type: 'string', description: '一句话标题（创建时必填）' },
      type: { type: 'string', description: 'feature | bug | task | spike' },
      squad: { type: 'string', description: 'solo | dev-review | standard | fullchain（创建时必填）' },
      mode: { type: 'string', description: '可选。工单模式 id（工作区根 modes.json 清单；内置 it 兜底）——缺省 it；开票时按 mode 的 squads 白名单校验 squad，越界报错' },
      size: { type: 'string', description: 'S | M | L；省略由调度员在 intake 判定后写入' },
      priority: { type: 'string', description: 'P0–P3，默认 P2' },
      repo: { type: 'string', description: '目标代码仓库绝对路径（创建时必填）' },
      branch: { type: 'string', description: '工作分支；省略为 wi/<id>' },
      deploy_target: { type: 'string', description: '部署目标；空 = 不部署' },
      body: { type: 'string', description: 'TICKET.md 正文（Markdown）：背景 / 目标 / 范围 / 验收标准 / 约束' },
      // WI-2026-0026（0025 R-1 收口）: store 层（initTicket）已支持 judgement / reset reason，
      // 在此补 schema 声明，否则 additionalProperties:false 会在 DSH 工具调用层拒收这两参。
      judgement: { type: 'string', description: '可选。需求特性判定表（markdown）：五行维度表+判定结论+置信+推翻约定——模板见调度员 SKILL「intake 必填判定表」段' },
      currentState: { type: 'string', description: '现状确认（intake 第零步）：exists | absent | partial（会写进 TICKET.md 的「## 现状确认」）' },
      outOfScope: { type: 'array', items: { type: 'string' }, description: '不做清单（out_of_scope），每条附一句理由；写成「## 不做清单」' },
      scopes: { type: 'array', items: { type: 'string' }, description: '可选。跨票互斥声明（WI-2027-0019）：本票实改文件/目录前缀数组（相对 repo，如 ["autowonder-bundle/lib/", ".agents/roles/"]）→ frontmatter scopes: 块列表；board 对在途票两两前缀交集检测、transition 进 implementing 时 advisory 告警。缺省/空=不参与互斥（旧票零变化）；非字符串数组 → ERR_BAD_SCOPES' },
      decisions: { type: 'array', items: { type: 'string' }, description: '待决策（decisions）清单，写成「## 待决策」' },
      reset: { type: 'boolean', description: 'true = 重置已存在的工单从头重跑' },
      reason: { type: 'string', description: '可选。仅 reset:true 时用：重置归因（格式「错在①~⑤：<说明>」）' },
      note: { type: 'string', description: 'LOG 里记一行的话（可选）' },
    },
    output: { schema: INIT_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    async execute(args, exec) {
      const workspace = ws(ctx, args, exec)
      // WI-2026-0014: creating with a project fills repo from the registry (ERR_UNKNOWN_PROJECT if dangling).
      if (!args.repo && args.project) {
        const project = await readProject(workspace, String(args.project))
        if (!project) throw new Error(`ERR_UNKNOWN_PROJECT: 项目不存在：${args.project}（先在项目页注册）`)
        args = { ...args, repo: project.repo }
      }
      const squads = await squadsFor(workspace)
      const modes = await loadModes(workspace)
      return lj(initTicket)(workspace, squads, args, modes)
    },
  }), 'autowonder: ticket_init')

  ctx.tools.register(defineTool({
    name: 'ticket_transition',
    description: `推进工单状态：更新 frontmatter（status/step/assignee/rounds/commits/blocked_reason），追加 history 条目，并在 LOG.md 追加一行。合法迁移由 squads 序列 + 调度员决定；本工具只负责原子写入和记录，不做流程判断。每次派工前（to: 进行中）和每步核验后（to: 本步结论）各调用一次。WI-2027-0019：进 implementing 时若与在途票 scopes 前缀冲突 → 返回 warning{level:'advisory', scopeConflicts:[{a:本票,b:他票,paths}]} 并记 LOG「scope 冲突告警（advisory）」；不拦截，canProceed 语义不变。`,
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID' },
      status: { type: 'string', required: true, description: 'intake | clarifying | planning | implementing | reviewing | testing | releasing | done | blocked | cancelled' },
      step: { type: 'string', required: true, description: '当前步骤名，如 design+plan / implement / reviewing / testing / releasing / close' },
      assignee: { type: 'string', required: true, description: 'dispatcher | pm | dev | reviewer | qa | release | human' },
      summary: { type: 'string', required: true, description: '一句话：本次动作与结果，写进 LOG（≤ 300 字）' },
      rounds: { type: 'object', description: '可选 {review_round?, test_round?} 整数，写入 frontmatter' },
      commits: { type: 'object', description: '可选 {base_commit?, head_commit?} sha，写入 frontmatter' },
      blocked_reason: { type: 'string', description: 'status=blocked 时必填：原因与所需决策' },
      size: { type: 'string', description: '可选，intake 判定后写入 S/M/L' },
    },
    output: { schema: TRANSITION_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    async execute(args, exec) {
      const r = await lj(transition)(ws(ctx, args, exec), args)
      const roleAssigned = !['dispatcher', 'human'].includes(args.assignee)
      const cap = callerCapability(exec)
      if (roleAssigned && !cap.canDelegate) {
        r.delegationHint = `当前调用者无法派岗位子代理（preset=${cap.preset ?? 'none'}, depth=${cap.depth}）：岗位只能由本会话代执行。完整隔离需从「交付调度员」数字人会话发起。`
      }
      return r
    },
  }), 'autowonder: ticket_transition')

  ctx.tools.register(defineTool({
    name: 'ticket_handoff',
    description: `在 HANDOFF.md 追加一棒记录并维护编号登记表。opens：本棒新产出的编号（如 dev 交 QA 的 D-1、评审的 R-1、设计风险 DR-1、测试缺陷 DEF-1、假设 A-1），closes：本棒核销的编号（如 QA 关掉 D-1）。工具校验：closes 的编号必须已登记且 open；同前缀编号自动续号。返回当前所有 open 编号，调度员据此判断能否推进（有未核销的 R/DEF 阻塞项不得推进）。`,
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID' },
      role: { type: 'string', required: true, description: '本棒岗位：pm | dev | reviewer | qa | release | dispatcher' },
      step: { type: 'string', required: true, description: '本棒步骤名' },
      verdict: { type: 'string', required: true, description: 'DONE | PASS | REJECT | FAIL | BLOCKED' },
      version: { type: 'string', description: '版本信息：分支、base..head、改动文件摘要（≤ 300 字）' },
      evidence: { type: 'string', description: '证据引用：evidence 文件 + 关键章节（≤ 300 字）' },
      opens: { type: 'array', items: { type: 'string' }, description: '本棒新登记的编号，格式 "D:描述" "R:描述" "DR:描述" "DEF:描述" "A:描述"；编号自动分配（D-1、D-2…）' },
      closes: { type: 'array', items: { type: 'string' }, description: '本棒核销的已有编号，如 ["D-1","R-2"]' },
      close_notes: { type: 'object', description: '可选 { "D-1": "核销说明", ... }' },
      assumptions: { type: 'array', items: { type: 'string' }, description: '本棒替需求方做的假设（会同时登记为 A-n），如 ["byPath 为闭集"]' },
      next: { type: 'string', description: '给下一棒的说明：要读什么、注意什么、禁止什么（≤ 500 字）' },
      autoAdvance: { type: 'boolean', description: '可选。verdict 为 DONE/PASS 且无阻塞编号时，原子地把工单切到下一棒（status/step/assignee），省掉一次 ticket_transition；有阻塞或 verdict 非 DONE/PASS 时不推进（返回 autoAdvance.reason）。序列守卫（WI-2026-0103）：solo/quickfix 序列止于 testing——QA 在 testing 核销后不自动推 releasing，返回 reason/hint 提示调度员显式 handoff 放行；含 reviewing 的序列不受影响' },
      ruleGaps: { type: 'array', items: { type: 'object', properties: { rule: { type: 'string', description: '缺的规范一句话' }, source: { type: 'string', description: '公约 | 技能 | CLAUDE.md' } }, required: ['rule'], additionalProperties: false }, description: '规范缺口：本棒 R/DEF 是哪条规范没覆盖导致的；登记后 close 时由调度员分流' },
    },
    output: { schema: HANDOFF_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    async execute(args, exec) {
      const workspace = ws(ctx, args, exec)
      const r = await lj(handoff)(workspace, args)
      if (Array.isArray(args.ruleGaps) && args.ruleGaps.length) {
        r.ruleGapsRegistered = await recordRuleGaps(workspace, args.id, args.ruleGaps)
      }
      const openGaps = await listRuleGaps(workspace)
      if (openGaps.length) r.ruleGapsOpen = openGaps.map((g) => `${g.ticket}:${g.rule}`)
      return r
    },
  }), 'autowonder: ticket_handoff')

  ctx.tools.register(defineTool({
    name: 'ticket_verify',
    description: `独立复核岗位交付的证据，返回每项检查的 pass/fail 与证据。checks 可选子集，默认按 step 自动选组：
- head_match：code-delivery.md 的 head_commit == git rev-parse <branch>
- red_replay：用 git worktree 检出 RED 提交复跑测试，确认失败（需 code-delivery 标注 RED sha；WI-2026-0089 支持多行 RED 列表逐个复放，0088 K-2——全部按预期失败才 pass）
- tests_green：在 <branch> 上复跑测试命令
- artifact_gate：git diff <head> main --stat 为空 且 两端 ^{tree} 相同（releasing 用）
- tag_points：tag 的 ^{commit} == 目标提交（releasing 用）
- no_deps：package.json 无 dependencies/devDependencies（若存在 CLAUDE.md 要求）
- residue：无 src/server.js 类服务进程、无多余 worktree、无 /tmp/wi-* 残留
测试级确定性门禁（WI-2026-0089 报告 P0-3；testing 步自动并入代码级检查；docs-only/无 evidence/test/ 整组按 step 跳过不误报）：
- test_cases：evidence/test/cases.json 在场/schema 合法/AC 覆盖 100%（无 PRD 票从 TICKET.md 验收标准取编号）
- test_results：results.json 在场/全终态（无 running 残留）/failed·skipped 有理由/passed·failed 有存在的 evidence（路径存在且非空）或 report 摘要
- test_pass：所有 AC ≥1 通过用例、无 failed、无 open major DEF（读 registry）——不做降级通过
- test_freshness：results.head_commit == 分支 HEAD；cases.json 在最近一次上报后被改动（cases_hash 失配）→ FAIL（定向重跑）
- test_integrity：改动含业务代码且未标 RED 提交 → FAIL（堵 red_replay skip-pass 口子）
调度员核验每步必调；任一 fail → 打回。`,
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID' },
      checks: { type: 'array', items: { type: 'string' }, description: '要做的检查子集；省略 = 全部适用的' },
      test_cmd: { type: 'string', description: '测试命令，默认 npm test' },
      tag: { type: 'string', description: 'tag_points 检查用的 tag 名，如 v0.3.0' },
      main: { type: 'string', description: '主分支名，默认 main' },
    },
    output: { schema: VERIFY_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return lj(verify)(ws(ctx, args, exec), args, VERIFY_DEPS)
    },
  }), 'autowonder: ticket_verify')

  ctx.tools.register(defineTool({
    name: 'ticket_test',
    description: `用例级测试结果总账 evidence/test/results.json 的单一写方（报告 P0-2；QA 逐用例上报的强制通道，手改 results.json 无效）。action：
- report：上报/更新一条用例 {caseId, status: running|passed|failed|skipped, error?, evidence?, report?, durationMs?, commit?, classification?, fault?}；只接受 cases.json 在册用例（TC-1/TC1/tc 1 归一化匹配），failed/skipped 必须附 error 理由；withLock+atomicWrite 串行合并，同用例覆盖、非托管字段保留；返回当前状态与剩余数。WI-2026-0089（0088 R-1/R-2 随票修）：status=passed 时附带 error 忽略不入库（契约语义「passed 忽略 error」）；error 入库存原文（仅 trim），markdown 转义/换行折叠收敛在 finalize 渲染层（写读分离）；doc 级盖 cases_hash（cases.json 原文 sha256，供 ticket_verify test_freshness 比对改用例未重跑）。WI-2026-0091（报告 P0-4 失败归因分流）：failed/skipped 终态可带 classification（script|code|env|indeterminate）与 fault?（归责说明）——failed 未显式给 classification 时按 error 自动建议入库（回执 classificationSource=suggested），显式给即人工覆盖（manual），reason 记录建议/覆盖轨迹；passed/running 忽略归因参数；分流路由：code→DEF 回 implement｜script→不建 DEF、回 testing 重派（每用例 ≤2）｜env→skipped+blocked｜indeterminate→blocked 交人（明细见 dispatcher sdlc-pipeline §5 与 references）。
- status：按状态统计（total/running/passed/failed/skipped）+ 逐用例摘要 + 未上报（missing）/清单外（orphans）清单。
- finalize：要求全部在册用例终态；渲染含状态列的结果表（matrix，粘进 test-report.md 用例表核对；passed 行不显示 error 列）；附 test-report.md 用例覆盖核对。
- stale（WI-2026-0093 报告 AW-T6 结果新鲜度）：定向复测清单 rerun——failed 待复测 + case_hash 过期用例（report 时条目级已盖 case_hash=该用例对象 sha256 与 head_commit；0089 cases_hash 是总账级，本票到用例级；键序重排不换指纹；旧账无 case_hash 不误报过期；清单外残留归 finalize orphans 不进清单）。qa 照清单重跑后逐条重新上报；全量终验保留——tests_green 门禁不放松。finalize 回执另增 regression 回归记录表（轮次/head_commit/重跑用例/结果四列，qa test-report 回归记录节照抄工具输出；账本同用例只留一条，行=账本各轮留存视角）。
兼容：工单无 evidence/test/cases.json → report 明确报错（ERR_NO_CASES）、status/finalize 降级跳过（docs-only/旧票）。工单 ID 格式非法 → ERR_BAD_TICKET_ID（与 ticket-store 同口径，0088 QA 观察项统一）。`,
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID' },
      action: { type: 'string', required: true, description: 'report | status | finalize | stale' },
      caseId: { type: 'string', description: 'report 必填：用例 id（TC-1 / TC1 / tc 1 归一化匹配 cases.json 在册清单）' },
      status: { type: 'string', description: 'report 必填：running | passed | failed | skipped' },
      error: { type: 'string', description: 'failed/skipped 必填：失败原因或跳过理由' },
      evidence: { type: 'array', items: { type: 'string' }, description: '可选：证据路径数组（相对工单目录），如 ["evidence/test/shots/TC-1.png"]' },
      report: { type: 'string', description: '可选：输出/报告摘要' },
      durationMs: { type: 'number', description: '可选：用例执行耗时毫秒（非负）' },
      commit: { type: 'string', description: '可选：结果对应的提交 sha' },
      classification: { type: 'string', description: '可选（failed/skipped 终态）：人工归因 script | code | env | indeterminate——failed 未给时工具按 error 自动建议入库（classificationSource=suggested），显式给即覆盖（manual）' },
      fault: { type: 'string', description: '可选：归责说明（如「选择器过期」「网络抖动」），随 failed/skipped 终态入库' },
      branch: { type: 'string', description: '可选：覆盖 TICKET.md frontmatter 的 branch 缺省' },
      head_commit: { type: 'string', description: '可选：覆盖 TICKET.md frontmatter 的 head_commit 缺省' },
    },
    output: { schema: TEST_OUTPUT_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    async execute(args, exec) {
      return lj(ticketTest)(ws(ctx, args, exec), args)
    },
  }), 'autowonder: ticket_test')

  ctx.tools.register(defineTool({
    name: 'ticket_workspace',
    description: '工单工作副本与预览环境：prepare（幂等 clone 到 tickets/<id>/code/，分支 aw/<id>，基点=生产分支 HEAD，frontmatter 记 project/base_commit）；start（起预览 server：端口分配+PID+日志+健康轮询）；stop（杀进程树）；status（查运行状态）。prepare 重复调用复用不重建（reused:true）。',
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID' },
      action: { type: 'string', required: true, description: 'prepare | start | stop | status' },
      options: { type: 'object', description: '{ port?, readyTimeout?, project?, force? }：start 传端口与健康超时；prepare 可传 project 覆盖与 force:true 重建无效 code/' },
    },
    output: { schema: WORKSPACE_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = ws(ctx, args, exec)
      const o = args.options || {}
      const dispatch = {
        prepare: () => prepareWorkspace(workspace, args.id, { project: o.project, force: o.force }),
        start: () => previewStart(workspace, args.id, { port: o.port, readyTimeout: o.readyTimeout }),
        stop: () => previewStop(workspace, args.id),
        status: () => previewStatus(workspace, args.id),
      }
      const fn = dispatch[String(args.action || '').trim().toLowerCase()]
      if (!fn) throw new Error(`ERR_BAD_ACTION: action 不合法：${args.action}（可用：prepare / start / stop / status）`)
      return lj(fn)()
    },
  }), 'autowonder: ticket_workspace')

  ctx.tools.register(defineTool({
    name: 'ticket_lessons_health',
    description: 'lessons 健康体检（只读）：扫 tickets/_lessons/index.md 输出分级报告——重复条目（跨票同题 / 同票同编号多次折入）、死链（引用不存在的票，含索引块源票已消失，整块条目连坐）、过期条目（头部 repo= 路径失效〔块级〕与工作区内可核验路径失效；/tmp 与外来相对路径不核）、健康条数；归档段（## 归档（死链块…））块单列 archived 计数与清单、不入死链（0122 评审 P-1）；adoption.md 在场时附采纳台账统计面。全程零写回（1 次 readFile + tickets/ readdir + 限额 stat；查询预算：文件读 ≤3），不做修复——修复另票。口径详见 autowonder-bundle/docs/lessons-health.md。',
    parameters: { workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' } },
    output: { schema: HEALTH_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    isConcurrencySafe: () => true,
  async execute(args, exec) {
      return lj(lessonsHealth)(ws(ctx, args, exec))
    },
  }), 'autowonder: ticket_lessons_health')

  ctx.tools.register(defineTool({
    name: 'ticket_resume',
    description: '轻量恢复摘要（只读）：换会话续跑前先看本工具，不必读 15KB HANDOFF。参数 {workspace, id} → ≤1KB 结构化摘要五要素：①当前 status/step/assignee ②末两棒 handoff 结论+证据引用 ③未决编号（open R/D/DEF/A 与阻塞子集，从 registry.json 读）④测试命令与最近一轮数字（test-report 摘读，缺失回退 HANDOFF）⑤剩余 AC/未完成项；末尾一行「建议下一步」（M-18 派生提示轻量版）。done/cancelled 票输出 ended 标记式样防误报。全程零写回（只读 TICKET frontmatter/HANDOFF/registry/test-report，不新造状态）。',
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID' },
    },
    output: { schema: RESUME_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return lj(ticketResume)(ws(ctx, args, exec), args.id)
    },
  }), 'autowonder: ticket_resume')

  ctx.tools.register(defineTool({
    name: 'ticket_spawn',
    description: `根会话专用——为一张工单排程独立「专票会话」（入口无状态模型 T-2，WI-2027-0021）：①读工单 frontmatter（mode 缺省 it）②读 modes.json 当前模式 roleBindings.dispatcher 指向的调度员角色文件（让位目标，勿写死：it→aw-dispatcher / nurse→clinic-dispatcher）③组装专票启动模板（首行「【专票会话】WI-…」触发入口转发器让位；含 ticket_resume 第一步、以上述调度员角色文件为人格、回报协议「完成只落盘 evidence，结论一行，不在会话外展开」）④schedule_create target=new（now+2min、COUNT=1、title「WI-<id> 专票会话」）⑤幂等：同票 active 排程已存在 → spawned:false + reason:"exists" + 已有 scheduleId，不重复 spawn。排程工具仅根会话可调：子代理态调用返回 ERR_ROOT_ONLY（不静默）；排程工具不在可用面 → ERR_SCHEDULE_UNAVAILABLE。返回 { id, mode, dispatcher, spawned, scheduleId, template(首行), reason?, scheduledAt?, scheduledAtLocal? }。回执措辞：「已排程 WI-x 专票会话，约 2 分钟内开启，结论看盘面」。本工具不写工单目录（只读 frontmatter / modes.json / 角色文件）。`,
    parameters: {
      workspace: { type: 'string', description: '工作区绝对路径；省略则用当前会话工作目录（子智能体的 cwd 回退命不中工作区根，必须显式传）' },
      id: { type: 'string', required: true, description: '工单 ID' },
    },
    output: { schema: SPAWN_SCHEMA, render: (_a, v) => JSON_OUT(v) },
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspace = ws(ctx, args, exec)
      // 生产 io：经宿主 Tools 服务取 schedule_* 注册定义并以其 execute 直调（同一 exec：调用方根 Agent + 取消 signal；
      // 排程工具自身的 subagent_session / not_future 等码由 lib 收敛为 ERR_SCHEDULE_*）。scope 不可见 → undefined → ERR_SCHEDULE_UNAVAILABLE。
      const scheduleTool = (name) => {
        try {
          const reg = typeof ctx.tools?.getRegistration === 'function' ? ctx.tools.getRegistration(name) : undefined
          return typeof reg?.execute === 'function' ? reg : undefined
        } catch { return undefined }
      }
      const create = scheduleTool('schedule_create')
      const list = scheduleTool('schedule_list')
      return lj(ticketSpawn)(workspace, args, {
        delegationDepth: callerDepth(exec),
        ...(create ? { scheduleCreate: (a) => create.execute(a, exec) } : {}),
        ...(list ? { listSchedules: (a) => list.execute(a, exec) } : {}),
      })
    },
  }), 'autowonder: ticket_spawn')

  // HTTP for the Web board: thin adapter over the pure route handlers in lib/routes.js.
  const deps = defaultDeps(ctx)
  // WI-2026-0067（契约 §2/§4）：routes 层 POST /config 成功后的 notifyConfigChanged 缝隙在此
  // 接 ctx.emit（缺省 no-op，测试注入 spy）。时间戳只作事件载荷；客户端 onmessage 无脑刷新。
  deps.notifyConfigChanged = () => ctx.emit(CONFIG_CHANGED, { at: new Date().toISOString() })
  // WI-2026-0041: webServer is a HOST-level service — its registrations outlive this plugin's
  // context, so dropping the disposer leaked the /autowonder prefix across disable/enable
  // cycles ("duplicate prefix route" on every hot reload). Collect every host-level disposer
  // here and return a combined one from apply; ctx-scoped registrations (tools.register,
  // ctx.effect, SSE per-connection listeners) already die with the context and stay out.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: '/autowonder',
    handler: async (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') { res.statusCode = 403; res.end(); return }
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      let body
      if (req.method === 'POST') {
        const chunks = []
        for await (const c of req) chunks.push(c)
        const text = Buffer.concat(chunks).toString('utf8')
        body = text ? JSON.parse(text) : {}
      }
      // ROADMAP 10.4 — SSE stream: the board subscribes instead of polling every 5 s.
      if (req.method === 'GET' && url.pathname === '/autowonder/events') {
        res.statusCode = 200
        res.setHeader('content-type', 'text/event-stream')
        res.setHeader('cache-control', 'no-store')
        res.setHeader('connection', 'keep-alive')
        res.write(': stream open\n\n')
        // ④: subscribe through the bus instead of the store's private listener array — the
        // disposer ctx.on returns removes this connection's listener; whatever is still
        // registered dies with the plugin's own unload.
        const off = ctx.on(TICKET_CHANGED, (e) => { try { res.write(`data: ${JSON.stringify(e)}\n\n`) } catch { /* closed mid-write */ } })
        const offCfg = ctx.on(CONFIG_CHANGED, (e) => { try { res.write(`data: ${JSON.stringify(e)}\n\n`) } catch { /* closed mid-write */ } })
        const ping = setInterval(() => { try { res.write(': ping\n\n') } catch { /* ignore */ } }, 15000)
        req.on('close', () => { off(); offCfg(); clearInterval(ping) })
        return
      }
      // WI-2026-0065 — 主行只处理工单核心域（mainRowSubs）。可选行（projects/modes/backlog/
      // settings）的路由由各自 insert 行的更长前缀接住（最长前缀优先匹配）；对应行被关闭时，
      // 请求落回本前缀并被 allow 守卫拒为 404——不形成假开关（ADR-0004 D1 对抗③）。
      const { code, body: out } = await handleSafe({ method: req.method, path: url.pathname.slice('/autowonder'.length) || '/', query: url.searchParams, body }, deps, { allow: mainRowSubs() })
      res.statusCode = code
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify(out))
    },
  }), 'autowonder: board-routes')
}
