/**
 * ROADMAP 10.2 — ticket_handoff autoAdvance: one call advances the ticket when allowed.
 * Run: node --test test/*.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initTicket, loadSquads, transition, handoff, readTicket } from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

// WI-2026-0017: self-built git fixture replaces the gitignored external demo repo.
let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

async function world({ squadYamls = [], squad = 'solo', id = 'WI-2099-0001' } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-adv-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  for (const [name, body] of squadYamls) await writeFile(join(ws, 'squads', name), body, 'utf8')
  const squads = await loadSquads(join(ws, 'squads'))
  const r = await initTicket(ws, squads, { id, title: 't', squad, repo: REPO, body: 'b' })
  return { ws, squads, r, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

// WI-2026-0103 — quickfix 与「无 testing 步」序列都靠 workspace squads/*.yaml 定义（非内置），
// 测试里在临时工作区落同名 yaml，与仓内 squads/quickfix.yaml、decision.yaml 同形。
const QUICKFIX_YAML = 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n'
const NO_TESTING_YAML = 'steps:\n  - clarifying\n  - design+plan\n  - reviewing\n  - releasing\nroles:\n  - pm\n  - architect\n  - reviewer\n  - release\n'

test('handoff autoAdvance: DONE with no blockers jumps to the next step (status/step/assignee) and finally to done', async () => {
  const { ws, cleanup } = await world()
  try {
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    const h1 = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', summary: 'x', autoAdvance: true })
    assert.equal(h1.autoAdvance.advanced, true)
    assert.deepEqual(h1.autoAdvance.to, { status: 'testing', step: 'testing', assignee: 'qa' })
    let fm = (await readTicket(ws, 'WI-2099-0001')).fm
    assert.equal(fm.status, 'testing'); assert.equal(fm.step, 'testing'); assert.equal(fm.assignee, 'qa')

    const h2 = await handoff(ws, { id: 'WI-2099-0001', role: 'qa', step: 'testing', verdict: 'PASS', autoAdvance: true })
    assert.equal(h2.autoAdvance.advanced, false, 'WI-2026-0103 守卫：solo 止于 testing，不自动推 releasing')
    assert.match(h2.autoAdvance.reason, /调度员请显式 handoff 放行 releasing/)
    // 调度员显式放行（工具不代步）：显式 handoff/transition 走 releasing
    await transition(ws, { id: 'WI-2099-0001', status: 'releasing', step: 'releasing', assignee: 'release', summary: '调度员显式放行' })
    const h3 = await handoff(ws, { id: 'WI-2099-0001', role: 'release', step: 'releasing', verdict: 'DONE', autoAdvance: true })
    assert.equal(h3.autoAdvance.advanced, true)
    assert.equal(h3.autoAdvance.to.status, 'done')
    fm = (await readTicket(ws, 'WI-2099-0001')).fm
    assert.equal(fm.status, 'done'); assert.equal(fm.step, 'close')
    assert.equal(typeof h3.lessonsIndexed, 'number', 'close autoAdvance also indexes lessons')
  } finally { await cleanup() }
})

test('handoff autoAdvance refuses: non-pass verdict, open blocking item, or no autoAdvance flag', async () => {
  const { ws, cleanup } = await world()
  try {
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    const rej = await handoff(ws, { id: 'WI-2099-0001', role: 'reviewer', step: 'reviewing', verdict: 'REJECT', autoAdvance: true, opens: ['R: 有问题'] })
    assert.equal(rej.autoAdvance.advanced, false)
    assert.match(rej.autoAdvance.reason, /不是 DONE\/PASS/)

    const blocked = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', autoAdvance: true })
    assert.equal(blocked.autoAdvance.advanced, false)
    assert.match(blocked.autoAdvance.reason, /未核销/)

    const noFlag = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE' })
    assert.equal(noFlag.autoAdvance, undefined, 'no flag → no auto advance')
    assert.equal((await readTicket(ws, 'WI-2099-0001')).fm.step, 'implement', 'ticket stays on implement when not advancing')
  } finally { await cleanup() }
})

test('10.3 role guard: transition rejects a wrong assignee for the step; handoff rejects a wrong role', async () => {
  const { ws, cleanup } = await world()
  try {
    // solo: intake → implement requires assignee=dev
    await assert.rejects(() => transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'qa', summary: '错人' }), /assignee=qa.*岗位（dev）不匹配/)
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    // handoff from the wrong role for this step
    await assert.rejects(() => handoff(ws, { id: 'WI-2099-0001', role: 'qa', step: 'implement', verdict: 'DONE' }), /ERR_ROLE_MISMATCH/)
    // dispatcher may always note a handoff
    const d = await handoff(ws, { id: 'WI-2099-0001', role: 'dispatcher', step: 'implement', verdict: 'DONE' })
    assert.equal(d.id, 'WI-2099-0001')
  } finally { await cleanup() }
})

/* ───────────── WI-2026-0103 — autoAdvance 序列守卫（engine-r2/P-2，0095/0097/0102 三次实证） ───────────── */

test('0103 守卫：solo 序列 QA 在 testing PASS 后 autoAdvance 被拦（止于 testing，hint 提示调度员放行）', async () => {
  const { ws, cleanup } = await world()
  try {
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    const h1 = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', summary: 'x', autoAdvance: true })
    assert.equal(h1.autoAdvance.advanced, true, 'implement→testing 的 autoAdvance 保留（dev 完成→QA 接手是正常流转）')
    assert.deepEqual(h1.autoAdvance.to, { status: 'testing', step: 'testing', assignee: 'qa' })

    const h2 = await handoff(ws, { id: 'WI-2099-0001', role: 'qa', step: 'testing', verdict: 'PASS', summary: 'x', autoAdvance: true })
    assert.equal(h2.autoAdvance.advanced, false, 'solo 无 reviewing 步：QA 核销后不自动推 releasing')
    assert.match(h2.autoAdvance.reason, /QA 已核销，调度员请显式 handoff 放行 releasing/)
    assert.match(h2.hint, /调度员放行/, 'hint 含「调度员放行」提示')
    const fm = (await readTicket(ws, 'WI-2099-0001')).fm
    assert.equal(fm.status, 'testing')
    assert.equal(fm.step, 'testing')
    assert.equal(fm.assignee, 'qa', '工单原地停在 testing，等调度员显式放行')
  } finally { await cleanup() }
})

test('0103 守卫：quickfix（yaml 序列）同样止于 testing', async () => {
  const { ws, cleanup } = await world({ squadYamls: [['quickfix.yaml', QUICKFIX_YAML]], squad: 'quickfix' })
  try {
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    const h1 = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', summary: 'x', autoAdvance: true })
    assert.equal(h1.autoAdvance.advanced, true, 'quickfix 的 implement→testing 同样保留')
    const h2 = await handoff(ws, { id: 'WI-2099-0001', role: 'qa', step: 'testing', verdict: 'PASS', summary: 'x', autoAdvance: true })
    assert.equal(h2.autoAdvance.advanced, false, 'quickfix 与 solo 同构（无 reviewing）：守卫一致生效')
    assert.match(h2.autoAdvance.reason, /QA 已核销，调度员请显式 handoff 放行 releasing/)
    const fm = (await readTicket(ws, 'WI-2099-0001')).fm
    assert.equal(fm.step, 'testing')
  } finally { await cleanup() }
})

test('0103 不变量：dev-review 序列 reviewing→testing→releasing 的 autoAdvance 不受影响', async () => {
  const { ws, cleanup } = await world({ squad: 'dev-review' })
  try {
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
    const h1 = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', summary: 'x', autoAdvance: true })
    assert.deepEqual(h1.autoAdvance.to, { status: 'reviewing', step: 'reviewing', assignee: 'reviewer' })
    const h2 = await handoff(ws, { id: 'WI-2099-0001', role: 'reviewer', step: 'reviewing', verdict: 'DONE', summary: 'x', autoAdvance: true })
    assert.deepEqual(h2.autoAdvance.to, { status: 'testing', step: 'testing', assignee: 'qa' })
    const h3 = await handoff(ws, { id: 'WI-2099-0001', role: 'qa', step: 'testing', verdict: 'PASS', summary: 'x', autoAdvance: true })
    assert.equal(h3.autoAdvance.advanced, true, '含 reviewing 的序列：testing→releasing 仍自动推进（AC2）')
    assert.deepEqual(h3.autoAdvance.to, { status: 'releasing', step: 'releasing', assignee: 'release' })
  } finally { await cleanup() }
})

test('0103 不变量：不含 testing 的序列（decision 形态）reviewing→releasing autoAdvance 不受影响', async () => {
  const { ws, cleanup } = await world({ squadYamls: [['decision.yaml', NO_TESTING_YAML]], squad: 'decision' })
  try {
    await transition(ws, { id: 'WI-2099-0001', status: 'clarifying', step: 'clarifying', assignee: 'pm', summary: 's' })
    await transition(ws, { id: 'WI-2099-0001', status: 'planning', step: 'design+plan', assignee: 'architect', summary: 's' })
    await transition(ws, { id: 'WI-2099-0001', status: 'reviewing', step: 'reviewing', assignee: 'reviewer', summary: 's' })
    const h = await handoff(ws, { id: 'WI-2099-0001', role: 'reviewer', step: 'reviewing', verdict: 'DONE', summary: 'x', autoAdvance: true })
    assert.equal(h.autoAdvance.advanced, true, '无 testing 步的序列不在守卫范围：reviewing→releasing 仍自动推进')
    assert.deepEqual(h.autoAdvance.to, { status: 'releasing', step: 'releasing', assignee: 'release' })
  } finally { await cleanup() }
})
