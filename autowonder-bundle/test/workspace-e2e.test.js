/**
 * WI-2026-0014 AC-7 — full E2E chain in one throwaway workspace:
 * fixture repo (with http server) → register project → open ticket → prepare → commit on the
 * ticket branch → verify(releasing, all checks) all green → preview stopped → zero residue.
 * Run: node --test test/workspace-e2e.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

import { makeRepo } from '../test-support/git-fixture.js'
import { validateProject, saveProject, prepareWorkspace, previewStop, previewStatus } from '../lib/project-store.js'
import { verify } from '../lib/verifier.js'
import { realVerifyDeps } from '../test-support/verify-deps.js'
import { initTicket, loadSquads, readTicket } from '../lib/ticket-store.js'

const G = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
const ESRCH = (e) => e && e.code === 'ESRCH'

test('E2E AC-7: fixture repo → project → ticket → prepare → commit → verify all green → no residue', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-e2e-'))
  let previewPid = null
  try {
    // 1. fixture repo on main with a working preview server + tests
    const { root, mainSha } = await makeRepo(ws, { serverFixture: true })

    // 2. register the project (registry round-trip proves CRUD on real data)
    const p = await validateProject(ws, {
      id: 'fixture', name: 'Fixture', repo: root, prodBranch: 'main',
      preview: { install: '', build: 'true', test: 'node --test', start: 'node server.js', health: 'http://127.0.0.1:{port}/health' },
    })
    const saved = await saveProject(ws, p)
    assert.equal(saved.action, 'created')

    // 3. open the ticket with the project → frontmatter carries project + aw/<id> branch
    const id = 'WI-2099-0001'
    const tk = await initTicket(ws, await loadSquads(join(ws, 'squads')), {
      id, title: 'e2e', squad: 'standard', repo: root, project: 'fixture', body: 'b',
    })
    assert.equal(tk.fm.project, 'fixture')
    assert.equal(tk.fm.branch, `aw/${id}`)

    // 4. prepare → per-ticket clone on aw/<id> at the production HEAD
    const prep = await prepareWorkspace(ws, id)
    assert.equal(prep.reused, false)
    assert.equal(prep.baseCommit, mainSha)
    assert.equal(G(['rev-parse', '--abbrev-ref', 'HEAD'], prep.codeRoot).trim(), `aw/${id}`)
    const fmNow = (await readTicket(ws, id)).fm
    assert.equal(fmNow.base_commit, mainSha)
    assert.equal(fmNow.code_root, prep.codeRoot)

    // 5. dev commits on the ticket branch (code_root discipline: all work inside tickets/<id>/code/)
    await writeFile(join(prep.codeRoot, 'feature.js'), 'export const feature = () => 42\n')
    G(['add', '.'], prep.codeRoot)
    G(['commit', '-m', 'feat: feature'], prep.codeRoot)
    const headSha = G(['rev-parse', 'HEAD'], prep.codeRoot).trim()
    assert.notEqual(headSha, mainSha)

    // 6. verify(releasing) with the full check set → base_fresh + preview_gate + residue all green
    await mkdir(join(ws, 'tickets', id, 'evidence'), { recursive: true })
    await writeFile(join(ws, 'tickets', id, 'evidence', 'code-delivery.md'), `# d\n- head_commit：${headSha}\n`)
    const v = await verify(ws, { id, checks: ['base_fresh', 'preview_gate', 'residue'], test_cmd: 'true' }, realVerifyDeps)
    assert.equal(v.pass, true, JSON.stringify(v.results, null, 1))
    const byName = Object.fromEntries(v.results.map((r) => [r.check, r]))
    assert.equal(byName.base_fresh.pass, true)
    assert.equal(byName.preview_gate.pass, true)
    assert.equal(byName.residue.pass, true, byName.residue.detail)
    assert.match(v.previewUrl, /^http:\/\/127\.0\.0\.1:\d+\/health$/)

    // the gate recorded five steps and stopped its server in the finally (DR-3)
    const gate = JSON.parse(await readFile(join(ws, 'tickets', id, 'evidence', 'preview-gate.json'), 'utf8'))
    assert.equal(gate.project, 'fixture')
    previewPid = gate.steps.find((s) => s.name === 'start').pid
    assert.ok(Number.isInteger(previewPid))
    assert.throws(() => process.kill(previewPid, 0), ESRCH, 'preview process tree collected after verify')

    // 7. explicit stop afterwards is a safe no-op; status shows nothing running
    const stopped = await previewStop(ws, id)
    assert.equal(stopped.stopped, false)
    assert.equal(stopped.reason, 'no pid file')
    const su = await previewStatus(ws, id)
    assert.equal(su.running, false)
    assert.equal(existsSync(join(ws, 'tickets', id, 'evidence', 'preview.pid')), false)
  } finally {
    if (Number.isInteger(previewPid)) { try { process.kill(-previewPid, 'SIGKILL') } catch { /* already gone */ } }
    await rm(ws, { recursive: true, force: true })
  }
})
