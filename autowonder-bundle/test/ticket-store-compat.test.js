/**
 * WI-2026-0014 C5 — ticket-store frontmatter compatibility: FM_ORDER gains `project`/`code_root`
 * right after `branch`; old tickets (without the two keys) must serialize BYTE-FOR-BYTE unchanged.
 * Run: node --test test/ticket-store-compat.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { FM_ORDER, parseFrontmatter, serializeFrontmatter, initTicket, loadSquads, readTicket, board } from '../lib/ticket-store.js'
import { makeRepo } from '../test-support/git-fixture.js'

/** An old-style ticket frontmatter: no project / code_root keys (pre-WI-0014). */
const OLD_SRC = '---\nid: WI-2026-0001\ntitle: t\nrepo: /some/repo\nbranch: wi/WI-2026-0001\nbase_commit: abc\n---\n\n# Body\n'

test('FM_ORDER places project/code_root between branch and base_commit', () => {
  const i = FM_ORDER.indexOf('branch')
  assert.equal(FM_ORDER.indexOf('project'), i + 1)
  assert.equal(FM_ORDER.indexOf('code_root'), i + 2)
  assert.equal(FM_ORDER.indexOf('base_commit'), i + 3)
  // WI-2027-0019：+ scopes（after mode，design §3 0014/0030 式样；缺省不写键，旧票字节不变——下方回归锁同证）
  assert.equal(FM_ORDER.length, 24, '20 old keys + project/code_root (0014) + mode (0030, after squad) + scopes (0019, after mode), nothing dropped')
  assert.equal(FM_ORDER.indexOf('scopes'), FM_ORDER.indexOf('mode') + 1, 'scopes 插在 mode 之后（WI-2027-0019）')
})

test('REGRESSION LOCK: an old ticket (no project/code_root) serializes byte-for-byte unchanged', () => {
  const p = parseFrontmatter(OLD_SRC)
  // Expected output derived from the pre-WI-0014 order (id,title,repo,branch,base_commit), independent
  // of the implementation: serializeFrontmatter must not invent, reorder, or drop any line.
  assert.equal(serializeFrontmatter(p.fm, FM_ORDER, p.body), OLD_SRC)
})

test('a new ticket with project/code_root emits them right after branch, before base_commit', () => {
  const p = parseFrontmatter(OLD_SRC)
  const fm = { ...p.fm, project: 'autowonder', code_root: '/tmp/ws/tickets/WI-2026-0001/code' }
  const out = serializeFrontmatter(fm, FM_ORDER, p.body)
  const keys = out.split('\n').slice(1).filter((l) => l && l !== '---').map((l) => l.split(':')[0])
  assert.deepEqual(keys.slice(3, 6), ['branch', 'project', 'code_root'], 'insertion point')
  assert.equal(keys[6], 'base_commit')
  const q = parseFrontmatter(out)
  assert.equal(q.fm.project, 'autowonder')
  assert.equal(q.fm.code_root, '/tmp/ws/tickets/WI-2026-0001/code')
})

test('initTicket with args.project stores project and defaults branch to aw/<id>', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-fm-'))
  try {
    const { root } = await makeRepo(ws)
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), {
      id: 'WI-2099-0001', title: 't', squad: 'standard', repo: root, project: 'autowonder', body: 'b',
    })
    assert.equal(r.fm.project, 'autowonder')
    assert.equal(r.fm.branch, 'aw/WI-2099-0001', 'project tickets default to the aw/ branch')
    const t = await readTicket(ws, 'WI-2099-0001')
    assert.equal(t.fm.project, 'autowonder')
    assert.equal(t.fm.branch, 'aw/WI-2099-0001')

    // explicit branch still wins
    const r2 = await initTicket(ws, await loadSquads(join(ws, 'squads')), {
      id: 'WI-2099-0003', title: 't3', squad: 'standard', repo: root, project: 'autowonder', branch: 'hotfix/x', body: 'b',
    })
    assert.equal(r2.fm.branch, 'hotfix/x')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('initTicket without project keeps the old wi/<id> default and no project key', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-fm-'))
  try {
    const { root } = await makeRepo(ws)
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), {
      id: 'WI-2099-0001', title: 't', squad: 'standard', repo: root, body: 'b',
    })
    assert.equal(r.fm.branch, 'wi/WI-2099-0001', 'legacy default preserved')
    assert.equal('project' in r.fm, false)
    const b = await board(ws)
    assert.equal(b.tickets[0].project, '', 'old tickets board with empty project/branch')
    assert.equal(b.tickets[0].branch, 'wi/WI-2099-0001')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
