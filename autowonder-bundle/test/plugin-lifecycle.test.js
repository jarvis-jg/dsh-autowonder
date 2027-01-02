/**
 * WI-2026-0044 — the board's webServer registration must live on the ctx.effect lifecycle.
 * Evidence from 2026-12-27: the framework does NOT call apply's return value as a disposer —
 * a combined disposer returned from apply was dead code and every set_plugin disable→enable
 * cycle still collided with "duplicate prefix route". The working pattern (digital-humans
 * plugin, two clean cycles the same day) is ctx.effect(() => ctx.webServer.register(...)):
 * the framework collects the effect's cleanup and runs it on plugin unload.
 * These tests lock the real contract: apply registers via ctx.effect; invoking the collected
 * cleanup releases the host route; a second apply after cleanup re-registers cleanly.
 * Run: node --test test/plugin-lifecycle.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Deterministic: never let a stray DSH_PROFILE_DIR spin up real fs.watchers under test.
process.env.AUTOWONDER_NO_SELF_RELOAD = process.env.AUTOWONDER_NO_SELF_RELOAD || '1'

import { apply } from '../index.js'

/**
 * Stub ctx that mirrors the Cordis lifecycle contract: ctx.effect collects a registration
 * callback + name; running the returned cleanup later must release the host registration.
 */
function makeStubCtx() {
  const calls = { tools: [], web: [], effects: [], disposed: [] }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get() { return undefined },
    emit() {},
    on() { return () => {} },
    effect(fn, name) { calls.effects.push({ fn, name }) },
    tools: { register(def, label) { calls.tools.push(label ?? def?.name) } },
    webServer: {
      register(spec) {
        calls.web.push(spec)
        const i = calls.web.length - 1
        calls.disposed[i] = 0
        return () => { calls.disposed[i] += 1 }
      },
    },
  }
  return { ctx, calls }
}

/** Run one collected effect and keep its cleanup for later assertions. */
function mountEffect(effect) {
  const cleanup = effect.fn()
  return { cleanup }
}

/* ───────────── registration shape ───────────── */

test('apply registers the board routes via ctx.effect (the framework-honored lifecycle)', () => {
  const { ctx, calls } = makeStubCtx()
  apply(ctx, {})
  const boardEffect = calls.effects.find((e) => e.name === 'autowonder: board-routes')
  assert.ok(boardEffect, 'board-routes registration goes through ctx.effect with a stable label')
  assert.equal(typeof boardEffect.fn, 'function')
  // Not yet registered: ctx.effect only COLLECTS; the framework invokes it at mount.
  assert.equal(calls.web.length, 0, 'no direct webServer.register outside ctx.effect')
})

test('running the collected effect registers exactly one prefix route with the board spec', () => {
  const { ctx, calls } = makeStubCtx()
  apply(ctx, {})
  const boardEffect = calls.effects.find((e) => e.name === 'autowonder: board-routes')
  const { cleanup } = mountEffect(boardEffect)
  assert.equal(typeof cleanup, 'function', 'webServer.register hands back a disposer')
  assert.equal(calls.web.length, 1, 'exactly one webServer.register call')
  assert.equal(calls.web[0].path, '/autowonder')
  assert.equal(calls.web[0].kind, 'prefix')
  assert.equal(calls.web[0].auth, 'required')
  assert.equal(calls.disposed[0], 0, 'host disposer untouched while the plugin is loaded')
})

/* ───────────── the regression: cleanup actually releases the prefix ───────────── */

test('the collected cleanup releases the host registration exactly once (idempotent via host)', () => {
  const { ctx, calls } = makeStubCtx()
  apply(ctx, {})
  const boardEffect = calls.effects.find((e) => e.name === 'autowonder: board-routes')
  const { cleanup } = mountEffect(boardEffect)
  cleanup()
  assert.equal(calls.disposed[0], 1, 'the fake host disposer ran exactly once')
  cleanup()
  assert.equal(calls.disposed[0], 2, 'cleanup itself is single-shot; repeat calls pass through to the host (framework guards re-runs)')
})

test('after cleanup, a second apply + effect run re-registers cleanly — no duplicate-prefix collision', () => {
  const { ctx, calls } = makeStubCtx()
  apply(ctx, {})
  const first = calls.effects.find((e) => e.name === 'autowonder: board-routes')
  mountEffect(first).cleanup()
  assert.equal(calls.disposed[0], 1, 'first registration fully released before re-apply')

  apply(ctx, {})
  const second = calls.effects.find((e) => e.name === 'autowonder: board-routes' && e !== first)
  mountEffect(second)
  assert.equal(calls.web.length, 2, 'second apply registered again (host accepted it)')
  assert.equal(calls.web[1].path, '/autowonder')
  assert.equal(calls.disposed[1], 0, 'second registration is live')
})

/* ───────────── scope discipline: ctx-scoped registrations stay out of the effect list ───────────── */

test('tools stay on ctx scope; effect list holds exactly the board routes plus bus/self-reload', () => {
  const { ctx, calls } = makeStubCtx()
  apply(ctx, {})
  // WI-2026-0088：新增 ticket_test（用例级结果总账）→ 七个工具；WI-2026-0120：新增 ticket_lessons_health
  // （lessons 只读体检）→ 八个工具；WI-2026-0121：新增 ticket_resume（只读恢复摘要）→ 九个工具，
  // WI-2027-0021：新增 ticket_spawn（专票会话排程，根会话专用）→ 十个工具，全部仍在 ctx scope。
  assert.equal(calls.tools.length, 10, 'ten tools.register calls (ctx scope, die with the context)')
  assert.ok(calls.tools.some((t) => /ticket_spawn/.test(t)), 'ticket_spawn 已注册（label autowonder: ticket_spawn）')
  // WI-2026-0065（ADR-0004 D1）：主行 = 工单核心。mode change bus 随 autowonder-modes 可选行走
  // （关 modes row ⇒ 桥静默，D5）——主行 effect 列表收敛为 ticket change bus + self-reload +
  // board routes 三项，全部 ctx.effect（死随上下文）。
  assert.equal(calls.effects.length, 3, 'ticket change bus + self-reload + board routes, all on ctx.effect')
  assert.ok(calls.effects.some((e) => /ticket change bus/i.test(e.name)))
  assert.ok(!calls.effects.some((e) => /mode change bus/i.test(e.name)), 'mode bus 已迁 autowonder-modes 行（D1/D5），主行不再挂载')
  assert.ok(calls.effects.some((e) => /self-reload/i.test(e.name)))
})
