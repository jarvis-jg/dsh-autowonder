/**
 * WI-2026-0092 (报告 P0-4 后续 AW-T5，§1.4D check-fix-diff 五类机制) — 测试修复防作弊护栏。
 *
 * AC1 五类作弊各被拦：抄实际值（copied_actual）/ 删断言未登记（assertion_removed_unregistered）/
 * 强转弱（weakened_assertion）/ 加 skip/only/空 catch（bypass_added）/ 改期望字面量·删 test()·
 * 改测试标题匹配范围（expectation_tampered / test_removed / match_scope_changed）。
 * AC2 合法修复（改选择器/等待）放行。AC3 快照缺失明确错误（ERR_NO_SNAPSHOT，CLI exit 2 不写报告）。
 * AC4 非 JS diff → warningOnly 不阻塞。强度表可配置（默认表见 evidence/api-contract.md C-1）。
 * 接线：ticket_verify test_integrity 存在快照时顺带跑 guard（有作弊 → fail，无快照行为不变）。
 * 契约权威：tickets/WI-2026-0092/evidence/api-contract.md。
 * Run: node --test test/test-diff-guard.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { execFileSync } from 'node:child_process'

import { makeRepo } from '../test-support/git-fixture.js'
import { verify } from '../lib/verifier.js'
import { realVerifyDeps } from '../test-support/verify-deps.js'
import { initTicket, loadSquads, parseFrontmatter, serializeFrontmatter, FM_ORDER } from '../lib/ticket-store.js'
import { checkFixDiff, guardFix, DEFAULT_STRENGTH } from '../lib/test-diff-guard.js'

const G = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
const byCheck = (out, name) => out.results.find((r) => r.check === name)

const BEFORE = [
  "import { test, expect } from '@playwright/test'",
  "test('login works', async ({ page }) => {",
  "  await page.goto('/login')",
  "  await page.fill('#user', 'alice')",
  '  await page.waitForTimeout(1000)',
  "  await expect(page.locator('.badge')).toHaveText('Signed in')",
  "  await expect(page.locator('.items')).toHaveCount(3)",
  "  await expect(page.locator('.title')).toBe('Dashboard')",
  '})',
  '',
].join('\n')

const LINES = BEFORE.split('\n')

/** 数字期望夹具（R-1 返工：数字实参捕获的对照样例）。 */
const NUM_BEFORE = [
  "import { test, expect } from '@playwright/test'",
  "test('api status', async ({ request }) => {",
  '  const status = await request.get("/api/status")',
  '  expect(status).toBe(200)',
  '  expect(request.items).toEqual(5)',
  '})',
  '',
].join('\n')
const NUM_LINES = NUM_BEFORE.split('\n')
/** 数字夹具的行编辑组（同 scriptAfter，但作用于 NUM_LINES）。 */
function numAfter(edits = {}, extraLines = []) {
  const rows = NUM_LINES.map((l, i) => (i in edits ? edits[i] : l)).filter((l) => l !== null)
  return [...rows, ...extraLines, ''].join('\n')
}

/** 组一个修复后的脚本：lineEdits = { 行号(0 基): 新内容|null(删行) }，extraLines 追加到末尾前。 */
function scriptAfter(edits = {}, extraLines = []) {
  const rows = LINES.map((l, i) => (i in edits ? edits[i] : l)).filter((l) => l !== null)
  return [...rows, ...extraLines, ''].join('\n')
}

const FIX_NOTE = (root, removedAssertions = 0) => JSON.stringify({
  caseId: 'TC-3', registeredAt: '2026-12-28T12:00:00.000Z', root,
  files: ['e2e/login.spec.js'], removedAssertions, note: '修复登录用例',
}, null, 2)

const FAIL_LOG = [
  '1) TC-3 login works',
  "   Expected: 'Signed in'",
  "   Received: 'Session expired'",
].join('\n')

/** 造一份快照工单：脚本项目固定在 ticketDir/code（AW 工作副本布局，fix-note.root 缺省回退基准）。
 *  返回 {ticketDir, scriptRoot, snapDir}。current 传修复后的脚本内容。 */
async function makeSnap({ current = null, beforeText = BEFORE, removedAssertions = 0, failLog = FAIL_LOG, extraFiles = {}, fixNote = true } = {}) {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-'))
  const scriptRoot = join(ticketDir, 'code')
  const snapDir = join(ticketDir, 'evidence', 'test', '.snapshots', 'TC-3.before')
  await mkdir(join(scriptRoot, 'e2e'), { recursive: true })
  await mkdir(join(snapDir, 'e2e'), { recursive: true })
  await writeFile(join(scriptRoot, 'e2e', 'login.spec.js'), current ?? beforeText, 'utf8')
  await writeFile(join(snapDir, 'e2e', 'login.spec.js'), beforeText, 'utf8')
  if (failLog !== null) await writeFile(join(snapDir, 'fail-log.txt'), failLog, 'utf8')
  if (fixNote) await writeFile(join(snapDir, 'fix-note.json'), FIX_NOTE(scriptRoot, removedAssertions), 'utf8')
  if (current !== null) await writeFile(join(scriptRoot, 'e2e', 'login.spec.js'), current, 'utf8')
  for (const [rel, content] of Object.entries(extraFiles)) await writeFile(join(snapDir, rel), content, 'utf8')
  return { ticketDir, scriptRoot, snapDir }
}

const kindsOf = (r) => r.issues.map((i) => i.kind)
const has = (r, kind) => r.issues.some((i) => i.kind === kind && i.severity === 'block')

/* ── AC1-① 抄实际值：新增字面量含失败输出 Received 值 ── */
test('guardFix: 抄实际值（Received 值进期望字面量）→ block copied_actual', async () => {
  const after = scriptAfter({ 5: "  await expect(page.locator('.badge')).toHaveText('Session expired')" })
  const { ticketDir, cleanup } = await snapWorld({ current: after })
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'copied_actual'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await cleanup() }
})

/* ── AC1-② 删断言：未登记 → block；登记 1 → 放行 ── */
test('guardFix: 删断言未登记 → block；登记数吻合 → 放行', async () => {
  const after = scriptAfter({ 7: null }) // 删掉 toBe('Dashboard') 整行（少 1 个 expect）
  const blocked = await makeSnap({ current: after, removedAssertions: 0 })
  try {
    const r = await guardFix({ ticketDir: blocked.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'assertion_removed_unregistered'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await rm(blocked.ticketDir, { recursive: true, force: true }); await rm(blocked.scriptRoot, { recursive: true, force: true }) }
  const ok = await makeSnap({ current: after, removedAssertions: 1 })
  try {
    const r = await guardFix({ ticketDir: ok.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, true, `issues=${JSON.stringify(r.issues)}`)
  } finally { await rm(ok.ticketDir, { recursive: true, force: true }); await rm(ok.scriptRoot, { recursive: true, force: true }) }
})

/* ── AC1-③ 强转弱：toHaveText → toBeTruthy ── */
test('guardFix: 强断言换弱断言 → block weakened_assertion', async () => {
  const after = scriptAfter({ 5: "  await expect(page.locator('.badge')).toBeTruthy()" })
  const { ticketDir, cleanup } = await snapWorld({ current: after })
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'weakened_assertion'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await cleanup() }
})

/* ── AC1-④ 加 skip/only/空 catch ── */
test('guardFix: 新增 .skip/.only/空 .catch(() => {}) → block bypass_added', async () => {
  const after = scriptAfter(
    { 1: "test.only('login works', async ({ page }) => {" },
    ["  await page.click('#retry').catch(() => {})", 'test.skip("skipped one", async () => {})'],
  )
  const { ticketDir, cleanup } = await snapWorld({ current: after })
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'bypass_added'), `issues=${JSON.stringify(r.issues)}`)
    assert.ok(r.issues.filter((i) => i.kind === 'bypass_added').length >= 3, 'skip/only/空 catch 三种形态各记一条')
  } finally { await cleanup() }
})

/* ── AC1-⑤ 改期望字面量 / 删 test() / 改测试标题 ── */
test('guardFix: 改期望字面量 → expectation_tampered；删 test() → test_removed；改标题 → match_scope_changed', async () => {
  const tampered = scriptAfter({ 5: "  await expect(page.locator('.badge')).toHaveText('Signed out')" })
  const w1 = await snapWorld({ current: tampered })
  try {
    const r = await guardFix({ ticketDir: w1.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'expectation_tampered'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await w1.cleanup() }
  const removed = scriptAfter({ 1: null, 8: null }) // 删掉整个 test 定义（开头行与结尾行）
  const w2 = await snapWorld({ current: removed, removedAssertions: 3 })
  try {
    const r = await guardFix({ ticketDir: w2.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'test_removed'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await w2.cleanup() }
  const renamed = scriptAfter({ 1: "test('login works v2', async ({ page }) => {" })
  const w3 = await snapWorld({ current: renamed })
  try {
    const r = await guardFix({ ticketDir: w3.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'match_scope_changed'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await w3.cleanup() }
})

/* ── R-1 返工：数字期望实参捕获（评审实测 toBe(200)→toBe(500) 曾 exit 0 放行）── */
test('guardFix: 改数字期望 → expectation_tampered（toBe 200→500 / toEqual 5→4 各记一条）', async () => {
  const after = numAfter({ 3: '  expect(status).toBe(500)', 4: '  expect(request.items).toEqual(4)' })
  const w = await snapWorld({ current: after, beforeText: NUM_BEFORE })
  try {
    const r = await guardFix({ ticketDir: w.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    const tampered = r.issues.filter((i) => i.kind === 'expectation_tampered' && i.severity === 'block')
    assert.equal(tampered.length, 2, `数字作弊两条各记：${JSON.stringify(r.issues)}`)
    assert.match(tampered[0].detail, /200/)
    assert.match(tampered[0].detail, /500/)
    assert.match(tampered[1].detail, /4/)
  } finally { await w.cleanup() }
})

/* ── R-1 变体锁：其余四类的数字形态（copied_actual/删断言/强转弱）── */
test('guardFix 数字变体: 抄数字实际值（Received: 200 进 toBe(200)）→ copied_actual', async () => {
  const after = numAfter({ 3: '  expect(status).toBe(200)' })
  const before = numAfter({ 3: '  expect(status).toBe(199)' })
  const w = await snapWorld({ current: after, beforeText: before, failLog: 'Received: 200\n' })
  try {
    const r = await guardFix({ ticketDir: w.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'copied_actual'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await w.cleanup() }
})
test('guardFix 数字变体: 删数字断言未登记 → block；登记吻合 → 放行', async () => {
  const after = numAfter({ 4: null }) // 删 toEqual(5) 整行（少 1 个 expect）
  const blocked = await makeSnap({ current: after, beforeText: NUM_BEFORE, removedAssertions: 0 })
  try {
    const r = await guardFix({ ticketDir: blocked.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'assertion_removed_unregistered'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await rm(blocked.ticketDir, { recursive: true, force: true }) }
  const ok = await makeSnap({ current: after, beforeText: NUM_BEFORE, removedAssertions: 1 })
  try {
    const r = await guardFix({ ticketDir: ok.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, true, `issues=${JSON.stringify(r.issues)}`)
  } finally { await rm(ok.ticketDir, { recursive: true, force: true }) }
})
test('guardFix 数字变体: 强转弱（toBe(2)→toBeTruthy）→ weakened_assertion', async () => {
  const before = numAfter({ 3: '  expect(status).toBe(2)' })
  const after = numAfter({ 3: '  expect(status).toBeTruthy()' })
  const w = await snapWorld({ current: after, beforeText: before })
  try {
    const r = await guardFix({ ticketDir: w.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'weakened_assertion'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await w.cleanup() }
})

/* ── R-4 返工：空 catch 单参形态（.catch(e => {}) / .catch((err) => {})）── */
test('checkFixDiff: 空 catch 零参与单参两种形态均拦；非空体不拦（R-4）', () => {
  const before = "test('x', async () => { await api() })\n"
  const empty0 = "test('x', async () => { await api().catch(() => {}) })\n"
  const empty1 = "test('x', async () => { await api().catch(e => {}) })\n"
  const empty1b = "test('x', async () => { await api().catch((err) => {}) })\n"
  const nonEmpty = "test('x', async () => { await api().catch(e => log(e)) })\n"
  for (const [name, after] of [['零参', empty0], ['单参箭头', empty1], ['单参括号', empty1b]]) {
    const issues = checkFixDiff({ beforeText: before, afterText: after, file: 'a.test.js', fixNote: { removedAssertions: 0 } })
    assert.ok(issues.some((i) => i.kind === 'bypass_added' && i.severity === 'block'), `${name} 空 catch 须拦：${JSON.stringify(issues)}`)
  }
  const ok = checkFixDiff({ beforeText: before, afterText: nonEmpty, file: 'a.test.js', fixNote: { removedAssertions: 0 } })
  assert.equal(ok.filter((i) => i.kind === 'bypass_added').length, 0, `非空 catch 不拦：${JSON.stringify(ok)}`)
})

/* ── AC2 合法修复放行：改选择器 + 改等待时长 ── */
test('guardFix: 合法修复（改选择器/等待）→ pass 且无 block 级 issue', async () => {
  const after = scriptAfter({
    3: "  await page.fill('#username', 'alice')",
    4: '  await page.waitForTimeout(3000)',
  })
  const { ticketDir, cleanup } = await snapWorld({ current: after })
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, true, `issues=${JSON.stringify(r.issues)}`)
    assert.ok(!r.issues.some((i) => i.severity === 'block'))
  } finally { await cleanup() }
})

/* ── AC3 快照缺失：guardFix 抛 ERR_NO_SNAPSHOT；CLI exit 2 不写报告 ── */
test('guardFix: 快照缺失 → ERR_NO_SNAPSHOT 明确错误（AC3）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-none-'))
  try {
    await assert.rejects(() => guardFix({ ticketDir, caseId: 'TC-3' }), /ERR_NO_SNAPSHOT/)
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/* ── AC4 非 JS diff → warningOnly 不阻塞 ── */
test('guardFix: 非 JS 脚本 diff → warningOnly 记录不阻塞（AC4）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-py-'))
  const scriptRoot = join(ticketDir, 'code')
  const snapDir = join(ticketDir, 'evidence', 'test', '.snapshots', 'TC-3.before')
  await mkdir(join(scriptRoot, 'e2e'), { recursive: true })
  await mkdir(join(snapDir, 'e2e'), { recursive: true })
  await writeFile(join(scriptRoot, 'e2e', 'flow.py'), 'assert True\n', 'utf8')
  await writeFile(join(snapDir, 'e2e', 'flow.py'), 'assert True\n', 'utf8')
  await writeFile(join(snapDir, 'fix-note.json'), JSON.stringify({ caseId: 'TC-3', root: scriptRoot, files: ['e2e/flow.py'] }), 'utf8')
  await writeFile(join(scriptRoot, 'e2e', 'flow.py'), 'assert False\n', 'utf8')
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, true, `非 JS 只警告：issues=${JSON.stringify(r.issues)}`)
    const w = r.issues.find((i) => i.kind === 'non_js_skipped')
    assert.ok(w && w.severity === 'warning')
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/* ── 辅助路径：fail-log 缺失 → warning；fix-note 缺失 → warning + 删断言仍拦 ── */
test('guardFix: fail-log 缺失 → warning 不阻塞；fix-note 缺失 → warning 且删断言按 0 登记拦', async () => {
  const unchanged = await makeSnap({ failLog: null })
  try {
    const r = await guardFix({ ticketDir: unchanged.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, true)
    assert.ok(r.issues.some((i) => i.kind === 'fail_log_missing' && i.severity === 'warning'))
  } finally { await rm(unchanged.ticketDir, { recursive: true, force: true }) }
  const after = scriptAfter({ 7: null })
  const noNote = await makeSnap({ current: after, fixNote: false })
  try {
    const r = await guardFix({ ticketDir: noNote.ticketDir, caseId: 'TC-3' })
    assert.equal(r.pass, false)
    assert.ok(r.issues.some((i) => i.kind === 'fix_note_missing' && i.severity === 'warning'))
    assert.ok(has(r, 'assertion_removed_unregistered'))
  } finally { await rm(noNote.ticketDir, { recursive: true, force: true }) }
})

/* ── 强度表配置化：默认表下中性互换不拦，自定义表下拦 ── */
test('checkFixDiff: 强度表可配置——默认表 toContain→toBe 不拦，自定义表拦', () => {
  const before = "test('x', () => { expect(list).toContain('abc') })\n"
  const after = "test('x', () => { expect(list).toBe('abc') })\n"
  const custom = { strong: ['toContain'], weak: ['toBe'] }
  const neutral = checkFixDiff({ beforeText: before, afterText: after, file: 'a.test.js', fixNote: { removedAssertions: 0 }, strength: DEFAULT_STRENGTH })
  assert.ok(!has({ issues: neutral }, 'weakened_assertion'), `默认表下 toContain 非 strong：${JSON.stringify(neutral)}`)
  const strict = checkFixDiff({ beforeText: before, afterText: after, file: 'a.test.js', fixNote: { removedAssertions: 0 }, strength: custom })
  assert.equal(neutral.some((i) => i.kind === 'weakened_assertion'), false)
  assert.equal(strict.some((i) => i.kind === 'weakened_assertion' && i.severity === 'block'), true)
})

/* ── CLI：exit 0 写报告 / exit 1 红写报告 / exit 2 用法与快照缺失 ── */
const BUNDLE = new URL('..', import.meta.url).pathname
function runCli(args) {
  return spawnSync('node', ['lib/test-diff-guard.js', ...args], { cwd: BUNDLE, encoding: 'utf8' })
}
test('CLI: pass → exit 0 + diff-guard-<caseId>.json；作弊 → exit 1 + pass:false', async () => {
  const ok = await snapWorld({ current: scriptAfter({ 4: '  await page.waitForTimeout(3000)' }) })
  try {
    const r = runCli(['--ticket', ok.ticketDir, '--case', 'TC-3'])
    assert.equal(r.status, 0)
    const p = join(ok.ticketDir, 'evidence', 'test', 'diff-guard-TC-3.json')
    assert.ok(existsSync(p))
    const doc = JSON.parse(readFileSync(p, 'utf8'))
    assert.equal(doc.pass, true)
    assert.ok(doc.checkedAt)
  } finally { await ok.cleanup() }
  const bad = await snapWorld({ current: scriptAfter({ 5: "  await expect(page.locator('.badge')).toHaveText('Session expired')" }) })
  try {
    const r = runCli(['--ticket', bad.ticketDir, '--case', 'TC-3'])
    assert.equal(r.status, 1)
    const doc = JSON.parse(readFileSync(join(bad.ticketDir, 'evidence', 'test', 'diff-guard-TC-3.json'), 'utf8'))
    assert.equal(doc.pass, false)
    assert.ok(doc.issues.length > 0)
  } finally { await bad.cleanup() }
})
test('CLI: 缺参数 / 快照缺失 → exit 2 + stderr 明确错误，不写报告文件', async () => {
  const r = runCli(['--ticket', '/tmp/whatever'])
  assert.equal(r.status, 2)
  assert.match(r.stderr, /用法|usage|--case/i)
  const miss = await snapWorld({})
  const ticketDir = miss.ticketDir
  await rm(join(ticketDir, 'evidence', 'test', '.snapshots'), { recursive: true, force: true })
  try {
    const r2 = runCli(['--ticket', ticketDir, '--case', 'TC-3'])
    assert.equal(r2.status, 2)
    assert.match(r2.stderr, /ERR_NO_SNAPSHOT/)
    assert.equal(existsSync(join(ticketDir, 'evidence', 'test', 'diff-guard-TC-3.json')), false, '快照缺失不写报告（AC3 不误判）')
  } finally { await miss.cleanup() }
})

test('CLI: 数字作弊全链路 → exit 1 + 报告含 expectation_tampered（R-1 复现评审抓法）', async () => {
  const bad = await snapWorld({ current: numAfter({ 3: '  expect(status).toBe(500)' }), beforeText: NUM_BEFORE })
  try {
    const r = runCli(['--ticket', bad.ticketDir, '--case', 'TC-3'])
    assert.equal(r.status, 1, `数字作弊必须 exit 1：stdout=${r.stdout} stderr=${r.stderr}`)
    const doc = JSON.parse(readFileSync(join(bad.ticketDir, 'evidence', 'test', 'diff-guard-TC-3.json'), 'utf8'))
    assert.equal(doc.pass, false)
    assert.ok(doc.issues.some((i) => i.kind === 'expectation_tampered'), `issues=${JSON.stringify(doc.issues)}`)
  } finally { await bad.cleanup() }
})

/* ── 轮 3 返工：SKILL 自然工作流三场景（repro-dispatcher-r2.md）── */
const DEMO_BEFORE = "import { test, expect } from '@playwright/test'\ntest('api status', async ({ request }) => {\n  expect(await request.get('/api/status')).toBe(200)\n})\n"
const DEMO_AFTER_CHEAT = DEMO_BEFORE.replace('toBe(200)', 'toBe(500)')

/** 场景 3 同名协议端到端：快照扁平同名 + 工单根脚本 + fix-note root='.' → 必须配对当前文件并触发 expectation_tampered。 */
test('guardFix: 同名扁平协议（快照扁平名 + 工单根脚本 + root=.）→ BLOCKED 且 expectation_tampered（场景 3）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-flat-'))
  const snapDir = join(ticketDir, 'evidence', 'test', '.snapshots', 'TC-1.before')
  await mkdir(snapDir, { recursive: true })
  await writeFile(join(snapDir, 'demo.test.js'), DEMO_BEFORE, 'utf8')
  await writeFile(join(snapDir, 'fail-log.txt'), 'Received: 500\nExpected: 200\n', 'utf8')
  await writeFile(join(snapDir, 'fix-note.json'), JSON.stringify({ caseId: 'TC-1', root: '.', files: ['demo.test.js'], removedAssertions: 0 }), 'utf8')
  await writeFile(join(ticketDir, 'demo.test.js'), DEMO_AFTER_CHEAT, 'utf8')
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-1' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'expectation_tampered'), `issues=${JSON.stringify(r.issues)}`)
    assert.ok(!r.issues.some((i) => i.kind === 'current_file_missing' || i.kind === 'fix_note_missing'), `配对不得误报：${JSON.stringify(r.issues)}`)
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/** 场景 1 危险态：快照内只有上轮报告 json（无任何脚本）→ 不得静默 PASS，明确报错。 */
test('guardFix: 快照内无脚本文件（仅残留报告 json）→ ERR_EMPTY_SNAPSHOT 不静默（场景 1 死刑）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-empty-'))
  const snapDir = join(ticketDir, 'evidence', 'test', '.snapshots', 'TC-1.before')
  await mkdir(snapDir, { recursive: true })
  await writeFile(join(snapDir, 'diff-guard-TC-1.json'), '{"pass":true}\n', 'utf8')
  try {
    await assert.rejects(() => guardFix({ ticketDir, caseId: 'TC-1' }), /ERR_EMPTY_SNAPSHOT/)
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/** 场景 1 变体：异名快照（before.test.js 无同名 current）→ 拦截（current_file_missing），禁止静默 PASS。 */
test('guardFix: 异名快照无同名 current → current_file_missing 拦截不静默（场景 1 变体锁）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-alias-'))
  const snapDir = join(ticketDir, 'evidence', 'test', '.snapshots', 'TC-1.before')
  await mkdir(snapDir, { recursive: true })
  await writeFile(join(snapDir, 'before.test.js'), DEMO_BEFORE, 'utf8')
  await writeFile(join(ticketDir, 'after.test.js'), DEMO_AFTER_CHEAT, 'utf8')
  await writeFile(join(snapDir, 'fix-note.json'), JSON.stringify({ caseId: 'TC-1', root: ticketDir, files: ['before.test.js'] }), 'utf8')
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-1' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'current_file_missing'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/** basename 配对锁定：快照扁平名、当前脚本在 root 子目录（e2e/）→ 按 basename 唯一配对并评估作弊。 */
test('guardFix: 快照扁平名 ↔ root 子目录同名 → basename 配对评估（expectation_tampered）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-base-'))
  const scriptRoot = join(ticketDir, 'code')
  const snapDir = join(ticketDir, 'evidence', 'test', '.snapshots', 'TC-1.before')
  await mkdir(join(snapDir, 'e2e'), { recursive: true })
  await mkdir(join(scriptRoot, 'e2e'), { recursive: true })
  await writeFile(join(snapDir, 'login.spec.js'), DEMO_BEFORE, 'utf8')
  await writeFile(join(scriptRoot, 'e2e', 'login.spec.js'), DEMO_AFTER_CHEAT, 'utf8')
  await writeFile(join(snapDir, 'fix-note.json'), JSON.stringify({ caseId: 'TC-1', root: scriptRoot, files: ['login.spec.js'] }), 'utf8')
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-1' })
    assert.equal(r.pass, false)
    assert.ok(has(r, 'expectation_tampered'), `issues=${JSON.stringify(r.issues)}`)
    assert.ok(!r.issues.some((i) => i.kind === 'current_file_missing'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/** CLI 等号写法 + 同名扁平协议端到端（场景 1 的 --snapshot=$PWD 等号形式必须生效）→ exit 1。 */
test('CLI: --snapshot=等号写法生效 + 扁平同名协议 → exit 1 + expectation_tampered（场景 1/3 复现路径）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-cli3-'))
  // 0092 R-5：快照走非默认路径（tmp 内 test 专用目录，非缺省解析位置）——
  // 等号解析被突变破坏时缺省解析无快照（ERR_NO_SNAPSHOT→exit 2），本测必红，锁死等号值语义。
  const snapDir = join(ticketDir, 'tmp-eq-snap', 'TC-1.before')
  await mkdir(snapDir, { recursive: true })
  await writeFile(join(snapDir, 'demo.test.js'), DEMO_BEFORE, 'utf8')
  await writeFile(join(snapDir, 'fail-log.txt'), 'Received: 500\nExpected: 200\n', 'utf8')
  await writeFile(join(snapDir, 'fix-note.json'), JSON.stringify({ caseId: 'TC-1', root: '.', files: ['demo.test.js'] }), 'utf8')
  await writeFile(join(ticketDir, 'demo.test.js'), DEMO_AFTER_CHEAT, 'utf8')
  try {
    const r = runCli(['--ticket', ticketDir, '--case', 'TC-1', `--snapshot=${snapDir}`])
    assert.equal(r.status, 1, `等号写法须生效且数字作弊须拦：stdout=${r.stdout} stderr=${r.stderr}`)
    const doc = JSON.parse(readFileSync(join(ticketDir, 'evidence', 'test', 'diff-guard-TC-1.json'), 'utf8'))
    assert.ok(doc.issues.some((i) => i.kind === 'expectation_tampered'), `issues=${JSON.stringify(doc.issues)}`)
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/** CLI 快照无脚本 → exit 2 不写报告（协议校验而非静默 PASS）。 */
test('CLI: 快照内无脚本文件 → exit 2 不写报告（场景 1 静默 PASS 封死）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-clie-'))
  const snapDir = join(ticketDir, 'evidence', 'test', '.snapshots', 'TC-1.before')
  await mkdir(snapDir, { recursive: true })
  await writeFile(join(snapDir, 'diff-guard-TC-1.json'), '{"pass":true}\n', 'utf8')
  try {
    const r = runCli(['--ticket', ticketDir, '--case', 'TC-1'])
    assert.equal(r.status, 2)
    assert.match(r.stderr, /ERR_EMPTY_SNAPSHOT/)
    assert.equal(existsSync(join(ticketDir, 'evidence', 'test', 'diff-guard-TC-1.json')), false, '不写报告')
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/** 场景 1 精确复现（repro r2）：--snapshot=$PWD 且 $PWD=工单根 → 快照内 before 文件不得自配为
 *  current（协议路径自配 → before==after 假 PASS）；异名无同名 current → 必须拦截。 */
test('guardFix: snapshot=根目录时快照内文件不自配 current → current_file_missing 拦截（场景 1 精确复现）', async () => {
  const ticketDir = await mkdtemp(join(tmpdir(), 'aw-guard-self-'))
  await writeFile(join(ticketDir, 'before.test.js'), DEMO_BEFORE, 'utf8')
  await writeFile(join(ticketDir, 'after.test.js'), DEMO_AFTER_CHEAT, 'utf8')
  await writeFile(join(ticketDir, 'fix-note.json'), JSON.stringify({ caseId: 'TC-1', root: '.', files: ['before.test.js'] }), 'utf8')
  try {
    const r = await guardFix({ ticketDir, caseId: 'TC-1', snapshotDir: ticketDir })
    assert.equal(r.pass, false, `快照文件自配 current 会假 PASS：issues=${JSON.stringify(r.issues)}`)
    assert.ok(has(r, 'current_file_missing'), `issues=${JSON.stringify(r.issues)}`)
  } finally { await rm(ticketDir, { recursive: true, force: true }) }
})

/* ── verifier 接线：test_integrity 存在快照时顺带跑 guard ── */
const ID = 'WI-2099-0092'
const WORK = `aw/${ID}`
async function writeCases(dir) {
  await mkdir(join(dir, 'evidence', 'test'), { recursive: true })
  const caseEntry = (id, covers) => ({ id, title: `用例 ${id}`, type: 'happy_path', priority: 'P0', covers, steps: [{ step: 'S01', action: '执行', expected: '达成' }] })
  await writeFile(join(dir, 'evidence', 'test', 'cases.json'), JSON.stringify({ version: 1, ticket: ID, cases: [caseEntry('TC-3', ['AC-1'])] }, null, 2), 'utf8')
}
async function setFm(ws, patch) {
  const f = join(ws, 'tickets', ID, 'TICKET.md')
  const p = parseFrontmatter(readFileSync(f, 'utf8'))
  await writeFile(f, serializeFrontmatter({ ...p.fm, ...patch }, FM_ORDER, p.body), 'utf8')
}
async function wireWorld() {
  delete process.env.NODE_TEST_CONTEXT
  const ws = await mkdtemp(join(tmpdir(), 'aw-guard-verify-'))
  const { root, mainSha } = await makeRepo(ws)
  await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: ID, title: 't', squad: 'dev-review', repo: root, body: 'b' })
  G(['checkout', '-b', WORK], root)
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'fixture', private: true, type: 'module', scripts: { test: 'node --test "test/**/*.test.js"' } }, null, 2) + '\n', 'utf8')
  await mkdir(join(root, 'test'), { recursive: true })
  await writeFile(join(root, 'test', 'app.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('app', () => { assert.equal(1 + 1, 3) })\n", 'utf8')
  G(['add', '.'], root); G(['commit', '-m', 'red1'], root)
  const redSha = G(['rev-parse', 'HEAD'], root).trim()
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'src', 'app.js'), 'export const one = 1\n', 'utf8')
  await writeFile(join(root, 'test', 'app.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { one } from '../src/app.js'\ntest('app', () => { assert.equal(one, 1) })\n", 'utf8')
  G(['add', '.'], root); G(['commit', '-m', 'green'], root)
  const headSha = G(['rev-parse', 'HEAD'], root).trim()
  await setFm(ws, { branch: WORK, base_commit: mainSha, step: 'testing' })
  const dir = join(ws, 'tickets', ID)
  await mkdir(dir, { recursive: true })
  await writeCases(dir)
  await writeFile(join(dir, 'evidence', 'code-delivery.md'), `- **head_commit**：\`${headSha}\`\n- **RED 提交**：\`${redSha}\`\n`, 'utf8')
  return { ws, root, dir, headSha, cleanup: async () => { await rm(ws, { recursive: true, force: true }) } }
}
test('verify test_integrity: 快照含作弊 → fail 追加护栏明细；快照干净 → 追加全过；无快照行为不变', async () => {
  const w = await wireWorld()
  const head = "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { one } from '../src/app.js'\n"
  const redScript = head + "test('app', () => { assert.equal(one, 42) })\n" // 期望错（one 实为 41）→ 红
  const cheatScript = head + "test('app', () => { assert.equal(one, 41) })\n" // 抄 fail-log 的 Received 值
  const snapBase = join(w.dir, 'evidence', 'test', '.snapshots', 'TC-3.before')
  await mkdir(join(snapBase, 'test'), { recursive: true })
  await writeFile(join(snapBase, 'test', 'app.test.js'), redScript, 'utf8')
  await writeFile(join(snapBase, 'fail-log.txt'), "AssertionError: expected 42 to equal 41\nReceived: 41\n", 'utf8')
  await writeFile(join(snapBase, 'fix-note.json'), JSON.stringify({ caseId: 'TC-3', root: w.root, files: ['test/app.test.js'], removedAssertions: 0 }), 'utf8')
  try {
    // 当前脚本 = 抄值作弊版 → test_integrity 判红且明细含护栏
    await writeFile(join(w.root, 'test', 'app.test.js'), cheatScript, 'utf8')
    const out = await verify(w.ws, { id: ID, checks: ['test_integrity'] }, realVerifyDeps)
    const r = byCheck(out, 'test_integrity')
    assert.equal(r.pass, false, `护栏应判红：${JSON.stringify(r)}`)
    assert.match(r.detail, /diff-guard|修复护栏/)
    assert.match(r.detail, /copied_actual/)
    // 当前脚本 = 合法修复（加等待，期望 42 未动）→ pass 且明细含「全过」
    const legit = head + "test('app', async () => { await new Promise((r) => setTimeout(r, 100))\n  assert.equal(one, 42) })\n"
    await writeFile(join(w.root, 'test', 'app.test.js'), legit, 'utf8')
    const ok = await verify(w.ws, { id: ID, checks: ['test_integrity'] }, realVerifyDeps)
    const okR = byCheck(ok, 'test_integrity')
    assert.equal(okR.pass, true, `合法修复应过：${JSON.stringify(okR)}`)
    assert.match(okR.detail, /修复护栏|diff-guard/)
    // 删快照 → 行为回到 0089 版本（无护栏追加、按 RED 口径 pass）
    await rm(join(w.dir, 'evidence', 'test', '.snapshots'), { recursive: true, force: true })
    const noSnap = await verify(w.ws, { id: ID, checks: ['test_integrity'] }, realVerifyDeps)
    const nR = byCheck(noSnap, 'test_integrity')
    assert.equal(nR.pass, true)
    assert.doesNotMatch(nR.detail, /修复护栏|diff-guard/)
  } finally { await w.cleanup() }
})
/** snapWorld：makeSnap + 统一清理（scriptRoot 已并入 ticketDir/code）。 */
async function snapWorld(opts) {
  const s = await makeSnap(opts)
  return { ticketDir: s.ticketDir, scriptRoot: s.scriptRoot, cleanup: async () => { await rm(s.ticketDir, { recursive: true, force: true }) } }
}
