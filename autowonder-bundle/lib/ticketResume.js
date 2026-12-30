/**
 * WI-2026-0121 — ticket_resume 轻量恢复摘要（只读）。
 *
 * 断点续跑轻量面：换会话恢复原本要读 15KB HANDOFF——这里从 TICKET frontmatter / HANDOFF /
 * registry（外加 evidence/test-report.md 摘读④）拼出 ≤1KB 结构化摘要五要素，末尾附一行
 * 「建议下一步」（M-18 派生提示的轻量版，不重复其全部）。全程零写回：readTicket + 至多一次
 * test-report readFile，不新造状态；done/cancelled 票走 ended 式样防误报（zcode resume-check 先例）。
 * AC「已核验」判定只看 test-report 行内 `AC-n` 与 `✅/通过` 同行共现——无 test-report 一律视为待验。
 * 尺寸硬帽：按 UTF-8 字节渐进截断（渲染式与 DSH 工具层一致：JSON.stringify(v, null, 1)），
 * 超重票逐级收缩证据/要点/编号清单（remaining 数量随档位封顶，超限合并 +N more），
 * 五要素永不丢（handoffs 恒 2、remaining 只缩写不清空）。
 */
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { readTicket, isBlocking } from './ticket-store.js'

const NUM = /(\d+\s*\/\s*\d+(?:\s*[×x]\s*\d+)?)/g

/** UTF-8 字节感知截断（省略号 3B 计入预算；回退到字符边界，不留半个多字节字符）。 */
function cutB(s, n) {
  s = String(s ?? '')
  if (Buffer.byteLength(s) <= n) return s
  let end = n - 3
  const buf = Buffer.from(s)
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end -= 1
  return buf.subarray(0, end).toString('utf8') + '…'
}

/** HANDOFF.md 末两节：`## role · step · ts` 头 + `- **结论/证据**：…` 行。 */
function lastHandoffs(text, evBytes) {
  const t = String(text || '')
  const marks = [...t.matchAll(/^## (.+)$/gm)]
  return marks.slice(-2).map((m, i) => {
    const body = t.slice(m.index + m[0].length, i + 1 < marks.length && marks[i + 1].index > m.index ? marks[i + 1].index : t.length)
    const [role = '—', step = '—', ts = ''] = m[1].replace(/^\d+\.\s*/, '').split('·').map((s) => s.trim())
    const who = cutB([role, step, ts.slice(5, 16)].filter(Boolean).join('·'), 44)
    return {
      who,
      verdict: cutB((body.match(/\*\*结论\*\*[：:]\s*(\S+)/) || [])[1] || '—', 20),
      ev: cutB((body.match(/\*\*证据\*\*[：:]\s*(.+)/) || [])[1] || '—', evBytes),
    }
  })
}

/** 正文 `## 验收…` 节的 AC 条目（`1. AC1：描述` / `- AC1：描述`）。 */
function acsOf(body) {
  const m = String(body || '').match(/^## [^\n]*验收[^\n]*$/m)
  if (!m) return []
  const rest = String(body).slice(m.index + m[0].length)
  const end = rest.search(/^## /m)
  const sec = end >= 0 ? rest.slice(0, end) : rest
  const out = []
  for (const line of sec.split('\n')) {
    const a = line.match(/^\s*(?:\d+[.、)]\s*|[-*]\s*)?(AC[-\d]+)\s*[：:]\s*(.+)$/)
    if (a) out.push({ id: a[1].toUpperCase(), gist: a[2].trim() })
  }
  return out
}

/** 命令形态：以 npm/pnpm/yarn/node/npx 开头且含 test 才算测试命令（R-2：0116 证据引用串含 "test" 曾被误摘）。 */
const CMD_LIKE = /^(npm|pnpm|yarn|node|npx)\b[\s\S]*\btest\b/

/** ④测试命令与最近一轮数字：test-report 优先摘读，缺失回退 HANDOFF（末次 `N/N×k`）；
 * cmd 只认命令形态——按链（report→HANDOFF）取首个有命中的源，未命中走缺省 bundle 约定 `npm test`。 */
function testFace(report, handoffText) {
  let cmd = 'npm test'
  for (const src of [report, String(handoffText || '')]) {
    const hits = [...String(src ?? '').matchAll(/`([^`]*test[^`]*)`/g)].map((m) => m[1].trim()).filter((s) => CMD_LIKE.test(s))
    if (hits.length) { cmd = cutB(hits[hits.length - 1], 48); break }
  }
  const src = report ?? String(handoffText || '')
  const nums = [...src.matchAll(NUM)]
  return { cmd, last: nums.length ? cutB(nums[nums.length - 1][1].replace(/\s+/g, ''), 24) : null }
}

const NEXT_HINT = {
  intake: '澄清/design+plan 定稿后派 implement',
  clarifying: '澄清后进 design+plan（假设 A-n 需求方闭环）',
  'design+plan': 'design 定稿（A-n 清零）后派 implement',
  implement: 'dev handoff（DONE）进评审；未决 D-n 列 QA 核验清单',
  reviewing: 'reviewer 复审 head_commit，PASS 后进 testing',
  testing: 'QA 实测 AC 并核销 D-n，出 test-report 后 handoff',
  releasing: 'release 合并推送（版本=清单版本）过产物一致性门禁',
  close: '收口完成',
}

/**
 * 只读恢复摘要。参数 (ws, id)；返回 schema 见 index.js RESUME_SCHEMA。
 * 渲染字节 ≤1024 由渐进收缩硬帽保证（收缩次序：证据引用→AC 要点→next 行→open/remaining 清单数量）。
 */
export async function ticketResume(ws, id) {
  const t = await readTicket(ws, id)
  if (!t) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${id}（先用 ticket_board 看可用工单）`)
  const ended = ['done', 'cancelled'].includes(t.fm.status)
  const open = t.registry.filter((r) => r.status === 'open')
  const blockingIds = open.filter(isBlocking).map((r) => r.id)
  const reportFile = join(t.dir, 'evidence', 'test-report.md')
  const report = existsSync(reportFile) ? await readFile(reportFile, 'utf8') : null
  const acs = acsOf(t.body)
  const passedIds = new Set(acs.filter((a) => report && report.split('\n').some((l) => l.includes(a.id) && /(✅|通过)/.test(l))).map((a) => a.id))
  const test = testFace(report, t.handoff)
  const build = (cap) => ({
    id: t.id,
    ended,
    ...(ended ? { endedNote: `工单已收口：status=${t.fm.status}，updated=${t.fm.updated || '—'}——无需 resume 续跑；续作请新开工单` } : {}),
    status: String(t.fm.status || '—'), step: String(t.fm.step || '—'), assignee: String(t.fm.assignee || '—'),
    handoffs: lastHandoffs(t.handoff, cap.ev),
    open: open.length > cap.open ? [...open.slice(0, cap.open).map((r) => r.id), `+${open.length - cap.open} more`] : open.map((r) => r.id),
    blocking: blockingIds,
    test,
    remaining: ended ? [] : (() => {
      const list = acs.length
        ? acs.filter((a) => !passedIds.has(a.id)).map((a) => `${a.id}：${cutB(a.gist, cap.gist)}`)
        : open.filter((r) => r.prefix === 'D').slice(0, 4).map((r) => `${r.id} 待验：${cutB(r.desc, cap.gist)}`)
      return list.length > cap.rem ? [...list.slice(0, cap.rem), `+${list.length - cap.rem} more`] : list
    })(),
    next: (() => {
      if (ended) return '建议下一步：无需续跑（工单已收口）；如需续作请 ticket_init 新开工单'
      const tail = blockingIds.length ? `（阻塞 ${blockingIds.slice(0, 3).join('/')} 未核销）` : ''
      return cutB(`建议下一步：${NEXT_HINT[t.fm.step] || '按当前 step 推进'}${tail}`, cap.next)
    })(),
  })
  const CAPS = [{ ev: 120, gist: 64, next: 220, open: 12, rem: 12 }, { ev: 80, gist: 40, next: 180, open: 8, rem: 8 }, { ev: 48, gist: 24, next: 140, open: 6, rem: 6 }, { ev: 28, gist: 14, next: 100, open: 4, rem: 4 }]
  let out = build(CAPS[0])
  for (const cap of CAPS.slice(1)) {
    if (Buffer.byteLength(JSON.stringify(out, null, 1)) <= 1024) break
    out = build(cap)
  }
  return out
}
