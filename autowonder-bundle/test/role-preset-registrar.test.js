/**
 * WI-2027-0007 — 角色 dispatch 预设注册器（方案 1：preset 组合行按能力声明装配）契约测试。
 *
 * 基座 = lib/mode-preset-registrar.js（0135 模式注册器）同构扩展：
 *   · 注册面：读 .agents/roles/<id>.md frontmatter capabilities 声明 → 组装组合行（基座默认集⊕角色裁剪）
 *     → 注册 aw-role-<id> dispatch 预设；enabled 角色才注册（capabilities.dispatch === true 显式加入制）；
 *   · Duplicate 容错（0135 DR-1 式样）：注册表写操作全程 mock 断言——**禁真写宿主**；
 *   · 裁剪式样（preset-builder「caps.x !== false 即挂载」同语义）：基座默认集全开，角色声明减法——
 *     试点 3 角色（aw-reviewer/aw-qa/aw-release）共同=delegation 裁剪（物理无 subagent 工具——防棒内再生棒），
 *     差异化=reviewer 裁写入类插件组（office/planning/schedule）/qa 裁产物写（office）/release 全量但 delegation 裁。
 *   · 全量断言（WI-2027-0015 扩全量）：真实 .agents/roles 14 文件 → 恰注册 10（3 试点+7 新增）+ skip 分类逐角色
 *     + 裁剪面逐角色 + 声明格式（文末「全量断言」组；clinic-dispatcher=modes.json nurse 模式入口同构 aw-dispatcher 不注册）。
 * Run: node --test test/role-preset-registrar.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import {
  ROLE_PRESET_ORDER,
  ROLE_PRESET_PREFIX,
  ROLE_CAP_KEYS,
  PROTECTED_PLUGIN_IDS,
  rolePresetId,
  isValidRoleId,
  parseRoleCapabilities,
  extractPersonaSections,
  buildRolePresetDefinition,
  registerRolePresets,
} from '../lib/role-preset-registrar.js'

/* ───────────── helpers ───────────── */

const silentLogger = { warn() {}, info() {} }

/** agentPresets mock（0135 同款）：捕获注册定义；failOn(def) 命中即抛 Duplicate（宿主同 id 语义）。 */
function mockPresets({ failOn } = {}) {
  const defs = []
  const registerCalls = []
  return {
    defs,
    registerCalls,
    agentPresets: {
      async register(def) {
        registerCalls.push(def?.id)
        if (failOn && failOn(def)) throw new Error(`Duplicate preset id: ${def?.id}`)
        defs.push(def)
        return () => {}
      },
    },
  }
}

/** 五段角色样本（canonical 五段 + 两个非 persona 段 skills/delegationTargets）。 */
const REVIEWER_ROLE = [
  '---',
  'id: aw-reviewer',
  'name: "IT-代码评审员"',
  'title: "独立代码审查 · 问题分级编号 · 复审核销"',
  'description: "IT 交付团队的代码评审员。"',
  'capabilities:',
  '  dispatch: true',
  '  caps:',
  '    delegation: false',
  '    planning: false',
  '    schedule: false',
  '    office: false',
  '  pluginsOmit: []',
  '  pluginsAdd: []',
  '  customSkillDirs: []',
  '---',
  '',
  '## role',
  '评审正文：主分支的守门人。',
  '',
  '## responsibilities',
  '1. 独立审查 base..head 全部改动。',
  '',
  '## style',
  '证据先行。',
  '',
  '## guardrails',
  '不改代码。',
  '',
  '## extraInstructions',
  '按 code-review 技能执行。',
  '',
  '## skills',
  '（略）',
  '',
  '## delegationTargets',
  '（无）',
  '',
].join('\n')

/** 合成角色工作区：.agents/roles/<id>.md 多文件。 */
async function tmpRolesWs(roles) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-wi0007-'))
  await mkdir(join(ws, '.agents', 'roles'), { recursive: true })
  for (const [id, text] of Object.entries(roles)) {
    await writeFile(join(ws, '.agents', 'roles', `${id}.md`), text)
  }
  return ws
}

/* ───────────── 常量与纯函数 ───────────── */

test('常量与守卫：id 式样 aw-role-<id>、order=20、caps 键集=builder 五开关、骨架保护集', () => {
  assert.equal(ROLE_PRESET_ORDER, 20, '角色预设 order=20（模式预设 10 之后，数字人 100+ 之前/无冲突）')
  assert.equal(ROLE_PRESET_PREFIX, 'aw-role-', 'id 前缀可识别（票面建议式样）')
  assert.equal(rolePresetId('aw-reviewer'), 'aw-role-aw-reviewer')
  assert.equal(rolePresetId('aw-qa'), 'aw-role-aw-qa')
  assert.deepEqual([...ROLE_CAP_KEYS], ['delegation', 'planning', 'schedule', 'webSearch', 'office'],
    'caps 键集与 preset-builder 条件挂载开关一一对应')
  assert.deepEqual([...PROTECTED_PLUGIN_IDS].sort(), ['agent-instructions', 'compaction', 'persona'],
    '骨架保护集：persona/agent-instructions/compaction 不可被 pluginsOmit 裁掉')
  assert.equal(isValidRoleId('aw-reviewer'), true)
  assert.equal(isValidRoleId('backend-dev'), true)
  assert.equal(isValidRoleId('../escape'), false, '路径符号拒绝（防穿越）')
  assert.equal(isValidRoleId('Bad!'), false)
  assert.equal(isValidRoleId(''), false)
  assert.equal(isValidRoleId(undefined), false)
})

test('parseRoleCapabilities：嵌套声明解析 + 缺省全开（减法式缺省）+ 非法字面量忽略', () => {
  const decl = parseRoleCapabilities(REVIEWER_ROLE)
  assert.equal(decl.dispatch, true, 'dispatch:true = 显式加入制注册开关')
  assert.deepEqual(decl.caps, { delegation: false, planning: false, schedule: false, webSearch: true, office: false },
    'caps 五开关：声明 false 才裁，未声明键回缺省全开（减法式）')
  assert.deepEqual(decl.pluginsOmit, [])
  assert.deepEqual(decl.pluginsAdd, [])
  assert.deepEqual(decl.customSkillDirs, [], 'customSkillDirs 缺省空数组=技能面零注入纪律（0135 同款）')

  // 无 capabilities 节 → 不注册（dispatch:false），caps 缺省全开（基座默认集不变）
  const bare = parseRoleCapabilities('---\nid: x\nname: "X"\n---\n\n## role\n正文。\n')
  assert.equal(bare.dispatch, false, '无声明 → 不注册（显式加入制）')
  assert.deepEqual(bare.caps, { delegation: true, planning: true, schedule: true, webSearch: true, office: true })

  // 部分裁剪：只声明 office:false → 其余全开（声明必须在 frontmatter 内——闭合 --- 之后的正文声明不认）
  const partial = parseRoleCapabilities('---\nid: y\ncapabilities:\n  dispatch: true\n  caps:\n    office: false\n---\n')
  assert.deepEqual(partial.caps, { delegation: true, planning: true, schedule: true, webSearch: true, office: false })
  const inBody = parseRoleCapabilities('---\nid: y2\n---\ncapabilities:\n  dispatch: true\n  caps:\n    office: false\n')
  assert.equal(inBody.dispatch, false, 'frontmatter 外的正文声明不认（声明随角色文件 frontmatter 走）')

  // 非法字面量忽略回缺省（只有精确 true/false 计数）
  const junk = parseRoleCapabilities('---\nid: z\ncapabilities:\n  dispatch: true\n  caps:\n    delegation: "no"\n---\n')
  assert.equal(junk.caps.delegation, true)

  // 非 dispatch 值（如 dispatch: false / 缺键）→ 不注册
  const off = parseRoleCapabilities('---\nid: w\ncapabilities:\n  dispatch: false\n---\n')
  assert.equal(off.dispatch, false)

  // 非字符串/空文本不抛
  assert.equal(parseRoleCapabilities('').dispatch, false)
  assert.equal(parseRoleCapabilities(null).dispatch, false)
})

test('parseRoleCapabilities：pluginsOmit 内联数组解析 + 非法 slug 元素剔除 + pluginsAdd 解析在场', () => {
  const text = '---\nid: p\ncapabilities:\n  dispatch: true\n  pluginsOmit: [tool-web, "tool-document"]\n  pluginsAdd: [future-plugin]\n  customSkillDirs: [/tmp/skills-a]\n---\n'
  const decl = parseRoleCapabilities(text)
  assert.deepEqual(decl.pluginsOmit, ['tool-web', 'tool-document'])
  assert.deepEqual(decl.pluginsAdd, ['future-plugin'])
  assert.deepEqual(decl.customSkillDirs, ['/tmp/skills-a'])
  // 非法 slug 剔除（pluginsOmit 必须是合法插件 id 式样）
  const junk = parseRoleCapabilities('---\nid: q\ncapabilities:\n  dispatch: true\n  pluginsOmit: [ok-id, "bad id!"]\n---\n')
  assert.deepEqual(junk.pluginsOmit, ['ok-id'])
})

test('extractPersonaSections：五段精炼（canonical 顺序、逐段全文、非 persona 段不进前缀）', () => {
  const persona = extractPersonaSections(REVIEWER_ROLE)
  assert.match(persona, /你是「IT-代码评审员」——独立代码审查 · 问题分级编号 · 复审核销（角色预设：aw-reviewer）/,
    '头部行=frontmatter name+title+角色 id')
  const order = ['## role', '## responsibilities', '## style', '## guardrails', '## extraInstructions']
  let last = -1
  for (const h of order) {
    const at = persona.indexOf(h)
    assert.ok(at > last, `含五段之一 ${h} 且保持 canonical 顺序`)
    last = at
  }
  assert.match(persona, /主分支的守门人/)
  assert.match(persona, /按 code-review 技能执行/)
  assert.ok(!persona.includes('## skills'), 'skills 段非 persona（预设技能面走声明，不靠正文段）')
  assert.ok(!persona.includes('## delegationTargets'), 'delegationTargets 段非 persona（映射为白名单配置）')
  assert.match(persona, /角色会话≠工单/, '尾部上下文行在场')
  assert.match(persona, /\.agents\/roles\/aw-reviewer\.md/, '上下文行指回声明真源')
  // 空/无正文退化不抛
  const bare = extractPersonaSections('---\nid: x\nname: "X"\ntitle: "T"\n---\n\n（无分段正文）\n')
  assert.match(bare, /你是「X」——T（角色预设：x）/)
})

/* ───────────── 组合行裁剪（buildRolePresetDefinition 纯函数） ───────────── */

const IDS = (def) => def.plugins.map((p) => p.id)

test('组合行（aw-reviewer 试decl）：无 delegation 组=物理无 subagent 工具 + 裁写入类插件组（office/planning/schedule）', () => {
  const def = buildRolePresetDefinition('aw-reviewer', REVIEWER_ROLE)
  assert.equal(def.id, 'aw-role-aw-reviewer')
  assert.equal(def.order, ROLE_PRESET_ORDER)
  assert.match(def.name, /角色·IT-代码评审员/)
  assert.match(def.description, /aw-reviewer/)
  const ids = IDS(def)
  // 核心裁剪断言（AC2 式样）：无 delegation 组——组与组内三个 subagent 工具全部缺席
  assert.ok(!ids.includes('delegation'), 'aw-reviewer 预设无 delegation 组=物理无 subagent 工具')
  const group = def.plugins.find((p) => p.id === 'delegation')
  assert.equal(group, undefined)
  assert.ok(!ids.some((id) => /subagent/.test(id)), '无任何 subagent 工具（防棒内再生棒）')
  // 写入类插件组裁剪：office（tool-document）+ planning（goal/plan-mode/todo）+ schedule
  for (const gone of ['tool-document', 'tool-schedule', 'command-goal', 'tool-goal', 'planning', 'tool-todo']) {
    assert.ok(!ids.includes(gone), `评审裁剪面不含 ${gone}`)
  }
  // 基座默认集保留：读写文件/搜索/技能/压缩/问询/交付/网络（评审=读+跑测试+写 evidence）
  for (const must of ['persona', 'agent-instructions', 'time-context', 'tool-bash', 'tool-fs', 'tool-fs-search',
    'tool-jobs', 'skill-filesystem', 'tool-skill', 'compaction', 'tool-ask-user', 'present', 'tool-web']) {
    assert.ok(ids.includes(must), `基座默认集保留 ${must}`)
  }
  assert.deepEqual(def.plugins.find((p) => p.id === 'skill-filesystem').config.customSkillDirs, [])
  assert.ok(def.plugins.find((p) => p.id === 'persona').config.prefix.includes('主分支的守门人'),
    'persona 含角色五段正文')
})

test('组合行（aw-qa 试decl）：裁产物写（office）+ delegation 裁；planning/schedule/webSearch 保留', () => {
  const qaRole = REVIEWER_ROLE
    .replace('id: aw-reviewer', 'id: aw-qa')
    .replace('name: "IT-代码评审员"', 'name: "IT-测试工程师"')
    .replace('title: "独立代码审查 · 问题分级编号 · 复审核销"', 'title: "用例设计 · 验收测试 · 回归"')
    .replace(/caps:\n    delegation: false\n    planning: false\n    schedule: false\n    office: false/,
      'caps:\n    delegation: false\n    office: false')
  const def = buildRolePresetDefinition('aw-qa', qaRole)
  const ids = IDS(def)
  assert.ok(!ids.includes('delegation'), '共同裁剪：delegation 组缺席')
  assert.ok(!ids.includes('tool-document'), 'qa 裁产物写：tool-document（Office 产物）缺席')
  for (const must of ['planning', 'tool-todo', 'tool-schedule', 'tool-web', 'tool-fs', 'tool-bash']) {
    assert.ok(ids.includes(must), `qa 保留 ${must}（用例矩阵跟踪/排程兜底/标准溯源/产物经 fs+ticket_test 通道）`)
  }
})

test('组合行（aw-release 试decl）：全量默认集但 delegation 裁（唯一减法项）', () => {
  const relRole = REVIEWER_ROLE
    .replace('id: aw-reviewer', 'id: aw-release')
    .replace('name: "IT-代码评审员"', 'name: "IT-发布工程师"')
    .replace(/caps:\n    delegation: false\n    planning: false\n    schedule: false\n    office: false/,
      'caps:\n    delegation: false')
  const def = buildRolePresetDefinition('aw-release', relRole)
  const ids = IDS(def)
  assert.ok(!ids.includes('delegation'), 'release 唯一减法项：delegation 裁')
  for (const must of ['tool-schedule', 'planning', 'tool-todo', 'tool-web', 'tool-document', 'present', 'tool-fs']) {
    assert.ok(ids.includes(must), `release 全量保留 ${must}`)
  }
})

test('组合行：delegation 开角色 + delegationTargets → aw-role-<t> 白名单条件键', () => {
  const lead = REVIEWER_ROLE
    .replace(/caps:\n    delegation: false\n    planning: false\n    schedule: false\n    office: false/,
      'caps:\n    delegation: true\n    planning: false')
    .replace('## delegationTargets\n（无）', '## delegationTargets\n- aw-dev\n- aw-qa')
    .replace(/id: aw-reviewer/, 'id: aw-lead')
  const def = buildRolePresetDefinition('aw-lead', lead)
  const spawn = def.plugins.find((p) => p.id === 'delegation')?.config?.find((c) => c.id === 'tool-subagent')
  assert.deepEqual(spawn?.config?.allowedAgentPresets, ['aw-role-aw-dev', 'aw-role-aw-qa'],
    'delegationTargets 映射 aw-role-<t> 白名单（角色命名空间，与 mode 预设 dh- 空间并存）')
})

test('组合行：pluginsOmit 细粒度减法生效 + 骨架保护 id 被忽略（warn 不炸）', () => {
  const trimmed = REVIEWER_ROLE
    .replace('pluginsOmit: []', 'pluginsOmit: [tool-web, "tool-document", persona]')
  const warns = []
  const def = buildRolePresetDefinition('aw-reviewer', trimmed, { logger: { warn: (m) => warns.push(m) } })
  const ids = IDS(def)
  assert.ok(!ids.includes('tool-web') && !ids.includes('tool-document'), 'pluginsOmit 在 caps 之上再减法')
  assert.ok(ids.includes('persona'), '骨架保护：persona 不可裁（组合行自保护）')
  assert.match(warns.join('\n'), /persona/, '骨架保护触发显式 warn')
  // 组内成员减法：裁 compaction 组成员
  const memberTrim = REVIEWER_ROLE.replace('pluginsOmit: []', 'pluginsOmit: [compaction-basic]')
  const def2 = buildRolePresetDefinition('aw-reviewer', memberTrim, { logger: silentLogger })
  const group2 = def2.plugins.find((p) => p.id === 'compaction')
  assert.ok(!group2.config.some((c) => c.id === 'compaction-basic'), 'pluginsOmit 覆盖组内成员')
  assert.ok(group2.config.length > 0, '组内其余成员保留')
})

/* ───────────── 生命周期（registerRolePresets，注册写全程 mock） ───────────── */

async function tmpPilotWs() {
  const qa = REVIEWER_ROLE.replace('id: aw-reviewer', 'id: aw-qa').replace(/caps:\n    delegation: false\n    planning: false\n    schedule: false\n    office: false/, 'caps:\n    delegation: false\n    office: false')
  const rel = REVIEWER_ROLE.replace('id: aw-reviewer', 'id: aw-release').replace(/caps:\n    delegation: false\n    planning: false\n    schedule: false\n    office: false/, 'caps:\n    delegation: false')
  const off = '---\nid: backend-dev\nname: "后端"\n---\n\n## role\n正文。\n'
  const retired = '---\nid: aw-dev\nname: "旧开发"\nstatus: retired\n---\n\n## role\n正文。\n'
  return tmpRolesWs({ 'aw-reviewer': REVIEWER_ROLE, 'aw-qa': qa, 'aw-release': rel, 'backend-dev': off, 'aw-dev': retired })
}

test('registerRolePresets：enabled 角色才注册（dispatch 显式加入制）+ retired/无声明各自跳过不炸', async () => {
  const ws = await tmpPilotWs()
  try {
    const { defs, agentPresets } = mockPresets()
    const r = await registerRolePresets({ workspaces: [ws], agentPresets, logger: silentLogger })
    assert.deepEqual(r.registered.map((x) => x.roleId), ['aw-qa', 'aw-release', 'aw-reviewer'],
      '只有 dispatch:true 的 3 角色注册（readdir 排序确定性）')
    const skips = Object.fromEntries(r.skipped.map((s) => [s.roleId, s.reason]))
    assert.equal(skips['backend-dev'], 'dispatch-off', '无声明角色=显式加入制不注册')
    assert.equal(skips['aw-dev'], 'retired', 'status: retired 永不注册')
    assert.deepEqual(defs.map((d) => d.id),
      ['aw-role-aw-qa', 'aw-role-aw-release', 'aw-role-aw-reviewer'], '禁真写侧证：register 只发生在注入 mock')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('Duplicate 容错（0135 DR-1 式样）：撞车角色捕获→warn+跳过先到先得，其余角色不受影响', async () => {
  const ws = await tmpPilotWs()
  try {
    const warns = []
    const { agentPresets } = mockPresets({ failOn: (def) => def.id === 'aw-role-aw-reviewer' })
    const r = await registerRolePresets({ workspaces: [ws], agentPresets, logger: { warn: (m) => warns.push(m) } })
    const hit = r.skipped.find((s) => s.roleId === 'aw-reviewer')
    assert.equal(hit?.reason, 'register-failed')
    assert.match(hit?.error ?? '', /Duplicate/)
    assert.match(warns.join('\n'), /撞车或挂载错误/, 'Duplicate 走 warn 不走 throw')
    assert.deepEqual(r.registered.map((x) => x.roleId), ['aw-qa', 'aw-release'], '其余角色零影响')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('非法 id / 无 frontmatter 文件跳过 + 角色目录缺失软降级 + 缺 agentPresets 显式错', async () => {
  const ws = await tmpRolesWs({ 'Bad!.md': REVIEWER_ROLE, 'no-fm': '正文无 frontmatter\n' })
  try {
    const warns = []
    const { agentPresets, defs } = mockPresets()
    const r = await registerRolePresets({ workspaces: [ws], agentPresets, logger: { warn: (m) => warns.push(m) } })
    assert.deepEqual(r.registered, [])
    const reasons = r.skipped.map((s) => s.reason)
    assert.ok(reasons.includes('invalid-id'), '文件名式样守卫')
    assert.ok(reasons.includes('invalid-frontmatter'), '无 frontmatter 跳过')
    assert.match(warns.join('\n'), /非法|frontmatter/)
    assert.equal(defs.length, 0)
  } finally { await rm(ws, { recursive: true, force: true }) }

  // 目录缺失 → 零注册不抛（软依赖）
  const empty = await mkdtemp(join(tmpdir(), 'aw-wi0007-empty-'))
  try {
    const { agentPresets } = mockPresets()
    const r = await registerRolePresets({ workspaces: [empty], agentPresets, logger: silentLogger })
    assert.deepEqual(r.registered, [])
    assert.deepEqual(r.skipped, [])
  } finally { await rm(empty, { recursive: true, force: true }) }

  await assert.rejects(() => registerRolePresets({ workspaces: ['/tmp'] }), /ERR_NO_AGENT_PRESETS/,
    '模块自身绝不真写宿主（0135 同款守卫）')
  await assert.rejects(() => registerRolePresets({ workspaces: ['/tmp'], agentPresets: {} }), /ERR_NO_AGENT_PRESETS/)
})

/* ───────────── 真实数据冒烟（对工作副本真实角色文件，禁真写宿主） ───────────── */

test('真实数据冒烟：试点 3 角色声明文件在场 → 均注册 aw-role-* 预设且裁剪面逐角色成立（注册总数由全量断言组精确断言）', async () => {
  // 工作副本根（tickets/WI-<id>/code）或主仓根：含 .agents/roles 即可（不要求 modes.json）
  // DEF-1（QA 返工）修复：原 '../../../' 从 test/ 多退一级落到 tickets/WI-2027-0007（无 .agents/roles）
  // → 冒烟恒软跳过计 pass 假绿。'../../' = 工作副本根 tickets/WI-2027-0007/code（含 .agents/roles）。
  const wsRoot = fileURLToPath(new URL('../../', import.meta.url))
  if (!existsSync(join(wsRoot, '.agents', 'roles'))) {
    console.warn('[skip] 未定位到含 .agents/roles 的工作区根——真实数据组跳过')
    return
  }
  const { defs, agentPresets } = mockPresets()
  const r = await registerRolePresets({ workspaces: [wsRoot], agentPresets, logger: silentLogger })
  const byId = Object.fromEntries(defs.map((d) => [d.id, d]))
  for (const roleId of ['aw-reviewer', 'aw-qa', 'aw-release']) {
    const def = byId[`aw-role-${roleId}`]
    assert.ok(def, `真实角色 ${roleId} 声明在场并注册（AC1）`)
    assert.ok(!IDS(def).includes('delegation'), `${roleId} 物理无 delegation 组（共同裁剪）`)
    assert.deepEqual(def.plugins.find((p) => p.id === 'skill-filesystem').config.customSkillDirs, [], `${roleId} 技能面零注入`)
    assert.ok(def.plugins.find((p) => p.id === 'persona').config.prefix.includes('## guardrails'),
      `${roleId} persona 含五段正文`)
  }
  const revIds = IDS(byId['aw-role-aw-reviewer'])
  assert.ok(!revIds.includes('tool-document') && !revIds.includes('tool-schedule') && !revIds.includes('planning'),
    'reviewer 裁写入类插件组')
  assert.ok(!IDS(byId['aw-role-aw-qa']).includes('tool-document'), 'qa 裁产物写')
  assert.ok(IDS(byId['aw-role-aw-release']).includes('tool-document'), 'release 全量（减 delegation）')
  for (const roleId of ['aw-qa', 'aw-release', 'aw-reviewer']) {
    assert.ok(r.registered.some((x) => x.roleId === roleId), `试点 ${roleId} 在注册清单`)
  }
  const src = await (await import('node:fs/promises')).readFile(
    new URL('../lib/role-preset-registrar.js', import.meta.url), 'utf8')
  assert.ok(!/from\s+['"][^'"]*digital-humans/.test(src), '零跨插件 import（0037 P-1 纪律）')
})

/* ───────────── 全量断言（WI-2027-0015 扩全量：真实角色目录 15 文件〔0020 +aw-forwarder〕→ 恰注册 10 + skip 分类 + 裁剪面 + 声明格式） ───────────── */

/** 注册预期（readdir 排序确定性）：3 试点（0007）+ 7 新增（0015）=10。 */
const FULL_REGISTERED = [
  'aw-architect', 'aw-pm', 'aw-qa', 'aw-release', 'aw-reviewer',
  'backend-dev', 'dental-director', 'frontend-dev', 'head-nurse', 'ui-designer',
]
/** skip 分类预期（WI-2027-0020/0021 更新）：aw-forwarder=两模式入口（modes.json it/nurse .dispatcher=aw-forwarder，
 *  dh-mode-* 模式预设承载其 persona，声明 dispatch:false → dispatch-off）；aw-dispatcher / clinic-dispatcher=入口让位目标
 *  （roleBindings.dispatcher，无 dispatch 声明 → dispatch-off，0015「模式入口人格不重复注册 aw-role-」裁定延续）；
 *  aw-dev 退役；dns 停用。 */
const FULL_SKIPPED = {
  'aw-forwarder': 'dispatch-off',
  'aw-dispatcher': 'dispatch-off',
  'aw-dev': 'retired',
  'clinic-dispatcher': 'dispatch-off',
  'dental-nurse-supervisor': 'disabled',
}
/** 裁剪表预期：全员 delegation 裁；值为除 delegation 外另裁的 caps 键（减法式：未列键=缺省全开，声明只写 false）。 */
const FULL_TRIMMED = {
  'aw-architect': ['planning', 'schedule', 'office'],
  'aw-pm': ['planning', 'schedule', 'office'],
  'aw-qa': ['office'],
  'aw-release': [],
  'aw-reviewer': ['planning', 'schedule', 'office'],
  'backend-dev': ['schedule'],
  'dental-director': ['schedule'],
  'frontend-dev': ['schedule'],
  'head-nurse': ['schedule'],
  'ui-designer': ['schedule'],
}
/** caps 开关 → 组合行受控插件 id（与 buildRolePlugins 条件挂载一一对应；期望值独立可推导，不照抄实现）。 */
const CAP_PLUGIN_IDS = {
  delegation: ['delegation', 'tool-subagent-control', 'tool-subagent', 'tool-subagent-fork'],
  planning: ['planning', 'command-goal', 'tool-goal', 'tool-todo'],
  schedule: ['tool-schedule'],
  webSearch: ['tool-web'],
  office: ['tool-document'],
}

/** 真实工作副本根（含 .agents/roles）；缺失即硬失败（全量断言不许软跳过假绿——0007 DEF-1 教训）。 */
function realWsRoot() {
  const wsRoot = fileURLToPath(new URL('../../', import.meta.url))
  assert.ok(existsSync(join(wsRoot, '.agents', 'roles')), `工作副本根 ${wsRoot} 须含 .agents/roles（全量断言不软跳过）`)
  return wsRoot
}

async function readRoleFiles(wsRoot) {
  const files = (await readdir(join(wsRoot, '.agents', 'roles'))).filter((f) => f.endsWith('.md')).sort()
  const texts = {}
  for (const f of files) texts[f.slice(0, -3)] = await readFile(join(wsRoot, '.agents', 'roles', f), 'utf8')
  return { files, texts }
}

test('全量断言（0015/0021）：真实 .agents/roles 15 文件 → 恰注册 10（3 试点+7 新增）+ skip 分类逐角色 + dispatch:true 文件数=10', async () => {
  const wsRoot = realWsRoot()
  const { files, texts } = await readRoleFiles(wsRoot)
  assert.equal(files.length, 15, '角色目录恰 15 文件（0006 标准化全集 14 + 0020 转发器 aw-forwarder）')
  assert.ok(files.includes('aw-forwarder.md'), '第 15 文件=入口转发器 aw-forwarder.md（0020 收编）')
  const { defs, agentPresets } = mockPresets()
  const r = await registerRolePresets({ workspaces: [wsRoot], agentPresets, logger: silentLogger })
  assert.deepEqual(r.registered.map((x) => x.roleId), FULL_REGISTERED, '注册数恰等预期 10（clinic-dispatcher 不注册裁定）')
  assert.deepEqual(r.registered.map((x) => x.presetId), FULL_REGISTERED.map(rolePresetId), '预设 id=aw-role-<id> 命名空间')
  assert.deepEqual(Object.fromEntries(r.skipped.map((s) => [s.roleId, s.reason])), FULL_SKIPPED, 'skip 原因分类逐角色成立')
  assert.equal(defs.length, 10, 'register 只发生在注入 mock 且恰 10 次（禁真写宿主）')
  // AC1 口径（grep "dispatch: true" 等价）：声明 dispatch 精确 true 的角色文件恰 10 个
  const dispatchTrue = Object.values(texts).filter((t) => parseRoleCapabilities(t).dispatch === true).length
  assert.equal(dispatchTrue, 10, 'dispatch:true 文件数=10（AC1，按 clinic-dispatcher 不注册裁定）')
  // 裁定旁证（modes.json 在场才断言，不在场不影响上方硬断言，0021 改读 roleBindings.dispatcher）：
  // 0020 起入口=modes[].dispatcher=aw-forwarder（转发器，不注册）；两模式调度员（专票会话让位目标）由 roleBindings.dispatcher 指定
  for (const cand of [join(wsRoot, 'modes.json'), join(wsRoot, '..', '..', 'modes.json')]) {
    if (!existsSync(cand)) continue
    const raw = JSON.parse(await readFile(cand, 'utf8'))
    const entry = Object.fromEntries(raw.map((m) => [m.id, m.dispatcher]))
    const by = Object.fromEntries(raw.map((m) => [m.id, m.roleBindings?.dispatcher]))
    assert.equal(entry.it, 'aw-forwarder', 'it 模式入口=aw-forwarder（dh-mode-it 承载其 persona，aw-role- 不重复注册 → dispatch-off）')
    assert.equal(entry.nurse, 'aw-forwarder', 'nurse 模式入口=aw-forwarder（与 it 共用同一人格文件）')
    assert.equal(by.nurse, 'clinic-dispatcher', 'nurse 调度员（让位目标）=roleBindings.dispatcher→clinic-dispatcher（不注册 aw-role-，同构旁证）')
    assert.equal(by.it, 'aw-dispatcher', 'it 调度员（让位目标）=roleBindings.dispatcher→aw-dispatcher（同构旁证：aw-dispatcher 同样不注册）')
    break
  }
})

test('全量断言（0015）：10 角色裁剪面逐角色成立——全员 delegation 裁；pm/architect 裁 planning/schedule/office；dev 双岗/ui-designer/dental-director/head-nurse 裁 schedule 保留 planning/office/webSearch', async () => {
  const wsRoot = realWsRoot()
  const { defs, agentPresets } = mockPresets()
  await registerRolePresets({ workspaces: [wsRoot], agentPresets, logger: silentLogger })
  assert.equal(defs.length, FULL_REGISTERED.length, '裁剪面断言覆盖全部 10 注册角色')
  assert.deepEqual(Object.keys(FULL_TRIMMED).sort(), [...FULL_REGISTERED].sort(), '裁剪表与注册清单一一对应')
  for (const def of defs) {
    const roleId = def.id.slice(ROLE_PRESET_PREFIX.length)
    const ids = IDS(def)
    const trimmed = ['delegation', ...FULL_TRIMMED[roleId]]
    for (const [cap, pluginIds] of Object.entries(CAP_PLUGIN_IDS)) {
      const cut = trimmed.includes(cap)
      for (const pid of pluginIds) {
        assert.equal(ids.includes(pid), !cut, `${roleId}：caps.${cap} 应为 ${!cut} → ${pid} 须${cut ? '缺席' : '在场'}`)
      }
    }
    assert.ok(!ids.some((id) => /subagent/.test(id)), `${roleId} 物理无 subagent 工具（全员 delegation 裁，防棒内再生棒）`)
    for (const must of ['persona', 'agent-instructions', 'compaction', 'tool-fs', 'tool-bash', 'present']) {
      assert.ok(ids.includes(must), `${roleId} 骨架保护集与基座保留 ${must}`)
    }
    assert.deepEqual(def.plugins.find((p) => p.id === 'skill-filesystem').config.customSkillDirs, [], `${roleId} 技能面零注入`)
    assert.ok(def.plugins.find((p) => p.id === 'persona').config.prefix.includes('## guardrails'), `${roleId} persona 含五段正文`)
  }
})

test('全量断言（0015）：10 声明文件格式=0007 定稿（dispatch 精确 true / caps 只声明 false 减法式且条数=裁剪表 / 三数组内联空）；4 不注册文件无声明或 dispatch 非 true', async () => {
  const wsRoot = realWsRoot()
  const { files, texts } = await readRoleFiles(wsRoot)
  for (const roleId of files.map((f) => f.slice(0, -3))) {
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texts[roleId])?.[1] ?? ''
    const lines = fm.split(/\r?\n/)
    const hasCap = lines.includes('capabilities:')
    if (FULL_REGISTERED.includes(roleId)) {
      assert.ok(hasCap, `${roleId} capabilities 节在场（AC1）`)
      assert.ok(lines.includes('  dispatch: true'), `${roleId} dispatch 精确 true（显式加入制）`)
      for (const k of ['pluginsOmit', 'pluginsAdd', 'customSkillDirs']) {
        assert.ok(lines.includes(`  ${k}: []`), `${roleId} ${k} 内联空数组（0007 定稿格式）`)
      }
      const capsAt = lines.indexOf('  caps:')
      const capsLines = lines.slice(capsAt + 1).filter((l) => /^ {4}\w/.test(l))
      assert.ok(capsAt > 0 && capsLines.length >= 1, `${roleId} caps 子块在场`)
      for (const l of capsLines) {
        const [, k, v] = /^    ([\w-]+): (.+)$/.exec(l)
        assert.ok(ROLE_CAP_KEYS.includes(k), `${roleId} caps 键 ${k} 在五开关键集内`)
        assert.equal(v, 'false', `${roleId} caps.${k} 只声明 false（减法式：未声明键回缺省全开，不写冗余 true）`)
        assert.ok(k === 'delegation' || FULL_TRIMMED[roleId].includes(k), `${roleId} caps.${k} 与裁剪表一致`)
      }
      assert.equal(capsLines.length, 1 + FULL_TRIMMED[roleId].length, `${roleId} caps 声明条数=1（delegation）+裁剪表条数`)
    } else {
      assert.ok(!hasCap || !lines.includes('  dispatch: true'),
        `${roleId} 不注册（${FULL_SKIPPED[roleId]}）：无 capabilities 节或 dispatch 非 true`)
    }
  }
})
