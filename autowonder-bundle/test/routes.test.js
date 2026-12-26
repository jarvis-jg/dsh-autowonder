/**
 * Unit tests for the pure HTTP route handlers (lib/routes.js).
 * Run: node --test test/*.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

import { handle, handleSafe, defaultDeps } from '../lib/routes.js'
import * as store from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

// WI-2026-0017: self-built git fixture replaces the gitignored external demo repo.
let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })
const q = (obj) => new URLSearchParams(obj)

/** Real store, isolated workspace; `listWorkspaces` seeded with the temp dir. */
async function world() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-routes-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n')
  const deps = {
    ...defaultDeps(null),
    listWorkspaces: () => [{ path: ws, title: 'ws' }, { path: join(ws, 'missing'), title: 'gone' }],
  }
  return { ws, deps, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

test('POST /ticket: auto-numbers when id omitted; rejects missing workspace/title/squad/repo', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const ok = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't', squad: 'quickfix', repo: REPO, size: 'S', body: 'b' } }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.action, 'created')
    assert.equal(ok.body.id, 'WI-2026-0001', 'id auto-numbered')
    assert.deepEqual(ok.body.squad.steps, ['implement', 'testing', 'releasing'])
    assert.ok(existsSync(join(ws, 'tickets', 'WI-2026-0001', 'TICKET.md')))

    // Second auto-id continues the series.
    const ok2 = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't2', squad: 'quickfix', repo: REPO } }, deps)
    assert.equal(ok2.body.id, 'WI-2026-0002')

    // Each missing required field → 400 naming it.
    for (const drop of ['workspace', 'title', 'squad', 'repo']) {
      const b = { workspace: ws, title: 't', squad: 'quickfix', repo: REPO }
      delete b[drop]
      const bad = await handle({ method: 'POST', path: '/ticket', body: b }, deps)
      assert.equal(bad.code, 400)
      assert.match(bad.body.error, new RegExp(drop))
    }
    // Empty body (what the client sends if form state is lost) → 400, not a crash.
    const empty = await handle({ method: 'POST', path: '/ticket', body: {} }, deps)
    assert.equal(empty.code, 400)
    // Store errors (unknown squad) surface through handleSafe as 400 with the message.
    const unknown = await handleSafe({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't', squad: 'nope', repo: REPO } }, deps)
    assert.equal(unknown.code, 400)
    assert.match(unknown.body.error, /未知模式/)
  } finally { await cleanup() }
})

test('POST /assumption: validates, resolves, and opens a follow-up ticket on reject', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    await store.handoff(ws, { id: 'WI-2026-0001', role: 'dev', step: 'implement', verdict: 'DONE', assumptions: ['x', 'y'] })

    for (const drop of ['workspace', 'id', 'n']) {
      const b = { workspace: ws, id: 'WI-2026-0001', n: 1, decision: 'accept' }
      delete b[drop]
      const bad = await handle({ method: 'POST', path: '/assumption', body: b }, deps)
      assert.equal(bad.code, 400)
    }
    const acc = await handle({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2026-0001', n: 1, decision: 'accept', note: 'ok' } }, deps)
    assert.equal(acc.code, 200); assert.equal(acc.body.decision, 'accept'); assert.equal(acc.body.openAssumptions, 1)

    const rej = await handle({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2026-0001', n: 2, decision: 'reject', note: 'why', newTitle: 'follow' } }, deps)
    assert.equal(rej.code, 200); assert.equal(rej.body.decision, 'reject')
    assert.equal(rej.body.followUp.id, 'WI-2026-0002')
    assert.equal(JSON.stringify(rej.body).includes('undefined'), false, 'response is lossless JSON')

    // Double close → store error → 400 via handleSafe.
    const again = await handleSafe({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2026-0001', n: 1, decision: 'accept' } }, deps)
    assert.equal(again.code, 400); assert.match(again.body.error, /closed/)
  } finally { await cleanup() }
})

test('GET /board-all: aggregates only workspaces with tickets; skips missing dirs', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const empty = await handle({ method: 'GET', path: '/board-all' }, deps)
    assert.equal(empty.code, 200); assert.deepEqual(empty.body.groups, [], 'no tickets → no groups')

    await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    const r = await handle({ method: 'GET', path: '/board-all' }, deps)
    assert.equal(r.code, 200)
    assert.equal(r.body.groups.length, 1, 'missing-dir workspace skipped')
    assert.equal(r.body.groups[0].workspace, ws)
    assert.equal(r.body.groups[0].tickets[0].id, 'WI-2026-0001')
    assert.equal(JSON.stringify(r.body).includes('undefined'), false)
  } finally { await cleanup() }
})

test('GET /board and /ticket: require params; return lossless JSON; unknown route → 404', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    assert.equal((await handle({ method: 'GET', path: '/board' }, deps)).code, 400)
    assert.equal((await handle({ method: 'GET', path: '/board', query: q({ workspace: ws }) }, deps)).code, 200)

    assert.equal((await handle({ method: 'GET', path: '/ticket' }, deps)).code, 400)
    await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    const t = await handle({ method: 'GET', path: '/ticket', query: q({ workspace: ws, id: 'WI-2026-0001' }) }, deps)
    assert.equal(t.code, 200); assert.equal(t.body.id, 'WI-2026-0001')
    assert.equal(JSON.stringify(t.body).includes('undefined'), false, 'readTicket output is lossless')

    assert.equal((await handle({ method: 'GET', path: '/nope' }, deps)).code, 404)
    assert.equal((await handle({ method: 'DELETE', path: '/ticket' }, deps)).code, 404)
  } finally { await cleanup() }
})

test('GET /lessons: parses index into tickets + items; filters by q and kind', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const empty = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws }) }, deps)
    assert.equal(empty.code, 200); assert.deepEqual(empty.body.items, []); assert.deepEqual(empty.body.tickets, [])
    const a = await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 'a', squad: 'solo', repo: REPO, body: 'b' })
    await writeFile(join(a.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 Alpha**：keep\n- **P-1 Beta**：problem\n')
    await store.indexLessons(ws, 'WI-2026-0001')
    const all = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws }) }, deps)
    assert.equal(all.body.items.length, 2); assert.equal(all.body.tickets[0].k, 1); assert.equal(all.body.tickets[0].p, 1)
    const kOnly = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws, kind: 'K' }) }, deps)
    assert.deepEqual(kOnly.body.items.map((x) => x.id), ['K-1'])
    const search = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws, q: 'beta' }) }, deps)
    assert.deepEqual(search.body.items.map((x) => x.id), ['P-1'], 'search is case-insensitive on title/body')
    assert.equal(JSON.stringify(all.body).includes('undefined'), false)
  } finally { await cleanup() }
})

/* ───────────────────────── WI-2026-0014: projects / preview / workspace ───────────────────────── */

test('GET/POST(含 dryRun)/DELETE /projects: CRUD + validation (WI-0014)', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    assert.equal((await handle({ method: 'GET', path: '/projects' }, deps)).code, 400, 'workspace required')
    const empty = await handle({ method: 'GET', path: '/projects', query: q({ workspace: ws }) }, deps)
    assert.equal(empty.code, 200)
    assert.deepEqual(empty.body.projects, [])
    assert.equal(empty.body.workspace, ws, 'workspace echoed back resolved')

    // dryRun: validate-only, nothing persisted
    const dry = await handle({ method: 'POST', path: '/projects', body: { workspace: ws, project: { id: 'demo', name: 'Demo', repo: 'https://example.com/x/y.git', prodBranch: 'main' }, dryRun: true } }, deps)
    assert.equal(dry.code, 200)
    assert.equal(dry.body.ok, true)
    assert.ok(dry.body.warnings.length >= 1, 'remote repo carries a prepare-time warning')
    assert.deepEqual((await handle({ method: 'GET', path: '/projects', query: q({ workspace: ws }) }, deps)).body.projects, [], 'dryRun does not persist')

    const bad = await handleSafe({ method: 'POST', path: '/projects', body: { workspace: ws, project: { id: 'demo' } } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_MISSING_FIELD/)

    const saved = await handle({ method: 'POST', path: '/projects', body: { workspace: ws, project: { id: 'demo', name: 'Demo', repo: 'https://example.com/x/y.git', prodBranch: 'main' } } }, deps)
    assert.equal(saved.code, 200)
    assert.equal(saved.body.action, 'created')
    assert.equal(saved.body.total, 1)
    const listed = await handle({ method: 'GET', path: '/projects', query: q({ workspace: ws }) }, deps)
    assert.equal(listed.body.projects[0].id, 'demo')
    const del = await handle({ method: 'DELETE', path: '/projects', query: q({ workspace: ws, id: 'demo' }) }, deps)
    assert.equal(del.code, 200)
    assert.equal(del.body.action, 'deleted')
    assert.equal(del.body.total, 0)
    const gone = await handleSafe({ method: 'DELETE', path: '/projects', query: q({ workspace: ws, id: 'demo' }) }, deps)
    assert.equal(gone.code, 400)
    assert.match(gone.body.error, /ERR_UNKNOWN_PROJECT/)
    assert.equal(JSON.stringify(saved.body).includes('undefined'), false, 'responses stay lossless')
  } finally { await cleanup() }
})

test('POST /preview start|stop + GET /preview status: injected store, lossless passthrough', async () => {
  const { ws, cleanup } = await world()
  try {
    const calls = []
    const deps = {
      ...defaultDeps(null),
      previewStart: async (w, id, o) => { calls.push(['start', w, id, o]); return { id, running: true, pid: 4242, port: 3000 } },
      previewStop: async (w, id) => { calls.push(['stop', w, id]); return { id, stopped: true, pid: 4242, killed: 'group' } },
      previewStatus: async (w, id) => { calls.push(['status', w, id]); return { id, running: false } },
    }
    const start = await handle({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'WI-2099-0001', action: 'start', options: { port: 0 } } }, deps)
    assert.equal(start.code, 200)
    assert.equal(start.body.pid, 4242)
    assert.deepEqual(calls[0], ['start', ws, 'WI-2099-0001', { port: 0 }], 'options forwarded')
    const stop = await handle({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'WI-2099-0001', action: 'stop' } }, deps)
    assert.equal(stop.body.stopped, true)
    const status = await handle({ method: 'GET', path: '/preview', query: q({ workspace: ws, id: 'WI-2099-0001' }) }, deps)
    assert.equal(status.body.running, false)
    assert.equal(JSON.stringify(start.body).includes('undefined'), false)
    assert.equal((await handle({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'x' } }, deps)).code, 400, 'id+action required')
  } finally { await cleanup() }
})

test('POST /workspace: prepares via the injected store; project/force forwarded; no real clone', async () => {
  const { ws, cleanup } = await world()
  try {
    const calls = []
    const deps = { ...defaultDeps(null), prepareWorkspace: async (w, id, o) => { calls.push([w, id, o]); return { id, reused: false, branch: `aw/${id}` } } }
    const r = await handle({ method: 'POST', path: '/workspace', body: { workspace: ws, id: 'WI-2099-0001', project: 'demo', options: { force: true } } }, deps)
    assert.equal(r.code, 200)
    assert.equal(r.body.branch, 'aw/WI-2099-0001')
    assert.deepEqual(calls[0], [ws, 'WI-2099-0001', { project: 'demo', force: true }])
    assert.equal(existsSync(join(ws, 'tickets', 'WI-2099-0001', 'code')), false, 'fake store → no real clone happened')
    assert.equal((await handle({ method: 'POST', path: '/workspace', body: { workspace: ws } }, deps)).code, 400, 'id required')
  } finally { await cleanup() }
})

test('POST /preview with an unknown action → 400 ERR_BAD_ACTION', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const bad = await handleSafe({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'WI-2099-0001', action: 'reboot' } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_BAD_ACTION/)
    assert.equal((await handle({ method: 'GET', path: '/preview' }, deps)).code, 400, 'workspace+id required')
    assert.equal((await handle({ method: 'DELETE', path: '/preview' }, deps)).code, 404)
  } finally { await cleanup() }
})
