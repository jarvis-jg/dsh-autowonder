/**
 * WI-2026-0024 — GET /rule-gaps + client drift guard.
 *
 * Three layers, mirroring the WI-2026-0021 board-sort test shape:
 * 1. HTTP route: single-workspace mode (open filter applied on top of the injected reader) and
 *    aggregate mode (no workspace → one fetch across registered workspaces, for the header badge).
 * 2. Pure functions exported from lib/routes.js: filterRuleGaps / openGapTotalOf.
 * 3. client.js `__pure` drift guard: the DSH web module loader has no relative `require`, so the
 *    browser copy of openGapTotalOf is inline; this test asserts lib vs client agree on fixtures.
 * Run: node --test test/rule-gaps.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { handle, handleSafe, defaultDeps, filterRuleGaps, openGapTotalOf } from '../lib/routes.js'
import * as store from '../lib/ticket-store.js'

const q = (obj) => new URLSearchParams(obj)

/** Isolated workspace + default deps; `listWorkspaces` seeded with the temp dir. */
async function world(listWorkspaces) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-gap-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  const deps = {
    ...defaultDeps(null),
    listWorkspaces: listWorkspaces || (() => [{ path: ws, title: 'ws' }]),
  }
  return { ws, deps, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

/* ── 1. HTTP route ── */

test('GET /rule-gaps (workspace mode): default open filter drops non-open entries; shape is lossless (WI-2026-0024)', async () => {
  const open = { ticket: 'WI-2026-0014', rule: 'preview/verify 配置缺上界钳制', source: '技能', at: '2026-12-26T19:39:48+08:00', status: 'open' }
  const routed = { ticket: 'WI-2026-0022', rule: 'per-role 模型配置', source: '公约', at: '2026-12-26T19:39:48+08:00', status: 'routed' }
  const { ws, deps: base, cleanup } = await world()
  try {
    const deps = { ...base, listRuleGaps: async () => [open, routed] } // injected reader returns history
    const openOnly = await handle({ method: 'GET', path: '/rule-gaps', query: q({ workspace: ws }) }, deps)
    assert.equal(openOnly.code, 200)
    assert.equal(openOnly.body.workspace, ws)
    assert.equal(openOnly.body.status, 'open')
    assert.equal(openOnly.body.total, 1, 'status=open (default) filters routed entries out')
    assert.deepEqual(openOnly.body.gaps, [open])
    assert.equal(JSON.stringify(openOnly.body).includes('undefined'), false, 'lossless JSON')

    const all = await handle({ method: 'GET', path: '/rule-gaps', query: q({ workspace: ws, status: 'all' }) }, deps)
    assert.equal(all.code, 200)
    assert.equal(all.body.status, 'all')
    assert.equal(all.body.total, 2, 'status=all passes the full history through')
    assert.deepEqual(all.body.gaps, [open, routed])

    const bad = await handleSafe({ method: 'GET', path: '/rule-gaps', query: q({ workspace: ws, status: 'nope' }) }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_BAD_STATUS/)
    assert.equal((await handle({ method: 'GET', path: '/rule-gaps', query: q({ workspace: ws, status: 'nope' }) }, deps)).code, 400)
  } finally { await cleanup() }
})

test('GET /rule-gaps (aggregate mode): real store, one fetch sums workspaces and skips missing dirs', async () => {
  const { ws, deps, cleanup } = await world()
  let ws2
  try {
    await store.recordRuleGaps(ws, 'WI-2026-0001', [{ rule: 'r1', source: '公约' }, { rule: 'r2', source: '技能' }])
    ws2 = await mkdtemp(join(tmpdir(), 'aw-gap-'))
    await mkdir(join(ws2, 'tickets'), { recursive: true })
    await store.recordRuleGaps(ws2, 'WI-2026-0002', [{ rule: 'r3', source: '公约' }])
    await store.resolveRuleGap(ws2, 'WI-2026-0002', 'r3') // ws2 fully routed → contributes 0

    const multiDeps = { ...deps, listWorkspaces: () => [
      { path: ws, title: 'ws1' }, { path: join(ws, 'missing'), title: 'gone' }, { path: ws2, title: 'ws2' },
    ] }
    const agg = await handle({ method: 'GET', path: '/rule-gaps' }, multiDeps) // no workspace → aggregate
    assert.equal(agg.code, 200)
    assert.equal(agg.body.status, 'open')
    assert.equal(agg.body.total, 2, 'sums open gaps across workspaces; missing dirs skipped; routed excluded')
    assert.deepEqual(agg.body.groups.map((g) => g.workspace), [ws, ws2])
    assert.deepEqual(agg.body.groups.map((g) => g.gaps.length), [2, 0])
    assert.equal(agg.body.groups[0].gaps[0].ticket, 'WI-2026-0001')
    assert.equal(JSON.stringify(agg.body).includes('undefined'), false)

    const emptyWs = await mkdtemp(join(tmpdir(), 'aw-gap-'))
    const emptyDeps = { ...deps, listWorkspaces: () => [{ path: emptyWs, title: 'fresh' }] }
    const empty = await handle({ method: 'GET', path: '/rule-gaps' }, emptyDeps) // no gaps file → total 0
    assert.equal(empty.code, 200)
    assert.equal(empty.body.total, 0)
    assert.deepEqual(empty.body.groups, [{ workspace: emptyWs, title: 'fresh', gaps: [] }])
  } finally {
    if (ws2) await rm(ws2, { recursive: true, force: true })
    await cleanup()
  }
})

/* ── 2. pure functions (lib/routes.js exports) ── */

test('filterRuleGaps: open (default) keeps only open entries and tolerates junk; all is a passthrough copy', () => {
  const gaps = [
    { ticket: 'A', rule: 'r1', status: 'open' },
    { ticket: 'B', rule: 'r2', status: 'routed' },
    null,
    { ticket: 'C', rule: 'r3', status: 'open' },
  ]
  assert.deepEqual(filterRuleGaps(gaps, 'open').map((g) => g.ticket), ['A', 'C'])
  assert.deepEqual(filterRuleGaps(gaps).map((g) => g.ticket), ['A', 'C'], 'status omitted → open')
  const all = filterRuleGaps(gaps, 'all')
  assert.deepEqual(all, gaps)
  assert.notEqual(all, gaps, 'all mode returns a copy, input untouched')
  assert.deepEqual(filterRuleGaps(gaps, 'all').map((g) => (g && g.ticket) || null), ['A', 'B', null, 'C'])
  for (const junk of [null, undefined, 42, 'x', {}]) {
    assert.deepEqual(filterRuleGaps(junk, 'open'), [], `junk ${JSON.stringify(junk)} → []`)
    assert.deepEqual(filterRuleGaps(junk, 'all'), [])
  }
})

test('openGapTotalOf: aggregate/single shapes → number; unusable shapes → null (badge degrade seam)', () => {
  assert.equal(openGapTotalOf({ groups: [{ gaps: [1, 2] }, { gaps: [3] }] }), 3)
  assert.equal(openGapTotalOf({ groups: [] }), 0)
  assert.equal(openGapTotalOf({ groups: [null, { gaps: null }, { gaps: [{}] }] }), 1, 'malformed group entries tolerated')
  assert.equal(openGapTotalOf({ workspace: 'w', gaps: [1, 2, 3] }), 3)
  assert.equal(openGapTotalOf({ gaps: [] }), 0)
  for (const junk of [null, undefined, 42, 'x', {}, { groups: 'no' }, { gaps: 'no' }, { other: 1 }]) {
    assert.equal(openGapTotalOf(junk), null, `junk ${JSON.stringify(junk)} → null`)
  }
})

/* ── 3. client.js __pure drift guard (0021 手法照抄) ── */

test('client.js __pure.openGapTotalOf behaves identically to lib/routes.js on the drift fixtures', async () => {
  const reactStub = {
    createElement: (...a) => ({ __el: a }),
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  }
  let captured = null
  globalThis.window = { __ModuleLoader__: { load: (def) => { captured = def } } }
  try {
    await import('../client.js')
    assert.ok(captured, 'client.js called __ModuleLoader__.load')
    const plugin = captured.factory((id) => { if (id === 'react') return reactStub; throw new Error(`stub require: ${id}`) })
    const pure = plugin && plugin.__pure
    assert.ok(pure, 'client.js must expose __pure (test surface)')
    assert.equal(typeof pure.openGapTotalOf, 'function', '__pure must carry openGapTotalOf (WI-2026-0024)')
    assert.equal(typeof plugin.apply, 'function')
    assert.deepEqual(plugin.inject, ['slots', 'locale', 'uiWorkspace'])

    const fixtures = [
      { groups: [{ workspace: 'w1', title: 't1', gaps: [{ ticket: 'A', status: 'open' }] }, { workspace: 'w2', title: 't2', gaps: [] }] },
      { status: 'open', total: 2, groups: [] },
      { workspace: 'w', status: 'open', total: 3, gaps: [1, 2, 3] },
      null, 42, {}, { gaps: 'no' },
    ]
    for (const f of fixtures) {
      assert.equal(pure.openGapTotalOf(f), openGapTotalOf(f), `client vs lib drift on ${JSON.stringify(f)}`)
    }
  } finally {
    delete globalThis.window
  }
})
