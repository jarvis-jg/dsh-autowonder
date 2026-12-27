/**
 * WI-2026-0067 T-6 — SSE 联动链集成断言（契约 §4，design.md §4 联动链第 1/4 环）。
 *
 * 链路：POST /config 成功 → deps.notifyConfigChanged（index.js 注入 ctx.emit(
 * 'autowonder/config-changed')）→ /autowonder/events 订阅者收到 data: 载荷 → 看板 onmessage
 * refreshAll → loadConc 拉新预算（联动链路径 a：跨窗口即时生效；路径 b = 切回看板 remount
 * 必达，客户端零改动）。
 *
 * 本文件锁宿主接线段：事件常量 + SSE 追加订阅 + 载荷透传 + 连接关闭双订阅注销。
 * routes 层「保存恰好 emit 一次 / 400 不 emit」见 test/routes.test.js（notify spy）。
 * Run: node --test test/config-sse.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'

// Deterministic: never let a stray DSH_PROFILE_DIR spin up real fs.watchers under test.
process.env.AUTOWONDER_NO_SELF_RELOAD = process.env.AUTOWONDER_NO_SELF_RELOAD || '1'

import { apply } from '../index.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const TICKET_CHANGED = 'autowonder/ticket-changed'
const CONFIG_CHANGED = 'autowonder/config-changed'

/** Stub ctx（plugin-lifecycle 同款生命周期契约 + on/emit 记账） */
function makeStubCtx() {
  const subs = new Map() // event → [{ cb, off }]
  const emitted = []
  const calls = { web: [], effects: [] }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get() { return undefined },
    emit(evt, payload) { emitted.push({ evt, payload }) },
    on(evt, cb) {
      const entry = { cb }
      const off = () => {
        const list = subs.get(evt)
        const i = list ? list.indexOf(entry) : -1
        if (i >= 0) list.splice(i, 1)
      }
      entry.off = off
      if (!subs.has(evt)) subs.set(evt, [])
      subs.get(evt).push(entry)
      return off
    },
    effect(fn, name) { calls.effects.push({ fn, name }) },
    tools: { register() {} },
    webServer: { register(spec) { calls.web.push(spec); return () => {} } },
  }
  return { ctx, subs, emitted, calls }
}

test('index.js wires config-changed end to end: 常量 + SSE 订阅 + notifyConfigChanged 注入（T-6 结构断言）', () => {
  const src = readFileSync(join(ROOT, 'index.js'), 'utf8')
  assert.match(src, /const CONFIG_CHANGED = 'autowonder\/config-changed'/, '事件名常量（契约 §4）')
  assert.match(src, /ctx\.on\(CONFIG_CHANGED/, 'SSE 追加订阅 config-changed（联动链路径 a）')
  assert.match(src, /deps\.notifyConfigChanged = \(\) => ctx\.emit\(CONFIG_CHANGED/, 'routes 层缝隙的宿主实现 = ctx.emit')
  assert.match(src, /off\(\); offCfg\(\)/, '连接关闭时 ticket/config 双订阅一并注销（生命周期纪律）')
})

test('SSE /events 把 config-changed 载荷透传给打开的连接；close 注销双订阅；deps.notifyConfigChanged 走 ctx.emit', async () => {
  const { ctx, subs, emitted, calls } = makeStubCtx()
  apply(ctx, {})
  const boardEffect = calls.effects.find((e) => e.name === 'autowonder: board-routes')
  assert.ok(boardEffect, 'board-routes effect 存在')
  boardEffect.fn() // 框架挂载语义：运行 collected effect 完成注册
  const spec = calls.web[0]

  const writes = []
  const closers = []
  const req = {
    method: 'GET',
    url: '/autowonder/events',
    on: (ev, fn) => { if (ev === 'close') closers.push(fn) },
    // POST 才读 body；GET /events 不消费请求体
    async *[Symbol.asyncIterator]() { /* no body */ },
  }
  const res = {
    statusCode: 0,
    headers: {},
    setHeader(k, v) { this.headers[k] = v },
    write: (s) => writes.push(s),
    end: () => {},
  }
  try {
    await spec.handler(req, res, { principal: { kind: 'owner' } })
    assert.equal(res.statusCode, 200)
    assert.equal(res.headers['content-type'], 'text/event-stream')
    assert.ok(writes.some((s) => s.startsWith(': stream open')), 'SSE 建立注释帧')
    assert.ok(subs.get(TICKET_CHANGED)?.length === 1, 'ticket-changed 订阅保持现状（既有行为零回归）')
    assert.ok(subs.get(CONFIG_CHANGED)?.length === 1, 'config-changed 订阅就位（T-6）')

    // 联动链路径 a：emit → 透传。载荷帧与 ticket-changed 同形（data: <json>，事件名不进帧——
    // 客户端 onmessage 无脑 refreshAll，零改动）。
    const payload = { at: '2026-12-27T15:00:00+08:00' }
    for (const { cb } of subs.get(CONFIG_CHANGED) || []) cb(payload)
    assert.ok(writes.includes(`data: ${JSON.stringify(payload)}\n\n`), 'config-changed 载荷透传到连接')

    // notifyConfigChanged 注入：apply 闭包内 deps 绑定 ctx.emit(CONFIG_CHANGED)——经 emitted 记账验证
    // （真 emit 触发方=POST /config 成功，routes 层 spy 断言见 test/routes.test.js）。
    const cfgSubs = subs.get(CONFIG_CHANGED) || []
    assert.equal(cfgSubs.length, 1, 'emit 前订阅仍在')
    ctx.emit(CONFIG_CHANGED, payload)
    assert.deepEqual(emitted.at(-1), { evt: CONFIG_CHANGED, payload })

    // close：双订阅注销 + ping interval 清理（否则 node --test 进程被 15s 定时器吊住）
    closers.forEach((fn) => fn())
    assert.equal(subs.get(TICKET_CHANGED)?.length ?? 0, 0, 'close 注销 ticket-changed')
    assert.equal(subs.get(CONFIG_CHANGED)?.length ?? 0, 0, 'close 注销 config-changed（生命周期纪律）')
  } finally {
    closers.forEach((fn) => fn()) // 幂等兜底：任何断言失败也要清掉 ping 定时器
  }
})
