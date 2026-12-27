/**
 * WI-2026-0072（0062-B）— 用量页重设计：渲染逻辑纯函数测试面（node --test，无 React 运行时）。
 *
 * client.js `__pure` 本票新增：
 *   uiState        五态机（loading/error/empty/degraded/ok）——AC-10 降级无错误条的状态真源
 *   csvState       导出按钮三态（idle/busy/disabled）——降级/空数据禁用
 *   trendBars      趋势单系列（DR-2 数据面适配：days[] 无按日出入拆分，不照抄原型双系列）
 *   roleLadder     岗位阶梯（DR-2：真实 ROLE_ORDER 6 岗位；d1–d6 令牌阶梯槽位）
 *   visibleTickets 隐藏零用量开关（AC-9）
 *   statusKind     状态徽章分类（含 blocked→error 徽章，原型 st-blocked 定稿视觉）
 *   kpiFacts       KPI 卡四卡数值（独立可推导的纯计算）
 *   DICT_ZH/EN     locale 字典结构守卫（§10-B：键集一致、en 无中文残留）
 *
 * 排序/fold 原语归 sort.test.js / fold.test.js（本票零改动，AC-13 零回归基线）。
 * Run: npm test   (from ticket-usage/plugin/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

const reactStub = {
  createElement: (...a) => ({ __el: a }),
  useState: () => [undefined, () => {}],
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useRef: () => ({ current: null }),
  useCallback: (fn) => fn,
}

let pure = null

test('setup: client.js loads and exposes the extended __pure surface', async () => {
  let captured = null
  globalThis.window = { __ModuleLoader__: { load: (def) => { captured = def } } }
  try {
    await import('../client.js')
    assert.ok(captured, 'client.js called __ModuleLoader__.load')
    const plugin = captured.factory((id) => { if (id === 'react') return reactStub; throw new Error(`stub require: ${id}`) })
    pure = plugin.__pure
    assert.ok(pure, 'client.js must expose __pure (test surface)')
    for (const fn of ['uiState', 'csvState', 'trendBars', 'roleLadder', 'roleLadderClass', 'visibleTickets', 'statusKind', 'kpiFacts']) {
      assert.equal(typeof pure[fn], 'function', `__pure.${fn} must be a function`)
    }
    assert.ok(pure.DICT_ZH && pure.DICT_EN, '__pure must expose DICT_ZH/DICT_EN for the locale guard')
  } finally {
    delete globalThis.window
  }
})

test('uiState: five states map with loading > error > empty > degraded > ok priority', () => {
  const T = (id) => ({ id, runs: [{}, {}] })
  assert.equal(pure.uiState({ loading: true, error: null, data: null }), 'loading')
  assert.equal(pure.uiState({ loading: true, error: 'x', data: null }), 'loading', 'first load in flight wins')
  assert.equal(pure.uiState({ loading: false, error: 'boom', data: null }), 'error')
  assert.equal(pure.uiState({ loading: false, error: null, data: { tickets: [] } }), 'empty')
  assert.equal(pure.uiState({ loading: false, error: null, data: { tickets: [T('A')] } }), 'ok')
  assert.equal(pure.uiState({ loading: false, error: 'refresh failed', data: { tickets: [T('A')] } }), 'degraded', 'error + cached data = quiet degraded, no error banner')
  assert.equal(pure.uiState({}), 'empty', 'no signal at all degrades to empty, never a crash')
})

test('csvState: idle / busy / disabled (no data, empty data, degraded) three-state button', () => {
  const data = { tickets: [{ id: 'A', runs: [{}] }] }
  assert.equal(pure.csvState({ data, busy: false }), 'idle')
  assert.equal(pure.csvState({ data, busy: true }), 'busy')
  assert.equal(pure.csvState({ data: null, busy: false }), 'disabled', 'nothing to export')
  assert.equal(pure.csvState({ data: { tickets: [] }, busy: false }), 'disabled')
  assert.equal(pure.csvState({ data, busy: false, error: 'rebuilding' }), 'disabled', 'degraded disables export (prototype: CSV 禁用)')
  assert.equal(pure.csvState({ data, busy: true, error: 'rebuilding' }), 'disabled', 'degraded wins over busy')
})

test('trendBars: single series over ticketTokens, 14-day window, pct scaled to max with 2% floor', () => {
  const mk = (date, ticketTokens, dispatcherTokens = 0, otherTokens = 0) => ({ date, ticketTokens, dispatcherTokens, otherTokens })
  // 独立推导：max=300 → 100/300 = 33.33%，0 → 2% 地板；300 → 100%。
  const days = [
    mk('2026-12-14', 100, 40, 10),
    mk('2026-12-15', 0),
    mk('2026-12-16', 300, 5, 5),
  ]
  const out = pure.trendBars(days)
  assert.equal(out.bars.length, 3)
  assert.equal(out.max, 300)
  assert.deepEqual(out.bars.map((b) => b.date), ['2026-12-14', '2026-12-15', '2026-12-16'])
  assert.equal(out.bars[2].pct, 100)
  assert.ok(Math.abs(out.bars[0].pct - 100 / 3) < 0.01, '100/300 ≈ 33.33%')
  assert.equal(out.bars[1].pct, 2, 'zero day keeps the 2% floor (零回归：沿用现状 Math.max(pct,2))')
  assert.equal(out.bars[0].tokens, 100)
  assert.equal(out.bars[0].dispatcherTokens, 40)
  assert.equal(out.bars[0].otherTokens, 10)
  // 单系列证据：bar 上不存在 in/out 拆分字段（days[] 数据面本来就没有）。
  for (const k of ['inputTokens', 'outputTokens', 'input', 'output', 'segIn', 'segOut']) {
    assert.ok(!(k in out.bars[0]), `bar must not carry fabricated in/out split field: ${k}`)
  }
  // 16 天窗口 → 只显示最后 14 天。
  const long = Array.from({ length: 16 }, (_, i) => mk(`2026-12-${String(10 + i).padStart(2, '0')}`, i + 1))
  const win = pure.trendBars(long)
  assert.equal(win.bars.length, 14)
  assert.deepEqual(win.bars[0].date, '2026-12-12')
  // junk 安全。
  assert.deepEqual(pure.trendBars(null).bars, [])
  assert.deepEqual(pure.trendBars('x').bars, [])
  assert.deepEqual(pure.trendBars([]).bars, [])
})

test('roleLadder: real ROLE_ORDER 6 roles, zero-token roles stay in legend but out of the bar', () => {
  const roles = { pm: { inputTokens: 300 }, dev: { inputTokens: 200 }, reviewer: { inputTokens: 0 } }
  const out = pure.roleLadder(roles)
  // 顺序 = ROLE_ORDER 真值序：pm → dev → reviewer（qa/release/direct 未出现）。
  assert.deepEqual(out.items.map((i) => i.role), ['pm', 'dev', 'reviewer'])
  // 独立推导：300/500 = 60%，200/500 = 40%。
  assert.equal(out.items[0].pct, 60)
  assert.equal(out.items[1].pct, 40)
  assert.equal(out.items[2].pct, 0)
  assert.equal(out.items[0].tokens, 300)
  // 柱条段只收 tokens>0 的岗位（现状 RoleBar 过滤语义，零回归）。
  assert.deepEqual(out.barSegs, [['pm', 300], ['dev', 200]])
  assert.deepEqual(pure.roleLadder(null), { items: [], barSegs: [] })
  assert.deepEqual(pure.roleLadder({}), { items: [], barSegs: [] })
  const junk = pure.roleLadder({ qa: 'oops' })
  assert.deepEqual(junk.items.map((i) => i.role), ['qa'], 'truthy role entry survives junk-safe token read')
  assert.deepEqual(junk.barSegs, [])
})

test('roleLadderClass: ladder slot follows ROLE_ORDER position (d1–d6), unknown role → empty', () => {
  assert.equal(pure.roleLadderClass('pm'), 'tu-d1')
  assert.equal(pure.roleLadderClass('dev'), 'tu-d2')
  assert.equal(pure.roleLadderClass('reviewer'), 'tu-d3')
  assert.equal(pure.roleLadderClass('qa'), 'tu-d4')
  assert.equal(pure.roleLadderClass('release'), 'tu-d5')
  assert.equal(pure.roleLadderClass('direct'), 'tu-d6')
  assert.equal(pure.roleLadderClass('other'), '', 'fold.js 第 7 值 other（调度员会话）无阶梯槽位，仅棒次行文案兜底')
  assert.equal(pure.roleLadderClass('unknown'), '', 'unknown role has no ladder slot')
  assert.deepEqual(pure.ROLE_ORDER, ['pm', 'dev', 'reviewer', 'qa', 'release', 'direct'], 'DR-2: 真实 6 岗位，不是原型的 7 岗位')
})

test('visibleTickets: hideZero filters runs>0, keeps order, never mutates', () => {
  const list = [{ id: 'A', runs: [{}] }, { id: 'B', runs: [] }, { id: 'C', runs: [{}, {}] }]
  const before = JSON.stringify(list)
  assert.deepEqual(pure.visibleTickets(list, true).map((t) => t.id), ['A', 'C'])
  assert.deepEqual(pure.visibleTickets(list, false).map((t) => t.id), ['A', 'B', 'C'])
  assert.equal(JSON.stringify(list), before, 'input untouched')
  assert.deepEqual(pure.visibleTickets(null, true), [])
  assert.deepEqual(pure.visibleTickets('x', false), [])
})

test('statusKind: done / active / blocked(定稿 st-blocked) / muted 语义分类', () => {
  assert.equal(pure.statusKind('done'), 'done')
  assert.equal(pure.statusKind('DONE'), 'done', 'case-insensitive (现状语义)')
  for (const s of ['intake', 'clarifying', 'planning', 'implementing', 'reviewing', 'testing', 'releasing']) {
    assert.equal(pure.statusKind(s), 'active', s)
  }
  assert.equal(pure.statusKind('blocked'), 'blocked', '真实状态 blocked 映射 error 徽章（原型 st-blocked）')
  assert.equal(pure.statusKind('cancelled'), '', 'cancelled/unknown → 无特殊徽章')
  assert.equal(pure.statusKind('junk'), '')
  assert.equal(pure.statusKind(null), '')
})

test('kpiFacts: totals, ticket count, today row and dispatcher pct are independently derivable', () => {
  const data = {
    summary: { ticketInputTokens: 1200, ticketOutputTokens: 800, dispatcherTokens: 200, ticketSessions: 9, ticketCalls: 41 },
    tickets: [{ id: 'A', runs: [{}, {}] }, { id: 'B', runs: [] }],
    days: [{ date: '2026-12-27', ticketTokens: 500, ticketCalls: 3 }],
  }
  const now = new Date(2026, 11, 27, 13, 40) // 本地时区 2026-12-27
  const f = pure.kpiFacts(data, now)
  assert.equal(f.totalTicketTokens, 2000, '1200 + 800')
  assert.equal(f.ticketCount, 1, 'only tickets with runs count')
  assert.equal(f.todayRow?.ticketTokens, 500)
  assert.equal(f.dispatcherPct, 10, 'round(200/2000*100) = 10%')
  assert.equal(f.summary, data.summary)

  const noToday = pure.kpiFacts({ ...data, days: [] }, now)
  assert.equal(noToday.todayRow, undefined)
  const zero = pure.kpiFacts({ summary: {}, tickets: [], days: [] }, now)
  assert.equal(zero.totalTicketTokens, 0)
  assert.equal(zero.dispatcherPct, null, 'no denominator → null (现状显示 — 的语义)')
})

test('locale dicts: zh/en key sets identical, values non-empty, en free of CJK', () => {
  const zh = pure.DICT_ZH
  const en = pure.DICT_EN
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort(), 'zh/en key sets must match exactly')
  for (const [k, v] of Object.entries(zh)) {
    assert.equal(typeof v, 'string', `zh ${k} must be a string`)
    assert.ok(v.length > 0, `zh ${k} must be non-empty`)
  }
  for (const [k, v] of Object.entries(en)) {
    assert.equal(typeof v, 'string', `en ${k} must be a string`)
    assert.ok(v.length > 0, `en ${k} must be non-empty`)
    assert.ok(!/[\u3400-\u9fff]/.test(v), `en ${k} must not contain CJK: ${v}`)
  }
  // §10-B 清单抽样：主要前缀组必须存在。
  const required = [
    'page.title', 'page.subtitle', 'page.export', 'page.exporting', 'page.exportDisabled', 'page.refresh', 'page.retry',
    'badge.builtAt', 'badge.sourceOk', 'badge.sourceStale', 'badge.refreshFailed',
    'sort.label', 'sort.total', 'sort.input', 'sort.output', 'sort.runs', 'sort.id',
    'filter.hideZero',
    'kpi.totalToken', 'kpi.totalSub', 'kpi.today', 'kpi.todaySub', 'kpi.todayNone', 'kpi.io', 'kpi.ioSub', 'kpi.dispatcher', 'kpi.dispatcherSub',
    'trend.title', 'trend.hint', 'trend.empty', 'trend.note', 'trend.day',
    'detail.title', 'detail.count', 'detail.hint', 'detail.legend',
    'detail.th.ticket', 'detail.th.size', 'detail.th.status', 'detail.th.runs', 'detail.th.input', 'detail.th.output', 'detail.th.roles', 'detail.th.calls',
    'runs.head.time', 'runs.head.role', 'runs.head.label', 'runs.head.input', 'runs.head.output', 'runs.head.calls',
    'role.pm', 'role.dev', 'role.reviewer', 'role.qa', 'role.release', 'role.direct', 'role.other',
    'nonticket.title', 'nonticket.dispatcher', 'nonticket.other', 'nonticket.otherSub', 'nonticket.note',
    'foot.source', 'foot.built',
    'state.loading', 'state.error', 'state.empty', 'state.emptySub',
    'glance.title', 'glance.open', 'glance.today',
  ]
  for (const k of required) {
    assert.ok(k in zh, `DICT_ZH missing required key: ${k}`)
    assert.ok(k in en, `DICT_EN missing required key: ${k}`)
  }
})
