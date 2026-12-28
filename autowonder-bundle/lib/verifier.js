/**
 * Independent verification of role evidence. Every check returns {check, pass, detail}
 * so the dispatcher can show "what was proven" instead of trusting a summary.
 * All git/process work runs with a bounded timeout and cleans up its own worktree.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, readFile, writeFile, access, readdir, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, readdirSync } from 'node:fs'
import { spawnShellArgs } from './platform.js'
import { isBlocking, parseFrontmatter } from './ticket-store.js'
import { checkCases, casesOf, extractAcIds, normAc } from './test-gate.js'
import { checkCaseIdCovered, normCaseId } from './test-ledger.js'
import { guardFix } from './test-diff-guard.js'

const TIMEOUT = 180_000
/** R-1 (WI-2026-0015): keep this many timestamped preview-gate round files, prune older ones. */
const GATE_KEEP = 5

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: TIMEOUT, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, CI: '1' } }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}
const head = (s, n = 400) => (s.length > n ? s.slice(0, n) + '…' : s)
const sha = (s) => (String(s || '').match(/\b[0-9a-f]{40}\b/) || [])[0]
const sha256 = (s) => createHash('sha256').update(String(s ?? '')).digest('hex')

/**
 * W1 (WI-2026-0019): runner for SHELL command lines (tests, preview install/build/test, residue
 * probe). The shell itself comes from lib/platform.js — posix `sh -c` (byte-identical legacy),
 * win32 `cmd /c`. Raw executables (git) keep using run() directly — no shell involved.
 */
function runShell(cmd, cwd, platform = process.platform) {
  const { file, args } = spawnShellArgs(cmd, platform)
  return run(file, args, cwd)
}

/** Extract a scalar field from a markdown bullet list ("- **head_commit**：`abc…`" / "- head_commit: abc…"). */
function fieldFromMarkdown(text, name) {
  const re = new RegExp(`^[-*]\\s*\\*{0,2}${name}\\*{0,2}\\s*[:：]\\s*\`?([0-9a-f]{7,40})\`?`, 'im')
  return (text.match(re) || [])[1]
}

/**
 * WI-2026-0089 (0088 K-2 顺带核): RED 提交列表解析。主格式 = code-delivery.md 的单行
 * 「RED 提交」bullet（head_commit 恒单行的同一纪律）；多行 RED 列表（一次交付多个 RED 提交）
 * 逐行全部收集、去重保序，red_replay 对每个 RED 逐个复放；无字段行时兜底取含 RED 文本的
 * 行上的 40 位 sha（兼容旧交付格式）。返回去重保序的 40 位 sha 数组。
 */
function redCommitsFrom(text) {
  const out = []
  const push = (s) => { const h = sha(s); if (h && !out.includes(h)) out.push(h) }
  const t = String(text || '')
  for (const m of t.matchAll(/^[-*]\s*\*{0,2}(?:RED\s*提交|RED 提交|red_commit)\*{0,2}\s*[:：]([^\n]*)$/gim)) {
    for (const s of String(m[1]).matchAll(/[0-9a-f]{40}/g)) push(s[0])
  }
  if (!out.length) for (const m of t.matchAll(/RED[^\n]*?([0-9a-f]{40})/gi)) push(m[1])
  return out
}

/** WI-2026-0089 test_integrity 的业务代码判定：allowlist 口径（源码扩展名且非测试/夹具路径）。
 *  md/yml/yaml/json/lockfile/证据/文档一律不算业务代码——宁缺勿滥，纯配置/文档票不误伤。 */
const BUSINESS_SRC_RE = /\.(js|jsx|ts|tsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|c|cpp|h|hpp|vue|svelte|swift|scala|sh)$/i
const TESTISH_PATH_RE = /(^|\/)(tests?|__tests__|spec|e2e|fixtures?|test-support|snapshots?)(\/|$)|\.(test|spec)\.[cm]?[jt]sx?$/i
function isBusinessFile(p) { return BUSINESS_SRC_RE.test(p) && !TESTISH_PATH_RE.test(p) }

/** WI-2026-0089 (报告 P0-3 test_results 数据侧)：failed/skipped 必附非空 error 理由；passed/failed
 *  必有存在的非空 evidence 文件（相对工单目录逐路径校验）或非空 report 摘要。0088 R-1：passed 行
 *  的 error 字段忽略（旧账本兼容，不判红）。每条目至多一个判红点（理由优先于证据）。 */
async function resultsQualityProblems(resultsDoc, ticketDir) {
  const problems = []
  for (const r of (Array.isArray(resultsDoc?.results) ? resultsDoc.results : [])) {
    const id = r?.caseId ?? '?'
    const status = r?.status
    if ((status === 'failed' || status === 'skipped') && !(typeof r?.error === 'string' && r.error.trim())) {
      problems.push(`${id}（${status}）缺 error 理由——无理由的失败/跳过不可入总账`)
      continue
    }
    if (status === 'passed' || status === 'failed') {
      const evs = Array.isArray(r?.evidence) ? r.evidence.filter((x) => typeof x === 'string' && x.trim()) : []
      if (evs.length) {
        for (const p of evs) {
          // 0089 返工 R-2：形态校验——stat 成功但非文件（目录冒充证据文件）同样判红。
          let st = null
          try { st = await stat(join(ticketDir, p)) } catch { /* 不存在 → 判红 */ }
          if (!st) problems.push(`${id}（${status}）证据不存在：${p}`)
          else if (!st.isFile()) problems.push(`${id}（${status}）证据非文件（目录不能冒充证据）：${p}`)
          else if (st.size <= 0) problems.push(`${id}（${status}）证据为空：${p}`)
        }
      } else if (!(typeof r?.report === 'string' && r.report.trim())) {
        problems.push(`${id}（${status}）无 evidence（路径存在且非空）也无 report 摘要`)
      }
    }
  }
  return problems
}

/** registry.json 的 open major/blocker DEF 清单（test_pass 用）。缺失 = 无台账（不判红，注明）；
 *  存在但解析失败 = 无法核对 open DEF（判红交人工——核对不了就不算核对过）。 */
async function readOpenBlockingDefs(dir) {
  const p = join(dir, 'registry.json')
  if (!existsSync(p)) return { defs: [], registryMissing: true, parseError: '' }
  try {
    const arr = JSON.parse(await readFile(p, 'utf8'))
    return { defs: (Array.isArray(arr) ? arr : []).filter((r) => r?.prefix === 'DEF' && isBlocking(r)).map((r) => String(r?.id ?? '?')), registryMissing: false, parseError: '' }
  } catch (e) { return { defs: [], registryMissing: false, parseError: String(e?.message ?? e).slice(0, 120) } }
}

/**
 * Which checks belong to a pipeline step.
 *  - design+plan / implement / reviewing / testing → code-level: head_match, red_replay, tests_green, residue
 *    (testing since WI-2026-0089 additionally carries the test-level group below)
 *  - testing (WI-2026-0089 报告 P0-3) → code-level + test_cases/test_results/test_pass/test_freshness/
 *    test_integrity（确定性测试门禁；docs-only/无 evidence/test/ 由 verify 层按产物缺失整组 skipped，
 *    不误报；rework 无独立 step 名——返工后回 testing 重验时 freshness 自然拦未重跑的旧结果）
 *  - releasing / close (no project) → artifact-level: artifact_gate, tag_points (when a tag is named), residue
 *  - releasing / close (project, WI-2026-0014) → preview loop: base_fresh, preview_gate, residue
 *    (+tag_points when a tag is named); artifact_gate only joins via args.merge (explicit merge request)
 *  - intake / blocked / unknown → everything except tag_points (nothing to gate on yet)
 * Without a project the output stays byte-identical to the pre-WI-0014 behavior for every step
 * except testing, which gained the WI-2026-0089 test-level group (deliberate contract change).
 */
export function pickChecks(step, { hasTag, hasProject } = {}) {
  const CODE = ['head_match', 'red_replay', 'tests_green', 'residue']
  const TEST = ['test_cases', 'test_results', 'test_pass', 'test_freshness', 'test_integrity'] // WI-2026-0089
  const ARTIFACT = ['artifact_gate', ...(hasTag ? ['tag_points'] : []), 'residue']
  const PREVIEW = ['base_fresh', 'preview_gate', 'residue', ...(hasTag ? ['tag_points'] : [])]
  const s = String(step || '')
  const codeStep = ['design+plan', 'implement', 'reviewing', 'testing', 'planning', 'implementing'].includes(s)
  const codeGroup = s === 'testing' ? [...CODE.slice(0, 3), ...TEST, 'residue'] : CODE
  const codeReason = s === 'testing' ? `step=${s} → 代码级+测试级检查（test_* 确定性测试门禁，报告 P0-3）` : `step=${s} → 代码级检查`
  const releaseStep = ['releasing', 'close', 'done'].includes(s)
  if (!hasProject) {
    if (codeStep) return { checks: codeGroup, reason: codeReason }
    if (releaseStep) return { checks: ARTIFACT, reason: `step=${s} → 产物级检查${hasTag ? '（含 tag）' : ''}` }
    return { checks: ['head_match', 'red_replay', 'tests_green', 'artifact_gate', 'residue'], reason: `step=${s || 'unknown'} → 全部适用检查` }
  }
  if (codeStep) return { checks: codeGroup, reason: codeReason }
  return { checks: PREVIEW, reason: `step=${s || 'unknown'} → 预览闭环检查（artifact_gate/tag_points 仅显式要求合并时加入，见 args.merge）` }
}

function tsOf() { return new Date().toISOString().replace(/[:+]/g, '-') }

/**
 * R-1: each preview_gate round spills to `preview-gate-<hhmmss>[-n].json` so rounds never overwrite
 * each other (same-second collisions get an incremental suffix), plus a `preview-gate.json` compat
 * alias carrying the latest round for existing readers. Retention keeps the newest GATE_KEEP
 * timestamped files (mtime-based) so rounds cannot pile up. Returns the actual file name.
 */
async function spillGateEvidence(ev, payload) {
  const hhmmss = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
  let name = `preview-gate-${hhmmss}.json`
  for (let i = 2; existsSync(ev(name)); i++) name = `preview-gate-${hhmmss}-${i}.json`
  const body = `${JSON.stringify(payload, null, 2)}\n`
  await writeFile(ev(name), body, 'utf8')
  await writeFile(ev('preview-gate.json'), body, 'utf8')
  try {
    const evDir = ev('.')
    const gates = (await readdir(evDir)).filter((f) => /^preview-gate-\d{6}(-\d+)?\.json$/.test(f))
    const aged = await Promise.all(gates.map(async (f) => ({ f, m: (await stat(join(evDir, f))).mtimeMs })))
    for (const { f } of aged.sort((a, b) => b.m - a.m).slice(GATE_KEEP)) {
      await rm(join(evDir, f), { force: true })
    }
  } catch { /* retention is best-effort */ }
  return name
}

/** WI-2026-0018 ①: the runtime capabilities verify consumes, all of them required up front. */
const DEP_KEYS = ['readProject', 'previewStart', 'previewStop', 'probeHealthUntil', 'PREVIEW_READY_TIMEOUT_MAX']

export async function verify(ws, args, deps = {}) {
  // ① seam: the checker layer takes the runtime layer through deps only. Default bindings live at
  // the composition root (index.js VERIFY_DEPS); a missing dep fails fast so tests inject mocks.
  // WI-2026-0019 W1/W4: `runCmd` (shell-command runner) and `platform` are OPTIONAL capabilities
  // with in-module defaults backed by lib/platform.js — injected by tests to mock or force win32.
  const missing = DEP_KEYS.filter((k) => deps[k] === undefined)
  if (missing.length) throw new Error(`ERR_MISSING_DEPS: verify 缺少注入依赖 ${missing.join(', ')}（生产由 index.js 组装 VERIFY_DEPS，测试注入 mock）`)
  const { readProject, previewStart, previewStop, probeHealthUntil, PREVIEW_READY_TIMEOUT_MAX } = deps
  const platform = deps.platform ?? process.platform
  const runCmd = deps.runCmd ?? ((cmd, cwd) => runShell(cmd, cwd, platform))
  const dir = join(ws, 'tickets', args.id)
  const ev = (f) => join(dir, 'evidence', f)
  const read = async (f) => (existsSync(ev(f)) ? readFile(ev(f), 'utf8') : '')
  // WI-2026-0018 ②: TICKET.md frontmatter semantics live in one place — ticket-store's
  // parseFrontmatter — instead of this module's private regex copy (deleted). Same IO as
  // before (one readFile), same { fm } shape for the lookups below.
  const ticketFile = join(dir, 'TICKET.md')
  const fmParsed = existsSync(ticketFile) ? parseFrontmatter(await readFile(ticketFile, 'utf8')) : null
  const t = fmParsed ? { fm: fmParsed.fm } : null
  // WI-2026-0014 (V13): a ticket with a prepared code/ copy runs every git/test step inside it.
  const codeRoot = join(ws, 'tickets', args.id, 'code')
  const repo = existsSync(codeRoot) ? codeRoot : t?.fm.repo
  const branch = args.branch_override || t?.fm.branch || `wi/${args.id}`
  const project = t?.fm.project ? await readProject(ws, t.fm.project) : null
  const prod = project?.prodBranch || args.main || 'main' // V5: project prodBranch wins; args.main stays the old fallback
  const testCmd = args.test_cmd || 'npm test'
  // Checks to run: explicit `checks`, or auto-selected by the ticket's current step (ROADMAP 6.2)
  // so the dispatcher need not remember which group belongs to which step.
  const step = args.step_override || t?.fm.step
  const hasTag = !!args.tag
  const auto = pickChecks(step, { hasRed: !!args.has_red, hasTag, hasProject: !!project })
  const explicit = Array.isArray(args.checks) && args.checks.length > 0
  const wanted = new Set(explicit ? args.checks : auto.checks)
  if (args.merge === true) wanted.add('artifact_gate') // 显式要求合并时 artifact_gate 加入（设计 §8）
  const on = (c) => wanted.has(c)
  const results = []

  if (!repo || !existsSync(repo)) {
    return { id: args.id, pass: false, results: [], error: `repo 不存在或未在 frontmatter 指定：${repo}` }
  }
  const git = (...a) => run('git', a, repo)
  // WI-2026-0097 (engine-r1/P-1): 默认命令「子目录探测」——args.test_cmd 未显式传入时，在 repo 内
  // 就近定位最近的 package.json（根优先，其次一层子目录字典序），npm test 在其所在目录执行；
  // 显式 test_cmd 仍最高优先级不探测（向后兼容）；根仓与无 package.json 仓回退根 → 行为不变。
  const testDir = args.test_cmd ? repo : nearestPackageDir(repo)
  const npm = () => runCmd(testCmd, testDir)

  const delivery = await read('code-delivery.md')
  const deliveryHead = sha(fieldFromMarkdown(delivery, 'head_commit')) || sha(delivery)
  // WI-2026-0089 (0088 K-2 顺带核): 多行 RED 列表逐个收集（单行主格式不变）。
  const deliveryReds = redCommitsFrom(delivery)

  if (on('head_match')) {
    // `^{commit}` guards against an annotated-tag name landing in the branch field (WI-0002 K-3): rev-parse would return the tag object.
    const r = await git('rev-parse', `${branch}^{commit}`)
    const actual = sha(r.stdout)
    results.push({ check: 'head_match', pass: !!actual && actual === deliveryHead, detail: `code-delivery=${deliveryHead?.slice(0, 12) || '?'} · ${branch}=${actual?.slice(0, 12) || r.stderr.trim()}` })
  }

  if (on('red_replay')) {
    if (!deliveryReds.length) results.push({ check: 'red_replay', pass: true, detail: '未标注 RED 提交（纯文档/版本号改动可无）', skipped: true })
    else {
      const tmp = await mkdtemp(join(tmpdir(), 'aw-red-'))
      try {
        const notes = []
        let lastOut = ''
        let addFail = ''
        let anyPassed = false
        for (const red of deliveryReds) {
          const add = await git('worktree', 'add', '--detach', tmp, red)
          if (add.code !== 0) { addFail = `worktree add 失败：${head(add.stderr)}`; notes.push(`${red.slice(0, 12)} ${addFail}`); break }
          const r = await npmIn(tmp, testCmd, runCmd)
          lastOut = r.stdout + r.stderr
          if (r.code === 0) anyPassed = true // RED 上测试通过 = 预期失败却通过
          notes.push(`${red.slice(0, 12)} 上 ${testCmd} → exit ${r.code}${r.code === 0 ? '（预期失败却通过了）' : ''}`)
          // 逐个 RED 复用同一 tmp 路径：跑完即拆，下一个 RED 重新 add（否则第二次 add 报 already exists）。
          await git('worktree', 'remove', '--force', tmp).catch(() => {})
        }
        const pass = !addFail && !anyPassed && notes.length === deliveryReds.length
        results.push({
          check: 'red_replay',
          pass,
          detail: addFail && deliveryReds.length === 1 ? addFail
            : deliveryReds.length === 1 ? `RED ${notes[0]}；${head(pickSummary(lastOut), 160)}`
            : `RED×${deliveryReds.length}（多行 RED 列表逐个复放，全部须按预期失败）：${notes.join('；')}`,
        })
      } finally {
        await git('worktree', 'remove', '--force', tmp).catch(() => {})
        await git('worktree', 'prune').catch(() => {})
        await rm(tmp, { recursive: true, force: true }).catch(() => {})
      }
    }
  }

  if (on('tests_green')) {
    const co = await git('rev-parse', 'HEAD')
    const br = await git('rev-parse', `${branch}^{commit}`)
    const onBranch = sha(co.stdout) === sha(br.stdout)
    const r = onBranch ? await npm() : await { code: -1, stdout: '', stderr: `HEAD 不在 ${branch} 上（HEAD=${sha(co.stdout)?.slice(0, 12)}），未运行` }
    // 子目录自动定位时 detail 标注实际落点（0082 K-1 的 ENOENT 假失败曾无法从 detail 看出原因）。
    const where = testDir === repo ? '' : ` @ ${relative(repo, testDir)}`
    results.push({ check: 'tests_green', pass: r.code === 0, detail: `${testCmd}${where} → exit ${r.code}；${head(pickSummary(r.stdout + r.stderr), 160)}` })
  }

  // ── WI-2026-0089 (报告 P0-3)：测试级确定性门禁（testing 步自动并入；显式 checks 可单选）──
  // 数据源：evidence/test/cases.json（0087 T1 用例契约）+ evidence/test/results.json（0088 T2 结果
  // 总账，单一写方 ticket_test）+ registry.json（DEF 台账）。docs-only/旧票（两者均缺）→ 整组
  // skipped 不误报——兼容口径与 testGate/ticketTest 的降级语义一致。
  const casesPath = join(dir, 'evidence', 'test', 'cases.json')
  const resultsPath = join(dir, 'evidence', 'test', 'results.json')
  const hasCasesF = existsSync(casesPath)
  const hasResultsF = existsSync(resultsPath)
  const testSelected = ['test_cases', 'test_results', 'test_pass', 'test_freshness', 'test_integrity'].some(on)
  const testSkip = { pass: true, skipped: true, detail: '无 evidence/test/ 测试产物（cases.json/results.json 均缺）→ 按 step 跳过（docs-only/旧票兼容，WI-2026-0089）' }
  let casesRaw = ''
  let resultsRaw = ''
  let tCases = null
  let tResults = null
  let casesErr = ''
  let resultsErr = ''
  if (testSelected) {
    if (hasCasesF) { casesRaw = await readFile(casesPath, 'utf8'); try { tCases = JSON.parse(casesRaw) } catch (e) { casesErr = String(e?.message ?? e).slice(0, 160) } }
    if (hasResultsF) { resultsRaw = await readFile(resultsPath, 'utf8'); try { tResults = JSON.parse(resultsRaw) } catch (e) { resultsErr = String(e?.message ?? e).slice(0, 160) } }
  }
  const hasTestArtifact = hasCasesF || hasResultsF
  // AC 清单回退链与 testGate 同源：evidence/prd.md → TICKET.md 正文（无 PRD 的票从验收标准取编号）。
  const acText = testSelected ? ((await read('prd.md')) || fmParsed?.body || '') : ''
  const acUniverse = extractAcIds(acText)

  if (on('test_cases')) {
    if (!hasTestArtifact) results.push({ check: 'test_cases', ...testSkip })
    else if (!hasCasesF) results.push({ check: 'test_cases', pass: false, detail: '缺 evidence/test/cases.json——用例契约是 AC 覆盖与结果总账的权威清单，先用例后执行（0087 T1 契约）；跑 `node lib/test-gate.js <ws> <id>` 生成并过门禁' })
    else if (casesErr) results.push({ check: 'test_cases', pass: false, detail: `evidence/test/cases.json 解析失败：${casesErr}——先修复清单再测（ticket_test 拒绝基于损坏清单写账）` })
    else {
      const res = checkCases(tCases, { acText: acText || undefined, expectedTicket: args.id })
      const bad = res.checks.filter((c) => !c.pass)
      results.push({ check: 'test_cases', pass: res.pass, detail: res.pass
        ? res.checks.map((c) => `${c.check}:${c.skipped ? 'skip' : '✓'}`).join(' ')
        : bad.map((c) => `${c.check}: ${head(c.detail, 200)}`).join('；') })
    }
  }

  if (on('test_results')) {
    if (!hasTestArtifact) results.push({ check: 'test_results', ...testSkip })
    else if (!hasResultsF) results.push({ check: 'test_results', pass: false, detail: '缺 evidence/test/results.json——用例结果未逐条上报（ticket_test report 单一写方，手改无效）' })
    else if (resultsErr) results.push({ check: 'test_results', pass: false, detail: `evidence/test/results.json 解析失败：${resultsErr}（ERR_BAD_RESULTS 口径——总账只能由 ticket_test 写；人工修复或删除后重新上报，本工具拒绝静默覆盖）` })
    else {
      const covered = checkCaseIdCovered(tCases, tResults)
      const quality = await resultsQualityProblems(tResults, dir)
      const problems = [
        ...(!hasCasesF ? ['cases.json 缺失——在册清单为空，全部结果计清单外（先修 test_cases）'] : []),
        ...(!covered.pass ? [covered.detail] : []),
        ...quality,
      ]
      results.push({ check: 'test_results', pass: problems.length === 0, detail: problems.join('；') || `${covered.detail}；failed/skipped 有理由、passed/failed 有证据（evidence 存在且非空，或 report 摘要）` })
    }
  }

  if (on('test_pass')) {
    if (!hasTestArtifact) results.push({ check: 'test_pass', ...testSkip })
    else {
      // AC 通过覆盖：每个 AC ≥1 个结果为 passed 的覆盖用例（skipped/failed 不计——不做降级通过）。
      const byNorm = new Map((Array.isArray(tResults?.results) ? tResults.results : []).map((r) => [normCaseId(r?.caseId), r]))
      const acPassed = new Set()
      for (const c of casesOf(tCases)) {
        if (byNorm.get(normCaseId(c?.id))?.status === 'passed') {
          for (const raw of Array.isArray(c?.covers) ? c.covers : []) acPassed.add(normAc(raw))
        }
      }
      const acMissing = acUniverse.filter((a) => !acPassed.has(a))
      const failedCases = (Array.isArray(tResults?.results) ? tResults.results : []).filter((r) => r?.status === 'failed').map((r) => String(r?.caseId ?? '?'))
      const reg = await readOpenBlockingDefs(dir)
      const problems = [
        ...(acUniverse.length && acMissing.length ? [`AC 通过覆盖缺失（每 AC 须 ≥1 通过用例，不做降级通过）：${acMissing.join('、')}`] : []),
        ...(failedCases.length ? [`failed 用例在册（失败即 FAIL，无降级）：${failedCases.join('、')}`] : []),
        ...(reg.parseError ? [`registry.json 解析失败（无法核对 open DEF，先人工修复）：${reg.parseError}`] : []),
        ...(reg.defs.length ? [`open major DEF（registry）：${reg.defs.join('、')}`] : []),
      ]
      results.push({ check: 'test_pass', pass: problems.length === 0, detail: problems.join('；')
        || `全部${acUniverse.length ? ` ${acUniverse.length} 个` : ''} AC ≥1 通过用例；无 failed；无 open major DEF${reg.registryMissing ? '（无 registry.json）' : ''}${acUniverse.length ? '' : '（无 AC 清单输入，AC 覆盖子项跳过）'}` })
    }
  }

  if (on('test_freshness')) {
    if (!hasTestArtifact) results.push({ check: 'test_freshness', ...testSkip })
    else if (!hasResultsF || resultsErr) results.push({ check: 'test_freshness', pass: true, skipped: true, detail: `results.json ${!hasResultsF ? '不存在' : '不可解析'}，新鲜度无从比对（由 test_results 判红）` })
    else {
      const parts = [] // [true|false|null, detail]：null = 子项不适用（旧账本兼容），不判红
      const hr = await git('rev-parse', `${branch}^{commit}`)
      const headSha = sha(hr.stdout)
      if (typeof tResults.head_commit === 'string' && tResults.head_commit.trim()) {
        parts.push(headSha && tResults.head_commit.trim() === headSha
          ? [true, `results.head_commit=${tResults.head_commit.slice(0, 12)} == ${branch} HEAD=${headSha.slice(0, 12)}`]
          : [false, headSha
            ? `results.head_commit=${String(tResults.head_commit).slice(0, 12)} ≠ ${branch} HEAD=${headSha.slice(0, 12)}——分支在最近一次上报后又前进（返工/改码后未重跑）`
            : `${branch} rev-parse 失败：${head(hr.stderr)}`])
      } else {
        parts.push([null, 'results 无 head_commit（T2 旧账本），该子项跳过'])
      }
      if (hasCasesF && typeof tResults.cases_hash === 'string' && tResults.cases_hash.trim()) {
        parts.push(tResults.cases_hash.trim() === sha256(casesRaw)
          ? [true, 'cases_hash 一致（cases.json 自最近一次上报未改动）']
          : [false, 'cases_hash 不一致——cases.json 在最近一次上报后被改动，须定向重跑并重新上报'])
      } else if (hasCasesF) {
        parts.push([null, 'results 无 cases_hash（T2 旧账本），cases.json 改动检测跳过'])
      }
      const stale = parts.filter(([v]) => v === false)
      results.push({ check: 'test_freshness', pass: stale.length === 0, detail: (stale.length ? stale : parts).map(([, d]) => d).join('；') })
    }
  }

  if (on('test_integrity')) {
    if (!hasTestArtifact) results.push({ check: 'test_integrity', ...testSkip })
    else {
      const details = []
      let pass = true
      let skipped = false
      const base = t?.fm.base_commit
      if (!base) { skipped = true; details.push('frontmatter 无 base_commit，改动范围无从计算（跳过）') }
      else {
        const d = await git('diff', '--name-only', `${base}..${branch}`)
        if (d.code !== 0) { pass = false; details.push(`git diff ${base.slice(0, 12)}..${branch} 失败：${head(d.stderr)}`) }
        else {
          const files = d.stdout.split('\n').map((s) => s.trim()).filter(Boolean)
          const biz = files.filter(isBusinessFile)
          if (!biz.length) details.push(`改动 ${files.length} 个文件无业务代码（测试/文档/清单类），无需 RED 标注`)
          else if (deliveryReds.length) details.push(`业务代码改动 ${biz.length} 个文件，RED 已标注（${deliveryReds.map((s) => s.slice(0, 12)).join('、')}）`)
          else { pass = false; details.push(`改动含业务代码（${biz.slice(0, 6).join('、')}${biz.length > 6 ? ` 等 ${biz.length} 个` : ''}）但 code-delivery.md 未标注 RED 提交——TDD 先红后绿必须可复放（补 RED 标注；纯文档/版本号改动可不标）`) }
        }
      }
      // WI-2026-0092 (报告 AW-T5)：修复护栏顺带检查——evidence/test/.snapshots/ 存在 *.before 快照时
      // 逐快照跑 lib/test-diff-guard.js（五类作弊机械拦截）；任一 block → test_integrity 判红。
      // 无快照 → 行为与 0089 版本逐字节一致（契约 C-3）。
      const snapsDir = join(dir, 'evidence', 'test', '.snapshots')
      if (existsSync(snapsDir)) {
        const snaps = (await readdir(snapsDir, { withFileTypes: true })).filter((e) => e.isDirectory() && e.name.endsWith('.before')).map((e) => e.name)
        for (const name of snaps) {
          const cid = name.replace(/\.before$/, '')
          try {
            const g = await guardFix({ ticketDir: dir, caseId: cid, snapshotDir: join(snapsDir, name) })
            if (!g.pass) {
              pass = false
              details.push(`修复护栏 diff-guard ${cid}：${g.issues.filter((i) => i.severity === 'block').map((i) => `${i.kind}${i.file ? `(${i.file})` : ''}`).join('、')}——修后脚本含五类作弊，本轮修复作废（恢复快照重修）`)
            } else details.push(`修复护栏 diff-guard ${cid} 全过（${g.issues.length} 条 warning）`)
          } catch (e) {
            pass = false
            details.push(`修复护栏 diff-guard ${cid} 执行失败：${head(String(e?.message ?? e), 160)}`)
          }
        }
      }
      results.push({ check: 'test_integrity', pass, ...(skipped ? { skipped: true } : {}), detail: details.join('；') })
    }
  }

  if (on('base_fresh')) {
    const base = t?.fm.base_commit
    if (!base) results.push({ check: 'base_fresh', pass: true, skipped: true, detail: 'frontmatter 无 base_commit' })
    else {
      const r = await git('merge-base', '--is-ancestor', base, prod)
      if (r.code === 0) results.push({ check: 'base_fresh', pass: true, detail: `${base.slice(0, 12)} 仍是 ${prod} 祖先（fresh）` })
      else if (r.code === 1 && !r.stderr.trim()) results.push({ check: 'base_fresh', pass: true, warningOnly: true, detail: `${base.slice(0, 12)} 落后/偏离 ${prod}——需 rebase 后重验（交付报告必须写明）` })
      else results.push({ check: 'base_fresh', pass: false, detail: `merge-base 失败：${head(r.stderr)}` })
    }
  }

  let gateUrl
  let gateEvidence
  if (on('preview_gate')) {
    if (!project?.preview) {
      results.push({ check: 'preview_gate', pass: true, skipped: true, detail: '无项目/未配置预览四件套' })
    } else {
      // Execution order (V8): install → build → test → start → health. verify finally stops the
      // preview whatever the outcome (DR-3): unattended verification must not leak processes.
      const pv = project.preview
      const steps = []
      const logs = []
      for (const name of ['install', 'build', 'test']) {
        const cmd = String(pv[name] || '')
        if (!cmd) { steps.push({ name, skipped: true, pass: true, detail: '未配置，跳过' }); continue }
        const r = await runCmd(cmd, repo) // W1: preview install/build/test go through the platform shell
        steps.push({ name, cmd, exit: r.code, pass: r.code === 0, detail: head(r.stdout + r.stderr, 200) })
        try {
          await writeFile(ev(`preview-${name}.log`), `${r.stdout}\n--stderr--\n${r.stderr}`.slice(-800), 'utf8')
          logs.push(`evidence/preview-${name}.log`)
        } catch { /* evidence spill is best-effort */ }
      }
      let started = null
      let stopNote = '未 start，无可停进程'
      try {
        const startCmd = String(pv.start || '')
        const health = String(pv.health || '')
        if (!startCmd) {
          steps.push({ name: 'start', skipped: true, pass: true, detail: /^https?:\/\//.test(health) ? '无 start 命令，health 将对 URL 直连失败' : '未配置，跳过' })
        } else {
          started = await previewStart(ws, args.id, {})
          steps.push({ name: 'start', pass: !!started.pid && started.running !== false, pid: started.pid, port: started.port, reused: !!started.reused, detail: started.reused ? `复用运行中实例（pid=${started.pid}，用户/看板先起）` : started.detail })
          if (!health) steps.push({ name: 'health', skipped: true, pass: true, detail: '未配置 health，跳过' })
          else {
            const url = /^https?:\/\//.test(health) ? health.replace(/\{port\}/g, String(started.port)) : undefined
            if (url) gateUrl = url
            // DEF-1 (QA E2E-6a): `healthy` only exists after a fresh start's own poll. A reused
            // instance (user/dashboard started it) or readyTimeout=0 leaves it undefined — probe
            // the running server independently (URL fetch 2xx / command exit 0, deadline
            // readyTimeout) instead of faking a red.
            let healthy = started.healthy === true
            let healthDetail
            if (started.healthy === undefined) {
              // R-3 (WI-2026-0015): probe deadline is clamped to the verify upper bound — a
              // pathological readyTimeout can no longer legally hold verify hostage.
              const gateDeadline = Math.min(Number(pv.readyTimeout) > 0 ? Number(pv.readyTimeout) : 30000, PREVIEW_READY_TIMEOUT_MAX)
              const probed = await probeHealthUntil(health, url, repo, gateDeadline)
              healthy = probed.ok
              healthDetail = healthy
                ? `health OK（${started.reused ? '复用运行中实例，独立探测' : '独立探测'}）${url ? ' ' + url : ''}`
                : `独立探测未通过（deadline ${gateDeadline}ms，钳制上界 ${PREVIEW_READY_TIMEOUT_MAX}ms）${url ? '：' + url : ''}${started.detail ? '；' + started.detail : ''}`
            } else {
              healthDetail = healthy ? `health OK${url ? ' ' + url : ''}` : (started.detail || 'health 未通过')
            }
            steps.push({ name: 'health', pass: healthy, ...(url ? { url } : {}), ...(started.reused ? { reused: true } : {}), detail: healthDetail })
          }
        }
      } catch (err) {
        steps.push({ name: 'start', pass: false, detail: head(String((err && err.message) || err), 200) })
      } finally {
        // Stop only what verify itself started (stop precondition: !reused, DEF-1). A reused
        // instance was started by the user/dashboard — it is their asset and must survive the gate,
        // green or red; a verify-owned server is always collected (DR-3, mutation-locked).
        if (started) {
          if (started.reused) stopNote = `复用运行中实例（pid=${started.pid}），未 stop——stop 前置条件：!reused，预览是用户资产`
          else { await previewStop(ws, args.id).catch(() => {}); stopNote = `verify 自起（pid=${started.pid}），finally 已 stop` }
        }
      }
      const gatePass = steps.every((s) => s.pass)
      const stop = { ran: !!started && !started.reused, reused: !!(started && started.reused), detail: stopNote }
      try {
        gateEvidence = await spillGateEvidence(ev, { at: new Date().toISOString(), project: project.id, steps, url: gateUrl, logs, stop })
      } catch { /* best-effort */ }
      const stopTag = started ? (started.reused ? 'skip(复用用户资产，未 stop)' : '✓(自起自停)') : 'skip(未 start)'
      results.push({ check: 'preview_gate', pass: gatePass, detail: steps.map((s) => `${s.name}:${s.skipped ? 'skip' : s.pass ? '✓' : '✗'}`).join(' ') + ` · stop:${stopTag}` })
    }
  }

  if (on('artifact_gate')) {
    const d = await git('diff', deliveryHead || 'HEAD', prod, '--stat')
    const ta = await git('rev-parse', `${deliveryHead || 'HEAD'}^{tree}`)
    const tb = await git('rev-parse', `${prod}^{tree}`)
    const sameTree = sha(ta.stdout) && sha(ta.stdout) === sha(tb.stdout)
    results.push({ check: 'artifact_gate', pass: d.code === 0 && d.stdout.trim() === '' && !!sameTree, detail: `diff --stat ${d.stdout.trim() ? '非空' : '空'}；tree ${sameTree ? '相同' : '不同'}（${head(ta.stdout.trim(), 12)} vs ${head(tb.stdout.trim(), 12)}）` })
  }

  if (on('tag_points') && args.tag) {
    const tc = await git('rev-parse', `${args.tag}^{commit}`)
    // A release tag points at the merge commit on the production branch, not at the branch head.
    const prodSha = sha((await git('rev-parse', `${prod}^{commit}`)).stdout)
    results.push({ check: 'tag_points', pass: !!prodSha && sha(tc.stdout) === prodSha, detail: `${args.tag}^{commit}=${sha(tc.stdout)?.slice(0, 12) || tc.stderr.trim()} · ${prod}=${prodSha?.slice(0, 12)}` })
  }

  if (on('no_deps')) {
    const pj = join(repo, 'package.json')
    if (!existsSync(pj)) results.push({ check: 'no_deps', pass: true, detail: '无 package.json', skipped: true })
    else {
      try {
        const j = JSON.parse(await readFile(pj, 'utf8'))
        const n = Object.keys(j.dependencies || {}).length + Object.keys(j.devDependencies || {}).length
        results.push({ check: 'no_deps', pass: n === 0, detail: n === 0 ? 'dependencies/devDependencies 为空' : `有 ${n} 个依赖`, warningOnly: true })
      } catch { results.push({ check: 'no_deps', pass: false, detail: 'package.json 解析失败' }) }
    }
  }

  if (on('residue')) {
    const wt = await git('worktree', 'list', '--porcelain')
    const wtCount = (wt.stdout.match(/^worktree /gm) || []).length
    const tmps = existsSync(tmpdir()) ? (await import('node:fs/promises')).readdir(tmpdir()).then((l) => l.filter((x) => /^(aw-red-|wi-)/.test(x))) : []
    // W4 (WI-2026-0019): pgrep is POSIX-only. On win32 the proc check degrades to skip+warning
    // (disclosed in detail — never silently) while the worktree/tmp checks still run; the whole
    // result is warningOnly so an unrunnable check cannot hard-block Windows verification.
    const isWin = platform === 'win32'
    let procNote = '无'
    let cleanProc = true
    if (!isWin) {
      const procs = await runCmd("pgrep -fl 'src/serv[e]r\\.js|npm st[a]rt' || true", repo)
      cleanProc = procs.stdout.trim() === ''
      procNote = procs.stdout.trim() ? head(procs.stdout.trim().split('\n').join(' | '), 120) : '无'
    } else {
      procNote = 'tasklist 检查 Windows 暂缺，skip（pgrep 为 POSIX-only）'
    }
    const cleanWt = wtCount <= 1 && (await tmps).length === 0
    results.push({ check: 'residue', pass: cleanWt && cleanProc, ...(isWin ? { warningOnly: true } : {}), detail: `worktrees=${wtCount}；tmp=${(await tmps).join(',') || '无'}；server 进程=${procNote}` })
  }

  const pass = results.every((r) => r.pass || r.warningOnly)
  const out = { id: args.id, pass, results, failed: results.filter((r) => !r.pass && !r.warningOnly).map((r) => r.check), ...(explicit ? {} : { autoChecks: { step, checks: auto.checks, reason: auto.reason } }) }
  if (gateUrl) out.previewUrl = gateUrl
  if (gateEvidence) out.previewGateLog = `evidence/${gateEvidence}` // R-1: pointer to the actual round file
  // ROADMAP 10.6 evidence spill: full log to disk, return summary + locator (course 12: 大块内容只进线索不进全文).
  try {
    if (delivery || results.length) {
      const spill = join(dir, 'evidence', `verify-${(deliveryHead || tsOf()).slice(0, 12)}.log`)
      await writeFile(
        spill,
        JSON.stringify({ id: args.id, at: new Date().toISOString(), head: deliveryHead, branch, prodBranch: prod, tag: args.tag, step, autoChecks: auto.checks, pass, results }, null, 2) + '\n',
        'utf8')
      out.evidenceLog = `evidence/verify-${(deliveryHead || tsOf()).slice(0, 12)}.log`
    }
  } catch { /* spill is best-effort */ }
  return out
}

async function npmIn(cwd, testCmd, runCmd) { return runCmd(testCmd, cwd) }
// WI-2026-0097 (engine-r1/P-1): repo 内「最近 package.json」定位——根有则取根；否则一层子目录按
// 字典序取第一个含 package.json 者；都没有（含 root 不可读防御）→ 原样返回 root，行为不变。
// 只探测默认命令（未显式传 test_cmd）——显式命令的 cwd 语义是既有契约，不得改写。
function nearestPackageDir(root) {
  if (existsSync(join(root, 'package.json'))) return root
  try {
    for (const name of readdirSync(root).sort()) {
      if (existsSync(join(root, name, 'package.json'))) return join(root, name)
    }
  } catch { /* root 不可读 → 回退 root（随后的执行会如实报错） */ }
  return root
}
function pickSummary(s) {
  const m = s.match(/ℹ (tests|pass|fail) \d+/g) || s.match(/\d+ passed|\d+ failed/gi) || []
  return m.join(' ') || s.trim().split('\n').slice(-2).join(' ')
}
