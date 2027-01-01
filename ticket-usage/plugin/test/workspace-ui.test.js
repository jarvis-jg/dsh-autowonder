/**
 * WI-2026-0101 — 用量页工作区维度：client.js __pure 新增纯函数 + 前端/宿主接线结构断言。
 *
 * AC3（前端在场）：明细表多工作区时出现「工作区」列（workspaceDim 门控 + 表头/单元格接线），
 *   脚注多区显示工作区数（foot.workspaces）；单工作区 UI 不变（AC2）。
 * AC4（版本 bump）：ticket-usage 插件自身清单 minor bump（0.3.0 → 0.4.0）。
 * AC1/AC5（宿主接线）：index.js 机会式读 workspaceRegistry（与 board-all 同源）、
 *   resolveWorkspaceList 解析清单、aggregateAll 聚合、export.csv 走 ticketsCsv。
 * Run: npm test   (from ticket-usage/plugin/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

const reactStub = {
  createElement: (...a) => ({ __el: a }),
  useState: () => [undefined, () => {}],
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useRef: () => ({ current: null }),
  useCallback: (fn) => fn,
}

let pure = null

test('setup: client.js exposes the WI-2026-0101 workspace __pure surface', async () => {
  let captured = null
  globalThis.window = { __ModuleLoader__: { load: (def) => { captured = def } } }
  try {
    await import('../client.js')
    const plugin = captured.factory((id) => { if (id === 'react') return reactStub; throw new Error(`stub require: ${id}`) })
    pure = plugin.__pure
    assert.equal(typeof pure.workspaceDim, 'function', '__pure.workspaceDim 在场（多区门控）')
    assert.equal(typeof pure.workspaceCell, 'function', '__pure.workspaceCell 在场（单元格取值）')
  } finally {
    delete globalThis.window
  }
})

test('workspaceDim: 仅 workspaces.length > 1 为真——多区才加列，单区/旧快照 UI 不变（AC2）', () => {
  assert.equal(pure.workspaceDim(null), false)
  assert.equal(pure.workspaceDim({}), false)
  assert.equal(pure.workspaceDim({ tickets: [{ id: 'A', runs: [{}] }] }), false, '旧单区快照（无 workspaces 字段）不加列')
  assert.equal(pure.workspaceDim({ workspaces: [] }), false)
  assert.equal(pure.workspaceDim({ workspaces: [{ path: '/a' }] }), false, '单工作区 → 不加列')
  assert.equal(pure.workspaceDim({ workspaces: [{ path: '/a' }, { path: '/b' }] }), true, '多工作区 → 加列')
  assert.equal(pure.workspaceDim({ workspaces: 'junk' }), false)
})

test('workspaceCell: 取 workspace 标题，junk 安全返回空串', () => {
  assert.equal(pure.workspaceCell({ workspace: '主工作区' }), '主工作区')
  assert.equal(pure.workspaceCell({}), '')
  assert.equal(pure.workspaceCell(null), '')
  assert.equal(pure.workspaceCell({ workspace: 42 }), '42')
})

test('locale 字典新增工作区键：zh/en 键集一致（既有守卫不破）、en 无 CJK', () => {
  for (const k of ['detail.th.workspace', 'foot.workspaces']) {
    assert.ok(k in pure.DICT_ZH, `DICT_ZH 缺 ${k}`)
    assert.ok(k in pure.DICT_EN, `DICT_EN 缺 ${k}`)
    assert.ok(pure.DICT_ZH[k].length > 0 && pure.DICT_EN[k].length > 0)
    assert.ok(!/[\u3400-\u9fff]/.test(pure.DICT_EN[k]), `en ${k} 不得含中文`)
  }
  assert.deepEqual(Object.keys(pure.DICT_EN).sort(), Object.keys(pure.DICT_ZH).sort(), '键集仍须一致')
})

test('结构断言：client.js 明细表接线 workspace 列（表头/单元格/colSpan/脚注）', () => {
  const src = readFileSync(join(HERE, '..', 'client.js'), 'utf8')
  assert.ok(/workspaceDim\(data\)/.test(src), '页面组件用 workspaceDim(data) 门控列')
  assert.ok(/detail\.th\.workspace/.test(src), '表头使用 detail.th.workspace locale 键')
  assert.ok(/workspaceCell\(t\)/.test(src), '单元格用 workspaceCell(t) 取工作区标题')
  assert.ok(/colSpan: wsDim \? 9 : 8/.test(src), '展开行 colSpan 随列数动态（8→9）')
  assert.ok(/foot\.workspaces/.test(src), '脚注多区显示 foot.workspaces（{n} 个工作区）')
})

test('结构断言：index.js 全局化接线——注册表同源/聚合/CSV 提取/版本 bump（AC1/AC4/AC5）', () => {
  const idx = readFileSync(join(HERE, '..', 'index.js'), 'utf8')
  assert.ok(/'workspaceRegistry'/.test(idx), "index.js 机会式 ctx.get('workspaceRegistry')（与 board-all 同源）")
  assert.ok(/resolveWorkspaceList\(/.test(idx), 'index.js 用 resolveWorkspaceList 解析工作区清单')
  assert.ok(/aggregateAll\(/.test(idx), 'index.js 用 aggregateAll 多区聚合')
  assert.ok(/ticketsCsv\(/.test(idx), 'export.csv 用 lib/csv.js 的 ticketsCsv（workspace 列）')

  const pkg = JSON.parse(readFileSync(join(HERE, '..', 'package.json'), 'utf8'))
  assert.equal(pkg.version, '0.5.0', '版本锁随票顺延（0101 0.3.0→0.4.0；0138 0.4.0→0.5.0 病理检测新能力 minor）')
})
