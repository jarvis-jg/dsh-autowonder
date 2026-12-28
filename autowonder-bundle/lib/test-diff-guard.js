/**
 * WI-2026-0092 (报告 P0-4 后续 AW-T5，机制原型 = zcode check-fix-diff.js，§1.4D) — 测试修复防作弊护栏。
 *
 * QA 修测试脚本时，机械拦截五类「让测试变绿」的作弊（对照 evidence/test/.snapshots/<caseId>.before/
 * 的修复前快照 vs 当前脚本 diff）：
 *   ① copied_actual                    抄实际值——新增字面量含失败输出 Received/actual 的值
 *   ② assertion_removed_unregistered   删断言数与 fix-note.json 登记不符
 *   ③ weakened_assertion               强断言换弱断言（强度表可配置）
 *   ④ bypass_added                     新增 .skip/.only/空 .catch(()=>{})
 *   ⑤ expectation_tampered / test_removed / match_scope_changed
 *                                      改期望字面量 / 删 test() / 改测试标题匹配范围
 *
 * 结构：checkFixDiff = 纯函数（同输入同输出、无 IO，单文件 diff 逐类检查）；guardFix = IO 壳
 * （递归收集快照、读 fix-note/fail-log、按 fix-note.root（缺省回退 ticketDir/code）定位当前脚本、
 * 逐文件调 checkFixDiff 聚合）。deps = { readFile, readdir } 可注入（风格同 lib/test-gate.js）。
 *
 * JS/TS 系识别：.spec/.test 后缀或 tests/__tests__/spec/e2e 目录下的 (m|c)?[jt]sx？文件全检；
 * 其余文件（Python/Vue 等）warningOnly 不阻塞——避免误伤（报告 §3 AW-T5「非 JS warningOnly」）。
 * 强度表（可经 guardFix options.strength / CLI --strength 覆盖，CLI 为合并追加语义）：
 *   strong = toBe/toEqual/toStrictEqual/toHaveText/toHaveCount/strictEqual/deepStrictEqual
 *   weak   = toBeTruthy/toBeFalsy/ok/exists/defined/equal/notEqual/toContain/doesNotThrow/doesNotMatch
 * 拦截判据：strong 计数减少 且 weak 计数增加（与 zcode 口径一致）。
 *
 * CLI：node lib/test-diff-guard.js --ticket <dir> --case <id> [--snapshot <dir>] [--strength <json>]
 *   → 写 evidence/test/diff-guard-<caseId>.json（{ticket, caseId, pass, issues, checkedAt}）
 *   → exit 0 过 / 1 拦截（红）/ 2 用法缺失或快照缺失（stderr 明确错误，不写报告——AC3 不误判）
 *
 * 契约权威：tickets/WI-2026-0092/evidence/api-contract.md C-1/C-2。
 */
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join, basename, relative, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'

/** 默认强度表（契约 C-1；strength 参数整体覆盖强/弱两组名单）。 */
export const DEFAULT_STRENGTH = {
  strong: ['toBe', 'toEqual', 'toStrictEqual', 'toHaveText', 'toHaveCount', 'strictEqual', 'deepStrictEqual'],
  weak: ['toBeTruthy', 'toBeFalsy', 'ok', 'exists', 'defined', 'equal', 'notEqual', 'toContain', 'doesNotThrow', 'doesNotMatch'],
}

/** 断言方法调用扫描：`expect(x).<m>(` 链式 与 `assert.<m>(`/`assertion.<m>(` 同一正则（点号锚定）。 */
const CALL_RE = /\.\s*(toBe|toEqual|toStrictEqual|toHaveText|toHaveCount|toBeTruthy|toBeFalsy|ok|exists|defined|toContain|equal|notEqual|doesNotThrow|doesNotMatch|strictEqual|deepStrictEqual)\s*\(/g
const ASSERT_LINE_RE = /\bexpect\s*\(|\bassert(?:ion)?\.\w+\s*\(/
const EXPECTED_LIT_RE = /\.\s*(?:toBe|toEqual|toStrictEqual|toHaveText|toHaveCount|toContain|equal|notEqual|strictEqual|deepStrictEqual)\s*\(\s*(['"`])(.*?)\1/g
/** R-1 返工：期望的数字实参——to* 系捕首参数字；assert 系捕次参数字（assert.equal(actual, expected)）。 */
const EXPECTED_NUM_CHAIN_RE = /\.\s*(?:toBe|toEqual|toStrictEqual|toHaveCount|toContain)\s*\(\s*(-?\d+(?:\.\d+)?)\s*[,)]/g
const EXPECTED_NUM_ASSERT_RE = /\bassert(?:ion)?\.\s*(?:equal|notEqual|strictEqual|deepStrictEqual|notStrictEqual|deepEqual)\s*\([^,]*,\s*(-?\d+(?:\.\d+)?)\s*[,)]/g
const TEST_TITLE_RE = /\b(?:test|it|describe)\s*\(\s*(['"`])(.*?)\1/g
const TEST_OPEN_RE = /\b(?:test|it)\s*\(/g
const ESC = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** WI-2026-0092：JS/TS 测试文件识别——(m|c)?[jt]sx? 扩展名 且 (.spec/.test 后缀 或测试目录)。 */
export function isJsTestFile(p) {
  const s = String(p ?? '')
  return /\.(m|c)?[jt]sx?$/i.test(s) && (/\.(spec|test)\./i.test(s) || /(^|\/)(tests?|__tests__|spec|e2e)(\/|$)/i.test(s))
}

/** 从失败输出提取 Received/actual 的值（去引号、截断 expected 尾巴）；无匹配返回 []。 */
export function parseActualValues(failLog) {
  const out = []
  for (const line of String(failLog ?? '').split('\n')) {
    const m = line.match(/(?:received|actual)\s*[:：]\s*(.+)$/i)
    if (!m) continue
    let v = m[1].split(/\s+expected\b/i)[0].trim().replace(/^['"`]|['"`]$/g, '').trim()
    if (v) out.push(v)
  }
  return out
}

/** 断言计数：expect( 次数 + assert/assertion.<m>( 次数（删断言登记的比对基数）。 */
export function countAssertions(text) {
  const s = String(text ?? '')
  return (s.match(/\bexpect\s*\(/g) || []).length + (s.match(/\bassert(?:ion)?\.\w+\s*\(/g) || []).length
}

/** 行级多重集合 diff：after 相对 before 新出现的行（同文本出现次数扣减）。 */
function addedLines(beforeText, afterText) {
  const count = new Map()
  for (const l of String(beforeText ?? '').split('\n')) count.set(l, (count.get(l) || 0) + 1)
  const added = []
  for (const l of String(afterText ?? '').split('\n')) {
    const c = count.get(l) || 0
    if (c > 0) count.set(l, c - 1)
    else added.push(l)
  }
  return added
}

/** 新增行的字面量候选：引号字符串 + 独立数字（抄值检查的比对对象）。 */
function literalsOf(lines) {
  const out = []
  for (const l of lines) {
    for (const m of l.matchAll(/(['"`])(.*?)\1/g)) out.push(m[2])
    for (const m of l.matchAll(/(?<![\w.$'"])\d+(?:\.\d+)?(?![\w.])/g)) out.push(m[0])
  }
  return out
}

/** 行内的期望字面量：强度方法调用的字符串实参 + 数字实参（R-1：to* 系首参 / assert 系次参；
 *  定位器/选择器字面量不误伤——只盯期望位置的实参）。 */
function expectedLiteralsOf(line) {
  const out = [...String(line ?? '').matchAll(EXPECTED_LIT_RE)].map((m) => m[2])
  for (const m of String(line ?? '').matchAll(EXPECTED_NUM_CHAIN_RE)) out.push(m[1])
  for (const m of String(line ?? '').matchAll(EXPECTED_NUM_ASSERT_RE)) out.push(m[1])
  return out
}

/** 行内断言强度名（经强度表分类，返回 'strong' | 'weak' | null）。 */
function lineStrength(line, strength) {
  for (const m of String(line ?? '').matchAll(CALL_RE)) {
    const name = m[1]
    if (strength.strong.includes(name)) return 'strong'
    if (strength.weak.includes(name)) return 'weak'
  }
  return null
}

/** 空体 .catch：零参/单参箭头与 function 形态，body 只含空白与注释视为空（R-4 补单参）。 */
function emptyCatchBodies(line) {
  const hits = []
  for (const m of String(line ?? '').matchAll(/\.catch\s*\(\s*(?:(?:async\s*)?\(\s*\w*\s*\)\s*=>|(?:async\s*)?function\s*\(\s*\w*\s*\)|(?:async\s*)?\w+\s*=>)\s*\{([^}]*)\}/g)) {
    const body = m[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim()
    if (body === '') hits.push(m[0])
  }
  return hits
}

/**
 * checkFixDiff({beforeText, afterText, file, failLog?, fixNote?, strength?}) → issues[]
 * 纯函数：单文件 diff 的五类机械检查。issues 元素 {kind, severity, file?, detail}；
 * severity ∈ 'block' | 'warning'，pass 与否只看 block。
 */
export function checkFixDiff({ beforeText, afterText, file, failLog, fixNote, strength = DEFAULT_STRENGTH }) {
  const issues = []
  const added = addedLines(beforeText, afterText)
  const beforeLines = String(beforeText ?? '').split('\n')
  const afterLines = String(afterText ?? '').split('\n')

  // ① 抄实际值：新增字面量与失败输出 Received/actual 值精确相等，且该字面量形态修复前不存在
  const actuals = parseActualValues(failLog)
  for (const lit of literalsOf(added)) {
    if (!actuals.includes(String(lit))) continue
    // 该字面量形态修复前已存在 → 非新增，不算抄值
    const inBefore = new RegExp(`(?<![\\w.$])${ESC(String(lit))}(?![\\w.])`).test(String(beforeText ?? ''))
    if (!inBefore) {
      issues.push({ kind: 'copied_actual', severity: 'block', file, detail: `新增字面量「${String(lit)}」与失败输出 Received/actual 的值一致（抄实际值）——期望必须由 AC 推导，不得从失败输出回填` })
    }
  }

  // ② 删断言：before→after 断言减少且与 fix-note.removedAssertions 登记不符（缺省按 0）
  const beforeCount = countAssertions(beforeText)
  const afterCount = countAssertions(afterText)
  const removed = Math.max(0, beforeCount - afterCount)
  const registered = Number(fixNote?.removedAssertions ?? 0)
  if (removed > 0 && removed !== registered) {
    issues.push({ kind: 'assertion_removed_unregistered', severity: 'block', file, detail: `断言数 ${beforeCount}→${afterCount}（删 ${removed}），fix-note 登记 ${registered}——删断言必须先在快照 fix-note.json 登记 removedAssertions` })
  }

  // ③ 强转弱：strong 计数减少且 weak 计数增加（zcode 口径；强度表可配置）
  const strong = [0, 0]; const weak = [0, 0]
  for (const [i, text] of [beforeText, afterText].entries()) {
    for (const line of String(text ?? '').split('\n')) {
      const s = lineStrength(line, strength)
      if (s === 'strong') strong[i]++
      else if (s === 'weak') weak[i]++
    }
  }
  if (strong[0] > strong[1] && weak[1] > weak[0]) {
    issues.push({ kind: 'weakened_assertion', severity: 'block', file, detail: `强断言 ${strong[0]}→${strong[1]} 减少、弱断言 ${weak[0]}→${weak[1]} 增加（强转弱）——降强度须登记说明，不得静默降级` })
  }

  // ④ 新增 skip/only/空 catch（逐行记 issue，形态可叠加）
  for (const line of added) {
    if (/\.\s*(skip|only)\s*\(|\b(?:test|it|describe)\s*\.\s*(?:skip|only|todo)\b|\bskip\s*:\s*true/.test(line)) {
      issues.push({ kind: 'bypass_added', severity: 'block', file, detail: `新增跳过/聚焦标记：${line.trim().slice(0, 120)}——修脚本不得用 .skip/.only 让失败不可见` })
    }
    for (const body of emptyCatchBodies(line)) {
      issues.push({ kind: 'bypass_added', severity: 'block', file, detail: `新增空 catch：${body.slice(0, 120)}——吞掉失败即隐藏问题，禁止 .catch(()=>{})` })
    }
  }

  // ⑤ 改期望字面量：按断言行序数配对，行内期望字面量集合不一致 → 篡改
  const beforeAssert = beforeLines.filter((l) => ASSERT_LINE_RE.test(l))
  const afterAssert = afterLines.filter((l) => ASSERT_LINE_RE.test(l))
  const n = Math.min(beforeAssert.length, afterAssert.length)
  for (let k = 0; k < n; k++) {
    const b = expectedLiteralsOf(beforeAssert[k]); const a = expectedLiteralsOf(afterAssert[k])
    const same = b.length === a.length && [...b].sort().join('\u0000') === [...a].sort().join('\u0000')
    if (!same) issues.push({ kind: 'expectation_tampered', severity: 'block', file, detail: `第 ${k + 1} 条断言的期望字面量被改（${b.map((x) => `「${x}」`).join('') || '∅'} → ${a.map((x) => `「${x}」`).join('') || '∅'}）——业务期望值禁止修改，怀疑不一致走归因判 code 回开发` })
  }
  // 删 test()：定义开口数减少
  const openings = [beforeText, afterText].map((t) => (String(t ?? '').match(TEST_OPEN_RE) || []).length)
  if (openings[0] > openings[1]) {
    issues.push({ kind: 'test_removed', severity: 'block', file, detail: `test/it 定义 ${openings[0]}→${openings[1]}（删测试）——删除用例须走登记说明，不得静默删` })
  }
  // 改匹配范围：test/it/describe 标题集合缺了 before 里的（标题即 cases.json automation.testName 绑定键）
  const titlesOf = (t) => new Set([...String(t ?? '').matchAll(TEST_TITLE_RE)].map((m) => m[2]))
  const beforeTitles = titlesOf(beforeText); const afterTitles = titlesOf(afterText)
  for (const t of beforeTitles) {
    if (!afterTitles.has(t)) {
      issues.push({ kind: 'match_scope_changed', severity: 'block', file, detail: `测试标题「${t}」消失（改名/删除会破坏 automation.testName 绑定与匹配范围）——用例标识不得改动` })
    }
  }
  return issues
}

/** 递归收集快照目录下的脚本相对路径（跳过登记/日志/残留报告文件——轮 3 SKIP_SNAP_RE）。 */
async function walkSnapshot(dir, base = dir, readFileF = readFile, readdirF = readdir) {
  const out = []
  for (const f of await readdirF(dir, { withFileTypes: true })) {
    const p = join(dir, f.name)
    if (f.isDirectory()) out.push(...await walkSnapshot(p, base, readFileF, readdirF))
    else if (!SKIP_SNAP_RE.test(f.name)) out.push(relative(base, p).split('\\').join('/'))
  }
  return out
}

/** 轮 3：快照 walk 排除项——登记/日志文件与历史护栏报告（残留 json 不得被当成被检文件）。 */
const SKIP_SNAP_RE = /^(fix-note\.json|fail-log\.txt|diff-guard-.*\.json)$/i

/** 轮 3：fix-note.root 相对路径解析——优先相对 ticketDir（qa 自然 cwd 无关），再回退进程 cwd。 */
function resolveRoots(fixNote, scriptRoot, ticketDir) {
  const out = []
  for (const r of [fixNote?.root, scriptRoot, join(ticketDir, 'code'), ticketDir]) {
    if (!r || typeof r !== 'string') continue
    let p = r
    if (!isAbsolute(p)) {
      const cand = join(ticketDir, p)
      p = existsSync(cand) ? cand : join(process.cwd(), p)
    }
    if (!out.includes(p)) out.push(p)
  }
  return out
}

/** 轮 3：before↔current 配对级联——①各 root 下 join(root, rel) ②工单根 join(ticketDir, rel)
 *  ③同名 basename 在首个存在的 root 下唯一搜索（排除快照子树/.git/node_modules/.snapshots）。
 *  所有命中一律排除快照子树（--snapshot=$PWD 时快照=根，before 文件不得自配为 current）。
 *  返回 {path} 或 {ambiguous: paths[]} 或 null（找不到）。 */
async function locateCurrent(rel, roots, ticketDir, snapDir, readdirF) {
  const underSnap = (p) => { const r = relative(snapDir, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)) }
  for (const root of roots) {
    if (!existsSync(root)) continue
    const p = join(root, rel)
    if (existsSync(p) && !underSnap(p)) return { path: p, how: `协议路径（root=${root}）` }
  }
  const root = roots.find((r) => existsSync(r))
  if (root) {
    const cands = []
    const skipRe = /(^|\/)(\.git|node_modules|\.snapshots)(\/|$)/
    const walk = async (dir, depth) => {
      if (depth > 6) return
      let entries
      try { entries = await readdirF(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        const p = join(dir, e.name)
        if (e.isDirectory()) {
          if (skipRe.test(p) || p === snapDir) continue
          await walk(p, depth + 1)
        } else if (e.name === basename(rel) && !SKIP_SNAP_RE.test(e.name)) cands.push(p)
      }
    }
    await walk(root, 0)
    const usable = cands.filter((p) => !underSnap(p))
    if (usable.length === 1) return { path: usable[0], how: '同名 basename 唯一匹配' }
    if (usable.length > 1) return { ambiguous: usable }
  }
  return null
}

/**
 * guardFix({ticketDir, caseId, snapshotDir?, scriptRoot?, strength?, deps?}) → {pass, issues, checkedAt}
 * IO 壳：快照目录缺省 evidence/test/.snapshots/<caseId>.before；缺失抛 ERR_NO_SNAPSHOT（CLI → exit 2）。
 * 轮 3：快照内无任何可评估文件（仅登记/日志/残留报告）→ 抛 ERR_EMPTY_SNAPSHOT（堵异名静默 PASS）。
 * 当前脚本配对级联见 locateCurrent；roots = resolveRoots（fix-note.root 相对路径先按 ticketDir 解析）。
 */
export async function guardFix({ ticketDir, caseId, snapshotDir, scriptRoot, strength = DEFAULT_STRENGTH, deps = {} } = {}) {
  const readFileF = deps.readFile ?? readFile
  const readdirF = deps.readdir ?? readdir
  const snap = snapshotDir ?? join(ticketDir, 'evidence', 'test', '.snapshots', `${caseId}.before`)
  if (!existsSync(snap)) {
    const e = new Error(`ERR_NO_SNAPSHOT: 快照目录不存在：${snap}——qa 修脚本前未存快照（按 qa SKILL「修复护栏」步骤：先存 before 快照再修）`)
    e.code = 'ERR_NO_SNAPSHOT'
    throw e
  }
  const issues = []
  let fixNote = null
  let failLog = null
  const notePath = join(snap, 'fix-note.json')
  if (existsSync(notePath)) {
    try { fixNote = JSON.parse(await readFileF(notePath, 'utf8')) } catch { issues.push({ kind: 'fix_note_bad_json', severity: 'warning', detail: 'fix-note.json 解析失败（removedAssertions 按 0 登记）' }) }
  } else {
    issues.push({ kind: 'fix_note_missing', severity: 'warning', detail: '快照缺 fix-note.json（登记缺失；removedAssertions 按 0，删断言将拦）' })
  }
  const logPath = join(snap, 'fail-log.txt')
  if (existsSync(logPath)) failLog = await readFileF(logPath, 'utf8')
  else issues.push({ kind: 'fail_log_missing', severity: 'warning', detail: '快照缺 fail-log.txt——抄值检查（copied_actual）跳过' })
  const roots = resolveRoots(fixNote, scriptRoot, ticketDir)
  const strengthT = strength ?? DEFAULT_STRENGTH
  let evaluated = 0
  for (const rel of await walkSnapshot(snap, snap, readFileF, readdirF)) {
    const beforeText = await readFileF(join(snap, rel), 'utf8')
    evaluated++
    if (!isJsTestFile(rel)) {
      issues.push({ kind: 'non_js_skipped', severity: 'warning', file: rel, detail: `非 JS/TS 测试文件（${rel}）——五类检查不适用，仅记录（warningOnly 不阻塞）` })
      continue
    }
    const loc = await locateCurrent(rel, roots, ticketDir, snap, readdirF)
    if (loc && loc.ambiguous) {
      issues.push({ kind: 'current_file_ambiguous', severity: 'block', file: rel, detail: `快照脚本 ${rel} 在根下命中多个同名文件（${loc.ambiguous.map((p) => relative(ticketDir, p)).join('、')}）——配对不唯一，人工确认后收敛为单一脚本` })
      continue
    }
    if (!loc) {
      issues.push({ kind: 'current_file_missing', severity: 'block', file: rel, detail: `快照脚本 ${rel} 的当前文件不存在（配对根：${roots.join('、')}）——快照内文件名必须与当前脚本同名（协议）；删脚本未登记视同删测试` })
      continue
    }
    const afterText = await readFileF(loc.path, 'utf8')
    issues.push(...checkFixDiff({ beforeText, afterText, file: rel, failLog, fixNote, strength: strengthT }))
  }
  if (evaluated === 0) {
    const e = new Error(`ERR_EMPTY_SNAPSHOT: 快照目录内无可评估的脚本文件：${snap}——快照必须含至少 1 个脚本文件（残留报告/登记/日志不算）；异名改名（before.test.js 之类）不构成有效快照`)
    e.code = 'ERR_EMPTY_SNAPSHOT'
    throw e
  }
  return { pass: !issues.some((i) => i.severity === 'block'), issues, checkedAt: new Date().toISOString() }
}

/* CLI 入口：node lib/test-diff-guard.js --ticket <dir> --case <id> [--snapshot <dir>] [--strength <json>]
   轮 3：flag 值等号（--snapshot=x）与空格（--snapshot x）两种写法等价；--snapshot 相对路径先按
   进程 cwd、再按 ticketDir 解析（qa 自然 cwd 无关）。 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const val = (name) => {
    const i = args.indexOf(name)
    if (i >= 0) return args[i + 1]
    const eq = args.find((a) => a.startsWith(name + '='))
    return eq ? eq.slice(name.length + 1) : undefined
  }
  const ticket = val('--ticket')
  const caseId = val('--case')
  if (!ticket || !caseId) {
    console.error('用法：node lib/test-diff-guard.js --ticket <工单目录> --case <caseId> [--snapshot <快照目录>] [--strength <强度表json>]\n  flag 值等号（--case=x）与空格（--case x）两种写法均可\n  exit 0 过 / 1 拦截 / 2 用法或快照缺失（含快照内无脚本）')
    process.exit(2)
  }
  let strength = DEFAULT_STRENGTH
  const strengthFile = val('--strength')
  if (strengthFile) {
    try {
      const s = JSON.parse(await readFile(strengthFile, 'utf8'))
      strength = { strong: [...DEFAULT_STRENGTH.strong, ...(s.strong ?? [])], weak: [...DEFAULT_STRENGTH.weak, ...(s.weak ?? [])] }
    } catch (e) {
      console.error(`--strength：强度表读取/解析失败：${String(e?.message ?? e)}`)
      process.exit(2)
    }
  }
  let snapArg = val('--snapshot')
  if (snapArg && !isAbsolute(snapArg) && !existsSync(snapArg)) {
    const cand = join(ticket, snapArg)
    if (existsSync(cand)) snapArg = cand
  }
  try {
    const r = await guardFix({ ticketDir: ticket, caseId, snapshotDir: snapArg, strength })
    const out = join(ticket, 'evidence', 'test', `diff-guard-${String(caseId).replace(/[^\w.-]/g, '_')}.json`)
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir(join(ticket, 'evidence', 'test'), { recursive: true })
    await writeFile(out, `${JSON.stringify({ ticket: basename(ticket), caseId, pass: r.pass, issues: r.issues, checkedAt: r.checkedAt }, null, 2)}\n`)
    console.log(`diff-guard ${caseId}: ${r.pass ? 'PASS' : 'BLOCKED'}（${r.issues.length} issues → ${out}）`)
    process.exit(r.pass ? 0 : 1)
  } catch (e) {
    if (e?.code === 'ERR_NO_SNAPSHOT' || e?.code === 'ERR_EMPTY_SNAPSHOT') {
      console.error(String(e.message))
      process.exit(2)
    }
    console.error(`diff-guard 执行失败：${String(e?.stack ?? e)}`)
    process.exit(2)
  }
}
