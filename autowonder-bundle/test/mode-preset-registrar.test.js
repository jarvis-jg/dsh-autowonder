/**
 * WI-2026-0135 — 模式预设注册接管（ADR-0007 阶段3a：数字人插件退役前置）契约测试。
 *
 * 数据合成面（AC2 真实数据冒烟）：直调 registrar 对真实工作区 modes.json + 真实
 * .agents/roles/<dispatcher>.md 合成定义；注册表写操作全程 mock 断言——**禁真写宿主**
 * （并轨期数字人插件在先注册 dh-mode-<id>，真写 = Duplicate 污染事故）。
 * 真实工作区根定位：env AUTOWONDER_WS ＞ 主仓相对爬升 ＞ 工作副本（tickets/WI-xxx/code）爬升；
 * 都找不到 → 真实数据组跳过（合成夹具组不受影响）。
 * Run: node --test test/mode-preset-registrar.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import {
  MODE_PRESET_ORDER,
  modeShadowId,
  isBuiltinMode,
  isValidModeId,
  readRolePersona,
  buildModePresetDefinition,
  registerModePresets,
} from '../lib/mode-preset-registrar.js'

/* ───────────── helpers ───────────── */

const silentLogger = { warn() {}, info() {} }

/** agentPresets mock：捕获注册定义；failOn(def) 命中即抛 Duplicate（宿主同 id 语义，0131 §1①）。 */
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

/** 合成工作区：modes.json + .agents/roles/<dispatcher>.md。 */
async function tmpModeWs(modes, roles = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-wi135-'))
  await mkdir(join(ws, '.agents', 'roles'), { recursive: true })
  if (modes !== null) {
    await writeFile(join(ws, 'modes.json'), JSON.stringify(modes, null, 2))
  }
  for (const [id, text] of Object.entries(roles)) {
    await writeFile(join(ws, '.agents', 'roles', `${id}.md`), text)
  }
  return ws
}

const DEMO_ROLE = '---\nid: demo-disp\nname: "演示调度员"\ntitle: "演示 · 岗位"\n---\n\n## role\n演示调度员正文：让正确的岗位在正确的时间拿到正确的任务包。\n\n## guardrails\n证据先行。\n'
const DEMO_MODE = { id: 'demo', name: '演示模式', enabled: true, dispatcher: 'demo-disp', roles: ['demo-disp', 'demo-qa'], builtin: false }

/** 真实工作区根定位（AC2 数据合成面；找不到 → null，真实数据组跳过）。 */
function findRealWs() {
  const candidates = [
    process.env.AUTOWONDER_WS,
    fileURLToPath(new URL('../../', import.meta.url)),      // 主仓：<ws>/autowonder-bundle/test → <ws>
    fileURLToPath(new URL('../../../../../', import.meta.url)), // 工作副本：<ws>/tickets/WI-*/code/test → <ws>
  ]
  for (const c of candidates) {
    if (typeof c === 'string' && c && existsSync(join(c, 'modes.json')) && existsSync(join(c, '.agents', 'roles'))) return c
  }
  return null
}

/* ───────────── 纯函数与常量 ───────────── */

test('常量与纯函数：id 式样 dh-mode-<id>、order=10、builtin 旗标过滤、id 合法性守卫', () => {
  assert.equal(MODE_PRESET_ORDER, 10, '模式预设统一 order=10（内置 1-5 之后、数字人 100+ 之前，digital-humans A-3 同款）')
  assert.equal(modeShadowId('it'), 'dh-mode-it')
  assert.equal(modeShadowId('nurse'), 'dh-mode-nurse')
  assert.equal(isBuiltinMode({ builtin: true }), true, 'builtin:true → 过滤（保留给 DSH 原生，AC6 语义）')
  assert.equal(isBuiltinMode({ builtin: false }), false)
  assert.equal(isBuiltinMode({}), false)
  assert.equal(isBuiltinMode(null), false)
  assert.equal(isValidModeId('it'), true)
  assert.equal(isValidModeId('clinic-mode2'), true)
  assert.equal(isValidModeId('Bad ID!'), false)
  assert.equal(isValidModeId(undefined), false)
  assert.equal(isValidModeId(''), false)
})

test('readRolePersona：读 .agents/roles/<dispatcher>.md 全文；缺失/非法 id → null 不抛', async () => {
  const ws = await tmpModeWs(null, { 'demo-disp': DEMO_ROLE })
  try {
    const text = await readRolePersona(ws, 'demo-disp')
    assert.equal(text, DEMO_ROLE, '返回文件全文（含 frontmatter，一字不改）')
    assert.equal(await readRolePersona(ws, 'ghost'), null, '角色文件缺失 → null')
    assert.equal(await readRolePersona(ws, ''), null)
    assert.equal(await readRolePersona(ws, '../escape'), null, '含路径符号的 dispatcher id 拒读（防穿越）')
    assert.equal(await readRolePersona(null, 'demo-disp'), null)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ───────────── 定义合成（buildModePresetDefinition 纯函数） ───────────── */

test('定义合成：id/name/order/description 元数据齐 + persona=角色文件全文+一行模式上下文 + 技能面零注入', async () => {
  const def = buildModePresetDefinition(DEMO_MODE, DEMO_ROLE)
  // 模式元数据（AC2「模式元数据齐」）
  assert.equal(def.id, 'dh-mode-demo')
  assert.equal(def.name, '模式·演示模式')
  assert.equal(def.order, MODE_PRESET_ORDER)
  assert.match(def.description, /演示模式模式：以「演示调度员」为调度人格的模式会话入口/)
  assert.match(def.description, /可派工角色：demo-disp、demo-qa/)
  // persona（AC2「persona 含角色文件正文」）= 角色文件全文 + 一行模式上下文（A-5 同款）
  const persona = def.plugins.find((p) => p.id === 'persona')
  assert.ok(persona, '含 persona 插件')
  assert.ok(persona.config.prefix.includes(DEMO_ROLE.trim()), 'persona 前缀含角色文件全文')
  assert.match(persona.config.prefix, /模式上下文：本会话由工作区模式「演示模式」创建/)
  assert.match(persona.config.prefix, /模式会话≠工单/)
  // 技能面零注入：customSkillDirs 显式空数组（rank100 项目 .dsh/.agents 已全局）
  const skillFs = def.plugins.find((p) => p.id === 'skill-filesystem')
  assert.ok(skillFs, '含 skill-filesystem 插件')
  assert.deepEqual(skillFs.config.customSkillDirs, [], '技能面零注入=显式空数组')
  assert.equal(skillFs.config.includeDefaultRoots, true, '默认根保留（rank100 在内）')
  // delegation 白名单 = mode.roles → dh-<id>
  const spawn = def.plugins.find((p) => p.id === 'delegation')?.config?.find((c) => c.id === 'tool-subagent')
  assert.deepEqual(spawn?.config?.allowedAgentPresets, ['dh-demo-disp', 'dh-demo-qa'])
  // 会话能力面锚点（对照 digital-humans preset-builder 移植面）
  const ids = def.plugins.map((p) => p.id)
  for (const must of ['agent-instructions', 'time-context', 'tool-bash', 'tool-fs', 'tool-skill', 'compaction', 'tool-ask-user', 'present', 'planning', 'tool-web', 'tool-document']) {
    assert.ok(ids.includes(must), `插件面含 ${must}（移植自 preset-builder，能力等价）`)
  }
  assert.ok(Array.isArray(def.plugins) && def.plugins.length >= 15, '插件面非退化（宿主定义要求 plugins[]）')
})

test('定义合成退化输入：缺名/空角色/空 persona 文本不抛，字段回退合理', () => {
  const def = buildModePresetDefinition({ id: 'x' }, '')
  assert.equal(def.id, 'dh-mode-x')
  assert.equal(def.name, '模式·x')
  assert.match(def.description, /可派工角色：无/)
  const spawn = def.plugins.find((p) => p.id === 'delegation')?.config?.find((c) => c.id === 'tool-subagent')
  assert.equal(spawn?.config?.allowedAgentPresets, undefined, '空角色不注入空白名单（builder 同款条件键）')
})

/* ───────────── 生命周期（registerModePresets，注册写全程 mock） ───────────── */

test('真实数据冒烟（AC2）：对真实工作区 modes.json+.agents/roles 合成定义，mock 捕获断言结构', async () => {
  const realWs = findRealWs()
  if (!realWs) {
    console.warn('[skip] 未定位到真实工作区根（env AUTOWONDER_WS 可显式指定）——真实数据组跳过')
    return
  }
  const { defs, agentPresets } = mockPresets()
  const r = await registerModePresets({ workspaces: [realWs], agentPresets, logger: silentLogger })
  // 真实 modes.json 现状：it（enabled:true, builtin:false, dispatcher aw-dispatcher）与
  // nurse（enabled:true, builtin:false, dispatcher clinic-dispatcher）→ 两个都应注册。
  const realModes = JSON.parse(await readFile(join(realWs, 'modes.json'), 'utf8'))
  const it = realModes.find((m) => m?.id === 'it')
  const roleText = await readFile(join(realWs, '.agents', 'roles', `${it.dispatcher}.md`), 'utf8')
  const itDef = defs.find((d) => d.id === 'dh-mode-it')
  assert.ok(itDef, '真实 it 模式合成出 dh-mode-it 注册定义')
  assert.equal(itDef.name, `模式·${it.name}`)
  assert.equal(itDef.order, MODE_PRESET_ORDER)
  assert.match(itDef.description, new RegExp(it.name))
  assert.match(itDef.description, new RegExp(it.dispatcher))
  assert.ok(itDef.plugins.find((p) => p.id === 'persona').config.prefix.includes(roleText.trim()),
    'persona=真实角色文件全文（新真源，非 profile.json）')
  assert.deepEqual(itDef.plugins.find((p) => p.id === 'skill-filesystem').config.customSkillDirs, [])
  const spawn = itDef.plugins.find((p) => p.id === 'delegation')?.config?.find((c) => c.id === 'tool-subagent')
  assert.deepEqual(spawn?.config?.allowedAgentPresets, (it.roles || []).map((x) => `dh-${x}`),
    'delegation 白名单=真实模式 roles 逐个映射 dh-<id>')
  // 全部注册项 id 都落在 dh-mode-<modeId> 命名空间，且与 skipped 无交集
  assert.ok(defs.every((d) => /^dh-mode-[a-z][a-z0-9-]*$/.test(d.id)), 'id 命名空间守卫')
  assert.ok(r.registered.some((x) => x.presetId === 'dh-mode-it'))
  // 禁真写侧证：register 只发生在注入 mock 上（捕获数 == registered 数），模块不 import 跨插件/宿主持久层
  assert.equal(defs.length, r.registered.length)
  const src = await readFile(new URL('../lib/mode-preset-registrar.js', import.meta.url), 'utf8')
  assert.ok(!/from\s+['"][^'"]*digital-humans/.test(src), '零跨插件 import（0037 P-1 纪律：绝不跨插件 import；注释提及来源不算）')
})

test('Duplicate 容错（AC1）：同 id 二次注册捕获→warn+跳过，零抛错先到先得', async () => {
  const ws = await tmpModeWs([DEMO_MODE], { 'demo-disp': DEMO_ROLE })
  try {
    // 第一棒注册成功（并轨期=数字人插件占位先到）
    const first = mockPresets()
    const r1 = await registerModePresets({ workspaces: [ws], agentPresets: first.agentPresets, logger: silentLogger })
    assert.deepEqual(r1.registered.map((x) => x.presetId), ['dh-mode-demo'])
    // 第二棒同 id 必撞（宿主 Duplicate）→ 捕获+warn+跳过，函数零抛错
    const warns = []
    const second = mockPresets({ failOn: () => true })
    const r2 = await registerModePresets({ workspaces: [ws], agentPresets: second.agentPresets, logger: { warn: (m) => warns.push(m) } })
    assert.deepEqual(r2.registered, [], '撞车轮零新增注册')
    // skipped 里与 demo 相关的恰一条 register-failed（另有缺省 it 兜底条目因 tmp 无 aw-dispatcher
    // 角色文件走 role-file-missing——loadModes「无配置→缺省 it」契约的正常交互）
    const demoSkips = r2.skipped.filter((s) => s.modeId === 'demo')
    assert.equal(demoSkips.length, 1)
    assert.equal(demoSkips[0].reason, 'register-failed')
    assert.match(demoSkips[0].error, /Duplicate/)
    assert.match(warns.join('\n'), /撞车或挂载错误/, 'Duplicate 走 warn 不走 throw（DR-1 同款）')
    // 先到先得：第二轮不覆盖第一轮已捕获的定义
    assert.deepEqual(first.defs.map((d) => d.id), ['dh-mode-demo'])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('disabled 模式跳过（AC7 语义）：enabled:false 不注册不抛', async () => {
  const ws = await tmpModeWs([{ ...DEMO_MODE, enabled: false }, { ...DEMO_MODE, id: 'demo2', dispatcher: 'demo-disp' }], { 'demo-disp': DEMO_ROLE })
  try {
    const { defs, agentPresets } = mockPresets()
    const r = await registerModePresets({ workspaces: [ws], agentPresets, logger: silentLogger })
    assert.deepEqual(r.registered.map((x) => x.presetId), ['dh-mode-demo2'], '只注册 enabled 模式')
    assert.deepEqual(r.skipped.filter((s) => s.modeId === 'demo'), [{ modeId: 'demo', reason: 'disabled' }])
    assert.ok(r.skipped.every((s) => s.modeId !== 'demo2'), 'enabled 模式不进 skipped')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('builtin:true 模式跳过（AC6 语义保持）：保留给 DSH 原生', async () => {
  const ws = await tmpModeWs([{ ...DEMO_MODE, builtin: true, dispatcher: 'demo-disp' }], { 'demo-disp': DEMO_ROLE })
  try {
    const { defs, agentPresets } = mockPresets()
    const r = await registerModePresets({ workspaces: [ws], agentPresets, logger: silentLogger })
    assert.deepEqual(r.registered, [])
    assert.deepEqual(r.skipped.filter((s) => s.modeId === 'demo'), [{ modeId: 'demo', reason: 'builtin' }])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('非法 id / 角色文件缺失 → 各自跳过 + warn，不中断其余模式', async () => {
  const ws = await tmpModeWs(
    [{ ...DEMO_MODE, id: 'Bad ID!' }, { ...DEMO_MODE, dispatcher: 'ghost' }, { ...DEMO_MODE, id: 'demo-ok' }],
    { 'demo-disp': DEMO_ROLE },
  )
  try {
    const warns = []
    const { defs, agentPresets } = mockPresets()
    const r = await registerModePresets({ workspaces: [ws], agentPresets, logger: { warn: (m) => warns.push(m) } })
    assert.deepEqual(r.registered.map((x) => x.presetId), ['dh-mode-demo-ok'], '合法模式不受前两个坏条目影响')
    assert.deepEqual(
      r.skipped.filter((s) => ['Bad ID!', 'demo'].includes(s.modeId)).map((s) => [s.modeId, s.reason]),
      [['Bad ID!', 'invalid-id'], ['demo', 'role-file-missing']],
    )
    assert.match(warns.join('\n'), /模式 id 非法/)
    assert.match(warns.join('\n'), /缺失或不可读/)
    assert.equal(defs.length, 1)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('缺省 it 兜底交互：modes.json 缺失/无 it → loadModes 补种缺省 it 参与注册', async () => {
  // 无 modes.json 的空工作区：补种缺省 it（dispatcher=aw-dispatcher）→ tmp 无该角色文件 → 跳过不炸
  const ws = await tmpModeWs(null)
  try {
    const { defs, agentPresets } = mockPresets()
    const r = await registerModePresets({ workspaces: [ws], agentPresets, logger: silentLogger })
    assert.deepEqual(r.registered, [])
    assert.deepEqual(r.skipped.filter((s) => s.modeId === 'it'), [{ modeId: 'it', reason: 'role-file-missing', dispatcher: 'aw-dispatcher' }])
    assert.equal(defs.length, 0)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('缺 agentPresets 注入 → ERR_NO_AGENT_PRESETS 显式错（模块自身绝不真写宿主）', async () => {
  await assert.rejects(
    () => registerModePresets({ workspaces: ['/tmp'] }),
    /ERR_NO_AGENT_PRESETS/,
  )
  await assert.rejects(
    () => registerModePresets({ workspaces: ['/tmp'], agentPresets: {} }),
    /ERR_NO_AGENT_PRESETS/,
  )
})
