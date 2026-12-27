/**
 * WI-2026-0071 (0062-A) — board lane grouping primitives.
 *
 * `groupedLanesOf(tickets, dim, dir, usageMap, filter)` is the pure client-side lane
 * builder for the redesigned kanban main view (prototype board.html, design.md §2.1):
 * - six ACTIVE lanes only; done/cancelled go to the fold (NOT a seventh lane);
 * - intake + clarifying + planning merge into the pending lane (design.md DR-1),
 *   card badges keep the real status text;
 * - dim×dir sorting applies INSIDE each lane (V-e), usage no-data sinks last in BOTH
 *   directions (V-d), same primitives as the 0059 sort;
 * - the status filter is card-level: lane STRUCTURE is constant, only membership and
 *   counts change (design.md §2.1);
 * - unknown statuses are ignored (never invented into a lane).
 *
 * Loading client.js mirrors test/board-sort.test.js: stubbed window.__ModuleLoader__
 * + minimal React stub, then grab plugin.__pure.
 * Run: node --test test/board-lanes.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/* ── fixtures: flat tickets as produced by board-all groups[].tickets[] (+workspace) ── */
const tk = (id, status, extra = {}) => ({ id, status, workspace: extra.workspace || '/ws', ...extra })
const FIXTURE = [
  tk('WI-2026-0010', 'intake'),
  tk('WI-2026-0003', 'clarifying'),
  tk('WI-2026-0007', 'planning'),
  tk('WI-2026-0005', 'implementing'),
  tk('WI-2026-0011', 'implementing'),
  tk('WI-2026-0002', 'reviewing'),
  tk('WI-2026-0009', 'testing'),
  tk('WI-2026-0004', 'releasing'),
  tk('WI-2026-0006', 'blocked'),
  tk('WI-2026-0001', 'done'),
  tk('WI-2026-0008', 'done'),
  tk('WI-2026-0012', 'cancelled'),
  tk('WI-2026-9999', 'future-status'), // unknown status → ignored everywhere
]

let pure = null

test('setup: load client.js __pure surface', async () => {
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
    pure = plugin && plugin.__pure
    assert.ok(pure, 'client.js must expose __pure')
  } finally {
    delete globalThis.window
  }
})

test('LANE_DEFS: exactly six active lanes, pending = intake+clarifying+planning (DR-1)', () => {
  assert.ok(Array.isArray(pure.LANE_DEFS))
  assert.equal(pure.LANE_DEFS.length, 6, 'six active lanes, fold is NOT a seventh lane')
  assert.deepEqual(pure.LANE_DEFS.map((l) => l.key),
    ['pending', 'implementing', 'reviewing', 'testing', 'releasing', 'blocked'])
  const pending = pure.LANE_DEFS.find((l) => l.key === 'pending')
  assert.deepEqual(pending.statuses, ['intake', 'clarifying', 'planning'], 'three pre-work statuses merge into pending')
  for (const l of pure.LANE_DEFS.slice(1)) assert.deepEqual(l.statuses, [l.key], 'other lanes map 1:1')
})

test('groupedLanesOf: lane membership + counts; unknown statuses ignored; fold gets done/cancelled', () => {
  const { lanes, fold } = pure.groupedLanesOf(FIXTURE, 'id', 'desc', undefined, 'all')
  assert.equal(lanes.length, 6)
  assert.deepEqual(lanes.map((l) => l.key), ['pending', 'implementing', 'reviewing', 'testing', 'releasing', 'blocked'])
  assert.deepEqual(lanes[0].tickets.map((x) => x.id), ['WI-2026-0010', 'WI-2026-0007', 'WI-2026-0003'], 'id-desc: numeric suffix descending (10>7>3)')
  assert.deepEqual(lanes[1].tickets.map((x) => x.id), ['WI-2026-0011', 'WI-2026-0005'])
  assert.deepEqual(lanes[2].tickets.map((x) => x.id), ['WI-2026-0002'])
  assert.deepEqual(lanes[3].tickets.map((x) => x.id), ['WI-2026-0009'])
  assert.deepEqual(lanes[4].tickets.map((x) => x.id), ['WI-2026-0004'])
  assert.deepEqual(lanes[5].tickets.map((x) => x.id), ['WI-2026-0006'])
  assert.ok(!lanes.some((l) => l.tickets.some((x) => x.status === 'done' || x.status === 'cancelled')),
    'done/cancelled never occupy an active lane')
  assert.deepEqual(fold.done.map((x) => x.id), ['WI-2026-0008', 'WI-2026-0001'])
  assert.deepEqual(fold.cancelled.map((x) => x.id), ['WI-2026-0012'])
  assert.equal(JSON.stringify(JSON.stringify(lanes)).includes('future-status'), false)
})

test('groupedLanesOf: dim×dir sorts INSIDE each lane (V-e), default id-desc puts new tickets first', () => {
  const list = [tk('WI-2026-0030', 'intake'), tk('WI-2026-0002', 'intake'), tk('WI-2026-0020', 'clarifying')]
  const desc = pure.groupedLanesOf(list, 'id', 'desc', undefined, 'all').lanes[0].tickets.map((x) => x.id)
  const asc = pure.groupedLanesOf(list, 'id', 'asc', undefined, 'all').lanes[0].tickets.map((x) => x.id)
  assert.deepEqual(desc, ['WI-2026-0030', 'WI-2026-0020', 'WI-2026-0002'])
  assert.deepEqual(asc, ['WI-2026-0002', 'WI-2026-0020', 'WI-2026-0030'])
  // lane order itself is structural and never re-sorted
  assert.deepEqual(pure.groupedLanesOf(FIXTURE, 'id', 'asc', undefined, 'all').lanes.map((l) => l.key),
    ['pending', 'implementing', 'reviewing', 'testing', 'releasing', 'blocked'])
})

test('groupedLanesOf: usage dim — V-d no-data sinks last in BOTH directions, inside each lane', () => {
  const usageMap = new Map([['WI-2026-0002', { tokens: 5000, calls: 1, runs: 1 }], ['WI-2026-0005', { tokens: 1200000, calls: 3, runs: 4 }]])
  const list = [tk('WI-2026-0002', 'implementing'), tk('WI-2026-0005', 'implementing'), tk('WI-2026-0011', 'implementing', { tokens: 0 })]
  const desc = pure.groupedLanesOf(list, 'usage', 'desc', usageMap, 'all').lanes[1].tickets.map((x) => x.id)
  const asc = pure.groupedLanesOf(list, 'usage', 'asc', usageMap, 'all').lanes[1].tickets.map((x) => x.id)
  assert.deepEqual(desc, ['WI-2026-0005', 'WI-2026-0002', 'WI-2026-0011'])
  assert.deepEqual(asc, ['WI-2026-0002', 'WI-2026-0005', 'WI-2026-0011'])
})

test('groupedLanesOf: fold groups also honor dim×dir and V-d sinking', () => {
  const usageMap = new Map([['WI-2026-0001', { tokens: 9000, calls: 1, runs: 1 }]])
  const list = [tk('WI-2026-0008', 'done'), tk('WI-2026-0001', 'done'), tk('WI-2026-0003', 'done')]
  const out = pure.groupedLanesOf(list, 'usage', 'desc', usageMap, 'all')
  assert.deepEqual(out.fold.done.map((x) => x.id), ['WI-2026-0001', 'WI-2026-0008', 'WI-2026-0003'])
})

test('groupedLanesOf: filter is card-level; lane structure stays constant (empty lanes stay)', () => {
  const onlyIntake = pure.groupedLanesOf(FIXTURE, 'id', 'desc', undefined, 'intake')
  assert.deepEqual(onlyIntake.lanes.map((l) => l.key), ['pending', 'implementing', 'reviewing', 'testing', 'releasing', 'blocked'])
  assert.deepEqual(onlyIntake.lanes[0].tickets.map((x) => x.id), ['WI-2026-0010'], 'pending keeps ONLY intake under filter=intake')
  assert.ok(onlyIntake.lanes.slice(1).every((l) => l.tickets.length === 0))
  assert.deepEqual(onlyIntake.fold.done, [], 'filtered out of the fold too')
  // a done-filter keeps active lanes empty and only fills the fold group
  const onlyDone = pure.groupedLanesOf(FIXTURE, 'id', 'desc', undefined, 'done')
  assert.ok(onlyDone.lanes.every((l) => l.tickets.length === 0))
  assert.deepEqual(onlyDone.fold.done.map((x) => x.id), ['WI-2026-0008', 'WI-2026-0001'])
  assert.deepEqual(onlyDone.fold.cancelled, [])
  // clarifying filter reaches its merged lane (pre-work statuses are individually filterable)
  const onlyClarifying = pure.groupedLanesOf(FIXTURE, 'id', 'desc', undefined, 'clarifying')
  assert.deepEqual(onlyClarifying.lanes[0].tickets.map((x) => x.id), ['WI-2026-0003'])
})

test('groupedLanesOf: junk filter value matches nothing (board page normalizes before calling)', () => {
  const out = pure.groupedLanesOf(FIXTURE, 'id', 'desc', undefined, 'bogus')
  assert.ok(out.lanes.every((l) => l.tickets.length === 0))
  assert.deepEqual(out.fold.done, [])
  assert.deepEqual(out.fold.cancelled, [])
})

test('groupedLanesOf: does not mutate the input array', () => {
  const input = [tk('WI-2026-0002', 'implementing'), tk('WI-2026-0011', 'intake')]
  const snapshot = JSON.stringify(input)
  pure.groupedLanesOf(input, 'id', 'asc', undefined, 'all')
  assert.equal(JSON.stringify(input), snapshot, 'input untouched')
})

test('groupedLanesOf: null/undefined/junk tickets and usageMap degrade to empty structure, never throw', () => {
  for (const bad of [undefined, null, 'x', 42, {}]) {
    const out = pure.groupedLanesOf(bad, 'id', 'desc', undefined, 'all')
    assert.equal(out.lanes.length, 6)
    assert.ok(out.lanes.every((l) => Array.isArray(l.tickets) && l.tickets.length === 0))
    assert.deepEqual(out.fold, { done: [], cancelled: [] })
  }
  const out = pure.groupedLanesOf([tk('WI-2026-0001', 'intake')], 'id', 'desc', null, 'all')
  assert.deepEqual(out.lanes[0].tickets.map((x) => x.id), ['WI-2026-0001'])
})

test('normalizeFilter: whitelist passthrough, junk → all (localStorage read guard)', () => {
  assert.equal(pure.normalizeFilter('all'), 'all')
  assert.equal(pure.normalizeFilter('intake'), 'intake')
  assert.equal(pure.normalizeFilter('clarifying'), 'clarifying')
  assert.equal(pure.normalizeFilter('planning'), 'planning')
  assert.equal(pure.normalizeFilter('done'), 'done')
  assert.equal(pure.normalizeFilter('cancelled'), 'cancelled')
  for (const junk of [undefined, null, '', 'BOGUS', 'created', 42]) {
    assert.equal(pure.normalizeFilter(junk), 'all', `junk ${JSON.stringify(junk)} → 'all'`)
  }
  assert.equal(pure.normalizeFilter('bogus', 'intake'), 'intake', 'custom fallback')
})

test('FILTER_ENUMS: covers every pipeline status incl. cancelled (10-value whitelist)', () => {
  assert.deepEqual(pure.FILTER_ENUMS.sort(),
    ['blocked', 'cancelled', 'clarifying', 'done', 'implementing', 'intake', 'planning', 'releasing', 'reviewing', 'testing'].sort())
})
