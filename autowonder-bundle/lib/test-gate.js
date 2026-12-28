/**
 * WI-2026-0087 (报告 P0-1) — 结构化用例契约 cases.json + 覆盖率门禁。
 *
 * cases.json 是测试用例的权威产物（机器可读）：schema、AC 覆盖 100%（每 AC ≥1 正向）、
 * id 唯一、步骤必须含 expected（无出处步骤硬拦）、covers 只引真实 AC 编号、manual 用例
 * 写明不可自动化原因，全部由 checkCases 纯函数机检；矩阵表格由 renderMatrix 从
 * cases.json 渲染（QA 不手写矩阵）。testGate 是 IO 壳：读工单的 prd.md / TICKET.md 提取
 * AC 清单，校验后把机读结论写入 evidence/test/gate.json（{ticket,pass,checks:[{check,pass,detail}]}）。
 *
 * 兼容（报告 P0-1）：工单无 evidence/test/cases.json（docs-only / 旧票）→ 返回 skipped，
 * 不报错、不写 gate.json。case_id_covered_by_result 依赖 results.json（T2 / WI-2026-0088），本票不做。
 *
 * 依赖注入：checkCases / extractAcIds / renderMatrix 为纯函数；testGate 默认绑定真实 fs，
 * deps = { exists, readFile, writeFile } 可注入 mock（风格同 lib/verifier.js：默认绑定在模块内，
 * 测试不注入也能用 tmpdir + 真实 fs 跑通）。
 *
 * CLI（QA / 调度员手动核验用）：
 *   node lib/test-gate.js <workspace> <ticketId>            # 跑门禁，写 gate.json，exit 0 绿 / 1 红
 *   node lib/test-gate.js <workspace> <ticketId> --matrix   # 渲染用例矩阵（Markdown 表）到 stdout
 */
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'

/** cases.json 数据契约的枚举（报告 P0-1 建议字段）。 */
export const CASE_TYPES = ['happy_path', 'negative', 'edge_case', 'exception', 'regression']
export const PRIORITIES = ['P0', 'P1', 'P2']
export const AUTOMATION_KINDS = ['unit', 'integration', 'api', 'e2e', 'manual']
const TYPE_LABEL = { happy_path: '正向', negative: '异常', edge_case: '边界', exception: '异常', regression: '回归' }

const chk = (check, pass, detail, extra = {}) => ({ check, pass, detail, ...extra })

/** 'AC-3' / 'AC3' / 'ac 3' → 'AC-3'；其他写法原样返回（将在出处校验里判为未知 AC）。
 *  WI-2026-0088 导出：test-ledger 的 uncoveredAcs 归集与本案共用同一 AC 归一化。 */
export function normAc(s) {
  const m = String(s ?? '').trim().match(/^AC[-\s]?(\d+)$/i)
  return m ? `AC-${m[1]}` : String(s ?? '').trim()
}

/* 范围简写「AC1-AC5 / AC-1~AC-5 / AC 1 到 AC 3 / AC1-5」：分隔符限同行（[ \t]），换行的
 * bullet「-」不构成区间；区间长度 ≤200 防病态文本。 */
const AC_RANGE_RE = /\bAC[-\s]?(\d+)[ \t]*(?:[~—-]|至|到)[ \t]*(?:AC[-\s]?)?(\d+)\b/gi

/** 从 PRD / TICKET 文本提取 AC 编号清单（AC-1、AC2、AC 3 混写归一化，保序去重）。
 *  WI-2026-0088（0087 R-3 落实）：范围简写展开为全区间——此前只取首尾会漏校验中间 AC
 *  （覆盖 universe 不完整 → 覆盖假 PASS）；逐条列 AC 的文本行为不变。 */
export function extractAcIds(text) {
  const out = []
  const push = (id) => { if (!out.includes(id)) out.push(id) }
  for (const m of String(text ?? '').matchAll(AC_RANGE_RE)) {
    const lo = Number(m[1])
    const hi = Number(m[2])
    if (Number.isFinite(lo) && Number.isFinite(hi) && lo >= 1 && hi >= lo && hi - lo <= 200) {
      for (let i = lo; i <= hi; i++) push(`AC-${i}`)
    }
  }
  for (const m of String(text ?? '').matchAll(/\bAC[-\s]?(\d+)\b/gi)) push(`AC-${m[1]}`)
  return out
}

/** cases.json 用例数组视图（WI-2026-0088 导出：test-ledger 直接消费同一 case universe）。 */
export const casesOf = (doc) => (doc && typeof doc === 'object' && Array.isArray(doc.cases) ? doc.cases : [])

/**
 * covered 归集（normAC → { total, positive }）——checkCases 的 ③ 与 0088 test-ledger 的
 * case_id_covered_by_result 共用此唯一实现（0087 review 接口提示：直接消费，避免第二实现漂移）。
 */
export function coveredByAc(doc) {
  const covered = new Map()
  for (const c of casesOf(doc)) {
    for (const raw of Array.isArray(c?.covers) ? c.covers : []) {
      const a = normAc(raw)
      if (!covered.has(a)) covered.set(a, { total: 0, positive: 0 })
      const e = covered.get(a)
      e.total++
      if (c?.type === 'happy_path') e.positive++
    }
  }
  return covered
}

/**
 * 纯函数校验 cases.json（已解析对象）→ { ticket, pass, checks:[{check,pass,detail}] }。
 * AC 清单来源：opts.acIds（显式清单，优先）或 opts.acText（PRD/TICKET 原文，提取 AC 编号）。
 * 两者都没有 → 覆盖/出处两项检查 skipped（solo 无 PRD 工单兼容，不误报）。
 */
export function checkCases(doc, { acIds, acText, expectedTicket } = {}) {
  const checks = []
  const universe = Array.isArray(acIds) && acIds.length ? acIds.map(normAc) : acText ? extractAcIds(acText) : null
  const known = new Set(universe ?? [])
  const cases = casesOf(doc)

  // ① schema：顶层字段 + 每条用例的结构与枚举（一条 FAIL 列出全部问题，机读门禁可一次修完）。
  const errs = []
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    errs.push('cases.json 必须是对象（含 version/ticket/cases）')
  } else {
    if (doc.version !== 1) errs.push('version 必须为 1')
    if (typeof doc.ticket !== 'string' || !doc.ticket.trim()) errs.push('ticket 缺失或为空')
    else if (expectedTicket && doc.ticket !== expectedTicket) errs.push(`ticket=${doc.ticket} 与工单 ${expectedTicket} 不符`)
    if (doc.requirement_hash !== undefined && typeof doc.requirement_hash !== 'string') errs.push('requirement_hash 必须为字符串（sha256(AC 文本+契约摘要)）')
    if (doc.generated_by !== undefined && (typeof doc.generated_by !== 'string' || !doc.generated_by.trim())) errs.push('generated_by 必须为非空字符串')
    if (!Array.isArray(doc.cases) || doc.cases.length === 0) errs.push('cases 必须为非空数组')
    else {
      doc.cases.forEach((c, i) => {
        const at = `cases[${i}]`
        if (!c || typeof c !== 'object') { errs.push(`${at} 不是对象`); return }
        if (typeof c.id !== 'string' || !c.id.trim()) errs.push(`${at}.id 缺失或为空`)
        if (typeof c.title !== 'string' || !c.title.trim()) errs.push(`${at}.title 缺失或为空`)
        if (!CASE_TYPES.includes(c.type)) errs.push(`${at}.type=${JSON.stringify(c.type)} 不在 ${CASE_TYPES.join('|')}`)
        if (!PRIORITIES.includes(c.priority)) errs.push(`${at}.priority=${JSON.stringify(c.priority)} 不在 ${PRIORITIES.join('|')}`)
        if (!Array.isArray(c.covers) || c.covers.length === 0 || !c.covers.every((x) => typeof x === 'string' && x.trim())) errs.push(`${at}.covers 必须为非空字符串数组（每条用例至少覆盖一个 AC）`)
        if (c.preconditions !== undefined && (!Array.isArray(c.preconditions) || !c.preconditions.every((x) => typeof x === 'string'))) errs.push(`${at}.preconditions 必须为字符串数组`)
        if (!Array.isArray(c.steps) || c.steps.length === 0) errs.push(`${at}.steps 必须为非空数组`)
        else {
          c.steps.forEach((s, j) => {
            if (!s || typeof s !== 'object') { errs.push(`${at}.steps[${j}] 不是对象`); return }
            for (const k of ['step', 'action', 'expected']) {
              if (typeof s[k] !== 'string' || !s[k].trim()) errs.push(`${at}.steps[${j}].${k} 缺失或为空`)
            }
          })
        }
        if (c.automation !== undefined && c.automation !== null) {
          const a = c.automation
          if (!a || typeof a !== 'object' || !AUTOMATION_KINDS.includes(a.kind)) {
            errs.push(`${at}.automation.kind=${JSON.stringify(a?.kind)} 不在 ${AUTOMATION_KINDS.join('|')}`)
          } else if (a.kind === 'manual' && (typeof a.reason !== 'string' || !a.reason.trim())) {
            errs.push(`${at}.automation.kind=manual 必须写明无法自动化的原因（automation.reason）`)
          } else if (a.kind !== 'manual' && !((typeof a.file === 'string' && a.file.trim()) || (typeof a.testName === 'string' && a.testName.trim()))) {
            errs.push(`${at}.automation.kind=${a.kind} 需要非空 file 或 testName（自动化落点）`)
          }
        }
      })
    }
  }
  checks.push(chk('schema', errs.length === 0, errs.length === 0 ? 'cases.json 结构与枚举合法' : errs.slice(0, 8).join('；') + (errs.length > 8 ? `（等共 ${errs.length} 条）` : '')))

  // ② id 唯一。
  const ids = cases.map((c) => c?.id)
  const count = new Map()
  for (const id of ids) count.set(id, (count.get(id) ?? 0) + 1)
  const dups = [...count].filter(([, n]) => n > 1).map(([id]) => id)
  checks.push(chk('case_id_unique', dups.length === 0, dups.length === 0 ? `${ids.length} 个用例 id 唯一` : `重复用例 id：${dups.join('、')}`))

  // ③ AC 覆盖 100%（每 AC ≥1 正向用例）与 covers 只引真实 AC——covered 归集抽到 coveredByAc
  // （0088：与 test-ledger 的 case_id_covered_by_result 同源）。
  const covered = coveredByAc(doc)
  const unknown = []
  for (const c of cases) {
    for (const raw of Array.isArray(c?.covers) ? c.covers : []) {
      const a = normAc(raw)
      if (!known.has(a)) unknown.push(`${c?.id ?? '?'}→${raw}`)
    }
  }
  if (!universe) {
    checks.push(chk('ac_coverage', true, '无 AC 清单输入（无 prd.md/验收标准），跳过覆盖校验', { skipped: true }))
    checks.push(chk('covers_ac_real', true, '无 AC 清单输入，跳过 covers 出处校验', { skipped: true }))
  } else {
    const missing = universe.filter((a) => !covered.has(a))
    const noPositive = universe.filter((a) => covered.has(a) && covered.get(a).positive === 0)
    const failed = missing.length > 0 || noPositive.length > 0
    checks.push(chk('ac_coverage', !failed, failed
      ? `AC 覆盖未达 100%——缺失覆盖：${missing.join('、') || '无'}；无正向用例：${noPositive.join('、') || '无'}`
      : `AC 覆盖 100%（${universe.length}/${universe.length}，均含 ≥1 正向用例）`))
    checks.push(chk('covers_ac_real', unknown.length === 0, unknown.length === 0
      ? `covers 全部指向真实 AC（${universe.length} 个 AC 在册）`
      : `covers 引用不存在的 AC（无出处）：${unknown.slice(0, 6).join('、')}${unknown.length > 6 ? `…等 ${unknown.length} 处` : ''}`))
  }

  // ④ 步骤出处：每个用例 ≥1 步骤且每步必须写 expected（期望是断言的出处）。
  const noExpect = []
  for (const c of cases) {
    const steps = Array.isArray(c?.steps) ? c.steps : []
    if (steps.length === 0) { noExpect.push(`${c?.id ?? '?'}：无步骤`); continue }
    steps.forEach((s, j) => {
      if (!s || typeof s !== 'object' || !(typeof s.expected === 'string' && s.expected.trim())) {
        noExpect.push(`${c?.id ?? '?'}#${(s && s.step) || j}：缺 expected`)
      }
    })
  }
  checks.push(chk('case_has_step_expected', noExpect.length === 0, noExpect.length === 0
    ? `全部 ${cases.length} 个用例的步骤均含 expected`
    : `步骤无期望（无出处）：${noExpect.slice(0, 6).join('；')}${noExpect.length > 6 ? `…等 ${noExpect.length} 处` : ''}`))

  // ⑤ manual 用例必须写明不可自动化原因（automation.reason）。
  const noReason = cases.filter((c) => c?.automation?.kind === 'manual' && !(typeof c.automation.reason === 'string' && c.automation.reason.trim())).map((c) => c?.id ?? '?')
  checks.push(chk('manual_reason', noReason.length === 0, noReason.length === 0
    ? 'manual 用例（若有）均写明不可自动化原因'
    : `manual 用例缺不可自动化原因（automation.reason）：${noReason.join('、')}`))

  return { ticket: (doc && typeof doc === 'object' ? doc.ticket : undefined) ?? expectedTicket ?? null, pass: checks.every((c) => c.pass), checks }
}

/**
 * 从 cases.json 渲染用例矩阵（AC2）：表头与 acceptance-testing 现模板等价
 * （用例 | 覆盖 AC | 类型 | 前置 | 步骤 | 期望结果），QA 粘贴进 test-report.md 后只补结果列。
 */
export function renderMatrix(doc) {
  const rows = casesOf(doc).map((c) => {
    const covers = (Array.isArray(c.covers) ? c.covers : []).map(normAc).join('、') || '—'
    const pre = (Array.isArray(c.preconditions) ? c.preconditions : []).join('；') || '无'
    const steps = (Array.isArray(c.steps) ? c.steps : [])
    const actions = steps.map((s) => `${s.step} ${s.action}`).join('；') || '—'
    const expects = steps.map((s) => `${s.step} ${s.expected}`).join('；') || '—'
    const kind = c.automation?.kind ? `（${c.automation.kind}）` : ''
    return `| ${c.id ?? '?'} | ${covers} | ${TYPE_LABEL[c.type] ?? c.type}${kind} | ${pre} | ${actions} | ${expects} |`
  })
  return ['| 用例 | 覆盖 AC | 类型 | 前置 | 步骤 | 期望结果 |', '|---|---|---|---|---|---|', ...rows].join('\n')
}

/**
 * IO 壳：校验 tickets/<id>/evidence/test/cases.json 并把机读结论写 evidence/test/gate.json。
 * - 无 cases.json → { ticket, pass:true, skipped:true, checks:[cases_json skipped] }，不写文件（docs-only/旧票兼容）
 * - cases.json 存在 → checkCases 结果落盘 gate.json，返回值附 gateJson 相对路径
 * - AC 清单回退链：evidence/prd.md → TICKET.md（验收标准编号）；deps 可注入 fs mock。
 */
export async function testGate(ws, id, deps = {}) {
  const exists = deps.exists ?? ((p) => existsSync(p))
  const read = deps.readFile ?? ((p) => readFile(p, 'utf8'))
  const write = deps.writeFile ?? ((p, body) => writeFile(p, body, 'utf8'))
  const dir = join(ws, 'tickets', id)
  const evTest = join(dir, 'evidence', 'test')
  const casesPath = join(evTest, 'cases.json')
  if (!exists(casesPath)) {
    return { ticket: id, pass: true, skipped: true, checks: [chk('cases_json', true, '无 evidence/test/cases.json → 跳过测试门禁（docs-only/旧票兼容）', { skipped: true })] }
  }
  let acText = ''
  for (const f of [join(dir, 'evidence', 'prd.md'), join(dir, 'TICKET.md')]) {
    if (exists(f)) { acText = await read(f); break }
  }
  const spill = async (res) => {
    await mkdir(evTest, { recursive: true })
    await write(join(evTest, 'gate.json'), `${JSON.stringify(res, null, 2)}\n`)
    return { ...res, gateJson: 'evidence/test/gate.json' }
  }
  let doc
  try {
    doc = JSON.parse(await read(casesPath))
  } catch (e) {
    return spill({ ticket: id, pass: false, checks: [chk('schema', false, `cases.json 解析失败：${String(e?.message ?? e).slice(0, 160)}`)] })
  }
  return spill(checkCases(doc, { acText: acText || undefined, expectedTicket: id }))
}

/* CLI 入口：node lib/test-gate.js <workspace> <ticketId> [--matrix] */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const pos = args.filter((a) => !a.startsWith('--'))
  const [ws, id] = pos
  if (!ws || !id) {
    console.error('用法：node lib/test-gate.js <workspace> <ticketId> [--matrix]')
    process.exit(2)
  }
  if (args.includes('--matrix')) {
    // 0087 R-2：缺失/坏 JSON → 友好提示 + exit 2（与 gate 路径的用法错/解析失败同口径），不再裸抛堆栈
    try {
      const doc = JSON.parse(await readFile(join(ws, 'tickets', id, 'evidence', 'test', 'cases.json'), 'utf8'))
      console.log(renderMatrix(doc))
    } catch (e) {
      console.error(`--matrix：读取/解析 cases.json 失败（${String(e?.message ?? e).slice(0, 160)}）。` +
        `路径应为 tickets/<ticketId>/evidence/test/cases.json（缺失或坏 JSON）；先用门禁命令核验：node lib/test-gate.js <workspace> <ticketId>`)
      process.exit(2)
    }
  } else {
    const res = await testGate(ws, id)
    console.log(JSON.stringify(res, null, 2))
    process.exit(res.pass ? 0 : 1)
  }
}
