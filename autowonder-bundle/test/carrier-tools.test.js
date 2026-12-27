/**
 * WI-2026-0051 — 载体工具侧三件（0022 spike 遗留差集，逐件最小实现+用例）：
 * 1. resolveRuleGap routed_to：核销 rule-gap 时可选带分流去向（routedTo/note），条目可机读；
 *    不传 → 不写新键（pre-0051 条目逐字节不变）。
 * 2. 规模校验按载体选口径：mode.carrier.sizeBasis（bytes | lines）——initTicket 硬校验 +
 *    返回 out.sizeBasis；mode-store.validateMode 同码硬校验；carrierSizeBasis 纯读函数。
 *    （0022 实测缝隙：文档类产物按行数谈，公约 §7 evidence ≤5KB 字节尺不适用。）
 * 3. squad stepHints：squads yaml 每步一句话语义提示（与 steps 按序一一对应）→ loadSquads
 *    解析、transition 返回 nextHint 带给下一棒。
 * Run: node --test test/carrier-tools.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { initTicket, transition, loadSquads, resolveRuleGap, recordRuleGaps, carrierSizeBasis, SIZE_BASES } from '../lib/ticket-store.js'
import { validateMode, DEFAULT_MODES } from '../lib/mode-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

const RULE = '产品式沟通无扩展合同'
let DEMO_REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); DEMO_REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

const tmpWs = async () => mkdtemp(join(tmpdir(), 'aw-0051-'))

/* ── 1. resolveRuleGap routed_to ── */

test('resolveRuleGap 带 routedTo/note：命中条目写 routed_to+note，其余保持 open（可机读分流去向）', async () => {
  const ws = await tmpWs()
  try {
    await recordRuleGaps(ws, 'WI-2099-0001', [{ rule: RULE, source: '公约' }, { rule: '第二条缝', source: '技能' }])
    const n = await resolveRuleGap(ws, 'WI-2099-0001', RULE, { routedTo: 'WI-2026-0099', note: '并入 0099 载体票' })
    assert.equal(n, 1)
    const gaps = JSON.parse(await readFile(join(ws, 'tickets', '_lessons', 'rule-gaps.json'), 'utf8')).gaps
    assert.equal(gaps.length, 2)
    assert.equal(gaps[0].status, 'routed')
    assert.equal(gaps[0].routed_to, 'WI-2026-0099', '分流去向可机读')
    assert.equal(gaps[0].note, '并入 0099 载体票')
    assert.equal(gaps[1].status, 'open', '未命中条目不动')
    assert.equal('routed_to' in gaps[1], false, 'open 条目不带新键')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('resolveRuleGap 不传 opts：旧路径，条目键集合不变（pre-0051 逐字节回归）', async () => {
  const ws = await tmpWs()
  try {
    await recordRuleGaps(ws, 'WI-2099-0002', [{ rule: RULE, source: '公约' }])
    const n = await resolveRuleGap(ws, 'WI-2099-0002', RULE)
    assert.equal(n, 1)
    const g = JSON.parse(await readFile(join(ws, 'tickets', '_lessons', 'rule-gaps.json'), 'utf8')).gaps[0]
    assert.deepEqual(Object.keys(g).sort(), ['at', 'rule', 'source', 'status', 'ticket'], '无 routed_to/note 新键')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('resolveRuleGap：routedTo 截断 ≤120；rule 省略时同票条目全核销且都带去向', async () => {
  const ws = await tmpWs()
  try {
    await recordRuleGaps(ws, 'WI-2099-0003', [{ rule: 'r1', source: '公约' }, { rule: 'r2', source: '公约' }])
    const n = await resolveRuleGap(ws, 'WI-2099-0003', undefined, { routedTo: 'x'.repeat(200) })
    assert.equal(n, 2)
    const gaps = JSON.parse(await readFile(join(ws, 'tickets', '_lessons', 'rule-gaps.json'), 'utf8')).gaps
    for (const g of gaps) { assert.equal(g.status, 'routed'); assert.equal(g.routed_to.length, 120) }
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── 2. 规模校验按载体选口径 ── */

test('carrierSizeBasis：lines/bytes 合法、非法/未声明/坏 carrier → null（it 缺省 bytes 由 initTicket 补）', () => {
  assert.equal(carrierSizeBasis(DEFAULT_MODES.it), null, '缺省种子 it 未声明 sizeBasis')
  assert.equal(carrierSizeBasis({ carrier: { type: 'ticket', sizeBasis: 'lines' } }), 'lines')
  assert.equal(carrierSizeBasis({ carrier: { sizeBasis: 'bytes' } }), 'bytes')
  assert.equal(carrierSizeBasis({ carrier: { sizeBasis: 'rows' } }), null, '未知值 → null')
  assert.equal(carrierSizeBasis({ carrier: 'ticket' }), null)
  assert.equal(carrierSizeBasis({}), null)
  assert.equal(carrierSizeBasis(null), null)
  assert.deepEqual(SIZE_BASES, ['bytes', 'lines'])
})

const MODES_LINES = [{ ...DEFAULT_MODES.it, id: 'docflow', builtin: false, squads: ['solo'], carrier: { type: 'document', note: 'ADR 类文档产物', sizeBasis: 'lines' } }]

test('initTicket 按载体选口径：文档载体 out.sizeBasis=lines；it 缺省 bytes', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(null)
    const rDoc = await initTicket(ws, squads, { id: 'WI-2099-0011', title: '决策票', squad: 'solo', repo: DEMO_REPO, mode: 'docflow' }, MODES_LINES)
    assert.equal(rDoc.sizeBasis, 'lines', '文档载体按行数谈规模')
    const rIt = await initTicket(ws, squads, { id: 'WI-2099-0012', title: '代码票', squad: 'solo', repo: DEMO_REPO }, [DEFAULT_MODES.it])
    assert.equal(rIt.sizeBasis, 'bytes', 'ticket 载体缺省字节尺')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('initTicket：carrier.sizeBasis 非法 → ERR_BAD_SIZE_BASIS 硬错；不传 modes → 无口径键（旧调用不变）', async () => {
  const ws = await tmpWs()
  try {
    const squads = await loadSquads(null)
    const bad = [{ ...MODES_LINES[0], carrier: { type: 'document', sizeBasis: 'rows' } }]
    await assert.rejects(
      () => initTicket(ws, squads, { id: 'WI-2099-0013', title: 'x', squad: 'solo', repo: DEMO_REPO, mode: 'docflow' }, bad),
      /ERR_BAD_SIZE_BASIS/,
    )
    const legacy = await initTicket(ws, squads, { id: 'WI-2099-0014', title: '旧调用', squad: 'solo', repo: DEMO_REPO })
    assert.equal(legacy.sizeBasis, undefined, '无 modes 注入 → 不写口径键')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('mode-store validateMode：sizeBasis 非法 → ERR_BAD_SIZE_BASIS（与 initTicket 同码）；lines 合法保留', async () => {
  const ws = await tmpWs()
  const squads = await loadSquads(null)
  try {
    const base = { id: 'docmode', name: '文档模式', dispatcher: 'aw-dispatcher', roles: ['aw-pm'], squads: ['solo'], carrier: { type: 'document' } }
    await assert.rejects(
      () => validateMode(ws, { ...base, carrier: { type: 'document', sizeBasis: 'chars' } }, { squads, profileExists: () => true }),
      /ERR_BAD_SIZE_BASIS/,
    )
    const ok = await validateMode(ws, { ...base, carrier: { type: 'document', sizeBasis: 'lines' } }, { squads, profileExists: () => true })
    assert.equal(ok.mode.carrier.sizeBasis, 'lines', '合法口径原样落盘')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── 3. squad stepHints ── */

const HINT_YAML = [
  '# 测试小队',
  'steps:',
  '  - implement',
  '  - testing',
  '  - releasing',
  'roles:',
  '  - dev',
  'stepHints:',
  '  - 写最小实现和用例',
  '  - 跑全量测试核绿灯',
  '  - 归档提交，交代下一棒',
].join('\n')

test('loadSquads 解析 stepHints：按序映射 steps，多余条目丢弃', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aw-squads-'))
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'hinted.yaml'), HINT_YAML + '\n  - 多余的一条会被丢弃\n', 'utf8')
    await writeFile(join(dir, 'plain.yaml'), 'steps:\n  - implement\n  - testing\nroles:\n  - dev\n', 'utf8')
    const squads = await loadSquads(dir)
    assert.deepEqual(squads.hinted.stepHints, ['写最小实现和用例', '跑全量测试核绿灯', '归档提交，交代下一棒'], '按序对应，多余丢弃')
    assert.equal('stepHints' in squads.plain, false, '无 stepHints → 无键（旧条目形状不变）')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('真实载体 squads/decision.yaml：stepHints 四条按序锁定（0022 载体的语义缝文案）', async () => {
  const repoSquads = join(import.meta.dirname, '..', '..', 'squads')
  const squads = await loadSquads(repoSquads)
  assert.deepEqual(squads.decision.steps, ['clarifying', 'design+plan', 'reviewing', 'releasing'])
  assert.equal(squads.decision.stepHints.length, 4)
  assert.match(squads.decision.stepHints[0], /澄清/)
  assert.match(squads.decision.stepHints[3], /归档/)
})

test('transition 返回 nextHint：目标步骤的提示随返回带出；无 hints 的小队 → 键省略', async () => {
  const ws = await tmpWs()
  const squadsDir = join(ws, 'squads')
  try {
    await mkdir(squadsDir, { recursive: true })
    await writeFile(join(squadsDir, 'hinted.yaml'), HINT_YAML, 'utf8')
    const squads = await loadSquads(squadsDir)
    await initTicket(ws, squads, { id: 'WI-2099-0021', title: '提示票', squad: 'hinted', repo: DEMO_REPO })
    const t1 = await transition(ws, { id: 'WI-2099-0021', status: 'implementing', step: 'implement', assignee: 'dev', summary: '开工' })
    assert.equal(t1.nextHint, '写最小实现和用例')
    const t2 = await transition(ws, { id: 'WI-2099-0021', status: 'testing', step: 'testing', assignee: 'qa', summary: '测试' })
    assert.equal(t2.nextHint, '跑全量测试核绿灯', '推进到下一步提示跟着换')
    await initTicket(ws, squads, { id: 'WI-2099-0022', title: '无提示票', squad: 'standard', repo: DEMO_REPO })
    const t3 = await transition(ws, { id: 'WI-2099-0022', status: 'planning', step: 'design+plan', assignee: 'architect', summary: '设计' })
    assert.equal(t3.nextHint, undefined, '内置小队无 hints → 不写键')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
