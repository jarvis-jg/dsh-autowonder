/**
 * WI-2026-0110 — defaultWorkspace 解析稳定性回归（默认锚点：可解析优先，否则首条；追加不翻转）。
 *
 * 宿主源码实锤（probe 阶段，app.asar 实读）：
 * - WorkspaceRegistry.list() = 持久注册顺序（workspaceIds 数组序）；
 * - 宿主 default(resolveDirectory)：defaultWorkspaceId 可解析 → 该实体；空悬 → undefined **不回退**；
 *   空库才会调 resolver（插件侧必须用 throw resolver 杜绝触发宿主创建 Documents 工作区的副作用）。
 *
 * 回归语义（本票 AC2）：defaultWorkspaceId 可解析时优先，否则首条；**注册表新增工作区不得翻转既有解析**
 * （追加只追加，不改序）；无注册表/异常仍宽容降级 process.cwd()（0074 语义保持）。
 * Run: node --test test/workspace-default.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { defaultDeps } from '../lib/routes.js'

const ctxOf = (reg) => ({ get: (id) => (id === 'workspaceRegistry' ? reg : undefined) })

/** 两工作区 fixture：dsh/kq 镜像真实注册表（defaultWorkspaceId 空悬 → default() 返回 undefined）。 */
const regDangling = (order, dirs) => ({
  list: () => order.map((k) => ({ id: `id-${k}`, title: `${k}-workspace`, defaultEnvironmentId: `env-${k}` })),
  environments: { mainDirectory: (envId) => dirs[envId.slice(4)] },
  default: async () => undefined,
})

/** defaultWorkspaceId 可解析的注册表：default() 返回指向 preferKey 的实体。 */
const regPrefer = (order, dirs, preferKey) => ({
  list: () => order.map((k) => ({ id: `id-${k}`, title: `${k}-workspace`, defaultEnvironmentId: `env-${k}` })),
  environments: { mainDirectory: (envId) => dirs[envId.slice(4)] },
  default: async () => ({ id: `id-${preferKey}`, title: `${preferKey}-workspace`, defaultEnvironmentId: `env-${preferKey}` }),
})

const DIRS = { dsh: '/ws/dsh', kq: '/ws/kq' }

test('defaultWorkspace 语义升级: defaultWorkspaceId 可解析 → 优先解析值（即使它不在 list 首位）', async () => {
  const dw = await defaultDeps(ctxOf(regPrefer(['dsh', 'kq'], DIRS, 'kq'))).defaultWorkspace()
  assert.equal(dw, '/ws/kq', '可解析的 global.defaultWorkspaceId 优先于首条（否则首条）')
})

test('defaultWorkspace 语义升级: 空悬 defaultWorkspaceId（default() → undefined）→ 首条（现行为保持）', async () => {
  assert.equal(await defaultDeps(ctxOf(regDangling(['dsh', 'kq'], DIRS))).defaultWorkspace(), '/ws/dsh', '空悬 → 首条')
})

test('回归·追加不翻转: 注册表新增工作区（追加）→ 既有解析不变（两工作区 fixture 断言）', async () => {
  const before = await defaultDeps(ctxOf(regDangling(['dsh'], DIRS))).defaultWorkspace()
  assert.equal(before, '/ws/dsh')
  const after = await defaultDeps(ctxOf(regDangling(['dsh', 'kq'], DIRS))).defaultWorkspace()
  assert.equal(after, '/ws/dsh', '追加 kq 后 dsh 解析不翻转')
})

test('回归·首条语义: 顺序本身由持久注册序决定（kq-first 序下首条=kq）——不变式是「追加不改序」', async () => {
  assert.equal(await defaultDeps(ctxOf(regDangling(['kq', 'dsh'], DIRS))).defaultWorkspace(), '/ws/kq', '持久序翻转 → 首条随之（语义本身诚实，追加路径不会发生）')
})

test('安全边界: reg.default 是宿主 async API（可能带 resolver 副作用）→ resolver 抛错不外泄，回落首条', async () => {
  const reg = {
    list: () => [{ id: 'w', title: '主', defaultEnvironmentId: 'env-x' }],
    environments: { mainDirectory: (id) => (id === 'env-x' ? '/ws/x' : undefined) },
    // 镜像宿主空库分支：调 resolver 才能定默认——插件传 throw resolver，宿主侧异常必须被吸收
    default: async (resolveDirectory) => resolveDirectory(),
  }
  assert.equal(await defaultDeps(ctxOf(reg)).defaultWorkspace(), '/ws/x', 'resolver 未被调用即返回实体 → 正常解析')
  const regThrows = {
    list: () => [{ id: 'w', title: '主', defaultEnvironmentId: 'env-x' }],
    environments: { mainDirectory: (id) => (id === 'env-x' ? '/ws/x' : undefined) },
    default: async (resolveDirectory) => { throw new Error('resolver boom') },
  }
  assert.equal(await defaultDeps(ctxOf(regThrows)).defaultWorkspace(), '/ws/x', 'default() 抛错 → 宽容回落首条，绝不 500')
})

test('无注册表 / 空列表 → 宽容降级 process.cwd()（0074 语义保持，async 契约下行为不变）', async () => {
  assert.equal(await defaultDeps({ get: () => undefined }).defaultWorkspace(), process.cwd())
  assert.equal(await defaultDeps(ctxOf({ list: () => [] })).defaultWorkspace(), process.cwd())
})

test('GET /board-all 响应: 附 defaultWorkspace 锚点标记（注册表可解析 → 路径；否则 null——防 cwd 垃圾标记）', async () => {
  const { handle } = await import('../lib/routes.js')
  const deps = defaultDeps(ctxOf(regDangling(['dsh', 'kq'], DIRS)))
  const out = await handle({ method: 'GET', path: '/board-all', query: new URLSearchParams() }, { ...deps, board: async () => ({ tickets: [{ id: 'WI-2099-0001' }] }) })
  assert.equal(out.code, 200)
  assert.equal(out.body.defaultWorkspace, '/ws/dsh', '锚点标记 = defaultWorkspace() 解析值')
  const noReg = await handle({ method: 'GET', path: '/board-all', query: new URLSearchParams() }, { ...defaultDeps({ get: () => undefined }), board: async () => ({ tickets: [] }) })
  assert.equal(noReg.body.defaultWorkspace, null, '无注册表 → null（不把 process.cwd() 标成默认）')
})
