/**
 * Unit tests for autowonder ticket store + verifier.
 * Run: node --test test/*.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

import {
  parseFrontmatter, serializeFrontmatter, initTicket, transition, handoff, board, readTicket, loadSquads,
} from '../lib/ticket-store.js'
import { verify } from '../lib/verifier.js'
import { realVerifyDeps } from '../test-support/verify-deps.js'
import { residueTolerable } from '../test-support/residue-tolerance.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

// WI-2026-0017: self-built git fixture replaces the gitignored external demo repo.
let DEMO_REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); DEMO_REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-test-'))
  return ws
}

test('frontmatter round-trips scalars, quoting and order', () => {
  const src = '---\nid: WI-2026-0001\ntitle: "a: b # c"\nstatus: done\n---\n\n# Body\n'
  const p = parseFrontmatter(src)
  assert.equal(p.fm.title, 'a: b # c')
  assert.equal(p.fm.status, 'done')
  assert.equal(p.body, '# Body\n')
  const out = serializeFrontmatter({ ...p.fm, status: 'intake', extra: 'x y' }, ['id', 'title', 'status'], p.body)
  const q = parseFrontmatter(out)
  assert.equal(q.fm.status, 'intake')
  assert.equal(q.fm.extra, 'x y')
  assert.deepEqual(q.order.slice(0, 3), ['id', 'title', 'status'])
})

test('init → transition → handoff → board lifecycle', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(null)
    const r = await initTicket(ws, squads, {
      id: 'WI-2099-0001', title: '测试工单', squad: 'standard', repo: DEMO_REPO, type: 'feature', size: 'S',
      body: '# 测试\n\n验收标准：\n1. x\n',
    })
    assert.equal(r.action, 'created')
    assert.equal(r.squad.steps.length, 5)
    assert.equal(r.squad.roles[0], 'architect')
    assert.ok(existsSync(join(r.dir, 'evidence')))

    const t0 = await readTicket(ws, 'WI-2099-0001')
    assert.equal(t0.fm.status, 'intake')
    assert.equal(t0.fm.branch, 'wi/WI-2099-0001')
    assert.equal(t0.fm.repo, DEMO_REPO)
    assert.match(t0.body, /验收标准/)

    // duplicate init without reset → exists
    const dup = await initTicket(ws, squads, { id: 'WI-2099-0001' })
    assert.equal(dup.action, 'exists')

    // missing required fields
    await assert.rejects(() => initTicket(ws, squads, { id: 'WI-2099-0002', title: 'x' }), /缺少必填项/)

    // unknown squad
    await assert.rejects(() => initTicket(ws, squads, { id: 'WI-2099-0002', title: 'x', squad: 'nope', repo: DEMO_REPO }), /未知模式/)

    // transition: intake → planning → implementing (the deterministic state machine rejects skipping design+plan)
    await assert.rejects(() => transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '跳步' }), /非法迁移.*先做 design\+plan/)
    await transition(ws, { id: 'WI-2099-0001', status: 'planning', step: 'design+plan', assignee: 'architect', summary: '派 architect | 设计', size: 'M' })
    const tr1 = await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev | 实现' })
    assert.equal(tr1.from.status, 'planning')
    assert.equal(tr1.to.status, 'implementing')
    assert.equal(tr1.canProceed, true)
    const t1 = await readTicket(ws, 'WI-2099-0001')
    assert.equal(t1.fm.size, 'M')
    assert.match(t1.log, /\| dev \| implement \| 派 dev \\?\| 实现 \|/)

    // invalid status
    await assert.rejects(() => transition(ws, { id: 'WI-2099-0001', status: 'nope', step: 'x', assignee: 'dev', summary: 's' }), /status 不合法/)
    // blocked needs reason
    await assert.rejects(() => transition(ws, { id: 'WI-2099-0001', status: 'blocked', step: 'x', assignee: 'human', summary: 's' }), /blocked_reason/)
    await transition(ws, { id: 'WI-2099-0001', status: 'blocked', step: 'implement', assignee: 'human', summary: '等需求方', blocked_reason: '缺信息' })
    await assert.rejects(() => transition(ws, { id: 'WI-2099-0001', status: 'testing', step: 'testing', assignee: 'qa', summary: '跳' }), /非法迁移.*回到 implement/)
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '解除阻塞' })

    // handoff: dev opens D-1, D-2 + assumption
    const h1 = await handoff(ws, {
      id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', version: 'main..abc', evidence: 'evidence/code-delivery.md',
      opens: ['D:404 运行时未实测', 'D:重启归零未实测'], assumptions: ['byPath 闭集'], next: 'QA 请实测 D-1/D-2',
    })
    assert.deepEqual(h1.opened.sort(), ['A-1', 'D-1', 'D-2'])
    assert.equal(h1.canProceed, true, 'D 和 A 不阻塞')

    // handoff: reviewer opens R-1 → blocking
    const h2 = await handoff(ws, { id: 'WI-2099-0001', role: 'reviewer', step: 'reviewing', verdict: 'REJECT', opens: ['R:缺异常处理'], next: 'dev 返工' })
    assert.deepEqual(h2.blockingOpen, ['R-1'])
    assert.equal(h2.canProceed, false)

    // transition now reports blocking
    const tr2 = await transition(ws, { id: 'WI-2099-0001', status: 'reviewing', step: 'reviewing', assignee: 'reviewer', summary: '打回' })
    assert.deepEqual(tr2.blockingOpen, ['R-1'])
    assert.ok(tr2.hint)

    // close unknown id → error
    await assert.rejects(() => handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', closes: ['R-9'] }), /未登记/)
    // duplicate id → error
    await assert.rejects(() => handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', opens: ['D-1:again'] }), /已登记/)
    // explicit continuation numbering D-3
    const h3 = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', opens: ['D-3:explicit'], closes: ['R-1'], close_notes: { 'R-1': '已修复 abc123' } })
    assert.deepEqual(h3.opened, ['D-3'])
    assert.deepEqual(h3.closed, ['R-1'])
    assert.equal(h3.canProceed, true)

    // HANDOFF has 3 sections, LOG has rows, registry persisted
    const t2 = await readTicket(ws, 'WI-2099-0001')
    assert.equal((t2.handoff.match(/^## \d+\./gm) || []).length, 3)
    assert.match(t2.handoff, /\*\*核销\*\*：R-1（已修复 abc123）/)
    assert.equal(t2.registry.find((r) => r.id === 'R-1').status, 'closed')
    assert.equal(t2.openItems.length, 4) // D-1 D-2 A-1 D-3

    // board
    const b = await board(ws)
    assert.equal(b.tickets.length, 1)
    assert.equal(b.tickets[0].status, 'reviewing')
    assert.equal(b.tickets[0].openItems, 4)
    assert.equal(b.tickets[0].blockingOpen, 0)

    // evidence archiving on reset
    await writeFile(join(t2.dir, 'evidence', 'design.md'), '# old')
    const rs = await initTicket(ws, squads, { id: 'WI-2099-0001', reset: true })
    assert.equal(rs.action, 'reset')
    const t3 = await readTicket(ws, 'WI-2099-0001')
    assert.equal(t3.fm.status, 'intake')
    assert.deepEqual(t3.evidence, [], 'evidence/ emptied')
    assert.equal(t3.registry.length, 0, 'registry cleared')
    assert.match(t3.log, /重置重跑/)
    assert.ok(existsSync(join(t3.dir, 'evidence', '_stale')), 'stale archive exists')
    assert.equal((t3.handoff.match(/^## \d+\./gm) || []).length, 3, 'handoff history preserved')
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

test('custom squad from yaml overrides built-in', async () => {
  const ws = await tmpWs()
  try {
    await mkdir(join(ws, 'squads'))
    await writeFile(join(ws, 'squads', 'quick.yaml'), 'steps:\n  - implement\n  - testing\nroles:\n  - dev\n  - qa\n')
    await writeFile(join(ws, 'squads', 'solo.yaml'), 'steps: [implement, releasing]\n') // malformed mini-yaml: no list → ignored
    const s = await loadSquads(join(ws, 'squads'))
    assert.deepEqual(s.quick.steps, ['implement', 'testing'])
    assert.deepEqual(s.solo.steps, ['implement', 'testing', 'releasing'], 'malformed override keeps built-in')
} finally { await rm(ws, { recursive: true, force: true }) }
})

test('WI-2026-0037: SKILL_FOR_ROLE 补 architect → aw-architect（lessons promote / tags 认岗）', async () => {
  const store = await import('../lib/ticket-store.js')
  assert.equal(store.SKILL_FOR_ROLE?.architect, 'aw-architect')
})

test('verifier: head_match / artifact_gate / tag_points / residue against demo-api', async () => {
  const ws = await tmpWs()
  try {
    const id = 'WI-2099-0099'
    const dir = join(ws, 'tickets', id, 'evidence')
    await mkdir(dir, { recursive: true })
    const git = (...a) => execFileSync('git', a, { cwd: DEMO_REPO, encoding: 'utf8' }).trim()
    // Use the latest tag reachable from main rather than --points-at main: main may carry
    // docs-only commits past the last tagged merge (owner-direct edits), which is legitimate.
    const tag = git('describe', '--tags', '--abbrev=0', 'main').trim()
    const mainSha = git('rev-parse', `${tag}^{commit}`)
    // Pin the branch ref to the tagged commit: head_match compares code-delivery's sha against `git rev-parse <branch>`,
    // and `main` itself may have advanced past the tag with docs-only commits.
    await writeFile(join(ws, 'tickets', id, 'TICKET.md'), `---\nid: ${id}\nrepo: ${DEMO_REPO}\nbranch: ${tag}\n---\n`)
    await writeFile(join(dir, 'code-delivery.md'), `# d\n- head_commit：${mainSha}\n`)
    // head_match / artifact_gate / tag_points / residue are ref-based and work on the pinned tag;
    // tests_green requires HEAD to be on the branch under test, so it runs against `main` (where HEAD is).
    const v = await verify(ws, { id, checks: ['head_match', 'artifact_gate', 'residue'], main: mainSha, tag }, realVerifyDeps)
    const g = await verify(ws, { id, checks: ['tests_green'], main: mainSha, tag, branch_override: 'main' }, realVerifyDeps)
    // 0089 DEF-1（返工 2，QA 探针实证）：residue 的 tmp 子项扫全局 os.tmpdir()——跨测试文件共享态，
    // 与并发兄弟夹具（verify-test-gate RED 复放的 aw-red-* worktree tmp 目录）互踩 → 误判红。与
    // windows-compat W4（0089 R-1）同类暴露点同一模式：复扫稳定性判据抽到
    // test-support/residue-tolerance.js（WI-2026-0090，抽出可测以便模拟「进程泄漏 ∩ tmp 瞬时互踩」；
    // 判据与原内联版同款；产品 residue 语义未动，仍是硬检查——真残留/进程泄漏仍红）。
    const residue = v.results.find((x) => x.check === 'residue')
    const residueTolerated = await residueTolerable(residue,
      async () => (await readdir(tmpdir())).filter((x) => /^(aw-red-|wi-)/.test(x)))
    for (const r of g.results) assert.equal(r.pass, true, `${r.check}: ${r.detail}`)
    for (const r of v.results) {
      assert.ok(r.pass === true || (r === residue && residueTolerated),
        `${r.check}: ${r.detail}${r === residue && residueTolerated ? '（0089 DEF-1 兄弟互踩容忍）' : ''}`)
    }
    assert.equal(v.pass || residueTolerated, true)
    const tp = await verify(ws, { id, checks: ['tag_points'], tag, main: mainSha }, realVerifyDeps)
    assert.equal(tp.results[0].pass, true, tp.results[0].detail)
    // bad tag → fail
    const bad = await verify(ws, { id, checks: ['tag_points'], tag: 'v0.0.0-does-not-exist', main: mainSha }, realVerifyDeps)
    assert.equal(bad.results[0].pass, false)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── WI-2026-0090（0089 R-3）：容忍前置——进程段非空（泄漏嫌疑）→ 不容忍，保持红 ── */

test('0089 R-3: 容忍前置——进程段非空 + tmp 瞬时互踩（交集空）→ 不容忍（进程泄漏不放行）', async () => {
  const detail = 'worktrees=1；tmp=aw-red-transient；server 进程=12345 node src/server.js | 12346 npm start'
  const tolerated = await residueTolerable({ pass: false, detail }, async () => [])
  assert.equal(tolerated, false, '进程段非空=泄漏嫌疑 → 不容忍保持红；tmp 互踩不得连带放行进程红')
})

test('0089 R-3: 对照——进程段=无 + tmp 瞬时互踩（交集空）→ 容忍生效（DEF-1 判据不变）', async () => {
  const detail = 'worktrees=1；tmp=aw-red-transient；server 进程=无'
  const tolerated = await residueTolerable({ pass: false, detail }, async () => [])
  assert.equal(tolerated, true, '进程干净 + 兄弟瞬时互踩 → 容忍（0089 DEF-1 语义保持）')
})
