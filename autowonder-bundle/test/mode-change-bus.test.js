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
  assert.match(modesRow, /ctx\.effect\(\(\) => offModeBus\(\)/, '总线钩子随插件上下文卸载（0044 正门）')
})
