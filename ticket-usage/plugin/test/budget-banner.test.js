/**
 * WI-2026-0047 — over-budget warning banner + circuit-breaker field.
 *
 * 1. lib/budget.js `budgetBanner` unit tests (canonical render-branch decider:
 *    null inside budget → no banner; object with message once ratio ≥ 1).
 * 2. client.js `__pure` drift guard: the DSH web module loader has no relative
 *    `require`, so the banner copy is inline; assert identical behaviour.
 * 3. HTTP wiring: /summary exposes top-level `budgetExceeded` (boolean, same
 *    `>=` edge as the 0032 `exceeded` field the dispatcher SKILL reads).
 *
 * Run: npm test   (from ticket-usage/plugin/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { budgetBanner, budgetView, dayKeyOf } from '../lib/budget.js'
import { apply } from '../index.js'

const NOW = new Date(2026, 11, 27, 10, 30, 0) // local
const TODAY = dayKeyOf(NOW)
const bucket = (date, ticketTokens, dispatcherTokens, otherTokens) => ({ date, ticketTokens, dispatcherTokens, otherTokens })

/* ── 1. banner render branch (canonical lib copy) ── */

test('阈值内：ratio<1 → null（不渲染横幅）', () => {
  const view = budgetView([bucket(TODAY, 400_000, 100_000, 50_000)], 2_000_000, NOW)
  assert.equal(view.ratio, 0.275)
  assert.equal(budgetBanner(view), null, 'ratio<1 无横幅')
})

test('junk/缺失 view → null（不渲染横幅）', () => {
  for (const v of [null, undefined, {}, { ratio: 'abc' }, { ratio: NaN }, { ratio: 0.9 }, 'x', 42]) {
    assert.equal(budgetBanner(v), null, `${JSON.stringify(v) ?? String(v)} 不渲染`)
  }
})

test('超限：ratio>1 → 横幅对象，message 指明熔断与调度员停止开新工单', () => {
  const view = budgetView([bucket(TODAY, 1_200_000, 500_000, 300_000)], 1_500_000, NOW)
  const banner = budgetBanner(view)
  assert.ok(banner, '超限渲染横幅')
  assert.equal(banner.exceeded, true)
  assert.equal(banner.usedToday, 2_000_000)
  assert.equal(banner.budget, 1_500_000)
  assert.equal(banner.pct, 133)
  assert.ok(banner.message.includes('日预算已超'), 'message 标明超预算')
  assert.ok(banner.message.includes('budgetExceeded'), 'message 指明熔断字段')
  assert.ok(banner.message.includes('停止开新工单'), 'message 指明调度员动作')
  assert.ok(banner.message.includes('tokens'), '口径如实为 token（无人民币换算）')
})

test('恰好触线：ratio==1 → 渲染横幅（≥ 语义，与 exceeded/budgetExceeded 判据一致）', () => {
  const edge = budgetView([bucket(TODAY, 1_500_000, 0, 0)], 1_500_000, NOW)
  assert.equal(edge.ratio, 1)
  const banner = budgetBanner(edge)
  assert.ok(banner, 'ratio==1 也渲染横幅')
  assert.equal(banner.pct, 100)
})

/* ── 2. client.js __pure drift guard ── */

test('client.js __pure budgetBanner 副本与 lib 行为一致（drift fixture：内/外/边界/junk）', async () => {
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
    assert.ok(typeof pure.budgetBanner === 'function', 'client.js must expose __pure.budgetBanner')

    const inside = { budget: 2_000_000, usedToday: 550_000, ratio: 0.275 }
    const edge = { budget: 1_500_000, usedToday: 1_500_000, ratio: 1 }
    const over = { budget: 1_500_000, usedToday: 2_000_000, ratio: 4 / 3 }
    for (const [name, view] of [['inside', inside], ['edge', edge], ['over', over]]) {
      assert.deepEqual(pure.budgetBanner(view), budgetBanner(view), `client vs lib drift on ${name}`)
    }
    assert.equal(pure.budgetBanner(null), null)
    assert.equal(pure.budgetBanner({ ratio: 0.9 }), null)
    assert.equal(pure.budgetBanner(inside), null, '阈值内两份副本都无横幅')
    assert.ok(budgetBanner(over), '超限两份副本都渲染')
  } finally {
    delete globalThis.window
  }
})

/* ── 3. HTTP wiring: budgetExceeded on /summary ── */

test('接线：/summary 顶层带 budgetExceeded 布尔，与 exceeded 等值（熔断信号真实字段）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-budget-0047-'))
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
    assert.equal(typeof handler, 'function')
    const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v }, end(b) { this.body = b } }
    await handler({ method: 'GET', url: '/ticket-usage/summary' }, res, { principal: { kind: 'owner' } })
    const data = JSON.parse(res.body)
    assert.equal(res.statusCode, 200)
    assert.equal(typeof data.budgetExceeded, 'boolean', 'budgetExceeded 必须是布尔熔断字段')
    assert.equal(data.budgetExceeded, data.exceeded, '与 0032 exceeded 同判据（ratio >= 1）')
    assert.equal(data.budgetExceeded, false, '空工作区 0 用量 → 未熔断')
    // 真超限的判定路径由纯函数测试锁定：budgetView(...).ratio >= 1 是
    // exceeded / budgetExceeded / budgetBanner 三者共用的同一边界表达式。
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})
