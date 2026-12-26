/**
 * Platform abstraction (WI-2026-0019, DR-1 wrap-up): the ONE place where POSIX vs Windows
 * process semantics differ. Every function takes `platform` (default `process.platform`) so
 * tests drive both branches with mocks — no real Windows machine is needed here.
 *
 * House rules:
 *  - POSIX behavior is frozen (regression red line): `sh -c`, detached group leader + negative-pid
 *    signals, `ps -o lstart=`. This module must reproduce it byte-for-byte.
 *  - Windows branches are additive: `cmd /c` shells, `taskkill /PID x /T /F` tree kills,
 *    PowerShell `Get-Process .StartTime` (ISO). Every Windows branch degrades LOUDLY (null /
 *    disclosed detail), never silently pretending a check ran (讲07 fail-closed).
 *
 * Behavioral difference notes (the ticket's JSDoc contract):
 *  - killTree: POSIX first sends SIGTERM to the process GROUP with a 2 s grace period, then
 *    SIGKILL; Windows has no signals, so `taskkill /T /F` force-terminates the whole tree at once.
 *  - procStartTime: POSIX returns the `ps lstart` wall-clock string; Windows returns an ISO-8601
 *    string from PowerShell so one parser can compare both. `null` anywhere = unverifiable.
 */
import { execFile } from 'node:child_process'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Is the pid itself alive? (kill(pid, 0) probe; works on both platforms) */
export const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

/**
 * Is the pid's POSIX process GROUP alive? On Windows a negative pid addresses no group, so this
 * answers false harmlessly there — Windows tree semantics live entirely in killTree/taskkill.
 */
export const groupAlive = (pid) => { try { process.kill(-pid, 0); return true } catch { return false } }

/**
 * W1: the shell that runs a command line for `platform` — posix `sh -c <cmd>` (unchanged
 * legacy contract), win32 `cmd /c <cmd>`. Note the command itself is the caller's cross-platform
 * responsibility (prefer `node script.js`; see GUIDE's Windows section) — this only picks the runner.
 */
export function spawnShellArgs(cmd, platform = process.platform) {
  return platform === 'win32'
    ? { file: 'cmd', args: ['/c', cmd] }
    : { file: 'sh', args: ['-c', cmd] }
}

/**
 * W2: kill the whole process tree behind `pid`.
 *  - posix (unchanged): SIGTERM on the group (`kill(-pid)`; single-pid fallback when the group
 *    signal is refused) → 2 s grace → SIGKILL on the group (single fallback). Returns
 *    `{ via: 'group' | 'single' }` — the same contract previewStop reported before this module.
 *  - win32: `taskkill /PID <pid> /T /F` (/T walks the tree, /F force) → `{ via: 'taskkill', code, stdout, stderr }`.
 * Callers may inject `execFile` for tests; production uses node:child_process's.
 */
export function killTree(pid, { platform = process.platform, execFile: exec = execFile } = {}) {
  if (platform === 'win32') {
    return new Promise((res) => {
      exec('taskkill', ['/PID', String(pid), '/T', '/F'], { timeout: 15000 }, (err, stdout, stderr) => {
        res({ via: 'taskkill', code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
      })
    })
  }
  return killTreePosix(pid)
}

/** POSIX kill sequence — moved here verbatim from previewStop (WI-2026-0014/0015 behavior, frozen). */
async function killTreePosix(pid) {
  let viaSingle = false
  try { process.kill(-pid, 'SIGTERM') } catch (e) {
    if (!(e && e.code === 'ESRCH')) {
      try { process.kill(pid, 'SIGTERM'); viaSingle = true } catch { /* died in between */ }
    }
  }
  const deadline = Date.now() + 2000
  while (Date.now() < deadline) {
    if (!alive(pid) && !groupAlive(pid)) break
    await sleep(100)
  }
  if (alive(pid) || groupAlive(pid)) {
    try { process.kill(-pid, 'SIGKILL') } catch { try { process.kill(pid, 'SIGKILL') } catch { /* gone */ } }
    await sleep(200)
  }
  return { via: viaSingle ? 'single' : 'group' }
}

/**
 * W3: when did the process behind `pid` start (m3 stale-pid detection input)?
 *  - posix (unchanged): `ps -p <pid> -o lstart=` → the local wall-clock string.
 *  - win32: PowerShell `(Get-Process -Id <pid>).StartTime.ToString('yyyy-MM-ddTHH:mm:sszzz')` →
 *    an ISO parseable string; any failure/absence → null.
 * null means UNVERIFIABLE: the m3 check must abstain and disclose — treating null as a verified
 * match is the exact mutation this ticket forbids (「检测不可用」≠「检测通过」).
 */
export function procStartTime(pid, { platform = process.platform, execFile: exec = execFile } = {}) {
  const win = platform === 'win32'
  const file = win ? 'powershell' : 'ps'
  const args = win
    ? ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${Number(pid)}).StartTime.ToString('yyyy-MM-ddTHH:mm:sszzz')`]
    : ['-p', String(pid), '-o', 'lstart=']
  return new Promise((res) => {
    exec(file, args, { timeout: 5000 }, (err, stdout) => {
      res(err ? null : (String(stdout || '').trim() || null))
    })
  })
}
