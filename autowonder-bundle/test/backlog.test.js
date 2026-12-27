/**
 * WI-2026-0031 — 待办池（tickets/_backlog.md，文件即状态）：
 * 1. 纯解析/回写（parseBacklog/serializeBacklog）：S/M 条目与「已开票」登记行、受管区块外
 *    逐字保留、尾部空行保留、openedAppend 落点（有区追加/无区建在归档前）；
 * 2. /backlog 四端点 CRUD（隔离 tmpdir workspace + 真实默认 deps）：缺文件骨架化、
 *    description 必填、缺省 P2/solo、P 排序、PATCH/DELETE 与 ERR_BACKLOG_UNKNOWN；
 * 3. POST /backlog/open：与值守 S2 同参数开票（mock initTicket/transition 断言参数与 modes
 *    注入）、首棒 transition（intake/intake/dispatcher）、已开票登记落盘与状态翻转、防重、
 *    P0/授权类拒绝（S2 同款判定，不动文件）、M 条目 fullchain 缺省、真实 store 全链。
 * Run: node --test test/backlog.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { handle, handleSafe, defaultDeps, parseBacklog, serializeBacklog } from '../lib/routes.js'

const q = (obj) => new URLSearchParams(obj)

/** 仿 tickets/_backlog.md 真实结构的最小夹具（S 表 + 暂存区 + M 表 + 已开票 + 归档）。 */
const FIXTURE = `# 待办池（值守彻夜消化模式 · 2026-12-27 01:10 整理）

> 维护规则：值守循环每轮按优先级取 S 条目自动开票（判定表齐备）全链推进；M 条目待需求方专票会话；【条件票】四出口 C 暂存；已完成条目移至文末归档。

## 待消化（S 条目，值守按序自动开票）

| 优先级 | 规模 | squad | 标题 | 来源 |
|---|---|---|---|---|
| P1 | S | solo | 测试条目一（P1 应排最前） | 工单 |
| P2 | S | solo | 测试条目二 | 观察项 |

## 暂存（【条件票】四出口 C，触发前不开）

| 条件 | 标题 | 触发器 |
|---|---|---|
| type→squad 硬映射 | 判定表落地后观察 | 错误 ≥3 次 |

## 待专票会话（M 条目，需求方看板按钮开启）

| 优先级 | 规模 | 标题 | 说明 |
|---|---|---|---|
| P2 | M | 测试条目三（M） | 0019 遗留 |

## 已开票

- ~~旧的条目~~ → WI-2026-0028（2026-12-26T10:00:00+08:00 开票）

## 已完成归档
- ~~m2 flake 修复~~ → WI-2026-0028 done（0dc682c）
`

/** 隔离 workspace：tickets/ 目录 + 可选的 _backlog.md 种子；deps 用真实默认（真 fs）。 */
async function world(backlogText) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-backlog-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  if (backlogText != null) await writeFile(join(ws, 'tickets', '_backlog.md'), backlogText)
  const deps = { ...defaultDeps(null) }
  const file = () => readFile(join(ws, 'tickets', '_backlog.md'), 'utf8')
  return { ws, deps, file, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

/* ── 1. 纯解析/回写 ── */

test('parseBacklog：S/M 条目与已开票登记解析（id 位置号、缺列容错、暂存/归档不进输出）', () => {
  const p = parseBacklog(FIXTURE)
  assert.deepEqual(p.entries.map((e) => e.id), ['S-1', 'S-2', 'M-1'])
  const [a, b, m] = p.entries
  assert.equal(a.priority, 'P1')
  assert.equal(a.squad, 'solo')
  assert.equal(a.title, '测试条目一（P1 应排最前）')
  assert.equal(a.source, '工单')
  assert.equal(b.source, '观察项')
  assert.equal(m.size, 'M')
  assert.equal(m.title, '测试条目三（M）')
  assert.equal(m.note, '0019 遗留')
  assert.deepEqual(p.opened, [{ title: '旧的条目', ticketId: 'WI-2026-0028', at: '2026-12-26T10:00:00+08:00 开票' }])
  // 暂存/归档区块的行不出现在任何解析输出里（回写透传）
  assert.ok(!JSON.stringify(p.entries).includes('type→squad'))
})

test('serializeBacklog round-trip：改 S-1 优先级，受管区块外逐字保留（含尾部空行与区块顺序）', () => {
  const p = parseBacklog(FIXTURE)
  p.entries.find((e) => e.id === 'S-1').priority = 'P3'
  const text = serializeBacklog(p)
  const p2 = parseBacklog(text)
  assert.equal(p2.entries.find((e) => e.id === 'S-1').priority, 'P3')
  assert.deepEqual(p2.entries.map((e) => e.id), ['S-1', 'S-2', 'M-1'], 'id 与顺序不变')
  // 区块外逐字保留：标题/维护规则/暂存表/归档行
  assert.ok(text.includes('# 待办池（值守彻夜消化模式 · 2026-12-27 01:10 整理）'))
  assert.ok(text.includes('> 维护规则：值守循环每轮'))
  assert.ok(text.includes('| type→squad 硬映射 | 判定表落地后观察 | 错误 ≥3 次 |'))
  assert.ok(text.includes('- ~~m2 flake 修复~~ → WI-2026-0028 done（0dc682c）'))
  // 区块顺序保持：S → 暂存 → M → 已开票 → 归档
  const idx = (s) => text.indexOf(s)
  assert.ok(idx('## 待消化') < idx('## 暂存') && idx('## 暂存') < idx('## 待专票会话') && idx('## 待专票会话') < idx('## 已开票') && idx('## 已开票') < idx('## 已完成归档'))
  // 受管表格与下一标题之间保留空行
  assert.match(text, /\| P2 \| S \| solo \| 测试条目二 \| 观察项 \|\n\n## 暂存/)
})

test('serializeBacklog：openedAppend 追加到「已开票」区；无该区时建在「已完成归档」前', () => {
  const p = parseBacklog(FIXTURE)
  const t1 = serializeBacklog(p, { openedAppend: [{ title: '新条目', ticketId: 'WI-2026-0031', at: '2026-12-27T12:00:00+08:00' }] })
  const p2 = parseBacklog(t1)
  assert.deepEqual(p2.opened.at(-1), { title: '新条目', ticketId: 'WI-2026-0031', at: '2026-12-27T12:00:00+08:00 开票' })
  const minimal = '# 池\n\n## 待消化\n\n| 优先级 | 规模 | squad | 标题 | 来源 |\n|---|---|---|---|---|\n| P2 | S | solo | x | y |\n\n## 已完成归档\n'
  const t2 = serializeBacklog(parseBacklog(minimal), { openedAppend: [{ title: 'x', ticketId: 'WI-2099-0001', at: 't' }] })
  assert.ok(t2.includes('## 已开票'))
  assert.ok(t2.indexOf('## 已开票') < t2.indexOf('## 已完成归档'))
  assert.deepEqual(parseBacklog(t2).entries.map((e) => e.id), ['S-1'], '原表数据不受影响')
})

/* ── 2. 四端点 CRUD ── */

test('GET /backlog：文件缺失 → 200 fileMissing 空列表；缺 workspace → 400', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const ok = await handle({ method: 'GET', path: '/backlog', query: q({ workspace: ws }) }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.fileMissing, true)
    assert.deepEqual(ok.body.entries, [])
    const bad = await handle({ method: 'GET', path: '/backlog', query: q({}) }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /workspace/)
  } finally { await cleanup() }
})

test('POST /backlog：description 必填；缺省 P2/solo；缺文件自动建骨架；GET 回读且按 P 排序', async () => {
  const { ws, deps, cleanup, file } = await world()
  try {
    const bad = await handleSafe({ method: 'POST', path: '/backlog', body: { workspace: ws } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /title/)
    const c1 = await handle({ method: 'POST', path: '/backlog', body: { workspace: ws, title: '第三条', priority: 'P3' } }, deps)
    assert.equal(c1.code, 200)
    assert.equal(c1.body.action, 'created')
    assert.equal(c1.body.entry.priority, 'P3')
    assert.equal(c1.body.entry.squad, 'solo')
    const c2 = await handle({ method: 'POST', path: '/backlog', body: { workspace: ws, title: '第一条', priority: 'P1', squad: 'dev-review', source: '来源A' } }, deps)
    assert.equal(c2.code, 200)
    const list = await handle({ method: 'GET', path: '/backlog', query: q({ workspace: ws }) }, deps)
    assert.equal(list.body.fileMissing, false)
    assert.deepEqual(list.body.entries.map((e) => [e.id, e.priority, e.status]), [['S-2', 'P1', 'open'], ['S-1', 'P3', 'open']], 'P 排序：P1 的 S-2（后加）排在 P3 的 S-1（先加）之前，id 仍按插入序')
    assert.equal(list.body.counts.digest, 2)
    assert.equal(list.body.inFlight, 0)
    const text = await file()
    assert.ok(text.startsWith('# 待办池'), '缺文件时自动建骨架')
    assert.ok(text.includes('| P1 | S | dev-review | 第一条 | 来源A |'))
    assert.ok(text.includes('| P3 | S | solo | 第三条 |  |'))
  } finally { await cleanup() }
})

test('PATCH /backlog：改优先级与标题；未知 id → 400 ERR_BACKLOG_UNKNOWN；坏优先级 → 400；空标题 → 400', async () => {
  const { ws, deps, cleanup, file } = await world(FIXTURE)
  try {
    const bad = await handleSafe({ method: 'PATCH', path: '/backlog', body: { workspace: ws, id: 'S-9', priority: 'P1' } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_BACKLOG_UNKNOWN/)
    const badP = await handleSafe({ method: 'PATCH', path: '/backlog', body: { workspace: ws, id: 'S-1', priority: 'P9' } }, deps)
    assert.equal(badP.code, 400)
    assert.match(badP.body.error, /ERR_BACKLOG_BAD_PRIORITY/)
    const badT = await handleSafe({ method: 'PATCH', path: '/backlog', body: { workspace: ws, id: 'S-1', title: '  ' } }, deps)
    assert.equal(badT.code, 400)
    assert.match(badT.body.error, /ERR_BACKLOG_BAD_TITLE/)
    const upd = await handle({ method: 'PATCH', path: '/backlog', body: { workspace: ws, id: 'S-1', priority: 'P0', title: '改名后' } }, deps)
    assert.equal(upd.code, 200)
    assert.equal(upd.body.action, 'updated')
    assert.ok((await file()).includes('| P0 | S | solo | 改名后 | 工单 |'))
  } finally { await cleanup() }
})

test('DELETE /backlog：删条目后 GET 反映；暂存区块不受影响', async () => {
  const { ws, deps, cleanup, file } = await world(FIXTURE)
  try {
    const del = await handle({ method: 'DELETE', path: '/backlog', query: q({ workspace: ws, id: 'S-2' }) }, deps)
    assert.equal(del.code, 200)
    assert.equal(del.body.action, 'deleted')
    const list = await handle({ method: 'GET', path: '/backlog', query: q({ workspace: ws }) }, deps)
    assert.deepEqual(list.body.entries.map((e) => e.id), ['S-1', 'M-1'])
    assert.ok((await file()).includes('| type→squad 硬映射 |'), '暂存区块逐字保留')
    const bad = await handleSafe({ method: 'DELETE', path: '/backlog', query: q({ workspace: ws, id: 'S-2' }) }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_BACKLOG_UNKNOWN/)
  } finally { await cleanup() }
})

/* ── 3. 立即开票（值守 S2 同参数路径） ── */

/** mock 开票链：记录 initTicket/transition 的全部入参；ticketId 固定便于断言。 */
function openDeps(base) {
  const calls = { init: [], trans: [] }
  const deps = {
    ...base,
    squadsFor: async () => ({ solo: { steps: ['implement', 'testing', 'releasing'], roles: ['dev'] }, fullchain: { steps: ['clarifying'], roles: ['pm'] } }),
    loadModes: async () => [{ id: 'it', builtin: true, squads: ['solo', 'fullchain', 'quickfix'] }],
    initTicket: async (ws, squads, args, modes) => { calls.init.push({ ws, squads, args, modes }); return { action: 'created', id: 'WI-2099-4001', warnings: [], fm: {} } },
    transition: async (ws, args) => { calls.trans.push(args); return { id: args.id, to: { status: args.status, step: args.step, assignee: args.assignee }, at: 'T' } },
  }
  return { deps, calls }
}

test('POST /backlog/open：S2 同参数（title/squad/size/priority/repo/type + modes 注入）+ 首棒 transition + 登记落盘 + 状态翻转', async () => {
  const { ws, deps: base, cleanup, file } = await world(FIXTURE)
  const { deps, calls } = openDeps(base)
  try {
    const ok = await handle({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id: 'S-1' } }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.action, 'opened')
    assert.deepEqual(ok.body.ticket, { id: 'WI-2099-4001', title: '测试条目一（P1 应排最前）' })
    assert.deepEqual(ok.body.transition.to, { status: 'intake', step: 'intake', assignee: 'dispatcher' })
    // S2 同参数：repo=workspace、squad/size/priority 取自条目、type=feature、modes 注入（DEC-3 同款）
    assert.equal(calls.init.length, 1)
    const { ws: iws, squads, args, modes } = calls.init[0]
    assert.equal(iws, ws)
    assert.equal(args.title, '测试条目一（P1 应排最前）')
    assert.equal(args.squad, 'solo')
    assert.equal(args.size, 'S')
    assert.equal(args.priority, 'P1')
    assert.equal(args.repo, ws)
    assert.equal(args.type, 'feature')
    assert.ok(Array.isArray(modes) && modes[0].id === 'it', 'modes 注入（同 POST /ticket 开票路径）')
    assert.ok(squads.solo, 'squads 注入')
    assert.match(args.body, /待办池 S-1/)
    // 首棒 transition：intake/intake/dispatcher + size + 带 S2/条目溯源的 summary
    assert.equal(calls.trans.length, 1)
    const tr0 = calls.trans[0]
    assert.equal(tr0.id, 'WI-2099-4001')
    assert.equal(tr0.status, 'intake')
    assert.equal(tr0.step, 'intake')
    assert.equal(tr0.assignee, 'dispatcher')
    assert.equal(tr0.size, 'S')
    assert.match(tr0.summary, /S-1/)
    // 已开票登记落盘（文件即状态），GET 状态翻转：待开票 → 已开票→工单链接
    assert.ok((await file()).includes('~~测试条目一（P1 应排最前）~~ → WI-2099-4001'))
    const list = await handle({ method: 'GET', path: '/backlog', query: q({ workspace: ws }) }, deps)
    const row = list.body.entries.find((e) => e.id === 'S-1')
    assert.equal(row.status, 'opened')
    assert.equal(row.ticketId, 'WI-2099-4001')
  } finally { await cleanup() }
})

test('POST /backlog/open 防重：已开票条目再开 → 400 ERR_BACKLOG_ALREADY_OPENED，不二次触发 init', async () => {
  const { ws, deps: base, cleanup } = await world(FIXTURE)
  const { deps, calls } = openDeps(base)
  try {
    const first = await handle({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id: 'S-1' } }, deps)
    assert.equal(first.code, 200)
    const dup = await handleSafe({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id: 'S-1' } }, deps)
    assert.equal(dup.code, 400)
    assert.match(dup.body.error, /ERR_BACKLOG_ALREADY_OPENED/)
    assert.match(dup.body.error, /WI-2099-4001/, '报文回指已开的工单')
    assert.equal(calls.init.length, 1, '单次单条：不重复开票')
  } finally { await cleanup() }
})

test('POST /backlog/open 护栏（S2 同款判定）：P0 与「授权」类拒绝且不动文件', async () => {
  const { ws, deps: base, cleanup, file } = await world(FIXTURE)
  const { deps, calls } = openDeps(base)
  try {
    // PATCH 允许把条目登记为 P0（登记自由），但自动开票拒绝
    await handle({ method: 'PATCH', path: '/backlog', body: { workspace: ws, id: 'S-1', priority: 'P0' } }, deps)
    const before = await file()
    const refused = await handleSafe({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id: 'S-1' } }, deps)
    assert.equal(refused.code, 400)
    assert.match(refused.body.error, /ERR_BACKLOG_AUTH_REQUIRED/)
    assert.equal(calls.init.length, 0, 'P0 不触发开票')
    assert.equal(await file(), before, '拒绝开票不改文件')
    // 授权类：标题带「授权」
    await handle({ method: 'PATCH', path: '/backlog', body: { workspace: ws, id: 'S-1', priority: 'P2', title: '某授权类改造' } }, deps)
    const refused2 = await handleSafe({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id: 'S-1' } }, deps)
    assert.equal(refused2.code, 400)
    assert.match(refused2.body.error, /ERR_BACKLOG_AUTH_REQUIRED/)
    assert.equal(calls.init.length, 0)
  } finally { await cleanup() }
})

test('POST /backlog/open：M 条目 → squad=fullchain（调度员 SKILL 惯例）、size=M；未知 id → ERR_BACKLOG_UNKNOWN', async () => {
  const { ws, deps: base, cleanup } = await world(FIXTURE)
  const { deps, calls } = openDeps(base)
  try {
    const ok = await handle({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id: 'M-1' } }, deps)
    assert.equal(ok.code, 200)
    assert.equal(calls.init[0].args.squad, 'fullchain')
    assert.equal(calls.init[0].args.size, 'M')
    const bad = await handleSafe({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id: 'S-99' } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_BACKLOG_UNKNOWN/)
  } finally { await cleanup() }
})

test('真实 store 全链：POST 加条目 → open 用真 initTicket/transition 建票（intake 首棒）→ GET 已开票', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    await handle({ method: 'POST', path: '/backlog', body: { workspace: ws, title: '真实开票条目', priority: 'P2', squad: 'solo', source: '测试' } }, deps)
    const list = await handle({ method: 'GET', path: '/backlog', query: q({ workspace: ws }) }, deps)
    const id = list.body.entries[0].id
    const ok = await handle({ method: 'POST', path: '/backlog/open', body: { workspace: ws, id } }, deps)
    assert.equal(ok.code, 200, ok.body.error || '')
    const tid = ok.body.ticket.id
    assert.match(tid, /^WI-\d{4}-\d{3,}$/)
    assert.ok(existsSync(join(ws, 'tickets', tid, 'TICKET.md')), 'ticket_init 建票')
    const fmText = await readFile(join(ws, 'tickets', tid, 'TICKET.md'), 'utf8')
    assert.match(fmText, /status: intake/)
    assert.match(fmText, /priority: P2/)
    assert.match(fmText, /squad: solo/)
    assert.match(fmText, /真实开票条目/)
    const log = await readFile(join(ws, 'tickets', tid, 'LOG.md'), 'utf8')
    assert.match(log, /立即开票/)
    assert.match(log, /\| dispatcher \| intake \|/, '首棒 transition 记入 LOG')
    const list2 = await handle({ method: 'GET', path: '/backlog', query: q({ workspace: ws }) }, deps)
    const row = list2.body.entries.find((e) => e.id === id)
    assert.equal(row.status, 'opened')
    assert.equal(row.ticketId, tid)
    assert.equal(list2.body.counts.opened, 1)
  } finally { await cleanup() }
})
