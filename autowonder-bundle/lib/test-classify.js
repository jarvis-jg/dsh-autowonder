/**
 * WI-2026-0091 (报告 P0-4 最小版) — 失败归因确定性预分类（纯函数，语言无关起步）。
 *
 * 报告 P0-4 精神：QA FAIL 一律穿成产品缺陷 = 测试脚本自身问题、环境问题也被误派回开发；
 * 失败须先归因再分流。本模块把「错误文本 → 四类建议」做成确定性规则（按序首个命中）：
 * 机器只出建议值，qa 经 ticket_test 的 classification 参数显式确认/覆盖——机器建议 +
 * 人工确认双层。期望值不符（AssertionError）按报告口径「数据可能是脏的，不得判 script」
 * 归 indeterminate 交人：宁可交人不误派。归责说明（fault）机器不产出——保留给 qa 参数。
 *
 * 规则表权威 = tickets/WI-2026-0091/evidence/api-contract.md §3（前序优先：网络标记先于
 * AssertionError——连接失败不是断言错）；新增规则按序追加，不倒插、不改前序命中结果。
 * 分类结果只影响分流建议（dispatcher sdlc-pipeline §5「失败分流路由」：code→DEF 回
 * implement｜script→不建 DEF 回 testing 重派｜env→skipped+blocked｜indeterminate→blocked
 * 交人），不改变用例通过/失败判定，也不参与 ticket_verify 门禁。
 *
 * WI-2026-0109（0091 P-1 数据驱动 fixture）：规则表收敛为单一数据源并导出——
 * CLASSIFY_RULES / CLASSIFY_FALLBACK 携带触发样例（examples），契约文档
 * docs/classify-contract.md 由 renderClassifyContract() 渲染（scripts/render-classify-contract.mjs
 * 经 npm run classify:contract 落盘），测试样例（test/classify-contract-sync.test.js、
 * test/test-classify.test.js）同源派生；改表不同步契约/样例 → 同步机检必红（突变验证面）。
 * R-1（0091 review）：规则3 裸词 locator 已在契约样例列显式声明（contractHint）——
 * 语义零变化，正则未收窄，分流行为不动（本票不做清单）。
 */

/** 归因四枚举（分流路由的分流键）。 */
export const CLASSIFICATIONS = ['script', 'code', 'env', 'indeterminate']

/**
 * 规则表单一数据源（权威表，按序首个命中）。正则与顺序不得改动（语义零变化）；
 * 增删规则必须：①自带 ≥1 条真实命中本规则的 examples（契约样例列与测试 fixture 同源）；
 * ②`npm run classify:contract` 重渲染契约文档（同步机检会咬合）。
 */
export const CLASSIFY_RULES = [
  {
    classification: 'env',
    re: /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EADDRNOTAVAIL|ENOTFOUND|EAI_AGAIN|connection refused|connect timeout|getaddrinfo/i,
    reason: '网络/连接类错误（服务未启动、端口不可达或 DNS 解析失败）→ 疑似环境问题（env）',
    examples: [
      'Error: connect ECONNREFUSED 127.0.0.1:3000',
      'Error: getaddrinfo ENOTFOUND api.example.com',
      'connect timeout after 5000ms',
      'Error: listen EADDRNOTAVAIL 10.0.0.9:8080',
      'Error: getaddrinfo EAI_AGAIN api.internal',
      'econnrefused 小写不区分大小写照样归因',
    ],
  },
  {
    classification: 'script',
    re: /SyntaxError|ReferenceError|is not a function|is not defined/i,
    reason: '语法/引用/断言 API 用法错误 → 测试脚本自身缺陷（script）',
    examples: [
      "SyntaxError: Unexpected token '}'",
      'ReferenceError: expect is not defined',
      'assert.hasNoValue is not a function',
      'SyntaxError: await is only valid in async functions',
    ],
  },
  {
    classification: 'script',
    re: /selector not found|element not found|no such element|waiting for selector|timeout waiting for|TimeoutError|TimeoutException|locator/i,
    reason: '选择器/等待类失败 → 疑似测试脚本定位或时序缺陷（script）',
    contractHint: '裸 locator（任意含 locator 的错误文本，如 locator.click 超时——0091 R-1 契约补样例声明）',
    examples: [
      "TimeoutError: Waiting for selector '#submit' failed: 30000ms exceeded",
      'NoSuchElementException: no such element: Unable to locate element',
      'timeout waiting for element #btn to be visible',
      'locator.click: Timeout 30000ms exceeded',
      'TimeoutException: timed out after 30s',
    ],
  },
  {
    classification: 'indeterminate',
    re: /AssertionError/i,
    reason: '断言期望与实际不符 → 数据可能是脏的，需人工判定，不自动定 script 或 code（宁交人不误派）',
    examples: [
      'AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\n\n3 !== 4',
      'AssertionError: expected 200 to equal 500 (expected: 500, actual: 200)',
    ],
  },
]

/** 兜底（规则表无一命中）：交人工判定。examples 供契约渲染/测试 fixture 同源。 */
export const CLASSIFY_FALLBACK = {
  classification: 'indeterminate',
  reason: '错误信息无可机判特征 → 交人工判定（indeterminate）',
  examples: ['EBUSY: resource busy', '分段失败：订单没建出来', ''],
}

/** 表格单元转义：正则源码含 | 会破 markdown 表列；样例内真实换行会破 markdown 表行（0109 R-1）。 */
function cell(text) {
  return text.replaceAll('|', '\\|').replace(/\r\n|\r|\n/g, '⏎')
}

/**
 * renderClassifyContract() → docs/classify-contract.md 全文（确定性字符串）。
 * 契约渲染与测试 fixture 同源于 CLASSIFY_RULES/CLASSIFY_FALLBACK（0091 P-1）；
 * 本函数是唯一渲染入口，契约文档是生成文件、禁止手改。
 */
export function renderClassifyContract() {
  const rows = CLASSIFY_RULES.map((r, i) => {
    // examples 缺省容忍（渲染不炸）：缺样例的规则由 test/classify-contract-sync.test.js
    // 的 fixture 同步机检精准打红，渲染层不越权抛错。
    const samples = (r.examples ?? []).join(' ／ ') + (r.contractHint ? `；${r.contractHint}` : '')
    return `| ${i + 1} | ${r.classification} | ${cell(String(r.re))} | ${cell(samples)} | ${cell(r.reason)} |`
  })
  const fallbackSamples = CLASSIFY_FALLBACK.examples.map((t) => (t === '' ? '（空串）' : t)).join(' ／ ')
  rows.push(
    `| ${CLASSIFY_RULES.length + 1} | ${CLASSIFY_FALLBACK.classification}（兜底） | —（无正则：其余一切） | ${cell(fallbackSamples)} | ${cell(CLASSIFY_FALLBACK.reason)} |`
  )
  return [
    '# classify 规则契约（生成文件——禁止手改）',
    '',
    '> 本文件由 `lib/test-classify.js` 的 `renderClassifyContract()` 从 **`CLASSIFY_RULES` / `CLASSIFY_FALLBACK` 单一数据源**渲染（0091 P-1 数据驱动 fixture；WI-2026-0109）。',
    '> 规则表增删改后必须运行 `npm run classify:contract` 重渲染本文件；手改本文、或改表不重渲染，都会被 `test/classify-contract-sync.test.js` 打红（突变验证面）。',
    '> 历史权威：tickets/WI-2026-0091/evidence/api-contract.md §3；R-1（0091 review）按其原文以「契约补样例」路线声明裸词 locator——语义零变化，正则未收窄。',
    '',
    '## classifyFailure(errorText) 规则（确定性、语言无关、按序首个命中）',
    '',
    '| 序 | classification | 正则（源码字面） | 触发样例（不区分大小写） | reason 要点 |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    '- 按序首个命中；前序规则优先：既含网络标记又含 AssertionError 的文本归 env（连接失败不是断言错）。',
    '- 返回 `{classification, fault?, reason}`；`fault` 机器恒不产出（保留给 qa 参数，机器不做归责判定）。',
    '- 分类结果只影响分流建议（code→DEF 回 implement｜script→不建 DEF 回 testing 重派｜env→skipped+blocked｜indeterminate→blocked 交人），不改变用例通过/失败判定，也不参与 ticket_verify 门禁。',
    '',
  ].join('\n')
}

/**
 * classifyFailure(errorText) → {classification, fault: undefined, reason}。
 * 纯函数：同输入同输出、无 IO；空/非字符串输入兜底 indeterminate（无法机判交人工）。
 */
export function classifyFailure(errorText) {
  const text = typeof errorText === 'string' ? errorText : String(errorText ?? '')
  const hit = CLASSIFY_RULES.find((r) => r.re.test(text))
  return hit
    ? { classification: hit.classification, fault: undefined, reason: hit.reason }
    : { classification: CLASSIFY_FALLBACK.classification, fault: undefined, reason: CLASSIFY_FALLBACK.reason }
}
