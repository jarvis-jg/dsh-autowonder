/**
 * WI-2026-0109（0091 P-1 数据驱动 fixture）— classify 规则表 ↔ 契约渲染 ↔ 测试 fixture 同步机检。
 *
 * 单一数据源 = lib/test-classify.js 的 CLASSIFY_RULES / CLASSIFY_FALLBACK（模块导出）：
 * ① 契约文档 docs/classify-contract.md 由 renderClassifyContract() 从规则表渲染——改规则表后
 *   必须 `npm run classify:contract` 重渲染；手改契约文档、或改表不重渲染，都会在此打红；
 * ② 测试样例（fixture）与契约样例列同源于规则表 examples（test-classify.test.js 同源派生）——
 *   每条规则 ≥1 条样例，且样例必须真实路由到本规则（按序首个命中 / 前序优先口径）。
 * 突变代证（0091 P-1 验收面）：向规则表加一条而不同步契约/样例 → 本文件必红。
 * R-1（0091 review）锁定：规则3 裸词 locator 必须在契约样例列显式声明（语义零变化，不收窄正则）。
 * Run: node --test test/classify-contract-sync.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { CLASSIFY_RULES, CLASSIFY_FALLBACK, renderClassifyContract, classifyFailure } from '../lib/test-classify.js'

const bundleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const contractPath = join(bundleRoot, 'docs', 'classify-contract.md')

test('契约同步机检: docs/classify-contract.md == renderClassifyContract()（改表不重渲染→红；手改契约→红）', () => {
  assert.ok(existsSync(contractPath), `契约文档缺失：${contractPath}（运行 npm run classify:contract 生成）`)
  const actual = readFileSync(contractPath, 'utf8')
  assert.equal(
    actual,
    renderClassifyContract(),
    '契约文档与规则表渲染不一致——运行 npm run classify:contract 重渲染（规则表增删后必跑；契约文档是生成文件，禁止手改）'
  )
})

test('0114 ⑤ 换行转义: 渲染层把样例内真实换行转义为 ⏎，契约表行不断裂（0109 R-1：规则4 样例含 \\n\\n）', () => {
  const tableRows = renderClassifyContract().split('\n').filter((l) => l.startsWith('| '))
  assert.ok(tableRows.length >= CLASSIFY_RULES.length + 1, '表行数覆盖规则表+兜底行')
  const rule4 = tableRows.find((l) => l.startsWith('| 4 |'))
  assert.ok(rule4, '规则4 表行在场')
  assert.ok(rule4.includes('⏎'), '规则4 样例内换行被渲染层转义为 ⏎（未转义时该行断裂成多物理行）')
  assert.ok(rule4.includes('3 !== 4'), '样例尾部片段仍在同一表行内（视觉不断裂，给下一棒可视对比）')
})

test('fixture 同步机检: 每条规则 ≥1 条触发样例，且样例真实路由到本规则（按序首个命中口径）', () => {
  assert.ok(CLASSIFY_RULES.length >= 1, '规则表不得为空')
  for (const rule of CLASSIFY_RULES) {
    assert.ok(
      Array.isArray(rule.examples) && rule.examples.length >= 1,
      `规则（${rule.classification}）缺触发样例——契约渲染与测试 fixture 同源于 examples，加规则必须带样例`
    )
    for (const text of rule.examples) {
      assert.equal(typeof text, 'string', `样例必须为字符串：${String(text)}`)
      const hit = CLASSIFY_RULES.find((r) => r.re.test(text))
      assert.ok(hit === rule, `样例应命中本规则：「${text}」实际命中 ${hit ? hit.classification : '无'}，期望 ${rule.classification}`)
      assert.equal(
        classifyFailure(text).classification,
        rule.classification,
        `端到端路由漂移：「${text}」应归 ${rule.classification}`
      )
    }
  }
})

test('fixture 同步机检: 兜底样例确实无一命中规则表（兜底语义不漂移）', () => {
  assert.ok(Array.isArray(CLASSIFY_FALLBACK.examples) && CLASSIFY_FALLBACK.examples.length >= 1, '兜底缺样例')
  for (const text of CLASSIFY_FALLBACK.examples) {
    assert.equal(
      CLASSIFY_RULES.findIndex((r) => r.re.test(text)),
      -1,
      `兜底样例竟被规则表命中（兜底语义漂移）：${String(text)}`
    )
  }
})

test('R-1 契约口径: 含裸词 locator 的规则必须在样例列显式声明「裸 locator」（0091 review 二选一之契约补样例，防漂移回潮）', () => {
  const selectorRule = CLASSIFY_RULES.find((r) => String(r.re).includes('locator'))
  assert.ok(selectorRule, '找不到含裸词 locator 的规则（规则3 漂移）')
  const bare = selectorRule.examples.filter((t) => t.includes('locator') && !t.includes('not found') && !t.includes('未找到'))
  assert.ok(bare.length >= 1, '缺「裸 locator」样例（如 locator.click 超时）——实现比契约宽一词的 0091 R-1 漂移不得回潮')
  assert.ok(renderClassifyContract().includes('裸 locator'), '契约渲染必须显式含「裸 locator」声明')
})
