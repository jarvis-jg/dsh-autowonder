/**
 * Daily budget gate data (WI-2026-0032).
 *
 * Pure helpers that turn the folded day buckets into the `budget` block of
 * the /summary response ({budget, usedToday, ratio}) plus the top-level
 * `exceeded` flag consumed by the overnight watch loop. Nothing here blocks
 * requests or mutates state — the circuit-breaker decision lives on the
 * watch side; ticket-usage only reports.
 *
 * WI-2026-0047 adds `budgetBanner`: the render-branch decider for the panel's
 * over-budget warning banner (null inside budget = no banner; an object with
 * the display message once ratio ≥ 1). client.js keeps an inline copy under
 * `__pure` (no relative require in the DSH web module loader) and
 * test/budget-banner.test.js drift-checks the two.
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

/**
 * WI-2026-0047 — banner decision for the usage panel (pure, no DOM).
 *
 * Returns null while today's usage stays inside budget (ratio < 1, junk or
 * missing view → no banner rendered), and a display object once ratio ≥ 1 —
 * the same `>=` edge the `exceeded`/`budgetExceeded` circuit-breaker field
 * uses, so banner and API field can never disagree. Unit note: the plugin's
 * billing datum is the model-reported token (no CNY conversion exists), so
 * the budget threshold is tokens/day and the message says "tokens".
 *
 * @param {{budget?: number, usedToday?: number, ratio?: number}|null|undefined} view
 * @returns {null | {exceeded: true, ratio: number, usedToday: number, budget: number, pct: number|string, message: string}}
 */
export function budgetBanner(view) {
  const ratio = Number(view && view.ratio)
  if (!Number.isFinite(ratio) || ratio < 1) return null
  const usedToday = Number(view.usedToday) || 0
  const budget = Number(view.budget) || 0
  const pct = budget > 0 ? Math.round(ratio * 100) : '∞'
  const fmt = (n) => Number(n).toLocaleString('en-US')
  return {
    exceeded: true,
    ratio,
    usedToday,
    budget,
    pct,
    message: `⚠️ 日预算已超：今日累计 ${fmt(usedToday)} tokens，达阈值 ${fmt(budget)} 的 ${pct}%。已触发熔断（budgetExceeded）——调度员停止开新工单，在途工单照常。`,
  }
}
