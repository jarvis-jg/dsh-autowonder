/**
 * WI-2026-0091 (报告 P0-4 最小版) AC3 — 分流路由文本一致性（机检）。
 *
 * 四条路由（code→DEF 回 implement｜script→不建 DEF 回 testing 重派｜env→skipped+blocked｜
 * indeterminate→blocked 交人）必须同时出现在：① dispatcher sdlc-pipeline SKILL §5 一行
 * 四句摘要（明细下沉，charCount 预算约束）；② qa acceptance-testing SKILL「失败归因上报」
 * 小节；③ dispatcher references「失败分流路由（WI-2026-0091）」明细节。文本断言锁路由
 * 语义关键词与指针在位，不锁措辞（配平微调不破检）；SKILL 是 monorepo 源文件（rows.test.js
 * 同前提：tests 自 bundle 根运行，digital-humans 为同仓目录）。
 * Run: node --test test/routing-text.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const read = (rel) => readFileSync(join(HERE, '..', '..', rel), 'utf8') // test → autowonder-bundle → 仓根（digital-humans 同仓目录，rows.test.js 同前提）
const DISPATCHER = read('digital-humans/profiles/aw-dispatcher/skills/sdlc-pipeline/SKILL.md')
const QA = read('digital-humans/profiles/aw-qa/skills/acceptance-testing/SKILL.md')
const REFS = read('digital-humans/profiles/aw-dispatcher/skills/sdlc-pipeline/references/task-package-examples.md')

test('AC3: dispatcher SKILL §5 含一行四句分流摘要且指向 references 明细节', () => {
  const m = DISPATCHER.match(/\*\*失败分流（0091）\*\*：([^\n]+)/)
  assert.ok(m, 'SKILL 正文含失败分流摘要行')
  assert.ok(m[1].includes('code→DEF'), `路由 code 在场：${m[1]}`)
  assert.ok(m[1].includes('script→'), `路由 script 在场：${m[1]}`)
  assert.ok(m[1].includes('env→skipped'), `路由 env 在场：${m[1]}`)
  assert.ok(m[1].includes('indeterminate→'), `路由 indeterminate 在场：${m[1]}`)
  assert.ok(m[1].includes('references'), '摘要行指向 references 明细节')
})

test('AC3: qa SKILL 含失败归因上报小节（四枚举 + 四路由 + 建议/覆盖双层）', () => {
  for (const kw of ['失败归因', 'classification', 'script', 'code', 'env', 'indeterminate',
    'classificationSource', '不建 DEF', 'skipped', 'blocked', '重派']) {
    assert.ok(QA.includes(kw), `qa SKILL 含关键词：${kw}`)
  }
})

test('AC3: references「失败分流路由（WI-2026-0091）」节含四条路由明细', () => {
  const section = REFS.split(/\n## /).find((s) => s.includes('失败分流路由（WI-2026-0091'))
  assert.ok(section, '明细节存在')
  for (const kw of ['code', 'DEF-n', 'implement', 'script', 'test_round', '≤2', 'env', 'skipped',
    'classification=env', 'indeterminate', 'blocked', '不得判 PASS']) {
    assert.ok(section.includes(kw), `明细节含：${kw}`)
  }
})
