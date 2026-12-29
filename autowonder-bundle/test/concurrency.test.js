/**
 * WI-2026-0036 — GET /concurrency + global active-model-stream estimation.
 *
 * Two layers, mirroring the WI-2026-0024 rule-gaps test shape:
 * 1. Pure functions exported from lib/routes.js: activeModelStreamsOf / concurrencyOf.
 *    The estimation口径 (upper-bound approximation, over-report on purpose): in-flight
 *    tickets ×1 (S and M/L share the same weight) + RESIDENT_MODEL_STREAMS 1 (值守，巡检并入
 *    resident sessions). Three canonical cases: 0 / 3 / 6 in-flight tickets.
 * 2. HTTP route wiring: GET /concurrency aggregates boards across registered workspaces
 *    (skipping missing dirs and throwing boards) → { activeModelStreams, budget, withinBudget }.
 * Run: node --test test/concurrency.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  handle, defaultDeps, activeModelStreamsOf, concurrencyOf,
  CONCURRENCY_BUDGET, RESIDENT_MODEL_STREAMS,
} from '../lib/routes.js'

const q = (obj) => new URLSearchParams(obj)
const ticket = (id, status, size) => ({ id, status, size })

/* ── 1. estimation pure function (three canonical cases: 0 / 3 / 6 in-flight tickets) ── */

test('activeModelStreamsOf: 0 in-flight → resident 1 only (mutation seam: dropping the resident 1 must go red)', () => {
  const out = activeModelStreamsOf({ tickets: [] })
  assert.equal(out, RESIDENT_MODEL_STREAMS, 'estimate carries the named constant')
  assert.equal(out, 1, '0 tickets still reserve the 值守 resident stream — 0 would under-report')
  assert.deepEqual(concurrencyOf({ tickets: [] }), { activeModelStreams: 1, budget: 5, withinBudget: true })
})

test('activeModelStreamsOf: 4 in-flight (S+M+L) → 4+1=5, exactly at budget and still withinBudget (≤ boundary)', () => {
  const payload = { tickets: [ticket('A', 'implementing', 'S'), ticket('B', 'testing', 'M'), ticket('C', 'blocked', 'L'), ticket('D2', 'reviewing', 'M')] }
  assert.equal(activeModelStreamsOf(payload), 5)
  const view = concurrencyOf(payload)
  assert.equal(view.activeModelStreams, 5)
  assert.equal(view.budget, CONCURRENCY_BUDGET)
  assert.equal(view.budget, 5)
  assert.equal(view.withinBudget, true, 'streams == budget (5/5) counts as within: SKILL says ≤5')
})

test('activeModelStreamsOf: 7 in-flight → 7+1=8 over budget; done/cancelled excluded; aggregate shape sums groups', () => {
  const six = [1, 2, 3, 4, 5, 6].map((n) => ticket(`T${n}`, 'implementing', n % 2 ? 'S' : 'M'))
  assert.equal(activeModelStreamsOf({ tickets: six }), 7)
  assert.equal(concurrencyOf({ tickets: six }).withinBudget, false)
  // completed / cancelled tickets occupy no stream
  assert.equal(activeModelStreamsOf({ tickets: [...six, ticket('D1', 'done', 'S'), ticket('D2', 'cancelled', 'L')] }), 7)
  // aggregate shape (what GET /concurrency builds): two workspaces with 2+4 in-flight
  const groups = [
    { workspace: '/w1', title: 'w1', tickets: six.slice(0, 2) },
    { workspace: '/w2', title: 'w2', tickets: six.slice(2) },
  ]
  assert.equal(activeModelStreamsOf({ groups }), 7)
  assert.deepEqual(concurrencyOf({ groups }), { activeModelStreams: 7, budget: 5, withinBudget: false })
})

test('activeModelStreamsOf: junk shapes → null (badge degrade seam); error-row tickets counted on purpose', () => {
  for (const junk of [null, undefined, 42, 'x', {}, { groups: 'no' }, { tickets: 'no' }, { other: 1 }]) {
    assert.equal(activeModelStreamsOf(junk), null, `junk ${JSON.stringify(junk)} → null`)
    assert.equal(concurrencyOf(junk), null)
  }
  // malformed group entries tolerated: null group / tickets null → counted as empty
  assert.equal(activeModelStreamsOf({ groups: [null, { tickets: null }, { tickets: [ticket('A', 'reviewing', 'M')] }] }), 2)
  // board error rows carry no status — they stay in-flight on purpose (宁可高估不低报)
  assert.equal(activeModelStreamsOf({ tickets: [{ id: 'X', error: 'boom' }, ticket('Y', 'done', 'S')] }), RESIDENT_MODEL_STREAMS + 1)
})

/* ── 2. HTTP route wiring ── */

test('GET /concurrency: aggregates boards across workspaces, skips missing dirs and throwing boards; lossless shape', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-conc-'))
  const ws2 = await mkdtemp(join(tmpdir(), 'aw-conc-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  try {
    let boardCalls = 0
    const deps = {
      ...defaultDeps(null),
      listWorkspaces: () => [
        { path: ws, title: 'ws1' }, // real board → 3 in-flight + 2 finished
        { path: join(ws, 'missing'), title: 'gone' }, // existsSync false → never touched
        { path: ws2, title: 'ws2' }, // board throws → skipped, never fatal
      ],
      board: async (w) => {
        if (w === ws2) throw new Error('unreadable workspace')
        boardCalls += 1
        return { workspace: w, tickets: [
          ticket('A', 'implementing', 'S'), ticket('B', 'testing', 'M'), ticket('C', 'reviewing', 'L'),
          ticket('D', 'done', 'S'), ticket('E', 'cancelled', 'M'),
        ] }
      },
    }
    const res = await handle({ method: 'GET', path: '/concurrency', query: q({}) }, deps)
    assert.equal(res.code, 200)
    assert.deepEqual(res.body, { activeModelStreams: 4, budget: 5, withinBudget: true }, '3 in-flight + resident 1')
    assert.equal(boardCalls, 1, 'missing dir never reaches board; throwing workspace skipped')
    assert.equal(JSON.stringify(res.body).includes('undefined'), false, 'lossless JSON')

    // real-store wiring: existing workspace with no tickets → resident-only estimate
    const realDeps = { ...defaultDeps(null), listWorkspaces: () => [{ path: ws, title: 'ws1' }] }
    const real = await handle({ method: 'GET', path: '/concurrency' }, realDeps)
    assert.equal(real.code, 200)
    assert.deepEqual(real.body, { activeModelStreams: 1, budget: 5, withinBudget: true })

    // no usable workspace at all → resident-only estimate, never an error
    const emptyDeps = { ...deps, listWorkspaces: () => [{ path: join(ws, 'missing'), title: 'gone' }] }
    const empty = await handle({ method: 'GET', path: '/concurrency' }, emptyDeps)
    assert.equal(empty.code, 200)
    assert.deepEqual(empty.body, { activeModelStreams: 1, budget: 5, withinBudget: true })
  } finally {
    await rm(ws2, { recursive: true, force: true })
    await rm(ws, { recursive: true, force: true })
  }
})

/* ── 3. WI-2026-0067 — budget 值源接线（契约 §3：主工作区 autowonder.json 现读） ── */

test('concurrencyOf: budget 参数化——不传 = 默认 5（既有调用零改动），传值生效', () => {
  const payload = { tickets: [ticket('A', 'implementing', 'S'), ticket('B', 'testing', 'M'), ticket('C', 'reviewing', 'L')] } // 3 在途 + 常驻 1 = 4
  assert.deepEqual(concurrencyOf(payload), { activeModelStreams: 4, budget: 5, withinBudget: true })
  assert.deepEqual(concurrencyOf(payload, 12), { activeModelStreams: 4, budget: 12, withinBudget: true })
  assert.deepEqual(concurrencyOf(payload, 3), { activeModelStreams: 4, budget: 3, withinBudget: false }, '贴线语义随 budget 走')
  assert.equal(concurrencyOf({ junk: 1 }, 12), null, 'junk 形态仍 null（徽章降级缝隙不受参数影响）')
})

test('GET /concurrency: budget 现读全局单源配置；缺失/损坏/垃圾值回落 5（静默降级，不 400；0110 值源=全局）', async () => {
  const prevData = process.env.AUTOWONDER_DATA_DIR
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-conc-global-'))
  process.env.AUTOWONDER_DATA_DIR = dataDir
  const ws = await mkdtemp(join(tmpdir(), 'aw-conc-cfg-'))
  try {
    const base = {
      ...defaultDeps(null),
      listWorkspaces: () => [{ path: ws, title: 'ws' }],
      board: async () => ({ workspace: ws, tickets: [ticket('A', 'implementing', 'S'), ticket('B', 'testing', 'M')] }), // 2+1=3
    }
    const gpath = join(dataDir, 'config.json')
    // 配置值生效：全局 config.json 在场（平铺形态兼容 normalizeConfig）→ budget=9
    await writeFile(gpath, JSON.stringify({ concurrency: 9, sort: { dim: 'id', dir: 'desc' } }))
    const out = await handle({ method: 'GET', path: '/concurrency', query: q({}) }, base)
    assert.deepEqual(out.body, { activeModelStreams: 3, budget: 9, withinBudget: true })

    // 语义垃圾值：读侧净化 → 回落默认 5（normalizeConfig）
    await writeFile(gpath, JSON.stringify({ concurrency: 0, sort: { dim: 'x' } }))
    assert.equal((await handle({ method: 'GET', path: '/concurrency', query: q({}) }, base)).body.budget, 5)

    // 文件缺失 → 5
    await rm(gpath)
    assert.equal((await handle({ method: 'GET', path: '/concurrency', query: q({}) }, base)).body.budget, 5)

    // 损坏 → 5（徽章 best-effort：配置损坏绝不把看板打成 400）
    await writeFile(gpath, 'oops')
    const corrupt = await handle({ method: 'GET', path: '/concurrency', query: q({}) }, base)
    assert.deepEqual(corrupt.body, { activeModelStreams: 3, budget: 5, withinBudget: true })
  } finally {
    if (prevData === undefined) delete process.env.AUTOWONDER_DATA_DIR
    else process.env.AUTOWONDER_DATA_DIR = prevData
    await rm(dataDir, { recursive: true, force: true })
    await rm(ws, { recursive: true, force: true })
  }
})
