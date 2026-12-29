# classify 规则契约（生成文件——禁止手改）

> 本文件由 `lib/test-classify.js` 的 `renderClassifyContract()` 从 **`CLASSIFY_RULES` / `CLASSIFY_FALLBACK` 单一数据源**渲染（0091 P-1 数据驱动 fixture；WI-2026-0109）。
> 规则表增删改后必须运行 `npm run classify:contract` 重渲染本文件；手改本文、或改表不重渲染，都会被 `test/classify-contract-sync.test.js` 打红（突变验证面）。
> 历史权威：tickets/WI-2026-0091/evidence/api-contract.md §3；R-1（0091 review）按其原文以「契约补样例」路线声明裸词 locator——语义零变化，正则未收窄。

## classifyFailure(errorText) 规则（确定性、语言无关、按序首个命中）

| 序 | classification | 正则（源码字面） | 触发样例（不区分大小写） | reason 要点 |
|---|---|---|---|---|
| 1 | env | /ECONNREFUSED\|ECONNRESET\|ETIMEDOUT\|EADDRNOTAVAIL\|ENOTFOUND\|EAI_AGAIN\|connection refused\|connect timeout\|getaddrinfo/i | Error: connect ECONNREFUSED 127.0.0.1:3000 ／ Error: getaddrinfo ENOTFOUND api.example.com ／ connect timeout after 5000ms ／ Error: listen EADDRNOTAVAIL 10.0.0.9:8080 ／ Error: getaddrinfo EAI_AGAIN api.internal ／ econnrefused 小写不区分大小写照样归因 | 网络/连接类错误（服务未启动、端口不可达或 DNS 解析失败）→ 疑似环境问题（env） |
| 2 | script | /SyntaxError\|ReferenceError\|is not a function\|is not defined/i | SyntaxError: Unexpected token '}' ／ ReferenceError: expect is not defined ／ assert.hasNoValue is not a function ／ SyntaxError: await is only valid in async functions | 语法/引用/断言 API 用法错误 → 测试脚本自身缺陷（script） |
| 3 | script | /selector not found\|element not found\|no such element\|waiting for selector\|timeout waiting for\|TimeoutError\|TimeoutException\|locator/i | TimeoutError: Waiting for selector '#submit' failed: 30000ms exceeded ／ NoSuchElementException: no such element: Unable to locate element ／ timeout waiting for element #btn to be visible ／ locator.click: Timeout 30000ms exceeded ／ TimeoutException: timed out after 30s；裸 locator（任意含 locator 的错误文本，如 locator.click 超时——0091 R-1 契约补样例声明） | 选择器/等待类失败 → 疑似测试脚本定位或时序缺陷（script） |
| 4 | indeterminate | /AssertionError/i | AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:

3 !== 4 ／ AssertionError: expected 200 to equal 500 (expected: 500, actual: 200) | 断言期望与实际不符 → 数据可能是脏的，需人工判定，不自动定 script 或 code（宁交人不误派） |
| 5 | indeterminate（兜底） | —（无正则：其余一切） | EBUSY: resource busy ／ 分段失败：订单没建出来 ／ （空串） | 错误信息无可机判特征 → 交人工判定（indeterminate） |

- 按序首个命中；前序规则优先：既含网络标记又含 AssertionError 的文本归 env（连接失败不是断言错）。
- 返回 `{classification, fault?, reason}`；`fault` 机器恒不产出（保留给 qa 参数，机器不做归责判定）。
- 分类结果只影响分流建议（code→DEF 回 implement｜script→不建 DEF 回 testing 重派｜env→skipped+blocked｜indeterminate→blocked 交人），不改变用例通过/失败判定，也不参与 ticket_verify 门禁。
