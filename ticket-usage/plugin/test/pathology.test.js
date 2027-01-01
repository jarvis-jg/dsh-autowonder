/**
 * WI-2026-0138 — 值守产出熔断（插件级：病理会话检测 + 看板告警，默认 warning 档不强制）。
 *
 * lib/pathology.js（本票新增，单一事实源）：
 *   PATHOLOGY_DEFAULTS / PATHOLOGY_MODES    阈值与档位常量
 *   pathologyConfig(raw)                    配置归一（junk → 默认；强制档不在插件面，junk 档 → warning）
 *   sessionIsPathological(record, cfg)      会话级病理判定：calls ≥ minCalls 且 outputTokens/calls < maxOutputPerCall
 *   detectPathologicalSessions(list, cfg)   批量检测 → { sessions[特征对象], checked }
 *   pathologyBannerView(pathology)          告警面视图：mode=off / 无命中 → null；命中 → 横幅数据
 *
 * 判据独立可推导（工单改法第 1 条）：calls ≥ 30（默认）且 每调用产出 < 50 token（默认）——
 * 恰好触线（ratio == 阈值、calls == 阈值-1）一律判绿（< 与 ≥ 严格边界）。
 * 接线测试走真实 apply(ctx) + /summary HTTP 路径（0047 例 6 先例），fold-cache 用临时目录，不碰真实数据。
 * Run: npm test   (from ticket-usage/plugin/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { zstdCompressSync } from 'node:zlib'

import {
  PATHOLOGY_DEFAULTS, PATHOLOGY_MODES,
  pathologyConfig, sessionIsPathological, detectPathologicalSessions, pathologyBannerView,
} from '../lib/pathology.js'
import { workspaceSessionDir } from '../lib/fold.js'

const HERE = dirname(fileURLToPath(import.meta.url))

/* ───────────── 配置归一 ───────────── */

test('pathologyConfig: 缺席/junk → 默认（calls≥30 且 每调用产出<50，warning 档）', () => {
  for (const raw of [undefined, null, 'x', 42, {}]) {
    assert.deepEqual(pathologyConfig(raw), PATHOLOGY_DEFAULTS, `junk ${JSON.stringify(raw)} → defaults`)
  }
  assert.equal(PATHOLOGY_DEFAULTS.minCalls, 30)
  assert.equal(PATHOLOGY_DEFAULTS.maxOutputPerCall, 50)
  assert.equal(PATHOLOGY_DEFAULTS.mode, 'warning')
  assert.deepEqual([...PATHOLOGY_MODES], ['off', 'warning'])
})

test('pathologyConfig: 自定义阈值生效；非正/非整数/非有限 → 回默认；enforce 等 junk 档 → warning（强制档不在插件面）', () => {
  assert.deepEqual(
    pathologyConfig({ minCalls: 5, maxOutputPerCall: 10, mode: 'off' }),
    { minCalls: 5, maxOutputPerCall: 10, mode: 'off' },
  )
  assert.equal(pathologyConfig({ minCalls: 0 }).minCalls, 30, 'minCalls ≤ 0 → 默认')
  assert.equal(pathologyConfig({ minCalls: 2.5 }).minCalls, 30, 'minCalls 非整数 → 默认')
  assert.equal(pathologyConfig({ maxOutputPerCall: NaN }).maxOutputPerCall, 50)
  assert.equal(pathologyConfig({ maxOutputPerCall: 0 }).maxOutputPerCall, 50, '产出阈值必须 ≥ 1')
  assert.equal(pathologyConfig({ mode: 'enforce' }).mode, 'warning', '强制档属宿主层（host-proposal），插件面掉回告警档')
  assert.equal(pathologyConfig({ mode: 'WARNING' }).mode, 'warning', '档位大小写敏感，junk → 默认')
})

/* ───────────── 会话级病理判定（阈值边界用例） ───────────── */

test('恰红：calls == 30 且 每调用产出 49.97 < 50 → 命中', () => {
  assert.equal(sessionIsPathological({ calls: 30, outputTokens: 1499 }, PATHOLOGY_DEFAULTS), true)
})

test('恰绿：calls == 30 且 每调用产出恰为 50（== 阈值，< 严格）→ 不命中', () => {
  assert.equal(sessionIsPathological({ calls: 30, outputTokens: 1500 }, PATHOLOGY_DEFAULTS), false)
})

test('恰绿：calls == 29（< 30，≥ 严格）即使产出为零 → 不命中', () => {
  assert.equal(sessionIsPathological({ calls: 29, outputTokens: 0 }, PATHOLOGY_DEFAULTS), false)
})

test('典型夹具：病理（40 调用/1000 产出=25/调用）恰红；正常高产出（13 调用/17535 产出=1348/调用）恰绿', () => {
  assert.equal(sessionIsPathological({ calls: 40, outputTokens: 1000 }, PATHOLOGY_DEFAULTS), true)
  assert.equal(sessionIsPathological({ calls: 13, outputTokens: 17535 }, PATHOLOGY_DEFAULTS), false)
})

test('junk 安全：null / 空对象 / calls=0 / 缺 outputTokens 一律不命中、不抛错', () => {
  for (const r of [null, undefined, {}, { calls: 0, outputTokens: 0 }, { calls: 999 }, 'x', 7]) {
    assert.equal(sessionIsPathological(r, PATHOLOGY_DEFAULTS), false, `junk ${JSON.stringify(r)} → false`)
  }
})

test('自定义阈值驱动判定：minCalls=5/maxOut=10 时 calls=5 产出 49（9.8/调用）恰红；产出 50（恰 10）恰绿', () => {
  const cfg = pathologyConfig({ minCalls: 5, maxOutputPerCall: 10 })
  assert.equal(sessionIsPathological({ calls: 5, outputTokens: 49 }, cfg), true)
  assert.equal(sessionIsPathological({ calls: 5, outputTokens: 50 }, cfg), false, '恰触自定义阈值仍判绿')
  assert.equal(sessionIsPathological({ calls: 5, outputTokens: 49 }, PATHOLOGY_DEFAULTS), false, '默认阈值下同一会话判绿（阈值可配语义）')
})

/* ───────────── 批量检测 ───────────── */

test('detectPathologicalSessions: 混合清单只挑病理，checked=受检数，特征对象带 id/calls/产出数字', () => {
  const records = [
    { id: 'patho-1', label: '值守巡逻', preset: 'dh-aw-dispatcher', workspace: '主区', calls: 40, outputTokens: 1000, last: 1234 },
    { id: 'healthy-1', label: 'dev 实现', calls: 13, outputTokens: 17535 },
    { id: 'patho-2', label: '收账空转', calls: 31, outputTokens: 1499 },
    null,
    'junk',
  ]
  const out = detectPathologicalSessions(records, PATHOLOGY_DEFAULTS)
  assert.deepEqual(out.sessions.map((s) => s.id), ['patho-1', 'patho-2'], '只命中病理会话，保持原序')
  assert.equal(out.checked, 3, 'checked 只数真实受检对象（null/junk 不计）')
  const first = out.sessions[0]
  assert.equal(first.calls, 40)
  assert.equal(first.outputTokens, 1000)
  assert.equal(first.outputPerCall, 25, '特征数字 = outputTokens/calls（一位小数）')
  assert.equal(first.label, '值守巡逻')
  assert.equal(first.preset, 'dh-aw-dispatcher')
  assert.equal(first.last, 1234)
})

test('detectPathologicalSessions: 非数组 / 空清单 → { sessions: [], checked: 0 }，不抛错', () => {
  assert.deepEqual(detectPathologicalSessions(null, PATHOLOGY_DEFAULTS), { sessions: [], checked: 0 })
  assert.deepEqual(detectPathologicalSessions([], PATHOLOGY_DEFAULTS), { sessions: [], checked: 0 })
})

/* ───────────── 告警面视图 ───────────── */

test('pathologyBannerView: 无命中 / mode=off / junk 输入 → null（off 只静音告警面）', () => {
  assert.equal(pathologyBannerView(null), null)
  assert.equal(pathologyBannerView('x'), null)
  assert.equal(pathologyBannerView({ mode: 'warning', sessions: [] }), null)
  assert.equal(
    pathologyBannerView({ mode: 'off', sessions: [{ id: 'p', calls: 40, outputTokens: 1000 }] }),
    null,
    'off 档即使有命中也不渲染横幅',
  )
})

test('pathologyBannerView: 命中 → 横幅数据（count/sessions/阈值），供渲染层取数', () => {
  const sessions = [{ id: 'p', calls: 40, outputTokens: 1000 }]
  const view = pathologyBannerView({ mode: 'warning', config: PATHOLOGY_DEFAULTS, sessions })
  assert.ok(view, '命中必须有横幅数据')
  assert.equal(view.count, 1)
  assert.equal(view.sessions, sessions, '会话特征原样透传（标注 id+calls+产出数字由渲染层格式化）')
  assert.equal(view.config.minCalls, 30)
  assert.equal(view.mode, 'warning')
})

/* ───────────── 接线：真实 apply(ctx) + /summary（fold-cache 走临时目录） ───────────── */

function makeRes() {
  const res = { statusCode: 0, headers: {}, body: '' }
  res.setHeader = (k, v) => { res.headers[k] = v }
  res.end = (b) => { res.body = String(b ?? '') }
  return res
}

/** 写一个多轮 assistant/message 的 v4 会话日志（calls=事件数，产出=ΣoutputTokens）。 */
async function writeLoopSession(sessionsDir, sessionId, { label, messages, outputEach }) {
  await mkdir(join(sessionsDir, sessionId), { recursive: true })
  const events = [
    { type: 'session', id: sessionId, origin: 'root', agentPreset: 'dh-aw-dispatcher', cwd: '/x', createdAt: 1700000000000 },
    { type: 'subagent/descriptor', data: { label } },
    { type: 'request/context', data: { provider: 'zai', model: 'glm' } },
    ...messages.map((_, i) => ({
      type: 'assistant/message',
      data: { usage: { inputTokens: 100, outputTokens: outputEach } },
      time: 1700000000000 + i,
    })),
  ]
  const text = events.map((e) => JSON.stringify(e)).join('\n')
  await writeFile(join(sessionsDir, sessionId, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(text, 'utf8')))
}

async function buildCase(root, { pathology }) {
  const ws = join(root, 'ws')
  const sessionsDir = workspaceSessionDir(root, ws)
  await mkdir(sessionsDir, { recursive: true })
  await writeLoopSession(sessionsDir, 's-patho', { label: '值守空转', messages: Array(3).fill(0), outputEach: 9 }) // calls=3, out=27, 9/调用
  await writeLoopSession(sessionsDir, 's-healthy', { label: '值守正常', messages: Array(2).fill(0), outputEach: 5000 }) // calls=2, out=10000, 5000/调用
  return { ws, sessionsDir, pathology }
}

async function loadSummary(config, root) {
  const handlers = []
  const ctx = {
    webServer: { register: (def) => handlers.push(def) },
    effect: (fn) => fn(),
    logger: { warn() {} },
  }
  const mod = await import('../index.js')
  await mod.apply(ctx, { home: root, workspacePath: join(root, 'ws'), stateDir: join(root, 'state'), ...config })
  const route = handlers.find((d) => d.path === '/ticket-usage')
  assert.ok(route, 'apply 必须注册 /ticket-usage 前缀路由')
  const res = makeRes()
  await route.handler({ method: 'GET', url: '/ticket-usage/summary?refresh=1' }, res, { principal: { kind: 'owner' } })
  assert.equal(res.statusCode, 200, `/summary 必须 200，实际 ${res.statusCode}: ${res.body}`)
  return JSON.parse(res.body)
}

test('接线：/summary 顶层 pathology 块——病理会话命中且特征数字正确，健康会话不误报', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tu-patho-'))
  try {
    const cfg = { minCalls: 2, maxOutputPerCall: 10, mode: 'warning' }
    await buildCase(root, { pathology: cfg })
    const data = await loadSummary({ pathology: cfg }, root)
    const p = data.pathology
    assert.ok(p, '/summary 必须带顶层 pathology 块')
    assert.equal(p.mode, 'warning')
    assert.deepEqual(p.config, { minCalls: 2, maxOutputPerCall: 10 }, '归一后配置原样透出')
    assert.equal(p.checked, 2, '两条会话均受检')
    assert.equal(p.count, 1, '只命中病理会话')
    assert.equal(p.sessions[0].label, '值守空转')
    assert.equal(p.sessions[0].calls, 3)
    assert.equal(p.sessions[0].outputTokens, 27)
    assert.equal(p.sessions[0].outputPerCall, 9)
    assert.equal(pathologyBannerView(p) !== null, true, 'warning 档命中 → 横幅数据在')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('接线：mode=off 时检测数据仍在（count 如实上报）但告警面静音（bannerView null）', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tu-patho-off-'))
  try {
    await buildCase(root, { pathology: { minCalls: 2, maxOutputPerCall: 10, mode: 'off' } })
    const data = await loadSummary({ pathology: { minCalls: 2, maxOutputPerCall: 10, mode: 'off' } }, root)
    assert.equal(data.pathology.count, 1, 'off 只静音告警面，检测数据如实保留')
    assert.equal(pathologyBannerView(data.pathology), null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

/* ───────────── 告警面接线（client.js 横幅 + drift + 结构断言 + 版本） ───────────── */

const reactStub = {
  createElement: (...a) => ({ __el: a }),
  useState: () => [undefined, () => {}],
  useEffect: () => {},
  useMemo: (fn) => fn(),
  useRef: () => ({ current: null }),
  useCallback: (fn) => fn,
}

test('client.js __pure 暴露病理横幅视图；与 lib/pathology.js 在夹具上零漂移', async () => {
  let captured = null
  globalThis.window = { __ModuleLoader__: { load: (def) => { captured = def } } }
  try {
    await import('../client.js')
    const plugin = captured.factory((id) => { if (id === 'react') return reactStub; throw new Error(`stub require: ${id}`) })
    assert.equal(typeof plugin.__pure.pathologyBannerView, 'function', '__pure.pathologyBannerView 必须在')
    const clientView = plugin.__pure.pathologyBannerView
    const cases = [
      null,
      'x',
      { mode: 'warning', sessions: [] },
      { mode: 'off', sessions: [{ id: 'p', calls: 40 }] },
      { mode: 'warning', config: PATHOLOGY_DEFAULTS, sessions: [{ id: 'p', calls: 40, outputTokens: 1000 }] },
    ]
    for (const c of cases) {
      assert.deepEqual(clientView(c), pathologyBannerView(c), `夹具 ${JSON.stringify(c)} 上 lib 与 client 零漂移`)
    }
  } finally {
    delete globalThis.window
  }
})

test('结构断言：client 横幅挂点 + index 检测接线 + 版本顺延 0.5.0', () => {
  const clientSrc = readFileSync(join(HERE, '../client.js'), 'utf8')
  assert.ok(clientSrc.includes('.tu-banner--pathology'), '横幅样式类必须存在（0047 tu-banner 式样）')
  assert.ok(clientSrc.includes('pathologyBannerView(data?.pathology)'), '用量页按视图函数门控渲染横幅')
  assert.ok(clientSrc.includes('pathology.banner.title'), '横幅文案走 locale 键')
  assert.ok(clientSrc.includes('state-warn-primary'), '告警视觉沿用 warn 令牌（0045/0047 式样）')

  const indexSrc = readFileSync(join(HERE, '../index.js'), 'utf8')
  assert.ok(indexSrc.includes('detectPathologicalSessions'), 'index 必须接批量检测')
  assert.ok(indexSrc.includes('pathology:'), '/summary 顶层必须有 pathology 块')

  const pkg = JSON.parse(readFileSync(join(HERE, '../package.json'), 'utf8'))
  assert.equal(pkg.version, '0.5.0', '版本面 0.4.0 → 0.5.0（新增能力 minor 顺延）')
})
