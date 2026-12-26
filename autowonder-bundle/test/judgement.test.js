/**
 * WI-2026-0025 — 需求特性判定表落地：
 *   ① initTicket args.judgement（A 模板 markdown 字符串）→ TICKET.md「## 需求特性判定」节，
 *      位置在「## 现状确认」之前；五行表头（①产物/②确定性/③变更面/④风险/⑤时效）由用例
 *      逐行锁定——判定表五行缺一 → 用例红（突变敏感性来源）。
 *   ② initTicket reset args.reason → LOG 重置行含「错在①~⑤：<reason>」；无 reason 行为不变。
 *   ③ reset 后判定表节去留：以实现为准（body 原样保留 → 节保留），本文件即记录该契约。
 * Run: node --test test/judgement.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { initTicket, loadSquads, readTicket } from '../lib/ticket-store.js'
import { makeRepo } from '../test-support/git-fixture.js'

// A 模板实例（living 示例 = tickets/WI-2026-0025/TICKET.md body 同款：五行表 + 判定结论 + 置信）
const JUDGEMENT = [
  '| 维度 | 判定 | 依据 |',
  '|---|---|---|',
  '| ① 产物 | 代码+技能文档 | initTicket 参数 + SKILL 纪律段 |',
  '| ② 确定性 | 高——模板已定稿（用户已拍板） | 判定表形状/推翻约定均明确 |',
  '| ③ 变更面 | 小（ticket-store 两函数 + SKILL 快照） | 无 schema 变化 |',
  '| ④ 风险 | 低 | 纯增量参数，不传零影响 |',
  '| ⑤ 时效 | 无 | 用户当面要求落地 |',
  '',
  '判定结论：squad=solo / size=S / priority=P1 / type=feature',
  '置信：高',
].join('\n')
const FIVE_ROWS = ['① 产物', '② 确定性', '③ 变更面', '④ 风险', '⑤ 时效']

let WS
let REPO
before(async () => {
  WS = await mkdtemp(join(tmpdir(), 'aw-judge-'))
  REPO = (await makeRepo(WS)).root
})
after(async () => { await rm(WS, { recursive: true, force: true }) })

const LOG = async (ws, id) => readFile(join((await readTicket(ws, id)).dir, 'LOG.md'), 'utf8')

test('judgement 传入 → 「## 需求特性判定」节存在、五行表头齐、排在「## 现状确认」之前', async () => {
  const squads = await loadSquads(null)
  const r = await initTicket(WS, squads, {
    id: 'WI-2099-1001', title: '判定表节', squad: 'solo', repo: REPO,
    body: '# 判定表节\n\n## 背景\n示例\n',
    judgement: JUDGEMENT,
    currentState: 'absent',
  })
  assert.equal(r.action, 'created')
  const t = await readTicket(WS, 'WI-2099-1001')
  assert.match(t.body, /## 需求特性判定/, '节存在')
  for (const row of FIVE_ROWS) assert.ok(t.body.includes(row), `五行表头缺一：${row}`)
  assert.match(t.body, /判定结论：squad=solo \/ size=S \/ priority=P1 \/ type=feature/, '判定结论随模板落盘')
  assert.match(t.body, /置信：高/, '置信随模板落盘')
  const idxJ = t.body.indexOf('## 需求特性判定')
  const idxC = t.body.indexOf('## 现状确认')
  assert.ok(idxJ >= 0 && idxC > idxJ, `判定表应先于现状确认（判定 ${idxJ} < 现状 ${idxC}）`)
})

test('judgement 不传 → 无「## 需求特性判定」节（向后兼容），现状确认照常写', async () => {
  const squads = await loadSquads(null)
  await initTicket(WS, squads, {
    id: 'WI-2099-1002', title: '无判定表', squad: 'solo', repo: REPO,
    body: '# 无判定表\n', currentState: 'partial',
  })
  const t = await readTicket(WS, 'WI-2099-1002')
  assert.ok(!t.body.includes('## 需求特性判定'), '不传不得写节')
  assert.match(t.body, /## 现状确认/, '既有 extra 手法不受影响')
})

test('body 已手写判定节 + 再传 judgement → 不重复写节（同款防重手法）', async () => {
  const squads = await loadSquads(null)
  await initTicket(WS, squads, {
    id: 'WI-2099-1003', title: '手写判定', squad: 'solo', repo: REPO,
    body: '# 手写判定\n\n## 需求特性判定\n\n（调度员手写的表）\n',
    judgement: JUDGEMENT,
  })
  const t = await readTicket(WS, 'WI-2099-1003')
  assert.equal(t.body.split('## 需求特性判定').length - 1, 1, '该节只出现一次')
})

test('reset 带 reason → LOG 重置行含「错在①~⑤：<reason>」', async () => {
  const squads = await loadSquads(null)
  await initTicket(WS, squads, { id: 'WI-2099-1004', title: '重跑', squad: 'solo', repo: REPO, body: 'b' })
  await initTicket(WS, squads, { id: 'WI-2099-1004', reset: true, reason: '②确定性判高了：验收标准没写完就开票' })
  const log = await LOG(WS, 'WI-2099-1004')
  assert.match(log, /重置重跑/)
  assert.match(log, /错在①~⑤：②确定性判高了：验收标准没写完就开票/, '重置行必须按维度归因')
  assert.match(log, /evidence 已归档到 _stale\/，frontmatter 回到 intake/, '原有重置行内容保留')
})

test('reset 不带 reason → 重置行与既有格式逐字一致（行为不变）', async () => {
  const squads = await loadSquads(null)
  await initTicket(WS, squads, { id: 'WI-2099-1005', title: '普通重跑', squad: 'solo', repo: REPO, body: 'b' })
  await initTicket(WS, squads, { id: 'WI-2099-1005', reset: true })
  const log = await LOG(WS, 'WI-2099-1005')
  assert.ok(!log.includes('错在①~⑤'), '无 reason 不得出现归因格式')
  const row = log.split('\n').find((l) => l.includes('重置重跑'))
  assert.ok(row, '重置行存在')
  assert.equal(
    row.replace(/^\| [^|]+ \| /, '| <ts> | '),
    '| <ts> | dispatcher | 重置重跑 | evidence 已归档到 _stale/，frontmatter 回到 intake |',
    '无 reason 时重置行逐字不变',
  )
})

test('reset 后判定表节保留（实现为准：body 原样保留 → 节保留，五行仍齐）', async () => {
  const squads = await loadSquads(null)
  await initTicket(WS, squads, {
    id: 'WI-2099-1006', title: '保留节', squad: 'solo', repo: REPO, body: '# 保留节\n', judgement: JUDGEMENT,
  })
  await initTicket(WS, squads, { id: 'WI-2099-1006', reset: true, reason: '③变更面估小了' })
  const t = await readTicket(WS, 'WI-2099-1006')
  assert.equal(t.fm.status, 'intake', 'reset 生效（frontmatter 回 intake）')
  assert.match(t.body, /## 需求特性判定/, 'body 原样保留 → 判定节保留')
  for (const row of FIVE_ROWS) assert.ok(t.body.includes(row), `保留的判定节五行仍齐：${row}`)
})
