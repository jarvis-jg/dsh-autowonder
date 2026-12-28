/**
 * WI-2026-0087 (报告 P0-1) — 结构化用例契约 cases.json + lib/test-gate.js 覆盖率门禁。
 * cases.json 是用例的权威产物：schema / AC 覆盖 100%（每 AC ≥1 正向）/ id 唯一 / 步骤必须含
 * expected（无出处步骤硬拦）/ covers 只引真实 AC / manual 用例写明不可自动化原因，全部由
 * checkCases 纯函数机检；testGate 是 IO 壳（读 prd/TICKET 的 AC、写 evidence/test/gate.json），
 * 不注入依赖时用真实 fs 也完全可测（本文件 fixture 全走 tmpdir，不建真工单）。
 * 兼容：无 evidence/test/cases.json → skipped，不报错（docs-only/旧票）。
 * Run: node --test test/test-gate.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'

import { checkCases, extractAcIds, renderMatrix, testGate, coveredByAc, casesOf } from '../lib/test-gate.js'

const ID = 'WI-2099-0087'
const AC_IDS_5 = ['AC-1', 'AC-2', 'AC-3', 'AC-4', 'AC-5']
/** 五条 AC 的 PRD 文本（混合 AC-1 / AC2 / AC 3 三种写法，验证提取归一化）。 */
const PRD_5 = [
  '# PRD — fixture',
  '## 5. 边界与异常',
  '- AC-1：工单能创建成功',
  '- AC2：重复创建返回错误',
  '- AC 3：删除后看板不再显示',
  '- AC-4：状态迁移有日志',
  '- AC-5：超长标题被截断',
].join('\n')

const step = (n = 'S01', action = `执行步骤 ${n}`, expected = `步骤 ${n} 期望达成`) => ({ step: n, action, expected })

/** 造一条合法用例；covers 缺省单 AC，type 缺省正向。 */
const mkCase = (id, covers, extra = {}) => ({
  id,
  title: `用例 ${id}`,
  type: 'happy_path',
  priority: 'P0',
  covers,
  preconditions: ['工单已创建'],
  steps: [step()],
  ...extra,
})

/** 5 条 AC、每 AC 一条正向用例的完整 cases.json；covered 可指定只覆盖前 n 条。 */
const validDoc = ({ covered = AC_IDS_5, ticket = ID } = {}) => ({
  version: 1,
  ticket,
  requirement_hash: 'deadbeefcafe',
  generated_by: 'qa',
  cases: covered.map((a) => mkCase(`TC-${a.slice(3)}`, [a])),
})

const checkNames = (res) => res.checks.map((c) => c.check)
const findCheck = (res, name) => res.checks.find((c) => c.check === name)

test('checkCases: 合法 5-AC 用例集 → pass，六项检查全绿', () => {
  const res = checkCases(validDoc(), { acIds: AC_IDS_5, expectedTicket: ID })
  assert.equal(res.pass, true)
  assert.deepEqual(checkNames(res), ['schema', 'case_id_unique', 'ac_coverage', 'covers_ac_real', 'case_has_step_expected', 'manual_reason'])
  assert.equal(findCheck(res, 'ac_coverage').detail.includes('100%'), true)
})

test('checkCases: 垃圾输入（null/数组/空 cases）→ schema FAIL，不抛异常', () => {
  for (const junk of [null, [], { version: 1, ticket: ID, cases: [] }]) {
    const res = checkCases(junk, { acIds: AC_IDS_5 })
    assert.equal(res.pass, false)
    assert.equal(findCheck(res, 'schema').pass, false)
  }
})

test('checkCases: schema——非法 type/priority/automation.kind/空 covers/步骤缺 action 各自被拒', () => {
  const bads = [
    validDoc({ covered: AC_IDS_5.slice(0, 1), ticket: ID }).cases, // 基线（合法，对照）
    [mkCase('TC-1', ['AC-1'], { type: 'smoke' })],
    [mkCase('TC-1', ['AC-1'], { priority: 'P9' })],
    [mkCase('TC-1', ['AC-1'], { automation: { kind: 'robot' } })],
    [mkCase('TC-1', [])],
    [mkCase('TC-1', ['AC-1'], { steps: [{ step: 'S01', expected: 'x' }] })],
  ]
  // 首个是对照：同样输入下 schema 必须通过
  assert.equal(checkCases({ version: 1, ticket: ID, cases: bads[0] }, { acIds: AC_IDS_5 }).checks[0].pass, true)
  for (const cases of bads.slice(1)) {
    const res = checkCases({ version: 1, ticket: ID, cases }, { acIds: AC_IDS_5 })
    assert.equal(findCheck(res, 'schema').pass, false, JSON.stringify(cases))
    assert.equal(res.pass, false)
  }
})

test('checkCases: schema 子规则独立——version≠1 → FAIL 且 detail 指名 version（0087 R-1 拆子断言）', () => {
  const res = checkCases({ ...validDoc(), version: 2 }, { acIds: AC_IDS_5, expectedTicket: ID })
  const schema = findCheck(res, 'schema')
  assert.equal(schema.pass, false)
  assert.equal(schema.detail.includes('version'), true, schema.detail)
})

test('checkCases: schema 子规则独立——requirement_hash 非字符串 → FAIL 且 detail 指名字段（0087 R-1 拆子断言）', () => {
  const res = checkCases({ ...validDoc(), requirement_hash: 42 }, { acIds: AC_IDS_5, expectedTicket: ID })
  const schema = findCheck(res, 'schema')
  assert.equal(schema.pass, false)
  assert.equal(schema.detail.includes('requirement_hash'), true, schema.detail)
})

test('checkCases: schema——ticket 与工单不符 → FAIL 且 detail 指名工单号（防护保留）', () => {
  const res = checkCases({ ...validDoc(), ticket: 'WI-OTHER-1' }, { acIds: AC_IDS_5, expectedTicket: ID })
  const schema = findCheck(res, 'schema')
  assert.equal(schema.pass, false)
  assert.equal(schema.detail.includes('WI-OTHER-1'), true, schema.detail)
})

test('checkCases: case_id_unique——重复 id → FAIL 且列出重复编号', () => {
  const doc = validDoc()
  doc.cases[1].id = doc.cases[0].id // TC-2 改名 TC-1
  const res = checkCases(doc, { acIds: AC_IDS_5 })
  assert.equal(findCheck(res, 'case_id_unique').pass, false)
  assert.equal(findCheck(res, 'case_id_unique').detail.includes('TC-1'), true)
})

test('checkCases: ac_coverage——5 AC 缺 1（AC1 fixture：缺 AC-5）→ FAIL 且 detail 指明缺失 AC', () => {
  const doc = validDoc({ covered: AC_IDS_5.slice(0, 4) }) // 只覆盖 AC-1..AC-4
  const res = checkCases(doc, { acIds: AC_IDS_5 })
  const cov = findCheck(res, 'ac_coverage')
  assert.equal(res.pass, false)
  assert.equal(cov.pass, false)
  assert.equal(cov.detail.includes('AC-5'), true, cov.detail)
})

test('checkCases: ac_coverage——AC 只有异常用例、缺正向 → FAIL 指明「无正向用例」', () => {
  const doc = validDoc()
  doc.cases[4].type = 'negative' // AC-5 只剩异常用例
  const res = checkCases(doc, { acIds: AC_IDS_5 })
  const cov = findCheck(res, 'ac_coverage')
  assert.equal(cov.pass, false)
  assert.equal(cov.detail.includes('AC-5'), true, cov.detail)
  assert.equal(cov.detail.includes('正向'), true, cov.detail)
})

test('checkCases: covers_ac_real——covers 引用不存在的 AC 编号（无出处）→ FAIL 列出用例与编号', () => {
  const doc = validDoc()
  doc.cases[0].covers = ['AC-1', 'AC-99']
  const res = checkCases(doc, { acIds: AC_IDS_5 })
  const real = findCheck(res, 'covers_ac_real')
  assert.equal(real.pass, false)
  assert.equal(real.detail.includes('AC-99'), true, real.detail)
})

test('checkCases: case_has_step_expected——步骤缺 expected（无出处）→ FAIL 指明用例与步骤号', () => {
  const doc = validDoc()
  doc.cases[2].steps.push({ step: 'S02', action: '不写期望的步骤' })
  const res = checkCases(doc, { acIds: AC_IDS_5 })
  const exp = findCheck(res, 'case_has_step_expected')
  assert.equal(exp.pass, false)
  assert.equal(exp.detail.includes('TC-3'), true, exp.detail)
  assert.equal(exp.detail.includes('S02'), true, exp.detail)
})

test('checkCases: manual_reason——kind=manual 缺 reason → FAIL；补 reason → PASS', () => {
  const doc = validDoc({ covered: AC_IDS_5.slice(0, 1) })
  doc.cases[0].automation = { kind: 'manual' }
  const bad = checkCases(doc, { acIds: AC_IDS_5 })
  assert.equal(findCheck(bad, 'manual_reason').pass, false)
  doc.cases[0].automation.reason = '需要真实浏览器会话，CI 无环境'
  const good = checkCases(doc, { acIds: AC_IDS_5 })
  assert.equal(findCheck(good, 'manual_reason').pass, true)
})

test('checkCases: 非 manual 的 automation 必须给 file 或 testName（否则 schema FAIL）', () => {
  const doc = validDoc({ covered: AC_IDS_5.slice(0, 1) })
  doc.cases[0].automation = { kind: 'unit' }
  assert.equal(findCheck(checkCases(doc, { acIds: AC_IDS_5 }), 'schema').pass, false)
  doc.cases[0].automation = { kind: 'unit', file: 'test/x.test.js', testName: 'x 走通' }
  assert.equal(findCheck(checkCases(doc, { acIds: AC_IDS_5 }), 'schema').pass, true)
})

test('checkCases: 无 AC 清单输入 → ac_coverage / covers_ac_real skipped 不误报（solo 无 PRD 兼容）', () => {
  const res = checkCases(validDoc())
  const cov = findCheck(res, 'ac_coverage')
  const real = findCheck(res, 'covers_ac_real')
  assert.equal(cov.skipped, true)
  assert.equal(real.skipped, true)
  assert.equal(res.pass, true)
})

test('extractAcIds: AC-1 / AC2 / AC 3 混写归一化为 AC-n 且保序去重', () => {
  assert.deepEqual(extractAcIds(PRD_5), AC_IDS_5)
  assert.deepEqual(extractAcIds('重复 AC-1 与 ac-2'), ['AC-1', 'AC-2'])
  assert.deepEqual(extractAcIds(''), [])
})

test('renderMatrix: 表头与现模板等价，行含 id / covers / 类型中文标签 / 步骤与期望', () => {
  const doc = validDoc({ covered: AC_IDS_5.slice(0, 2) })
  doc.cases[1].type = 'edge_case'
  doc.cases[1].steps = [step('S01', '提交超长标题'), step('S02', '查看列表', '标题截断')]
  const md = renderMatrix(doc)
  const lines = md.split('\n')
  assert.equal(lines[0], '| 用例 | 覆盖 AC | 类型 | 前置 | 步骤 | 期望结果 |')
  assert.equal(lines[1], '|---|---|---|---|---|---|')
  assert.equal(lines[2].includes('TC-1') && lines[2].includes('AC-1') && lines[2].includes('正向'), true, lines[2])
  assert.equal(lines[3].includes('TC-2') && lines[3].includes('边界'), true, lines[3])
  assert.equal(lines[3].includes('提交超长标题') && lines[3].includes('S02 标题截断'), true, lines[3])
})

test('testGate: 无 evidence/test/cases.json → skipped 不报错、不写 gate.json（AC4 docs-only 兼容）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-gate-'))
  try {
    const dir = join(ws, 'tickets', ID, 'evidence')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'prd.md'), PRD_5, 'utf8') // 有 PRD 但没有用例目录
    const res = await testGate(ws, ID)
    assert.equal(res.skipped, true)
    assert.equal(res.pass, true)
    assert.equal(existsSync(join(dir, 'test', 'gate.json')), false)
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

test('testGate: AC1 端到端——5 AC 缺 1 → gate.json FAIL 指明 AC-5；补全 → PASS', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-gate-'))
  try {
    const testDir = join(ws, 'tickets', ID, 'evidence', 'test')
    await mkdir(testDir, { recursive: true })
    await writeFile(join(ws, 'tickets', ID, 'evidence', 'prd.md'), PRD_5, 'utf8')
    await writeFile(join(testDir, 'cases.json'), JSON.stringify(validDoc({ covered: AC_IDS_5.slice(0, 4) }), null, 2), 'utf8')

    const bad = await testGate(ws, ID)
    assert.equal(bad.pass, false)
    assert.equal(findCheck(bad, 'ac_coverage').detail.includes('AC-5'), true)
    const spilled = JSON.parse(await readFile(join(testDir, 'gate.json'), 'utf8'))
    assert.equal(spilled.pass, false)
    assert.equal(findCheck(spilled, 'ac_coverage').detail.includes('AC-5'), true)

    await writeFile(join(testDir, 'cases.json'), JSON.stringify(validDoc(), null, 2), 'utf8')
    const good = await testGate(ws, ID)
    assert.equal(good.pass, true)
    assert.equal(JSON.parse(await readFile(join(testDir, 'gate.json'), 'utf8')).pass, true)
    assert.equal(good.gateJson, 'evidence/test/gate.json')
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

test('testGate: AC 清单回退 prd.md → TICKET.md；cases.json 坏 JSON → gate.json 记 schema FAIL 不抛', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-gate-'))
  try {
    // 无 prd.md：AC 从 TICKET.md 验收标准提取（AC-1..AC-2）
    const dir = join(ws, 'tickets', ID)
    await mkdir(join(dir, 'evidence', 'test'), { recursive: true })
    await writeFile(join(dir, 'TICKET.md'), '---\nid: X\n---\n1. AC-1：能用\n2. AC-2：能删\n', 'utf8')
    await writeFile(join(dir, 'evidence', 'test', 'cases.json'), '{broken', 'utf8')
    const res = await testGate(ws, ID)
    assert.equal(res.pass, false)
    assert.equal(findCheck(res, 'schema').pass, false)
    const spilled = JSON.parse(await readFile(join(dir, 'evidence', 'test', 'gate.json'), 'utf8'))
    assert.equal(spilled.pass, false)
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

/* ── WI-2026-0088：R-3 范围简写展开 + coveredByAc/casesOf 导出（0087 review 接口提示）── */

test('0088 R-3: extractAcIds 范围简写展开——AC1-AC5 不再只取首尾，而是全区间', () => {
  assert.deepEqual(extractAcIds('覆盖 AC1-AC5'), AC_IDS_5)
  assert.deepEqual(extractAcIds('AC-1~AC-3'), ['AC-1', 'AC-2', 'AC-3'])
  assert.deepEqual(extractAcIds('AC 1 到 AC 3'), ['AC-1', 'AC-2', 'AC-3'])
  assert.deepEqual(extractAcIds('AC1-5'), ['AC-1', 'AC-2', 'AC-3', 'AC-4', 'AC-5'])
})

test('0088 R-3: 换行/顿号分隔的 AC 列表不是区间（bullet「-」不得误判为区间符）', () => {
  assert.deepEqual(extractAcIds('- AC2\n- AC 3：说明'), ['AC-2', 'AC-3'])
  assert.deepEqual(extractAcIds('AC-1、AC-5'), ['AC-1', 'AC-5'])
})

test('0088 R-3: checkCases——范围简写 PRD 下缺中间 AC 的覆盖 → FAIL 指明 AC-3（防假 PASS）', () => {
  const doc = { version: 1, ticket: ID, cases: [mkCase('TC-1', ['AC-1']), mkCase('TC-5', ['AC-5'])] }
  const res = checkCases(doc, { acText: '覆盖 AC1-AC5' })
  const cov = findCheck(res, 'ac_coverage')
  assert.equal(cov.pass, false)
  assert.equal(cov.detail.includes('AC-3'), true, cov.detail)
  // 反向：补全中间用例后 covers_ac_real 不再误报未知 AC-3
  const full = { version: 1, ticket: ID, cases: AC_IDS_5.map((a) => mkCase(`TC-${a.slice(3)}`, [a])) }
  assert.equal(findCheck(checkCases(full, { acText: '覆盖 AC1-AC5' }), 'covers_ac_real').pass, true)
})

test('0088: coveredByAc/casesOf 导出——covered 归集与 checkCases 同源，供 test-ledger 消费', () => {
  const doc = validDoc({ covered: AC_IDS_5.slice(0, 2) })
  doc.cases[1].type = 'negative'
  const cov = coveredByAc(doc)
  assert.deepEqual(cov.get('AC-1'), { total: 1, positive: 1 })
  assert.deepEqual(cov.get('AC-2'), { total: 1, positive: 0 })
  assert.deepEqual(casesOf(doc).map((c) => c.id), ['TC-1', 'TC-2'])
})

/* ── WI-2026-0090（0087 R-2）：CLI --matrix 对缺失/坏 cases.json 友好提示 + exit 2 ── */

/** 子进程跑 CLI（err.code 为退出码；非数值异常码归 1）。 */
const runCli = (args, ws = '', id = ID) => new Promise((resolve) => {
  const cli = new URL('../lib/test-gate.js', import.meta.url)
  execFile(process.execPath, [cli.pathname, ws, id, ...args], (err, stdout, stderr) => {
    resolve({ code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0, stdout, stderr })
  })
})

test('0087 R-2: CLI --matrix——cases.json 缺失 → 友好提示 + exit 2（不再裸抛堆栈）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-gate-cli-'))
  try {
    const r = await runCli(['--matrix'], ws)
    assert.equal(r.code, 2, `exit code: ${r.code}`)
    assert.match(r.stderr, /--matrix/)
    assert.match(r.stderr, /cases\.json/)
    assert.doesNotMatch(r.stderr, /\n\s+at /, '无未捕获堆栈')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0087 R-2: CLI --matrix——坏 JSON → 友好提示 + exit 2；好 JSON 正常渲染（对照）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-gate-cli-'))
  try {
    const testDir = join(ws, 'tickets', ID, 'evidence', 'test')
    await mkdir(testDir, { recursive: true })
    await writeFile(join(testDir, 'cases.json'), '{broken', 'utf8')
    const bad = await runCli(['--matrix'], ws)
    assert.equal(bad.code, 2, `exit code: ${bad.code}`)
    assert.match(bad.stderr, /cases\.json/)
    assert.doesNotMatch(bad.stderr, /\n\s+at /, '无未捕获堆栈')
    await writeFile(join(testDir, 'cases.json'), JSON.stringify(validDoc({ covered: AC_IDS_5.slice(0, 2) })), 'utf8')
    const ok = await runCli(['--matrix'], ws)
    assert.equal(ok.code, 0)
    assert.match(ok.stdout, /\| 用例 \| 覆盖 AC \|/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})
