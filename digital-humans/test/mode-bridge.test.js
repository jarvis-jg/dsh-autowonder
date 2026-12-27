/**
 * WI-2026-0053 T8 — index.js 桥接线单测（stub ctx：agentPresets 收集器 + logger + emit/on）。
 *
 * 生命周期矩阵关键格（design §4）：save 注册 / update 同 id 覆盖（含换 dispatcher）/
 * delete 注销 / it 双条件过滤 / enabled=false 注销 / dispatcher 缺失 skip+warn 不炸 /
 * Duplicate 捕获+warn（DR-1）/ dispatcher profile 变更级联（AC5，经工具入口）/
 * 悬空注销（DR-3，经 /delete HTTP 路由）/ 重启恢复扫描（AC4，宽松读）/
 * 损坏 modes.json 跳过且绝不写回。所有桥操作走 serialize 队列；register 前必 unregister。
 * Run: node --test test/mode-bridge.test.js   (from digital-humans/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Readable } from 'node:stream'

import { apply } from '../index.js'
import { MODE_CHANGED } from '../lib/mode-presets.js'

const EVENT = 'autowonder/mode-changed'

/** 最小 stub ctx：effect 收集（不自动执行）、on/emit 可驱动、agentPresets/工具/路由可观察。 */
function mockCtx({ duplicates = false } = {}) {
  const listeners = new Map()
  const effects = []
  const warnings = []
  const registeredPresets = []
  const toolDefs = []
  const routeDefs = []
  const ctx = {
    listeners, effects, warnings, registeredPresets, toolDefs, routeDefs,
    logger: {
      info() {}, error() {},
      warn(...args) { warnings.push(args.join(' ')) },
    },
    get: () => undefined,
    effect: (fn, label) => { effects.push({ fn, label }) },
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, [])
      listeners.get(name).push(fn)
      return () => {
        const l = listeners.get(name) || []
        const i = l.indexOf(fn)
        if (i >= 0) l.splice(i, 1)
        return i >= 0
      }
    },
    emit(name, ...args) { for (const fn of listeners.get(name) || []) fn(...args) },
    tools: { register: (def) => { toolDefs.push(def) } },
    webServer: { register: (def) => { routeDefs.push(def) } },
    agentPresets: {
      async register(def) {
        if (duplicates && def.id.startsWith('dh-mode-')) throw new Error('Duplicate agent preset: ' + def.id)
        registeredPresets.push(def)
        return async () => { /* disposer 幂等 */ }
      },
      async list() { return [] },
    },
  }
  return ctx
}

/** 走真实工具入口调 service（与生产会话同一条 execute 路径）。 */
async function svcCall(ctx, args) {
  const def = ctx.toolDefs.find((d) => d.name === 'manage_digital_humans')
  assert.ok(def, 'manage_digital_humans 工具已注册')
  return await def.execute(args)
}

/** 走真实 HTTP 路由调 service（delete 不在工具入口，只能走 /digital-humans/delete）。 */
async function httpCall(ctx, method, path, bodyObj) {
  const route = ctx.routeDefs.find((d) => d.path === '/digital-humans')
  assert.ok(route, 'digital-humans web 路由已注册')
  const body = bodyObj == null ? [] : [Buffer.from(JSON.stringify(bodyObj))]
  const req = Readable.from(body)
  req.method = method
  req.url = path
  req.headers = { 'content-type': 'application/json' }
  const res = {
    statusCode: 0, headers: {}, text: '',
    setHeader(k, v) { this.headers[k] = v },
    end(b) { this.text = b == null ? this.text : this.text + String(b) },
    write() {},
  }
  await route.handler(req, res, { principal: { kind: 'owner' } })
  return { status: res.statusCode, json: res.text ? JSON.parse(res.text) : null }
}

const settle = () => new Promise((r) => setImmediate(r))
const settleAll = async () => { await settle(); await settle(); await settle() }

async function tmpDataDir() {
  const dir = await mkdtemp(join(tmpdir(), 'dh-bridge-'))
  await mkdir(join(dir, 'dental-nurse-supervisor', 'skills'), { recursive: true })
  await writeFile(join(dir, 'dental-nurse-supervisor', 'profile.json'), JSON.stringify({
    id: 'dental-nurse-supervisor', name: '护士主管', title: '总调度', enabled: true, order: 3,
    persona: { role: '护士长', extraInstructions: '' },
    capabilities: { office: true, webSearch: true, schedule: true, delegation: true, planning: true },
  }))
  return dir
}

const NURSE = {
  id: 'nurse', name: '护士主管模式', enabled: true,
  dispatcher: 'dental-nurse-supervisor',
  roles: ['dental-nurse-supervisor', 'ppt-expert'],
}

/** 装载插件并激活模式桥事件（其余 effect 不跑）；返回 ctx 与驱动函数。 */
async function boot({ duplicates = false } = {}) {
  const dataDir = await tmpDataDir()
  const ctx = mockCtx({ duplicates })
  await apply(ctx, { dataDir })
  const bridge = ctx.effects.find((e) => e.label === 'digital-humans: mode bridge')
  assert.ok(bridge, 'mode bridge effect 经 ctx.effect 正门登记')
  bridge.fn() // ctx.on(MODE_CHANGED, handler) → disposer；handler 进入 listeners
  return { ctx, dataDir, emitEvent: (e) => ctx.emit(MODE_CHANGED, e) }
}

const modeDefs = (ctx) => ctx.registeredPresets.filter((d) => d.id.startsWith('dh-mode-'))

test('save 事件 → 注册 dh-mode-nurse：order=10、显示名、delegationTargets=mode.roles（AC1）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/tmp/x', mode: NURSE, total: 2 })
    await settleAll()
    const defs = modeDefs(ctx)
    assert.equal(defs.length, 1, '恰注册一个模式预设')
    assert.equal(defs[0].id, 'dh-mode-nurse')
    assert.equal(defs[0].order, 10)
    assert.equal(defs[0].name, '模式·护士主管模式')
    const delegation = defs[0].plugins.find((p) => p.id === 'delegation').config.find((c) => c.id === 'tool-subagent')
    assert.deepEqual(delegation.config.allowedAgentPresets, ['dh-dental-nurse-supervisor', 'dh-ppt-expert'])
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('update 事件同 id 覆盖：register 前先 unregister；注册列表无累积（AC2）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    emitEvent({ action: 'updated', workspace: '/w', mode: { ...NURSE, name: '护士主管模式二' }, total: 2 })
    await settleAll()
    const defs = modeDefs(ctx)
    assert.equal(defs.length, 2, 'created + updated 各一次 register（unregister 后重注册）')
    assert.equal(defs[1].id, 'dh-mode-nurse', '同桥 id 全量覆盖')
    assert.equal(defs[1].name, '模式·护士主管模式二')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('换 dispatcher 同格覆盖：update 指向新 dispatcher → 重算注册（AC2 换人格）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    await mkdir(join(dataDir, 'dental-director'), { recursive: true })
    await writeFile(join(dataDir, 'dental-director', 'profile.json'), JSON.stringify({
      id: 'dental-director', name: '部门老总', enabled: true, order: 1, persona: { role: '老总' },
    }))
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    emitEvent({ action: 'updated', workspace: '/w', mode: { ...NURSE, dispatcher: 'dental-director' }, total: 2 })
    await settleAll()
    const defs = modeDefs(ctx)
    assert.equal(defs.length, 2)
    const prefix = defs[1].plugins.find((p) => p.id === 'persona').config.prefix
    assert.ok(prefix.includes('部门老总'), `人格随 dispatcher 切换：${prefix.slice(0, 60)}`)
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('delete 事件 → 注销；重复 delete no-op 不炸；再注册链路完好（AC3）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    assert.equal(modeDefs(ctx).length, 1)
    emitEvent({ action: 'deleted', workspace: '/w', id: 'nurse', total: 1 })
    await settleAll()
    emitEvent({ action: 'deleted', workspace: '/w', id: 'nurse', total: 1 })
    await settleAll()
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    assert.equal(modeDefs(ctx).length, 1, '注销后可再注册（幂等链路）')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('it / builtin:true 全通道过滤（桥侧双保险，AC6）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: { ...NURSE, id: 'it' }, total: 2 })
    emitEvent({ action: 'created', workspace: '/w', mode: { ...NURSE, id: 'zz', builtin: true }, total: 3 })
    await settleAll()
    assert.deepEqual(modeDefs(ctx), [], 'it 与 builtin:true 均不注册')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('enabled=false 事件 → 注销；enabled 恢复 → 重注册（AC7）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    assert.equal(modeDefs(ctx).length, 1)
    emitEvent({ action: 'updated', workspace: '/w', mode: { ...NURSE, enabled: false }, total: 2 })
    await settleAll()
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    assert.equal(modeDefs(ctx).length, 2, 'false→注销，true→重注册（两次 register）')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('dispatcher 缺失/停用 → skip + warn 不炸，不注册（AC8）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: { ...NURSE, dispatcher: 'ghost-dh' }, total: 2 })
    await settleAll()
    assert.deepEqual(modeDefs(ctx), [], 'dispatcher 不存在 → 不注册')
    assert.ok(ctx.warnings.some((w) => w.includes('ghost-dh')), `warn 落 logger：${ctx.warnings}`)
    await writeFile(join(dataDir, 'dental-nurse-supervisor', 'profile.json'), JSON.stringify({
      id: 'dental-nurse-supervisor', name: '护士主管', enabled: false, order: 3, persona: {},
    }))
    emitEvent({ action: 'updated', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    assert.deepEqual(modeDefs(ctx), [], 'dispatcher 停用 → 不注册')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('Duplicate agent preset → 捕获 + warn + 跳过（DR-1 先到先得），插件不炸', async () => {
  const { ctx, dataDir, emitEvent } = await boot({ duplicates: true })
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    assert.deepEqual(modeDefs(ctx), [], '撞车 → 不计入注册')
    assert.ok(ctx.warnings.some((w) => w.includes('dh-mode-nurse') && w.includes('跳过')), `warn：${ctx.warnings}`)
    emitEvent({ action: 'deleted', workspace: '/w', id: 'nurse', total: 1 })
    await settleAll()
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('dispatcher profile 变更级联（AC5）：后建 dispatcher → 工具 save → 名下模式预设补注册', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: { ...NURSE, dispatcher: 'late-dispatcher' }, total: 2 })
    await settleAll()
    assert.deepEqual(modeDefs(ctx), [], 'dispatcher 尚不存在 → skip')
    await svcCall(ctx, { action: 'save', profile: { id: 'late-dispatcher', name: '后来老总', enabled: true, order: 2, persona: {} } })
    await settleAll()
    const defs = modeDefs(ctx)
    assert.equal(defs.length, 1, 'dispatcher profile 落地后级联补注册（AC5）')
    assert.ok(defs[0].plugins.find((p) => p.id === 'persona').config.prefix.includes('后来老总'))
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('dispatcher profile 删除 → 关联模式预设注销 + warn（DR-3 悬空不残留；经 /delete HTTP 路由）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await settleAll()
    assert.equal(modeDefs(ctx).length, 1)
    const res = await httpCall(ctx, 'POST', '/digital-humans/delete', { id: 'dental-nurse-supervisor' })
    assert.equal(res.status, 200)
    await settleAll()
    assert.deepEqual(modeDefs(ctx), [], '悬空 dispatcher → 模式预设注销（安全方向）')
    assert.ok(ctx.warnings.some((w) => w.includes('nurse') || w.includes('dental-nurse-supervisor')), `warn：${ctx.warnings}`)
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('重启恢复（AC4）：apply 尾部扫描 registry 枚举工作区 modes.json → 重算注册；损坏文件跳过且绝不写回', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'dh-recover-'))
  const dataDir = await tmpDataDir()
  try {
    await writeFile(join(ws, 'modes.json'), JSON.stringify([
      { id: 'it', builtin: true, enabled: true, dispatcher: 'aw-dispatcher', roles: [] },
      NURSE,
    ]))
    const ctx = mockCtx()
    ctx.get = (name) => name === 'workspaceRegistry'
      ? { list: () => [{ defaultEnvironmentId: 'env-1', title: 'ws' }], environments: { mainDirectory: (id) => (id === 'env-1' ? ws : undefined) } }
      : undefined
    await apply(ctx, { dataDir })
    const defs = modeDefs(ctx)
    assert.equal(defs.length, 1, '恢复扫描注册 nurse，it 过滤（AC4/AC6）')
    assert.equal(defs[0].id, 'dh-mode-nurse')
    // 损坏场景：独立 apply
    await writeFile(join(ws, 'modes.json'), 'CORRUPT{{{')
    const ctx2 = mockCtx()
    ctx2.get = (name) => name === 'workspaceRegistry'
      ? { list: () => [{ defaultEnvironmentId: 'env-1' }], environments: { mainDirectory: () => ws } }
      : undefined
    await apply(ctx2, { dataDir })
    assert.deepEqual(modeDefs(ctx2), [], '损坏 modes.json → 跳过不炸（DR-5 兜底方向）')
    assert.equal(await readFile(join(ws, 'modes.json'), 'utf8'), 'CORRUPT{{{', '绝不写回')
  } finally { await rm(ws, { recursive: true, force: true }); await rm(dataDir, { recursive: true, force: true }) }
})
