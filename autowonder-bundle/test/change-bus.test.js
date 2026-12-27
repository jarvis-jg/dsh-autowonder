/**
 * WI-2026-0018 ④ — 工单变更上 Cordis 事件总线。
 *
 * store: setChangeBus(fn) 注入总线钩子（默认 null = 零行为变化，onTicketChanged 回调保留兼容）；
 * index.js: apply 里 setChangeBus((e)=>ctx.emit('autowonder/ticket-changed', e))，
 * SSE 端点从 store 私有订阅改为 ctx.on('autowonder/ticket-changed')（随插件卸载自动移除）。
 * 本文件的 mock ctx 只复刻本用到的 Cordis 契约（on 返回 disposer / emit 同步派发 /
 * effect 登记 / tools·webServer.register）。
 * Run: node --test test/change-bus.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1' // apply() 里不得真的起 self-reload 监听

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import { execFileSync } from 'node:child_process'

import { initTicket, transition, handoff, setChangeBus, onTicketChanged, loadSquads } from '../lib/ticket-store.js'
import { apply } from '../index.js'

const EVENT = 'autowonder/ticket-changed'

/** 复刻 SSE/总线测试所需的最小 Cordis ctx。 */
function mockCtx() {
  const listeners = new Map()
  const effects = []
  const registered = { tools: [], web: [] }
  const on = (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, [])
    listeners.get(name).push(fn)
    return () => {
      const l = listeners.get(name) || []
      const i = l.indexOf(fn)
      if (i >= 0) l.splice(i, 1)
      return i >= 0
    }
  }
  return {
    listeners, effects, registered,
    logger: { info() {}, warn() {}, error() {} },
    get: () => undefined,
    effect: (fn, label) => { effects.push({ fn, label }) },
    on,
    emit: (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) },
    tools: { register: (def, _label) => { registered.tools.push(def.name) } },
    webServer: { register: (r, _label) => { registered.web.push(r) } },
  }
}

async function world() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-bus-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  const repo = join(ws, 'repo')
  execFileSync('git', ['init', '-q', repo])
  const id = 'WI-2099-0301'
  await initTicket(ws, await loadSquads(join(ws, 'squads')), { id, title: 't', squad: 'standard', repo, body: 'b' })
  return { ws, id, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

test('④ setChangeBus 注入：init/transition 事件带 kind/id/status/step 到达总线', async () => {
  const events = []
  const off = setChangeBus((e) => events.push(e)) // 挂在 world() 之前，init 事件也被捕获
  const { ws, id, cleanup } = await world()
  try {
    await transition(ws, { id, status: 'planning', step: 'design+plan', assignee: 'architect', summary: 's' })
    assert.deepEqual(events.map((e) => e.kind), ['init', 'transition'])
    assert.deepEqual(events[0], { kind: 'init', id, status: 'intake', step: 'intake' })
    assert.deepEqual(events[1], { kind: 'transition', id, status: 'planning', step: 'design+plan' })
  } finally { off(); await cleanup() }
})

test('④ 未设置总线（或已卸载）= 零行为变化：写入照常成功、无副作用', async () => {
  const { ws, id, cleanup } = await world()
  try {
    const off = setChangeBus(() => {})
    off() // 立即卸载——等价于默认状态
    const r = await transition(ws, { id, status: 'planning', step: 'design+plan', assignee: 'architect', summary: 's' })
    assert.equal(r.ok !== false, true)
    const text = await readFile(join(ws, 'tickets', id, 'TICKET.md'), 'utf8')
    assert.match(text, /status: planning/)
  } finally { await cleanup() }
})

test('④ 总线监听器抛错不得破坏写入（死订阅者隔离）', async () => {
  const { ws, id, cleanup } = await world()
  const off = setChangeBus(() => { throw new Error('dead bus') })
  try {
    const r = await transition(ws, { id, status: 'planning', step: 'design+plan', assignee: 'architect', summary: 's' })
    assert.equal(r.ok !== false, true, '写入不受死总线影响')
  } finally { off(); await cleanup() }
})

test('④ 兼容：既有 onTicketChanged 回调与总线并行到达（互不替代）', async () => {
  const { ws, id, cleanup } = await world()
  const busEvents = []
  const cbEvents = []
  const offBus = setChangeBus((e) => busEvents.push(e))
  const offCb = onTicketChanged((e) => cbEvents.push(e))
  try {
    await transition(ws, { id, status: 'planning', step: 'design+plan', assignee: 'architect', summary: 's' })
    assert.equal(busEvents.length, 1)
    assert.equal(cbEvents.length, 1)
    assert.equal(busEvents[0].kind, 'transition')
    assert.equal(cbEvents[0].kind, 'transition')
  } finally { offBus(); offCb(); await cleanup() }
})

test('④ index.js apply：store 写盘 → ctx.emit 到达；SSE 端点经 ctx.on 收到同一事件流', async () => {
  const { ws, id, cleanup } = await world()
  const ctx = mockCtx()
  apply(ctx, {})
  // WI-2026-0044: registration lives on ctx.effect — run ONLY the board-routes effect
  // (by stable label); other effects (self-reload watcher) stay dormant in this test.
  const board = ctx.effects.find((e) => e.label === 'autowonder: board-routes')
  assert.ok(board, 'board-routes effect collected by ctx.effect')
  board.fn()
  try {
    assert.ok(ctx.registered.web[0]?.handler, 'apply 经 ctx.effect 注册了 /autowonder webServer 处理器')
    const handler = ctx.registered.web[0].handler

    // SSE 端点：GET /autowonder/events，owner peer
    const writes = []
    const res = {
      statusCode: 0,
      headers: {},
      setHeader(k, v) { this.headers[k] = v },
      write(chunk) { writes.push(String(chunk)) },
      end() {},
    }
    const req = new EventEmitter()
    req.method = 'GET'
    req.url = '/autowonder/events'
    const handlerDone = handler(req, res, { principal: { kind: 'owner' } })
    assert.equal(res.headers['content-type'], 'text/event-stream')
    assert.deepEqual(writes, [': stream open\n\n'], '端点先回一个注释行保持连接活跃')
    await handlerDone

    // AC-4：手动 emit 一个事件 → SSE 能收到
    ctx.emit(EVENT, { kind: 'manual', id })
    assert.ok(writes.some((w) => w.includes('data: {"kind":"manual","id":' + JSON.stringify(id) + '}')), `手动 emit 到达 SSE：${writes}`)

    // 真实链路：store 写盘 → setChangeBus → ctx.emit → ctx.on(SSE) → res.write
    await transition(ws, { id, status: 'planning', step: 'design+plan', assignee: 'architect', summary: 's' })
    assert.ok(writes.some((w) => w.includes('"kind":"transition"') && w.includes('"status":"planning"')), `store 事件到达 SSE：${writes.join(' | ')}`)

    // req close → ctx.on 的 disposer 被调（连接级清理），之后再 emit 不再写入
    const before = writes.length
    req.emit('close')
    ctx.emit(EVENT, { kind: 'after-close', id })
    assert.equal(writes.length, before, 'close 后不再推送')
  } finally { await cleanup() }
})

test('④ handoff 也上总线（≥1 条 handoff 事件；既有 onTicketChanged 路径不受影响）', async () => {
  const { ws, id, cleanup } = await world()
  const events = []
  const off = setChangeBus((e) => events.push(e))
  try {
    await handoff(ws, { id, role: 'dev', step: 'implement', verdict: 'DONE' })
    const kinds = events.filter((e) => e.kind === 'handoff')
    assert.ok(kinds.length >= 1, `handoff 事件到达总线：${JSON.stringify(events)}`)
    assert.equal(kinds[0].id, id)
    // 既有行为备注：notifyTicketChanged 在 handoff 路径被连调两次（疑似历史笔误），
    // 本票不改行为；SSE 会连推两条同一 payload，回归锁以 ≥1 表达。
  } finally { off(); await cleanup() }
})

test('④ 结构断言：SSE 不再从 store 私有订阅（index.js 不 import onTicketChanged）', async () => {
  const index = await readFile(join(import.meta.dirname, '..', 'index.js'), 'utf8')
  assert.doesNotMatch(index, /onTicketChanged/, 'SSE 改走 ctx.on，index.js 不再消费 store 私有监听器')
  assert.match(index, /setChangeBus/, 'apply 里把 store 变更桥到 ctx.emit')
  assert.match(index, /ctx\.on\(/, 'SSE 端点经 ctx.on 订阅（随插件卸载自动移除）')
  assert.match(index, /'autowonder\/ticket-changed'/, '事件名 namespace/action 形态')
})
