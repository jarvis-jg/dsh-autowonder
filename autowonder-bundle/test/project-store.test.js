/**
 * Unit tests for lib/project-store.js — projects.json registry CRUD + validation (WI-2026-0014 C1).
 * Run: node --test test/project-store.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

import { makeRepo } from '../test-support/git-fixture.js'
import {
  PROJECT_ID_RE, isGitWorkTree, branchExists,
  listProjects, readProject, validateProject, saveProject, deleteProject,
} from '../lib/project-store.js'

const G = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })

async function tmpWs() { return mkdtemp(join(tmpdir(), 'aw-proj-')) }

test('PROJECT_ID_RE: lowercase letters/digits/hyphens, starts with a letter, ≤32 chars', () => {
  for (const ok of ['autowonder', 'a', 'ab-cd-12']) assert.ok(PROJECT_ID_RE.test(ok), ok)
  for (const bad of ['Auto', '-x', 'a_b', 'a'.repeat(33), '']) assert.equal(PROJECT_ID_RE.test(bad), false, bad)
})

test('validateProject normalizes defaults, resolves local repo absolute, returns the project', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    const p = await validateProject(ws, { id: 'demo', name: 'Demo', repo: root, prodBranch: 'main' })
    assert.equal(p.id, 'demo')
    assert.equal(p.repo, root, 'local repo resolved to absolute path')
    assert.deepEqual(p.preview, { port: 0, readyTimeout: 30000, install: '', build: '', test: '', start: '', health: '' },
      'preview sub-object filled with defaults')
    assert.deepEqual(p.warnings, [])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateProject rejects missing id/name/repo/prodBranch with ERR_MISSING_FIELD', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    for (const drop of ['id', 'name', 'repo', 'prodBranch']) {
      const input = { id: 'demo', name: 'n', repo: root, prodBranch: 'main' }
      delete input[drop]
      await assert.rejects(() => validateProject(ws, input), /ERR_MISSING_FIELD/, drop)
    }
    await assert.rejects(() => validateProject(ws, null), /ERR_MISSING_FIELD/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateProject rejects malformed ids with ERR_BAD_PROJECT_ID', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    await assert.rejects(() => validateProject(ws, { id: 'Bad_ID', name: 'n', repo: root, prodBranch: 'main' }), /ERR_BAD_PROJECT_ID/)
    await assert.rejects(() => validateProject(ws, { id: 'a'.repeat(33), name: 'n', repo: root, prodBranch: 'main' }), /ERR_BAD_PROJECT_ID/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateProject rejects a missing local repo path with ERR_PROJECT_REPO_MISSING', async () => {
  const ws = await tmpWs()
  try {
    await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: join(ws, 'nope'), prodBranch: 'main' }), /ERR_PROJECT_REPO_MISSING/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateProject rejects a non-git directory with ERR_NOT_GIT_REPO', async () => {
  const ws = await tmpWs()
  try {
    const empty = join(ws, 'empty')
    await mkdir(empty)
    await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: empty, prodBranch: 'main' }), /ERR_NOT_GIT_REPO/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateProject rejects a missing prodBranch with ERR_BRANCH_MISSING', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: root, prodBranch: 'ghost' }), /ERR_BRANCH_MISSING/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateProject lets remote URL repos through with a prepare-time warning (V3: no credential checks)', async () => {
  const ws = await tmpWs()
  try {
    const p = await validateProject(ws, { id: 'remote-ok', name: 'R', repo: 'https://example.com/x/y.git', prodBranch: 'main' })
    assert.ok(p.warnings.some((w) => /prepare/.test(w)), 'warning says validation deferred to prepare')
    const ssh = await validateProject(ws, { id: 'remote-ssh', name: 'R', repo: 'git@example.com:x/y.git', prodBranch: 'main' })
    assert.ok(ssh.warnings.length >= 1)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateProject rejects non-integer port/readyTimeout (A-7: strict, no silent coercion)', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: root, prodBranch: 'main', preview: { port: 'soon' } }), /port/)
    await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: root, prodBranch: 'main', preview: { port: -1 } }), /port/)
    await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: root, prodBranch: 'main', preview: { port: 1.5 } }), /port/)
    await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: root, prodBranch: 'main', preview: { readyTimeout: 'soon' } }), /readyTimeout/)
    // an integer string parses cleanly → accepted and normalized to a number
    const p = await validateProject(ws, { id: 'demo', name: 'n', repo: root, prodBranch: 'main', preview: { port: '3000' } })
    assert.equal(p.preview.port, 3000)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('R-3 validateProject clamps preview.readyTimeout to the 180s verify upper bound (0 and the bound itself stay legal)', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    // missing / 0 / exactly at the bound → all still fine
    assert.equal((await validateProject(ws, { id: 'a', name: 'n', repo: root, prodBranch: 'main' })).preview.readyTimeout, 30000)
    assert.equal((await validateProject(ws, { id: 'b', name: 'n', repo: root, prodBranch: 'main', preview: { readyTimeout: 0 } })).preview.readyTimeout, 0)
    assert.equal((await validateProject(ws, { id: 'c', name: 'n', repo: root, prodBranch: 'main', preview: { readyTimeout: 180000 } })).preview.readyTimeout, 180000)
    // beyond the bound → 400 ERR_BAD_PREVIEW_CONFIG with the bound and the reason spelled out
    await assert.rejects(
      () => validateProject(ws, { id: 'd', name: 'n', repo: root, prodBranch: 'main', preview: { readyTimeout: 180001 } }),
      (e) => {
        assert.match(e.message, /ERR_BAD_PREVIEW_CONFIG/)
        assert.match(e.message, /180000/, 'message states the numeric upper bound')
        assert.match(e.message, /180s/, 'message states the bound in seconds too')
        assert.match(e.message, /180/, 'message explains why (verify gate deadline)')
        return true
      })
    await assert.rejects(
      () => validateProject(ws, { id: 'e', name: 'n', repo: root, prodBranch: 'main', preview: { readyTimeout: 86400000 } }),
      /ERR_BAD_PREVIEW_CONFIG/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ───────── WI-2026-0034: validateProject 校验收口（剩余配置项） ───────── */

test('WI-2026-0034 validateProject rejects preview.port above the TCP upper bound 65535 (the bound itself stays legal)', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    assert.equal((await validateProject(ws, { id: 'a', name: 'n', repo: root, prodBranch: 'main', preview: { port: 65535 } })).preview.port, 65535)
    await assert.rejects(
      () => validateProject(ws, { id: 'b', name: 'n', repo: root, prodBranch: 'main', preview: { port: 65536 } }),
      (e) => {
        assert.match(e.message, /ERR_BAD_PREVIEW_CONFIG/)
        assert.match(e.message, /65535/, 'message states the numeric upper bound')
        return true
      })
    await assert.rejects(() => validateProject(ws, { id: 'c', name: 'n', repo: root, prodBranch: 'main', preview: { port: 999999 } }), /ERR_BAD_PREVIEW_CONFIG/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('WI-2026-0034 validateProject rejects non-string preview command fields (no silent String() coercion)', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    await assert.rejects(() => validateProject(ws, { id: 'a', name: 'n', repo: root, prodBranch: 'main', preview: { start: 123 } }), /ERR_BAD_PREVIEW_CONFIG/)
    await assert.rejects(() => validateProject(ws, { id: 'b', name: 'n', repo: root, prodBranch: 'main', preview: { health: { url: 'http://x' } } }), (e) => {
      assert.match(e.message, /ERR_BAD_PREVIEW_CONFIG/)
      assert.match(e.message, /health/, 'names the offending field')
      return true
    })
    await assert.rejects(() => validateProject(ws, { id: 'c', name: 'n', repo: root, prodBranch: 'main', preview: { install: true } }), /ERR_BAD_PREVIEW_CONFIG/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('WI-2026-0034 validateProject rejects a non-object preview (string/array used to be silently swallowed as {})', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    await assert.rejects(() => validateProject(ws, { id: 'a', name: 'n', repo: root, prodBranch: 'main', preview: 'node server.js' }), (e) => {
      assert.match(e.message, /ERR_BAD_PREVIEW_CONFIG/)
      assert.match(e.message, /对象/, 'message says preview must be an object')
      return true
    })
    await assert.rejects(() => validateProject(ws, { id: 'b', name: 'n', repo: root, prodBranch: 'main', preview: ['node'] }), /ERR_BAD_PREVIEW_CONFIG/)
    // null keeps the legacy "absent" semantics: defaults apply, no throw
    const p = await validateProject(ws, { id: 'c', name: 'n', repo: root, prodBranch: 'main', preview: null })
    assert.equal(p.preview.port, 0)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('WI-2026-0034 validateProject rejects malformed prodBranch with ERR_BAD_PROD_BRANCH (git ref rules; remote repos rely on it)', async () => {
  const ws = await tmpWs()
  try {
    // remote-URL form: registration does NO existence check (V3), so the format check is the only line
    const remote = 'https://example.com/x/y.git'
    for (const bad of ['a b', '../evil', 'feat..x', 'feat//y', '-oProxyCommand=x', 'feat^x', 'feat~1', 'feat:a', 'feat?x', 'feat*x', 'feat[x]', 'feat\\x', '.hidden', 'feat.lock', 'feat/', '@']) {
      await assert.rejects(() => validateProject(ws, { id: 'demo', name: 'n', repo: remote, prodBranch: bad }), /ERR_BAD_PROD_BRANCH/, bad)
    }
    for (const ok of ['main', 'release/1.2', 'feat_x', 'v1.0.0-rc.1', 'renovate/node-20.x']) {
      const p = await validateProject(ws, { id: 'ok', name: 'n', repo: remote, prodBranch: ok })
      assert.equal(p.prodBranch, ok, ok)
    }
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('WI-2026-0034 validateProject warns (non-blocking) on unknown keys: top level and preview typos', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    const p = await validateProject(ws, { id: 'demo', name: 'n', repo: root, prodBranch: 'main', extraTop: 'x', preview: { prot: 3000, start: 'node server.js' } })
    assert.ok(p.warnings.some((w) => w.includes('extraTop') && w.includes('未知')), 'top-level unknown key warned')
    assert.ok(p.warnings.some((w) => w.includes('prot') && w.includes('preview')), 'preview unknown key (typo for port) warned')
    assert.equal(p.preview.port, 0, 'typo key did NOT set the port — non-blocking warning only')
    assert.ok(!('extraTop' in p), 'unknown top-level key not carried into the project')
    // clean input → zero spurious warnings
    const clean = await validateProject(ws, { id: 'clean', name: 'n', repo: root, prodBranch: 'main' })
    assert.deepEqual(clean.warnings, [])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('saveProject upserts by id: created → updated, total counts, createdAt preserved, warnings not persisted', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    const p1 = await validateProject(ws, { id: 'demo', name: 'Demo', repo: root, prodBranch: 'main' })
    const r1 = await saveProject(ws, p1)
    assert.equal(r1.action, 'created'); assert.equal(r1.total, 1)
    const r2 = await saveProject(ws, { ...p1, name: 'Demo2' })
    assert.equal(r2.action, 'updated'); assert.equal(r2.total, 1)
    assert.equal(r2.project.name, 'Demo2')
    assert.equal(r2.project.createdAt, r1.project.createdAt, 'createdAt kept on update')
    assert.ok(r2.project.updatedAt)
    const raw = JSON.parse(await readFile(join(ws, 'projects.json'), 'utf8'))
    assert.equal(raw.length, 1)
    assert.equal('warnings' in raw[0], false, 'warnings are caller-facing only')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('deleteProject removes by id; deleting an unknown id → ERR_UNKNOWN_PROJECT', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    await saveProject(ws, await validateProject(ws, { id: 'demo', name: 'Demo', repo: root, prodBranch: 'main' }))
    const d = await deleteProject(ws, 'demo')
    assert.equal(d.action, 'deleted'); assert.equal(d.id, 'demo'); assert.equal(d.total, 0)
    await assert.rejects(() => deleteProject(ws, 'demo'), /ERR_UNKNOWN_PROJECT/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('listProjects: no file → []; corrupt json → ERR_PROJECTS_CORRUPT; readProject misses → null', async () => {
  const ws = await tmpWs()
  try {
    assert.deepEqual(await listProjects(ws), [], 'missing projects.json → empty list')
    assert.equal(await readProject(ws, 'demo'), null)
    await writeFile(join(ws, 'projects.json'), '{not json')
    await assert.rejects(() => listProjects(ws), /ERR_PROJECTS_CORRUPT/)
    await assert.rejects(() => saveProject(ws, { id: 'x' }), /ERR_PROJECTS_CORRUPT/, 'write path also refuses to silently clobber corrupt data')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('isGitWorkTree: true for a work tree, false for bare / empty dir / missing path', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws)
    assert.equal(await isGitWorkTree(root), true)
    const empty = join(ws, 'empty')
    await mkdir(empty)
    assert.equal(await isGitWorkTree(empty), false)
    const bare = join(ws, 'bare.git')
    await mkdir(bare)
    G(['init', '--bare'], bare)
    assert.equal(await isGitWorkTree(bare), false, 'bare repo is not a work tree')
    assert.equal(await isGitWorkTree(join(ws, 'nope')), false)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('branchExists: local branch hit, origin/<b> fallback, miss → false', async () => {
  const ws = await tmpWs()
  try {
    const { root } = await makeRepo(ws, { branches: ['feat'] })
    const clone = join(ws, 'clone')
    G(['clone', '--local', root, clone], ws)
    // a fresh clone carries local `main` and only the remote-tracking `origin/feat`
    assert.equal(await branchExists(clone, 'main'), true, 'local branch')
    assert.equal(await branchExists(clone, 'feat'), true, 'origin/<b> fallback')
    assert.equal(await branchExists(clone, 'ghost'), false)
  } finally { await rm(ws, { recursive: true, force: true }) }
})
