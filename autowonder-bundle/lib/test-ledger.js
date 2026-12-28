/**
 * WI-2026-0088 (报告 P0-2) — 用例级结果总账 results.json + 单一写方 ticket_test。
 *
 * zcode 借鉴：工人只经 CLI 上报 per-case 状态，扩展端 applyCaseReport 唯一写 test-results.json
 * （串行合并、原子写、按清单对账）。AW 落法：lib/test-ledger.js 承载纯函数（归一化/校验/合并/
 * 统计/终态核对/渲染），ticketTest 是 IO 壳——withLock + atomicWrite（复用 ticket-store 同款
 * 原语）串行合并 evidence/test/results.json，工具注册在 index.js（ticket_test，output schema
 * 精确声明，0049 先例）。results.json 只能由本模块写；文件损坏 → 拒绝读（ERR_BAD_RESULTS），
 * 不静默覆盖（写权限纪律：QA/人工手改无效）。
 *
 * 消费 cases.json（WI-2026-0087 T1 契约）为在册清单：caseId 归一化匹配（TC-1/tc1/TC 1/TC_1 →
 * TC-1，仅 TC 系归一）、清单外拒绝并返回原因；同用例覆盖只留一条；非托管字段（如 T4 归因
 * judge_ref）原样保留。checkCaseIdCovered = case_id_covered_by_result，直接消费
 * test-gate 的 coveredByAc/casesOf 归集（0087 review 接口提示）；extractAcIds 的范围简写展开
 * （0087 R-3）在 test-gate.js 落地，本模块的 AC 归集与它同源。
 *
 * 兼容（0087 风格）：工单无 evidence/test/ → report 明确报错（ERR_NO_CASES，总账只收在册用例）、
 * status/finalize 降级跳过（skipped:true），看板不崩。依赖注入：纯函数不碰 fs；ticketTest 默认
 * 绑定真实 fs（tmpdir + 真实 fs 完全可测，风格同 lib/test-gate.js）。
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WID_RE, atomicWrite, nowLocal, parseFrontmatter, withLock } from './ticket-store.js'
import { casesOf, coveredByAc, normAc } from './test-gate.js'
import { CLASSIFICATIONS, classifyFailure } from './test-classify.js'

/** results.json 数据契约（报告 P0-2 §建议字段）：状态四态；终态 = 非 running。 */
export const RESULT_STATUSES = ['running', 'passed', 'failed', 'skipped']
export const TERMINAL_STATUSES = ['passed', 'failed', 'skipped']
export const RESULTS_VERSION = 1
/**
 * 工具托管字段（同用例覆盖时以本次上报为准）；条目里其余字段一律原样保留。
 * WI-2026-0091（0088 契约升级，非 breaking）：归因三字段 classification/fault/reason 由
 * 0088「非托管保留」转为托管——该名字在 0088 从未被工具写入，实际无存量数据受影响。
 */
export const MANAGED_FIELDS = ['caseId', 'status', 'error', 'evidence', 'report', 'durationMs', 'commit', 'updatedAt', 'classification', 'fault', 'reason', 'case_hash', 'head_commit']

const resultsOf = (doc) => (doc && typeof doc === 'object' && Array.isArray(doc.results) ? doc.results : [])
const EMPTY_STATS = { total: 0, running: 0, passed: 0, failed: 0, skipped: 0 }
const STATUS_LABEL = { running: '执行中', passed: '通过', failed: '失败', skipped: '跳过' }
const clean = (s) => String(s).replace(/\|/g, '\\|').replace(/\n+/g, ' ')

/** WI-2026-0093 (AW-T6) — 稳定序列化（键排序递归）：case_hash 的输入，键序重排不换指纹不误报。 */
const stableJson = (v) => Array.isArray(v) ? `[${v.map(stableJson).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}` : String(JSON.stringify(v))
/** 用例级指纹 = sha256(stableJson(用例对象))；用例对象语义改动即变（AC1 stale 判据）。 */
export const caseHashOf = (caseObj) => createHash('sha256').update(stableJson(caseObj)).digest('hex')

/** caseId 归一化：仅 TC 系（TC-1 / tc1 / TC 1 / TC_1 → TC-1）；其他写法原样 trim（精确匹配在册清单）。 */
export function normCaseId(s) {
  const t = String(s ?? '').trim()
  const m = t.match(/^TC[-_\s]?(\d+)$/i)
  return m ? `TC-${m[1]}` : t
}

/**
 * 纯函数合并一次上报（报告 P0-2 action=report 语义）→ { ok:true, doc, entry, caseId, previousStatus? }
 * 或 { ok:false, code, message }。WI-2026-0093 (AW-T6) 起条目级另盖 case_hash（该用例对象
 * sha256——0089 cases_hash 是总账级，本票细化到单用例）与 head_commit（本次上报所在提交，
 * 回归表分轮数据源）。校验顺序：caseId → status 枚举 → 在册 → failed/skipped 必附理由 →
 * durationMs/evidence 形态。同用例覆盖：归一化 id 命中原位替换；非托管字段保留、托管字段重建。
 * doc 级盖戳：version/ticket/branch/head_commit + cases_hash（WI-2026-0089：cases.json 原文 sha256，
 * 每次上报刷新，供 ticket_verify 的 test_freshness 比对「cases.json 执行后是否被改动」）。
 */
export function applyReport(existingDoc, report, { registry, ticket, branch, headCommit, caseHash, casesHash, now } = {}) {
  const rawId = report?.caseId
  if (typeof rawId !== 'string' || !rawId.trim()) return { ok: false, code: 'ERR_BAD_CASE_ID', message: 'caseId 缺失或为空' }
  const status = report?.status
  if (!RESULT_STATUSES.includes(status)) return { ok: false, code: 'ERR_BAD_STATUS', message: `status 不合法：${JSON.stringify(status ?? null)}（${RESULT_STATUSES.join(' / ')}）` }
  const caseId = normCaseId(rawId)
  if (!registry?.has(caseId)) {
    const known = [...(registry?.values() ?? [])].join('、') || '空清单'
    return { ok: false, code: 'ERR_UNKNOWN_CASE', message: `清单外用例：${rawId}（归一化 ${caseId}）不在 cases.json 在册清单（${known}）——先用例后执行（0087 T1 契约），清单外结果不入总账` }
  }
  if ((status === 'failed' || status === 'skipped') && !(typeof report.error === 'string' && report.error.trim())) {
    return { ok: false, code: 'ERR_STATUS_NEEDS_ERROR', message: `status=${status} 必须附 error（失败原因 / 跳过理由）——无理由的失败不可入库` }
  }
  // WI-2026-0091（报告 P0-4）归因参数校验：仅 failed/skipped 终态校验并入库；running 未到
  // 终态、passed 同「passed 忽略 error」语义——归因参数一律忽略不校验不入库。
  const wantAttribution = status === 'failed' || status === 'skipped'
  if (wantAttribution && report.classification !== undefined && report.classification !== null && !CLASSIFICATIONS.includes(report.classification)) {
    return { ok: false, code: 'ERR_BAD_CLASSIFICATION', message: `classification 必须为 ${CLASSIFICATIONS.join('|')}，收到：${JSON.stringify(report.classification)}` }
  }
  let fault
  if (wantAttribution && report.fault !== undefined && report.fault !== null) {
    if (!(typeof report.fault === 'string' && report.fault.trim())) {
      return { ok: false, code: 'ERR_BAD_FAULT', message: `fault 必须为非空字符串（归责说明，如「选择器过期」「网络抖动」），收到：${JSON.stringify(report.fault)}` }
    }
    fault = report.fault.trim()
  }
  if (report.durationMs !== undefined && !(typeof report.durationMs === 'number' && Number.isFinite(report.durationMs) && report.durationMs >= 0)) {
    return { ok: false, code: 'ERR_BAD_DURATION', message: `durationMs 必须为非负有限数字，收到：${JSON.stringify(report.durationMs)}` }
  }
  let evidence
  if (report.evidence !== undefined && report.evidence !== null) {
    const arr = Array.isArray(report.evidence) ? report.evidence : [report.evidence]
    if (!arr.every((x) => typeof x === 'string' && x.trim())) {
      return { ok: false, code: 'ERR_BAD_EVIDENCE', message: 'evidence 必须为非空字符串或非空字符串数组（证据路径，相对工单目录）' }
    }
    evidence = arr.map((x) => x.trim())
  }

  const prev = resultsOf(existingDoc).find((r) => normCaseId(r?.caseId) === caseId)
  const extras = prev ? Object.fromEntries(Object.entries(prev).filter(([k]) => !MANAGED_FIELDS.includes(k))) : {}
  const entry = { ...extras, caseId, status }
  // 0088 R-1（契约语义，WI-2026-0089 落地）：passed 忽略 error——通过用例不携带失败理由入库/渲染。
  // 0088 R-2（写读分离）：入库存原文（仅 trim）；markdown 转义/换行折叠收敛在 renderResultMatrix
  // 渲染层单处——T4 归因按 error 原文聚类不再吃渲染转义的亏。
  if (report.error !== undefined && report.error !== null && status !== 'passed') entry.error = String(report.error).trim()
  if (evidence !== undefined) entry.evidence = evidence
  if (report.report !== undefined && report.report !== null) entry.report = String(report.report)
  if (report.durationMs !== undefined) entry.durationMs = report.durationMs
  if (report.commit !== undefined && report.commit !== null && String(report.commit).trim()) entry.commit = String(report.commit).trim()
  entry.updatedAt = now ?? nowLocal()
  if (caseHash !== undefined && String(caseHash).trim()) entry.case_hash = String(caseHash)
  if (headCommit !== undefined && String(headCommit).trim()) entry.head_commit = String(headCommit)
  // T4 归因入库（契约 §1 矩阵）：failed 未显式给 → classifyFailure 建议值（机器建议）；
  // 显式给 → 人工覆盖，reason 记录人工轨迹与机器原建议（审计可回溯）；skipped 仅显式给才入
  // （env→skipped 分流载体）。reason/fault 与 classification 同为托管字段，覆盖重建不残留。
  let classificationSource
  if (wantAttribution) {
    const verdict = classifyFailure(typeof entry.error === 'string' ? entry.error : '')
    if (CLASSIFICATIONS.includes(report.classification)) {
      entry.classification = report.classification
      classificationSource = 'manual'
      entry.reason = report.classification === verdict.classification
        ? `人工指定（与机器建议一致）：${verdict.reason}`
        : `人工覆盖（机器建议 ${verdict.classification}）：${verdict.reason}`
    } else if (status === 'failed') {
      entry.classification = verdict.classification
      classificationSource = 'suggested'
      entry.reason = `机器建议：${verdict.reason}`
    }
    if (fault !== undefined) entry.fault = fault
  }

  const doc = existingDoc && typeof existingDoc === 'object' && !Array.isArray(existingDoc) ? { ...existingDoc } : {}
  doc.version = RESULTS_VERSION
  if (ticket !== undefined) doc.ticket = ticket
  if (branch !== undefined && String(branch).trim()) doc.branch = String(branch).trim()
  if (headCommit !== undefined && String(headCommit).trim()) doc.head_commit = String(headCommit).trim()
  if (casesHash !== undefined && String(casesHash).trim()) doc.cases_hash = String(casesHash)
  const list = resultsOf(existingDoc).slice()
  const i = list.findIndex((r) => normCaseId(r?.caseId) === caseId)
  if (i >= 0) list[i] = entry
  else list.push(entry)
  doc.results = list
  return { ok: true, doc, entry, caseId, ...(classificationSource ? { classificationSource } : {}), ...(prev ? { previousStatus: prev.status } : {}) }
}

/**
 * 纯函数统计（action=status / report 返回的 stats 数据源）：只数在册条目（AC3 与 results.json
 * 在册部分一致）；missing = 在册未上报；orphans = 清单外残留（诊断，不计入 stats）。
 */
export function summarize(casesDoc, resultsDoc) {
  const registry = new Map(casesOf(casesDoc).map((c) => [normCaseId(c?.id), c?.id]))
  const stats = { total: registry.size, running: 0, passed: 0, failed: 0, skipped: 0 }
  const missing = []
  const orphans = []
  const seen = new Set()
  for (const r of resultsOf(resultsDoc)) {
    const n = normCaseId(r?.caseId)
    if (!registry.has(n)) { orphans.push(r?.caseId ?? '?'); continue }
    if (RESULT_STATUSES.includes(r?.status)) stats[r.status]++
    seen.add(n)
  }
  for (const [n, orig] of registry) if (!seen.has(n)) missing.push(orig)
  return { stats, missing, orphans }
}

/**
 * WI-2026-0093 (报告 AW-T6) — 定向复测清单（action=stale 数据源）：failed 终态（qa 判断修复后
 * 重跑）+ case_hash 过期（用例对象改动后旧结果不可信）。旧账无 case_hash 不判过期（兼容不误报）；
 * 清单外残留归 finalize orphans 管，不进清单。清单只圈重跑范围，tests_green 全量门禁不动。
 */
export function staleRerunList(casesDoc, resultsDoc) {
  const hashOf = new Map(casesOf(casesDoc).map((c) => [normCaseId(c?.id), caseHashOf(c)]))
  const rerun = []
  for (const r of resultsOf(resultsDoc)) {
    const n = normCaseId(r?.caseId)
    if (!hashOf.has(n)) continue
    const expired = typeof r?.case_hash === 'string' && !!r.case_hash && r.case_hash !== hashOf.get(n)
    if (r?.status === 'failed') rerun.push({ caseId: r.caseId, status: r.status, reason: expired ? 'failed 待复测（修复后重跑）+ case_hash 过期（用例定义已改动）' : 'failed 待复测（修复后重跑）' })
    else if (expired) rerun.push({ caseId: r.caseId, status: r.status, reason: 'case_hash 过期（用例定义已改动，旧结果不可信）' })
  }
  return rerun
}

/**
 * WI-2026-0093 (报告 AW-T6) — 回归记录表（finalize 回执 regression）：按条目级 head_commit 分轮
 * （缺省回退 doc 级；两者皆无记 —）。轮次 R1..Rn：历史轮按组内最早 updatedAt 升序，当前轮
 * （= doc.head_commit，账本最新提交）恒排末位——同毫秒平局不打乱时间语义。四列
 * 轮次/head_commit/重跑用例/结果——qa test-report 回归记录节照抄工具输出。
 */
export function renderRegressionTable(resultsDoc) {
  const rows = resultsOf(resultsDoc)
  if (!rows.length) return ''
  const docHead = typeof resultsDoc?.head_commit === 'string' && resultsDoc.head_commit ? resultsDoc.head_commit : '—'
  const rounds = new Map()
  for (const r of rows) {
    const head = typeof r?.head_commit === 'string' && r.head_commit ? r.head_commit : docHead
    if (!rounds.has(head)) rounds.set(head, [])
    rounds.get(head).push(r)
  }
  const firstAt = (list) => String(list.reduce((m, r) => (String(r?.updatedAt ?? '') < m ? String(r.updatedAt) : m), String(list[0]?.updatedAt ?? '')))
  const curHead = typeof resultsDoc?.head_commit === 'string' && resultsDoc.head_commit ? resultsDoc.head_commit : null
  const ordered = [...rounds.entries()].sort((a, b) => (a[0] === curHead ? 1 : b[0] === curHead ? -1 : firstAt(a[1]).localeCompare(firstAt(b[1]))))
  const lines = ordered.map(([head, list], i) => {
    const counts = { passed: 0, failed: 0, skipped: 0, running: 0 }
    for (const r of list) if (RESULT_STATUSES.includes(r?.status)) counts[r.status]++
    const cases = list.map((r) => `${r?.caseId ?? '?'}（${STATUS_LABEL[r?.status] ?? String(r?.status ?? '未上报')}）`).join('、')
    const result = [counts.passed && `${counts.passed} 通过`, counts.failed && `${counts.failed} 失败`, counts.skipped && `${counts.skipped} 跳过`, counts.running && `${counts.running} 执行中`].filter(Boolean).join(' / ') || '无终态'
    return `| R${i + 1} | ${clean(head)} | ${cases} | ${result} |`
  })
  return ['| 轮次 | head_commit | 重跑用例 | 结果 |', '|---|---|---|---|', ...lines].join('\n')
}

/**
 * 纯函数 case_id_covered_by_result（0087 review 接口提示落实）：清单内每条用例都必须有终态结果。
 * 消费 test-gate 的 casesOf/coveredByAc 归集——missing 用例经其 covers 归集出牵连 AC
 * （uncoveredAcs），AC 视角与 checkCases 的覆盖归集同源、不另起第二实现。
 */
export function checkCaseIdCovered(casesDoc, resultsDoc) {
  const registry = new Map(casesOf(casesDoc).map((c) => [normCaseId(c?.id), c?.id]))
  const coversOf = new Map(casesOf(casesDoc).map((c) => [normCaseId(c?.id), (Array.isArray(c?.covers) ? c.covers : []).map(normAc)]))
  const missing = []
  const nonFinal = []
  const orphans = []
  const seen = new Set()
  for (const r of resultsOf(resultsDoc)) {
    const n = normCaseId(r?.caseId)
    if (!registry.has(n)) { orphans.push(r?.caseId ?? '?'); continue }
    seen.add(n)
    if (!TERMINAL_STATUSES.includes(r?.status)) nonFinal.push(r?.caseId ?? '?')
  }
  for (const [n, orig] of registry) if (!seen.has(n)) missing.push(orig)
  const uncoveredAcs = [...new Set(missing.flatMap((id) => coversOf.get(normCaseId(id)) ?? []))]
  const pass = missing.length === 0 && nonFinal.length === 0 && orphans.length === 0
  const why = [
    missing.length ? `未上报：${missing.join('、')}` : '',
    nonFinal.length ? `非终态（running 残留）：${nonFinal.join('、')}` : '',
    orphans.length ? `清单外残留：${orphans.join('、')}` : '',
  ].filter(Boolean).join('；')
  return {
    check: 'case_id_covered_by_result',
    pass,
    detail: pass ? `清单内 ${registry.size} 个用例全部有终态结果` : why || '清单为空',
    missing, nonFinal, orphans, uncoveredAcs,
  }
}

/** 纯函数渲染含状态列的结果表（finalize 返回的 matrix，粘进 test-report.md 用例表核对用）。 */
export function renderResultMatrix(casesDoc, resultsDoc) {
  const byNorm = new Map(resultsOf(resultsDoc).map((r) => [normCaseId(r?.caseId), r]))
  const rows = casesOf(casesDoc).map((c) => {
    const r = byNorm.get(normCaseId(c?.id))
    const status = r ? (STATUS_LABEL[r?.status] ?? String(r?.status ?? '未上报')) : '未上报'
    // 0088 R-1：passed 行不显示 error 列（新账本已不入库；旧账本残留兼容）。0088 R-2：转义只在此处。
    const err = r && r.status !== 'passed' && typeof r?.error === 'string' && r.error.trim() ? clean(r.error).slice(0, 80) : '—'
    const ev = Array.isArray(r?.evidence) && r.evidence.length ? r.evidence.map(clean).join('、')
      : typeof r?.report === 'string' && r.report.trim() ? clean(r.report).slice(0, 60) : '—'
    return `| ${c?.id ?? '?'} | ${status} | ${err} | ${ev} |`
  })
  return ['| 用例 | 状态 | 错误/理由 | 证据 |', '|---|---|---|---|', ...rows].join('\n')
}

/**
 * IO 壳：ticket_test 三 action（报告 P0-2）。deps = { exists, readFile } 可注入 mock；
 * 写路径走 ticket-store 的 withLock（锁键 = 工单目录，与 ticket_* 写互斥）+ atomicWrite。
 * report 把全部读校验放进锁内（并发上报的合并基准永远是最新账本）；status/finalize 只读不加锁。
 */
export async function ticketTest(ws, args, deps = {}) {
  const exists = deps.exists ?? ((p) => existsSync(p))
  const read = deps.readFile ?? ((p) => readFile(p, 'utf8'))
  const id = String(args?.id ?? '')
  // WI-2026-0089（0088 QA 观察项）：模块层 WI-ID 格式校验与 ticket-store 同口径——脏 ID 在
  // 拼路径前拒绝，错误口径与 readTicket 一致（ERR_BAD_TICKET_ID）。
  if (!WID_RE.test(id)) throw new Error(`ERR_BAD_TICKET_ID: 工单 ID 不合法：${id}（应为 WI-YYYY-NNNN）`)
  const action = String(args?.action ?? '').trim().toLowerCase()
  if (!['report', 'status', 'finalize', 'stale'].includes(action)) {
    throw new Error(`ERR_BAD_ACTION: action 不合法：${args?.action}（可用：report / status / finalize / stale）`)
  }
  const dir = join(ws, 'tickets', id)
  const evTest = join(dir, 'evidence', 'test')
  const casesPath = join(evTest, 'cases.json')
  const resultsPath = join(evTest, 'results.json')
  const reportMdPath = join(dir, 'evidence', 'test-report.md')

  if (action === 'report') {
    return withLock(dir, async () => {
      if (!exists(join(dir, 'TICKET.md'))) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${id}（先 ticket_board 看可用工单）`)
      if (!exists(casesPath)) {
        throw new Error(`ERR_NO_CASES: 工单无 evidence/test/cases.json——用例总账只收在册用例（先用例后执行，0087 T1 契约）；docs-only/旧票不适用 ticket_test report`)
      }
      const fm = parseFrontmatter(await read(join(dir, 'TICKET.md')))?.fm ?? {}
      const casesRaw = await read(casesPath)
      const casesDoc = parseCases(casesRaw)
      // WI-2026-0089：cases_hash = cases.json 原文（未重排序列化）sha256，每次 report 刷新；
      // verifier 的 test_freshness 以同口径 hash 比对，改用例未重跑即判红。
      const casesHash = createHash('sha256').update(casesRaw).digest('hex')
      const registry = registryOf(casesDoc)
      const nId = normCaseId(String(args?.caseId ?? '').trim())
      const caseObj = casesOf(casesDoc).find((c) => normCaseId(c?.id) === nId)
      const resultsDoc = await readResults()
      const branch = args.branch ?? fm.branch
      const headCommit = args.head_commit ?? fm.head_commit
      const applied = applyReport(resultsDoc, args, { registry, ticket: id, branch, headCommit, caseHash: caseObj ? caseHashOf(caseObj) : undefined, casesHash })
      if (!applied.ok) throw new Error(`${applied.code}: ${applied.message}`)
      await atomicWrite(resultsPath, `${JSON.stringify(applied.doc, null, 2)}\n`)
      const s = summarize(casesDoc, applied.doc)
      return {
        id, action, caseId: applied.caseId, status: applied.entry.status, updatedAt: applied.entry.updatedAt,
        ...(applied.classificationSource ? { classification: applied.entry.classification, classificationSource: applied.classificationSource } : {}),
        ...(applied.entry.case_hash ? { caseHash: applied.entry.case_hash } : {}),
        resultsJson: 'evidence/test/results.json', stats: s.stats, remaining: s.missing.length + s.stats.running,
        ...(applied.previousStatus !== undefined ? { previousStatus: applied.previousStatus } : {}),
      }
    })
  }

  // status / finalize：只读路径（前置校验同形，但无写副作用）
  if (!exists(join(dir, 'TICKET.md'))) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${id}（先 ticket_board 看可用工单）`)
  const hasCases = exists(casesPath)
  const hasResults = exists(resultsPath)
  if (!hasCases && !hasResults) {
    // AC4：无 evidence/test/ → 降级跳过（docs-only/旧票兼容），不崩、不写任何文件
    if (action === 'stale') return { id, action, skipped: true, rerun: [], stats: { ...EMPTY_STATS }, hint: '工单无 evidence/test/（docs-only/旧票兼容）——降级跳过' }
    if (action === 'status') {
      return { id, action, skipped: true, stats: { ...EMPTY_STATS }, cases: [], missing: [], orphans: [], hint: '工单无 evidence/test/（docs-only/旧票兼容）——降级跳过' }
    }
    return { id, action, pass: true, skipped: true, stats: { ...EMPTY_STATS }, missing: [], nonFinal: [], orphans: [], matrix: '', detail: '无 evidence/test/cases.json → finalize 降级跳过（docs-only/旧票兼容）' }
  }
  const casesDoc = hasCases ? parseCases(await read(casesPath)) : null
  const resultsDoc = hasResults ? await readResults() : null

  // WI-2026-0093 (AW-T6) action=stale：定向复测清单（failed 待复测 + case_hash 过期）——只读
  if (action === 'stale') {
    if (!hasCases || !hasResults) {
      return { id, action, skipped: true, rerun: [], stats: { ...EMPTY_STATS }, hint: '工单无 evidence/test/（docs-only/旧票兼容）——降级跳过' }
    }
    const s = summarize(casesDoc, resultsDoc)
    return {
      id, action, rerun: staleRerunList(casesDoc, resultsDoc), stats: s.stats,
      hint: '定向复测清单：failed 已修好 + case_hash 过期用例照清单重跑并逐条重新上报；全部修复完/发布前仍做全量终验——tests_green 门禁不放松',
    }
  }

  if (action === 'status') {
    const s = summarize(casesDoc, resultsDoc)
    const cases = resultsOf(resultsDoc).map((r) => ({
      caseId: r?.caseId,
      ...(r?.status !== undefined ? { status: r.status } : {}),
      ...(r?.updatedAt !== undefined ? { updatedAt: r.updatedAt } : {}),
      ...(r?.classification !== undefined ? { classification: r.classification } : {}),
      ...(typeof r?.error === 'string' ? { error: r.error } : {}),
      ...(Array.isArray(r?.evidence) ? { evidence: r.evidence } : {}),
      ...(typeof r?.report === 'string' ? { report: r.report } : {}),
      ...(Number.isFinite(r?.durationMs) ? { durationMs: r.durationMs } : {}),
      ...(typeof r?.commit === 'string' ? { commit: r.commit } : {}),
    }))
    return {
      id, action, stats: s.stats, cases, missing: s.missing, orphans: s.orphans,
      ...(hasCases ? { casesJson: 'evidence/test/cases.json' } : {}),
      ...(hasResults ? { resultsJson: 'evidence/test/results.json' } : {}),
      ...(!hasCases ? { hint: '无 cases.json——在册清单为空，逐用例结果全部计为清单外（orphans）' } : {}),
    }
  }

  // finalize：全终态校验 + 渲染含状态列结果表 + test-report.md 用例覆盖核对（信息性，不 gate pass）
  const chk = checkCaseIdCovered(casesDoc, resultsDoc)
  const s = summarize(casesDoc, resultsDoc)
  const out = {
    id, action, pass: chk.pass, stats: s.stats, missing: chk.missing, nonFinal: chk.nonFinal, orphans: chk.orphans,
    matrix: renderResultMatrix(casesDoc, resultsDoc),
    regression: renderRegressionTable(resultsDoc),
    ...(hasCases ? { casesJson: 'evidence/test/cases.json' } : {}),
    ...(hasResults ? { resultsJson: 'evidence/test/results.json' } : {}),
    ...(chk.uncoveredAcs.length ? { uncoveredAcs: chk.uncoveredAcs } : {}),
    ...(!chk.pass ? { detail: chk.detail } : {}),
  }
  if (exists(reportMdPath)) {
    const text = await read(reportMdPath)
    out.reportExists = true
    const missIds = [...registryOf(casesDoc).values()].filter((orig) => !text.includes(orig))
    if (missIds.length) out.reportMissingCaseIds = missIds
  }
  return out

  /* 局部助手：坏 JSON 一律拒绝（单一写方纪律——不基于损坏文件写账/出结论） */
  async function readResults() {
    if (!exists(resultsPath)) return null
    try { return JSON.parse(await read(resultsPath)) } catch (e) {
      throw new Error(`ERR_BAD_RESULTS: evidence/test/results.json 解析失败：${String(e?.message ?? e).slice(0, 160)}——总账只能由 ticket_test 写（单一写方）；文件被手工破坏时请人工修复或删除后重新上报，本工具拒绝静默覆盖`)
    }
  }
  function parseCases(text) {
    let doc
    try { doc = JSON.parse(text) } catch (e) {
      throw new Error(`ERR_BAD_CASES: evidence/test/cases.json 解析失败：${String(e?.message ?? e).slice(0, 160)}（请先跑 lib/test-gate.js 修复用例契约，避免基于损坏清单写总账）`)
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      throw new Error('ERR_BAD_CASES: cases.json 必须是对象（含 version/ticket/cases）——先跑 lib/test-gate.js 修复')
    }
    return doc
  }
  function registryOf(doc) {
    const registry = new Map()
    for (const c of casesOf(doc)) {
      if (!c || typeof c.id !== 'string' || !c.id.trim()) throw new Error('ERR_BAD_CASES: cases.json 存在缺 id 的用例——先跑 lib/test-gate.js 修复清单')
      const n = normCaseId(c.id)
      if (registry.has(n)) throw new Error(`ERR_BAD_CASES: 两个用例 id 归一化后冲突：${registry.get(n)} vs ${c.id}（归一化匹配要求在册 id 互不撞车）`)
      registry.set(n, c.id)
    }
    return registry
  }
}
