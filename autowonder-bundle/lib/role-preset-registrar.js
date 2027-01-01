/**
 * WI-2027-0007 — 角色 dispatch 预设注册器（方案 1：角色预设回归，preset 组合行按能力声明装配）。
 *
 * mode-preset-registrar.js（WI-2026-0135 模式注册器）同构扩展，同插件内 import 复用其
 * readRolePersona/frontmatterField（同 bundle 允许 import；跨插件仍绝不 import——0037 P-1）。
 * 数据源与装配：
 *   · 声明 = .agents/roles/<roleId>.md frontmatter `capabilities:` 节（随角色文件走，角色文件即真源）：
 *       capabilities:
 *         dispatch: true            # 显式加入制：true 才注册 aw-role-<id> 预设（enabled 角色才注册）
 *         caps:                     # 组合行开关裁剪（减法式）：与 digital-humans preset-builder
 *           delegation: false       #   「caps.x !== false 即挂载」同语义——基座默认集全开，
 *           planning: false         #   角色只声明「我不要什么」；未声明键回缺省全开
 *           schedule: false         #   （新增基座默认插件自动继承，白名单漂移故障模式不存在）。
 *         pluginsOmit: []           # caps 之上的细粒度插件 id 减法（含 cordis:group 组内成员）；
 *                                   # 骨架保护集（persona/agent-instructions/compaction）不可裁，命中即 warn+忽略。
 *         pluginsAdd: []            # 预留加法口：本票解析在场、装配器不消费（扩全量票再定语义）。
 *         customSkillDirs: []       # 预设私有技能目录；试点恒空=技能面零注入纪律（0135 同款）。
 *   · persona = 角色文件五段精炼（role/responsibilities/style/guardrails/extraInstructions 逐段全文，
 *     canonical 顺序）+ 头部行（frontmatter name/title）+ 尾部一行角色上下文——skills/delegationTargets
 *     段非 persona（前者走预设技能面、后者映射 delegation 白名单，不靠正文重复）。
 *   · 命名 = aw-role-<roleId>（与 mode 影子预设 dh-mode-<id>、数字人 dh-<id> 三个命名空间互不冲突，
 *     与停用中的数字人插件零碰撞——票面「命名前缀可识别」）；order=20（模式预设 10 之后）。
 * 注册纪律（0135 同款，逐条对齐）：
 *   · 只走 agentPresets.register（内存注册表）——注入缺失即 ERR_NO_AGENT_PRESETS 显式错；
 *     disposer 有意不持有（热重载撞 Duplicate → 捕获跳过 = 幂等安全），禁写宿主持久层（0131 §1③）。
 *   · Duplicate 容错（DR-1 式样）：同 id 撞车（与 mode preset/数字人残留并存）→ 捕获 → warn + 跳过，
 *     先到先得零破坏；单角色失败不中断其余角色。
 *   · 过滤序：invalid-id(warn) → frontmatter 缺失(warn) → status retired/disabled(跳过) →
 *     dispatch!==true(跳过，显式加入制) → 注册（任何错误捕获 → warn+跳过）。
 *   · 角色目录缺失 = 软依赖降级（零注册不炸 init），与角色文件软依赖同语义。
 * 生命周期：不经独立重试状态机——由 index.js 以 deps.roleRegistrar 注入
 * registerModePresetsWithRetry（0136 状态机），与模式预设同轮注册、同目录枚举、同幂等语义。
 * 试点（本期唯一注册面）：aw-reviewer（裁 delegation+office/planning/schedule=写入类插件组）/
 * aw-qa（裁 delegation+office=产物写）/aw-release（全量减 delegation）；其余角色无声明=不注册。
 */
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { frontmatterField } from './mode-preset-registrar.js'

/** 角色预设统一 order=20：模式预设（10）之后；与数字人 100+ 无冲突。 */
export const ROLE_PRESET_ORDER = 20

/** 角色预设 id 前缀（票面建议式样，命名可识别）。 */
export const ROLE_PRESET_PREFIX = 'aw-role-'

/** 角色 id 守卫：slug 形（防路径穿越），与 0135 DISPATCHER_ID_RE / MODE_ID_RE 家族一致。 */
const ROLE_ID_RE = /^[a-z0-9][a-z0-9-]*$/

/** 组合行 caps 开关键集：与 preset-builder 条件挂载开关一一对应（delegation/planning/schedule/webSearch/office）。 */
export const ROLE_CAP_KEYS = Object.freeze(['delegation', 'planning', 'schedule', 'webSearch', 'office'])

/** 缺省组合行开关（减法式缺省：基座默认集全开，角色声明做减法）。 */
const DEFAULT_CAPS = Object.freeze({ delegation: true, planning: true, schedule: true, webSearch: true, office: true })

/** 骨架保护集：pluginsOmit 不可裁（persona/指令注入/压缩组缺席即组合行报废，自保护）。 */
export const PROTECTED_PLUGIN_IDS = Object.freeze(['persona', 'agent-instructions', 'compaction'])

/** pluginsOmit 元素 id 式样守卫（合法插件 id：slug 或 slug-slug）。 */
const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]*$/

/** persona 五段（canonical 顺序；skills/delegationTargets 段有意不在列——见文件头）。 */
const PERSONA_SECTIONS = ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions']

export function rolePresetId(roleId) {
  return `${ROLE_PRESET_PREFIX}${roleId}`
}

export function isValidRoleId(roleId) {
  return typeof roleId === 'string' && ROLE_ID_RE.test(roleId)
}

/** frontmatter 内联数组子集解析：`[]` / `[a, b]` / `["a", b]`；strip 引号与空白，空元素剔除。 */
function parseInlineArray(value) {
  const m = /^\[(.*)]$/.exec((value ?? '').trim())
  if (!m) return null
  return m[1]
    .split(',')
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter((s) => s.length > 0)
}

/**
 * 解析角色文件 frontmatter `capabilities:` 节（YAML 子集：两级嵌套平键 + 内联数组）。
 * 规则（全部「坏值回缺省、绝不抛」——声明是软依赖，坏声明不炸 init）：
 *   · 无 capabilities 节 / 无 frontmatter / 非字符串 → dispatch:false + caps 全开 + 空数组；
 *   · dispatch 只有精确 `true` 才为 true（显式加入制）；
 *   · caps 键值只有精确 `true`/`false` 计数，其余（含引号字符串）忽略回缺省；
 *   · caps 子块 = 4 空格缩进键，回 2 空格缩进即出块；
 *   · pluginsOmit 元素须合法插件 id 式样，非法剔除；customSkillDirs 为路径，不做 slug 过滤。
 */
export function parseRoleCapabilities(text) {
  const decl = { dispatch: false, caps: { ...DEFAULT_CAPS }, pluginsOmit: [], pluginsAdd: [], customSkillDirs: [] }
  if (typeof text !== 'string' || !text) return decl
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!fm) return decl
  let seen = false
  let inCaps = false
  for (const raw of fm[1].split(/\r?\n/)) {
    const line = raw.replace(/\r$/, '').trimEnd()
    if (!line.trim()) continue
    const indent = line.length - line.trimStart().length
    if (indent === 0) {
      if (line.startsWith('capabilities:')) {
        seen = true
        inCaps = false
        continue
      }
      if (seen) break // capabilities 后的其他顶层键 → 声明区结束
      continue
    }
    if (!seen) continue
    const kv = /^([\w-]+):\s*(.*)$/.exec(line.trim())
    if (!kv) continue
    const [, key, value] = kv
    if (indent >= 4 && inCaps) {
      if (ROLE_CAP_KEYS.includes(key) && (value === 'true' || value === 'false')) {
        decl.caps[key] = value === 'true'
      }
      continue
    }
    if (indent <= 2) {
      inCaps = false // 回 2 空格缩进 = caps 子块结束
      if (key === 'dispatch') {
        decl.dispatch = value === 'true'
      } else if (key === 'caps') {
        if (!value) inCaps = true
      } else if (key === 'pluginsOmit' || key === 'pluginsAdd') {
        const arr = parseInlineArray(value)
        if (arr) {
          decl[key] = key === 'pluginsOmit'
            ? arr.filter((id) => PLUGIN_ID_RE.test(id))
            : arr
        }
      } else if (key === 'customSkillDirs') {
        const arr = parseInlineArray(value)
        if (arr) decl.customSkillDirs = arr
      }
    }
  }
  return decl
}

/** 读角色文件 `## delegationTargets` 段的 `- <roleId>` 列表（非法 id 剔除；无段/（无）→ 空数组）。
 * 段体到下一个 `## ` 标题或文末止（无 /m 锚：\n## |文末 $）。 */
function extractDelegationTargets(text) {
  const body = String(text || '')
  const m = /## delegationTargets\r?\n([\s\S]*?)(?=\n## |$)/.exec(body)
  if (!m) return []
  return m[1]
    .split(/\r?\n/)
    .map((l) => /^[-*]\s+(\S+)\s*$/.exec(l.trim()))
    .filter(Boolean)
    .map((x) => x[1])
    .filter((id) => ROLE_ID_RE.test(id))
}

/**
 * 角色五段精炼 persona：头部行（frontmatter name/title）+ canonical 五段逐段全文 + 尾部一行角色上下文。
 * 段缺省即跳过（不补占位）；roleId 缺省取 frontmatter id。
 */
export function extractPersonaSections(text, roleId) {
  const body = String(text || '')
  const id = roleId || frontmatterField(body, 'id') || ''
  const name = frontmatterField(body, 'name')
  const title = frontmatterField(body, 'title')
  const lines = []
  const header = `你是「${name}」${title ? `——${title}` : ''}（角色预设：${id}）。`
  lines.push(header)
  const after = (() => {
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body)
    return fm ? body.slice(fm[0].length) : body
  })()
  const blocks = new Map()
  let current = null
  let buf = []
  for (const raw of after.split(/\r?\n/)) {
    const h = /^## (.+)$/.exec(raw.trim())
    if (h) {
      if (current !== null) blocks.set(current, buf.join('\n').trim())
      current = h[1].trim()
      buf = []
    } else if (current !== null) {
      buf.push(raw)
    }
  }
  if (current !== null) blocks.set(current, buf.join('\n').trim())
  for (const section of PERSONA_SECTIONS) {
    const content = blocks.get(section)
    if (content) lines.push(`\n## ${section}\n${content}`)
  }
  lines.push(`\n角色上下文：本预设由 AutoWonder bundle 按 .agents/roles/${id}.md 的 capabilities 声明装配（dispatch 角色预设）；角色会话≠工单，正式流程走看板或调度员会话；工具面以声明裁剪为准，越界操作先回调度员。`)
  return lines.join('\n')
}

/**
 * pluginsOmit 细粒度减法：顶层插件 id 与 cordis:group 组内成员 id 都可裁；
 * 骨架保护集命中 → warn + 忽略（组合行自保护）。返回过滤后的新数组（不 mutate 输入）。
 */
function applyPluginsOmit(plugins, omit, warn) {
  if (!Array.isArray(omit) || omit.length === 0) return plugins
  const omitted = new Set(omit)
  const dropped = []
  const protectedHits = []
  const keep = (entry) => {
    if (omitted.has(entry?.id)) {
      if (PROTECTED_PLUGIN_IDS.includes(entry.id)) {
        protectedHits.push(entry.id)
        return true
      }
      dropped.push(entry.id)
      return false
    }
    if (entry && Array.isArray(entry.config)) entry.config = entry.config.filter(keep)
    return true
  }
  const filtered = plugins.filter(keep)
  if (protectedHits.length) warn(`pluginsOmit 含骨架保护插件 ${protectedHits.join('、')}，已忽略（组合行自保护）`)
  if (dropped.length) warn(`角色预设 pluginsOmit 已裁剪：${dropped.join('、')}`)
  return filtered
}

/** 组合行装配（0135 buildModePlugins 同构 + preset-builder caps 条件挂载语义）：基座默认集 → caps 减法 → pluginsOmit 细粒度减法。 */
function buildRolePlugins(decl, personaPrefix, allowedAgentPresets, warn) {
  const isWin = process.platform === 'win32'
  const caps = decl.caps
  const plugins = [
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
        localInstructionFileCandidates: ['AGENTS.local.md'],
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
      // 技能面：customSkillDirs 随声明（试点恒空=零注入）；默认根保留（rank100 项目 .dsh/.agents 已全局）。
      id: 'skill-filesystem',
      name: '@deepseek-ai/dsh-skill-filesystem',
      config: { includeDefaultRoots: true, customSkillDirs: decl.customSkillDirs, watch: true },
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
  ]
  if (caps.schedule) plugins.push({ id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' })
  if (caps.planning) {
    plugins.push(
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
            // PLAN_MODE_SECTION 字面量复制（0135 同纪律：跨插件不可 import，漂移即红）
            config: { section: 'You are in plan mode. Stay in plan mode until the user approves your plan through exit_plan_mode or switches the session mode. Imperative language to implement changes means plan the implementation, not execute it. A user\'s conversational agreement — including an answer confirming something you asked — approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.\n\nExplore first. Use non-mutating reads, searches, and analysis to ground the plan in actual files and facts. Do not edit or write files, change configuration, or otherwise carry out the plan yet.\n\nThe tool catalog stays the same across modes for request-cache stability. Do not use todo_write to track this planning phase. Resolve discoverable facts by inspection; use ask_user_question only for user-owned choices or material ambiguity.\n\nWhen ready, call exit_plan_mode with the complete plan markdown starting with a # title as the only and final tool call in that assistant response.' },
          },
        ],
      },
      { id: 'tool-todo', name: '@deepseek-ai/dsh-tool-todo', config: { allowParallelInProgress: true } },
    )
  }
  if (caps.delegation) {
    plugins.push({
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
    })
  }
  if (caps.webSearch) {
    plugins.push({ id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { fetch: true, searchTimeoutMs: 60000 } })
  }
  if (caps.office) plugins.push({ id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' })
  // pluginsAdd：预留加法口——本票解析在场、装配器不消费（扩全量票再定语义；防凭空捏造插件引用）。
  return applyPluginsOmit(plugins, decl.pluginsOmit, warn)
}

/**
 * 角色 dispatch 预设定义（纯函数，f(roleId, 角色文件全文)）：
 *   id=aw-role-<roleId>、name=角色·<name>、order=20、description 含角色名与 id、
 *   persona=五段精炼+上下文行、caps 条件挂载、delegation 白名单=delegationTargets → aw-role-<t>。
 * 退化输入（缺名/无段）不抛，字段按 0135 同款回退。
 */
export function buildRolePresetDefinition(roleId, roleText, opts = {}) {
  const logger = opts.logger && typeof opts.logger.warn === 'function' ? opts.logger : null
  const warn = (msg) => { try { logger?.warn?.(`autowonder: ${msg}`) } catch { /* 日志通道故障不外抛 */ } }
  const text = String(roleText || '')
  const decl = parseRoleCapabilities(text)
  const persona = extractPersonaSections(text, roleId)
  const allowedAgentPresets = extractDelegationTargets(text).map((t) => rolePresetId(t))
  const name = frontmatterField(text, 'name') || roleId
  const title = frontmatterField(text, 'title')
  const description = `角色·${name}（${roleId}）：${title || 'dispatch 角色预设'}——工具面按 capabilities 声明裁剪（delegation:${decl.caps.delegation ? '开' : '裁'}）。`
  return {
    id: rolePresetId(roleId),
    name: `角色·${name}`,
    description,
    order: ROLE_PRESET_ORDER,
    plugins: buildRolePlugins(decl, persona, allowedAgentPresets, warn),
  }
}

/**
 * 生命周期入口：对（若干）工作区 .agents/roles/ 的 enabled 角色（capabilities.dispatch===true 且
 * 未 retired/disabled）逐个注册 aw-role-<id> dispatch 预设。
 *
 * deps（0135 同款显式注入）：workspaces: string[]、agentPresets（缺 register → ERR_NO_AGENT_PRESETS）、
 * logger?。返回 { registered: [{roleId, presetId}], skipped: [{roleId, reason, ...}] }。
 *
 * 过滤序（见文件头）：invalid-id(warn) → frontmatter 缺失(warn) → retired/disabled →
 * dispatch-off（显式加入制，不 warn——无声明是常态）→ 注册（错误捕获 → warn+跳过，DR-1）。
 * 角色目录缺失 = 软依赖降级（零注册不炸）；readdir 排序保证断言确定性。
 */
export async function registerRolePresets(deps = {}) {
  const workspaces = (Array.isArray(deps.workspaces) ? deps.workspaces : []).filter(
    (w) => typeof w === 'string' && w,
  )
  const agentPresets = deps.agentPresets
  if (!agentPresets || typeof agentPresets.register !== 'function') {
    throw new Error('ERR_NO_AGENT_PRESETS: registerRolePresets 需要注入 agentPresets.register（宿主 ctx.agentPresets 或测试 mock）——本模块自身绝不真写宿主持久层')
  }
  const logger = deps.logger && typeof deps.logger.warn === 'function' ? deps.logger : null
  const warn = (msg) => { try { logger?.warn?.(`autowonder: ${msg}`) } catch { /* 日志通道故障不外抛 */ } }
  const result = { registered: [], skipped: [] }
  for (const ws of workspaces) {
    let roleIds = []
    try {
      const entries = await readdir(join(ws, '.agents', 'roles'))
      roleIds = entries.filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort()
    } catch {
      warn(`工作区 "${ws}" 无 .agents/roles/ 目录，跳过角色预设注册（软依赖降级）`)
      continue
    }
    for (const roleId of roleIds) {
      if (!isValidRoleId(roleId)) {
        result.skipped.push({ roleId, reason: 'invalid-id' })
        warn(`角色文件名非法，跳过角色预设：${roleId}.md`)
        continue
      }
      let text
      try {
        text = await readFile(join(ws, '.agents', 'roles', `${roleId}.md`), 'utf8')
      } catch {
        result.skipped.push({ roleId, reason: 'role-file-missing' })
        warn(`角色文件 "${roleId}.md" 不可读，跳过角色预设`)
        continue
      }
      if (!/^---\r?\n[\s\S]*?\r?\n---/.test(text)) {
        result.skipped.push({ roleId, reason: 'invalid-frontmatter' })
        warn(`角色文件 "${roleId}.md" 无 frontmatter，跳过角色预设`)
        continue
      }
      const status = frontmatterField(text, 'status').toLowerCase()
      if (status === 'retired' || status === 'disabled') {
        result.skipped.push({ roleId, reason: status })
        continue
      }
      const decl = parseRoleCapabilities(text)
      if (decl.dispatch !== true) {
        result.skipped.push({ roleId, reason: 'dispatch-off' })
        continue // 显式加入制：无声明是常态，不 warn
      }
      const def = buildRolePresetDefinition(roleId, text, { logger })
      try {
        await agentPresets.register(def) // disposer 有意不持有——0135 同款并轨语义
        result.registered.push({ roleId, presetId: def.id })
      } catch (err) {
        // DR-1 同款：预设 id 撞车（mode preset/数字人残留并存）或挂载错误 → 先到先得，不炸
        result.skipped.push({ roleId, presetId: def.id, reason: 'register-failed', error: String(err?.message ?? err) })
        warn(`角色预设 "${def.id}" 注册失败（撞车或挂载错误），跳过：${String(err?.message ?? err)}`)
      }
    }
  }
  return result
}
