/**
 * WI-2026-0112 — A-n 定稿门禁（planning→implementing 前，待确认假设清零或已裁决）。
 * 出处：《优化方向.md》表 #2；实证 WI-2026-0001/0002（A-n 拖到工单末尾才闭环）。
 * Run: node --test test/assumption-gate.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initTicket, loadSquads, transition, handoff, readTicket, resolveAssumption } from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

async function world({ squadYamls = [], squad = 'standard', id = 'WI-2099-0002' } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-agate-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  for (const [name, body] of squadYamls) await writeFile(join(ws, 'squads', name), body, 'utf8')
  const squads = await loadSquads(join(ws, 'squads'))
  const r = await initTicket(ws, squads, { id, title: 't', squad, repo: REPO, body: 'b' })
  return { ws, squads, r, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

// standard 序列：intake → design+plan → implement → …（含 planning→implementing 迁移的序列）
async function atDesign(ws, id, opens = ['A: 假设一——byPath 口径待定', 'A: 假设二——返回分页页宽默认值']) {
  await transition(ws, { id, status: 'planning', step: 'design+plan', assignee: 'architect', summary: '派 architect' })
  if (opens.length) {
    await handoff(ws, { id, role: 'architect', step: 'design+plan', verdict: 'DONE', summary: 's', opens })
  }
}

// AC1 — 未决 A-n 拦截：错误含编号清单与看板指引，工单原地不动
test('0112 门禁：standard 序列 design+plan 有 2 条 open A-n → 迁 implement 被拒（编号清单+看板指引）', async () => {
  const { ws, cleanup } = await world()
  try {
    await atDesign(ws, 'WI-2099-0002')
    await assert.rejects(
      () => transition(ws, { id: 'WI-2099-0002', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' }),
      (e) => {
        assert.match(e.message, /ERR_ASSUMPTIONS_OPEN/)
        assert.match(e.message, /A-1/, 'hint 列出未决 A-n 编号清单')
        assert.match(e.message, /A-2/)
        assert.match(e.message, /接受\/推翻/, '指引：看板详情抽屉闭环')
        return true
      },
    )
    const fm = (await readTicket(ws, 'WI-2099-0002')).fm
    assert.equal(fm.status, 'planning', '迁移被拒：工单原地停在设计步')
    assert.equal(fm.step, 'design+plan')
  } finally { await cleanup() }
})

// AC1 — 全部接受后放行，输出「已确认 N 条」标记（N = accepted 数）
test('0112 门禁：两条 A-n 全部接受 → 迁移成功，assumptionsConfirmed=2', async () => {
  const { ws, cleanup } = await world()
  try {
    await atDesign(ws, 'WI-2099-0002')
    await resolveAssumption(ws, 'WI-2099-0002', { n: 1, decision: 'accept' })
    await resolveAssumption(ws, 'WI-2099-0002', { n: 2, decision: 'accept' })
    const out = await transition(ws, { id: 'WI-2099-0002', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    assert.equal(out.assumptionsConfirmed, 2, '迁移成功输出含「已确认 N 条假设」标记（accepted 数）')
  } finally { await cleanup() }
})

// AC1 — 推翻也是裁决闭环（公约：推翻 → A-n 关闭）：放行，但 accepted 计数不含被推翻的
test('0112 门禁：一 accept 一 reject → 迁移放行，assumptionsConfirmed=1（推翻不计已确认）', async () => {
  const { ws, cleanup } = await world()
  try {
    await atDesign(ws, 'WI-2099-0002')
    await resolveAssumption(ws, 'WI-2099-0002', { n: 1, decision: 'accept' })
    await resolveAssumption(ws, 'WI-2099-0002', { n: 2, decision: 'reject' })
    const out = await transition(ws, { id: 'WI-2099-0002', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    assert.equal(out.assumptionsConfirmed, 1, 'accepted 数；被推翻的 A-2 已闭环但不计入')
  } finally { await cleanup() }
})

// 门禁是需求方拍板动作：skipGuards 逃生舱不得绕过
test('0112 门禁：skipGuards=true 仍拦未决 A-n（门禁独立于序列守卫逃生舱）', async () => {
  const { ws, cleanup } = await world()
  try {
    await atDesign(ws, 'WI-2099-0002')
    await assert.rejects(
      () => transition(ws, { id: 'WI-2099-0002', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's', skipGuards: true }),
      /ERR_ASSUMPTIONS_OPEN/,
    )
  } finally { await cleanup() }
})

// AC2 — 回归边界：无 A-n 工单迁移零影响（返回不含该字段，旧返回零变化）
test('0112 回归：无 A-n 的 standard 工单 design+plan→implement 正常迁移且无 assumptionsConfirmed 字段', async () => {
  const { ws, cleanup } = await world()
  try {
    await atDesign(ws, 'WI-2099-0002', [])
    const out = await transition(ws, { id: 'WI-2099-0002', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    assert.equal(out.assumptionsConfirmed, undefined, '完全无假设的工单返回零变化（字段缺省）')
    assert.equal((await readTicket(ws, 'WI-2099-0002')).fm.step, 'implement')
  } finally { await cleanup() }
})

// AC2 — solo（无 planning 步）不受影响：有 open A-n 也照常迁移
test('0112 回归：solo 序列有 open A-n，implement→testing 迁移不受门禁影响', async () => {
  const { ws, cleanup } = await world({ squad: 'solo' })
  try {
    await transition(ws, { id: 'WI-2099-0002', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    await handoff(ws, { id: 'WI-2099-0002', role: 'dev', step: 'implement', verdict: 'DONE', summary: 's', opens: ['A: 假设一——端口默认值'] })
    const out = await transition(ws, { id: 'WI-2099-0002', status: 'testing', step: 'testing', assignee: 'qa', summary: '派 qa' })
    assert.equal(out.to.step, 'testing')
  } finally { await cleanup() }
})

// AC2 — quickfix（yaml 定义，0103 同式样）不受影响
const QUICKFIX_YAML = 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n'
test('0112 回归：quickfix 序列有 open A-n，implement→testing 迁移不受门禁影响', async () => {
  const { ws, cleanup } = await world({ squadYamls: [['quickfix.yaml', QUICKFIX_YAML]], squad: 'quickfix' })
  try {
    await transition(ws, { id: 'WI-2099-0002', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    await handoff(ws, { id: 'WI-2099-0002', role: 'dev', step: 'implement', verdict: 'DONE', summary: 's', opens: ['A: 假设一——超时秒数'] })
    const out = await transition(ws, { id: 'WI-2099-0002', status: 'testing', step: 'testing', assignee: 'qa', summary: '派 qa' })
    assert.equal(out.to.step, 'testing')
  } finally { await cleanup() }
})

// AC2 — design+plan 后不接 implement 的序列（decision 形）不在门禁范围
const DECISION_YAML = 'steps:\n  - clarifying\n  - design+plan\n  - reviewing\n  - releasing\nroles:\n  - pm\n  - architect\n  - reviewer\n  - release\n'
test('0112 回归：decision 形序列（design+plan→reviewing）有 open A-n 照常迁移', async () => {
  const { ws, cleanup } = await world({ squadYamls: [['decision.yaml', DECISION_YAML]], squad: 'decision' })
  try {
    await transition(ws, { id: 'WI-2099-0002', status: 'clarifying', step: 'clarifying', assignee: 'pm', summary: 's' })
    await transition(ws, { id: 'WI-2099-0002', status: 'planning', step: 'design+plan', assignee: 'architect', summary: 's' })
    await handoff(ws, { id: 'WI-2099-0002', role: 'architect', step: 'design+plan', verdict: 'DONE', summary: 's', opens: ['A: 假设一——评审方式'] })
    const out = await transition(ws, { id: 'WI-2099-0002', status: 'reviewing', step: 'reviewing', assignee: 'reviewer', summary: '派 reviewer' })
    assert.equal(out.to.step, 'reviewing', '无 implement 步的序列不触发门禁')
  } finally { await cleanup() }
})

// handoff autoAdvance 是独立写盘路径（不走 transition()）——design+plan→implement 同拦，否则门禁被绕过
test('0112 门禁：architect handoff autoAdvance 从 design+plan 推 implement 时被未决 A-n 拦截；闭环后放行', async () => {
  const { ws, cleanup } = await world()
  try {
    await atDesign(ws, 'WI-2099-0002', ['A: 假设一——分支命名'])
    const h1 = await handoff(ws, { id: 'WI-2099-0002', role: 'architect', step: 'design+plan', verdict: 'DONE', summary: 's', autoAdvance: true })
    assert.equal(h1.autoAdvance.advanced, false, 'autoAdvance 不得绕过 A-n 门禁')
    assert.match(h1.autoAdvance.reason, /A-1/)
    assert.match(h1.hint, /接受\/推翻/, 'hint 同步给调度员闭环指引')
    const fm1 = (await readTicket(ws, 'WI-2099-0002')).fm
    assert.equal(fm1.step, 'design+plan', '工单原地不动')

    await resolveAssumption(ws, 'WI-2099-0002', { n: 1, decision: 'accept' })
    const h2 = await handoff(ws, { id: 'WI-2099-0002', role: 'architect', step: 'design+plan', verdict: 'DONE', summary: 's', autoAdvance: true })
    assert.equal(h2.autoAdvance.advanced, true)
    assert.deepEqual(h2.autoAdvance.to, { status: 'implementing', step: 'implement', assignee: 'dev' })
    assert.equal(h2.assumptionsConfirmed, 1, 'autoAdvance 推进成功同样输出已确认条数')
    const fm2 = (await readTicket(ws, 'WI-2099-0002')).fm
    assert.equal(fm2.step, 'implement')
  } finally { await cleanup() }
})
