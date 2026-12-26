/**
 * Unit tests for Phase 3 additions: lessons index, title/scope warnings, assumption resolution.
 * Run: node --test test/*.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { cp } from 'node:fs/promises'
import { existsSync } from 'node:fs'

import {
  extractLessons, indexLessons, relevantLessons, titleScopeWarnings, resolveAssumption, readTicket, initTicket, loadSquads, lossless,
  markResolved, readResolved, handoff,
} from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

// WI-2026-0017: self-built git fixture replaces the gitignored external demo repo.
let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-p3-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  // quickfix is a workspace-local custom squad; provide it so tests can use it.
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n')
  return ws
}

test('extractLessons parses K/P bullets only', () => {
  const l = extractLessons([
    '# x',
    '- **K-1 工具链闭环**：transition 全部正常返回',
    '- **P-1 规模口径**：测试不计入 → 建议改公约',
    '- 普通条目',
    '- **R-1 不是经验**：应忽略',
    '  - **K-2 缩进也认**：嵌套',
  ].join('\n'))
  assert.deepEqual(l.map((x) => x.id), ['K-1', 'P-1', 'K-2'])
  assert.equal(l[0].title, '工具链闭环')
  assert.match(l[1].body, /建议改公约/)
})

test('titleScopeWarnings catches title/exclusion contradiction, ignores clean tickets', () => {
  const bad = titleScopeWarnings('原样返回请求路径的查询串内容', '## 范围\n- 包含：新增路由\n- 不包含：查询串解析、按 method 区分\n')
  assert.equal(bad.length, 1)
  assert.match(bad[0], /查询串/)
  const bad2 = titleScopeWarnings('支持分页的列表', '## 范围\n不包含：\n- 分页\n- 排序\n')
  assert.equal(bad2.length, 1, 'heading-style exclusion list is parsed')
  const clean = titleScopeWarnings('增加 /stats 按首次请求顺序输出键', '## 范围\n- 不包含：持久化、新增路由\n')
  assert.equal(clean.length, 0)
  const none = titleScopeWarnings('随便', '')
  assert.equal(none.length, 0)
})

test('indexLessons folds a ticket into _lessons/index.md idempotently; relevantLessons matches by squad/type/repo', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    const r = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'quickfix', repo: REPO, body: 'b' })
    await writeFile(join(r.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 进程纪律**：pgrep 用括号技巧 src/serv[e]r.js\n- **P-1 规模口径**：测试不计入\n')
    const a = await indexLessons(ws, 'WI-2099-0001')
    assert.equal(a.indexed, 2)
    const b = await indexLessons(ws, 'WI-2099-0001')
    assert.equal(b.indexed, 2)
    const text = await (await import('node:fs/promises')).readFile(join(ws, 'tickets', '_lessons', 'index.md'), 'utf8')
    assert.equal((text.match(/K-1 进程纪律/g) || []).length, 1, 'no duplicate blocks on re-index')
    const hints = await relevantLessons(ws, { squad: 'quickfix', type: 'feature', repo: REPO })
    assert.ok(hints.length >= 1, 'matches by repo basename demo-api')
    const none = await relevantLessons(ws, { squad: 'fullchain', type: 'spike', repo: '/nope/other' })
    assert.equal(none.length, 0)
    // ticket_init surface them
    const t2 = await initTicket(ws, squads, { id: 'WI-2099-0002', title: 't2', squad: 'quickfix', repo: REPO, body: 'b' })
    assert.ok(Array.isArray(t2.lessonHints) && t2.lessonHints.length >= 1)
    assert.deepEqual(t2.warnings, [])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('relevantLessons filters resolved lessons, de-duplicates by title, and weights type > squad > repo', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    // Two tickets, same lesson title (older + newer), plus a resolved one.
    const a = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 'a', squad: 'solo', repo: REPO, body: 'b' })
    await writeFile(join(a.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 进程纪律**：pgrep 用括号技巧\n- **P-1 已修的文档问题**：squads 自相矛盾\n')
    const b = await initTicket(ws, squads, { id: 'WI-2099-0002', title: 'b', squad: 'solo', repo: REPO, body: 'b' })
    await writeFile(join(b.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 进程纪律**：新版描述——应覆盖旧版\n- **K-2 bug 调试**：先复现再修\n')
    await indexLessons(ws, 'WI-2099-0001'); await indexLessons(ws, 'WI-2099-0002')

    const all = await relevantLessons(ws, { squad: 'solo', type: 'bug', repo: REPO })
    const k1 = all.filter((x) => x.title === '进程纪律')
    assert.equal(k1.length, 1, 'same title de-duplicated')
    assert.equal(k1[0].from, 'WI-2099-0002', 'newer ticket wins')
    assert.match(k1[0].body, /新版描述/)
    assert.ok(all.some((x) => x.id === 'K-2' && /调试/.test(x.title)), 'type-relevant lesson present')

    // Resolve P-1 globally → it disappears.
    await markResolved(ws, ['P-1'], 'fixed elsewhere')
    const after = await relevantLessons(ws, { squad: 'solo', type: 'bug', repo: REPO })
    assert.equal(after.some((x) => x.id === 'P-1'), false, 'resolved lesson filtered')
    assert.ok((await readResolved(ws))['P-1'])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('resolveAssumption accepts/rejects A-n, rejects double close, and opens a follow-up ticket on reject', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    const r = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    const { handoff } = await import('../lib/ticket-store.js')
    await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', assumptions: ['byPath 闭集', 'README 在范围内'] })
    const a = await resolveAssumption(ws, 'WI-2099-0001', { n: 1, decision: 'accept', note: 'ok' })
    assert.equal(a.decision, 'accept'); assert.equal(a.openAssumptions, 1); assert.equal(a.followUp, undefined)
    await assert.rejects(() => resolveAssumption(ws, 'WI-2099-0001', { n: 1, decision: 'accept' }), /已是 closed/)
    await assert.rejects(() => resolveAssumption(ws, 'WI-2099-0001', { n: 9, decision: 'accept' }), /未登记/)
    await assert.rejects(() => resolveAssumption(ws, 'WI-2099-0001', { n: 2, decision: 'maybe' }), /accept 或 reject/)
    const b = await resolveAssumption(ws, 'WI-2099-0001', { n: 2, decision: 'reject', note: 'README 另开票', newTitle: '文档单独整理' })
    assert.equal(b.decision, 'reject'); assert.equal(b.openAssumptions, 0)
    assert.ok(b.followUp && b.followUp.id === 'WI-2099-0002')
    const t = await readTicket(ws, 'WI-2099-0001')
    assert.equal(t.registry.find((x) => x.id === 'A-2').decision, 'reject')
    assert.match(t.log, /假设 A-2/)
    const f = await readTicket(ws, 'WI-2099-0002')
    assert.ok(f.body.includes('WI-2099-0001') && f.body.includes('A-2') && f.body.includes('README 另开票'))
    assert.equal(f.fm.squad, 'solo', 'follow-up inherits squad')
    // everything is lossless
    assert.equal(JSON.stringify(lossless(b)).includes('undefined'), false)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('severity: "R:minor: …" is tracked but never blocks; R/DEF/Q default to major; A/DR default to info', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    const r = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    // minor R + info DR + major R + default DEF
    const h = await handoff(ws, { id: 'WI-2099-0001', role: 'reviewer', step: 'reviewing', verdict: 'PASS',
      opens: ['R:minor: for…of 串行断言', 'DR:设计风险', 'R:major: 真问题', 'DEF:默认严重度', 'A:假设'] })
    assert.deepEqual(h.blockingOpen, ['R-2', 'DEF-1'], 'minor R and A/DR do not block; major/default R/DEF do')
    const t = await readTicket(ws, 'WI-2099-0001')
    const byId = Object.fromEntries(t.registry.map((x) => [x.id, x]))
    assert.equal(byId['R-1'].severity, 'minor'); assert.equal(byId['R-2'].severity, 'major'); assert.equal(byId['DR-1'].severity, 'info')
    assert.equal(byId['DEF-1'].severity, 'major'); assert.equal(byId['A-1'].severity, 'info')
    // bad severity → error naming the grammar
    await assert.rejects(() => handoff(ws, { id: 'WI-2099-0001', role: 'qa', step: 'testing', verdict: 'PASS', opens: ['R:zzz: x'] }), /severity/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('severity aliases normalize (critical→major, low→minor); unknown errors carry ERR_BAD_SEVERITY code', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    const h = await handoff(ws, { id: 'WI-2099-0001', role: 'reviewer', step: 'reviewing', verdict: 'PASS', opens: ['R:critical: 真问题', 'DEF:low: 小问题'] })
    const t = await readTicket(ws, 'WI-2099-0001')
    assert.equal(t.registry.find((x) => x.id === 'R-1').severity, 'major')
    assert.equal(t.registry.find((x) => x.id === 'DEF-1').severity, 'minor')
    assert.deepEqual(h.blockingOpen, ['R-1'])
    await assert.rejects(() => handoff(ws, { id: 'WI-2099-0001', role: 'qa', step: 'testing', verdict: 'PASS', opens: ['R:zzz: x'] }), /ERR_BAD_SEVERITY/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('4.6 role weighting: bug ticket does not pick a lesson whose body merely says "bug"; role-marker lessons score up', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    const r = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    await writeFile(join(r.dir, 'evidence', 'lessons.md'), [
      '# L',
      '- **K-1 看板 UI 建单全链路验证**：中间修了两个 bug（workspace 没进 POST body）',   // body says bug; no role marker
      '- **K-2 （dev）测试先行**：先写失败测试再实现',                                    // role marker matches squad.roles
    ].join('\n'))
    await indexLessons(ws, 'WI-2099-0001')
    // query with a DIFFERENT squad so the block header's `squad=solo` cannot match; only title-scope type + role marker count
    const hints = await relevantLessons(ws, { squad: 'standard', type: 'bug', repo: '/nonexistent/other-repo', roles: ['dev'] })
    assert.equal(hints.some((x) => /看板 UI/.test(x.title)), false, 'UI lesson should not match a bug ticket by body text')
    assert.ok(hints.some((x) => x.id === 'K-2' && /测试先行/.test(x.title)), 'role-marker lesson scores via squad.roles')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
