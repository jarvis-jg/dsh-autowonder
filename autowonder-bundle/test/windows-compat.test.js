/**
 * WI-2026-0019 (W1/W2/W3/W4) — Windows branches proven end-to-end at the project-store and
 * verifier level with mocked platform/spawn/killTree/runCmd. No real Windows process is ever
 * spawned here (win32 shell/taskkill/PowerShell would not run on macOS); real-machine acceptance
 * is the user's checklist (tickets/WI-2026-0019/evidence/windows-acceptance-checklist.md).
 * POSIX regression red line stays with the existing preview/verify tests — untouched.
 * Run: node --test test/windows-compat.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

import { makeRepo } from '../test-support/git-fixture.js'
import { validateProject, saveProject, prepareWorkspace, previewStart, previewStop } from '../lib/project-store.js'
import { verify } from '../lib/verifier.js'
import { realVerifyDeps } from '../test-support/verify-deps.js'
import { initTicket, loadSquads } from '../lib/ticket-store.js'

const ID = 'WI-2099-0001'
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

/** 与 lib/verifier.js residue 的 tmp 子项同一过滤口径的全局 os.tmpdir() 条目（0089 R-1 快照基线输入）。 */
const RESIDUE_TMP_RE = /^(aw-red-|wi-)/
const scanTmpEntries = async () => (await readdir(tmpdir())).filter((x) => RESIDUE_TMP_RE.test(x))

/** Temp workspace + repo + project + prepared ticket (same shape as preview.test's world). */
async function world({ preview } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-win-'))
  const { root } = await makeRepo(ws, { serverFixture: true })
  await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: ID, title: 't', squad: 'standard', repo: root, body: 'b' })
  await saveProject(ws, await validateProject(ws, {
    id: 'demo', name: 'Demo', repo: root, prodBranch: 'main',
    preview: preview || { start: 'node server.js', health: 'http://127.0.0.1:{port}/health' },
  }))
  const r = await prepareWorkspace(ws, ID, { project: 'demo' })
  return {
    ws, root, code: r.codeRoot,
    pidFile: join(ws, 'tickets', ID, 'evidence', 'preview.pid'),
    cleanup: () => rm(ws, { recursive: true, force: true }),
  }
}

/** Mock child for deps.spawn: records (file, args, opts), answers the minimal surface previewStart touches. */
function mockSpawnFactory(calls, pid = 4321) {
  return (file, args, opts) => { calls.push([file, args, opts]); return { pid, on: () => {}, unref: () => {} } }
}

/** Forge the pid file's startedAt so the REAL start-time comparison sees a recycled pid (m3). */
async function forgeStartedAt(pidFile, when = '2001-01-01T00:00:00+08:00') {
  const forged = { ...JSON.parse(await readFile(pidFile, 'utf8')), startedAt: when }
  await writeFile(pidFile, `${JSON.stringify(forged, null, 2)}\n`)
}

const WIN_UNAVAILABLE = async () => null // win32 PowerShell unavailable → procStartTime null
/** Injected live process time: parseable lstart shape, ~2 years off the forged pid file → real mismatch. */
const LIVE_AT = 'Sun Dec 05 06:07:08 1999'

/* ───────────── W1: platform shell through previewStart ───────────── */

test('W1 win32: previewStart spawns cmd /c with detached+windowsHide (mock spawn), pid file written', async () => {
  const { ws, pidFile, cleanup } = await world({ preview: { start: 'node server.js', health: '' } })
  const calls = []
  try {
    const st = await previewStart(ws, ID, { deps: { platform: 'win32', spawn: mockSpawnFactory(calls) } })
    assert.equal(calls.length, 1, 'exactly one spawn')
    const [file, args, opts] = calls[0]
    assert.equal(file, 'cmd', 'win32 runs the start command via cmd')
    assert.deepEqual(args, ['/c', 'node server.js'])
    assert.equal(opts.detached, true, 'detached kept (Windows: new process group for taskkill /T)')
    assert.equal(opts.windowsHide, true, 'windowsHide per the DR-1 TODO contract')
    assert.equal(st.pid, 4321)
    assert.equal(st.running, true)
    assert.ok(existsSync(pidFile) && JSON.parse(await readFile(pidFile, 'utf8')).pid === 4321, 'pid persisted')
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('W1 posix control: previewStart still spawns sh -c without windowsHide (byte-identical options)', async () => {
  const { ws, cleanup } = await world({ preview: { start: 'sleep 30', health: '' } })
  const calls = []
  try {
    // platform is NOT injected here (defaults to process.platform = darwin): the assertion is
    // about the spawn CALL SHAPE staying byte-identical, so spawn itself is the injected mock.
    await previewStart(ws, ID, { deps: { spawn: mockSpawnFactory(calls) } })
    const [file, args, opts] = calls[0]
    assert.deepEqual([file, args], ['sh', ['-c', 'sleep 30']], 'posix shell unchanged')
    assert.equal(opts.detached, true)
    assert.equal(opts.windowsHide, undefined, 'posix spawn options stay byte-identical (no windowsHide key)')
    assert.ok(opts.env.AW_PORT && opts.env.PORT, 'port env injection unchanged')
  } finally { await cleanup() }
})

/* ───────────── W2: killTree through previewStop ───────────── */

test('W2 win32: previewStop kills through killTree — injected mock gets (pid, {platform}), killed:"taskkill"', async () => {
  const { ws, pidFile, cleanup } = await world()
  let first
  const killCalls = []
  try {
    first = await previewStart(ws, ID)
    const mockKill = async (pid, opts) => { killCalls.push([pid, opts]); return { via: 'taskkill', code: 0, stdout: '', stderr: '' } }
    const sp = await previewStop(ws, ID, { deps: { platform: 'win32', killTree: mockKill, processStart: WIN_UNAVAILABLE } })
    assert.equal(sp.stopped, true)
    assert.equal(sp.pid, first.pid)
    assert.equal(sp.killed, 'taskkill', 'win32 stop reports the taskkill path')
    assert.deepEqual(killCalls, [[first.pid, { platform: 'win32' }]], 'killTree received exactly (pid, {platform})')
    assert.equal(existsSync(pidFile), false, 'pid file cleared after stop')
    assert.match(sp.detail || '', /检测不可用/, 'the abstention (PowerShell unavailable) is disclosed — see W3')
  } finally {
    if (first) { try { process.kill(-first.pid, 'SIGKILL') } catch { /* mock kill left the real process alive */ } }
    await cleanup()
  }
})

test('W2 win32: m3 mismatch still refuses to kill — killTree never called on a stale pid (不杀)', async () => {
  const { ws, pidFile, cleanup } = await world()
  let first
  const killCalls = []
  try {
    first = await previewStart(ws, ID)
    await forgeStartedAt(pidFile)
    const mockKill = async (pid, opts) => { killCalls.push([pid, opts]); return { via: 'taskkill', code: 0 } }
    const sp = await previewStop(ws, ID, {
      deps: { platform: 'win32', killTree: mockKill, processStart: async () => LIVE_AT },
    })
    assert.equal(sp.stopped, false, 'stale pid → never killed, on win32 exactly as on posix')
    assert.match(`${sp.reason || ''} ${sp.detail || ''}`, /陈旧|stale/)
    assert.deepEqual(killCalls, [], 'killTree must NOT be invoked for a recycled pid')
    assert.equal(existsSync(pidFile), false, 'stale pid file cleared as part of the refusal')
  } finally {
    if (first) { try { process.kill(-first.pid, 'SIGKILL') } catch { /* already gone */ } }
    await cleanup()
  }
})

/* ───────────── W3: start-time unavailability must abstain LOUDLY, never fake a pass ───────────── */

test('W3 win32 PowerShell unavailable → reuse abstains with disclosure, never claims 检测通过', async () => {
  const { ws, cleanup } = await world()
  let first
  try {
    first = await previewStart(ws, ID)
    const again = await previewStart(ws, ID, { deps: { platform: 'win32', processStart: WIN_UNAVAILABLE } })
    assert.equal(again.reused, true, 'unverifiable → abstain → legacy behavior: reuse proceeds (m3 semantics unchanged)')
    assert.match(again.detail || '', /检测不可用/, 'the abstention is disclosed in detail')
    assert.match(again.detail || '', /不可验证 ≠ 检测通过/, 'the disclosure names the fail-closed rule')
    assert.match(again.detail || '', /弃权/, '…and says the check abstained, i.e. did NOT run')
    assert.equal(again.pid, first.pid)
  } finally { await previewStop(ws, ID).catch(() => {}); await cleanup() }
})

test('W3 win32 stop unavailable → kill proceeds under disclosure (弃权 detail), never fakes verification', async () => {
  const { ws, cleanup } = await world()
  let first
  const killCalls = []
  try {
    first = await previewStart(ws, ID)
    const mockKill = async (pid, opts) => { killCalls.push([pid, opts]); return { via: 'taskkill', code: 0 } }
    const sp = await previewStop(ws, ID, { deps: { platform: 'win32', killTree: mockKill, processStart: WIN_UNAVAILABLE } })
    assert.equal(sp.stopped, true, 'abstain → legacy stop behavior proceeds')
    assert.match(sp.detail || '', /检测不可用.*不可验证 ≠ 检测通过/, 'detail says unavailable — this is the mutation-lock string')
    assert.doesNotMatch(sp.detail || '', /启动时间与 pid 文件记录.*相符/, 'no claim that times were verified')
  } finally {
    if (first) { try { process.kill(-first.pid, 'SIGKILL') } catch { /* mock kill left the real process alive */ } }
    await cleanup()
  }
})

test('W3 win32 with a REAL mismatch: fresh start reclaims the pid file (不复用) through cmd /c', async () => {
  const { ws, pidFile, cleanup } = await world({ preview: { start: 'node server.js', health: '' } })
  let first
  const spawnCalls = []
  try {
    first = await previewStart(ws, ID) // real posix instance so alive(pid) is true
    await forgeStartedAt(pidFile)
    const second = await previewStart(ws, ID, {
      deps: {
        platform: 'win32',
        spawn: mockSpawnFactory(spawnCalls, 9999),
        processStart: async () => LIVE_AT, // parseable lstart shape, MISMATCHED vs the forged pid file
      },
    })
    assert.notEqual(second.reused, true, 'mismatch → reuse refused on win32 too')
    assert.match(second.detail || '', /陈旧|stale/, 'stale refusal disclosed')
    assert.equal(second.pid, 9999, 'a fresh instance spawned (through the mock)')
    const [file, args] = spawnCalls[0]
    assert.deepEqual([file, args], ['cmd', ['/c', 'node server.js']], 'the fresh spawn went through the win32 shell')
    assert.equal(JSON.parse(await readFile(pidFile, 'utf8')).pid, 9999, 'pid file now tracks the fresh instance')
    assert.equal(alive(first.pid), true, 'the unrelated first process is untouched')
  } finally {
    await previewStop(ws, ID).catch(() => {})
    if (first) { try { process.kill(-first.pid, 'SIGKILL') } catch { /* already gone */ } }
    await cleanup()
  }
})

/* ───────────── W4: residue degradation on win32 ───────────── */

test('W4 win32: residue proc check degrades to skip+warningOnly (tasklist 暂缺), pgrep never runs', async () => {
  const { ws, cleanup } = await world()
  const cmds = []
  const deps = {
    ...realVerifyDeps,
    platform: 'win32',
    runCmd: async (cmd, cwd) => { cmds.push([cmd, cwd]); return { code: 0, stdout: '', stderr: '' } },
  }
  try {
    const v = await verify(ws, { id: ID, checks: ['residue'] }, deps)
    const r = v.results.find((x) => x.check === 'residue')
    assert.ok(r, 'residue ran')
    assert.equal(r.warningOnly, true, 'win32 residue is a warning, never a hard fail')
    assert.match(r.detail, /worktrees=1/, 'worktree count still reported (check intact)')
    assert.match(r.detail, /tasklist 检查 Windows 暂缺，skip/, 'the degradation is spelled out')
    assert.deepEqual(cmds, [], 'no pgrep shell command on win32 (runCmd unused here)')
    assert.equal(v.pass, true)
  } finally { await cleanup() }
})

test('W4 posix control: residue still runs pgrep through the runCmd seam and stays a hard check', async () => {
  const { ws, cleanup } = await world()
  const cmds = []
  const deps = {
    ...realVerifyDeps,
    runCmd: async (cmd, cwd) => { cmds.push([cmd, cwd]); return { code: 0, stdout: '', stderr: '' } },
  }
  // 0089 R-1 并发容忍（复扫稳定性判据，0028 m2 先例文本风格）：residue 的 tmp 子项扫的是全局
  // os.tmpdir()——跨测试文件共享态。并发兄弟夹具（ws-fallback 的 wi-0048-ws-*、verify-test-gate 的
  // aw-red-* worktree tmp 目录）在自己用例存活期内与本测的扫描瞬间重叠 → 误判红（评审坐实机制：
  // $TMPDIR 放单个 wi-* 条目必红、移除即绿）。容忍口径（不削弱真实目的）：复扫窗口（6×500ms）内
  // 取逐拍交集——交集为空（条目全部消失或在持续更迭，= 兄弟瞬时/流量互踩）→ 容忍；交集非空
  // （存在每一拍都在的稳定核，= 真残留，无论快照前后出现）→ 判红。T0 快照仅作诊断输出。
  // worktrees/进程段不参与容忍；产品码 residue 语义未动（lib/verifier.js 本路径零 diff），真残留仍是硬检查。
  const T0 = new Set(await scanTmpEntries())
  try {
    const v = await verify(ws, { id: ID, checks: ['residue'] }, deps)
    const r = v.results.find((x) => x.check === 'residue')
    assert.equal(r.warningOnly, undefined, 'posix residue keeps its hard semantics')
    assert.equal(cmds.length, 1, 'exactly the pgrep shell command')
    assert.match(cmds[0][0], /pgrep -fl/, 'pgrep pattern unchanged')
    assert.match(r.detail, /server 进程=无/)
    const segOf = (name) => (String(r.detail).match(new RegExp(`${name}=([^；]*)`)) || [])[1] || ''
    let tmpSeg = segOf('tmp')
    let tolerated = false
    if (r.pass === false && segOf('worktrees') === '1' && tmpSeg && tmpSeg !== '无') {
      // 交集从 detail 报告的条目起算（verify 扫描时刻的实况），逐拍与全局重扫求交。
      let stable = new Set(tmpSeg.split(',').filter(Boolean))
      for (let i = 0; i < 6 && !tolerated; i++) {
        await new Promise((res) => setTimeout(res, 500))
        const now = await scanTmpEntries()
        stable = new Set([...stable].filter((x) => now.includes(x)))
        if (!stable.size) { tolerated = true; break } // 交集空：全部消失或持续更迭 → 兄弟互踩，容忍
      }
      if (stable.size) tmpSeg = [...stable].join(',') // 稳定核保留 → 判红时 detail 指认真残留
    }
    assert.ok(r.pass === true || tolerated, `residue 应绿（稳定 tmp 残留仍红，0089 R-1 容忍只消并发互踩）：${r?.detail} · T0 快照=[${[...T0].join(',') || '无'}]`)
  } finally { await cleanup() }
})

/* ───────────── W1: verifier's shell commands go through the runCmd seam ───────────── */

test('W1 verifier: tests_green executes testCmd through the injected runCmd', async () => {
  const { ws, root, code, cleanup } = await world()
  const cmds = []
  const deps = {
    ...realVerifyDeps,
    runCmd: async (cmd, cwd) => { cmds.push([cmd, cwd]); return { code: 0, stdout: 'ℹ pass 1', stderr: '' } },
  }
  try {
    const v = await verify(ws, { id: ID, checks: ['tests_green'], test_cmd: 'node --test', branch_override: 'main' }, deps)
    assert.equal(v.pass, true, JSON.stringify(v.results))
    assert.deepEqual(cmds, [['node --test', code]], 'the test command ran through the seam with the prepared code/ cwd')
    assert.match(v.results[0].detail, /node --test/)
    assert.notEqual(code, root, 'world() prepared a code/ copy — verify must run inside it (V13)')
  } finally { await cleanup() }
})
