/**
 * WI-2026-0091 (报告 P0-4 最小版) — 失败归因确定性预分类 lib/test-classify.js。
 *
 * AC1：四类失败样例各归其类。规则权威 = tickets/WI-2026-0091/evidence/api-contract.md §3
 * （设计权威 = 报告 P0-4：网络/连接→疑似 env；语法/引用/断言缺失/选择器/等待→script；
 * 期望值不符→indeterminate——数据可能是脏的，不得自动判 script 或 code，宁交人不误派；
 * 其余→indeterminate）。纯函数：同输入同输出、无 IO、机器不产出 fault（保留给 qa 参数）。
 * WI-2026-0109（0091 P-1 数据驱动 fixture）：触发样例不再硬编码，改从规则表
 * CLASSIFY_RULES / CLASSIFY_FALLBACK 的 examples 同源派生（契约样例列同源，单一数据源）；
 * 同步机检（改表不同步必红）见 test/classify-contract-sync.test.js。
 * Run: node --test test/test-classify.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { CLASSIFICATIONS, CLASSIFY_RULES, CLASSIFY_FALLBACK, classifyFailure } from '../lib/test-classify.js'

// 位置即语义（规则表按序首个命中）：0=env、1=script 语法/引用、2=script 选择器/等待、3=indeterminate。
// 插入新规则会使该解构错位并在本文件与同步机检双双打红——规则演进必须按序追加并同步契约。
const [envRule, syntaxRule, selectorRule, assertionRule] = CLASSIFY_RULES

test('CLASSIFICATIONS: 恰为四枚举 script|code|env|indeterminate', () => {
  assert.deepEqual([...CLASSIFICATIONS].sort(), ['code', 'env', 'indeterminate', 'script'])
})

test('AC1-env: 网络/连接类 → env 建议值（服务未启动/端口不可达/DNS 不解析）', () => {
  for (const text of envRule.examples) {
    const v = classifyFailure(text)
    assert.equal(v.classification, 'env', `应归 env：${text}`)
    assert.ok(v.reason.includes('环境'), `reason 应点出环境嫌疑：${v.reason}`)
    assert.equal(v.fault, undefined, '机器不产出 fault（归责说明保留给 qa 参数）')
  }
})

test('AC1-script: 语法/引用/断言 API 用法错 → script（脚本自身跑不起来）', () => {
  for (const text of syntaxRule.examples) {
    const v = classifyFailure(text)
    assert.equal(v.classification, 'script', `应归 script：${text}`)
    assert.ok(v.reason.includes('脚本'), `reason 应指向脚本自身：${v.reason}`)
  }
})

test('AC1-script: 选择器/等待类 → script（定位或时序缺陷）', () => {
  // 裸 locator 样例（locator.click 超时）在规则表 examples 内——0091 R-1 契约口径同源声明
  for (const text of selectorRule.examples) {
    assert.equal(classifyFailure(text).classification, 'script', `应归 script：${text}`)
  }
})

test('AC1-indeterminate: 期望值不符（AssertionError 含 expected/actual）→ indeterminate，不判 script/code', () => {
  for (const text of assertionRule.examples) {
    const v = classifyFailure(text)
    assert.equal(v.classification, 'indeterminate', `应归 indeterminate：${text}`)
    assert.notEqual(v.classification, 'script', '数据可能是脏的——不得判 script')
    assert.notEqual(v.classification, 'code', '不得自动判 code（宁交人不误派）')
  }
})

test('fallback: 其余错误与空值 → indeterminate（无法机判交人工）', () => {
  // 样例同源派生自 CLASSIFY_FALLBACK.examples；null/undefined 是 classifyFailure 入参非字符串
  // 兜底口径（非规则表数据），保留硬编码。
  for (const text of [...CLASSIFY_FALLBACK.examples, null, undefined]) {
    assert.equal(classifyFailure(text).classification, 'indeterminate', `应兜底 indeterminate：${text}`)
  }
})

test('优先级: 网络标记先于 AssertionError（连接失败不是断言错，归 env）', () => {
  const v = classifyFailure('AssertionError: expected request to succeed, got connect ECONNREFUSED 127.0.0.1:5432')
  assert.equal(v.classification, 'env')
})

test('确定性: 同输入同输出（预分类是纯函数）', () => {
  const a = classifyFailure('Error: connect ECONNREFUSED 127.0.0.1:3000')
  const b = classifyFailure('Error: connect ECONNREFUSED 127.0.0.1:3000')
  assert.deepEqual(a, b)
})
