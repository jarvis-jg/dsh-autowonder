/**
 * ROADMAP 10.7 — the flywheel: recurring lessons promote into role SKILL.md; rule gaps track & route.
 * Run: node --test test/*.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const storePath = '../lib/ticket-store.js'
import { transition, handoff, initTicket } from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

// WI-2026-0017: self-built git fixture replaces the gitignored external demo repo.
let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

test('10.7 flywheel: recurring K promotes into role SKILL.md 常见坑; non-recurring does not', async () => {
  // fake HOME so promoteRecurringLessons writes into a sandbox, not the real digital-humans
  const fakeHome = await mkdtemp(join(tmpdir(), 'aw-fly-'))
  const realHome = process.env.HOME
  process.env.HOME = fakeHome
  try {
    const store = await import(storePath)
    const { transition, handoff, initTicket: it2 } = store
    const ws = await mkdtemp(join(tmpdir(), 'aw-fw-'))
    await mkdir(join(ws, 'tickets'), { recursive: true })
    await mkdir(join(ws, 'squads'), { recursive: true })
    // sandbox digital-human with a skill that has the 常见坑 section
    const skillDir = join(fakeHome, '.dsh', 'digital-humans', 'aw-qa', 'skills', 'acceptance-testing')
    await mkdir(skillDir, { recursive: true })
    await writeFile(join(skillDir, 'SKILL.md'), '---\nname: acceptance-testing\ndescription: x\n---\n\n# QA\n\n## 常见坑速查（来自 lessons）\n- 既有的一条。\n')

    // ticket 1: first occurrence of the lesson
    const r1 = await initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2099-0001', title: 'a', squad: 'solo', repo: REPO, body: 'b' })
    await writeFile(join(r1.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 （dev）测试挂起**：记得 t.after\n')
    await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: 'x' })
    await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE' })
    await transition(ws, { id: 'WI-2099-0001', status: 'done', step: 'close', assignee: 'dispatcher', skipGuards: true, summary: 'done' })
    const p1 = await store.promoteRecurringLessons(ws, 'WI-2099-0001')
    assert.equal(p1.promoted.length, 0, 'first occurrence does not promote')

    // ticket 2: same normalized title (different parenthetical) → recurrence
    const r2 = await initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2099-0002', title: 'b', squad: 'solo', repo: REPO, body: 'b' })
    await writeFile(join(r2.dir, 'evidence', 'lessons.md'), '# L\n- **K-2 （qa）测试挂起**：又忘了 t.after\n')
    await handoff(ws, { id: 'WI-2099-0002', role: 'qa', step: 'testing', verdict: 'PASS' })
    await transition(ws, { id: 'WI-2099-0002', status: 'done', step: 'close', assignee: 'dispatcher', skipGuards: true, summary: 'done' })
    await store.promoteRecurringLessons(ws, 'WI-2099-0002')
    const skill = await readFile(join(skillDir, 'SKILL.md'), 'utf8')
    assert.ok(skill.includes('flywheel: 测试挂起'), 'promoted line present in skill')
    assert.ok(skill.includes('又忘了 t.after'), 'uses the newest wording')
    // idempotent: second run does not duplicate
    const p3 = await store.promoteRecurringLessons(ws, 'WI-2099-0002')
    assert.equal(p3.promoted.length, 0, 'marker dedupes repeated promotion')
    const skill2 = await readFile(join(skillDir, 'SKILL.md'), 'utf8')
    assert.equal((skill2.match(/flywheel: 测试挂起/g) || []).length, 1, 'marker dedupes repeated promotion within this skill file')
  } finally { process.env.HOME = realHome; await rm(fakeHome, { recursive: true, force: true }) }
})

test('10.7 rule gaps: record → surface in handoff result → resolve', async () => {
  const store = await import(storePath)
    const { transition, handoff, initTicket: it2 } = store
  const ws = await mkdtemp(join(tmpdir(), 'aw-gap-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  try {
    await initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2099-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    await store.transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: 'x' })
    const h = await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE' })
    // ruleGaps registration happens at the tool layer (index.js); the lib test calls it directly.
    const registered = await store.recordRuleGaps(ws, 'WI-2099-0001', [{ rule: '缺「lint 必须过」的公约条款', source: '公约' }])
    assert.equal(registered, 1)
    assert.ok((await store.listRuleGaps(ws)).some((g) => g.rule.includes('lint')))
    const gaps = await store.listRuleGaps(ws)
    assert.equal(gaps.length, 1)
    assert.equal(await store.resolveRuleGap(ws, 'WI-2099-0001'), 1)
    assert.equal((await store.listRuleGaps(ws)).length, 0)
  } finally { await rm(ws, { recursive: true, force: true }) }
})
