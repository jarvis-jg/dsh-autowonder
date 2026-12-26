/**
 * WI-2026-0021 — board sort primitives + client.js drift guard.
 *
 * Two layers:
 * 1. lib/board-sort.js unit tests (the canonical implementation, node ESM).
 * 2. client.js `__pure` drift guard: the DSH web module loader has no relative `require`,
 *    so the browser copy is inline. The test loads client.js with a stubbed
 *    window.__ModuleLoader__ and a minimal React stub, grabs `__pure`, and asserts the same
 *    fixture produces the SAME orders as the lib module AND the literal expected orders.
 *    If either copy drifts (or lib vs client disagree), this goes red.
 *
 * Degrade contracts under mutation watch (TICKET.md AC 7):
 * - buildUsageMap(null) must return null, never throw (V-c silent degrade).
 * - compareTickets in usage modes must sink no-data tickets in BOTH directions (V-d).
 * Run: node --test test/board-sort.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import {
  SORT_MODES, DEFAULT_SORT_MODE, normalizeSortMode, compareTickets,
  sortGroupedTickets, buildUsageMap, abbrevTokens,
} from '../lib/board-sort.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/* ── fixtures ── */
const T = (id, createdAt) => ({ id, createdAt })
const usageMap = new Map([
  ['A', { tokens: 5000, calls: 3, runs: 2 }],
  ['B', { tokens: 1200000, calls: 9, runs: 4 }],
  ['C', { tokens: 5000, calls: 1, runs: 1 }], // tie with A → stable order
])

test('SORT_MODES has exactly the four selector options, default created-desc', () => {
  assert.deepEqual(SORT_MODES, ['created-desc', 'created-asc', 'usage-desc', 'usage-asc'])
  assert.equal(DEFAULT_SORT_MODE, 'created-desc')
})

test('normalizeSortMode: valid passthrough, junk/undefined → default, custom fallback', () => {
  assert.equal(normalizeSortMode('usage-asc'), 'usage-asc')
  assert.equal(normalizeSortMode('nope'), 'created-desc')
  assert.equal(normalizeSortMode(undefined), 'created-desc')
  assert.equal(normalizeSortMode('nope', 'usage-desc'), 'usage-desc')
})

test('created-desc sorts newest first; created-asc oldest first (numeric ms, V-g)', () => {
  const list = [T('old', 1000), T('new', 9000), T('mid', 5000)]
  assert.deepEqual(sortGroupedTickets([['w', list]], 'created-desc')[0][1].map((x) => x.id), ['new', 'mid', 'old'])
  assert.deepEqual(sortGroupedTickets([['w', list]], 'created-asc')[0][1].map((x) => x.id), ['old', 'mid', 'new'])
})

test('createdAt null (unparseable/missing) sinks last in BOTH created directions', () => {
  const list = [T('bad', null), T('new', 9000), T('old', 1000)]
  assert.deepEqual(sortGroupedTickets([['w', list]], 'created-desc')[0][1].map((x) => x.id), ['new', 'old', 'bad'])
  assert.deepEqual(sortGroupedTickets([['w', list]], 'created-asc')[0][1].map((x) => x.id), ['old', 'new', 'bad'])
})

test('usage-desc: by tokens high→low; tie keeps stable input order (A before C)', () => {
  const list = [T('A', 2), T('C', 3), T('B', 1), T('nodata', 4)]
  const out = sortGroupedTickets([['w', list]], 'usage-desc', usageMap)[0][1].map((x) => x.id)
  assert.deepEqual(out, ['B', 'A', 'C', 'nodata'])
})

test('V-d: usage-asc puts least-used FIRST among data tickets, no-data still sinks LAST', () => {
  const list = [T('nodata', 9), T('B', 1), T('A', 2), T('C', 3)]
  const out = sortGroupedTickets([['w', list]], 'usage-asc', usageMap)[0][1].map((x) => x.id)
  assert.deepEqual(out, ['A', 'C', 'B', 'nodata'])
})

test('V-c degrade: usageMap missing/undefined/null → usage modes degrade to stable original order', () => {
  const list = [T('a', 1), T('b', 2)]
  for (const mode of ['usage-desc', 'usage-asc']) {
    assert.deepEqual(sortGroupedTickets([['w', list]], mode, undefined)[0][1].map((x) => x.id), ['a', 'b'])
    assert.deepEqual(sortGroupedTickets([['w', list]], mode, null)[0][1].map((x) => x.id), ['a', 'b'])
  }
})

test('V-e: sorting is per group; groups and their relative order are preserved', () => {
  const g1 = [T('x2', 200), T('x1', 100)]
  const g2 = [T('y1', 50), T('y3', 300)]
  const out = sortGroupedTickets([['w1', g1], ['w2', g2]], 'created-desc')
  assert.deepEqual(out.map(([ws]) => ws), ['w1', 'w2'])
  assert.deepEqual(out[0][1].map((x) => x.id), ['x2', 'x1'])
  assert.deepEqual(out[1][1].map((x) => x.id), ['y3', 'y1'])
})

test('sortGroupedTickets accepts a Map and does not mutate the input', () => {
  const m = new Map([['w', [T('a', 100), T('b', 200)]]])
  const out = sortGroupedTickets(m, 'created-desc')
  assert.deepEqual(out[0][1].map((x) => x.id), ['b', 'a'])
  assert.deepEqual(m.get('w').map((x) => x.id), ['a', 'b'], 'input untouched')
})

test('buildUsageMap: tokens=input+output, calls/runs mapped; zero-run tickets excluded', () => {
  const summary = {
    tickets: [
      { id: 'WI-2026-0001', inputTokens: 1200, outputTokens: 300, calls: 2, runs: [{}, {}] },
      { id: 'WI-2026-0002', inputTokens: 0, outputTokens: 0, calls: 0, runs: [] },
    ],
  }
  const m = buildUsageMap(summary)
  assert.ok(m instanceof Map)
  assert.deepEqual(m.get('WI-2026-0001'), { tokens: 1500, calls: 2, runs: 2 })
  assert.equal(m.has('WI-2026-0002'), false, 'no folded runs → no usage data')
})

test('V-c degrade contract: buildUsageMap NEVER throws on junk — returns null (mutation seam)', () => {
  for (const bad of [null, undefined, 42, 'x', {}, { tickets: 'no' }, { tickets: null }, { other: 1 }]) {
    assert.equal(buildUsageMap(bad), null, `junk ${JSON.stringify(bad)} → null`)
  }
})

test('buildUsageMap skips malformed entries but keeps valid ones', () => {
  const m = buildUsageMap({ tickets: [null, 'x', { id: '' }, { id: 'ok', inputTokens: 1, outputTokens: 2, runs: [1] }] })
  assert.equal(m.size, 1)
  assert.equal(m.get('ok').tokens, 3)
})

test('abbrevTokens: raw below 1k, k/M with trimmed decimals', () => {
  assert.equal(abbrevTokens(123), '123')
  assert.equal(abbrevTokens(1500), '1.5k')
  assert.equal(abbrevTokens(1000), '1k')
  assert.equal(abbrevTokens(1234567), '1.2M')
  assert.equal(abbrevTokens(0), '0')
  assert.equal(abbrevTokens(NaN), '—')
})

/* ── client.js __pure drift guard ── */

test('client.js __pure copies behave identically to lib/board-sort.js on the drift fixture', async () => {
  // Minimal React stub: the factory only destructures these at load time.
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
    assert.ok(pure, 'client.js must expose __pure (test surface, see client.js header comment)')

    const fixture = [['w1', [T('nodata', 9), T('B', 1), T('bad', null), T('A', 2), T('C', 3)]]]
    const clone = () => fixture.map(([ws, list]) => [ws, list.map((x) => ({ ...x }))])
    for (const mode of SORT_MODES) {
      const expected = sortGroupedTickets(clone(), mode, usageMap)
      const fromClient = pure.sortGroupedTickets(clone(), mode, usageMap)
      assert.deepEqual(fromClient, expected, `client vs lib drift on ${mode}`)
      assert.deepEqual(expected[0][1].map((x) => x.id),
        mode === 'created-desc' ? ['nodata', 'C', 'A', 'B', 'bad']
        : mode === 'created-asc' ? ['B', 'A', 'C', 'nodata', 'bad']
        : mode === 'usage-desc' ? ['B', 'A', 'C', 'nodata', 'bad']
        : ['A', 'C', 'B', 'nodata', 'bad'])
    }
    // Same literal expectations for the other three primitives (not a tautology vs lib).
    assert.deepEqual(pure.buildUsageMap(null), null)
    assert.deepEqual(pure.buildUsageMap({ tickets: [{ id: 'X', inputTokens: 10, outputTokens: 5, runs: [1] }] }).get('X'), { tokens: 15, calls: 0, runs: 1 })
    assert.equal(pure.normalizeSortMode('bogus'), 'created-desc')
    assert.equal(pure.abbrevTokens(45200), '45.2k')
    assert.deepEqual(pure.SORT_MODES, SORT_MODES)
  } finally {
    delete globalThis.window
  }
})
