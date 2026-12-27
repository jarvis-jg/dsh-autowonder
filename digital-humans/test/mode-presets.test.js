/**
 * WI-2026-0053 T7 — lib/mode-presets.js 纯函数单测（无 ctx 依赖）。
 *
 * 桥的单一真源 = 工作区 modes.json + 该模式 dispatcher 的 profile；模式预设是
 * f(mode, profile) 的内存投影（不落第三份文件，重启从两真源重算）。
 * 常量双向锁定（design §6 落点表 + 0037 P-1 教训）：MODE_CHANGED / DEFAULT_MODE_ID
 * 在 autowonder-bundle lib/mode-store.js 为定义处；本插件绝不跨插件 import——
 * 字面量复制，两端测试各自锁定同一字符串，漂移任一端即红。
 * Run: node --test test/mode-presets.test.js   (from digital-humans/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  MODE_CHANGED, DEFAULT_MODE_ID, MODE_PRESET_ORDER,
  modeShadowId, isBuiltinMode, modeDisplayName, modeShadowProfile,
  buildModePresetDefinition, readModesLoose,
} from '../lib/mode-presets.js'

const DISPATCHER = {
  id: 'dental-nurse-supervisor',
  name: '护士主管',
  title: '护理团队总调度',
  description: '调度全诊所角色',
  enabled: true,
  order: 3,
  avatar: { preset: 'clinical-expert', color: '#0F8B8D', badge: '护' },
  persona: {
    role: '护士长',
    responsibilities: '排班与质控',
    style: '亲和',
    guardrails: '合规',
    extraInstructions: '既有补充指令',
  },
  capabilities: { office: true, webSearch: true, schedule: true, delegation: true, planning: true },
  instructionFiles: ['AGENTS.md'],
  delegationTargets: ['ppt-expert'],
  starterPrompts: [],
  dir: '/tmp/whatever',
  skills: [{ name: 'nurse-management-dispatch', description: 'd' }],
}

const NURSE = {
  id: 'nurse', name: '护士主管模式', enabled: true,
  dispatcher: 'dental-nurse-supervisor',
  roles: ['dental-nurse-supervisor', 'head-nurse', 'ppt-expert'],
}

test('常量双向锁定：MODE_CHANGED / DEFAULT_MODE_ID 与 autowonder mode-store 定义处逐字节一致（DEFAULT_MODE_ID=it 仅缺省种子 id，0057 起不参与内置判定）', () => {
  assert.equal(MODE_CHANGED, 'autowonder/mode-changed')
  assert.equal(DEFAULT_MODE_ID, 'it')
})

test('modeShadowId：nurse → dh-mode-nurse（MODE_ID_RE⊂SLUG_RE；最长 8+32=40，register 仅要求非空）', () => {
  assert.equal(modeShadowId('nurse'), 'dh-mode-nurse')
  const longest = 'a'.repeat(32)
  assert.equal(modeShadowId(longest), `dh-mode-${longest}`)
  assert.equal(modeShadowId(longest).length, 40, '最长模式 id（32 位）→ 预设 id 40 位，远短于任何平台上限')
})

test('isBuiltinMode：只认 builtin===true 旗标（0057）；id 退出判定，it 无旗标即普通模式', () => {
  assert.equal(isBuiltinMode({ id: 'it', builtin: true }), true, '旗标为真 → 过滤（AC4 保留给 DSH 原生）')
  assert.equal(isBuiltinMode({ id: 'x', builtin: true }), true)
  assert.equal(isBuiltinMode({ id: 'it' }), false, '0057：id 不再参与判定，无旗标 it 是普通模式')
  assert.equal(isBuiltinMode({ id: 'it', builtin: false }), false)
  assert.equal(isBuiltinMode(NURSE), false)
  assert.equal(isBuiltinMode(null), false)
})

const IT_MODE = {
  id: 'it', name: 'IT 交付模式', builtin: false, enabled: true,
  dispatcher: 'aw-dispatcher',
  roles: ['aw-dispatcher', 'aw-pm', 'aw-dev', 'aw-reviewer', 'aw-qa', 'aw-release'],
}

test('it 缺省种子同待遇投影（0057）：mode-it / 模式·IT 交付模式 / order=10 / roles 原样', () => {
  const awDispatcher = { ...DISPATCHER, id: 'aw-dispatcher', name: '调度员' }
  const shadow = modeShadowProfile(IT_MODE, awDispatcher)
  assert.equal(shadow.id, 'mode-it')
  assert.equal(shadow.name, '模式·IT 交付模式')
  assert.equal(shadow.order, MODE_PRESET_ORDER)
  assert.deepEqual(shadow.delegationTargets, IT_MODE.roles, 'delegationTargets=it.roles 原样（含 dispatcher 自身）')
  assert.equal(isBuiltinMode(IT_MODE), false, 'it 条目不再被桥侧过滤')
})

test('modeDisplayName：模式·<模式名>（A-2）；缺名回退 id', () => {
  assert.equal(modeDisplayName(NURSE), '模式·护士主管模式')
  assert.equal(modeDisplayName({ id: 'x' }), '模式·x')
})

test('modeShadowProfile：id=mode-nurse / order=10 / delegationTargets=mode.roles 原样（A-3/A-4）', () => {
  const shadow = modeShadowProfile(NURSE, DISPATCHER)
  assert.equal(shadow.id, 'mode-nurse')
  assert.equal(shadow.order, MODE_PRESET_ORDER)
  assert.equal(MODE_PRESET_ORDER, 10, '统一 order=10：内置 1-5 之后、数字人 100+ 之前')
  assert.deepEqual(shadow.delegationTargets, NURSE.roles, 'A-4：mode.roles 原样（含 dispatcher 自身）')
})

test('modeShadowProfile：显示名/描述含 dispatcher 名与角色清单；其余字段继承 dispatcherFull', () => {
  const shadow = modeShadowProfile(NURSE, DISPATCHER)
  assert.equal(shadow.name, '模式·护士主管模式')
  assert.ok(shadow.description.includes('护士主管'), `描述含 dispatcher 显示名：${shadow.description}`)
  assert.ok(shadow.description.includes('head-nurse') && shadow.description.includes('ppt-expert'), `描述含角色清单：${shadow.description}`)
  assert.equal(shadow.title, DISPATCHER.title)
  assert.equal(shadow.capabilities, DISPATCHER.capabilities)
  assert.equal(shadow.instructionFiles, DISPATCHER.instructionFiles)
  assert.deepEqual(shadow.starterPrompts, DISPATCHER.starterPrompts)
  assert.equal(shadow.avatar.preset, DISPATCHER.avatar.preset)
})

test('modeShadowProfile：A-5 persona 附加模式上下文一行（既有 extraInstructions 保留）', () => {
  const shadow = modeShadowProfile(NURSE, DISPATCHER)
  const extra = shadow.persona.extraInstructions
  assert.ok(extra.includes('既有补充指令'), 'dispatcher 原有 extraInstructions 不丢')
  const lines = extra.split('\n')
  assert.equal(lines.length, 2, '恰为原行 + 模式上下文一行')
  assert.ok(lines[1].includes('模式上下文'), `第二行是模式上下文：${lines[1]}`)
  assert.ok(lines[1].includes('护士主管模式') && lines[1].includes('head-nurse'), '上下文行自报家门（模式名+可派工角色）')
  const noExtra = modeShadowProfile(NURSE, { ...DISPATCHER, persona: { ...DISPATCHER.persona, extraInstructions: '' } })
  assert.equal(noExtra.persona.extraInstructions.split('\n').length, 1, '无既有指令时只有上下文一行')
})

test('buildModePresetDefinition：preset id=dh-mode-nurse、order 恒为 10（覆写 builder 的 100+order）、plugins 复用', () => {
  const def = buildModePresetDefinition(NURSE, DISPATCHER)
  assert.equal(def.id, 'dh-mode-nurse')
  assert.equal(def.order, 10)
  assert.equal(def.name, '模式·护士主管模式')
  assert.ok(Array.isArray(def.plugins) && def.plugins.length > 5, 'plugins 100% 复用 dispatcher 构建产物')
  const persona = def.plugins.find((p) => p.id === 'persona')
  assert.ok(persona.config.prefix.includes('模式上下文'), 'persona 前缀含模式上下文行（A-5 落地）')
  const delegation = def.plugins.find((p) => p.id === 'delegation')
  const sub = delegation.config.find((c) => c.id === 'tool-subagent')
  assert.deepEqual(sub.config.allowedAgentPresets, ['dh-dental-nurse-supervisor', 'dh-head-nurse', 'dh-ppt-expert'], '可派工=mode.roles 映射 dh-*（A-4，0030 口径）')
})

test('readModesLoose：缺失/损坏/非数组 → []（宽松读，绝不抛、绝不写回）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'dh-loose-'))
  try {
    assert.deepEqual(await readModesLoose(ws), [], '无 modes.json → []')
    const corrupt = '{ this is not json'
    await writeFile(join(ws, 'modes.json'), corrupt)
    assert.deepEqual(await readModesLoose(ws), [], 'parse 失败 → 跳过')
    assert.equal(await readFile(join(ws, 'modes.json'), 'utf8'), corrupt, '绝不写回：损坏原文件逐字节不变')
    await writeFile(join(ws, 'modes.json'), '{"not":"array"}')
    assert.deepEqual(await readModesLoose(ws), [], '顶层非数组 → []')
    await writeFile(join(ws, 'modes.json'), JSON.stringify([{ id: 'it', builtin: true }, { id: 'nurse' }, 'junk', null, {}]))
    const modes = await readModesLoose(ws)
    assert.deepEqual(modes.map((m) => m.id), ['it', 'nurse'], '非对象条目剔除，it/nurse 原样保留（builtin 过滤交给桥侧）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
