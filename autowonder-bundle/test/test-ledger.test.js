/**
 * WI-2026-0088 (报告 P0-2) — 用例级结果总账 results.json + 单一写方 ticket_test。
 * lib/test-ledger.js：report（caseId 归一化 / status 枚举 / 清单外拒绝 / withLock+atomicWrite
 * 串行合并 / 同用例覆盖 / 非托管字段保留）、status（统计+逐用例摘要）、finalize（全终态校验
 * + 渲染含状态列结果表 + test-report.md 用例覆盖核对）；checkCaseIdCovered 消费 test-gate 的
 * coveredByAc/casesOf 归集（0087 review 接口提示）。fixture 全内联 tmpdir，不建真工单。
 * 兼容（0087 风格）：工单无 evidence/test/ → report 明确报错、status/finalize 降级跳过。
 * Run: node --test test/test-ledger.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

import {
  RESULT_STATUSES, normCaseId, applyReport, summarize, checkCaseIdCovered, renderResultMatrix, ticketTest,
} from '../lib/test-ledger.js'
import { casesOf, coveredByAc, checkCases } from '../lib/test-gate.js'
import { readTicket } from '../lib/ticket-store.js'

const ID = 'WI-2099-0088'
const caseEntry = (id, covers) => ({
  id, title: `用例 ${id}`, type: 'happy_path', priority: 'P0', covers,
  steps: [{ step: 'S01', action: '执行', expected: '达成' }],
})
const casesDoc = (ids = ['TC-1', 'TC-2', 'TC-3']) =>
  ({ version: 1, ticket: ID, cases: ids.map((x, i) => caseEntry(x, [`AC-${i + 1}`])) })
const FM = `---\nid: ${ID}\ntitle: t\nsquad: dev-review\nstatus: testing\nstep: testing\nbranch: aw/${ID}\nhead_commit: aaaa1111\n---\n\n# t\n`

/** fixture 工单：TICKET.md（frontmatter 带 branch/head_commit）+ 在册 3 用例的 cases.json。 */
async function world({ withCases = true } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-ledger-'))
  const dir = join(ws, 'tickets', ID)
  const testDir = join(dir, 'evidence', 'test')
  await mkdir(testDir, { recursive: true })
  await writeFile(join(dir, 'TICKET.md'), FM, 'utf8')
  if (withCases) await writeFile(join(testDir, 'cases.json'), JSON.stringify(casesDoc()), 'utf8')
  return { ws, dir, testDir, cleanup: () => rm(ws, { recursive: true, force: true }) }
}
const readResults = async (testDir) => JSON.parse(await readFile(join(testDir, 'results.json'), 'utf8'))
const report = (ws, args) => ticketTest(ws, { id: ID, action: 'report', ...args })

/* ── 纯函数：归一化与校验 ── */

test('normCaseId: TC 系写法归一化为 TC-n，非 TC 系原样 trim', () => {
  assert.equal(normCaseId('TC-1'), 'TC-1')
  assert.equal(normCaseId('tc1'), 'TC-1')
  assert.equal(normCaseId('TC 3'), 'TC-3')
  assert.equal(normCaseId('TC_2'), 'TC-2')
  assert.equal(normCaseId(' CUSTOM-A '), 'CUSTOM-A')
})

test('applyReport: 新上报建账——version/ticket/branch/head_commit 盖戳、entry 结构完整', () => {
  const r = applyReport(null, { caseId: 'tc1', status: 'running' }, { registry: new Map([['TC-1', 'TC-1']]), ticket: ID, branch: `aw/${ID}`, headCommit: 'aaaa1111' })
  assert.equal(r.ok, true)
  assert.equal(r.previousStatus, undefined)
  const { doc, entry } = r
  assert.equal(doc.version, 1)
  assert.equal(doc.ticket, ID)
  assert.equal(doc.branch, `aw/${ID}`)
  assert.equal(doc.head_commit, 'aaaa1111')
  assert.equal(entry.caseId, 'TC-1')
  assert.equal(entry.status, 'running')
  assert.ok(entry.updatedAt, 'updatedAt 必须盖戳')
})

test('applyReport: 清单外 caseId 拒绝并返回原因（AC2）', () => {
  const r = applyReport(null, { caseId: 'TC-99', status: 'passed' }, { registry: new Map([['TC-1', 'TC-1']]) })
  assert.equal(r.ok, false)
  assert.equal(r.code, 'ERR_UNKNOWN_CASE')
  assert.ok(r.message.includes('TC-99'), r.message)
})

test('applyReport: status 枚举外拒绝；failed/skipped 必附 error 理由', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  assert.equal(applyReport(null, { caseId: 'TC-1', status: 'done' }, reg).code, 'ERR_BAD_STATUS')
  assert.equal(applyReport(null, { caseId: 'TC-1', status: 'failed' }, reg).code, 'ERR_STATUS_NEEDS_ERROR')
  assert.equal(applyReport(null, { caseId: 'TC-1', status: 'skipped' }, reg).code, 'ERR_STATUS_NEEDS_ERROR')
  assert.equal(applyReport(null, { caseId: 'TC-1', status: 'failed', error: '断言不符' }, reg).ok, true)
  assert.ok(RESULT_STATUSES.join(',').length > 0)
})

test('applyReport: durationMs 非法拒绝；evidence 字符串归一为数组', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  assert.equal(applyReport(null, { caseId: 'TC-1', status: 'passed', durationMs: 'fast' }, reg).code, 'ERR_BAD_DURATION')
  assert.equal(applyReport(null, { caseId: 'TC-1', status: 'passed', durationMs: -1 }, reg).code, 'ERR_BAD_DURATION')
  const r = applyReport(null, { caseId: 'TC-1', status: 'passed', evidence: 'evidence/test/out.txt' }, reg)
  assert.deepEqual(r.entry.evidence, ['evidence/test/out.txt'])
})

test('applyReport: 同用例覆盖只留一条；非托管字段保留、过期托管字段以新上报为准（AC1）', () => {
  const first = applyReport(null, { caseId: 'TC-1', status: 'failed', error: '期望 A 实际 B' }, { registry: new Map([['TC-1', 'TC-1']]) })
  first.entry.judge_ref = 'R-7' // 模拟非托管字段已存在（0091 起 classification/fault/reason 已转托管，见契约变更条目）
  first.entry.classification = 'code'
  const second = applyReport(first.doc, { caseId: 'TC1', status: 'passed' }, { registry: new Map([['TC-1', 'TC-1']]) })
  assert.equal(second.ok, true)
  assert.equal(second.previousStatus, 'failed')
  const list = second.doc.results
  assert.equal(list.length, 1, '同用例覆盖只保留一条')
  assert.equal(list[0].status, 'passed')
  assert.equal(list[0].judge_ref, 'R-7', '非托管字段保留')
  assert.equal(list[0].classification, undefined, '0091 起归因是托管字段：新上报未带即不残留旧值')
  assert.equal(list[0].error, undefined, '上次 failed 的 error 不残留到 passed')
})

/* ── 0088 顺延 R-1 / R-2（WI-2026-0089 随票修）：写读分离与 passed 忽略 error ── */

test('applyReport (0088 R-1): status=passed 附带 error → 忽略不入库（契约语义「passed 忽略 error」）', () => {
  const r = applyReport(null, { caseId: 'TC-1', status: 'passed', error: '不该出现的理由' }, { registry: new Map([['TC-1', 'TC-1']]) })
  assert.equal(r.ok, true)
  assert.equal(r.entry.error, undefined, 'passed 的 error 忽略，不入账本')
})

test('applyReport (0088 R-2): error 入库存原文（仅 trim）——| 不转义、换行不折叠', () => {
  const r = applyReport(null, { caseId: 'TC-1', status: 'failed', error: '  期望 A | 实际\nB  ' }, { registry: new Map([['TC-1', 'TC-1']]) })
  assert.equal(r.ok, true)
  assert.equal(r.entry.error, '期望 A | 实际\nB', '入库存原文（仅去首尾空白）：T4 归因按 error 原文聚类不吃渲染转义的亏')
})

test('renderResultMatrix (0088 R-2/R-1): 转义收敛在渲染层——| 转义换行折空格；passed 行不显示 error', () => {
  const doc = casesDoc(['TC-1'])
  const failed = renderResultMatrix(doc, { version: 1, results: [{ caseId: 'TC-1', status: 'failed', error: '期望 A | 实际\nB' }] })
  assert.ok(failed.includes('期望 A \\| 实际 B'), `渲染层转义：${failed.split('\n')[2]}`)
  const passed = renderResultMatrix(doc, { version: 1, results: [{ caseId: 'TC-1', status: 'passed', error: '旧账残留理由' }] })
  assert.ok(!passed.includes('旧账残留理由'), `passed 行 error 列不显示（旧账兼容，0088 R-1）：${passed.split('\n')[2]}`)
})

/* ── summarize / checkCaseIdCovered / renderResultMatrix（纯函数）── */

test('summarize: 统计只数在册条目，missing/orphans 分列（AC3 数据源）', () => {
  const results = { version: 1, results: [
    { caseId: 'TC-1', status: 'passed' },
    { caseId: 'TC2', status: 'failed', error: 'x' },
    { caseId: 'TC-99', status: 'running' },
  ] }
  const s = summarize(casesDoc(), results)
  assert.deepEqual(s.stats, { total: 3, running: 0, passed: 1, failed: 1, skipped: 0 })
  assert.deepEqual(s.missing, ['TC-3'])
  assert.deepEqual(s.orphans, ['TC-99'])
})

test('checkCaseIdCovered: 全终态 → pass；缺上报 → missing；running 残留 → nonFinal；牵连 AC 归集（0087 接口提示）', () => {
  const doc = casesDoc()
  const all = checkCaseIdCovered(doc, { version: 1, results: [
    { caseId: 'TC-1', status: 'passed' }, { caseId: 'TC-2', status: 'skipped', error: '环境' }, { caseId: 'TC-3', status: 'failed', error: 'x' },
  ] })
  assert.equal(all.check, 'case_id_covered_by_result')
  assert.equal(all.pass, true)
  const missing = checkCaseIdCovered(doc, { version: 1, results: [{ caseId: 'TC-1', status: 'passed' }] })
  assert.equal(missing.pass, false)
  assert.deepEqual(missing.missing, ['TC-2', 'TC-3'])
  assert.deepEqual(missing.uncoveredAcs.sort(), ['AC-2', 'AC-3'], '缺失用例牵连的 AC 由 covers 归集而来')
  const running = checkCaseIdCovered(doc, { version: 1, results: [
    { caseId: 'TC-1', status: 'passed' }, { caseId: 'TC-2', status: 'running' }, { caseId: 'TC-3', status: 'failed', error: 'x' },
  ] })
  assert.deepEqual(running.nonFinal, ['TC-2'])
})

test('renderResultMatrix: 表头含状态列，行含中文状态标签与未上报占位', () => {
  const md = renderResultMatrix(casesDoc(), { version: 1, results: [
    { caseId: 'TC-1', status: 'passed' }, { caseId: 'TC-2', status: 'failed', error: '期望 A 实际 B', evidence: ['evidence/test/a.png'] },
  ] })
  const lines = md.split('\n')
  assert.equal(lines[0], '| 用例 | 状态 | 错误/理由 | 证据 |')
  assert.ok(lines[2].includes('TC-1') && lines[2].includes('通过'), lines[2])
  assert.ok(lines[3].includes('失败') && lines[3].includes('期望 A 实际 B') && lines[3].includes('evidence/test/a.png'), lines[3])
  assert.ok(lines[4].includes('TC-3') && lines[4].includes('未上报'), lines[4])
})

test('coveredByAc 导出与 checkCases 覆盖归集同源（total/positive 计数）', () => {
  const doc = { version: 1, ticket: ID, cases: [caseEntry('TC-1', ['AC-1']), { ...caseEntry('TC-2', ['AC-2']), type: 'negative' }] }
  const cov = coveredByAc(doc)
  assert.deepEqual(cov.get('AC-1'), { total: 1, positive: 1 })
  assert.deepEqual(cov.get('AC-2'), { total: 1, positive: 0 })
  // checkCases 消费同一归集：AC-2 只有异常用例 → ac_coverage FAIL（行为与重构前一致）
  const res = checkCases(doc, { acIds: ['AC-1', 'AC-2'] })
  assert.equal(res.checks.find((c) => c.check === 'ac_coverage').pass, false)
  assert.deepEqual(casesOf(doc).map((c) => c.id), ['TC-1', 'TC-2'])
})

/* ── IO 壳 ticketTest（真实 fs + withLock/atomicWrite）── */

test('ticketTest report: 落盘 results.json 且返回统计；报告走 fm 的 branch/head_commit', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    const out = await report(ws, { caseId: 'TC-1', status: 'passed', durationMs: 120 })
    assert.equal(out.caseId, 'TC-1')
    assert.equal(out.resultsJson, 'evidence/test/results.json')
    assert.deepEqual(out.stats, { total: 3, running: 0, passed: 1, failed: 0, skipped: 0 })
    assert.equal(out.remaining, 2)
    const file = await readResults(testDir)
    assert.equal(file.branch, `aw/${ID}`)
    assert.equal(file.head_commit, 'aaaa1111')
    assert.equal(file.results[0].durationMs, 120)
  } finally { await cleanup() }
})

test('ticketTest report: args.branch / args.head_commit 覆盖 frontmatter 缺省', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed', branch: 'aw/other', head_commit: 'bbbb2222' })
    const file = await readResults(testDir)
    assert.equal(file.branch, 'aw/other')
    assert.equal(file.head_commit, 'bbbb2222')
  } finally { await cleanup() }
})

test('ticketTest report (0089): doc 级 cases_hash 盖戳 = cases.json 原文 sha256（test_freshness 数据源）', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    const file = await readResults(testDir)
    const expected = createHash('sha256').update(await readFile(join(testDir, 'cases.json'), 'utf8')).digest('hex')
    assert.equal(file.cases_hash, expected, 'cases_hash 按原文（未重排序列化）计算，verifier 侧同口径比对')
  } finally { await cleanup() }
})

test('ticketTest (0089 观察项): WI-ID 格式非法 → ERR_BAD_TICKET_ID，与 ticket-store 同口径', async () => {
  const { ws, cleanup } = await world()
  try {
    await assert.rejects(
      ticketTest(ws, { id: 'not-a-wid', action: 'status' }),
      (e) => e.message.startsWith('ERR_BAD_TICKET_ID') && e.message.includes('not-a-wid'),
    )
  } finally { await cleanup() }
})

test('ticketTest report: 并发 8 路上报串行合并——同用例一条且末序状态生效，异用例并存（AC1 端到端）', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    // 同步顺序发起：withLock 按调用顺序串行 → TC-1 的最终状态 = 数组中最后一个 TC-1 上报
    await Promise.all([
      report(ws, { caseId: 'TC-1', status: 'running' }),
      report(ws, { caseId: 'TC-2', status: 'running' }),
      report(ws, { caseId: 'TC-1', status: 'failed', error: '第一轮失败' }),
      report(ws, { caseId: 'TC-3', status: 'running' }),
      report(ws, { caseId: 'TC-1', status: 'passed' }),
      report(ws, { caseId: 'TC-2', status: 'failed', error: '期望 A 实际 B' }),
      report(ws, { caseId: 'TC-3', status: 'skipped', error: '环境未就绪' }),
      report(ws, { caseId: 'TC-1', status: 'passed', durationMs: 99 }),
    ])
    const file = await readResults(testDir) // JSON 可解析 = 原子写无半文件
    assert.equal(file.results.length, 3, '三用例各只一条')
    const byId = Object.fromEntries(file.results.map((r) => [r.caseId, r]))
    assert.equal(byId['TC-1'].status, 'passed')
    assert.equal(byId['TC-1'].durationMs, 99)
    assert.equal(byId['TC-2'].status, 'failed')
    assert.equal(byId['TC-3'].status, 'skipped')
  } finally { await cleanup() }
})

test('ticketTest status: 统计/摘要与 results.json 一致；清单外进 orphans 不计入统计（AC3）', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    await report(ws, { caseId: 'TC-2', status: 'failed', error: '期望 A 实际 B', evidence: ['evidence/test/a.png'] })
    await report(ws, { caseId: 'TC-3', status: 'running' })
    // 模拟清单外残留（绕过工具的手写残留）
    const file = await readResults(testDir)
    file.results.push({ caseId: 'TC-99', status: 'passed' })
    await writeFile(join(testDir, 'results.json'), JSON.stringify(file, null, 2), 'utf8')
    const out = await ticketTest(ws, { id: ID, action: 'status' })
    assert.deepEqual(out.stats, { total: 3, running: 1, passed: 1, failed: 1, skipped: 0 })
    assert.deepEqual(out.missing, [])
    assert.deepEqual(out.orphans, ['TC-99'])
    const row = out.cases.find((c) => c.caseId === 'TC-2')
    assert.equal(row.status, 'failed')
    assert.equal(row.error, '期望 A 实际 B')
    assert.deepEqual(row.evidence, ['evidence/test/a.png'])
    assert.equal(out.resultsJson, 'evidence/test/results.json')
  } finally { await cleanup() }
})

test('ticketTest finalize: 全终态 pass + matrix 渲染；running 残留/缺上报/清单外各自 fail（AC 对账）', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    await report(ws, { caseId: 'TC-2', status: 'skipped', error: '环境未就绪' })
    await report(ws, { caseId: 'TC-3', status: 'failed', error: '期望 A 实际 B' })
    const ok = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.equal(ok.pass, true)
    assert.equal(ok.skipped, undefined)
    assert.ok(ok.matrix.includes('| 用例 | 状态 |') && ok.matrix.includes('TC-3') && ok.matrix.includes('失败'), ok.matrix)
    assert.equal(ok.reportExists, undefined, '无 test-report.md 时不做报告核对')

    // running 残留 → fail 且 nonFinal 指名
    await report(ws, { caseId: 'TC-2', status: 'running' })
    const stale = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.equal(stale.pass, false)
    assert.deepEqual(stale.nonFinal, ['TC-2'])
    assert.ok(stale.detail.includes('TC-2'), stale.detail)
  } finally { await cleanup() }
})

test('ticketTest finalize: 缺 1 条未上报 → missing 指名 + uncoveredAcs；test-report.md 缺该用例 → reportMissingCaseIds', async () => {
  const { ws, dir, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    await report(ws, { caseId: 'TC-2', status: 'passed' })
    await writeFile(join(dir, 'evidence', 'test-report.md'), '# 报告\n| TC-1 | 通过 |\n| TC-2 | 通过 |\n', 'utf8')
    const out = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.equal(out.pass, false)
    assert.deepEqual(out.missing, ['TC-3'])
    assert.deepEqual(out.uncoveredAcs, ['AC-3'])
    assert.deepEqual(out.reportMissingCaseIds, ['TC-3'])
    assert.equal(out.reportExists, true)
    assert.ok(existsSync(join(testDir, 'results.json')))
  } finally { await cleanup() }
})

test('ticketTest finalize: results.json 含清单外残留 → orphans 阻断 pass', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    await report(ws, { caseId: 'TC-2', status: 'passed' })
    await report(ws, { caseId: 'TC-3', status: 'passed' })
    const file = await readResults(testDir)
    file.results.push({ caseId: 'TC-99', status: 'passed' })
    await writeFile(join(testDir, 'results.json'), JSON.stringify(file), 'utf8')
    const out = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.equal(out.pass, false)
    assert.deepEqual(out.orphans, ['TC-99'])
  } finally { await cleanup() }
})

/* ── 兼容（AC4）：无 evidence/test/ 的旧票/docs-only 票 ── */

test('ticketTest: 无 cases.json → report 明确报 ERR_NO_CASES；status/finalize 降级跳过不崩', async () => {
  const { ws, cleanup } = await world({ withCases: false })
  try {
    await assert.rejects(
      report(ws, { caseId: 'TC-1', status: 'passed' }),
      (e) => e.message.startsWith('ERR_NO_CASES') && e.message.includes('cases.json'),
    )
    const st = await ticketTest(ws, { id: ID, action: 'status' })
    assert.equal(st.skipped, true)
    assert.deepEqual(st.stats, { total: 0, running: 0, passed: 0, failed: 0, skipped: 0 })
    assert.deepEqual(st.cases, [])
    const fin = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.equal(fin.skipped, true)
    assert.equal(fin.pass, true)
    assert.equal(fin.matrix, '')
  } finally { await cleanup() }
})

test('ticketTest: results.json 坏 JSON → 三 action 一律 ERR_BAD_RESULTS 拒绝（单一写方，不静默覆盖）', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await writeFile(join(testDir, 'results.json'), '{broken', 'utf8')
    for (const action of ['report', 'status', 'finalize']) {
      await assert.rejects(
        ticketTest(ws, { id: ID, action, ...(action === 'report' ? { caseId: 'TC-1', status: 'passed' } : {}) }),
        (e) => e.message.startsWith('ERR_BAD_RESULTS'),
        `action=${action} 应拒绝损坏的总账`,
      )
    }
  } finally { await cleanup() }
})

test('ticketTest: cases.json 坏 JSON → ERR_BAD_CASES；未知工单 → ERR_UNKNOWN_TICKET；action 非法 → ERR_BAD_ACTION', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await writeFile(join(testDir, 'cases.json'), '{broken', 'utf8')
    await assert.rejects(ticketTest(ws, { id: ID, action: 'status' }), (e) => e.message.startsWith('ERR_BAD_CASES'))
  } finally { await cleanup() }
  const ws2 = await mkdtemp(join(tmpdir(), 'aw-ledger-empty-'))
  try {
    await assert.rejects(ticketTest(ws2, { id: ID, action: 'status' }), (e) => e.message.startsWith('ERR_UNKNOWN_TICKET'))
    await assert.rejects(ticketTest(ws2, { id: ID, action: 'nope' }), (e) => e.message.startsWith('ERR_BAD_ACTION'))
  } finally { await rm(ws2, { recursive: true, force: true }) }
})

/* ── 看板兼容（AC4 ⑤）：readTicket 的 evidence 列表放开 evidence/test/*.json ── */

test('readTicket: evidence 列表追加 test/*.json（前缀 test/，排序稳定）；.md 条目在前口径不变', async () => {
  const { ws, dir, testDir, cleanup } = await world()
  try {
    await writeFile(join(dir, 'evidence', 'prd.md'), '# prd', 'utf8')
    await writeFile(join(testDir, 'results.json'), '{"version":1,"results":[]}', 'utf8')
    const t = await readTicket(ws, ID)
    assert.deepEqual(t.evidence, ['prd.md', 'test/cases.json', 'test/results.json'])
  } finally { await cleanup() }
})

test('readTicket: 无 evidence/test/ 子目录（旧票/docs-only）→ evidence 口径与从前一致，看板不崩（AC4）', async () => {
  const { ws, dir, cleanup } = await world({ withCases: false })
  try {
    await rm(join(dir, 'evidence', 'test'), { recursive: true, force: true })
    await writeFile(join(dir, 'evidence', 'prd.md'), '# prd', 'utf8')
    const t = await readTicket(ws, ID)
    assert.deepEqual(t.evidence, ['prd.md'])
  } finally { await cleanup() }
})

/* ── WI-2026-0091 (报告 P0-4 最小版) T4：失败归因 classification/fault/reason ── */

test('0091 applyReport: classification 非四枚举 → ERR_BAD_CLASSIFICATION；fault 非非空串 → ERR_BAD_FAULT', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  assert.equal(
    applyReport(null, { caseId: 'TC-1', status: 'failed', error: 'x', classification: 'maybe' }, reg).code,
    'ERR_BAD_CLASSIFICATION',
  )
  assert.equal(
    applyReport(null, { caseId: 'TC-1', status: 'failed', error: 'x', classification: 'script', fault: '   ' }, reg).code,
    'ERR_BAD_FAULT',
  )
})

test('0091 applyReport: failed 未显式给 classification → 自动建议值入库（机器建议 + reason 标记）', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  const r = applyReport(null, { caseId: 'TC-1', status: 'failed', error: 'Error: connect ECONNREFUSED 127.0.0.1:3000' }, reg)
  assert.equal(r.ok, true)
  assert.equal(r.entry.classification, 'env', '网络错误 → env 建议值')
  assert.ok(String(r.entry.reason).startsWith('机器建议'), `reason 应标记机器建议来源：${r.entry.reason}`)
  assert.equal(r.entry.fault, undefined)
})

test('0091 applyReport: 显式 classification 覆盖建议值（reason 记录人工轨迹与机器原建议），fault 随参入库', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  const r = applyReport(null, { caseId: 'TC-1', status: 'failed', error: 'AssertionError: expected 3, actual 4', classification: 'code', fault: '统计逻辑漏判边界' }, reg)
  assert.equal(r.ok, true)
  assert.equal(r.entry.classification, 'code', '人工确认双层：显式参优先于建议值')
  assert.equal(r.entry.fault, '统计逻辑漏判边界')
  assert.ok(String(r.entry.reason).includes('人工') && String(r.entry.reason).includes('indeterminate'), `reason 应记人工覆盖与机器原建议：${r.entry.reason}`)
})

test('0091 applyReport: skipped 显式 classification=env 入库（env→skipped 分流载体）；未显式不入库', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  const r = applyReport(null, { caseId: 'TC-1', status: 'skipped', error: '服务未启动', classification: 'env' }, reg)
  assert.equal(r.entry.classification, 'env')
  const r2 = applyReport(null, { caseId: 'TC-1', status: 'skipped', error: '上游依赖未就绪' }, reg)
  assert.equal(r2.entry.classification, undefined, 'skipped 无自动建议（跳过已是显式决定）')
})

test('0091 applyReport: passed/running 忽略归因参数（同 0088 R-1「passed 忽略 error」语义）', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  const p = applyReport(null, { caseId: 'TC-1', status: 'passed', classification: 'code', fault: 'x' }, reg)
  assert.equal(p.ok, true)
  assert.equal(p.entry.classification, undefined)
  assert.equal(p.entry.fault, undefined)
  const rn = applyReport(null, { caseId: 'TC-1', status: 'running', classification: 'code' }, reg)
  assert.equal(rn.entry.classification, undefined, 'running 未到终态不入归因')
})

test('0091 applyReport: 同用例覆盖时归因三字段随本次上报重建（0088 契约升级为托管字段，不残留）', () => {
  const reg = { registry: new Map([['TC-1', 'TC-1']]) }
  const first = applyReport(null, { caseId: 'TC-1', status: 'failed', error: 'Error: connect ECONNREFUSED x', fault: '网络抖动' }, reg)
  assert.equal(first.entry.classification, 'env')
  const second = applyReport(first.doc, { caseId: 'TC-1', status: 'failed', error: 'AssertionError: expected 3, actual 4', classification: 'code' }, reg)
  assert.equal(second.ok, true)
  assert.equal(second.entry.classification, 'code', '归因以本次上报为准')
  assert.equal(second.entry.fault, undefined, '上一轮 fault 不得残留')
  assert.ok(String(second.entry.reason).includes('人工'), 'reason 同步重建')
})

test('0091 ticketTest report: 归因持久化 results.json，回执带 classification/classificationSource；status 行带 classification', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    const r1 = await report(ws, { caseId: 'TC-1', status: 'failed', error: 'Error: connect ECONNREFUSED 127.0.0.1:3000', durationMs: 10 })
    assert.equal(r1.classification, 'env')
    assert.equal(r1.classificationSource, 'suggested')
    const r2 = await report(ws, { caseId: 'TC-2', status: 'failed', error: 'AssertionError: expected 3, actual 4', classification: 'code', fault: '边界条件漏判' })
    assert.equal(r2.classification, 'code')
    assert.equal(r2.classificationSource, 'manual')
    const st = await ticketTest(ws, { id: ID, action: 'status' })
    const byId = Object.fromEntries(st.cases.map((c) => [c.caseId, c]))
    assert.equal(byId['TC-1'].classification, 'env')
    assert.equal(byId['TC-2'].classification, 'code')
    const doc = await readResults(testDir)
    const t1 = doc.results.find((x) => x.caseId === 'TC-1')
    assert.ok(String(t1.reason).startsWith('机器建议'), '入库 reason 标记建议来源（AC2 持久化）')
    assert.equal(t1.fault, undefined)
  } finally { await cleanup() }
})

test('0091 非 breaking: 旧账无归因字段 → status/finalize 照常跑，条目缺 classification 不炸', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await writeFile(join(testDir, 'results.json'), JSON.stringify({
      version: 1, ticket: ID,
      results: [{ caseId: 'TC-1', status: 'failed', error: '旧账失败条目（无归因字段）', updatedAt: '2026-01-01T00:00:00' }],
    }), 'utf8')
    const st = await ticketTest(ws, { id: ID, action: 'status' })
    assert.equal(st.stats.failed, 1)
    assert.equal(st.cases[0].classification, undefined)
    const fin = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.equal(fin.pass, false, 'TC-2/TC-3 未上报 → 阻断照旧')
    assert.ok(fin.matrix.includes('旧账失败条目'), '旧条目渲染照常')
    const again = await report(ws, { caseId: 'TC-1', status: 'failed', error: 'Error: connect ECONNREFUSED 127.0.0.1:3000' })
    assert.equal(again.classification, 'env', '旧条目重报即补上归因')
  } finally { await cleanup() }
})

/* ── WI-2026-0093 (报告 AW-T6)：用例级 case_hash 指纹 / action=stale 定向复测清单 / finalize 回归表 ── */

test('0093 applyReport: 用例级 case_hash 入库且键序无关；对象语义改动 → 指纹变（AC1 stale 判据）；条目级 head_commit 盖章', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    const after = async () => (await readResults(testDir)).results.find((r) => r.caseId === 'TC-1')
    const first = await after()
    assert.ok(/^[0-9a-f]{64}$/.test(first.case_hash), 'case_hash 是 sha256 hex')
    assert.equal(first.head_commit, 'aaaa1111', '条目级 head_commit 盖章（回归表分轮数据源）')
    // 键序重排（对象语义不变）→ 指纹必须不变，不误报 stale
    const raw = JSON.parse(await readFile(join(testDir, 'cases.json'), 'utf8'))
    const reordered = { ...raw, cases: raw.cases.map((c) => ({ title: c.title, id: c.id, type: c.type, priority: c.priority, covers: c.covers, steps: c.steps })) }
    await writeFile(join(testDir, 'cases.json'), JSON.stringify(reordered), 'utf8')
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    assert.equal((await after()).case_hash, first.case_hash, '键序重排不换指纹')
    // 对象语义改动（title 修订）→ 指纹必须变
    const bumped = { ...raw, cases: raw.cases.map((c) => (c.id === 'TC-1' ? { ...c, title: '用例 TC-1（修订）' } : c)) }
    await writeFile(join(testDir, 'cases.json'), JSON.stringify(bumped), 'utf8')
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    assert.notEqual((await after()).case_hash, first.case_hash, '用例对象改动 → 指纹变')
  } finally { await cleanup() }
})

test('0093 ticketTest stale: 定向复测清单 = failed 待复测 + case_hash 过期；fresh 与 orphan 不进（AC2）', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await report(ws, { caseId: 'TC-1', status: 'passed' })
    await report(ws, { caseId: 'TC-2', status: 'failed', error: '期望 A 实际 B' })
    await report(ws, { caseId: 'TC-3', status: 'skipped', error: '环境未就绪' })
    await report(ws, { caseId: 'TC-2', status: 'failed', error: '第二轮仍失败' })
    // 改 TC-2 与 TC-3 的用例定义（对象变化、结果未重跑）
    const raw = JSON.parse(await readFile(join(testDir, 'cases.json'), 'utf8'))
    raw.cases = raw.cases.map((c) => (c.id === 'TC-3' ? { ...c, steps: [{ step: 'S01', action: '改为探查', expected: '达成' }] } : c.id === 'TC-2' ? { ...c, title: '用例 TC-2（修订）' } : c))
    await writeFile(join(testDir, 'cases.json'), JSON.stringify(raw), 'utf8')
    const out = await ticketTest(ws, { id: ID, action: 'stale' })
    assert.equal(out.action, 'stale')
    const rows = Object.fromEntries(out.rerun.map((r) => [r.caseId, r]))
    assert.deepEqual(out.rerun.map((r) => r.caseId).sort(), ['TC-2', 'TC-3'], 'TC-1 fresh 不进清单')
    assert.ok(rows['TC-2'].reason.includes('failed') && rows['TC-2'].reason.includes('过期'), `failed+过期双标：${rows['TC-2'].reason}`)
    assert.ok(rows['TC-3'].reason.includes('过期') && !rows['TC-3'].reason.includes('failed'), `skipped 只标过期：${rows['TC-3'].reason}`)
    assert.deepEqual(out.stats.failed, 1)
    assert.ok(String(out.hint).includes('全量'), 'hint 保留全量终验口径（门禁不动）')
    // orphan（清单外残留）不进定向清单——归 finalize orphans 管
    const file = await readResults(testDir)
    file.results.push({ caseId: 'TC-99', status: 'failed', error: '清单外', case_hash: 'x'.repeat(64) })
    await writeFile(join(testDir, 'results.json'), JSON.stringify(file), 'utf8')
    const out2 = await ticketTest(ws, { id: ID, action: 'stale' })
    assert.ok(!out2.rerun.some((r) => r.caseId === 'TC-99'), 'orphan 不进定向清单')
  } finally { await cleanup() }
})

test('0093 stale 兼容: 旧账无 case_hash 只按 failed 圈清单不误报过期；无 evidence/test → 降级跳过', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await writeFile(join(testDir, 'results.json'), JSON.stringify({
      version: 1, ticket: ID, results: [
        { caseId: 'TC-1', status: 'passed', updatedAt: '2026-01-01T00:00:00' },
        { caseId: 'TC-2', status: 'failed', error: '旧账失败', updatedAt: '2026-01-01T00:00:00' },
      ],
    }), 'utf8')
    const out = await ticketTest(ws, { id: ID, action: 'stale' })
    assert.deepEqual(out.rerun.map((r) => r.caseId), ['TC-2'], '旧账 failed 进清单（failed 待复测），passed 不因缺 case_hash 误报')
    assert.ok(!out.rerun[0].reason.includes('过期'), '旧账无指纹不判过期')
  } finally { await cleanup() }
  const ws2 = await mkdtemp(join(tmpdir(), 'aw-ledger-stale-'))
  try {
    const dir2 = join(ws2, 'tickets', ID)
    await mkdir(join(dir2, 'evidence'), { recursive: true })
    await writeFile(join(dir2, 'TICKET.md'), FM, 'utf8')
    const st = await ticketTest(ws2, { id: ID, action: 'stale' })
    assert.equal(st.skipped, true, '无 evidence/test/ → stale 降级跳过（docs-only 兼容）')
    assert.deepEqual(st.rerun, [])
  } finally { await rm(ws2, { recursive: true, force: true }) }
})

test('0093 finalize regression: 回归记录表自动生成——按 head_commit 分轮、四列口径（AC3）', async () => {
  const { ws, cleanup } = await world()
  try {
    // 账本模型（0088 同用例覆盖只留一条 + 条目盖最新 head_commit）→ 回归表=账本留存视角：
    // TC-1 条目最终归属 bbbb 轮（通过）、TC-2 条目归属 aaaa 轮（失败），据此独立推导期望。
    await report(ws, { caseId: 'TC-1', status: 'failed', error: '首轮失败' })
    await report(ws, { caseId: 'TC-2', status: 'failed', error: '首轮失败' })
    await report(ws, { caseId: 'TC-1', status: 'passed', head_commit: 'bbbb2222' })
    const out = await ticketTest(ws, { id: ID, action: 'finalize' })
    const lines = out.regression.split('\n')
    assert.equal(lines[0], '| 轮次 | head_commit | 重跑用例 | 结果 |', '四列表头（qa 报告照抄口径）')
    assert.equal(lines.length, 4, '两轮两行 + 表头两行')
    assert.ok(lines[2].includes('aaaa1111') && lines[2].includes('TC-2') && lines[2].includes('失败'), lines[2])
    assert.ok(lines[3].includes('bbbb2222') && lines[3].includes('TC-1') && lines[3].includes('通过'), lines[3])
  } finally { await cleanup() }
})

test('0093 regression 兼容: 旧账条目缺 head_commit 回退 doc 级，均无记 —；空账 regression 为空串', async () => {
  const { ws, testDir, cleanup } = await world()
  try {
    await writeFile(join(testDir, 'results.json'), JSON.stringify({
      version: 1, ticket: ID, head_commit: 'cccc3333',
      results: [{ caseId: 'TC-1', status: 'failed', error: '旧账失败', updatedAt: '2026-01-01T00:00:00' }],
    }), 'utf8')
    const out = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.ok(out.regression.split('\n')[2].includes('cccc3333'), '条目缺 head_commit 回退 doc 级')
    await writeFile(join(testDir, 'results.json'), JSON.stringify({ version: 1, ticket: ID, results: [{ caseId: 'TC-1', status: 'failed', error: '无戳' }] }), 'utf8')
    const out2 = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.ok(out2.regression.split('\n')[2].includes('—'), '两端皆无 head_commit 记 —')
    await writeFile(join(testDir, 'results.json'), JSON.stringify({ version: 1, ticket: ID, results: [] }), 'utf8')
    const out3 = await ticketTest(ws, { id: ID, action: 'finalize' })
    assert.equal(out3.regression, '', '空账 regression 为空串')
  } finally { await cleanup() }
})
