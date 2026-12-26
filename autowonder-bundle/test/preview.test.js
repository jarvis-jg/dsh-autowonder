/**
 * Unit tests for the preview lifecycle (WI-2026-0014 C3): start (port + PID + log + health poll),
 * stop (process-tree kill, idempotent), status. POSIX-only process semantics (macOS, DR-1).
 * Run: node --test test/preview.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import net from 'node:net'

import { makeRepo } from '../test-support/git-fixture.js'
import { validateProject, saveProject, prepareWorkspace, previewStart, previewStop, previewStatus } from '../lib/project-store.js'
import { initTicket, loadSquads } from '../lib/ticket-store.js'

const ID = 'WI-2099-0001'

/** HTTP server occupying a random free port, used to force ERR_PORT_IN_USE. */
function occupyPort() {
  return new Promise((res) => {
    const s = net.createServer()
    s.listen(0, '127.0.0.1', () => res({ s, port: s.address().port }))
  })
}

const ESRCH = (e) => e && e.code === 'ESRCH'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

/**
 * n7 (WI-2026-0015) group-kill fixture: a node group leader that spawns a middle layer
 * (`sh -c 'sleep 60 & wait'`) which in turn spawns a grandchild (`sleep 60`). The leader writes all
 * three pids to leader-pids.json so the test can assert every layer fell. A shallow tree
 * (sh execs node) cannot distinguish a group kill from a plain single kill — this one can.
 */
const LEADER_SRC = `import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
const middle = spawn('sh', ['-c', 'sleep 60 & wait'], { stdio: 'ignore' })
const grand = await new Promise((res) => {
  const t0 = Date.now()
  const tick = () => {
    const p = spawn('pgrep', ['-P', String(middle.pid)], { stdio: ['ignore', 'pipe', 'ignore'] })
    let buf = ''
    p.stdout.on('data', (d) => { buf += d })
    p.on('close', () => {
      const pid = Number(buf.trim().split('\\n')[0])
      if (Number.isInteger(pid) && pid > 0) return res(pid)
      if (Date.now() - t0 > 5000) return res(0)
      setTimeout(tick, 100)
    })
  }
  tick()
})
await writeFile('leader-pids.json', JSON.stringify({ leader: process.pid, middle: middle.pid, grand }))
setInterval(() => {}, 1000) // stay alive until the group kill collects us
`

/** Temp workspace + serverFixture repo + project (start=node server.js, health=URL) + ticket prepared. */
async function world({ preview } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-pv-'))
  const { root, mainSha } = await makeRepo(ws, { serverFixture: true })
  await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: ID, title: 't', squad: 'standard', repo: root, body: 'b' })
  await saveProject(ws, await validateProject(ws, {
    id: 'demo', name: 'Demo', repo: root, prodBranch: 'main',
    preview: preview || { start: 'node server.js', health: 'http://127.0.0.1:{port}/health' },
  }))
  const r = await prepareWorkspace(ws, ID, { project: 'demo' })
  return {
    ws, root, mainSha, code: r.codeRoot,
    pidFile: join(ws, 'tickets', ID, 'evidence', 'preview.pid'),
    logFile: join(ws, 'tickets', ID, 'evidence', 'preview-server.log'),
    cleanup: () => rm(ws, { recursive: true, force: true }),
  }
}

test('start→healthy→reuse→status→stop: PID/log evidence on disk, process tree dead after stop', async () => {
  const { ws, pidFile, logFile, cleanup } = await world()
  try {
    const st = await previewStart(ws, ID)
    assert.equal(st.running, true)
    assert.equal(st.healthy, true, 'fixture server answers /health via AW_PORT injection')
    assert.ok(Number.isInteger(st.pid) && st.pid > 0)
    assert.ok(st.port > 0)
    assert.equal(st.url, `http://127.0.0.1:${st.port}/health`, '{port} placeholder replaced')
    assert.equal(st.log, 'evidence/preview-server.log')
    assert.ok(existsSync(pidFile), 'PID persisted to evidence/preview.pid')
    assert.ok(existsSync(logFile), 'server output persisted to evidence/preview-server.log')
    assert.match(await readFile(logFile, 'utf8'), /=== start /, 'start separator line written')

    const again = await previewStart(ws, ID)
    assert.equal(again.reused, true, 'alive pid → reuse, never a second instance')
    assert.equal(again.pid, st.pid)

    const su = await previewStatus(ws, ID)
    assert.equal(su.running, true)
    assert.equal(su.pid, st.pid)
    assert.equal(su.port, st.port)
    assert.ok(su.uptimeSec >= 0)

    const sp = await previewStop(ws, ID)
    assert.equal(sp.stopped, true)
    assert.equal(sp.pid, st.pid)
    assert.equal(existsSync(pidFile), false, 'pid file removed after stop')
    assert.throws(() => process.kill(st.pid, 0), ESRCH, 'no residue: process gone')
    assert.equal((await previewStatus(ws, ID)).running, false)
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('start with an occupied explicit port → ERR_PORT_IN_USE', async () => {
  const { ws, cleanup } = await world()
  const { s, port } = await occupyPort()
  try {
    await assert.rejects(() => previewStart(ws, ID, { port }), /ERR_PORT_IN_USE/)
  } finally { s.close(); await cleanup() }
})

test('start without an explicit port auto-allocates a free one (≠ 0)', async () => {
  const { ws, cleanup } = await world()
  try {
    const st = await previewStart(ws, ID)
    assert.ok(st.port > 0, 'OS-assisted port allocation')
    assert.equal(st.healthy, true)
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('start for a project without a start command → ERR_PREVIEW_NO_START', async () => {
  const { ws, root, cleanup } = await world()
  try {
    const id2 = 'WI-2099-0002'
    await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: id2, title: 't2', squad: 'standard', repo: root, body: 'b' })
    await saveProject(ws, await validateProject(ws, { id: 'nosp', name: 'NoSp', repo: root, prodBranch: 'main', preview: {} }))
    await prepareWorkspace(ws, id2, { project: 'nosp' })
    await assert.rejects(() => previewStart(ws, id2), /ERR_PREVIEW_NO_START/)
  } finally { await cleanup() }
})

test('stop without a pid file is idempotent (stopped:false); a dead process surfaces as stale status', async () => {
  const { ws, pidFile, cleanup } = await world()
  try {
    const first = await previewStop(ws, ID)
    assert.equal(first.stopped, false)
    assert.equal(first.reason, 'no pid file')

    const st = await previewStart(ws, ID)
    process.kill(st.pid, 'SIGTERM') // crash without going through stop
    await new Promise((r) => setTimeout(r, 150))
    const su = await previewStatus(ws, ID)
    assert.equal(su.running, false)
    assert.equal(su.stale, true, 'ESRCH → stale flag, pid file kept as evidence')
    assert.ok(existsSync(pidFile))

    const sp = await previewStop(ws, ID)
    assert.equal(sp.stopped, true)
    assert.equal(sp.killed, 'already-dead')
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('health in command form (exit 0) → healthy, no url field', async () => {
  const { ws, cleanup } = await world({ preview: { start: 'node server.js', health: 'exit 0' } })
  try {
    const st = await previewStart(ws, ID)
    assert.equal(st.healthy, true)
    assert.equal(st.url, undefined, 'command-form health does not fabricate a URL')
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('health timing out keeps the process for debugging and reports healthy:false', async () => {
  const { ws, cleanup } = await world({ preview: { start: 'node server.js', health: 'exit 1', readyTimeout: 1200 } })
  try {
    const st = await previewStart(ws, ID)
    assert.equal(st.healthy, false)
    assert.match(st.detail, /健康检查超时/)
    assert.doesNotThrow(() => process.kill(st.pid, 0), 'process kept for troubleshooting (§7.3)')
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

/**
 * m2 (WI-2026-0028): the group-reuse judgment runs on INJECTED liveness probes
 * (deps.alive / deps.groupAlive). The pre-0028 fixture drove a real `sleep 30 &` group and
 * asserted raw kill(pid,0)/kill(-pid,0) outcomes on the dead leader's pid — when the OS recycled
 * that pid, the probe answered EPERM (a foreign group owned it) instead of ESRCH and the case
 * flaked (seen 4×: 0018 QA, 0021/0025 merge smoke; reproduced 2/17 solo runs on this fix ticket).
 * Semantic ruling (evidence/semantics-note.md): EPERM on the group probe means the group is
 * STILL THERE — the fail-closed reading, never "EPERM = group gone". A real-process smoke below
 * keeps the mocks honest (anti-drift).
 */
test('m2 (mocked) dead leader + living member → reuse, never a second instance (deterministic)', async () => {
  const { ws, pidFile, cleanup } = await world({ preview: { start: 'node server.js', health: 'exit 0' } })
  let spawns = 0
  const PID = 987654001 // inert: only the injected probes decide liveness; nothing signals this pid
  try {
    await writeFile(pidFile, `${JSON.stringify({ pid: PID, port: 45987, startedAt: new Date().toISOString(), cmd: 'node server.js', project: 'demo' }, null, 2)}\n`)
    const deps = {
      alive: () => false, // the group leader is gone (the deterministic ESRCH world)
      groupAlive: () => true, // a surviving member keeps the group alive — EPERM ⇒ still there (fail-closed)
      processStart: async () => null, // a dead leader cannot verify lstart → the m3 check abstains (its real path)
      spawn: () => { spawns++; throw new Error('m2: the reuse path must never spawn a second instance') },
    }
    const again = await previewStart(ws, ID, { deps })
    assert.equal(again.reused, true, 'a living group counts as running (m2: no double start)')
    assert.equal(again.pid, PID, 'pid file untouched — no second instance spawned')
    assert.equal(again.running, true)
    assert.equal(spawns, 0, 'reuse never reaches spawn')
    assert.equal(JSON.parse(await readFile(pidFile, 'utf8')).pid, PID, 'the pid file still tracks the original instance')
  } finally { await cleanup() }
})

test('m2 (real-process smoke) `sleep 30 &`: the sh leader exits, the backgrounded member keeps the group alive; reuse still tracks it and stop fells it (anti-drift vs mocks)', async () => {
  const { ws, pidFile, cleanup } = await world({ preview: { start: 'sleep 30 &', health: 'exit 0' } })
  try {
    const first = await previewStart(ws, ID)
    const pid = first.pid
    // The sh leader exits on its own and the sleep member anchors group `pid`. Give the sh 10s to
    // exit (n7: 3s was flaky under machine load) but do NOT assert its raw ESRCH: a recycled
    // leader pid can answer EPERM or even "alive" — exactly the EPERM≠ESRCH hazard this ticket
    // mocks away. The negative probe below is immune: our own sleep pins group `pid` no matter
    // what happens to the leader's pid value.
    const deadline = Date.now() + 10000
    while (Date.now() < deadline && alive(pid)) await sleep(50)
    assert.doesNotThrow(() => process.kill(-pid, 0), 'the backgrounded sleeper keeps the group alive (real group, not mocked)')
    const again = await previewStart(ws, ID)
    assert.equal(again.reused, true, 'a living group counts as running (m2: no double start)')
    assert.equal(again.pid, pid, 'pid file untouched — no second instance spawned')
    assert.equal(again.running, true)
    const sp = await previewStop(ws, ID)
    assert.equal(sp.stopped, true, 'stop fells the surviving group member too')
    assert.equal(sp.killed, 'group', 'the group kill ran (not the already-dead shortcut)')
    assert.equal(existsSync(pidFile), false, 'pid file removed after stop')
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('n7 stop fells a three-layer tree (node leader → sh middle → sleep grandchild): every layer ESRCH', async () => {
  const { ws, code, cleanup } = await world({ preview: { start: 'node leader.js', health: 'exit 0' } })
  let st
  try {
    await writeFile(join(code, 'leader.js'), LEADER_SRC)
    st = await previewStart(ws, ID)
    const pidsFile = join(code, 'leader-pids.json')
    const deadline = Date.now() + 8000
    let pids = null
    while (Date.now() < deadline && !pids) {
      if (existsSync(pidsFile)) pids = JSON.parse(await readFile(pidsFile, 'utf8'))
      else await sleep(100)
    }
    assert.ok(pids, 'the fixture reported its three pids in time')
    assert.equal(pids.leader, st.pid, 'the preview pid IS the node group leader')
    assert.ok(Number.isInteger(pids.middle) && pids.middle > 0, 'middle layer (sh) spawned')
    assert.ok(Number.isInteger(pids.grand) && pids.grand > 0, 'grandchild (sleep) spawned by the middle layer')
    for (const p of [pids.leader, pids.middle, pids.grand]) {
      assert.doesNotThrow(() => process.kill(p, 0), `layer ${p} alive before stop`)
    }
    const sp = await previewStop(ws, ID)
    assert.equal(sp.stopped, true)
    assert.equal(sp.killed, 'group', 'the group kill reported itself (not a single kill)')
    for (const p of [pids.leader, pids.middle, pids.grand]) {
      assert.throws(() => process.kill(p, 0), ESRCH, `layer ${p} fell with the group — a single-kill implementation cannot pass this`)
    }
    assert.throws(() => process.kill(-st.pid, 0), ESRCH, 'the whole process group is gone')
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('m3 stop with a start-time mismatch treats the pid as stale: never killed, pid file cleared, stopped:false', async () => {
  const { ws, pidFile, cleanup } = await world()
  let first
  try {
    first = await previewStart(ws, ID)
    // the m3 window made real: pid file survived (machine reboot / pid recycled) and no longer
    // describes the live process — the real `ps lstart` comparison must refuse to kill it
    const forged = { ...JSON.parse(await readFile(pidFile, 'utf8')), startedAt: '2001-01-01T00:00:00+08:00' }
    await writeFile(pidFile, `${JSON.stringify(forged, null, 2)}\n`)
    const sp = await previewStop(ws, ID)
    assert.equal(sp.stopped, false, 'mismatched lstart → stale pid, never killed')
    assert.match(`${sp.reason || ''} ${sp.detail || ''}`, /陈旧|stale/)
    assert.doesNotThrow(() => process.kill(first.pid, 0), 'the (possibly unrelated) live process is untouched')
    assert.equal(existsSync(pidFile), false, 'stale pid file cleared as part of the refusal')
  } finally {
    if (first) { try { process.kill(-first.pid, 'SIGKILL') } catch { /* already gone */ } }
    await cleanup()
  }
})

test('m3 start with a stale pid file does not reuse: a fresh instance spawns and reclaims the pid file', async () => {
  const { ws, pidFile, cleanup } = await world()
  let first
  try {
    first = await previewStart(ws, ID)
    const forged = { ...JSON.parse(await readFile(pidFile, 'utf8')), startedAt: '2001-01-01T00:00:00+08:00' }
    await writeFile(pidFile, `${JSON.stringify(forged, null, 2)}\n`)
    const second = await previewStart(ws, ID)
    assert.notEqual(second.pid, first.pid, 'stale pid → reuse refused, a fresh instance spawned')
    assert.notEqual(second.reused, true, 'refusal is explicit, not a silent reuse')
    assert.match(second.detail || '', /陈旧|stale/, 'detail explains the stale-pid refusal')
    assert.equal(JSON.parse(await readFile(pidFile, 'utf8')).pid, second.pid, 'pid file now tracks the fresh instance')
    assert.doesNotThrow(() => process.kill(first.pid, 0), 'the unrelated first process is never touched by the fresh start')
  } finally {
    await previewStop(ws, ID).catch(() => {}) // collect the fresh (second) instance
    if (first) { try { process.kill(-first.pid, 'SIGKILL') } catch { /* already gone */ } }
    await cleanup()
  }
})

test('m4 concurrent starts are serialized per ticket: exactly one spawns, the other reuses it', async () => {
  const { ws, logFile, cleanup } = await world()
  let winner
  try {
    const [a, b] = await Promise.all([previewStart(ws, ID), previewStart(ws, ID)])
    winner = a.reused ? b : a // the instance that actually spawned
    const reuser = a.reused ? a : b
    assert.equal(reuser.reused, true, 'the second start reuses the instance the first one spawned')
    assert.equal(reuser.pid, winner.pid, 'both callers point at the one real instance')
    const seps = (await readFile(logFile, 'utf8')).match(/=== start /g) || []
    assert.equal(seps.length, 1, `only one spawn separator in the server log, got ${seps.length}`)
    assert.equal((await previewStatus(ws, ID)).running, true)
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})
