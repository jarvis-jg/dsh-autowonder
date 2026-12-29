/**
 * WI-2026-0101 — export.csv 序列化正本（从 index.js 内联提取，node --test 直测）。
 *
 * 契约：workspace 恒为首列（单工作区也在场，值=工作区展示标题）；其余列名与列序与
 * 0101 之前的 index.js 一致；防公式注入转义语义原样保留（=+-@\t\r 开头前缀撇号；
 * 含 , " \n 引号包裹并双写引号）。
 */

export function csvEscape(value) {
  let s = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function ticketsCsv(data) {
  const tickets = Array.isArray(data?.tickets) ? data.tickets : []
  const head = ['workspace', 'ticket', 'title', 'size', 'status', 'runs', 'input_tokens', 'output_tokens', 'calls', 'pm_in', 'dev_in', 'reviewer_in', 'qa_in', 'release_in', 'first', 'last']
  const lines = [head.join(',')]
  for (const t of tickets) {
    const r = t.roles || {}
    lines.push([
      t.workspace, t.id, t.meta?.title, t.meta?.size, t.meta?.status, Array.isArray(t.runs) ? t.runs.length : 0,
      t.inputTokens, t.outputTokens, t.calls,
      r.pm?.inputTokens ?? 0, r.dev?.inputTokens ?? 0, r.reviewer?.inputTokens ?? 0, r.qa?.inputTokens ?? 0, r.release?.inputTokens ?? 0,
      t.first ? new Date(t.first).toISOString() : '', t.last ? new Date(t.last).toISOString() : '',
    ].map(csvEscape).join(','))
  }
  return lines.join('\n')
}
