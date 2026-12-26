/**
 * Unit tests for prepareWorkspace (WI-2026-0014 C2): idempotent per-ticket clone to
 * tickets/<id>/code/, branch aw/<id> based on the production branch HEAD, frontmatter bookkeeping.
 * Run: node --test test/workspace.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

import { makeRepo } from '../test-support/git-fixture.js'
import { validateProject, saveProject, prepareWorkspace, gitRun } from '../lib/project-store.js'
import { initTicket, loadSquads, readTicket } from '../lib/ticket-store.js'

const G = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
const ID = 'WI-2099-0001'

/** Temp workspace + fixture repo + registered project + a ticket (frontmatter project not yet set). */
async function world() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-ws-'))
  const { root, mainSha } = await makeRepo(ws)
  await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: ID, title: 't', squad: 'standard', repo: root, body: 'b' })
  await saveProject(ws, await validateProject(ws, { id: 'demo', name: 'Demo', repo: root, prodBranch: 'main' }))
  const code = join(ws, 'tickets', ID, 'code')
  return { ws, root, mainSha, code, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

test('prepare first run: clones to tickets/<id>/code/, branch aw/<id> at prodBranch HEAD, frontmatter bookkeeping', async () => {
  const { ws, root, mainSha, code, cleanup } = await world()
  try {
    const r = await prepareWorkspace(ws, ID, { project: 'demo' })
    assert.equal(r.reused, false)
    assert.ok(existsSync(code), 'code/ created')
    assert.equal(r.branch, `aw/${ID}`)
    assert.equal(r.baseCommit, mainSha, 'base = origin/main HEAD')
    assert.equal(r.codeRoot, code)
    assert.equal(G(['rev-parse', '--abbrev-ref', 'HEAD'], code).trim(), `aw/${ID}`)
    assert.equal(G(['rev-parse', 'HEAD'], code).trim(), mainSha)
    const t = await readTicket(ws, ID)
    assert.equal(t.fm.project, 'demo')
    assert.equal(t.fm.base_commit, mainSha)
    assert.equal(t.fm.code_root, code)
    assert.equal(t.fm.branch, `aw/${ID}`)
    // error paths: unknown ticket, unknown project; a fresh ticket without a project reference
    await assert.rejects(() => prepareWorkspace(ws, 'WI-2099-9999', { project: 'demo' }), /ERR_UNKNOWN_TICKET/)
    await assert.rejects(() => prepareWorkspace(ws, ID, { project: 'ghost' }), /ERR_UNKNOWN_PROJECT/)
    await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: 'WI-2099-0002', title: 't2', squad: 'standard', repo: root, body: 'b' })
    await assert.rejects(() => prepareWorkspace(ws, 'WI-2099-0002'), /ERR_UNKNOWN_PROJECT/, 'no options.project and ticket has none')
  } finally { await cleanup() }
})

test('prepare re-run: reused:true, zero writes, dirty flagged, uncommitted work preserved', async () => {
  const { ws, code, cleanup } = await world()
  try {
    await prepareWorkspace(ws, ID, { project: 'demo' })
    await writeFile(join(code, 'dev.js'), 'in progress\n')
    const headBefore = G(['rev-parse', 'HEAD'], code).trim()
    const r2 = await prepareWorkspace(ws, ID, { project: 'demo' })
    assert.equal(r2.reused, true)
    assert.equal(r2.dirty, true, 'dirty is informational (A-2), never blocking')
    assert.match(r2.detail, /未提交/)
    assert.equal(G(['rev-parse', 'HEAD'], code).trim(), headBefore, 'HEAD untouched')
    assert.ok(existsSync(join(code, 'dev.js')), 'uncommitted file kept')
  } finally { await cleanup() }
})

test('prepare with a broken code/ → ERR_CODE_ROOT_MISMATCH (never auto-deletes dev work)', async () => {
  const { ws, code, cleanup } = await world()
  try {
    await prepareWorkspace(ws, ID, { project: 'demo' })
    await rm(join(code, '.git'), { recursive: true, force: true })
    await assert.rejects(() => prepareWorkspace(ws, ID, { project: 'demo' }), /ERR_CODE_ROOT_MISMATCH/)
    assert.ok(existsSync(code), 'invalid code/ is preserved for inspection')
    await assert.rejects(() => prepareWorkspace(ws, ID, { project: 'demo', force: false }), /ERR_CODE_ROOT_MISMATCH/)
  } finally { await cleanup() }
})

test('prepare force:true rebuilds an INVALID code/ from scratch (force never touches a valid copy)', async () => {
  const { ws, code, cleanup } = await world()
  try {
    await prepareWorkspace(ws, ID, { project: 'demo' })
    await writeFile(join(code, 'stray.js'), 'x\n')
    await rm(join(code, '.git'), { recursive: true, force: true })
    const r2 = await prepareWorkspace(ws, ID, { project: 'demo', force: true })
    assert.equal(r2.reused, false)
    assert.equal(existsSync(join(code, 'stray.js')), false, 'old content gone')
    assert.equal(G(['rev-parse', '--abbrev-ref', 'HEAD'], code).trim(), `aw/${ID}`)
  } finally { await cleanup() }
})

test('prepare with an unclonable repo → ERR_PREPARE_FAILED and no code/ residue', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-ws-'))
  try {
    const { root } = await makeRepo(ws)
    await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: ID, title: 't', squad: 'standard', repo: root, body: 'b' })
    // file:// counts as a remote URL → registration skips local checks; the failure surfaces at clone time
    const p = await validateProject(ws, { id: 'badurl', name: 'B', repo: `file://${ws}/definitely-missing`, prodBranch: 'main' })
    await saveProject(ws, p)
    await assert.rejects(() => prepareWorkspace(ws, ID, { project: 'badurl' }), /ERR_PREPARE_FAILED/)
    assert.equal(existsSync(join(ws, 'tickets', ID, 'code')), false, 'failed clone auto-cleans (V4)')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('prepare with a file:// repo (URL form): registration warning, clone still succeeds', async () => {
  const { ws, root, code, cleanup } = await world()
  try {
    const p = await validateProject(ws, { id: 'url-demo', name: 'U', repo: `file://${root}`, prodBranch: 'main' })
    assert.ok(p.warnings.length >= 1, 'URL form skips registration-time checks')
    await saveProject(ws, p)
    const r = await prepareWorkspace(ws, ID, { project: 'url-demo' })
    assert.equal(r.reused, false)
    assert.equal(existsSync(code), true)
    assert.equal(G(['rev-parse', '--abbrev-ref', 'HEAD'], code).trim(), `aw/${ID}`)
    assert.equal(r.baseCommit, G(['rev-parse', 'main'], root).trim())
  } finally { await cleanup() }
})

test('prepare: --local clone EXDEV → plain-clone retry succeeds and is logged (DEF-2); non-EXDEV failures do NOT retry', async () => {
  const { ws, root, code, cleanup } = await world()
  try {
    const calls = []
    const warns = []
    const origWarn = console.warn
    console.warn = (m) => warns.push(String(m))
    try {
      // hardlink clone across filesystems fails with EXDEV; the retry runs a plain clone for real
      const exdev = async (cwd, args, timeout) => {
        calls.push(args)
        if (args[0] === 'clone' && args.includes('--local')) {
          return { code: 128, stdout: '', stderr: 'fatal: unable to create hardlink index.js: Invalid cross-device link' }
        }
        return gitRun(cwd, args, timeout)
      }
      const r = await prepareWorkspace(ws, ID, { project: 'demo', deps: { gitRun: exdev } })
      assert.equal(r.reused, false)
      assert.equal(r.crossVolumeFallback, true, 'fallback recorded on the result')
      assert.match(r.detail, /跨设备|EXDEV/)
      const clones = calls.filter((a) => a[0] === 'clone')
      assert.equal(clones.length, 2, 'one --local attempt + one plain retry')
      assert.ok(clones[0].includes('--local'))
      assert.ok(!clones[1].includes('--local'), 'retry drops --local')
      assert.ok(warns.some((w) => /EXDEV|跨设备/.test(w)), 'fallback logged')
      assert.equal(G(['rev-parse', '--abbrev-ref', 'HEAD'], code).trim(), `aw/${ID}`, 'retry produced a working copy')

      // a generic clone failure must not retry — clean ERR_PREPARE_FAILED after a single attempt
      const calls2 = []
      const fails = async (cwd, args) => { calls2.push(args); return { code: 128, stdout: '', stderr: 'fatal: repository not found' } }
      await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: 'WI-2099-0002', title: 't2', squad: 'standard', repo: root, body: 'b' })
      await assert.rejects(() => prepareWorkspace(ws, 'WI-2099-0002', { project: 'demo', deps: { gitRun: fails } }), /ERR_PREPARE_FAILED/)
      assert.equal(calls2.filter((a) => a[0] === 'clone').length, 1, 'no retry for non-EXDEV errors')
    } finally { console.warn = origWarn }
  } finally { await cleanup() }
})

test('n5 EXDEV fallback that still fails reports the real cause (跨卷 clone 回退也失败), never the misleading non-empty-directory symptom', async () => {
  const { ws, cleanup } = await world()
  try {
    // the n5 corner: the failed --local attempt leaves a non-empty half-directory, so the plain
    // clone retry dies with "already exists and is not an empty directory" — the report must still
    // lead with the cross-volume fallback and the ORIGINAL EXDEV reason
    const bothFail = async (cwd, args) => {
      if (args[0] === 'clone' && args.includes('--local')) {
        return { code: 128, stdout: '', stderr: 'fatal: unable to create hardlink index.js: Invalid cross-device link' }
      }
      return { code: 128, stdout: '', stderr: "fatal: destination path 'code' already exists and is not an empty directory." }
    }
    await assert.rejects(
      () => prepareWorkspace(ws, ID, { project: 'demo', deps: { gitRun: bothFail } }),
      (e) => {
        assert.match(e.message, /ERR_PREPARE_FAILED/)
        assert.match(e.message, /跨卷 clone 回退也失败/, 'message names the fallback failure as the real cause')
        assert.match(e.message, /Invalid cross-device link/, 'the original EXDEV reason is preserved verbatim')
        return true
      })
    assert.equal(existsSync(join(ws, 'tickets', ID, 'code')), false, 'cleanup still removes the half-way copy (V4)')
  } finally { await cleanup() }
})
