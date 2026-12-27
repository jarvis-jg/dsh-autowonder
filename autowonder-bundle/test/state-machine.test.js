/**
 * Deterministic state machine (ROADMAP 6.1): every legal and illegal move through the squad sequences.
 * Run: node --test test/*.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { legalTransition, BUILTIN_SQUADS } from '../lib/ticket-store.js'

const T = (fm, to) => legalTransition(fm, to, BUILTIN_SQUADS[fm.squad])

test('legalTransition: forward moves, 打回, close, blocked round-trip', () => {
  const ok = [
    ['intake→design+plan', { status: 'intake', step: 'intake', squad: 'standard' }, { status: 'planning', step: 'design+plan' }],
    ['design+plan→implement', { status: 'planning', step: 'design+plan', squad: 'standard' }, { status: 'implementing', step: 'implement' }],
    ['implement→reviewing', { status: 'implementing', step: 'implement', squad: 'standard' }, { status: 'reviewing', step: 'reviewing' }],
    ['reviewing→implement (打回)', { status: 'reviewing', step: 'reviewing', squad: 'standard' }, { status: 'implementing', step: 'implement' }],
    ['testing→implement (打回两级)', { status: 'testing', step: 'testing', squad: 'standard' }, { status: 'implementing', step: 'implement' }],
    ['releasing→close', { status: 'releasing', step: 'releasing', squad: 'standard' }, { status: 'done', step: 'close' }],
    ['solo intake→implement', { status: 'intake', step: 'intake', squad: 'solo' }, { status: 'implementing', step: 'implement' }],
    ['fullchain intake→clarifying', { status: 'intake', step: 'intake', squad: 'fullchain' }, { status: 'clarifying', step: 'clarifying' }],
    ['any→blocked', { status: 'testing', step: 'testing', squad: 'standard' }, { status: 'blocked', step: 'testing' }],
    ['any→cancelled', { status: 'implementing', step: 'implement', squad: 'standard' }, { status: 'cancelled', step: 'implement' }],
    ['blocked→back to blocked_from', { status: 'blocked', step: 'implement', squad: 'standard', blocked_from: 'implement' }, { status: 'implementing', step: 'implement' }],
  ]
  for (const [name, fm, to] of ok) assert.equal(T(fm, to), true, name)
})

test('legalTransition: rejects skips, mismatches, terminal edits and wrong unblock target', () => {
  const bad = [
    ['intake→implement (skip design)', { status: 'intake', step: 'intake', squad: 'standard' }, { status: 'implementing', step: 'implement' }, /先做 design\+plan/],
    ['implement→testing (skip review)', { status: 'implementing', step: 'implement', squad: 'standard' }, { status: 'testing', step: 'testing' }, /不能从 implement 跳到 testing/],
    ['testing→close (skip release)', { status: 'testing', step: 'testing', squad: 'standard' }, { status: 'done', step: 'close' }, /只有完成最后一步 releasing/],
    ['done→implement', { status: 'done', step: 'close', squad: 'standard' }, { status: 'implementing', step: 'implement' }, /已 done/],
    ['status/step mismatch', { status: 'intake', step: 'intake', squad: 'standard' }, { status: 'done', step: 'design+plan' }, /不匹配/],
    ['solo: design+plan not in sequence', { status: 'intake', step: 'intake', squad: 'solo' }, { status: 'planning', step: 'design+plan' }, /不在 solo 序列中/],
    ['fullchain: skip pm', { status: 'intake', step: 'intake', squad: 'fullchain' }, { status: 'planning', step: 'design+plan' }, /先做 clarifying/],
    ['back to intake', { status: 'implementing', step: 'implement', squad: 'standard' }, { status: 'intake', step: 'intake' }, /不能回到 intake/],
    ['blocked→wrong step', { status: 'blocked', step: 'implement', squad: 'standard', blocked_from: 'implement' }, { status: 'testing', step: 'testing' }, /应回到 implement/],
  ]
  for (const [name, fm, to, re] of bad) {
    const r = T(fm, to)
    assert.notEqual(r, true, name)
    assert.match(r, re, name)
  }
})

test('WI-2026-0037: design+plan 岗位守卫——只接受 architect（dispatcher/human 豁免）', () => {
  const dp = { status: 'planning', step: 'design+plan', squad: 'standard' }
  const ok = [
    ['design+plan 接受 architect', { ...dp }, { status: 'planning', step: 'design+plan', assignee: 'architect' }],
    ['design+plan dispatcher 豁免', { ...dp }, { status: 'planning', step: 'design+plan', assignee: 'dispatcher' }],
    ['design+plan human 豁免', { ...dp }, { status: 'planning', step: 'design+plan', assignee: 'human' }],
  ]
  for (const [name, fm, to] of ok) assert.equal(T(fm, to), true, name)

  const bad = [
    ['design+plan 拒绝 dev（岗位守卫）', { ...dp }, { status: 'planning', step: 'design+plan', assignee: 'dev' }, /岗位/],
  ]
  for (const [name, fm, to, re] of bad) {
    const r = T(fm, to)
    assert.notEqual(r, true, name)
    assert.match(r, re, name)
  }
})

// WI-2026-0038 — standard-ui 序列（squads/standard-ui.yaml 声明；测试用同构常量走 legalTransition 查表）。
const SUI = {
  steps: ['clarifying', 'prototype', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'],
  roles: ['pm', 'ui-designer', 'architect', 'dev', 'reviewer', 'qa', 'release'],
}
const SU = (fm, to) => legalTransition(fm, to, SUI)

test('WI-2026-0038: standard-ui 序列合法前进一步（intake→…→close）', () => {
  const ok = [
    ['intake→clarifying', { status: 'intake', step: 'intake', squad: 'standard-ui' }, { status: 'clarifying', step: 'clarifying', assignee: 'pm' }],
    ['clarifying→prototype（planning=STEP_STATUS.prototype）', { status: 'clarifying', step: 'clarifying', squad: 'standard-ui' }, { status: 'planning', step: 'prototype', assignee: 'ui-designer' }],
    ['prototype→design+plan（planning→planning 共享态）', { status: 'planning', step: 'prototype', squad: 'standard-ui' }, { status: 'planning', step: 'design+plan', assignee: 'architect' }],
    ['design+plan→implement', { status: 'planning', step: 'design+plan', squad: 'standard-ui' }, { status: 'implementing', step: 'implement', assignee: 'dev' }],
    ['implement→reviewing', { status: 'implementing', step: 'implement', squad: 'standard-ui' }, { status: 'reviewing', step: 'reviewing', assignee: 'reviewer' }],
    ['reviewing→testing', { status: 'reviewing', step: 'reviewing', squad: 'standard-ui' }, { status: 'testing', step: 'testing', assignee: 'qa' }],
    ['testing→releasing', { status: 'testing', step: 'testing', squad: 'standard-ui' }, { status: 'releasing', step: 'releasing', assignee: 'release' }],
    ['releasing→close', { status: 'releasing', step: 'releasing', squad: 'standard-ui' }, { status: 'done', step: 'close', assignee: 'dispatcher' }],
  ]
  for (const [name, fm, to] of ok) assert.equal(SU(fm, to), true, name)
})

test('WI-2026-0038: prototype 岗位守卫——只接受 ui-designer（dispatcher/human 豁免，dev 被拒）', () => {
  const pt = { status: 'planning', step: 'prototype', squad: 'standard-ui' }
  const ok = [
    ['prototype 接受 ui-designer', { ...pt }, { status: 'planning', step: 'prototype', assignee: 'ui-designer' }],
    ['prototype dispatcher 豁免', { ...pt }, { status: 'planning', step: 'prototype', assignee: 'dispatcher' }],
    ['prototype human 豁免', { ...pt }, { status: 'planning', step: 'prototype', assignee: 'human' }],
  ]
  for (const [name, fm, to] of ok) assert.equal(SU(fm, to), true, name)

  const r = SU({ ...pt }, { status: 'planning', step: 'prototype', assignee: 'dev' })
  assert.notEqual(r, true, 'prototype 拒绝 dev（岗位守卫）')
  assert.match(r, /岗位/)
})

test('WI-2026-0038: DR-1 越权面锁——implement 步拒 ui-designer；standard-ui 跳步全拒', () => {
  const bad = [
    ['implement 步拒 ui-designer（ASSIGNEES 增值后的越权面）', { status: 'implementing', step: 'implement', squad: 'standard-ui' }, { status: 'implementing', step: 'implement', assignee: 'ui-designer' }, /岗位/],
    ['intake→design+plan 跳过 clarifying+prototype', { status: 'intake', step: 'intake', squad: 'standard-ui' }, { status: 'planning', step: 'design+plan' }, /先做 clarifying/],
    ['prototype→implement 跳过 design+plan', { status: 'planning', step: 'prototype', squad: 'standard-ui' }, { status: 'implementing', step: 'implement' }, /不能从 prototype 跳到 implement/],
  ]
  for (const [name, fm, to, re] of bad) {
    const r = SU(fm, to)
    assert.notEqual(r, true, name)
    assert.match(r, re, name)
  }
})

test('WI-2026-0038: 打回路径——reviewing→prototype（形态打回）、prototype→clarifying（前回退）', () => {
  const ok = [
    ['reviewing→prototype（形态错误打回）', { status: 'reviewing', step: 'reviewing', squad: 'standard-ui' }, { status: 'planning', step: 'prototype', assignee: 'ui-designer' }],
    ['prototype→clarifying（前回退）', { status: 'planning', step: 'prototype', squad: 'standard-ui' }, { status: 'clarifying', step: 'clarifying', assignee: 'pm' }],
  ]
  for (const [name, fm, to] of ok) assert.equal(SU(fm, to), true, name)
})

test('WI-2026-0038（T-5）: SKILL_FOR_ROLE 含 ui-designer、ASSIGNEES 增值（A-3/DR-3 收口）', async () => {
  const { SKILL_FOR_ROLE, ASSIGNEES } = await import('../lib/ticket-store.js')
  assert.equal(SKILL_FOR_ROLE['ui-designer'], 'ui-designer', '飞轮促销与 lesson tags 覆盖 ui-designer')
  assert.ok(ASSIGNEES.includes('ui-designer'), 'ASSIGNEES 全局合法 assignee（transition 白名单）')
})

test('pickChecks: step-aware default groups', async () => {
  const { pickChecks } = await import('../lib/verifier.js')
  assert.deepEqual(pickChecks('implement').checks, ['head_match', 'red_replay', 'tests_green', 'residue'])
  assert.deepEqual(pickChecks('reviewing').checks, ['head_match', 'red_replay', 'tests_green', 'residue'])
  assert.deepEqual(pickChecks('releasing', { hasTag: true }).checks, ['artifact_gate', 'tag_points', 'residue'])
  assert.deepEqual(pickChecks('releasing').checks, ['artifact_gate', 'tag_points', 'residue'].filter((c) => c !== 'tag_points'))
  assert.ok(pickChecks('close').checks.includes('artifact_gate'))
  assert.ok(pickChecks('intake').checks.includes('head_match'))
  assert.match(pickChecks('testing').reason, /代码级/)
})

test('expectedStepMinutes scales by size; board rows carry stepMinutes/stale', async () => {
  const { expectedStepMinutes } = await import('../lib/ticket-store.js')
  assert.equal(expectedStepMinutes('implement', 'S'), 10)
  assert.equal(expectedStepMinutes('implement', 'M'), 20)
  assert.equal(expectedStepMinutes('implement', 'L'), 40)
  assert.equal(expectedStepMinutes('intake', 'S'), null)
  assert.equal(expectedStepMinutes('close', 'S'), 3)
})

test('WI-2026-0029: nurse-mgmt squad 由 loadSquads 载入，序列与角色按设计落位', async () => {
  const { loadSquads } = await import('../lib/ticket-store.js')
  const { join } = await import('node:path')
  const squadsDir = join(import.meta.dirname, '..', '..', 'squads')
  const squads = await loadSquads(squadsDir)
  const nm = squads['nurse-mgmt']
  assert.ok(nm, 'squads/nurse-mgmt.yaml 被 loadSquads 载入（S-mgmt 缺文件即红）')
  assert.deepEqual(nm.steps, ['clarifying', 'design+plan', 'reviewing', 'releasing'], '四步：老总拆解→护士长初稿→老总消化→老总签发')
  assert.deepEqual(nm.roles, ['pm', 'architect', 'reviewer', 'release'], 'roles 用机器岗位键（A-4，STEP_ROLE 守卫兼容）')
})

test('WI-2026-0029: nurse-mgmt 全流程正走 + 一次打回迭代 + close', async () => {
  const { loadSquads } = await import('../lib/ticket-store.js')
  const { join } = await import('node:path')
  const nm = (await loadSquads(join(import.meta.dirname, '..', '..', 'squads')))['nurse-mgmt']
  const T2 = (fm, to) => legalTransition(fm, to, nm)
  const ok = [
    ['intake→clarifying（老总拆解）', { status: 'intake', step: 'intake', squad: 'nurse-mgmt' }, { status: 'clarifying', step: 'clarifying' }],
    ['clarifying→design+plan（护士长初稿）', { status: 'clarifying', step: 'clarifying', squad: 'nurse-mgmt' }, { status: 'planning', step: 'design+plan' }],
    ['design+plan→reviewing（老总消化）', { status: 'planning', step: 'design+plan', squad: 'nurse-mgmt' }, { status: 'reviewing', step: 'reviewing' }],
    ['reviewing→design+plan（打回一次迭代）', { status: 'reviewing', step: 'reviewing', squad: 'nurse-mgmt' }, { status: 'planning', step: 'design+plan' }],
    ['design+plan→reviewing（二次上稿）', { status: 'planning', step: 'design+plan', squad: 'nurse-mgmt' }, { status: 'reviewing', step: 'reviewing' }],
    ['reviewing→releasing（通过，老总签发）', { status: 'reviewing', step: 'reviewing', squad: 'nurse-mgmt' }, { status: 'releasing', step: 'releasing' }],
    ['releasing→close', { status: 'releasing', step: 'releasing', squad: 'nurse-mgmt' }, { status: 'done', step: 'close' }],
    ['releasing→design+plan（两级打回也合法）', { status: 'releasing', step: 'releasing', squad: 'nurse-mgmt' }, { status: 'planning', step: 'design+plan' }],
  ]
  for (const [name, fm, to] of ok) assert.equal(T2(fm, to), true, name)
})

test('WI-2026-0029: nurse-mgmt 非法跳步与越序反例', async () => {
  const { loadSquads } = await import('../lib/ticket-store.js')
  const { join } = await import('node:path')
  const nm = (await loadSquads(join(import.meta.dirname, '..', '..', 'squads')))['nurse-mgmt']
  const T2 = (fm, to) => legalTransition(fm, to, nm)
  const bad = [
    ['intake→design+plan（跳过老总拆解）', { status: 'intake', step: 'intake', squad: 'nurse-mgmt' }, { status: 'planning', step: 'design+plan' }, /先做 clarifying/],
    ['clarifying→reviewing（跳过护士长初稿）', { status: 'clarifying', step: 'clarifying', squad: 'nurse-mgmt' }, { status: 'reviewing', step: 'reviewing' }, /不能从 clarifying 跳到 reviewing/],
    ['design+plan→releasing（跳过老总消化）', { status: 'planning', step: 'design+plan', squad: 'nurse-mgmt' }, { status: 'releasing', step: 'releasing' }, /不能从 design\+plan 跳到 releasing/],
    ['reviewing→close（未签发不能 close）', { status: 'reviewing', step: 'reviewing', squad: 'nurse-mgmt' }, { status: 'done', step: 'close' }, /只有完成最后一步 releasing/],
    ['intake→releasing（直接签发）', { status: 'intake', step: 'intake', squad: 'nurse-mgmt' }, { status: 'releasing', step: 'releasing' }, /先做 clarifying/],
  ]
  for (const [name, fm, to, re] of bad) {
    const r = T2(fm, to)
    assert.notEqual(r, true, name)
    assert.match(r, re, name)
  }
})

test('WI-2026-0029: nurse-mgmt 岗位守卫——design+plan/releasing 只认机器岗位（dispatcher/human 豁免）', () => {
  const nm = { steps: ['clarifying', 'design+plan', 'reviewing', 'releasing'], roles: ['pm', 'architect', 'reviewer', 'release'] }
  const T2 = (fm, to) => legalTransition(fm, to, nm)
  const ok = [
    ['design+plan 接受 architect', { status: 'planning', step: 'design+plan', squad: 'nurse-mgmt' }, { status: 'planning', step: 'design+plan', assignee: 'architect' }],
    ['design+plan dispatcher 豁免', { status: 'planning', step: 'design+plan', squad: 'nurse-mgmt' }, { status: 'planning', step: 'design+plan', assignee: 'dispatcher' }],
    ['clarifying 接受 pm', { status: 'clarifying', step: 'clarifying', squad: 'nurse-mgmt' }, { status: 'clarifying', step: 'clarifying', assignee: 'pm' }],
    ['reviewing 接受 reviewer', { status: 'reviewing', step: 'reviewing', squad: 'nurse-mgmt' }, { status: 'reviewing', step: 'reviewing', assignee: 'reviewer' }],
    ['releasing 接受 release', { status: 'releasing', step: 'releasing', squad: 'nurse-mgmt' }, { status: 'releasing', step: 'releasing', assignee: 'release' }],
  ]
  for (const [name, fm, to] of ok) assert.equal(T2(fm, to), true, name)

  const bad = [
    ['design+plan 拒绝 dev（brief 字面键会被拒，A-4 实证）', { status: 'planning', step: 'design+plan', squad: 'nurse-mgmt' }, { status: 'planning', step: 'design+plan', assignee: 'dev' }, /岗位/],
    ['reviewing 拒绝 qa', { status: 'reviewing', step: 'reviewing', squad: 'nurse-mgmt' }, { status: 'reviewing', step: 'reviewing', assignee: 'qa' }, /岗位/],
  ]
  for (const [name, fm, to, re] of bad) {
    const r = T2(fm, to)
    assert.notEqual(r, true, name)
    assert.match(r, re, name)
  }
})
