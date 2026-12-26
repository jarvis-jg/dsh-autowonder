/**
 * WI-2026-0021 V-f — ticket-usage panel sorting primitives (pure, node-testable).
 *
 * Single source of truth for the panel's ticket-list sort: `client.js` (browser-only,
 * loaded by the DSH web module loader which has no relative `require`) carries an inline
 * copy exposed as `__pure`; test/sort.test.js drift-checks lib vs client.
 *
 * Semantics: every token key sorts DESCENDING (用量倒序 — the panel's default and the
 * user's expectation); 'id' sorts by ticket id ascending. Array#sort is stable, so ties
 * keep the server's id-asc order.
 */

/** Sort keys offered by the panel selector. 'input' stays the default (pre-0021 behaviour). */
export const SORT_KEYS = ['total', 'input', 'output', 'runs', 'id']
export const DEFAULT_SORT_KEY = 'input'

export function usageTotal(t) {
  return (Number(t && t.inputTokens) || 0) + (Number(t && t.outputTokens) || 0)
}

export function normalizeSortKey(v, fallback = DEFAULT_SORT_KEY) {
  return SORT_KEYS.includes(v) ? v : fallback
}

export function compareTicketUsage(a, b, sortKey) {
  if (sortKey === 'id') return String(a && a.id).localeCompare(String(b && b.id))
  if (sortKey === 'output') return (Number(b && b.outputTokens) || 0) - (Number(a && a.outputTokens) || 0)
  if (sortKey === 'runs') {
    const ra = Array.isArray(a && a.runs) ? a.runs.length : 0
    const rb = Array.isArray(b && b.runs) ? b.runs.length : 0
    return rb - ra
  }
  if (sortKey === 'total') return usageTotal(b) - usageTotal(a)
  return (Number(b && b.inputTokens) || 0) - (Number(a && a.inputTokens) || 0) // default: input desc
}

/** Sort a copy of the ticket rows by `sortKey`; never mutates or throws on junk input. */
export function sortTicketRows(list, sortKey) {
  const src = Array.isArray(list) ? list : []
  return [...src].sort((x, y) => compareTicketUsage(x, y, sortKey))
}
