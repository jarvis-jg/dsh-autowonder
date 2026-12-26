/**
 * WI-2026-0021 — board sorting primitives (pure, node-testable).
 *
 * Single source of truth for the client board sort: `client.js` (browser-only, loaded by the
 * DSH web module loader which has no relative `require`) carries an inline copy of these
 * functions and exposes them as `__pure` on the plugin definition. test/board-sort.test.js
 * imports THIS module directly AND evaluates the client copy, asserting identical behaviour
 * on a fixed fixture — a drift guard, not just a comment.
 *
 * Contracts (TICKET.md V-a~V-i):
 * - created comparisons use Date.parse ms numbers (V-g), never ISO string comparison.
 * - usage modes: tickets without usage data ALWAYS sink to the bottom, in both directions
 *   (V-d). `usageMap` missing/absent entries count as "no data".
 * - `buildUsageMap` never throws: any unexpected /summary shape returns null (V-c degrade —
 *   the board must never fail to load because usage data is broken; callers treat null as
 *   "usage unavailable", disable the usage sort options and fall back to created-desc).
 * - sorting happens per workspace group (V-e); callers keep their group structure.
 */

/** The four sort modes offered by the board selector; 'created-desc' is the default (V-b). */
export const SORT_MODES = ['created-desc', 'created-asc', 'usage-desc', 'usage-asc']
export const DEFAULT_SORT_MODE = 'created-desc'

/** Validate a stored/chosen mode; anything else (old localStorage junk, typo) → default. */
export function normalizeSortMode(v, fallback = DEFAULT_SORT_MODE) {
  return SORT_MODES.includes(v) ? v : fallback
}

/** Usage value for one ticket from the map built by buildUsageMap; undefined = no data. */
function usageEntry(usageMap, id) {
  return usageMap && typeof usageMap.get === 'function' ? usageMap.get(id) : undefined
}

/**
 * Compare two board rows for `mode`. Returns a Number like Array#sort comparators.
 * Ties return 0 — Array#sort is stable, so board order (id asc) is preserved.
 */
export function compareTickets(a, b, mode, usageMap) {
  if (mode === 'usage-desc' || mode === 'usage-asc') {
    const ua = usageEntry(usageMap, a.id)
    const ub = usageEntry(usageMap, b.id)
    // V-d: no-data tickets sink to the bottom in BOTH usage directions.
    if (!ua && ub) return 1
    if (ua && !ub) return -1
    if (ua && ub) {
      const d = ua.tokens - ub.tokens
      if (d !== 0) return mode === 'usage-desc' ? -d : d
    }
    return 0
  }
  // V-g: createdAt is already Date.parse ms (or null) — numeric compare, never string.
  const ta = Number.isFinite(a && a.createdAt) ? a.createdAt : null
  const tb = Number.isFinite(b && b.createdAt) ? b.createdAt : null
  if (ta === null && tb === null) return 0
  if (ta === null) return 1 // unparseable/missing created sinks last, both directions
  if (tb === null) return -1
  return mode === 'created-asc' ? ta - tb : tb - ta
}

/**
 * Sort each workspace group in place-of-copy (V-e): accepts a Map<workspace, rows[]> or an
 * entries array; returns fresh [[workspace, sortedRows], ...] without mutating the input.
 */
export function sortGroupedTickets(grouped, mode, usageMap) {
  const entries = grouped instanceof Map ? [...grouped.entries()] : Array.isArray(grouped) ? grouped : []
  return entries.map(([ws, list]) => [ws, [...(Array.isArray(list) ? list : [])].sort((x, y) => compareTickets(x, y, mode, usageMap))])
}

/**
 * Map /ticket-usage/summary → Map<ticketId, { tokens, calls, runs }> for the board.
 * `tokens` = inputTokens + outputTokens (V-d 口径). Tickets with zero folded runs have no
 * usage data (V-d: they sink in usage sort and get no badge), so they are left out.
 * NEVER throws (V-c degrade): null/undefined/malformed summary → null, not an error.
 */
export function buildUsageMap(summary) {
  if (!summary || typeof summary !== 'object' || !Array.isArray(summary.tickets)) return null
  const map = new Map()
  for (const t of summary.tickets) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id) continue
    const runs = Array.isArray(t.runs) ? t.runs.length : 0
    if (runs <= 0) continue
    map.set(t.id, {
      tokens: (Number(t.inputTokens) || 0) + (Number(t.outputTokens) || 0),
      calls: Number(t.calls) || 0,
      runs,
    })
  }
  return map
}

const trim1 = (x) => {
  const s = x.toFixed(1)
  return s.endsWith('.0') ? s.slice(0, -2) : s
}

/** Compact token display for the card badge: 123, 12.3k, 4.5M (k/M per the ticket). */
export function abbrevTokens(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return '—'
  const abs = Math.abs(v)
  if (abs >= 1e6) return trim1(v / 1e6) + 'M'
  if (abs >= 1e3) return trim1(v / 1e3) + 'k'
  return String(Math.round(v))
}
