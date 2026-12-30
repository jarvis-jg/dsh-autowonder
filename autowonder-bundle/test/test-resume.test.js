/**
 * WI-2026-0121 — ticket_resume 轻量恢复摘要（只读）。
 *
 * 断点续跑：换会话恢复原本要读 15KB HANDOFF；ticket_resume 输出 ≤1KB 结构化摘要五要素：
 * ① status/step/assignee ②末两棒 handoff（who/verdict/ev）③未决编号（open + blocking）④测试命令与
 * 最近一轮数字（test-report 摘读，缺失时 HANDOFF 回退）⑤剩余 AC/未完成项；末尾附一行「建议下一步」。
 * done 票走 ended 式样防误报（zcode resume-check 先例）。全程只读：全树快照字节级不变（零写回）。
 *
 * Run: node --test test/test-resume.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { ticketResume } from '../lib/ticketResume.js'

const bytes = (v) => Buffer.byteLength(JSON.stringify(v, null, 1))

async function tmpWs(prefix = 'aw-resume-') {
  const ws = await mkdtemp(join(tmpdir(), prefix))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  return ws
}

/** 手写工单目录（不经 initTicket——resume 只读任意结构合法的票）；返回工单目录路径。 */
async function mkTicket(ws, id, { fm = {}, body = 'b', handoff = '', registry = null, testReport = null } = {}) {
  const dir = join(ws, 'tickets', id)
  await mkdir(dir, { recursive: true })
  const head = Object.entries({ id, type: 'task', squad: 'dev-review', size: 'S', status: 'testing', assignee: 'qa', step: 'testing', priority: 'P3', ...fm })
    .map(([k, v]) => `${k}: ${v}`).join('\n')
  await writeFile(join(dir, 'TICKET.md'), `---\n${head}\n---\n\n${body}\n`)
  if (handoff) await writeFile(join(dir, 'HANDOFF.md'), handoff)
  if (registry) await writeFile(join(dir, 'registry.json'), `${JSON.stringify(registry, null, 2)}\n`)
  if (testReport) {
    await mkdir(join(dir, 'evidence'), { recursive: true })
    await writeFile(join(dir, 'evidence', 'test-report.md'), testReport)
  }
  return dir
}

/** 递归快照：相对路径 → size:mtimeMs。resume 只读 ⇒ 调用前后逐文件字节级不变。 */
async function snapshot(ws, dir = ws, out = {}) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) await snapshot(ws, p, out)
    else { const s = await stat(p); out[p.slice(ws.length)] = `${s.size}:${s.mtimeMs}` }
  }
  return out
}

const HANDOFF_3 = [
  '# 交接账本 — WI-2099-0501', '',
  '## 1. dev · implement · 2026-12-30T19:00', '',
  '- **结论**：DONE', '- **版本**：aw/x：aaa..bbb；546/546×2', '- **证据**：evidence/code-delivery.md',
  '- **登记**：D-1', '- **核销**：无', '- **给下一棒**：评审。', '',
  '## 2. reviewer · reviewing · 2026-12-30T19:30', '',
  '- **结论**：PASS', '- **证据**：evidence/review.md', '- **登记**：无', '- **核销**：无', '',
  '## 3. qa · testing · 2026-12-30T20:00', '',
  '- **结论**：RUNNING',
  `- **证据**：evidence/test-report.md：${'很长的证据引用'.repeat(40)}`,
  '- **登记**：D-2', '- **核销**：无', '',
].join('\n')

const BODY_3AC = ['## 验收标准', '',
  '1. AC1：等号测非默认路径且语义不变；', '2. AC2：落点 B 在场（grep 0→1）；', '3. AC3：全量两轮绿。'].join('\n')

const REG_5 = [
  { id: 'D-1', prefix: 'D', n: 1, desc: 'dev 交 QA', severity: 'info', status: 'open' },
  { id: 'R-1', prefix: 'R', n: 1, desc: '评审问题', severity: 'major', status: 'open' },
  { id: 'R-2', prefix: 'R', n: 2, desc: '轻微', severity: 'minor', status: 'open' },
  { id: 'A-1', prefix: 'A', n: 1, desc: '假设', severity: 'info', kind: 'assumption', status: 'open' },
  { id: 'D-2', prefix: 'D', n: 2, desc: '已核销', severity: 'info', status: 'closed' },
]

const REPORT_AC1PASS = [
  '# test-report.md — WI-2099-0501 测试', '', '**测试结论：PASS**', '',
  '| 2 | 全量两轮 `npm test`（bundle） | ✅ | 560/560 ×2，exit 0 |',
  '| 3 | AC1 实跑核验 | ✅ | AC1 摘要五要素齐 |', '', '遗留：AC2 待实跑。', '',
].join('\n')

test('0121-① 五要素齐：①状态 ②末两棒 ③未决编号 ④测试命令与数字 ⑤剩余 AC，且 ≤1KB', async () => {
  const ws = await tmpWs()
  try {
    const id = 'WI-2099-0501'
    await mkTicket(ws, id, { body: BODY_3AC, handoff: HANDOFF_3, registry: REG_5, testReport: REPORT_AC1PASS })
    const r = await ticketResume(ws, id)
    // ① 状态三件
    assert.equal(r.ended, false)
    assert.deepEqual([r.status, r.step, r.assignee], ['testing', 'testing', 'qa'])
    // ② 末两棒（只取最后两节：dev/reviewer 不出现，qa 在末位）
    assert.equal(r.handoffs.length, 2)
    assert.match(r.handoffs[0].who, /^reviewer·reviewing·/)
    assert.equal(r.handoffs[0].verdict, 'PASS')
    assert.equal(r.handoffs[1].who.split('·')[0], 'qa')
    assert.equal(r.handoffs[1].verdict, 'RUNNING')
    assert.ok(r.handoffs[1].ev.startsWith('evidence/test-report.md'), '证据引用截断保头部')
    assert.ok(r.handoffs[1].ev.length < 120, '长证据被截断（预算内）')
    // ③ 未决编号：registry 顺序，closed 不入列；blocking 按 isBlocking（minor R 不阻塞）
    assert.deepEqual(r.open, ['D-1', 'R-1', 'R-2', 'A-1'])
    assert.deepEqual(r.blocking, ['R-1'])
    // ④ 测试命令与最近数字（test-report 摘读）
    assert.equal(r.test.cmd, 'npm test')
    assert.match(r.test.last, /560\/560/)
    // ⑤ 剩余 AC：test-report 已过 AC1 剔除，AC2/AC3 在列
    assert.ok(r.remaining.some((s) => s.startsWith('AC2：')))
    assert.ok(r.remaining.some((s) => s.startsWith('AC3：')))
    assert.ok(!r.remaining.some((s) => s.startsWith('AC1：')), '已核验 AC 不进 remaining')
    // 建议下一步一行
    assert.match(r.next, /^建议下一步：/)
    // ≤1KB（与 DSH 渲染同式：JSON.stringify(v, null, 1)）
    assert.ok(bytes(r) <= 1024, `摘要 ≤1KB，实测 ${bytes(r)}B`)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0121-② 全程只读：调用前后工单目录字节级不变（零写回）', async () => {
  const ws = await tmpWs()
  try {
    const id = 'WI-2099-0502'
    await mkTicket(ws, id, { body: BODY_3AC, handoff: HANDOFF_3, registry: REG_5, testReport: REPORT_AC1PASS })
    const before = await snapshot(ws)
    await ticketResume(ws, id)
    assert.deepEqual(await snapshot(ws), before, '零写回：TICKET/HANDOFF/registry/证据全树不变')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0121-③ done 票 ended 式样防误报', async () => {
  const ws = await tmpWs()
  try {
    const id = 'WI-2099-0503'
    await mkTicket(ws, id, { fm: { status: 'done', step: 'close', assignee: 'dispatcher' }, body: BODY_3AC, handoff: HANDOFF_3, registry: REG_5 })
    const r = await ticketResume(ws, id)
    assert.equal(r.ended, true)
    assert.match(r.endedNote, /done/)
    assert.deepEqual(r.remaining, [], '已收口票无剩余 AC')
    assert.match(r.next, /无需续跑/)
    assert.ok(bytes(r) <= 1024)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0121-④ 异常与缺省路径：未知票/非法 id/无 HANDOFF/无 registry/无 test-report', async () => {
  const ws = await tmpWs()
  try {
    const id = 'WI-2099-0504'
    await mkTicket(ws, id, { handoff: '', registry: null }) // 无 HANDOFF.md、无 registry.json、无验收标准节
    await assert.rejects(() => ticketResume(ws, 'WI-2099-0999'), /ERR_UNKNOWN_TICKET/)
    await assert.rejects(() => ticketResume(ws, 'not-a-ticket'), /ERR_BAD_TICKET_ID/)
    const r = await ticketResume(ws, id)
    assert.deepEqual(r.handoffs, [])
    assert.deepEqual(r.open, [])
    assert.deepEqual(r.blocking, [])
    assert.equal(r.test.last, null, '无 test-report 且 HANDOFF 无数字 → last=null 不编造')
    assert.equal(r.test.cmd, 'npm test', '命令回退 bundle 约定默认（ticket_verify 同款）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0121-⑥ cmd 只认命令形态（R-2）：证据引用串含 test 不误摘；命中才取，链上未命中走缺省 npm test', async () => {
  const ws = await tmpWs()
  try {
    // 0116 误摘样本形态：反引号证据引用串含 "test" 但非命令
    const cite = '`tickets/WI-2099-0506/evidence/test-report.md：sdlc-pipeline/SKILL.md=14277；该文件不符合命令形态`'
    // (a) HANDOFF 只有证据引用式反引号 → 不得误摘，走缺省
    await mkTicket(ws, 'WI-2099-0506', { handoff: `# 交接账本\n\n## 1. qa · testing · 2026-12-30T19:00\n\n- **结论**：RUNNING\n- **证据**：${cite}\n` })
    const a = await ticketResume(ws, 'WI-2099-0506')
    assert.equal(a.test.cmd, 'npm test', '证据引用串含 test ≠ 命令形态，不误摘')
    // (b) HANDOFF 既有引用又有命令形态 → 只取命令
    await mkTicket(ws, 'WI-2099-0507', { handoff: `# 交接账本\n\n## 1. dev · implement · 2026-12-30T19:00\n\n- **结论**：DONE\n- **证据**：${cite}\n- **版本**：\`npm test\`（bundle）→ 23/23\n` })
    const b = await ticketResume(ws, 'WI-2099-0507')
    assert.equal(b.test.cmd, 'npm test', '命令形态命中才取')
    // (c) 链序不变：test-report 命令形态优先于 HANDOFF
    await mkTicket(ws, 'WI-2099-0508', {
      handoff: `# 交接账本\n\n## 1. dev · implement · 2026-12-30T19:00\n\n- **结论**：DONE\n- **证据**：${cite}\n`,
      testReport: '# test-report\n\nscoped 复跑 `node --test test/test-resume.test.js` 5/5 绿。\n',
    })
    const c = await ticketResume(ws, 'WI-2099-0508')
    assert.equal(c.test.cmd, 'node --test test/test-resume.test.js', '报告链优先摘命令形态')
    // (d) 报告无命中但 HANDOFF 有 → 走 HANDOFF；两端都无 → 缺省
    await mkTicket(ws, 'WI-2099-0510', { handoff: `# 交接账本\n\n## 1. dev · implement · 2026-12-30T19:00\n\n- **结论**：DONE\n- **版本**：\`pnpm test\` 12/12\n` })
    const d = await ticketResume(ws, 'WI-2099-0510')
    assert.equal(d.test.cmd, 'pnpm test', 'HANDOFF 链回退仍认命令形态')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0121-⑦ 上限票形 fixture（R-1/P-1）：合成 60AC 票直调 ≤1024B，remaining 档位封顶 +N more（五要素不丢）', async () => {
  const ws = await tmpWs()
  try {
    const id = 'WI-2099-0509'
    const fat60 = ['## 验收标准', '',
      ...Array.from({ length: 60 }, (_, i) => `${i + 1}. AC${i + 1}：${'很长的验收描述'.repeat(6)}；`)].join('\n')
    await mkTicket(ws, id, { body: fat60, handoff: HANDOFF_3, registry: REG_5, testReport: REPORT_AC1PASS })
    const before = await snapshot(ws)
    const r = await ticketResume(ws, id)
    const b = bytes(r)
    assert.ok(b <= 1024, `60AC 上限票形 ≤1024B（工具契约无条件），实测 ${b}B`)
    assert.ok(r.remaining.length < 60, `remaining 数量封顶（实测 ${r.remaining.length} 项）`)
    assert.ok(r.remaining.some((s) => /^\+\d+ more$/.test(s)), '超出档位的条目合并 +N more，不静默丢')
    // 五要素不丢
    assert.equal(r.handoffs.length, 2, '末两棒仍在')
    assert.equal(r.status, 'testing')
    assert.deepEqual(r.blocking, ['R-1'])
    assert.match(r.next, /^建议下一步：/)
    // 与 R-2 交互：报告里的命令形态仍被摘到
    assert.equal(r.test.cmd, 'npm test')
    // 只读不回归
    assert.deepEqual(await snapshot(ws), before, '零写回')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0121-⑤ 硬帽：超重票（长证据/12 未决/长 AC/超长 next）仍 ≤1KB 且五要素不丢', async () => {
  const ws = await tmpWs()
  try {
    const id = 'WI-2099-0505'
    const fatBody = ['## 验收标准', '',
      ...[1, 2, 3, 4, 5, 6].map((n) => `${n}. AC${n}：${'很长的验收描述'.repeat(6)}；`)].join('\n')
    const fatReg = Array.from({ length: 12 }, (_, i) => ({ id: `D-${i + 1}`, prefix: 'D', n: i + 1, desc: 'x', severity: 'info', status: 'open' }))
    await mkTicket(ws, id, { body: fatBody, handoff: HANDOFF_3, registry: fatReg })
    const r = await ticketResume(ws, id)
    assert.ok(bytes(r) <= 1024, `硬帽生效，实测 ${bytes(r)}B`)
    assert.equal(r.handoffs.length, 2, '五要素不丢：末两棒仍在')
    assert.equal(r.status, 'testing')
    assert.ok(r.open.length >= 4, '未决编号仍可见（截断留 +N）')
    assert.ok(r.remaining.length > 0, '剩余 AC 仍在')
    assert.match(r.next, /^建议下一步：/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})
