/**
 * WI-2026-0019 (W1/W2/W3) — lib/platform.js is the single platform abstraction: shell selection,
 * whole-tree kill, process start time. Windows branches are proven with mocked execFile (call
 * args asserted) — no real Windows machine is needed here; real-machine acceptance is the user's.
 * POSIX behavior is regression-locked by the existing preview tests (byte-identical red line) and
 * spot-checked here against real processes.
 * Run: node --test test/platform.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'

import { spawnShellArgs, killTree, procStartTime } from '../lib/platform.js'

const ESRCH = (e) => e && e.code === 'ESRCH'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ───────────── W1: shell selection ───────────── */

test('W1 spawnShellArgs: posix sh -c (default = process.platform), win32 cmd /c', () => {
  assert.deepEqual(spawnShellArgs('npm test'), { file: 'sh', args: ['-c', 'npm test'] }, 'default follows process.platform (posix on CI)')
  assert.deepEqual(spawnShellArgs('npm test', 'darwin'), { file: 'sh', args: ['-c', 'npm test'] })
  assert.deepEqual(spawnShellArgs('node server.js', 'linux'), { file: 'sh', args: ['-c', 'node server.js'] })
  assert.deepEqual(spawnShellArgs('node server.js', 'win32'), { file: 'cmd', args: ['/c', 'node server.js'] })
})

/* ───────────── W2: killTree ───────────── */

test('W2 killTree win32: execFile("taskkill", ["/PID", pid, "/T", "/F"]) — mocked, args asserted', async () => {
  const calls = []
  const mockExec = (file, args, opts, cb) => { calls.push([file, args, opts]); cb(null, '', '') }
  const r = await killTree(4242, { platform: 'win32', execFile: mockExec })
  assert.equal(calls.length, 1, 'exactly one taskkill invocation')
  assert.equal(calls[0][0], 'taskkill')
  assert.deepEqual(calls[0][1], ['/PID', '4242', '/T', '/F'], 'exactly /PID <pid> /T /F (tree + force)')
  assert.equal(r.via, 'taskkill', 'result reports the taskkill path')
})

test('W2 killTree win32 reports non-zero taskkill exit without throwing', async () => {
  const mockExec = (file, args, opts, cb) => { const e = new Error('command failed'); e.code = 128; cb(e, '', 'boom') }
  const r = await killTree(7, { platform: 'win32', execFile: mockExec })
  assert.equal(r.via, 'taskkill')
  assert.notEqual(r.code, 0)
  assert.match(r.stderr, /boom/)
})

test('W2 killTree posix: fells a detached child through the group path (behavior unchanged)', async () => {
  const ch = spawn('sh', ['-c', 'sleep 30'], { detached: true, stdio: 'ignore' })
  ch.unref()
  try {
    await sleep(50)
    assert.doesNotThrow(() => process.kill(ch.pid, 0), 'child alive before killTree')
    const r = await killTree(ch.pid)
    assert.equal(r.via, 'group', 'the group kill reports itself (same contract as previewStop before)')
    assert.throws(() => process.kill(ch.pid, 0), ESRCH, 'child dead after killTree')
    assert.throws(() => process.kill(-ch.pid, 0), ESRCH, 'whole group gone')
  } finally { try { process.kill(-ch.pid, 'SIGKILL') } catch { /* already gone */ } }
})

/* ───────────── W3: procStartTime ───────────── */

test('W3 procStartTime win32: PowerShell Get-Process .StartTime, args asserted; unavailable → null', async () => {
  const calls = []
  const mockExec = (file, args, opts, cb) => { calls.push([file, args]); cb(null, '2026-12-26T10:00:00+08:00\n') }
  const raw = await procStartTime(4242, { platform: 'win32', execFile: mockExec })
  assert.equal(raw, '2026-12-26T10:00:00+08:00', 'the ISO start time string is returned verbatim for the m3 comparison')
  assert.equal(calls[0][0], 'powershell')
  assert.match(calls[0][1].join(' '), /Get-Process -Id 4242/, 'the PowerShell query targets the pid')

  const mockErr = (file, args, opts, cb) => cb(new Error('powershell unavailable'), '', '')
  assert.equal(await procStartTime(4242, { platform: 'win32', execFile: mockErr }), null, 'unavailable → null (m3 must abstain, never fake)')
  const mockEmpty = (file, args, opts, cb) => cb(null, '   \n')
  assert.equal(await procStartTime(4242, { platform: 'win32', execFile: mockEmpty }), null, 'empty output → null')
})

test('W3 procStartTime posix: real ps lstart shape (behavior unchanged)', async () => {
  const raw = await procStartTime(process.pid)
  assert.ok(raw, 'ps answers for a live pid on this machine')
  assert.match(String(raw), /^\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4}$/, 'lstart wall-clock shape preserved for parseLstart')
})
