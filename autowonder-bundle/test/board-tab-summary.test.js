/**
 * WI-2026-0073 — non-ticket tab summary lines + ticket-only board badges (pure surface).
 *
 * 0062 验收反馈第一轮四修复中的两处可纯函数化逻辑：
 * - projectSummaryOf(projects) / modesSummaryOf(modes)：项目页与模式页轻量汇总行的计数
 *   口径（project complete = install/build/test/start/health 五命令全配，与卡片 cmds x/5
 *   展示一致；mode builtin 判定沿用 builtin===true 旗标语义，0057 先例）。
 * - ticketOnlyBadges(tab)：全局并发徽章 + 规范缺口徽章只在工单页签渲染（AC3 徽章收编）——
 *   连接态 quiet 徽章不属于本判定（0062 契约：quiet ⇔ SSE 断开，全页签语义）。
 *
 * Loading client.js mirrors test/board-lanes.test.js: stubbed window.__ModuleLoader__
 * + minimal React stub, then grab plugin.__pure.
 * Run: node --test test/board-tab-summary.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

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

test('projectSummaryOf: total + complete（五命令全配口径，与卡片 cmds x/5 一致）', () => {
  const full = { id: 'a', preview: { port: 0, install: 'npm i', build: 'npm run build', test: 'npm t', start: 'npm start', health: 'http://localhost:{port}' } }
  const partial = { id: 'b', preview: { port: 0, install: 'npm i', build: '', test: 'npm t', start: '', health: '' } }
  const out = pure.projectSummaryOf([full, partial])
  assert.deepEqual(out, { total: 2, complete: 1 })
  // 无 preview 字段的项目计入 total、不计入 complete
  const bare = pure.projectSummaryOf([{ id: 'c' }, full])
  assert.deepEqual(bare, { total: 2, complete: 1 })
})

test('projectSummaryOf: 空数组/垃圾输入退化 { total:0, complete:0 }，永不抛', () => {
  assert.deepEqual(pure.projectSummaryOf([]), { total: 0, complete: 0 })
  for (const bad of [undefined, null, 'x', 42, {}]) {
    assert.deepEqual(pure.projectSummaryOf(bad), { total: 0, complete: 0 }, `junk ${JSON.stringify(bad)} → zero summary`)
  }
  // 列表内的 null/非对象条目被忽略
  assert.deepEqual(pure.projectSummaryOf([null, 'x', { id: 'd' }]), { total: 1, complete: 0 })
})

test('modesSummaryOf: builtin 旗标拆分（builtin===true 为内置，其余为自定义）', () => {
  const modes = [
    { id: 'it', builtin: true },
    { id: 'standard-ui', builtin: true },
    { id: 'dental', builtin: false },
    { id: 'clinic' }, // 无旗标 = 自定义（0057 语义：只有 builtin===true 才是内置）
  ]
  assert.deepEqual(pure.modesSummaryOf(modes), { total: 4, builtin: 2, custom: 2 })
})

test('modesSummaryOf: 空数组/垃圾输入退化 { total:0, builtin:0, custom:0 }，永不抛', () => {
  assert.deepEqual(pure.modesSummaryOf([]), { total: 0, builtin: 0, custom: 0 })
  for (const bad of [undefined, null, 'x', 42]) {
    assert.deepEqual(pure.modesSummaryOf(bad), { total: 0, builtin: 0, custom: 0 })
  }
  assert.deepEqual(pure.modesSummaryOf([null, 42, { id: 'x', builtin: true }]), { total: 1, builtin: 1, custom: 0 })
})

test('ticketOnlyBadges: 并发/规范缺口徽章仅工单页签（AC3 徽章收编）', () => {
  assert.equal(pure.ticketOnlyBadges('tickets'), true)
  for (const other of ['projects', 'modes', 'backlog', 'lessons']) {
    assert.equal(pure.ticketOnlyBadges(other), false, `${other} tab must hide global conc/gap badges`)
  }
  // 垃圾值（不可能出现在 activeTab 双守卫之后，防御性回 false）
  for (const junk of [undefined, null, '', 'TICKETS', 42]) {
    assert.equal(pure.ticketOnlyBadges(junk), false)
  }
})
