/**
 * WI-2026-0032 — daily budget gate data for the /summary response.
 *
 * lib/budget.js is the canonical pure implementation; index.js reads
 * DAILY_BUDGET_TOKENS at summary-assembly time and attaches
 * `budget: {budget, usedToday, ratio}` plus top-level `exceeded` to the
 * snapshot. Four contract cases (within / over / default / invalid) plus an
 * end-to-end wiring check through the HTTP handler. Run: npm test
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { DEFAULT_DAILY_BUDGET_TOKENS, dayKeyOf, resolveDailyBudget, usedTokensToday, budgetView } from '../lib/budget.js'
import { apply } from '../index.js'

const NOW = new Date(2026, 11, 27, 10, 30, 0) // local
const TODAY = dayKeyOf(NOW)
const bucket = (date, ticketTokens, dispatcherTokens, otherTokens) => ({ date, ticketTokens, dispatcherTokens, otherTokens })

test('预算内：usedToday 只计今日桶，ratio<1，不超限', () => {
  const days = [bucket('2026-12-26', 900_000, 0, 0), bucket(TODAY, 500_000, 100_000, 50_000)]
  const view = budgetView(days, 1_000_000, NOW)
  assert.equal(view.usedToday, 650_000, '昨日 90 万不计入，今日三桶求和 65 万')
  assert.equal(view.ratio, 0.65)
  assert.ok(view.ratio < 1)
  assert.equal(view.ratio >= 1, false, '值守侧 exceeded 判据为假')
})

test('超限：ratio≥1 → exceeded=true；恰好触线（==）也算超限', () => {
  const over = budgetView([bucket(TODAY, 1_200_000, 500_000, 300_000)], 1_500_000, NOW)
  assert.equal(over.usedToday, 2_000_000)
  assert.ok(over.ratio > 1)
  assert.equal(over.ratio >= 1, true)
  const edge = budgetView([bucket(TODAY, 1_500_000, 0, 0)], 1_500_000, NOW)
  assert.equal(edge.ratio, 1)
  assert.equal(edge.ratio >= 1, true, 'ratio==1 触发熔断数据源（≥ 语义）')
})

test('缺省：未设/空白 → 200 万，不告警', () => {
  for (const raw of [undefined, null, '', '   ']) {
    const warns = []
    const cfg = resolveDailyBudget(raw, (m) => warns.push(m))
    assert.deepEqual(cfg, { budget: DEFAULT_DAILY_BUDGET_TOKENS, source: 'default' })
    assert.deepEqual(warns, [], 'unset/blank 静默用缺省')
  }
})

test('非法配置：非正整数（junk/0/负/小数）→ 忽略用缺省 + warn；正整数生效', () => {
  for (const raw of ['abc', '0', '-5', '2.5', '1e-3']) {
    const warns = []
    const cfg = resolveDailyBudget(raw, (m) => warns.push(m))
    assert.equal(cfg.budget, DEFAULT_DAILY_BUDGET_TOKENS, `${String(raw)} 回退缺省`)
    assert.equal(cfg.source, 'default')
    assert.equal(warns.length, 1, '每次拒绝恰好一条 warn')
    assert.ok(warns[0].includes('DAILY_BUDGET_TOKENS'), 'warn 指明配置名')
  }
  assert.deepEqual(resolveDailyBudget('2500000'), { budget: 2_500_000, source: 'env' })
})

test('usedTokensToday：无今日桶/垃圾输入 → 0', () => {
  assert.equal(usedTokensToday([], TODAY), 0)
  assert.equal(usedTokensToday(undefined), 0)
  assert.equal(usedTokensToday(null, TODAY), 0)
})

test('接线：/summary 响应带 budget 块与顶层 exceeded（env 覆盖生效）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-budget-'))
  const prevEnv = process.env.DAILY_BUDGET_TOKENS
  process.env.DAILY_BUDGET_TOKENS = '12345'
  try {
    let handler = null
    const effects = []
    const ctx = {
      logger: { warn: () => {} },
      effect: (fn) => effects.push(fn),
      webServer: { register: (reg) => { if (reg.path === '/ticket-usage') handler = reg.handler } },
    }
    await apply(ctx, { workspacePath: ws, stateDir: join(ws, 'state') })
    for (const fn of effects) fn()
    assert.equal(typeof handler, 'function', 'summary 路由已注册')
    const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v }, end(b) { this.body = b } }
    await handler({ method: 'GET', url: '/ticket-usage/summary' }, res, { principal: { kind: 'owner' } })
    const data = JSON.parse(res.body)
    assert.equal(res.statusCode, 200)
    assert.deepEqual(data.budget, { budget: 12345, usedToday: 0, ratio: 0 }, '临时工作区无会话日志 → 今日用量 0')
    assert.equal(data.exceeded, false)
  } finally {
    if (prevEnv === undefined) delete process.env.DAILY_BUDGET_TOKENS
    else process.env.DAILY_BUDGET_TOKENS = prevEnv
    await rm(ws, { recursive: true, force: true })
  }
})
