/**
 * WI-2026-0021 V-f — ticket-usage panel ticket-list sorting.
 *
 * 1. lib/sort.js unit tests (canonical implementation).
 * 2. client.js `__pure` drift guard: the DSH web module loader has no relative `require`,
 *    so the browser copy is inline. The test loads client.js with a stubbed
 *    window.__ModuleLoader__ and a minimal React stub and asserts identical behaviour.
 *
 * Locked contract (TICKET.md AC 4): the panel's ticket list is usage-sorted DESCENDING
 * ('input' default = 用量倒序; 'total'/'output'/'runs' also descending; 'id' ascending).
 * Run: npm test   (from ticket-usage/plugin/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { SORT_KEYS, DEFAULT_SORT_KEY, normalizeSortKey, usageTotal, compareTicketUsage, sortTicketRows } from '../lib/sort.js'

const T = (id, input, output, runs) => ({ id, inputTokens: input, outputTokens: output, runs: Array.from({ length: runs || 0 }, () => ({})) })

/** Mixed fixture: input order ≠ any output order, with a 30k/40k tie between B and D. */
const FIXTURE = [T('A', 10_000, 2_000, 1), T('B', 30_000, 5_000, 3), T('C', 5_000, 1_000, 0), T('D', 40_000, 5_000, 2), T('E', 30_000, 9_000, 1)]

test('default sort key is input (用量倒序), key set covers the selector', () => {
  assert.equal(DEFAULT_SORT_KEY, 'input')
  assert.deepEqual(SORT_KEYS, ['total', 'input', 'output', 'runs', 'id'])
})

test('normalizeSortKey: valid passthrough, junk → default, custom fallback', () => {
  assert.equal(normalizeSortKey('total'), 'total')
  assert.equal(normalizeSortKey('bogus'), 'input')
  assert.equal(normalizeSortKey(undefined, 'id'), 'id')
})

test('usageTotal = inputTokens + outputTokens (junk-safe)', () => {
  assert.equal(usageTotal(T('x', 1200, 300)), 1500)
  assert.equal(usageTotal(null), 0)
  assert.equal(usageTotal({}), 0)
})

test('input sort (default) is descending by inputTokens; tie B/E keeps stable input order', () => {
  const out = sortTicketRows(FIXTURE, 'input')
  assert.deepEqual(out.map((t) => t.id), ['D', 'B', 'E', 'A', 'C'])
  assert.deepEqual(sortTicketRows(FIXTURE, undefined).map((t) => t.id), ['D', 'B', 'E', 'A', 'C'], 'undefined key → default')
})

test('V-f contract: 用量倒序 holds for total and output too; runs descending; id ascending', () => {
  assert.deepEqual(sortTicketRows(FIXTURE, 'total').map((t) => t.id), ['D', 'E', 'B', 'A', 'C']) // totals: D45k E39k B35k A12k C6k
  assert.deepEqual(sortTicketRows(FIXTURE, 'output').map((t) => t.id), ['E', 'B', 'D', 'A', 'C'])
  assert.deepEqual(sortTicketRows(FIXTURE, 'runs').map((t) => t.id), ['B', 'D', 'A', 'E', 'C'])
  assert.deepEqual(sortTicketRows(FIXTURE, 'id').map((t) => t.id), ['A', 'B', 'C', 'D', 'E'])
})

test('sortTicketRows never mutates the input and tolerates junk', () => {
  const before = JSON.stringify(FIXTURE)
  sortTicketRows(FIXTURE, 'total')
  assert.equal(JSON.stringify(FIXTURE), before, 'input untouched')
  assert.deepEqual(sortTicketRows(null, 'input'), [])
  assert.deepEqual(sortTicketRows('x', 'input'), [])
})

test('default order equals the pre-0021 inline comparator (regression lock)', () => {
  const legacy = [...FIXTURE].sort((a, b) => b.inputTokens - a.inputTokens)
  assert.deepEqual(sortTicketRows(FIXTURE, 'input'), legacy)
})

/* ── client.js __pure drift guard ── */

test('client.js __pure copies behave identically to lib/sort.js on the drift fixture', async () => {
  const reactStub = {
    createElement: (...a) => ({ __el: a }),
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useRef: () => ({ current: true }),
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

    const clone = () => FIXTURE.map((t) => ({ ...t }))
    for (const key of SORT_KEYS) {
      const expected = sortTicketRows(clone(), key)
      const fromClient = pure.sortTicketRows(clone(), key)
      assert.deepEqual(fromClient, expected, `client vs lib drift on sortKey=${key}`)
      assert.deepEqual(fromClient.map((t) => t.id),
        key === 'total' ? ['D', 'E', 'B', 'A', 'C']
        : key === 'input' ? ['D', 'B', 'E', 'A', 'C']
        : key === 'output' ? ['E', 'B', 'D', 'A', 'C']
        : key === 'runs' ? ['B', 'D', 'A', 'E', 'C']
        : ['A', 'B', 'C', 'D', 'E'])
    }
    assert.equal(pure.usageTotal({ inputTokens: 7, outputTokens: 3 }), 10)
    assert.equal(pure.normalizeSortKey('bogus'), 'input')
    assert.deepEqual(pure.SORT_KEYS, SORT_KEYS)
    assert.equal(pure.DEFAULT_SORT_KEY, 'input')
  } finally {
    delete globalThis.window
  }
})
