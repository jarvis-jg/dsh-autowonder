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
 */

/** 归因四枚举（分流路由的分流键）。 */
export const CLASSIFICATIONS = ['script', 'code', 'env', 'indeterminate']

const RULES = [
  {
    classification: 'env',
    re: /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EADDRNOTAVAIL|ENOTFOUND|EAI_AGAIN|connection refused|connect timeout|getaddrinfo/i,
    reason: '网络/连接类错误（服务未启动、端口不可达或 DNS 解析失败）→ 疑似环境问题（env）',
  },
  {
    classification: 'script',
    re: /SyntaxError|ReferenceError|is not a function|is not defined/i,
    reason: '语法/引用/断言 API 用法错误 → 测试脚本自身缺陷（script）',
  },
  {
    classification: 'script',
    re: /selector not found|element not found|no such element|waiting for selector|timeout waiting for|TimeoutError|TimeoutException|locator/i,
    reason: '选择器/等待类失败 → 疑似测试脚本定位或时序缺陷（script）',
  },
  {
    classification: 'indeterminate',
    re: /AssertionError/i,
    reason: '断言期望与实际不符 → 数据可能是脏的，需人工判定，不自动定 script 或 code（宁交人不误派）',
  },
]
const FALLBACK = { classification: 'indeterminate', reason: '错误信息无可机判特征 → 交人工判定（indeterminate）' }

/**
 * classifyFailure(errorText) → {classification, fault: undefined, reason}。
 * 纯函数：同输入同输出、无 IO；空/非字符串输入兜底 indeterminate（无法机判交人工）。
 */
export function classifyFailure(errorText) {
  const text = typeof errorText === 'string' ? errorText : String(errorText ?? '')
  const hit = RULES.find((r) => r.re.test(text))
  return hit
    ? { classification: hit.classification, fault: undefined, reason: hit.reason }
    : { classification: FALLBACK.classification, fault: undefined, reason: FALLBACK.reason }
}
