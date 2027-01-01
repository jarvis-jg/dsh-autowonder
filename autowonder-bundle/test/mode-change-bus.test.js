/**
 * WI-2026-0053 T1 — 模式变更上总线（RED 先行）。
 *
 * 归属裁决 A-1：digital-humans 持桥 + autowonder 只做事件源——mode-store 挂
 * setModeChangeBus(fn)（同构 ticket-store setChangeBus 先例），saveMode/deleteMode
 * 在 withLock 内 atomicWrite 落盘成功后 emit；无 bus 时行为与现状逐字节一致；
 * 死总线监听器不得破坏写入。常量 MODE_CHANGED='autowonder/mode-changed' 定义处
 * = lib/mode-store.js（design §6 落点表锚定；digital-humans 侧字面量复制+双向测试锁定，
 * 绝不跨插件 import——0037 P-1 教训）。
 * Run: node --test test/mode-change-bus.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { loadModes, saveMode, deleteMode, validateMode, setModeChangeBus, MODE_CHANGED, DEFAULT_MODE_ID } from '../lib/mode-store.js'
import { apply as applyModesRow } from '../rows/modes.js'

// validateMode 的存在性探测与 squads 引用全部注入：单测不依赖真实 ~/.dsh 与工作区 squads/*.yaml。
const DEPS = { profileExists: () => true, squads: { quickfix: { name: 'quickfix', steps: ['implement'], roles: ['dev'] } } }

async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-modebus-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\nroles:\n  - dev\n')
  return ws
}

const NURSE = {
  id: 'nurse', name: '护士主管模式', dispatcher: 'dental-nurse-supervisor',
  roles: ['dental-nurse-supervisor', 'ppt-expert'],
  roleBindings: { dev: 'dental-nurse-supervisor' },
  squads: ['quickfix'],
}

test('① setModeChangeBus 注入：saveMode created/updated 事件带 action/workspace/mode/total', async () => {
  const ws = await tmpWs()
  const events = []
  const off = setModeChangeBus((e) => events.push(e))
  try {
    const r1 = await saveMode(ws, NURSE, DEPS)
    const r2 = await saveMode(ws, { ...NURSE, name: '护士主管模式2' }, DEPS)
    assert.equal(r1.action, 'created')
    assert.equal(r2.action, 'updated')
    assert.deepEqual(events.map((e) => e.action), ['created', 'updated'])
    assert.equal(events[0].workspace, ws)
    assert.equal(events[0].mode.id, 'nurse')
    assert.equal(events[0].mode.name, '护士主管模式')
    assert.equal(events[0].total, 2, '首存播 it 兜底 + nurse')
    assert.equal(events[1].total, 2)
    assert.ok(events[1].mode.updatedAt, 'updated 事件携带完整 mode 快照')
  } finally { off(); await rm(ws, { recursive: true, force: true }) }
})

test('① deleteMode 事件带 action/workspace/id/total；it 同待遇可删并 emit；合成 builtin:true 拒绝路径不 emit', async () => {
  const ws = await tmpWs()
  const events = []
  const off = setModeChangeBus((e) => events.push(e))
  try {
    await saveMode(ws, NURSE, DEPS)
    const r = await deleteMode(ws, 'nurse')
    assert.equal(r.action, 'deleted')
    assert.deepEqual(events[events.length - 1], { action: 'deleted', workspace: ws, id: 'nurse', total: 1 })
    // it 同待遇（0057）：删除成功且 emit deleted
    const delIt = await deleteMode(ws, 'it')
    assert.equal(delIt.action, 'deleted')
    assert.equal(events[events.length - 1].id, 'it', 'it 删除 emit deleted')
    // builtin:true 合成条目：拒绝发生在落盘前 → 不得有事件
    await writeFile(join(ws, 'modes.json'), JSON.stringify([{ id: 'zz', builtin: true }], null, 2) + '\n')
    const n = events.length
    await assert.rejects(() => deleteMode(ws, 'zz'), /ERR_MODE_BUILTIN/)
    assert.equal(events.length, n, '旗标拒绝无事件')
  } finally { off(); await rm(ws, { recursive: true, force: true }) }
})

test('① 未设置总线（或已卸载）= 零行为变化：写删照常落盘、modes.json 可读', async () => {
  const ws = await tmpWs()
  try {
    const off = setModeChangeBus(() => {})
    off() // 立即卸载——等价于默认状态
    const r = await saveMode(ws, NURSE, DEPS)
    assert.equal(r.action, 'created')
    const modes = await loadModes(ws)
    assert.deepEqual(modes.map((m) => m.id), ['it', 'nurse'])
    await deleteMode(ws, 'nurse')
    assert.deepEqual((await loadModes(ws)).map((m) => m.id), ['it'])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('① 总线监听器抛错不得破坏写入（死订阅者隔离）', async () => {
  const ws = await tmpWs()
  const off = setModeChangeBus(() => { throw new Error('dead bus') })
  try {
    const r = await saveMode(ws, NURSE, DEPS)
    assert.equal(r.action, 'created', '写入不受死总线影响')
    assert.ok((await loadModes(ws)).some((m) => m.id === 'nurse'))
  } finally { off(); await rm(ws, { recursive: true, force: true }) }
})

test('① validateMode 是纯校验（dryRun）：总线挂着也不发事件', async () => {
  const ws = await tmpWs()
  const events = []
  const off = setModeChangeBus((e) => events.push(e))
  try {
    const { mode } = await validateMode(ws, NURSE, DEPS)
    assert.equal(mode.id, 'nurse')
    assert.equal(events.length, 0, 'validateMode 不落盘、不上总线')
  } finally { off(); await rm(ws, { recursive: true, force: true }) }
})

test('① 常量锚定（design §6）：MODE_CHANGED 定义于 mode-store；DEFAULT_MODE_ID=it（缺省种子 id，0057 起不参与内置判定）', () => {
  assert.equal(MODE_CHANGED, 'autowonder/mode-changed')
  assert.equal(DEFAULT_MODE_ID, 'it')
})

test('① rows/modes.js 结构断言：apply 挂 bus → ctx.emit(MODE_CHANGED)，经 ctx.effect 正门登记（WI-2026-0065：emit 侧随 autowonder-modes 可选行走，ADR-0004 D1/D5）', async () => {
  const modesRow = await readFile(join(import.meta.dirname, '..', 'rows', 'modes.js'), 'utf8')
  const store = await readFile(join(import.meta.dirname, '..', 'lib', 'mode-store.js'), 'utf8')
  // 定义处=mode-store.js（design §6 落点表）；rows/modes.js 只 import 不重复定义——单一真源。
  assert.match(store, /MODE_CHANGED = 'autowonder\/mode-changed'/, '常量定义于 mode-store.js')
  assert.match(modesRow, /import \{[^}]*MODE_CHANGED[^}]*\} from '\.\.\/lib\/mode-store\.js'/, 'modes 行从 store import 常量，不复制字面量')
  assert.match(modesRow, /ctx\.emit\(MODE_CHANGED/, 'apply 把模式变更桥到 ctx.emit')
  assert.match(modesRow, /setModeChangeBus/, 'apply 挂总线钩子')
  assert.match(modesRow, /ctx\.effect\(\(\) => offModeBus, 'autowonder-modes: mode change bus'\)/, '总线钩子随插件上下文卸载（0044 正门）；effect 回调传引用——注册期只登记不执行（运行时 Fiber.effect 注册即同步执行回调、回调返回的函数才登记 disposer；0013 同型修复，WI-2027-0014）')
})

// WI-2027-0014 探针：modes 行总线 effect 注册形态（0013 探针同式样复用，change-bus.test.js）。
// 忠实复刻运行时 Fiber.effect 契约（DSH 运行时 cordis 源码实证：effect() 注册即同步执行回调；
// 回调返回的函数经 runner.collect 登记为卸载 disposer）。缺陷态：rows/modes.js:19 的
// () => offModeBus() 在注册期就执行摘总线（offModeBus() 返回 undefined → 无 disposer），
// MODE_CHANGED 桥静默（digital-humans 桥 index.js:463 ctx.on 收不到事件，增量注册/注销失灵，
// 只剩恢复扫描兜底——ADR-0004 D5 缺陷面）。既有用例的 tmpWs/DEPS/NURSE 夹具直接复用。
test('① 探针（WI-2027-0014）：modes 行总线 effect 须注册函数引用 disposer，且注册期不摘总线', async () => {
  const effects = [] // { label, disposeRef } —— disposeRef=回调返回值（运行时契约：函数=卸载 disposer）
  const emitted = [] // [name, ...args] —— ctx.emit 全量记录
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get: () => undefined,
    // 忠实契约：注册即同步执行回调；返回函数 = 卸载 disposer（返回 undefined/null 视为无清理）
    effect: (cb, label) => {
      const disposeRef = cb()
      effects.push({ label, disposeRef })
      return () => { if (typeof disposeRef === 'function') disposeRef() }
    },
    emit: (name, ...args) => { emitted.push([name, ...args]) },
    tools: { register() {} },
    webServer: { register() {} },
  }
  const ws = await tmpWs()
  try {
    applyModesRow(ctx)

    // 探针①：总线 effect 的注册产物必须是函数引用 disposer（缺陷态 = offModeBus() 的返回值 undefined）
    const bus = effects.find((e) => e.label === 'autowonder-modes: mode change bus')
    assert.ok(bus, 'modes 行登记了总线 effect（label 定位）')
    assert.notEqual(bus.disposeRef, undefined, '捕获的注册产物非 undefined（第二断言）')
    assert.equal(typeof bus.disposeRef, 'function', '注册的是函数引用 disposer（缺陷态=undefined）')

    // 探针②：注册期不摘总线 —— apply 返回后 store 写盘仍须到达 ctx.emit（总线保持）
    await saveMode(ws, NURSE, DEPS)
    assert.ok(
      emitted.some(([name]) => name === MODE_CHANGED),
      'apply 之后 store 写盘仍上总线（缺陷态：注册期 offModeBus() 已把总线摘掉，MODE_CHANGED 不再到达）',
    )

    // 探针③：卸载复位 —— 模拟插件卸载（调 effect 包装器）后总线被摘，写盘仍成功但事件不再外发
    const before = emitted.length
    bus.disposeRef()
    await saveMode(ws, { ...NURSE, name: '护士主管模式2' }, DEPS)
    assert.equal(emitted.length, before, '卸载 disposer 复位总线：卸载后写盘不再外发事件')
  } finally {
    // 回收模块级 modeChangeBus，避免污染同文件后续用例（与既有用例 off() 收尾同式样）
    const off = setModeChangeBus(() => {})
    off()
    await rm(ws, { recursive: true, force: true })
  }
})
