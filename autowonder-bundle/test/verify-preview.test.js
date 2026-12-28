/**
 * WI-2026-0014 C6 — verifier extensions: base_fresh, preview_gate, pickChecks hasProject branch,
 * prodBranch over hardcoded main, verify(…, deps) injection. Regression red line: without a
 * project, pickChecks output stays byte-identical to the pre-WI-0014 behavior.
 * WI-2026-0018 ① — deps become mandatory: verify() takes every project-store capability through
 * the third `deps` argument; lib/verifier.js no longer imports the runtime store and the real
 * bindings are assembled at the composition root (index.js VERIFY_DEPS). Tests inject mocks.
 * Run: node --test test/verify-preview.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, readFile, mkdir, readdir, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

import { makeRepo } from '../test-support/git-fixture.js'
import { validateProject, saveProject, previewStart, previewStop, previewStatus } from '../lib/project-store.js'
import { verify, pickChecks } from '../lib/verifier.js'
import { realVerifyDeps } from '../test-support/verify-deps.js'
import { initTicket, loadSquads, parseFrontmatter, serializeFrontmatter, FM_ORDER } from '../lib/ticket-store.js'

const G = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
const ESRCH = (e) => e && e.code === 'ESRCH'

const FULL_PREVIEW = { install: 'true', build: 'true', test: 'node --test', start: 'node server.js', health: 'http://127.0.0.1:{port}/health' }

async function world({ preview } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-vp-'))
  const { root, mainSha } = await makeRepo(ws, { serverFixture: true })
  await saveProject(ws, await validateProject(ws, { id: 'demo', name: 'Demo', repo: root, prodBranch: 'main', preview: preview || FULL_PREVIEW }))
  const id = 'WI-2099-0001'
  await initTicket(ws, await loadSquads(join(ws, 'squads')), { id, title: 't', squad: 'standard', repo: root, project: 'demo', body: 'b' })
  await mkdir(join(ws, 'tickets', id, 'evidence'), { recursive: true })
  return { ws, root, mainSha, id, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

/** Patch ticket frontmatter scalars in place (tests write base_commit directly). */
async function setFm(ws, id, patch) {
  const f = join(ws, 'tickets', id, 'TICKET.md')
  const text = await readFile(f, 'utf8')
  const p = parseFrontmatter(text)
  await writeFile(f, serializeFrontmatter({ ...p.fm, ...patch }, FM_ORDER, p.body))
}

test('pickChecks WITHOUT a project: every step output byte-identical to pre-WI-0014 (regression snapshot)', () => {
  const CODE = ['head_match', 'red_replay', 'tests_green', 'residue']
  const ALL = ['head_match', 'red_replay', 'tests_green', 'artifact_gate', 'residue']
  // WI-2026-0089：testing 步不再是纯 CODE——并入 test_* 五检查（行为变更见 verify-test-gate.test.js）。
  for (const s of ['design+plan', 'implement', 'reviewing', 'planning', 'implementing']) {
    assert.deepEqual(pickChecks(s, {}).checks, CODE, s)
    assert.match(pickChecks(s, {}).reason, /代码级检查/)
  }
  for (const s of ['releasing', 'close', 'done']) {
    assert.deepEqual(pickChecks(s, {}).checks, ['artifact_gate', 'residue'], s)
    assert.deepEqual(pickChecks(s, { hasTag: true }).checks, ['artifact_gate', 'tag_points', 'residue'], s)
  }
  assert.deepEqual(pickChecks('intake', {}).checks, ALL)
  assert.deepEqual(pickChecks('', {}).checks, ALL)
})

test('pickChecks WITH a project: releasing/close/done → preview loop; code steps keep the CODE group', () => {
  assert.deepEqual(pickChecks('releasing', { hasProject: true }).checks, ['base_fresh', 'preview_gate', 'residue'])
  assert.deepEqual(pickChecks('releasing', { hasProject: true, hasTag: true }).checks, ['base_fresh', 'preview_gate', 'residue', 'tag_points'])
  assert.match(pickChecks('releasing', { hasProject: true }).reason, /预览闭环检查/)
  assert.deepEqual(pickChecks('implement', { hasProject: true }).checks, ['head_match', 'red_replay', 'tests_green', 'residue'],
    'code steps unchanged even with a project (release semantics stay explicit)')
})

test('base_fresh: fresh base passes; a diverged base warns (V6) without failing; missing base skips', async () => {
  const { ws, root, mainSha, id, cleanup } = await world()
  try {
    await setFm(ws, id, { base_commit: mainSha })
    const ok = await verify(ws, { id, checks: ['base_fresh'] }, realVerifyDeps)
    assert.equal(ok.results[0].pass, true)
    assert.equal(ok.results[0].skipped, undefined)
    assert.match(ok.results[0].detail, /祖先（fresh）/)

    // a commit that main does not contain → warning only (V6: 落后不 fail)
    G(['checkout', '-b', 'side'], root)
    await writeFile(join(root, 'side.txt'), 'x\n')
    G(['add', '.'], root)
    G(['commit', '-m', 'side'], root)
    const sideSha = G(['rev-parse', 'HEAD'], root).trim()
    G(['checkout', 'main'], root)
    await setFm(ws, id, { base_commit: sideSha })
    const warn = await verify(ws, { id, checks: ['base_fresh'] }, realVerifyDeps)
    assert.equal(warn.results[0].pass, true)
    assert.equal(warn.results[0].warningOnly, true)
    assert.match(warn.results[0].detail, /rebase/)

    await setFm(ws, id, { base_commit: '' })
    const skip = await verify(ws, { id, checks: ['base_fresh'] }, realVerifyDeps)
    assert.equal(skip.results[0].pass, true)
    assert.equal(skip.results[0].skipped, true)
  } finally { await cleanup() }
})

test('preview_gate all green: five steps run, previewUrl surfaces, evidence lands, process collected', async () => {
  const { ws, id, cleanup } = await world()
  try {
    const v = await verify(ws, { id, checks: ['preview_gate'] }, realVerifyDeps)
    assert.equal(v.pass, true, JSON.stringify(v.results))
    assert.equal(v.results[0].pass, true)
    assert.match(v.results[0].detail, /install:✓/)
    assert.match(v.results[0].detail, /health:✓/)
    assert.match(v.previewUrl, /^http:\/\/127\.0\.0\.1:\d+\/health$/)
    const gate = JSON.parse(await readFile(join(ws, 'tickets', id, 'evidence', 'preview-gate.json'), 'utf8'))
    assert.equal(gate.project, 'demo')
    assert.equal(gate.steps.filter((s) => s.pass).length, 5)
    assert.ok(gate.logs.some((l) => l === 'evidence/preview-test.log'), 'test output spilled to evidence')
    assert.ok(existsSync(join(ws, 'tickets', id, 'evidence', 'preview-install.log')))
    const pid = gate.steps.find((s) => s.name === 'start').pid
    assert.throws(() => process.kill(pid, 0), ESRCH, 'verify finally collected the preview process (DR-3)')
  } finally { await cleanup() }
})

test('R-1 repeated gate rounds land timestamped preview-gate-*.json files, newest 5 kept, result points at the actual file', async () => {
  const { ws, id, cleanup } = await world()
  try {
    const evDir = join(ws, 'tickets', id, 'evidence')
    // plant 5 historical rounds with aging mtimes so retention has something to prune
    for (let i = 1; i <= 5; i++) {
      const f = join(evDir, `preview-gate-01010${i}.json`)
      await writeFile(f, '{"planted":true}\n')
      await utimes(f, new Date(), new Date(Date.now() - 60_000 + i * 1000))
    }
    const v1 = await verify(ws, { id, checks: ['preview_gate'] }, realVerifyDeps)
    assert.match(v1.previewGateLog, /^evidence\/preview-gate-\d{6}(-\d+)?\.json$/, 'pointer names the actual timestamped file')
    assert.ok(existsSync(join(ws, 'tickets', id, v1.previewGateLog)), 'the pointed-at file exists on disk')
    const v2 = await verify(ws, { id, checks: ['preview_gate'] }, realVerifyDeps)
    assert.notEqual(v2.previewGateLog, v1.previewGateLog, 'a new round never overwrites the previous round')
    const gates = (await readdir(evDir)).filter((f) => /^preview-gate-\d{6}(-\d+)?\.json$/.test(f)).sort()
    assert.equal(gates.length, 5, `retention keeps the newest 5, got: ${gates.join(', ')}`)
    assert.ok(gates.includes(v2.previewGateLog.replace(/^evidence\//, '')), 'newest round survived retention')
    assert.equal(gates.includes('preview-gate-010101.json'), false, 'oldest planted round pruned')
    assert.equal(gates.includes('preview-gate-010102.json'), false, 'second-oldest planted round pruned')
    // compat alias (old readers / dashboard) still carries the latest round verbatim
    const compat = JSON.parse(await readFile(join(evDir, 'preview-gate.json'), 'utf8'))
    assert.equal(compat.project, 'demo')
    const latest = JSON.parse(await readFile(join(ws, 'tickets', id, v2.previewGateLog), 'utf8'))
    assert.equal(latest.project, 'demo')
  } finally { await cleanup() }
})

test('preview_gate with nothing configured: every step skipped, gate passes', async () => {
  const { ws, root, cleanup } = await world()
  try {
    await saveProject(ws, await validateProject(ws, { id: 'empty', name: 'E', repo: root, prodBranch: 'main', preview: {} }))
    const id2 = 'WI-2099-0002'
    await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: id2, title: 't2', squad: 'standard', repo: root, project: 'empty', body: 'b' })
    await mkdir(join(ws, 'tickets', id2, 'evidence'), { recursive: true })
    const v = await verify(ws, { id: id2, checks: ['preview_gate'] }, realVerifyDeps)
    assert.equal(v.pass, true)
    const gate = JSON.parse(await readFile(join(ws, 'tickets', id2, 'evidence', 'preview-gate.json'), 'utf8'))
    assert.equal(gate.steps.every((s) => s.skipped && s.pass), true)
  } finally { await cleanup() }
})

test('preview_gate with a failing build: gate fails, evidence written, server still collected', async () => {
  const { ws, id, cleanup } = await world({ preview: { ...FULL_PREVIEW, build: 'exit 3' } })
  try {
    const v = await verify(ws, { id, checks: ['preview_gate'] }, realVerifyDeps)
    assert.equal(v.pass, false)
    assert.deepEqual(v.failed, ['preview_gate'])
    const gate = JSON.parse(await readFile(join(ws, 'tickets', id, 'evidence', 'preview-gate.json'), 'utf8'))
    const build = gate.steps.find((s) => s.name === 'build')
    assert.equal(build.pass, false)
    assert.equal(build.exit, 3)
    assert.ok(existsSync(join(ws, 'tickets', id, 'evidence', 'preview-build.log')), 'failing output spilled too')
    const pid = gate.steps.find((s) => s.name === 'start').pid
    assert.throws(() => process.kill(pid, 0), ESRCH, 'failed run also stops the server (finally)')
  } finally { await cleanup() }
})

test('DEF-1 reused preview (user started it first): gate probes health independently → green, user process NOT stopped', async () => {
  const { ws, id, cleanup } = await world()
  const pidFile = join(ws, 'tickets', id, 'evidence', 'preview.pid')
  try {
    const user = await previewStart(ws, id) // dashboard/board started the preview before verify
    assert.equal(user.healthy, true)
    const v = await verify(ws, { id, checks: ['preview_gate'] }, realVerifyDeps)
    assert.equal(v.pass, true, JSON.stringify(v.results, null, 1))
    const gate = JSON.parse(await readFile(join(ws, 'tickets', id, 'evidence', 'preview-gate.json'), 'utf8'))
    const start = gate.steps.find((s) => s.name === 'start')
    const health = gate.steps.find((s) => s.name === 'health')
    assert.equal(start.reused, true, 'gate records the reuse of the running instance')
    assert.equal(health.pass, true, `health probed independently: ${health.detail}`)
    assert.equal(health.reused, true)
    assert.match(health.detail, /独立探测/)
    assert.equal(gate.stop.ran, false, 'stop precondition !reused: user asset is not collected')
    assert.equal(gate.stop.reused, true)
    assert.match(gate.stop.detail, /!reused/)
    assert.match(v.results[0].detail, /stop:skip/, 'verify result detail carries the stop semantics')
    assert.doesNotThrow(() => process.kill(user.pid, 0), 'user preview survives the gate (E2E-6a)')
    assert.equal((await previewStatus(ws, id)).running, true, 'running instance + pid file intact')
    assert.ok(existsSync(pidFile))
  } finally { await previewStop(ws, id).catch(() => {}); await cleanup() }
})

test('DEF-1 reused preview with command-form health: independent probe (exit 0) → green', async () => {
  const { ws, cleanup } = await world({ preview: { install: 'true', build: 'true', test: 'node --test', start: 'node server.js', health: 'exit 0' } })
  try {
    const user = await previewStart(ws, 'WI-2099-0001')
    const v = await verify(ws, { id: 'WI-2099-0001', checks: ['preview_gate'] }, realVerifyDeps)
    assert.equal(v.pass, true, JSON.stringify(v.results, null, 1))
    const gate = JSON.parse(await readFile(join(ws, 'tickets', 'WI-2099-0001', 'evidence', 'preview-gate.json'), 'utf8'))
    assert.equal(gate.steps.find((s) => s.name === 'health').pass, true, 'command-form probe exit 0')
    assert.doesNotThrow(() => process.kill(user.pid, 0), 'reused instance survives')
  } finally { await previewStop(ws, 'WI-2099-0001').catch(() => {}); await cleanup() }
})

test('DEF-1 reused but unhealthy (exit 1): independent probe red → gate red, and STILL no stop of the user instance', async () => {
  const { ws, cleanup } = await world({ preview: { install: 'true', build: 'true', test: 'node --test', start: 'node server.js', health: 'exit 1', readyTimeout: 1200 } })
  try {
    const user = await previewStart(ws, 'WI-2099-0001') // healthy:false, process kept (§7.3)
    const v = await verify(ws, { id: 'WI-2099-0001', checks: ['preview_gate'] }, realVerifyDeps)
    assert.equal(v.pass, false)
    assert.deepEqual(v.failed, ['preview_gate'])
    const gate = JSON.parse(await readFile(join(ws, 'tickets', 'WI-2099-0001', 'evidence', 'preview-gate.json'), 'utf8'))
    const health = gate.steps.find((s) => s.name === 'health')
    assert.equal(health.pass, false, `probe honored the readyTimeout deadline: ${health.detail}`)
    assert.equal(health.reused, true)
    assert.equal(gate.stop.ran, false, 'a red gate still does not kill a reused user instance')
    assert.doesNotThrow(() => process.kill(user.pid, 0), 'user preview survives the red gate')
  } finally { await previewStop(ws, 'WI-2099-0001').catch(() => {}); await cleanup() }
})

test('R-3 gate probe deadline is clamped to the 180s verify upper bound (a pathological readyTimeout cannot hold verify hostage)', async () => {
  const { ws, root, id, cleanup } = await world()
  try {
    // legacy config predating the R-3 registry bound: saved unvalidated, exactly how it would
    // have landed before validateProject grew its upper bound (defense in depth, gate-side line)
    await saveProject(ws, { id: 'demo', name: 'Demo', repo: root, prodBranch: 'main', preview: { ...FULL_PREVIEW, readyTimeout: 3_600_000 }, createdAt: '2026-01-01T00:00:00+08:00' })
    const user = await previewStart(ws, id, { readyTimeout: 0 }) // reused instance, healthy stays undefined
    const seen = []
    const v = await verify(ws, { id, checks: ['preview_gate'] }, { ...realVerifyDeps,
      probeHealthUntil: async (health, url, cwd, deadline) => { seen.push(deadline); return { ok: true } },
    })
    assert.equal(v.pass, true, JSON.stringify(v.results, null, 1))
    assert.equal(seen.length, 1, 'the gate probed exactly once through the injected seam')
    assert.ok(seen[0] > 0 && seen[0] <= 180_000, `deadline clamped to ≤180000ms, got ${seen[0]}`)
  } finally { await previewStop(ws, id).catch(() => {}); await cleanup() }
})

test('verify deps injection: readProject override → gate skips; args.merge pulls artifact_gate in', async () => {
  const { ws, id, cleanup } = await world()
  try {
    const skip = await verify(ws, { id, checks: ['preview_gate'] }, { ...realVerifyDeps, readProject: async () => null })
    assert.equal(skip.results[0].skipped, true, 'injected readProject returning null disables the gate')
    assert.match(skip.results[0].detail, /无项目|未配置/)

    // explicit merge request: artifact_gate joins the wanted set even with a project (design §8)
    const v = await verify(ws, { id, checks: ['preview_gate'], merge: true }, realVerifyDeps)
    const names = v.results.map((r) => r.check)
    assert.ok(names.includes('artifact_gate'), `artifact_gate requested via merge: ${names}`)
    assert.equal(v.pass, true, JSON.stringify(v.results))
  } finally { await cleanup() }
})

/* ───────────── WI-2026-0018 ① — the seam is now mandatory (composition-root binding) ───────────── */

test('① verify requires injected deps: missing any one → ERR_MISSING_DEPS naming it', async () => {
  const { ws, id, cleanup } = await world()
  try {
    for (const drop of ['readProject', 'previewStart', 'previewStop', 'probeHealthUntil', 'PREVIEW_READY_TIMEOUT_MAX']) {
      const deps = { ...realVerifyDeps }
      delete deps[drop]
      await assert.rejects(
        () => verify(ws, { id, checks: ['head_match'] }, deps),
        (err) => { assert.match(err.message, new RegExp(`ERR_MISSING_DEPS.*${drop}`)); return true },
        `dropping ${drop} must fail fast`,
      )
    }
    await assert.rejects(
      () => verify(ws, { id, checks: ['head_match'] }),
      (err) => { assert.match(err.message, /ERR_MISSING_DEPS/); return true },
      'no deps at all must fail fast (binding lives at the index.js composition root)',
    )
  } finally { await cleanup() }
})

test('① preview_gate runs entirely through injected mocks — the runtime store is untouched', async () => {
  const { ws, id, cleanup } = await world()
  const calls = { readProject: 0, previewStart: 0, previewStop: 0 }
  const deps = {
    readProject: async () => { calls.readProject += 1; return { id: 'mock-project', prodBranch: 'main', preview: { ...FULL_PREVIEW, install: 'echo mock-install', build: 'echo mock-build', test: 'echo mock-test' } } },
    previewStart: async () => { calls.previewStart += 1; return { pid: 424242, port: 4321, healthy: true, detail: 'mock-start' } },
    previewStop: async () => { calls.previewStop += 1; return { stopped: true } },
    probeHealthUntil: async () => { throw new Error('probeHealthUntil must not run when started.healthy is true') },
    PREVIEW_READY_TIMEOUT_MAX: 180_000,
  }
  try {
    const v = await verify(ws, { id, checks: ['preview_gate'] }, deps)
    assert.equal(v.pass, true, JSON.stringify(v.results, null, 1))
    assert.deepEqual(calls, { readProject: 1, previewStart: 1, previewStop: 1 }, 'verify used exactly the injected seam')
    const gate = JSON.parse(await readFile(join(ws, 'tickets', id, 'evidence', 'preview-gate.json'), 'utf8'))
    assert.equal(gate.project, 'mock-project', 'gate evidence carries the mocked project')
    assert.ok(gate.steps.every((s) => s.pass), `all mock steps pass: ${gate.steps.map((s) => s.detail).join(' | ')}`)
    assert.match(gate.steps.find((s) => s.name === 'install').detail, /mock-install/, 'install ran the mocked command')
    assert.equal(gate.stop.ran, true, 'verify-owned mock instance is stopped through the injected previewStop')
  } finally { await cleanup() }
})

test('① PREVIEW_READY_TIMEOUT_MAX is read from deps and clamps the probe deadline', async () => {
  const { ws, id, cleanup } = await world()
  const seen = []
  const deps = {
    ...realVerifyDeps,
    readProject: async () => ({ id: 'mock-project', prodBranch: 'main', preview: { ...FULL_PREVIEW, readyTimeout: 999_999 } }),
    // a start without its own poll (healthy undefined) is what sends the gate down the probe path
    previewStart: async () => ({ pid: 424242, port: 4321, detail: 'mock-start' }),
    previewStop: async () => ({ stopped: true }),
    probeHealthUntil: async (_health, _url, _cwd, deadline) => { seen.push(deadline); return { ok: true } },
    PREVIEW_READY_TIMEOUT_MAX: 5000,
  }
  try {
    const v = await verify(ws, { id, checks: ['preview_gate'] }, deps)
    assert.equal(v.pass, true, JSON.stringify(v.results, null, 1))
    assert.equal(seen.length, 1, 'the gate probed exactly once through the injected seam')
    assert.ok(seen[0] <= 5000, `deadline clamped to the INJECTED max (≤5000ms), got ${seen[0]}`)
    assert.match(v.results[0].detail, /health:✓/, 'gate still reports health through the normal path')
    const gate = JSON.parse(await readFile(join(ws, 'tickets', id, 'evidence', 'preview-gate.json'), 'utf8'))
    assert.match(gate.steps.find((s) => s.name === 'health').detail, /独立探测/, 'probed independently through the injected seam')
  } finally { await cleanup() }
})

test('① structural: index.js composition root assembles the real deps; verifier.js imports no runtime store', async () => {
  const libDir = join(import.meta.dirname, '..', 'lib')
  const verifier = await readFile(join(libDir, 'verifier.js'), 'utf8')
  assert.doesNotMatch(verifier, /project-store/, 'AC-3: verifier.js no longer imports the runtime store')

  const index = await readFile(join(libDir, '..', 'index.js'), 'utf8')
  assert.match(index, /PREVIEW_READY_TIMEOUT_MAX/, 'index.js imports the ready-timeout bound')
  assert.match(index, /VERIFY_DEPS\s*=\s*\{/, 'index.js assembles the verify deps object at the composition root')
})

test('② readTicketLite is gone; TICKET.md frontmatter semantics delegate to ticket-store parseFrontmatter', async () => {
  const libDir = join(import.meta.dirname, '..', 'lib')
  const verifier = await readFile(join(libDir, 'verifier.js'), 'utf8')
  assert.doesNotMatch(verifier, /readTicketLite/, 'AC-3: the duplicated frontmatter parser is deleted')
  assert.match(verifier, /parseFrontmatter/, 'parsing semantics live in one place (ticket-store)')
})

test('① TICKET.md without frontmatter → verify reports the missing-repo error (② parseFrontmatter null path)', async () => {
  const { ws, id, cleanup } = await world()
  try {
    await writeFile(join(ws, 'tickets', id, 'TICKET.md'), '# no frontmatter here\n', 'utf8')
    const v = await verify(ws, { id, checks: ['head_match'] }, realVerifyDeps)
    assert.equal(v.pass, false)
    assert.match(v.error, /repo 不存在/)
    assert.deepEqual(v.results, [])
  } finally { await cleanup() }
})
