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

async function world() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-adv-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  const squads = await loadSquads(join(ws, 'squads'))
  const r = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
  return { ws, squads, r, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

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
    assert.equal(h2.autoAdvance.to.step, 'releasing')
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
