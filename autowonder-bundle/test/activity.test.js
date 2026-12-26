/**
 * WI-2026-0020 — board rows carry output-activity judgement fields.
 *
 * lastActivity  = max(evidence/ newest mtime, tickets/<id>/code git HEAD commit time), unix
 *                 seconds; null when neither source is readable (no code/ → evidence only).
 * activityStale = step in progress AND lastActivity older than expectedMinutes × 2 — parallel to
 *                 (never replacing) the pre-existing wall-clock `stale` flag, whose computation
 *                 this suite must not perturb.
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

import { initTicket, loadSquads, transition, board } from '../lib/ticket-store.js'

let squads
before(async () => { squads = await loadSquads(null) })
after(() => {})

async function tmpWs() {
  return mkdtemp(join(tmpdir(), 'aw-act-'))
}

async function makeTicket(ws, id) {
  await transition(ws, {
    id, status: 'implementing', step: 'implement', assignee: 'dev', summary: '派工（活性测试）',
  }).catch(async (err) => {
    // ticket must exist first — create then retry the transition
    if (!String(err.message).includes('ERR_UNKNOWN_TICKET')) throw err
    await initTicket(ws, squads, { id, title: `活性测试 ${id}`, squad: 'solo', repo: join(ws, 'repo'), type: 'task', size: 'S' })
    await transition(ws, { id, status: 'implementing', step: 'implement', assignee: 'dev', summary: '派工（活性测试）' })
  })
  return join(ws, 'tickets', id)
}

const setMtime = (file, unixSec) => utimes(file, unixSec, unixSec)

test('board rows gain lastActivity = newest evidence mtime (unix seconds)', async () => {
  const ws = await tmpWs()
  try {
    await mkdir(join(ws, 'repo'), { recursive: true })
    await initTicket(ws, squads, { id: 'WI-2099-0201', title: '活性 01', squad: 'solo', repo: join(ws, 'repo'), type: 'task', size: 'S' })
    const dir = join(ws, 'tickets', 'WI-2099-0201')
    await transition(ws, { id: 'WI-2099-0201', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派工' })
    await writeFile(join(dir, 'evidence', 'old.md'), '# old')
    await setMtime(join(dir, 'evidence', 'old.md'), 1_000_000)
    const newer = Math.floor(Date.now() / 1000) - 120
    await writeFile(join(dir, 'evidence', 'new.md'), '# new')
    await setMtime(join(dir, 'evidence', 'new.md'), newer)
    const b = await board(ws)
    assert.equal(b.tickets.length, 1)
    assert.equal(b.tickets[0].lastActivity, newer, 'max evidence mtime wins, in whole seconds')
    assert.equal(b.tickets[0].activityStale, undefined, 'fresh output → not stalled')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('board lastActivity counts tickets/<id>/code git HEAD commit time and takes the max', async () => {
  const ws = await tmpWs()
  try {
    await mkdir(join(ws, 'repo'), { recursive: true })
    await initTicket(ws, squads, { id: 'WI-2099-0202', title: '活性 02', squad: 'solo', repo: join(ws, 'repo'), type: 'task', size: 'S' })
    const dir = join(ws, 'tickets', 'WI-2099-0202')
    const code = join(dir, 'code')
    await mkdir(code, { recursive: true })
    const git = (args, env) => execFileSync('git',
      ['-c', 'user.name=t', '-c', 'user.email=t@test', ...args],
      { cwd: code, encoding: 'utf8', env: { ...process.env, ...(env || {}) } })
    git(['init', '-b', 'main'])
    await writeFile(join(code, 'f.txt'), 'x\n')
    git(['add', '-A'])
    const epoch = Math.floor(Date.now() / 1000) - 60
    const iso = new Date(epoch * 1000).toISOString()
    git(['commit', '-m', 'c1', '--date', iso], { GIT_AUTHOR_DATE: iso, GIT_COMMITTER_DATE: iso })

    let b = await board(ws)
    assert.equal(b.tickets[0].lastActivity, epoch, 'empty evidence/ → HEAD commit time is the activity')

    const newer = epoch + 120
    await writeFile(join(dir, 'evidence', 'report.md'), '# r')
    await setMtime(join(dir, 'evidence', 'report.md'), newer)
    b = await board(ws)
    assert.equal(b.tickets[0].lastActivity, newer, 'newer evidence outranks the commit (max)')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('no evidence files and no code/ → lastActivity null', async () => {
  const ws = await tmpWs()
  try {
    await mkdir(join(ws, 'repo'), { recursive: true })
    await initTicket(ws, squads, { id: 'WI-2099-0203', title: '活性 03', squad: 'solo', repo: join(ws, 'repo'), type: 'task', size: 'S' })
    const b = await board(ws)
    assert.equal(b.tickets[0].lastActivity, null)
    assert.equal(b.tickets[0].activityStale, undefined)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('activityStale boundary: past 2× true, exactly 2× false — wall-clock stale untouched', async () => {
  const ws = await tmpWs()
  try {
    await mkdir(join(ws, 'repo'), { recursive: true })
    // solo/implement S: expectedMinutes = 10 → threshold 2×10 = 20 min
    await makeTicket(ws, 'WI-2099-0204')
    await makeTicket(ws, 'WI-2099-0205')
    const fixed = Date.parse('2027-01-02T00:00:00Z')
    const stalledSec = (fixed - 20 * 60_000 - 5_000) / 1000 // 20 min + 5 s before "now"
    const exactSec = (fixed - 20 * 60_000) / 1000 // exactly 20 min before "now"
    const d4 = join(ws, 'tickets', 'WI-2099-0204')
    const d5 = join(ws, 'tickets', 'WI-2099-0205')
    await writeFile(join(d4, 'evidence', 'a.md'), 'x'); await setMtime(join(d4, 'evidence', 'a.md'), stalledSec)
    await writeFile(join(d5, 'evidence', 'b.md'), 'x'); await setMtime(join(d5, 'evidence', 'b.md'), exactSec)
    const realNow = Date.now
    Date.now = () => fixed
    try {
      const b = await board(ws)
      const stalled = b.tickets.find((t) => t.id === 'WI-2099-0204')
      const exact = b.tickets.find((t) => t.id === 'WI-2099-0205')
      assert.equal(stalled.lastActivity, stalledSec)
      assert.equal(stalled.activityStale, true, 'beyond 2× expected → stalled')
      assert.equal(exact.lastActivity, exactSec)
      assert.equal(exact.activityStale, undefined, 'exactly 2× (strict >) is not yet stalled')
      assert.equal(exact.expectedMinutes, 10)
    } finally { Date.now = realNow }
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('activityStale is status-gated and parallel to wall-clock stale (neither replaces the other)', async () => {
  const ws = await tmpWs()
  try {
    await mkdir(join(ws, 'repo'), { recursive: true })
    // A: done with ancient output → neither flag (status gate)
    await makeTicket(ws, 'WI-2099-0206')
    await transition(ws, { id: 'WI-2099-0206', status: 'testing', step: 'testing', assignee: 'qa', summary: '交测' })
    await transition(ws, { id: 'WI-2099-0206', status: 'releasing', step: 'releasing', assignee: 'release', summary: '交发' })
    await transition(ws, { id: 'WI-2099-0206', status: 'done', step: 'close', assignee: 'dispatcher', summary: '收尾' })
    const ancient = Math.floor(Date.now() / 1000) - 24 * 3600
    await writeFile(join(ws, 'tickets', 'WI-2099-0206', 'evidence', 'final.md'), '# f')
    await setMtime(join(ws, 'tickets', 'WI-2099-0206', 'evidence', 'final.md'), ancient)
    // B: in progress, fm.updated fresh (wall clock fine) but output 3 h old → only activityStale
    await makeTicket(ws, 'WI-2099-0207')
    await writeFile(join(ws, 'tickets', 'WI-2099-0207', 'evidence', 'last.md'), '# l')
    await setMtime(join(ws, 'tickets', 'WI-2099-0207', 'evidence', 'last.md'), ancient)
    const b = await board(ws)
    const done = b.tickets.find((t) => t.id === 'WI-2099-0206')
    const stalled = b.tickets.find((t) => t.id === 'WI-2099-0207')
    assert.equal(done.lastActivity, ancient, 'done rows still carry lastActivity')
    assert.equal(done.activityStale, undefined, 'done is not an active status → no activityStale')
    assert.equal(done.stale, undefined, 'existing wall-clock gate also excludes done (unchanged)')
    assert.equal(stalled.activityStale, true, 'in progress + 3 h without output → stalled')
    assert.equal(stalled.stale, undefined, 'fresh wall clock → wall-clock stale stays off (parallel flags)')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
