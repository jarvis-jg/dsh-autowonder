/**
 * Daily budget gate data (WI-2026-0032).
 *
 * Pure helpers that turn the folded day buckets into the `budget` block of
 * the /summary response ({budget, usedToday, ratio}) plus the top-level
 * `exceeded` flag consumed by the overnight watch loop. Nothing here blocks
 * requests or mutates state — the circuit-breaker decision lives on the
 * watch side; ticket-usage only reports.
 */

export const DEFAULT_DAILY_BUDGET_TOKENS = 2_000_000

/** Local-time `YYYY-MM-DD` key, same convention as the fold.js day buckets. */
export function dayKeyOf(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Resolve `DAILY_BUDGET_TOKENS`. A positive integer is honored; an unset or
 * blank value silently uses the default, and any junk (non-numeric, <=0,
 * non-integer) is ignored with a warn message and falls back to the default.
 *
 * @param {string|number|undefined|null} raw  the env value
 * @param {(msg: string) => void} [warn]     called once per rejected value
 * @returns {{ budget: number, source: 'env'|'default' }}
 */
export function resolveDailyBudget(raw, warn) {
  const text = raw == null ? '' : String(raw).trim()
  if (!text) return { budget: DEFAULT_DAILY_BUDGET_TOKENS, source: 'default' }
  const n = Number(text)
  if (Number.isInteger(n) && n > 0) return { budget: n, source: 'env' }
  warn?.(`DAILY_BUDGET_TOKENS=${String(raw)} 不是正整数，已忽略并使用缺省 ${DEFAULT_DAILY_BUDGET_TOKENS}`)
  return { budget: DEFAULT_DAILY_BUDGET_TOKENS, source: 'default' }
}

/**
 * Sum every session token recorded for `key` across the folded day buckets
 * (ticket + dispatcher + non-ticket/other). A day with no sessions has no
 * bucket and sums to 0.
 */
export function usedTokensToday(days, key = dayKeyOf()) {
  if (!Array.isArray(days)) return 0
  const bucket = days.find((d) => d && d.date === key)
  if (!bucket) return 0
  return (bucket.ticketTokens || 0) + (bucket.dispatcherTokens || 0) + (bucket.otherTokens || 0)
}

/**
 * Budget block of the /summary response. `ratio = usedToday / budget`;
 * the budget is always a positive integer, so there is no divide-by-zero.
 */
export function budgetView(days, budget, now = new Date()) {
  const usedToday = usedTokensToday(days, dayKeyOf(now))
  return { budget, usedToday, ratio: usedToday / budget }
}
