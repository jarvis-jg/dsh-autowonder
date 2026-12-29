/**
 * WI-2026-0110 — client.js projectGroupsOf（项目按模式分组显示，__pure 纯函数）。
 *
 * 语义（需求方拍板）：组序=modes.json 数组序（DR③）；多绑=多组重复出现；引用不存在/停用模式
 * → 有有效组则组内带 dangling 警示，全失效或空绑定落「未分组」（仅「有绑定但全失效」带警示）。
 * 装载方式同 test/board-lanes.test.js（window 桩 + React stub → plugin.__pure）。
 * Run: node --test test/project-groups.test.js   (from autowonder-bundle/)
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
    assert.ok(pure && typeof pure.projectGroupsOf === 'function', '__pure.projectGroupsOf 在场')
  } finally {
    delete globalThis.window
  }
})

const MODES = [
  { id: 'it', name: 'IT 交付模式', enabled: true },
  { id: 'clinic', name: '口腔科模式', enabled: true },
  { id: 'off', name: '停用模式', enabled: false },
]
const p = (id, modeIds) => ({ id, modeIds })

test('组序=modes 数组序（DR③）；只渲染有项目的组', () => {
  const out = pure.projectGroupsOf(
    [p('b', ['clinic']), p('a', ['it'])],
    [MODES[0], MODES[1]],
  )
  assert.deepEqual(out.groups.map((g) => g.id), ['it', 'clinic'], '组序=数组序而非项目序')
  assert.deepEqual(out.ungrouped, [])
})

test('多绑=多组重复出现；停用组不收（其绑定视为 dangling）', () => {
  const proj = p('multi', ['it', 'clinic', 'off'])
  const out = pure.projectGroupsOf([proj], MODES)
  assert.deepEqual(out.groups.map((g) => g.id), ['it', 'clinic'], 'off 组不出现（停用不收）')
  for (const g of out.groups) {
    assert.equal(g.items.length, 1)
    assert.deepEqual(g.items[0].dangling, ['off'], '组内项目带 dangling 警示面')
  }
  assert.deepEqual(out.ungrouped, [], '有有效组 → 不落未分组')
})

test('空绑定 → 未分组且无警示；绑定全失效 → 未分组且带警示', () => {
  const out = pure.projectGroupsOf(
    [p('none', []), p('ghost', ['ghost-mode']), p('alloff', ['off'])],
    MODES,
  )
  assert.equal(out.groups.length, 0)
  assert.equal(out.ungrouped.length, 3)
  const byId = new Map(out.ungrouped.map((u) => [u.project.id, u]))
  assert.equal(byId.get('none').warn, false, '空绑定=用户没绑，无警示')
  assert.equal(byId.get('ghost').warn, true, '引用不存在 → 警示')
  assert.deepEqual(byId.get('ghost').dangling, ['ghost-mode'])
  assert.equal(byId.get('alloff').warn, true, '引用仅停用 → 警示')
  assert.deepEqual(byId.get('alloff').dangling, ['off'])
})

test('旧数据（缺 modeIds 字段）按空绑定处理 → 未分组无警示（迁移前容忍）', () => {
  const out = pure.projectGroupsOf([{ id: 'legacy' }], MODES)
  assert.equal(out.ungrouped.length, 1)
  assert.equal(out.ungrouped[0].warn, false)
})

test('垃圾输入不炸：null/非数组 → 空组空未分组；无项目模式组不渲染', () => {
  assert.deepEqual(pure.projectGroupsOf(null, undefined), { groups: [], ungrouped: [] })
  assert.deepEqual(pure.projectGroupsOf([null, 42, { noId: 1 }], [null, { id: 'it', name: 'x', enabled: true }]), { groups: [], ungrouped: [] }, 'items 空的模式组被过滤（只渲染有项目的组）')
})
