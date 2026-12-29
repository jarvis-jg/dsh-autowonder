/**
 * WI-2026-0101 — 流量统计全局化：多工作区聚合（纯函数测试面）。
 *
 * lib/workspaces.js：
 *   resolveWorkspaceList(reg, fallbackPath)  工作区清单解析（AC5：与 board-all 同源契约）
 *   aggregateAll({ home, workspaces, cache }) 逐区 foldAll+attribute → 扁平合并（AC1/AC2）
 *   namespacedCache(cache, prefix)            缓存按区命名空间化（防跨区同名会话碰撞）
 * lib/csv.js：
 *   ticketsCsv(snapshot)                      CSV 序列化，workspace 首列（AC3）
 *
 * 会话日志 fixture 手工构造 session.v4.jsonl.zstd（zstdCompressSync），事件形状对齐
 * fold.js decodeLog 消费的 v4 事件（session / subagent/descriptor / request/context /
 * assistant/message.usage）。
 * Run: npm test   (from ticket-usage/plugin/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { zstdCompressSync } from 'node:zlib'

import { workspaceSessionDir } from '../lib/fold.js'
import { resolveWorkspaceList, aggregateAll, namespacedCache } from '../lib/workspaces.js'
import { ticketsCsv } from '../lib/csv.js'

const HERE = dirname(fileURLToPath(import.meta.url))

/* ───────────── fixture helpers ───────────── */

function ticketMd(id, title, status = 'implementing', size = 'S') {
  return `---\nid: ${id}\ntitle: ${title}\nstatus: ${status}\nsize: ${size}\n---\n\n## 正文\n`
}

/** 写一个最小可解析的 v4 会话日志（subagent 棒次，标签含完整工单号）。 */
async function writeSession(sessionsDir, sessionId, { label, preset, inputTokens, outputTokens, at }) {
  await mkdir(join(sessionsDir, sessionId), { recursive: true })
  const events = [
    { type: 'session', id: sessionId, origin: 'subagent', parentSession: 'root-1', agentPreset: preset, cwd: '/x', createdAt: at },
    { type: 'subagent/descriptor', data: { label } },
    { type: 'request/context', data: { provider: 'zai', model: 'glm' } },
    { type: 'assistant/message', data: { usage: { inputTokens, outputTokens } }, time: at },
  ]
  const text = events.map((e) => JSON.stringify(e)).join('\n')
  await writeFile(join(sessionsDir, sessionId, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(text, 'utf8')))
}

/** 造一个工作区：tickets/ 若干 + sessions 若干。返回工作区根路径。 */
async function buildWorkspace(root, name, ticketIds, sessions) {
  const ws = join(root, name)
  for (const id of ticketIds) {
    await mkdir(join(ws, 'tickets', id), { recursive: true })
    await writeFile(join(ws, 'tickets', id, 'TICKET.md'), ticketMd(id, `${name} 的 ${id}`))
  }
  const sessionsDir = workspaceSessionDir(root, ws)
  await mkdir(sessionsDir, { recursive: true })
  let i = 0
  for (const s of sessions) {
    await writeSession(sessionsDir, s.id || `s-${name}-${i++}`, s)
  }
  return ws
}

const AT = new Date(2026, 11, 29, 10, 30).getTime() // 本地时区同一天，days 合并可断言

/* ───────────── AC5：工作区清单来源（与 board-all 同源） ───────────── */

test('resolveWorkspaceList: v3 注册表读 environments.mainDirectory + legacy 字段兜底，按 path 去重', () => {
  const reg = {
    list: () => [
      { title: '主工作区', defaultEnvironmentId: 'env-1' },
      { title: '第二区', path: '/tmp/ws-legacy' },
      { title: '重复区', directory: '/tmp/ws-legacy' },
    ],
    environments: { mainDirectory: (id) => (id === 'env-1' ? '/tmp/ws-main' : undefined) },
  }
  const list = resolveWorkspaceList(reg, '/fallback')
  assert.deepEqual(list.map((w) => w.path), ['/tmp/ws-main', '/tmp/ws-legacy'], 'v3 主目录优先，legacy 兜底，重复 path 只留一个')
  assert.equal(list[0].title, '主工作区')
})

test('resolveWorkspaceList: 注册表缺席/为空/异常/条目全废 → 单工作区 fallback（AC2 兼容契约）', () => {
  const fb = (p) => [{ path: p, title: basename(p) }]
  assert.deepEqual(resolveWorkspaceList(null, '/fb'), fb('/fb'), '无注册表 → fallback')
  assert.deepEqual(resolveWorkspaceList(undefined, '/fb'), fb('/fb'))
  assert.deepEqual(resolveWorkspaceList({}, '/fb'), fb('/fb'), 'list 不是函数 → fallback')
  assert.deepEqual(resolveWorkspaceList({ list: () => [] }, '/fb'), fb('/fb'), '注册表为空 → fallback（不静默清零用量）')
  assert.deepEqual(resolveWorkspaceList({ list: () => { throw new Error('boom') } }, '/fb'), fb('/fb'), '注册表抛异常 → fallback')
  assert.deepEqual(
    resolveWorkspaceList({ list: () => [{ title: '废条目' }] }, '/fb'),
    fb('/fb'),
    '条目无可用 path → 全废按空清单处理 → fallback')
  // fallback 自身也要有兜底：空串 → 空清单（调用方 index 保证至少一项，这里只锁纯函数边界）
  assert.deepEqual(resolveWorkspaceList({ list: () => [{ path: '/ok' }] }, ''), [{ path: '/ok', title: 'ok' }])
})

/* ───────────── AC1：多工作区聚合可区分 ───────────── */

test('aggregateAll: 两工作区聚合——summary 求和、同票号跨区不覆盖、逐区可区分、days 合并', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aw-agg-'))
  try {
    const ws1 = await buildWorkspace(root, 'ws-1', ['WI-2026-0001', 'WI-2026-0002'], [
      { id: 'a1', label: 'dev / WI-2026-0001 implement', preset: 'dh-aw-dev', inputTokens: 100, outputTokens: 20, at: AT },
      { id: 'a2', label: 'qa / WI-2026-0002 验收', preset: 'dh-aw-qa', inputTokens: 40, outputTokens: 5, at: AT },
    ])
    const ws2 = await buildWorkspace(root, 'ws-2', ['WI-2026-0001', 'WI-2026-0003'], [
      { id: 'b1', label: 'dev / WI-2026-0001 implement', preset: 'dh-aw-dev', inputTokens: 200, outputTokens: 50, at: AT },
      { id: 'b2', label: 'pm / WI-2026-0003 澄清', preset: 'dh-aw-pm', inputTokens: 30, outputTokens: 2, at: AT },
    ])
    const workspaces = [{ path: ws1, title: 'ws-1' }, { path: ws2, title: 'ws-2' }]
    const out = aggregateAll({ home: root, workspaces, cache: new Map() })

    // summary 聚合两区：sessions 4，ticket in 100+40+200+30=370，out 20+5+50+2=77，calls 4
    assert.equal(out.summary.sessions, 4)
    assert.equal(out.summary.ticketInputTokens, 370)
    assert.equal(out.summary.ticketOutputTokens, 77)
    assert.equal(out.summary.ticketCalls, 4)

    // 跨区同票号：WI-2026-0001 两区各一条实例，workspace 维度可区分、互不覆盖
    const dup = out.tickets.filter((t) => t.id === 'WI-2026-0001')
    assert.equal(dup.length, 2, '同票号在两区 = 两条工作区实例（复合维度，防覆盖）')
    const p1 = dup.find((t) => t.workspacePath === ws1)
    const p2 = dup.find((t) => t.workspacePath === ws2)
    assert.ok(p1 && p2, '两条实例各带 workspacePath')
    assert.equal(p1.inputTokens, 100)
    assert.equal(p2.inputTokens, 200, 'ws-2 的 WI-2026-0001 不被 ws-1 覆盖')
    assert.equal(p1.workspace, 'ws-1')
    assert.equal(p2.workspace, 'ws-2')
    for (const t of dup) {
      for (const r of t.runs) assert.ok(r.workspace && r.workspacePath, '棒次同样携带工作区维度')
    }

    // 工单总数：0001×2 + 0002 + 0003 = 4 条实例；meta 来自本区 roster
    assert.equal(out.tickets.length, 4)
    const t2 = out.tickets.find((t) => t.id === 'WI-2026-0002')
    assert.equal(t2.meta.title, 'ws-1 的 WI-2026-0002', 'meta 取自所属工作区 roster')

    // workspaces[] 逐区摘要：可按工作区区分
    assert.equal(out.workspaces.length, 2)
    const w1 = out.workspaces.find((w) => w.path === ws1)
    const w2 = out.workspaces.find((w) => w.path === ws2)
    assert.equal(w1.sessions, 2)
    assert.equal(w2.sessions, 2)
    assert.equal(w1.ticketInputTokens, 140, 'ws-1 工单 in 100+40')
    assert.equal(w2.ticketInputTokens, 230, 'ws-2 工单 in 200+30')
    assert.ok(w1.sessionsDir && w1.ticketsDir, '逐区目录在场')

    // days 合并：同日四棒次 → 单桶求和 (100+20)+(40+5)+(200+50)+(30+2)=447
    assert.equal(out.days.length, 1)
    assert.equal(out.days[0].ticketTokens, 447)
    assert.equal(out.days[0].ticketCalls, 4)

    // scanned 总计
    assert.equal(out.scanned, 4)
  } finally { await rm(root, { recursive: true, force: true }) }
})

/* ───────────── AC2：单工作区行为回归不变 ───────────── */

test('aggregateAll: 单工作区输出与现行 foldAll+attribute 逐字段等价（回归锁）', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aw-agg-'))
  try {
    const { readTicketRoster, foldAll, attribute } = await import('../lib/fold.js')
    const ws = await buildWorkspace(root, 'solo', ['WI-2026-0002'], [
      { id: 'a2', label: 'qa / WI-2026-0002 验收', preset: 'dh-aw-qa', inputTokens: 40, outputTokens: 5, at: AT },
    ])
    const workspaces = [{ path: ws, title: 'solo' }]
    const out = aggregateAll({ home: root, workspaces, cache: new Map() })

    // 现行单区路径：同一 fixture 走旧原语
    const roster = readTicketRoster(join(ws, 'tickets'))
    const legacy = attribute(foldAll({ sessionsDir: workspaceSessionDir(root, ws), roster, cache: new Map() }).sessions, roster)

    const mine = out.tickets.find((t) => t.id === 'WI-2026-0002')
    const ref = legacy.tickets.find((t) => t.id === 'WI-2026-0002')
    assert.equal(mine.inputTokens, ref.inputTokens)
    assert.equal(mine.outputTokens, ref.outputTokens)
    assert.equal(mine.calls, ref.calls)
    assert.equal(mine.runs.length, ref.runs.length)
    assert.equal(mine.roles.qa.runs, ref.roles.qa.runs)
    assert.equal(mine.meta.title, ref.meta.title)
    assert.equal(out.summary.sessions, legacy.summary.sessions)
    assert.equal(out.summary.ticketInputTokens, legacy.summary.ticketInputTokens)
    assert.equal(out.days[0].ticketTokens, legacy.days[0].ticketTokens)
    // 单区实例同样带工作区维度（新增字段，不改既有数值字段）
    assert.equal(mine.workspace, 'solo')
    assert.equal(mine.workspacePath, ws)
    // 逐区摘要就是该区的全部
    assert.equal(out.workspaces.length, 1)
    assert.equal(out.workspaces[0].path, ws)
    assert.equal(out.workspaces[0].sessions, legacy.summary.sessions)
  } finally { await rm(root, { recursive: true, force: true }) }
})

/* ───────────── 缓存命名空间化：跨区同名会话不串数据 ───────────── */

test('aggregateAll: 两区同名会话目录经命名空间缓存互不串写；namespacedCache 前缀语义', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aw-agg-'))
  try {
    const ws1 = await buildWorkspace(root, 'w1', ['WI-2026-0001'], [
      { id: 'dup-s', label: 'dev / WI-2026-0001', preset: 'dh-aw-dev', inputTokens: 111, outputTokens: 1, at: AT },
    ])
    const ws2 = await buildWorkspace(root, 'w2', ['WI-2026-0001'], [
      { id: 'dup-s', label: 'dev / WI-2026-0001', preset: 'dh-aw-dev', inputTokens: 222, outputTokens: 2, at: AT },
    ])
    const cache = new Map()
    const out = aggregateAll({ home: root, workspaces: [{ path: ws1, title: 'w1' }, { path: ws2, title: 'w2' }], cache })
    const dup = out.tickets.filter((t) => t.id === 'WI-2026-0001')
    assert.equal(dup.length, 2)
    const in1 = dup.find((t) => t.workspacePath === ws1)
    const in2 = dup.find((t) => t.workspacePath === ws2)
    assert.equal(in1.inputTokens, 111, '同名会话目录不被另一区数据串写')
    assert.equal(in2.inputTokens, 222)
    // 缓存键带区前缀，两份都在
    assert.equal(cache.size, 2)
    assert.equal(in1.runs.length, 1)
    assert.equal(in2.runs.length, 1)

    // namespacedCache 直接契约
    const under = new Map()
    const ns = namespacedCache(under, 'w1/')
    ns.set('s9', { v: 7 })
    assert.deepEqual(under.get('w1/s9'), { v: 7 }, '写入落在带前缀的键上')
    assert.equal(under.get('s9'), undefined)
    assert.equal(ns.get('s9').v, 7, '读取按前缀解回')
  } finally { await rm(root, { recursive: true, force: true }) }
})

/* ───────────── AC3：CSV 工作区列 ───────────── */

test('ticketsCsv: workspace 首列在场；行数=工单数+表头；防注入转义保持现行语义', () => {
  const data = {
    tickets: [
      { id: 'WI-2026-0001', workspace: '主工作区', workspacePath: '/a', meta: { title: '甲', size: 'S', status: 'implementing' }, runs: [{}, {}], inputTokens: 100, outputTokens: 20, calls: 2, roles: { dev: { inputTokens: 100 } }, first: AT, last: AT },
      { id: 'WI-2026-0001', workspace: '第二区', workspacePath: '/b', meta: { title: '乙', size: 'M', status: 'done' }, runs: [{}], inputTokens: 200, outputTokens: 50, calls: 1, roles: {}, first: null, last: null },
      { id: 'WI-2026-0009', workspace: '主工作区', workspacePath: '/a', meta: { title: '=cmd|&c, "x"\n', size: '', status: '' }, runs: [], inputTokens: 0, outputTokens: 0, calls: 0, roles: {}, first: null, last: null },
    ],
  }
  const csv = ticketsCsv(data)
  const lines = csv.split('\n')
  assert.equal(lines.length, 5, '表头 + 3 行（第三行 title 含内嵌换行，引号包裹内物理占 2 行）')
  const head = lines[0].split(',')
  assert.equal(head[0], 'workspace', 'workspace 是第一列（AC3）')
  assert.equal(head[1], 'ticket', 'ticket 第二列')
  assert.ok(head.includes('input_tokens') && head.includes('last'), '既有列保留')
  // 每行首字段 = 工单实例的 workspace
  assert.equal(lines[1].split(',')[0], '主工作区')
  assert.equal(lines[2].split(',')[0], '第二区')
  assert.ok(lines[3].startsWith('主工作区,WI-2026-0009,'), '第三行实例行起始字段正确')
  // 同票号两区各自成行，不合并不覆盖
  assert.ok(lines[1].includes('WI-2026-0001') && lines[2].includes('WI-2026-0001'))
  // 防公式注入：=开头 → 前缀撇号；含逗号/引号/换行 → 引号包裹并双写引号（现行 esc 语义）
  const injected = lines[3]
  assert.ok(injected.startsWith(`'${'=cmd'}`) || injected.includes(`"'=cmd`), '= 开头被中和')
  assert.ok(injected.includes('""'), '引号双写')
  // 单工作区快照同样有 workspace 列（契约恒定）
  const single = ticketsCsv({ tickets: [{ id: 'WI-2026-0002', workspace: 'solo', workspacePath: '/s', meta: { title: '丙', size: 'S', status: 'done' }, runs: [{}], inputTokens: 40, outputTokens: 5, calls: 1, roles: {}, first: AT, last: AT }] })
  assert.equal(single.split('\n')[0].split(',')[0], 'workspace')
  assert.equal(single.split('\n').length, 2)
})
