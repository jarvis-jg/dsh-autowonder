/**
 * WI-2026-0067（T-8）— 前端守卫纯函数测试面（board-lanes 同款 client.js __pure 加载器）。
 *
 * 锁两件事（契约 §6，design.md §2.1）：
 * 1. 页签收敛 5→3（ADR-0004 D3/A-④）：TABS = {工单, 待办池, 经验}——projects/modes 面板整体
 *    迁入配置页分区①；normalizeTab 白名单自动缩窄，localStorage `aw.tab` 残留 projects/modes
 *    回退 tickets（守卫语义 0065 已存在，本票收敛后回归锁定——不白屏）。
 * 2. 排序读侧优先级（DR-6 单真源）：config 命中（dim+dir 双合法合并值）→ 覆盖本地；无 config
 *    → localStorage `aw.sortMode` 兜底 → 默认 id-desc。sortPrefFromConfig/resolveSortPref 为
 *    新增 __pure 原语，BoardPage 初始化接线用（T-12）。
 * Run: node --test test/board-tabs.test.js   (from autowonder-bundle/)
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

test('TABS 收敛 5→3（ADR-0004 D3/A-④）：工单/待办池/经验，projects/modes 迁入配置页分区①', () => {
  assert.deepEqual(pure.TAB_IDS, ['tickets', 'backlog', 'lessons'])
  assert.ok(pure.TABS.every((x) => !['projects', 'modes'].includes(x.id)), 'TABS 数组无 projects/modes')
  assert.ok(pure.TABS.find((x) => x.id === 'backlog' && x.row === 'autowonder-backlog'), 'backlog 仍随行（row 感知不变）')
})

test('normalizeTab 白名单守卫：localStorage aw.tab 残留 projects/modes/垃圾值 → 回退 tickets（不白屏）', () => {
  assert.equal(pure.normalizeTab('projects'), 'tickets', '残留 projects（0065 前页签）→ tickets')
  assert.equal(pure.normalizeTab('modes'), 'tickets', '残留 modes（0065 前页签）→ tickets')
  assert.equal(pure.normalizeTab('junk'), 'tickets')
  assert.equal(pure.normalizeTab(undefined), 'tickets')
  assert.equal(pure.normalizeTab('tickets'), 'tickets')
  assert.equal(pure.normalizeTab('backlog'), 'backlog')
  assert.equal(pure.normalizeTab('lessons'), 'lessons')
})

test('sortPrefFromConfig：config sort {dim,dir} → 合并值；残缺/垃圾 → null（不覆盖本地）', () => {
  assert.equal(pure.sortPrefFromConfig({ dim: 'usage', dir: 'asc' }), 'usage-asc')
  assert.equal(pure.sortPrefFromConfig({ dim: 'id', dir: 'desc' }), 'id-desc')
  assert.equal(pure.sortPrefFromConfig({ dim: 'usage' }), null, '缺 dir 不命中')
  assert.equal(pure.sortPrefFromConfig({ dim: 'created', dir: 'desc' }), null, '白名单外维度不命中')
  assert.equal(pure.sortPrefFromConfig(null), null)
  assert.equal(pure.sortPrefFromConfig('usage-asc'), null, '非对象形态不命中')
})

test('resolveSortPref：config 命中即覆盖本地（DR-6 单真源）；无 config → localStorage 兜底 → 默认 id-desc', () => {
  assert.equal(pure.resolveSortPref({ dim: 'usage', dir: 'asc' }, 'id-desc'), 'usage-asc', 'config 命中覆盖本地')
  assert.equal(pure.resolveSortPref(null, 'usage-asc'), 'usage-asc', '无 config → localStorage 兜底')
  assert.equal(pure.resolveSortPref(null, 'created-desc'), 'id-desc', '垃圾 localStorage → 默认')
  assert.equal(pure.resolveSortPref(null, undefined), 'id-desc', '无 config 无本地 → 默认')
  assert.equal(pure.resolveSortPref({ dim: 'x', dir: 'desc' }, 'usage-asc'), 'usage-asc', '垃圾 config 等价无值 → 本地兜底')
})
