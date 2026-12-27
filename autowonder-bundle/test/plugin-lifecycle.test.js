/**
 * WI-2026-0041 — apply() must return a combined disposer that releases HOST-level
 * registrations. webServer is a host service: its /autowonder prefix survives this plugin's
 * context, so the previously dropped disposer made every set_plugin disable→enable cycle
 * collide with "duplicate prefix route". These tests lock the lifecycle contract at stub
 * level: apply → register exactly once → dispose → the host disposer ran → apply again is
 * legal. ctx-scoped registrations (tools.register ×6, ctx.effect ×2) stay OUT of the host
 * list — they die with the context by Cordis contract.
 * Run: node --test test/plugin-lifecycle.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

// Deterministic: never let a stray DSH_PROFILE_DIR spin up real fs.watchers under test.
process.env.AUTOWONDER_NO_SELF_RELOAD = process.env.AUTOWONDER_NO_SELF_RELOAD || '1'

import { apply } from '../index.js'

/** Stub ctx: records every registration; webServer.register hands back a counted fake disposer. */
function makeStubCtx() {
  const calls = { tools: [], web: [], effects: [], disposed: [] }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get() { return undefined },
    emit() {},
    on() { return () => {} },
    effect(fn, name) { calls.effects.push({ fn, name, ran: 0 }) },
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

/* ───────────── registration shape ───────────── */

test('apply registers the board routes exactly once and returns a callable disposer', () => {
  const { ctx, calls } = makeStubCtx()
  const dispose = apply(ctx, {})
  assert.equal(typeof dispose, 'function', 'apply returns a disposer (the hot-reload contract)')
  assert.equal(calls.web.length, 1, 'exactly one webServer.register call')
  assert.equal(calls.web[0].path, '/autowonder')
  assert.equal(calls.web[0].kind, 'prefix')
  assert.equal(calls.web[0].auth, 'required')
  assert.equal(calls.disposed[0], 0, 'host disposer untouched while the plugin is loaded')
})

test('ctx-scoped registrations keep their Cordis lifecycle and are not folded into the host disposer', () => {
  const { ctx, calls } = makeStubCtx()
  const dispose = apply(ctx, {})
  assert.equal(calls.tools.length, 6, 'six tools.register calls (ctx scope, die with the context)')
  assert.equal(calls.effects.length, 2, 'change bus + self-reload cleanups live on ctx.effect')
  assert.ok(calls.effects.some((e) => /ticket change bus/i.test(e.name)))
  assert.ok(calls.effects.some((e) => /self-reload/i.test(e.name)))
  dispose()
  assert.ok(calls.effects.every((e) => e.ran === 0), 'the host disposer never fires ctx effects')
})

/* ───────────── the regression: dispose actually releases the prefix ───────────── */

test('dispose releases the host registration exactly once and stays idempotent', () => {
  const { ctx, calls } = makeStubCtx()
  const dispose = apply(ctx, {})
  assert.equal(calls.disposed[0], 0)
  dispose()
  assert.equal(calls.disposed[0], 1, 'the fake host disposer ran exactly once')
  dispose()
  assert.equal(calls.disposed[0], 1, 'repeat disposal is a no-op (splice-guard)')
})

test('after dispose, a second apply re-registers cleanly — no duplicate-prefix collision', () => {
  const { ctx, calls } = makeStubCtx()
  const first = apply(ctx, {})
  first()
  assert.equal(calls.disposed[0], 1, 'first registration fully released before re-apply')

  const second = apply(ctx, {})
  assert.equal(calls.web.length, 2, 'second apply registered again (host accepted it)')
  assert.equal(calls.web[1].path, '/autowonder')
  assert.equal(calls.disposed[1], 0, 'second registration is live')

  second()
  assert.equal(calls.disposed[0], 1, 'disposers are independent — first stays released')
  assert.equal(calls.disposed[1], 1, 'second registration released by its own disposer')
})
