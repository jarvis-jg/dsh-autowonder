/**
 * WI-2026-0135 — 模式预设注册接管（ADR-0007 阶段3a：数字人插件退役前置）。
 *
 * 移植并改造自 digital-humans/lib/mode-presets.js + lib/preset-builder.js（跨插件目录 import
 * 不可解析，绝不跨插件 import——0037 P-1 教训；同源字面量由两端测试各自锁定，漂移即红）。
 * 数据源改造（ADR-0007 新真源）：
 *   · 模式清单 = 工作区 modes.json（本 bundle lib/mode-store.js loadModes 已有，含缺省 it 兜底）；
 *   · persona  = 工作区 .agents/roles/<dispatcher>.md 全文（0133 角色文件化产物，非 profile.json）；
 *   · 技能面零注入——rank100 项目 .dsh/.agents 已由宿主全局注入，预设不再携带 customSkillDirs
 *     （宿主要求字段 → 显式空数组）。
 * 并轨关键（Duplicate 容错，digital-humans DR-1 同款）：并轨期数字人插件先注册同 id
 * dh-mode-<id>，bundle 注册必撞 → 捕获 → warn + 跳过，先到先得，零破坏并轨。
 * 禁线（0131 §1③ 未知项不碰）：只走 ctx.agentPresets.register（内存注册表），不写宿主持久层
 * （settings/CAS/注销链均不碰）；register 返回的 disposer 有意不持有——并轨期 bundle 热重载/
 * 停用不得把 dh-mode-* 从注册表摘掉（重载撞 Duplicate→跳过=幂等安全），宿主按声明插件归属清理。
 * 生命周期 = 插件 init 时一次性注册（index.js apply 接线）；mode-changed 增量重算并轨期仍由
 * 数字人插件承担，退役后的接管属阶段3b/4（不在本票）。
 * WI-2026-0136（0108 同族）：0135 的单次 listWorkspaceDirs 在 workspaceRegistry 实体缓存经宿主
 * [Service.init] 异步填充完成前会扑空（list() 恒空 / 抛 'workspace registry is not started yet'）
 * → cwd 兜底（宿主进程目录无 modes.json）→ 两预设静默丢失。本票加 readWorkspaceRegistry
 * 状态机 + registerModePresetsWithRetry 有限退避重试（0108 readWorkspaceRegistryOnce 同源字面量
 * 复制，跨插件不可 import——0037 P-1）：ready 即终局扫完即停、超限显式 warn、单发 setTimeout
 * +unref 不常驻、插件卸载即止（ctx.effect 清理）；每轮全量重跑 registerModePresets（Duplicate
 * 捕获跳过 = 并轨期幂等语义一致）。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadModes, MODE_ID_RE } from './mode-store.js'

/** 模式预设统一 order=10（digital-humans A-3 同款：内置预设 1-5 之后、数字人预设 100+ 之前）。 */
export const MODE_PRESET_ORDER = 10

/** 预设 id 前缀（digital-humans/lib/store.js PRESET_PREFIX 字面量复制，跨插件不可 import）。 */
export const PRESET_PREFIX = 'dh-'

/** 模式影子预设 id：`dh-mode-<modeId>`（同 digital-humans modeShadowId / presetIdFor('mode-<id>')）。 */
export function modeShadowId(modeId) {
  return `${PRESET_PREFIX}mode-${modeId}`
}

/** builtin 旗标过滤（AC6 语义保持，与 mode-store isBuiltin 同构）：builtin === true → 跳过注册。 */
export function isBuiltinMode(mode) {
  return !!mode && mode.builtin === true
}

/** 桥侧 id 合法性守卫：非 MODE_ID_RE 的 mode id 会生成非法预设 id，跳过并告警（AC8 降级式样）。 */
export function isValidModeId(modeId) {
  return typeof modeId === 'string' && MODE_ID_RE.test(modeId)
}

/** dispatcher id 白名单守卫：只允许 slug 形（防路径穿越，如 '../..'），与 MODE_ID_RE 家族一致。 */
const DISPATCHER_ID_RE = /^[a-z0-9][a-z0-9-]*$/

/**
 * 读角色文件全文（新真源）：.agents/roles/<dispatcher>.md。缺失/不可读/非法 id → null（调用方跳过+warn），
 * 绝不抛错——角色文件是软依赖，缺文件不炸 init。
 */
export async function readRolePersona(ws, dispatcherId) {
  if (typeof ws !== 'string' || !ws) return null
  if (typeof dispatcherId !== 'string' || !DISPATCHER_ID_RE.test(dispatcherId)) return null
  try {
    return await readFile(join(ws, '.agents', 'roles', `${dispatcherId}.md`), 'utf8')
  } catch {
    return null
  }
}

/** 角色 md frontmatter 平键提取（name/title 供 description；YAML 子集：平键 + 可选引号）。
 * WI-2027-0007 起导出：role-preset-registrar 同插件复用（同 bundle 允许 import，跨插件仍禁止）。 */
export function frontmatterField(text, key) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!m) return ''
  const line = m[1].split(/\r?\n/).find((l) => l.startsWith(`${key}:`))
  if (!line) return ''
  return line.slice(key.length + 1).trim().replace(/^["']|["']$/g, '')
}

/**
 * PLAN_MODE_SECTION — digital-humans/lib/preset-builder.js 字面量复制（跨插件不可 import；
 * digital-humans 侧 test/mode-presets.test.js 锁原版、本 bundle 侧测试锁关键片段，漂移即红）。
 */
const PLAN_MODE_SECTION = `You are in plan mode. Stay in plan mode until the user approves your plan through exit_plan_mode or switches the session mode. Imperative language to implement changes means plan the implementation, not execute it. A user's conversational agreement — including an answer confirming something you asked — approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.

Explore first. Use non-mutating reads, searches, and analysis to ground the plan in actual files and facts. Do not edit or write files, change configuration, or otherwise carry out the plan yet.

The tool catalog stays the same across modes for request-cache stability. Do not use todo_write to track this planning phase. Resolve discoverable facts by inspection; use ask_user_question only for user-owned choices or material ambiguity.

When ready, call exit_plan_mode with the complete plan markdown starting with a # title as the only and final tool call in that assistant response.`

/** AGENTS.local 变体（preset-builder localVariants 平键子集：本模块 instructionFiles 恒 ['AGENTS.md']）。 */
const LOCAL_INSTRUCTIONS = ['AGENTS.local.md']

/**
 * 插件面组装（移植 preset-builder buildPresetDefinition，能力面缺省全开——角色 md 无 capabilities 段，
 * 与 builder「caps.x !== false 即启用」的缺省语义一致；按角色裁能力属阶段3b/4，另票）。
 * 唯一改造点：skill-filesystem customSkillDirs 显式空数组（技能面零注入）。
 */
function buildModePlugins(mode, personaPrefix, allowedAgentPresets) {
  const isWin = process.platform === 'win32'
  return [
    {
      id: 'persona',
      name: '@deepseek-ai/dsh-persona',
      config: { prefix: personaPrefix },
    },
    {
      id: 'agent-instructions',
      name: '@deepseek-ai/dsh-agent-instructions',
      config: {
        maxBytes: 65536,
        instructionFileCandidates: ['AGENTS.md'],
        localInstructionFileCandidates: LOCAL_INSTRUCTIONS,
      },
    },
    { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
    isWin
      ? { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh' }
      : { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash' },
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    {
      id: 'tool-fs-search',
      name: '@deepseek-ai/dsh-tool-fs-search',
      config: { sampleOverCapGlobResults: false },
    },
    { id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs' },
    {
      // WI-2026-0135 改造点：技能面零注入（rank100 项目 .dsh/.agents 已全局）——
      // 宿主要求字段 → 显式空数组，语义=只扫默认根，不带预设私有技能目录。
      id: 'skill-filesystem',
      name: '@deepseek-ai/dsh-skill-filesystem',
      config: { includeDefaultRoots: true, customSkillDirs: [], watch: true },
    },
    { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
    {
      id: 'compaction',
      name: 'cordis:group',
      group: true,
      isolate: { compaction: true, toolResultPruner: true },
      config: [
        { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
        { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
        {
          id: 'tool-result-pruner',
          name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
          config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 },
        },
      ],
    },
    { id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' },
    { id: 'present', name: '@deepseek-ai/dsh-tool-present' },
    { id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' },
    { id: 'command-goal', name: '@deepseek-ai/dsh-command-goal' },
    { id: 'tool-goal', name: '@deepseek-ai/dsh-tool-goal' },
    {
      id: 'planning',
      name: 'cordis:group',
      group: true,
      isolate: { planMode: true },
      config: [
        {
          id: 'plan-mode',
          name: '@deepseek-ai/dsh-plan-mode',
          config: { section: PLAN_MODE_SECTION },
        },
      ],
    },
    {
      id: 'tool-todo',
      name: '@deepseek-ai/dsh-tool-todo',
      config: { allowParallelInProgress: true },
    },
    {
      id: 'delegation',
      name: 'cordis:group',
      group: true,
      config: [
        {
          id: 'tool-subagent-control',
          name: '@deepseek-ai/dsh-tool-subagent-control',
          config: { interrupt: false },
        },
        {
          id: 'tool-subagent',
          name: '@deepseek-ai/dsh-tool-subagent',
          config: {
            provider: 'spawn',
            toolName: 'subagent',
            modelSelection: true,
            modelDiscovery: true,
            ...(allowedAgentPresets.length > 0 ? { allowedAgentPresets } : {}),
          },
        },
        {
          id: 'tool-subagent-fork',
          name: '@deepseek-ai/dsh-tool-subagent',
          config: { provider: 'fork', toolName: 'subagent_fork' },
        },
      ],
    },
    {
      id: 'tool-web',
      name: '@deepseek-ai/dsh-tool-web',
      config: { fetch: true, searchTimeoutMs: 60000 },
    },
    { id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' },
  ]
}

/**
 * 模式影子预设定义（纯函数，f(mode, 角色文件全文)）：
 *   id=dh-mode-<modeId>、name=模式·<模式名>、order=10、description 含 dispatcher 显示名与角色清单
 *   （digital-humans modeDescription/modeContextLine 同款文案）、persona=角色文件全文+一行模式上下文
 *   （A-5 同款）、delegation 白名单=mode.roles → dh-<id>。
 * 退化输入（缺名/空角色/空文本）不抛，字段按 digital-humans 同款回退。
 */
export function buildModePresetDefinition(mode, personaText) {
  const m = mode && typeof mode === 'object' ? mode : {}
  const roles = Array.isArray(m.roles) ? m.roles.filter((r) => typeof r === 'string' && r) : []
  const modeName = m.name || m.id || ''
  const who = frontmatterField(String(personaText || ''), 'name') || m.dispatcher || ''
  const roleList = roles.length ? roles.join('、') : '无'
  const description = `${modeName}模式：以「${who}」为调度人格的模式会话入口；可派工角色：${roleList}。`
  const contextLine = `模式上下文：本会话由工作区模式「${modeName}」创建，你以「${who}」的人格与技能服务该模式；可派工角色：${roleList}；模式会话≠工单，正式流程走看板或调度员会话。`
  const prefix = [String(personaText || '').trim(), contextLine].filter(Boolean).join('\n\n')
  const allowedAgentPresets = roles.map((r) => `${PRESET_PREFIX}${r}`)
  return {
    id: modeShadowId(m.id),
    name: `模式·${modeName}`,
    description,
    order: MODE_PRESET_ORDER,
    plugins: buildModePlugins(m, prefix, allowedAgentPresets),
  }
}

/**
 * 生命周期入口：对（若干）工作区的 enabled 模式逐个注册 dh-mode-<id> 影子预设。
 *
 * deps（全部显式注入，测试 mock 友好）：
 *   · workspaces: string[]  — 工作区绝对路径（index.js 接线经 listWorkspaceDirs(ctx) 枚举）
 *   · agentPresets          — 宿主 ctx.agentPresets（或测试 mock）；缺 register → ERR_NO_AGENT_PRESETS
 *   · logger?               — 宿主 ctx.logger（warn 通道；缺席静默）
 * 返回 { registered: [{modeId, presetId}], skipped: [{modeId, reason, ...}] }——测试断言面。
 *
 * 过滤序（digital-humans syncModePreset 同款）：invalid-id(warn) → builtin:true(AC6 静默跳过)
 * → enabled===false(AC7 跳过) → 角色文件缺失(warn) → 注册（任何错误捕获→warn+跳过，DR-1）。
 * loadModes 损坏/缺失→缺省 it 兜底、绝不抛；角色文件软依赖，缺失只降级。
 */
export async function registerModePresets(deps = {}) {
  const workspaces = (Array.isArray(deps.workspaces) ? deps.workspaces : []).filter(
    (w) => typeof w === 'string' && w,
  )
  const agentPresets = deps.agentPresets
  if (!agentPresets || typeof agentPresets.register !== 'function') {
    throw new Error('ERR_NO_AGENT_PRESETS: registerModePresets 需要注入 agentPresets.register（宿主 ctx.agentPresets 或测试 mock）——本模块自身绝不真写宿主持久层')
  }
  const logger = deps.logger && typeof deps.logger.warn === 'function' ? deps.logger : null
  const warn = (msg) => { try { logger?.warn?.(`autowonder: ${msg}`) } catch { /* 日志通道故障不外抛 */ } }
  const result = { registered: [], skipped: [] }
  for (const ws of workspaces) {
    const modes = await loadModes(ws)
    for (const mode of modes) {
      const modeId = mode && typeof mode.id === 'string' ? mode.id : undefined
      if (!isValidModeId(modeId)) {
        result.skipped.push({ modeId: String(modeId ?? ''), reason: 'invalid-id' })
        warn(`模式 id 非法，跳过模式预设：${String(modeId)}`)
        continue
      }
      if (isBuiltinMode(mode)) { // AC6：builtin:true 保留给 DSH 原生，全通道过滤（桥侧保险）
        result.skipped.push({ modeId, reason: 'builtin' })
        continue
      }
      if (mode.enabled === false) { // AC7：停用 → 保持注销态（不注册）
        result.skipped.push({ modeId, reason: 'disabled' })
        continue
      }
      const persona = await readRolePersona(ws, mode.dispatcher)
      if (!persona) {
        result.skipped.push({ modeId, reason: 'role-file-missing', dispatcher: String(mode.dispatcher ?? '') })
        warn(`模式 "${modeId}" 的调度员角色文件 "${String(mode.dispatcher ?? '')}.md" 缺失或不可读（.agents/roles/），跳过模式预设`)
        continue
      }
      const def = buildModePresetDefinition(mode, persona)
      try {
        await agentPresets.register(def) // disposer 有意不持有——见文件头「并轨」注
        result.registered.push({ modeId, presetId: def.id })
      } catch (err) {
        // DR-1 同款：预设 id 撞车（并轨期数字人插件在先注册）或挂载错误 → 先到先得，不炸
        result.skipped.push({ modeId, presetId: def.id, reason: 'register-failed', error: String(err?.message ?? err) })
        warn(`模式预设 "${def.id}" 注册失败（撞车或挂载错误），跳过：${String(err?.message ?? err)}`)
      }
    }
  }
  return result
}

/**
 * WI-2026-0136 — 读一次登记册（0108 readWorkspaceRegistryOnce 同款状态机，同源字面量复制）：
 * 'ready'=list() 给出非空工作区表；'empty'=表为空（rc.2 下同样可能是 init 未完成的面相）；
 * 'missing'=服务未挂；'error'=list() 抛（init 未完成实证路径）。任何路径都不抛——
 * 判定交给状态，兜底交给 cwd（DR-2 同款）。
 */
export function readWorkspaceRegistry(ctx) {
  try {
    const reg = ctx?.get?.('workspaceRegistry')
    if (!reg || typeof reg.list !== 'function') return { state: 'missing', dirs: [] }
    const list = reg.list() || []
    const dirs = []
    for (const w of list) {
      const envId = w?.defaultEnvironmentId
      const main = envId ? reg?.environments?.mainDirectory?.(envId) : undefined
      if (typeof main === 'string' && main) dirs.push(main)
      for (const legacy of [w?.path, w?.directory, w?.cwd]) {
        if (typeof legacy === 'string' && legacy) dirs.push(legacy)
      }
    }
    return { state: list.length ? 'ready' : 'empty', dirs }
  } catch {
    return { state: 'error', dirs: [] }
  }
}

/** 每轮枚举目录：registry 目录 + workingDirectory cwd 兜底（DR-2，行为不回退）+ 终极 process.cwd()。 */
export function enumerateWorkspaceDirs(ctx, registryDirs) {
  const dirs = (Array.isArray(registryDirs) ? registryDirs : []).filter((d) => typeof d === 'string' && d)
  try {
    const wd = ctx?.get?.('workingDirectory')
    const cwd = wd ? (wd.cwd ?? (typeof wd.current === 'function' ? wd.current() : undefined)) : undefined
    if (typeof cwd === 'string' && cwd) dirs.push(cwd)
  } catch { /* ignore */ }
  if (!dirs.length) dirs.push(process.cwd())
  return [...new Set(dirs)]
}

/**
 * 单次工作区枚举（v3 mainDirectory + legacy + cwd 兜底 + process.cwd 终极，去重保序）——
 * 0135 对外形状不变，现由 readWorkspaceRegistry + enumerateWorkspaceDirs 组合而成（单一真源）；
 * init 接线时序请用 registerModePresetsWithRetry（0136：单次枚举会扑空，见其注释）。
 */
export function listWorkspaceDirs(ctx) {
  return enumerateWorkspaceDirs(ctx, readWorkspaceRegistry(ctx).dirs)
}

/* ───────────── WI-2026-0136 — 晚就绪有限退避重试（0108 同族，同源字面量复制纪律） ───────────── */

/** 重试缺省（0108 对齐）：总轮数=首轮+5 重试；退避累计 ≤6.2s；上限时长硬顶 8s。 */
export const MODE_SCAN_RETRY_DEFAULTS = Object.freeze({
  maxAttempts: 6,
  delaysMs: Object.freeze([200, 400, 800, 1600, 3200]),
  deadlineMs: 8000,
})

/** 归一化重试参数（config.modeScan 可覆盖，测试传微小值；带安全钳位防配置失控）。 */
export function normalizeModeScanRetry(input) {
  const d = MODE_SCAN_RETRY_DEFAULTS
  const clamp = (v, lo, hi) => (Number.isFinite(v) && v >= lo ? Math.min(v, hi) : undefined)
  const maxAttempts = clamp(Number(input?.maxAttempts), 1, 20) ?? d.maxAttempts
  const delaysMs = Array.isArray(input?.delaysMs) && input.delaysMs.length > 0 && input.delaysMs.every((n) => Number.isFinite(n) && n >= 0)
    ? input.delaysMs.slice(0, 32).map((n) => clamp(n, 0, 5000))
    : [...d.delaysMs]
  const deadlineMs = clamp(Number(input?.deadlineMs), 0, 30000) ?? d.deadlineMs
  return { maxAttempts, delaysMs, deadlineMs }
}

/**
 * 生命周期入口（index.js apply 接线，fire-and-forget 不变）：登记册状态机判定 + 非 ready
 * 有限退避重试（轮数/退避/deadline 经 deps.modeScan=config.modeScan 可覆盖+钳位）+ ready 即
 * 终局（本轮即最终真值，即使零模式）+ 超限显式 warn（含登记册状态+已枚举目录清单，AC-2）。
 * 每轮全量重跑 registerModePresets：Duplicate 捕获跳过天然幂等（并轨期语义一致，AC-1 交互零回退）；
 * cwd 兜底与 loadModes 缺省 it 兜底每轮保持（AC-2 不回退）。单发 setTimeout+unref 不常驻，
 * 插件卸载即止（ctx.effect 清理）；返回末轮 registerModePresets 结果（测试断言面）。
 */
export async function registerModePresetsWithRetry(deps = {}) {
  const ctx = deps.ctx ?? null
  const agentPresets = deps.agentPresets
  const logger = deps.logger && typeof deps.logger.warn === 'function' ? deps.logger : null
  const warn = (msg) => { try { logger?.warn?.(`autowonder: ${msg}`) } catch { /* 日志通道故障不外抛 */ } }
  const retry = normalizeModeScanRetry(deps.modeScan)
  const startedAt = Date.now()
  let disposed = false
  let timer = null
  let wake = null
  /** 卸载即止：作废后续轮 + 清未决定时器 + 唤醒睡眠中的循环（经 ctx.effect 登记为插件 effect）。 */
  const dispose = () => {
    disposed = true
    if (timer) { clearTimeout(timer); timer = null }
    if (wake) { wake(); wake = null }
  }
  if (ctx && typeof ctx.effect === 'function') {
    ctx.effect(() => dispose, 'autowonder: mode preset retry timer')
  }
  /** 轮间退避：单发 setTimeout+unref（不保活事件循环），dispose 唤醒避免悬挂。 */
  const sleep = (ms) => new Promise((resolve) => {
    timer = setTimeout(() => { timer = null; wake = null; resolve() }, ms)
    timer.unref?.()
    wake = resolve
  })
  let lastResult = undefined
  let attempt = 0
  while (true) {
    if (disposed) return lastResult
    attempt++
    let state = 'missing'
    let dirs = []
    try {
      const once = readWorkspaceRegistry(ctx)
      state = once.state
      dirs = enumerateWorkspaceDirs(ctx, once.dirs)
      lastResult = await registerModePresets({ workspaces: dirs, agentPresets, logger })
      // WI-2027-0007：角色 dispatch 预设与模式预设同轮注册（复用同一重试状态机与目录枚举；
      // 容错语义对称——首轮异常外抛、后台轮 warn 收敛；注册端 Duplicate 捕获跳过=幂等，见
      // lib/role-preset-registrar.js）。roleRegistrar 缺席 → 零行为变化（0136 回归面）。
      if (typeof deps.roleRegistrar === 'function') {
        try {
          const roles = await deps.roleRegistrar({ workspaces: dirs, agentPresets, logger })
          lastResult = { ...(lastResult ?? { registered: [], skipped: [] }), roles }
        } catch (err) {
          if (attempt === 1) throw err
          warn(`角色预设注册轮失败，继续退避重试：${String(err?.message ?? err)}`)
        }
      }
    } catch (err) {
      // 首轮异常外抛（与 0135 单发 .catch(warn) 接线语义一致，如 ERR_NO_AGENT_PRESETS）；
      // 后台轮收敛 warn 不中断重试链（有限轮数兜底）。
      if (attempt === 1) throw err
      warn(`模式预设注册重试轮失败，继续退避重试：${String(err?.message ?? err)}`)
    }
    if (state === 'ready') return lastResult
    if (attempt >= retry.maxAttempts || Date.now() - startedAt >= retry.deadlineMs) {
      warn(`模式预设注册扫描：等待工作区登记册就绪超限（已扫 ${attempt}/${retry.maxAttempts} 次、耗时 ${Date.now() - startedAt}ms，登记册状态：${state}），本次按 cwd 兜底收尾不再重试；已枚举目录：[${dirs.join(' , ')}]`)
      return lastResult
    }
    if (disposed) return lastResult
    await sleep(retry.delaysMs[Math.min(attempt - 1, retry.delaysMs.length - 1)])
  }
}
