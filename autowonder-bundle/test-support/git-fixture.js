/**
 * Shared git fixture for tests: builds a real throwaway git repo under a temp dir.
 * All git calls carry -c user.name/user.email so tests never depend on global git config.
 */
import { execFileSync } from 'node:child_process'
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const G = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })

/**
 * makeRepo(parent, { branches = [], serverFixture = false }) → { root, mainSha, files }
 *  - git init -b main + one initial commit (A-1: git ≥ 2.28)
 *  - serverFixture=true additionally writes server.js (reads AW_PORT/PORT, /health → 200) and
 *    test/smoke.test.js — used by preview lifecycle and preview_gate tests.
 */
export async function makeRepo(parent, { branches = [], serverFixture = false } = {}) {
  const root = await mkdtemp(join(parent, 'repo-'))
  G(['init', '-b', 'main'], root)
  const files = {
    'index.js': 'export default 1\n',
    'package.json': JSON.stringify({ name: 'fixture', private: true, type: 'module' }, null, 2) + '\n',
  }
  if (serverFixture) {
    files['server.js'] = [
      "import http from 'node:http'",
      "const port = Number(process.env.AW_PORT || process.env.PORT || 0)",
      "const s = http.createServer((req, res) => {",
      "  if (req.url === '/health') { res.statusCode = 200; res.end('ok') } else { res.statusCode = 404; res.end('nope') }",
      "})",
      "s.listen(port, '127.0.0.1', () => console.log('listening on', port))",
      '',
    ].join('\n')
    files['test/smoke.test.js'] = [
      "import test from 'node:test'",
      "import assert from 'node:assert/strict'",
      "test('smoke', () => { assert.equal(1 + 1, 2) })",
      '',
    ].join('\n')
  }
  for (const [name, content] of Object.entries(files)) {
    await mkdir(join(root, name, '..'), { recursive: true })
    await writeFile(join(root, name), content)
  }
  G(['add', '.'], root)
  G(['commit', '-m', 'init'], root)
  const mainSha = G(['rev-parse', 'HEAD'], root).trim()
  for (const b of branches) if (b !== 'main') G(['branch', b], root)
  return { root, mainSha, files }
}
