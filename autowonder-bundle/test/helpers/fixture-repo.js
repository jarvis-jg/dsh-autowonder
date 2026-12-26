/**
 * WI-2026-0017 — self-built git repo fixture for the test suite.
 *
 * The suite used to depend on a gitignored demo repo sitting next to the
 * bundle, so every fresh clone ran `npm test` red. This helper builds a
 * minimal, disposable git repo in a temp dir instead: init -b main, a
 * package.json with a runnable `npm test`, one src module + smoke test,
 * a commit (with inline -c identity, no global config needed) and a
 * lightweight tag v0.1.0 on main (verifier tag_points / describe --tags
 * use it). `npm test` on the fixture exits 0, so tests_green can pass.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const run = promisify(execFile)

/**
 * Build the fixture repo. Returns { root, repoPath }: root is the temp dir
 * (pass it to destroyFixtureRepo), repoPath is the git repo itself
 * (basenames as "demo-api" so repo-basename lesson matching keeps working).
 */
export async function createFixtureRepo() {
  const root = await mkdtemp(join(tmpdir(), 'aw-fixture-'))
  const repoPath = join(root, 'demo-api')
  const git = (...args) => run('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@test', ...args], { cwd: repoPath })
  await mkdir(join(repoPath, 'src'), { recursive: true })
  await mkdir(join(repoPath, 'test'), { recursive: true })
  await writeFile(join(repoPath, 'package.json'), `${JSON.stringify({
    name: 'fixture',
    version: '0.1.0',
    private: true,
    type: 'module',
    scripts: { test: 'node --test' },
  }, null, 2)}\n`)
  await writeFile(join(repoPath, 'src', 'index.js'), 'export const greet = (who) => `hello ${who}`\n')
  await writeFile(join(repoPath, 'test', 'smoke.test.js'), [
    "import { test } from 'node:test'",
    "import assert from 'node:assert/strict'",
    "import { greet } from '../src/index.js'",
    '',
    "test('fixture smoke: greet works', () => {",
    "  assert.equal(greet('fixture'), 'hello fixture')",
    '})',
    '',
  ].join('\n'))
  await git('init', '-b', 'main')
  await git('add', '-A')
  await git('commit', '-m', 'fixture: minimal runnable repo')
  await git('tag', 'v0.1.0')
  return { root, repoPath }
}

/** Remove the fixture's temp root. No-op when called with null/undefined. */
export async function destroyFixtureRepo(fixture) {
  if (!fixture || !fixture.root) return
  await rm(fixture.root, { recursive: true, force: true })
}
