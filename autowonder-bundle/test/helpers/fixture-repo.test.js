/**
 * Unit tests for the fixture-repo helper (WI-2026-0017 AC-4):
 * the built repo must be a real, runnable git repo that drives
 * initTicket and passes the verifier's head_match / tag_points.
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { createFixtureRepo, destroyFixtureRepo } from './fixture-repo.js'
import { initTicket, loadSquads } from '../../lib/ticket-store.js'
import { verify } from '../../lib/verifier.js'
import { realVerifyDeps } from '../../test-support/verify-deps.js'

/** Mirror lib/verifier.js's run(): resolve {code,stdout,stderr} instead of rejecting. */
const run = (cmd, args, cwd) => new Promise((resolve) => {
  execFile(cmd, args, { cwd, timeout: 60_000 }, (err, stdout, stderr) => {
    resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
  })
})
const gitOut = (repo, args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim()

let fixture
after(async () => { await destroyFixtureRepo(fixture) })

test('fixture repo: main HEAD, clean tree, runnable npm test, tag on HEAD', async () => {
  fixture = await createFixtureRepo()
  const g = (...a) => gitOut(fixture.repoPath, a)
  assert.equal(g('rev-parse', '--abbrev-ref', 'HEAD'), 'main')
  assert.equal(g('status', '--porcelain'), '', 'working tree clean after commit')
  const headSha = g('rev-parse', 'HEAD')
  assert.match(headSha, /^[0-9a-f]{40}$/)
  assert.equal(g('rev-parse', 'v0.1.0'), headSha, 'lightweight tag v0.1.0 points at main HEAD')
  const pj = JSON.parse(await readFile(join(fixture.repoPath, 'package.json'), 'utf8'))
  assert.equal(pj.name, 'fixture')
  assert.equal(pj.scripts.test, 'node --test')
  const npm = await run('npm', ['test'], fixture.repoPath)
  assert.equal(npm.code, 0, `npm test in fixture must exit 0; got: ${npm.stdout + npm.stderr}`)
})

test('AC-4: fixture repo drives initTicket + verifier head_match/tag_points', async () => {
  if (!fixture) fixture = await createFixtureRepo()
  const ws = await mkdtemp(join(tmpdir(), 'aw-fxt-'))
  try {
    const id = 'WI-2099-0100'
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), {
      id, title: 'fixture 验证', squad: 'solo', repo: fixture.repoPath, body: 'b',
    })
    assert.equal(r.action, 'created')
    const headSha = gitOut(fixture.repoPath, ['rev-parse', 'HEAD'])
    const ev = join(ws, 'tickets', id, 'evidence')
    await mkdir(ev, { recursive: true })
    await writeFile(join(ws, 'tickets', id, 'TICKET.md'), `---\nid: ${id}\nrepo: ${fixture.repoPath}\nbranch: main\n---\n`)
    await writeFile(join(ev, 'code-delivery.md'), `# d\n- head_commit：${headSha}\n`)
    const v = await verify(ws, { id, checks: ['head_match', 'tag_points'], main: 'main', tag: 'v0.1.0' }, realVerifyDeps)
    assert.equal(v.pass, true)
    for (const res of v.results) assert.equal(res.pass, true, `${res.check}: ${res.detail}`)
  } finally { await rm(ws, { recursive: true, force: true }) }
})
