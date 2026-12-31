/**
 * WI-2026-0053 T8 — index.js 桥接线单测（stub ctx：agentPresets 收集器 + logger + emit/on）。
 *
 * 生命周期矩阵关键格（design §4）：save 注册 / update 同 id 覆盖（含换 dispatcher）/
 * delete 注销 / it 双条件过滤 / enabled=false 注销 / dispatcher 缺失 skip+warn 不炸 /
 * Duplicate 捕获+warn（DR-1）/ dispatcher profile 变更级联（AC5，经工具入口）/
 * 悬空注销（DR-3，经 /delete HTTP 路由）/ 重启恢复扫描（AC4，宽松读）/
 * 损坏 modes.json 跳过且绝不写回。所有桥操作走 serialize 队列；register 前必 unregister。
 *
 * 观测模型：registeredPresets=register 调用流水（含历史）；unregisteredIds=disposer 调用流水；
 * liveModeIds=两者差集（当前在册预设）。事件 handler 经 serialize 异步落定，用 waitFor 条件
 * 轮询（fs+microtask 链跨多轮事件循环，固定拍数不稳）。boot 时 cwd 兜底会告警一次（DR-2），
 * 断言「无新增告警」须以 boot 后计数为基线。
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

/** 最小 stub ctx：effect 收集、on/emit 可驱动、agentPresets/工具/路由可观察。 */
function mockCtx({ duplicates = false } = {}) {
  const listeners = new Map()
  const ctx = {
    listeners,
    effects: [],
    warnings: [],
    registeredPresets: [], // register 调用流水（每次 register push 一个 def）
    unregisteredIds: [],   // disposer 调用流水（每次成功注销 push 一个 id）
    toolDefs: [],
    routeDefs: [],
    logger: {
      info() {}, error() {},
      warn(...args) { ctx.warnings.push(args.join(' ')) },
    },
    get: () => undefined,
    effect: (fn, label) => { ctx.effects.push({ fn, label }) },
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
    tools: { register: (def) => { ctx.toolDefs.push(def) } },
    webServer: { register: (def) => { ctx.routeDefs.push(def) } },
    agentPresets: {
      async register(def) {
        if (duplicates && def.id.startsWith('dh-mode-')) throw new Error('Duplicate agent preset: ' + def.id)
        ctx.registeredPresets.push(def)
        let disposed = false
        return async () => {
          if (disposed) return // 真实 DSH disposer 幂等；镜像同款语义
          disposed = true
          ctx.unregisteredIds.push(def.id)
        }
      },
      async list() { return [] },
    },
  }
  return ctx
}

const modeRegs = (ctx) => ctx.registeredPresets.filter((d) => d.id.startsWith('dh-mode-'))
const modeRegCount = (ctx) => modeRegs(ctx).length

/** 当前在册模式预设（register−unregister 差集，多注册同 id 计数相抵）。 */
function liveModeIds(ctx) {
  const counts = new Map()
  for (const def of modeRegs(ctx)) counts.set(def.id, (counts.get(def.id) || 0) + 1)
  for (const id of ctx.unregisteredIds) if (id.startsWith('dh-mode-')) counts.set(id, (counts.get(id) || 0) - 1)
  return [...counts.entries()].filter(([, n]) => n > 0).map(([id]) => id)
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

/** 事件 handler 经 serialize 队列异步落定：轮询至条件满足（超时抛错让断言可见）。 */
async function waitFor(cond, ms = 2000, label = '桥未按预期落定') {
  const t0 = Date.now()
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error(`waitFor 超时：${label}`)
    await new Promise((r) => setTimeout(r, 5))
  }
}

/** 无正向条件的"等一拍"（负向断言前的静置窗口）。 */
const breathe = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 5)) }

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

/**
 * 装载插件：执行 tool/routes effect（service 入口），桥事件已由 apply 内 ctx.on 挂好。
 * WI-2026-0108 扩展（均可选，缺省保持 0053 原行为）：getOverrides 注入 stub 服务
 * （workspaceRegistry / workingDirectory）；modeScan 传入 0108 恢复扫描重试参数
 * （生产默认有界，测试传微小值避免拖慢套件）；extraProfiles 在 apply 前落盘
 * dispatcher profile（晚就绪场景 profile 必须先于扫描重试轮存在）。
 */
async function boot({ duplicates = false, getOverrides = null, modeScan = null, extraProfiles = null } = {}) {
  const dataDir = await tmpDataDir()
  const ctx = mockCtx({ duplicates })
  if (extraProfiles) {
    for (const p of extraProfiles) {
      await mkdir(join(dataDir, p.id), { recursive: true })
      await writeFile(join(dataDir, p.id, 'profile.json'), JSON.stringify(p))
    }
  }
  if (getOverrides) ctx.get = (name) => (Object.hasOwn(getOverrides, name) ? getOverrides[name] : undefined)
  await apply(ctx, modeScan ? { dataDir, modeScan } : { dataDir })
  for (const label of ['digital-humans: tool', 'digital-humans: http routes']) {
    const eff = ctx.effects.find((e) => e.label === label)
    assert.ok(eff, `${label} effect 经 ctx.effect 正门登记`)
    eff.fn()
  }
  const bridge = ctx.effects.find((e) => e.label === 'digital-humans: mode bridge')
  assert.ok(bridge, 'mode bridge effect 经 ctx.effect 正门登记')
  return { ctx, dataDir, emitEvent: (e) => ctx.emit(MODE_CHANGED, e) }
}

test('save 事件 → 注册 dh-mode-nurse：order=10、显示名、delegationTargets=mode.roles（AC1）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/tmp/x', mode: NURSE, total: 2 })
    await waitFor(() => modeRegCount(ctx) === 1, 2000, 'save 事件后应注册一个模式预设')
    await waitFor(() => liveModeIds(ctx).length === 1, 2000, '注册应在册')
    const def = modeRegs(ctx)[0]
    assert.equal(def.id, 'dh-mode-nurse')
    assert.equal(def.order, 10)
    assert.equal(def.name, '模式·护士主管模式')
    const delegation = def.plugins.find((p) => p.id === 'delegation').config.find((c) => c.id === 'tool-subagent')
    assert.deepEqual(delegation.config.allowedAgentPresets, ['dh-dental-nurse-supervisor', 'dh-ppt-expert'])
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('update 事件同 id 覆盖：register 前先 unregister；在册无累积（AC2）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => modeRegCount(ctx) === 1, 2000, 'created 后注册一次')
    emitEvent({ action: 'updated', workspace: '/w', mode: { ...NURSE, name: '护士主管模式二' }, total: 2 })
    await waitFor(() => modeRegCount(ctx) === 2, 2000, 'updated 后再注册一次')
    await waitFor(() => ctx.unregisteredIds.filter((id) => id === 'dh-mode-nurse').length === 1, 2000, '重注册前先注销')
    assert.deepEqual(liveModeIds(ctx), ['dh-mode-nurse'], '在册无累积')
    const def = modeRegs(ctx)[1]
    assert.equal(def.id, 'dh-mode-nurse', '同桥 id 全量覆盖')
    assert.equal(def.name, '模式·护士主管模式二')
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
    await waitFor(() => modeRegCount(ctx) === 1, 2000, '首注册')
    emitEvent({ action: 'updated', workspace: '/w', mode: { ...NURSE, dispatcher: 'dental-director' }, total: 2 })
    await waitFor(() => modeRegCount(ctx) === 2, 2000, '换 dispatcher 后重注册')
    await waitFor(() => liveModeIds(ctx).length === 1, 2000, '覆盖后在册恰一个')
    const prefix = modeRegs(ctx)[1].plugins.find((p) => p.id === 'persona').config.prefix
    assert.ok(prefix.includes('部门老总'), `人格随 dispatcher 切换：${prefix.slice(0, 60)}`)
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('delete 事件 → 注销；重复 delete no-op 不炸；再注册链路完好（AC3）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => liveModeIds(ctx).length === 1, 2000, '首注册')
    emitEvent({ action: 'deleted', workspace: '/w', id: 'nurse', total: 1 })
    await waitFor(() => liveModeIds(ctx).length === 0, 2000, 'delete 后注销')
    emitEvent({ action: 'deleted', workspace: '/w', id: 'nurse', total: 1 })
    await breathe()
    assert.deepEqual(liveModeIds(ctx), [], '重复 delete no-op')
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => liveModeIds(ctx).length === 1 && modeRegCount(ctx) === 2, 2000, '注销后可再注册（幂等链路）')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('合成 builtin:true 全通道过滤（AC4 旗标语义保留；不告警）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    const baseline = ctx.warnings.length // boot 时 cwd 兜底告警一次（DR-2），以此为基线
    emitEvent({ action: 'created', workspace: '/w', mode: { ...NURSE, id: 'zz', builtin: true }, total: 3 })
    await breathe()
    assert.deepEqual(modeRegs(ctx), [], 'builtin:true 不注册（保留给 DSH 原生）')
    assert.equal(ctx.warnings.length, baseline, '过滤是正常路径，不新增告警')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('普通 it 条目同待遇注册成功（0057）：dh-mode-it / order=10 / 模式·IT 交付模式 / roles 原样映射', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    await mkdir(join(dataDir, 'aw-dispatcher'), { recursive: true })
    await writeFile(join(dataDir, 'aw-dispatcher', 'profile.json'), JSON.stringify({
      id: 'aw-dispatcher', name: '调度员', enabled: true, order: 1, persona: { role: '交付调度' },
    }))
    const IT = {
      id: 'it', name: 'IT 交付模式', builtin: false, enabled: true,
      dispatcher: 'aw-dispatcher',
      roles: ['aw-dispatcher', 'aw-pm', 'aw-dev', 'aw-reviewer', 'aw-qa', 'aw-release'],
    }
    emitEvent({ action: 'created', workspace: '/w', mode: IT, total: 1 })
    await waitFor(() => liveModeIds(ctx).includes('dh-mode-it'), 2000, 'it 条目应注册预设（同待遇）')
    const def = modeRegs(ctx).find((d) => d.id === 'dh-mode-it')
    assert.equal(def.order, 10)
    assert.equal(def.name, '模式·IT 交付模式')
    const delegation = def.plugins.find((p) => p.id === 'delegation').config.find((c) => c.id === 'tool-subagent')
    assert.deepEqual(delegation.config.allowedAgentPresets, IT.roles.map((r) => `dh-${r}`), 'delegationTargets=it.roles 原样映射 dh-*')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('enabled=false 事件 → 注销；enabled 恢复 → 重注册（AC7）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => liveModeIds(ctx).length === 1, 2000, '首注册')
    emitEvent({ action: 'updated', workspace: '/w', mode: { ...NURSE, enabled: false }, total: 2 })
    await waitFor(() => liveModeIds(ctx).length === 0, 2000, 'enabled=false → 注销')
    assert.equal(modeRegCount(ctx), 1, '停用不新增注册')
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => modeRegCount(ctx) === 2 && liveModeIds(ctx).length === 1, 2000, 'enabled 恢复 → 重注册')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('dispatcher 缺失/停用 → skip + warn 不炸，不注册（AC8）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: { ...NURSE, dispatcher: 'ghost-dh' }, total: 2 })
    await waitFor(() => ctx.warnings.some((w) => w.includes('ghost-dh')), 2000, 'dispatcher 缺失应告警')
    assert.deepEqual(modeRegs(ctx), [], 'dispatcher 不存在 → 不注册')
    await writeFile(join(dataDir, 'dental-nurse-supervisor', 'profile.json'), JSON.stringify({
      id: 'dental-nurse-supervisor', name: '护士主管', enabled: false, order: 3, persona: {},
    }))
    emitEvent({ action: 'updated', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => ctx.warnings.filter((w) => w.includes('停用')).length >= 1, 2000, 'dispatcher 停用应告警')
    assert.deepEqual(modeRegs(ctx), [], 'dispatcher 停用 → 不注册')
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('Duplicate agent preset → 捕获 + warn + 跳过（DR-1 先到先得），插件不炸', async () => {
  const { ctx, dataDir, emitEvent } = await boot({ duplicates: true })
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => ctx.warnings.some((w) => w.includes('dh-mode-nurse') && w.includes('跳过')), 2000, '撞车应告警')
    assert.deepEqual(modeRegs(ctx), [], '撞车 → 不计入注册')
    emitEvent({ action: 'deleted', workspace: '/w', id: 'nurse', total: 1 })
    await breathe()
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('dispatcher profile 变更级联（AC5）：后建 dispatcher → 工具 save → 名下模式预设补注册', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: { ...NURSE, dispatcher: 'late-dispatcher' }, total: 2 })
    await waitFor(() => ctx.warnings.some((w) => w.includes('late-dispatcher')), 2000, 'dispatcher 尚不存在应告警')
    assert.deepEqual(modeRegs(ctx), [], 'dispatcher 尚不存在 → skip')
    await svcCall(ctx, { action: 'save', profile: { id: 'late-dispatcher', name: '后来老总', enabled: true, order: 2, persona: {} } })
    await waitFor(() => liveModeIds(ctx).length === 1, 2000, 'dispatcher 落地后级联补注册（AC5）')
    const def = modeRegs(ctx)[0]
    assert.ok(def.plugins.find((p) => p.id === 'persona').config.prefix.includes('后来老总'))
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('dispatcher profile 删除 → 关联模式预设注销 + warn（DR-3 悬空不残留；经 /delete HTTP 路由）', async () => {
  const { ctx, dataDir, emitEvent } = await boot()
  try {
    emitEvent({ action: 'created', workspace: '/w', mode: NURSE, total: 2 })
    await waitFor(() => liveModeIds(ctx).length === 1, 2000, '首注册')
    const res = await httpCall(ctx, 'POST', '/digital-humans/delete', { id: 'dental-nurse-supervisor' })
    assert.equal(res.status, 200)
    await waitFor(() => liveModeIds(ctx).length === 0, 2000, '悬空 dispatcher → 模式预设注销（安全方向）')
    assert.ok(ctx.warnings.some((w) => w.includes('nurse') || w.includes('dental-nurse-supervisor')), `warn：${ctx.warnings}`)
  } finally { await rm(dataDir, { recursive: true, force: true }) }
})

test('重启恢复（AC4）：apply 尾部扫描 registry 枚举工作区 modes.json → 重算注册；损坏文件跳过且绝不写回', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'dh-recover-'))
  const dataDir = await tmpDataDir()
  try {
    await writeFile(join(ws, 'modes.json'), JSON.stringify([
      { id: 'it', name: 'IT 交付模式', builtin: false, enabled: true, dispatcher: 'dental-nurse-supervisor', roles: ['dental-nurse-supervisor'] },
      NURSE,
    ]))
    const ctx = mockCtx()
    ctx.get = (name) => name === 'workspaceRegistry'
      ? { list: () => [{ defaultEnvironmentId: 'env-1', title: 'ws' }], environments: { mainDirectory: (id) => (id === 'env-1' ? ws : undefined) } }
      : undefined
    await apply(ctx, { dataDir })
    const defs = modeRegs(ctx)
    assert.deepEqual(defs.map((d) => d.id), ['dh-mode-it', 'dh-mode-nurse'], '恢复扫描同待遇注册 it 与 nurse（AC4 + 0057）')
    assert.equal(ctx.warnings.some((w) => w.includes('workspaceRegistry')), false, 'registry 可得时不告警（DR-2）')
    // 损坏场景：独立 apply
    await writeFile(join(ws, 'modes.json'), 'CORRUPT{{{')
    const ctx2 = mockCtx()
    ctx2.get = (name) => name === 'workspaceRegistry'
      ? { list: () => [{ defaultEnvironmentId: 'env-1' }], environments: { mainDirectory: () => ws } }
      : undefined
    await apply(ctx2, { dataDir })
    assert.deepEqual(modeRegs(ctx2), [], '损坏 modes.json → 跳过不炸（DR-5 兜底方向）')
    assert.equal(await readFile(join(ws, 'modes.json'), 'utf8'), 'CORRUPT{{{', '绝不写回')
  } finally { await rm(ws, { recursive: true, force: true }); await rm(dataDir, { recursive: true, force: true }) }
})

/** WI-2026-0108 — 晚就绪登记册 stub：前 readyAfterCalls 次 list() 返回空表/抛错，此后返回真实工作区。 */
function lateReadyRegistry(ws, { readyAfterCalls = 2, early = 'empty' } = {}) {
  let calls = 0
  return {
    list() {
      calls++
      if (calls <= readyAfterCalls) {
        if (early === 'throw') throw new Error('workspace registry is not started yet') // rc.2 init 未完成实证路径（requireState）
        return []
      }
      return [{ defaultEnvironmentId: 'env-1', title: 'ws' }]
    },
    environments: { mainDirectory: (id) => (id === 'env-1' ? ws : undefined) },
  }
}

const AW_DISPATCHER = {
  id: 'aw-dispatcher', name: '调度员', enabled: true, order: 1,
  persona: { role: '交付调度' },
}
const IT_MODE = {
  id: 'it', name: 'IT 交付模式', builtin: false, enabled: true,
  dispatcher: 'aw-dispatcher', roles: ['aw-dispatcher'],
}

test('重启恢复晚就绪（0108 AC-1）：registry list 先空/先抛后就绪 → 有限重试最终完成 dh-mode-it / dh-mode-nurse 注册', async () => {
  // 子场景一：list 先返回 []（票面 AC-1 措辞「先空后有」）；aw-dispatcher profile 经 extraProfiles 先于扫描落盘
  const ws1 = await mkdtemp(join(tmpdir(), 'dh-recover-late-'))
  try {
    await writeFile(join(ws1, 'modes.json'), JSON.stringify([IT_MODE, NURSE]))
    const b1 = await boot({
      getOverrides: { workspaceRegistry: lateReadyRegistry(ws1, { readyAfterCalls: 2, early: 'empty' }) },
      modeScan: { maxAttempts: 6, delaysMs: [10, 10, 10, 10, 10], deadlineMs: 2000 },
      extraProfiles: [AW_DISPATCHER],
    })
    await waitFor(() => liveModeIds(b1.ctx).includes('dh-mode-it') && liveModeIds(b1.ctx).includes('dh-mode-nurse'), 3000, 'list 先空后有 → 有限重试最终注册')
  } finally { await rm(ws1, { recursive: true, force: true }) }
  // 子场景二：list 先抛（0.4.0-rc.2 实证路径：init 未完成 requireState 抛 'workspace registry is not started yet'）
  const ws2 = await mkdtemp(join(tmpdir(), 'dh-recover-throw-'))
  try {
    await writeFile(join(ws2, 'modes.json'), JSON.stringify([IT_MODE, NURSE]))
    const b2 = await boot({
      getOverrides: { workspaceRegistry: lateReadyRegistry(ws2, { readyAfterCalls: 2, early: 'throw' }) },
      modeScan: { maxAttempts: 6, delaysMs: [10, 10, 10, 10, 10], deadlineMs: 2000 },
      extraProfiles: [AW_DISPATCHER],
    })
    await waitFor(() => liveModeIds(b2.ctx).includes('dh-mode-it') && liveModeIds(b2.ctx).includes('dh-mode-nurse'), 3000, 'list 先抛后有 → 有限重试最终注册')
  } finally { await rm(ws2, { recursive: true, force: true }) }
})

test('重启恢复扑空显式化（0108 AC-2）：登记册始终不可得/始终为空 → 明确 warn 含枚举目录清单；cwd 兜底注册保持', async () => {
  // cwd 兜底目录：真实含 modes.json（兼证 cwd 兜底行为不回退 + 告警含该目录）
  const ws = await mkdtemp(join(tmpdir(), 'dh-recover-cwd-'))
  try {
    await writeFile(join(ws, 'modes.json'), JSON.stringify([IT_MODE, NURSE]))
    // 子场景一：list 始终抛（init 永不完成）→ 超限 warn；cwd 兜底仍完成 nurse 注册
    const brokenReg = { list() { throw new Error('workspace registry is not started yet') } }
    const b1 = await boot({
      getOverrides: { workspaceRegistry: brokenReg, workingDirectory: { cwd: ws } },
      modeScan: { maxAttempts: 3, delaysMs: [5, 5], deadlineMs: 200 },
      extraProfiles: [AW_DISPATCHER],
    })
    await waitFor(() => liveModeIds(b1.ctx).includes('dh-mode-nurse'), 2000, 'cwd 兜底注册保持（nurse，dispatcher=预置护士主管）')
    await waitFor(() => b1.ctx.warnings.some((w) => w.includes('恢复扫描') && w.includes(ws)), 2000, '超限后明确 warn 且含枚举到的目录清单')
    // 子场景二：list 始终返回 []（始终为空）→ 同样显式 warn 不静默
    const emptyReg = { list() { return [] } }
    const b2 = await boot({
      getOverrides: { workspaceRegistry: emptyReg, workingDirectory: { cwd: ws } },
      modeScan: { maxAttempts: 3, delaysMs: [5, 5], deadlineMs: 200 },
      extraProfiles: [AW_DISPATCHER],
    })
    await waitFor(() => b2.ctx.warnings.some((w) => w.includes('恢复扫描') && w.includes(ws)), 2000, '始终为空同样显式 warn')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
