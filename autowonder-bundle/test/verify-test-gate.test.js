/**
 * WI-2026-0089 (报告 P0-3) — ticket_verify 测试级确定性门禁：test_cases / test_results /
 * test_pass / test_freshness / test_integrity 五检查 + pickChecks testing 步并入 + red_replay
 * 多行 RED 列表解析（0088 K-2 顺带核）。
 *
 * AC1 缺 cases.json → test_cases fail 且 detail 指明；AC2 running 残留 → fail；
 * AC3 改脚本未重跑 → freshness fail；AC4 全通过且新鲜 → 全 pass，docs-only 自动跳过不误报；
 * 兼容红线：无 evidence/test/（cases.json/results.json 均缺）→ 整组 skipped，verify 不崩。
 * fixture：tmpdir 真实 git 仓库（test-support/git-fixture.js）+ 真实 fs，风格同 verify-preview.test.js。
 * Run: node --test test/verify-test-gate.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

import { makeRepo } from '../test-support/git-fixture.js'
import { verify, pickChecks } from '../lib/verifier.js'
import { realVerifyDeps } from '../test-support/verify-deps.js'
import { initTicket, loadSquads, parseFrontmatter, serializeFrontmatter, FM_ORDER } from '../lib/ticket-store.js'

const ID = 'WI-2099-0089'
const WORK = `aw/${ID}`
const G = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' })
const TEST_CHECKS = ['test_cases', 'test_results', 'test_pass', 'test_freshness', 'test_integrity']
const TESTING_GROUP = ['head_match', 'red_replay', 'tests_green', ...TEST_CHECKS, 'residue']
const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex')
const byCheck = (out, name) => out.results.find((r) => r.check === name)

const caseEntry = (id, covers) => ({
  id, title: `用例 ${id}`, type: 'happy_path', priority: 'P0', covers,
  steps: [{ step: 'S01', action: '执行', expected: '达成' }],
})
const casesDoc = (ids = ['TC-1', 'TC-2']) => ({ version: 1, ticket: ID, cases: ids.map((x, i) => caseEntry(x, [`AC-${i + 1}`])) })

async function setFm(ws, id, patch) {
  const f = join(ws, 'tickets', id, 'TICKET.md')
  const p = parseFrontmatter(readFileSync(f, 'utf8'))
  await writeFile(f, serializeFrontmatter({ ...p.fm, ...patch }, FM_ORDER, p.body))
}

/**
 * fixture 仓库提交链：red1（测试失败）→ red2（测试失败，另一断言）→ green（业务码+测试修复）
 * → docs（纯文档提交，分支 HEAD）。交付/测试产物按用例各自补写。
 */
async function world() {
  // NODE_TEST_CONTEXT 在每个用例的 world() 里删（而非模块顶）：verify 嵌套复跑的 npm test 若继承
  // child-v8 会判「run() 递归」跳过全部测试文件空转 exit 0，RED 复放恒假通过（复现实证）——删掉后
  // 嵌套复跑才真实。放在 world() 而非模块顶，是为了不干扰本文件作为 node --test 子进程的逐测上报
  // （模块顶删除会被宿主计为单条文件级条目，0089 返工轮实测：顶删=计 1 条，world 删=逐测计数）。
  // 生产 MCP 调用不在 test 进程内，无此问题。
  delete process.env.NODE_TEST_CONTEXT
  const ws = await mkdtemp(join(tmpdir(), 'aw-vt-'))
  const { root, mainSha } = await makeRepo(ws)
  await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: ID, title: 't', squad: 'dev-review', repo: root, body: 'b' })
  G(['checkout', '-b', WORK], root)
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'fixture', private: true, type: 'module', scripts: { test: 'node --test "test/**/*.test.js"' } }, null, 2) + '\n', 'utf8')
  await mkdir(join(root, 'test'), { recursive: true })
  await writeFile(join(root, 'test', 'app.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('app', () => { assert.equal(1 + 1, 3) })\n", 'utf8')
  G(['add', '.'], root); G(['commit', '-m', 'red1'], root)
  const redSha = G(['rev-parse', 'HEAD'], root).trim()
  await writeFile(join(root, 'test', 'app.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('app2', () => { assert.equal(2 + 2, 5) })\n", 'utf8')
  G(['add', '.'], root); G(['commit', '-m', 'red2'], root)
  const redSha2 = G(['rev-parse', 'HEAD'], root).trim()
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'src', 'app.js'), "export const add = (a, b) => a + b\n", 'utf8')
  await writeFile(join(root, 'test', 'app.test.js'), "import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { add } from '../src/app.js'\ntest('app', () => { assert.equal(add(1, 1), 2) })\ntest('app2', () => { assert.equal(add(2, 2), 4) })\n", 'utf8')
  G(['add', '.'], root); G(['commit', '-m', 'green'], root)
  const greenSha = G(['rev-parse', 'HEAD'], root).trim()
  await mkdir(join(root, 'docs'), { recursive: true })
  await writeFile(join(root, 'docs', 'notes.md'), '# notes\n', 'utf8')
  G(['add', '.'], root); G(['commit', '-m', 'docs'], root)
  const headSha = G(['rev-parse', 'HEAD'], root).trim()
  await setFm(ws, ID, { branch: WORK, base_commit: mainSha, step: 'testing' })
  await mkdir(join(ws, 'tickets', ID, 'evidence'), { recursive: true })
  return {
    ws, root, mainSha, redSha, redSha2, greenSha, headSha, id: ID, dir: join(ws, 'tickets', ID),
    cleanup: () => rm(ws, { recursive: true, force: true }),
  }
}

const writeDelivery = async (dir, { head, reds = [] }) => {
  const lines = ['# code-delivery', '', `- **head_commit**: \`${head}\``, ...reds.map((r) => `- **RED 提交**: \`${r}\``)]
  await writeFile(join(dir, 'evidence', 'code-delivery.md'), lines.join('\n') + '\n', 'utf8')
}
const writeCases = async (dir, doc) => {
  await mkdir(join(dir, 'evidence', 'test'), { recursive: true })
  await writeFile(join(dir, 'evidence', 'test', 'cases.json'), JSON.stringify(doc, null, 2) + '\n', 'utf8')
}
const writeResults = async (dir, doc) => {
  await mkdir(join(dir, 'evidence', 'test'), { recursive: true })
  await writeFile(join(dir, 'evidence', 'test', 'results.json'), JSON.stringify(doc, null, 2) + '\n', 'utf8')
}
const writeRegistry = async (dir, arr) => writeFile(join(dir, 'registry.json'), JSON.stringify(arr, null, 2) + '\n', 'utf8')
const writePrd = async (dir, text) => writeFile(join(dir, 'evidence', 'prd.md'), text, 'utf8')
/** 造一条存在的非空证据文件，返回相对工单目录路径。 */
const makeEvidence = async (dir, caseId) => {
  await mkdir(join(dir, 'evidence', 'test', 'shots'), { recursive: true })
  const p = `evidence/test/shots/${caseId}.txt`
  await writeFile(join(dir, p), `${caseId} 输出快照`, 'utf8')
  return p
}

/* ── pickChecks：testing 步并入 test_* ── */

test('pickChecks (0089): testing 步在代码级之上并入 test_* 五检查；implement/releasing 组不变', () => {
  assert.deepEqual(pickChecks('testing', {}).checks, TESTING_GROUP, 'testing（无项目）→ 代码级+测试级')
  assert.deepEqual(pickChecks('testing', { hasProject: true }).checks, TESTING_GROUP, 'testing（有项目）→ 同组')
  assert.match(pickChecks('testing', {}).reason, /测试级/, 'reason 点明测试级门禁')
  for (const s of ['design+plan', 'implement', 'reviewing', 'planning', 'implementing']) {
    assert.deepEqual(pickChecks(s, {}).checks, ['head_match', 'red_replay', 'tests_green', 'residue'], `${s} 组不变`)
  }
  assert.deepEqual(pickChecks('releasing', {}).checks, ['artifact_gate', 'residue'], 'releasing 保持 artifact_gate 为主')
  assert.deepEqual(pickChecks('releasing', { hasProject: true }).checks, ['base_fresh', 'preview_gate', 'residue'], '有项目 releasing 仍是预览闭环')
})

/* ── AC1：缺 cases.json → test_cases fail 且 detail 指明 ── */

test('AC1: results.json 在场而 cases.json 缺失 → test_cases fail 且 detail 指明缺文件', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await writeResults(dir, { version: 1, ticket: ID, results: [{ caseId: 'TC-1', status: 'passed', report: '直报摘要' }] })
    const out = await verify(ws, { id: ID, checks: TEST_CHECKS }, realVerifyDeps)
    const r = byCheck(out, 'test_cases')
    assert.equal(r.pass, false)
    assert.match(r.detail, /cases\.json/, 'detail 必须指明缺的是 cases.json')
    assert.equal(out.pass, false)
  } finally { await cleanup() }
})

test('AC1b: cases.json 坏 JSON → test_cases fail（解析失败指名），verify 不抛异常', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await mkdir(join(dir, 'evidence', 'test'), { recursive: true })
    await writeFile(join(dir, 'evidence', 'test', 'cases.json'), '{broken', 'utf8')
    const out = await verify(ws, { id: ID, checks: ['test_cases'] }, realVerifyDeps)
    const r = byCheck(out, 'test_cases')
    assert.equal(r.pass, false)
    assert.match(r.detail, /解析失败/)
  } finally { await cleanup() }
})

test('AC1c: AC 清单接线——prd.md 的 AC 未被用例覆盖 → test_cases fail（ac_coverage 指名缺哪条）', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await writePrd(dir, '## 验收标准\n1. AC1：foo\n2. AC2：bar\n')
    await writeCases(dir, casesDoc(['TC-1'])) // 只覆盖 AC-1
    const out = await verify(ws, { id: ID, checks: ['test_cases'] }, realVerifyDeps)
    const r = byCheck(out, 'test_cases')
    assert.equal(r.pass, false)
    assert.match(r.detail, /AC-2/)
  } finally { await cleanup() }
})

/* ── AC2：running 残留 → test_results fail ── */

test('AC2: 结果残留 running → test_results fail 且指名用例；failed 缺 error 理由 / passed 无证据同判红', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await writeCases(dir, casesDoc())
    const ev = await makeEvidence(dir, 'TC-1')
    await writeResults(dir, { version: 1, ticket: ID, results: [
      { caseId: 'TC-1', status: 'passed', evidence: [ev] },
      { caseId: 'TC-2', status: 'running' },
    ] })
    const out = await verify(ws, { id: ID, checks: ['test_results'] }, realVerifyDeps)
    const r = byCheck(out, 'test_results')
    assert.equal(r.pass, false)
    assert.match(r.detail, /running/, 'detail 点明 running 残留')
    assert.match(r.detail, /TC-2/, 'detail 指名用例')
  } finally { await cleanup() }
})

test('test_results: failed 缺 error 理由；passed 无 evidence 也无 report；证据路径不存在——三条独立判红', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await writeCases(dir, casesDoc())
    await writeResults(dir, { version: 1, ticket: ID, results: [
      { caseId: 'TC-1', status: 'passed' },
      { caseId: 'TC-2', status: 'failed' },
    ] })
    const out = await verify(ws, { id: ID, checks: ['test_results'] }, realVerifyDeps)
    const r = byCheck(out, 'test_results')
    assert.equal(r.pass, false)
    assert.match(r.detail, /TC-1/, 'passed 无证据无 report → 判红')
    assert.match(r.detail, /TC-2/, 'failed 缺 error → 判红')
    assert.ok(!r.detail.includes('running'), 'running 子项干净时不误报')
  } finally { await cleanup() }
  const w2 = await world()
  try {
    await writeCases(w2.dir, casesDoc())
    await writeResults(w2.dir, { version: 1, ticket: ID, results: [
      { caseId: 'TC-1', status: 'passed', evidence: ['evidence/test/ghost.txt'] },
    ] })
    const out = await verify(w2.ws, { id: ID, checks: ['test_results'] }, realVerifyDeps)
    const r = byCheck(out, 'test_results')
    assert.equal(r.pass, false)
    assert.match(r.detail, /ghost\.txt/, 'evidence 路径必须真实存在（防伪造证据）')
  } finally { await w2.cleanup() }
})

test('test_results: 目录冒充证据文件 → 判红（0089 返工 R-2 isFile 形态校验）', async () => {
  const w2 = await world()
  try {
    await writeCases(w2.dir, casesDoc())
    // 目录 stat 成功且 size>0，会漏过「存在且非空」——必须做形态校验（0089 返工 R-2）
    await mkdir(join(w2.dir, 'evidence', 'test', 'dir-as-evidence'), { recursive: true })
    await writeResults(w2.dir, { version: 1, ticket: ID, results: [
      { caseId: 'TC-1', status: 'passed', evidence: ['evidence/test/dir-as-evidence'] },
    ] })
    const out = await verify(w2.ws, { id: ID, checks: ['test_results'] }, realVerifyDeps)
    const r = byCheck(out, 'test_results')
    assert.equal(r.pass, false)
    assert.match(r.detail, /dir-as-evidence/, 'detail 指名冒充路径')
    assert.match(r.detail, /非文件/, '目录冒充证据 → 判红（0089 返工 R-2）')
  } finally { await w2.cleanup() }
})

test('test_results: results.json 坏 JSON → fail（ERR_BAD_RESULTS 口径），verify 不抛异常', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await writeCases(dir, casesDoc())
    await mkdir(join(dir, 'evidence', 'test'), { recursive: true })
    await writeFile(join(dir, 'evidence', 'test', 'results.json'), '{broken', 'utf8')
    const out = await verify(ws, { id: ID, checks: ['test_results'] }, realVerifyDeps)
    const r = byCheck(out, 'test_results')
    assert.equal(r.pass, false)
    assert.match(r.detail, /解析失败/)
  } finally { await cleanup() }
})

/* ── AC3：改脚本未重跑 / 分支前进未重跑 → test_freshness fail ── */

test('AC3a: results.head_commit ≠ 分支 HEAD → test_freshness fail（返工后未重跑）', async () => {
  const { ws, dir, mainSha, headSha, cleanup } = await world()
  try {
    await writeCases(dir, casesDoc())
    await writeResults(dir, { version: 1, ticket: ID, head_commit: mainSha, results: [{ caseId: 'TC-1', status: 'passed', report: 'x' }] })
    const out = await verify(ws, { id: ID, checks: ['test_freshness'] }, realVerifyDeps)
    const r = byCheck(out, 'test_freshness')
    assert.equal(r.pass, false)
    assert.match(r.detail, /head_commit/)
    assert.ok(r.detail.includes(headSha.slice(0, 12)), `detail 给出当前分支 HEAD：${r.detail}`)
  } finally { await cleanup() }
})

test('AC3b: cases.json 在最近一次上报后被改动（cases_hash 不一致）→ test_freshness fail（改脚本未重跑）', async () => {
  const { ws, dir, headSha, cleanup } = await world()
  try {
    const old = casesDoc()
    await writeCases(dir, old)
    await writeResults(dir, { version: 1, ticket: ID, head_commit: headSha, cases_hash: sha256(JSON.stringify(old, null, 2) + '\n'), results: [{ caseId: 'TC-1', status: 'passed', report: 'x' }] })
    // 执行后改脚本：改写 cases.json（加一条用例），账本未重跑
    await writeCases(dir, casesDoc(['TC-1', 'TC-2', 'TC-3']))
    const out = await verify(ws, { id: ID, checks: ['test_freshness'] }, realVerifyDeps)
    const r = byCheck(out, 'test_freshness')
    assert.equal(r.pass, false)
    assert.match(r.detail, /cases\.json/)
  } finally { await cleanup() }
})

test('test_freshness: 新鲜账本（head_commit==HEAD 且 cases_hash 一致）→ pass；旧账本缺字段 → 子项跳过不误报', async () => {
  const { ws, dir, headSha, cleanup } = await world()
  try {
    const doc = casesDoc()
    await writeCases(dir, doc)
    await writeResults(dir, { version: 1, ticket: ID, head_commit: headSha, cases_hash: sha256(JSON.stringify(doc, null, 2) + '\n'), results: [{ caseId: 'TC-1', status: 'passed', report: 'x' }] })
    const out = await verify(ws, { id: ID, checks: ['test_freshness'] }, realVerifyDeps)
    const r = byCheck(out, 'test_freshness')
    assert.equal(r.pass, true)
    assert.match(r.detail, /head_commit/)
  } finally { await cleanup() }
  const w2 = await world()
  try {
    await writeCases(w2.dir, casesDoc())
    await writeResults(w2.dir, { version: 1, ticket: ID, results: [{ caseId: 'TC-1', status: 'passed', report: 'x' }] })
    const out = await verify(w2.ws, { id: ID, checks: ['test_freshness'] }, realVerifyDeps)
    const r = byCheck(out, 'test_freshness')
    assert.equal(r.pass, true, 'T2 旧账本（无 head_commit/cases_hash）→ 子项跳过，不因缺字段误报')
    assert.match(r.detail, /跳过/)
  } finally { await w2.cleanup() }
})

/* ── test_pass：AC 通过覆盖 + 无 failed + 无 open major DEF（不做降级通过）── */

test('test_pass: failed 用例在册 → fail；open major DEF → fail；closed DEF 不阻塞', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await writeCases(dir, casesDoc())
    const ev = await makeEvidence(dir, 'TC-1')
    await writeResults(dir, { version: 1, ticket: ID, results: [
      { caseId: 'TC-1', status: 'passed', evidence: [ev] },
      { caseId: 'TC-2', status: 'skipped', error: '环境未就绪', report: 'x' },
    ] })
    await writeRegistry(dir, [{ id: 'DEF-9', prefix: 'DEF', severity: 'major', status: 'closed' }])
    const ok = await verify(ws, { id: ID, checks: ['test_pass'] }, realVerifyDeps)
    assert.equal(byCheck(ok, 'test_pass').pass, true, 'closed DEF 不阻塞')

    await writeResults(dir, { version: 1, ticket: ID, results: [
      { caseId: 'TC-1', status: 'failed', error: '断言不符', evidence: [ev] },
      { caseId: 'TC-2', status: 'passed', evidence: [ev] },
    ] })
    const failed = await verify(ws, { id: ID, checks: ['test_pass'] }, realVerifyDeps)
    const rf = byCheck(failed, 'test_pass')
    assert.equal(rf.pass, false)
    assert.match(rf.detail, /TC-1/)

    await writeResults(dir, { version: 1, ticket: ID, results: [{ caseId: 'TC-1', status: 'passed', evidence: [ev] }, { caseId: 'TC-2', status: 'passed', evidence: [ev] }] })
    await writeRegistry(dir, [{ id: 'DEF-1', prefix: 'DEF', severity: 'major', status: 'open' }])
    const def = await verify(ws, { id: ID, checks: ['test_pass'] }, realVerifyDeps)
    const rd = byCheck(def, 'test_pass')
    assert.equal(rd.pass, false)
    assert.match(rd.detail, /DEF-1/)
  } finally { await cleanup() }
})

test('test_pass: AC 未全通过（对应用例 skipped）→ fail，不做降级通过；无 AC 清单输入 → AC 子项跳过', async () => {
  const { ws, dir, cleanup } = await world()
  try {
    await writePrd(dir, 'AC1 与 AC2 各需一条通过用例')
    await writeCases(dir, casesDoc())
    const ev = await makeEvidence(dir, 'TC-1')
    await writeResults(dir, { version: 1, ticket: ID, results: [
      { caseId: 'TC-1', status: 'passed', evidence: [ev] },
      { caseId: 'TC-2', status: 'skipped', error: '环境', report: 'x' },
    ] })
    const out = await verify(ws, { id: ID, checks: ['test_pass'] }, realVerifyDeps)
    const r = byCheck(out, 'test_pass')
    assert.equal(r.pass, false)
    assert.match(r.detail, /AC-2/, 'AC-2 的用例 skipped → 不算通过覆盖')
  } finally { await cleanup() }
  const w2 = await world()
  try {
    await writeCases(w2.dir, casesDoc())
    const ev = await makeEvidence(w2.dir, 'TC-1')
    await writeResults(w2.dir, { version: 1, ticket: ID, results: [{ caseId: 'TC-1', status: 'passed', evidence: [ev] }] })
    const out = await verify(w2.ws, { id: ID, checks: ['test_pass'] }, realVerifyDeps)
    const r = byCheck(out, 'test_pass')
    assert.equal(r.pass, true, '无 prd/验收 AC 编号 → AC 覆盖子项跳过（solo/文档票兼容）')
    assert.match(r.detail, /跳过|无 AC 清单/)
  } finally { await w2.cleanup() }
})

/* ── test_integrity：改动含业务代码且未标 RED → FAIL（堵 red_replay skip-pass 口子）── */

test('test_integrity: 业务代码改动未标 RED → fail；标了 RED → pass；纯文档改动无需 RED → pass', async () => {
  const { ws, dir, headSha, redSha, cleanup } = await world()
  try {
    await writeCases(dir, casesDoc()) // 有测试产物 → 门禁组激活（docs-only 整组跳过是另一用例的职责）
    await writeDelivery(dir, { head: headSha, reds: [] })
    const out = await verify(ws, { id: ID, checks: ['test_integrity'] }, realVerifyDeps)
    const r = byCheck(out, 'test_integrity')
    assert.equal(r.pass, false, 'src/app.js 属业务代码且未标 RED')
    assert.match(r.detail, /src\/app\.js/)
    assert.match(r.detail, /RED/)

    await writeDelivery(dir, { head: headSha, reds: [redSha] })
    const ok = await verify(ws, { id: ID, checks: ['test_integrity'] }, realVerifyDeps)
    assert.equal(byCheck(ok, 'test_integrity').pass, true)
  } finally { await cleanup() }
  const w2 = await world()
  try {
    // base=greenSha → base..branch 只有 docs 提交：无业务代码，未标 RED 也 pass
    await setFm(w2.ws, ID, { base_commit: w2.greenSha })
    await writeCases(w2.dir, casesDoc())
    await writeDelivery(w2.dir, { head: w2.headSha, reds: [] })
    const out = await verify(w2.ws, { id: ID, checks: ['test_integrity'] }, realVerifyDeps)
    const r = byCheck(out, 'test_integrity')
    assert.equal(r.pass, true)
    assert.match(r.detail, /无业务代码/)
  } finally { await w2.cleanup() }
})

/* ── AC4：全通过且新鲜 → 全 checks pass（自动选组端到端）；docs-only 自动跳过 ── */

test('AC4: 全通过且新鲜 → testing 步自动选组全 pass（含代码级+测试级）', async () => {
  const { ws, dir, headSha, redSha, cleanup } = await world()
  try {
    await writeDelivery(dir, { head: headSha, reds: [redSha] })
    await writePrd(dir, 'AC1：加法正确')
    await writeCases(dir, casesDoc(['TC-1']))
    const ev = await makeEvidence(dir, 'TC-1')
    await writeResults(dir, { version: 1, ticket: ID, head_commit: headSha, cases_hash: sha256(JSON.stringify(casesDoc(['TC-1']), null, 2) + '\n'), results: [{ caseId: 'TC-1', status: 'passed', evidence: [ev], durationMs: 12 }] })
    await writeRegistry(dir, [])
    const out = await verify(ws, { id: ID }, realVerifyDeps)
    assert.equal(out.autoChecks.checks.join(','), TESTING_GROUP.join(','), 'testing 步自动并入 test_*')
    assert.equal(out.pass, true, `全 checks pass：${JSON.stringify(out.results.filter((r) => !r.pass))}`)
    for (const c of TEST_CHECKS) {
      const r = byCheck(out, c)
      assert.equal(r.pass, true, `${c} pass：${r?.detail}`)
      assert.equal(r.skipped, undefined, `${c} 实际执行而非跳过`)
    }
  } finally { await cleanup() }
})

test('AC4b: docs-only/无 evidence/test/ → 五个 test_* 整组 skipped，verify 不误报不崩', async () => {
  const { ws, cleanup } = await world()
  try {
    const out = await verify(ws, { id: ID, checks: TEST_CHECKS }, realVerifyDeps)
    assert.equal(out.pass, true)
    for (const c of TEST_CHECKS) {
      const r = byCheck(out, c)
      assert.equal(r.pass, true, `${c} skipped`)
      assert.equal(r.skipped, true, `${c} 必须标 skipped（docs-only 兼容）`)
      assert.match(r.detail, /跳过/)
    }
  } finally { await cleanup() }
})

/* ── 0088 K-2 顺带核：red_replay 多行 RED 列表逐个复放 ── */

test('red_replay: 多行 RED 列表（0088 K-2）→ 每个 RED 逐个复放，全部按预期失败才 pass', async () => {
  const { ws, dir, redSha, redSha2, cleanup } = await world()
  try {
    await writeDelivery(dir, { head: redSha2, reds: [redSha, redSha2] })
    const out = await verify(ws, { id: ID, checks: ['red_replay'] }, realVerifyDeps)
    const r = byCheck(out, 'red_replay')
    assert.equal(r.pass, true, `两个 RED 都按预期失败：${r?.detail}`)
    assert.ok(r.detail.includes(redSha.slice(0, 12)), `detail 含 RED1：${r?.detail}`)
    assert.ok(r.detail.includes(redSha2.slice(0, 12)), `detail 含 RED2：${r?.detail}`)
    assert.match(r.detail, /exit 1/, 'detail 含每个 RED 的复放退出码')
  } finally { await cleanup() }
})

test('red_replay: 多 RED 之一复放通过 → fail（预期失败却通过）', async () => {
  const { ws, dir, redSha, headSha, cleanup } = await world()
  try {
    // headSha（docs 提交）上测试是绿的——把它混进 RED 列表 → 复放通过 → fail
    await writeDelivery(dir, { head: headSha, reds: [redSha, headSha] })
    const out = await verify(ws, { id: ID, checks: ['red_replay'] }, realVerifyDeps)
    const r = byCheck(out, 'red_replay')
    assert.equal(r.pass, false)
    assert.match(r.detail, /预期失败却通过/)
  } finally { await cleanup() }
})
