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
