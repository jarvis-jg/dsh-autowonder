/**
 * WI-2026-0018 ③ — frontmatter 契约锁（bundle 侧）。
 *
 * test/fixtures/frontmatter-sample.md 是两侧共享的唯一样例输入：
 *  - 本文件锁 store 的 parseFrontmatter 输出快照（全字段、引号值、中文、空串、ISO 时间戳），
 *    以及 parse → serialize 的逐字节回归（scalar 引用与字段顺序不许漂移）；
 *  - ticket-usage/plugin/test/fold.test.js 用同一样例锁 fold.js 消费的字段子集。
 * 两侧快照字面量保持逐字段一致：任何一侧解析语义变化都会先红，而不是运行时炸。
 * Run: node --test test/frontmatter-contract.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { parseFrontmatter, serializeFrontmatter, FM_ORDER } from '../lib/ticket-store.js'

const SAMPLE = join(import.meta.dirname, 'fixtures', 'frontmatter-sample.md')

/** 契约快照——与 ticket-usage/plugin/test/fold.test.js 的 SAMPLE_ROSTER 逐字段对应。 */
const SAMPLE_FM = {
  id: 'WI-2026-0042',
  title: '契约锁样例: WI-2026-0042 frontmatter 中文',
  type: 'task',
  squad: 'standard',
  mode: 'it',
  scopes: ['autowonder-bundle/lib/', '.agents/roles/'], // WI-2027-0019：唯一列表值键（frontmatter 块列表 → string[]）
  size: 'M',
  status: 'implementing',
  assignee: 'dev',
  step: 'implement',
  priority: 'P1',
  repo: '/tmp/demo-api',
  branch: 'aw/WI-2026-0042',
  project: 'demo-api',
  code_root: '/tmp/wi-2042/code',
  base_commit: 'b4e2d56717b5903969fee8130ab8e568a0cb2f10',
  head_commit: 'e2531f4a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e',
  review_round: '1',
  test_round: '2',
  deploy_target: 'local',
  blocked_reason: '',
  blocked_from: '',
  created: '2026-12-26T21:06:09+08:00',
  updated: '2026-12-26T21:30:00+08:00',
}

test('③ parseFrontmatter(样例) 输出快照：全字段、引号剥离、空串、中文、值恒为字符串（scopes 为唯一列表键，WI-2027-0019）', async () => {
  const text = await readFile(SAMPLE, 'utf8')
  const parsed = parseFrontmatter(text)
  assert.ok(parsed, '样例文件必须可解析出 frontmatter')
  assert.deepEqual(parsed.fm, SAMPLE_FM, 'fm 快照漂移 = 契约破坏（两侧要同步改）')
  // 值永远是字符串：review_round: 1 → '1'（不隐式 coerce，消费方自行 Number()）
  assert.equal(parsed.fm.review_round, '1')
  assert.equal(typeof parsed.fm.test_round, 'string')
  // 引号只在成对时剥离：title 的引号被剥掉，值内冒号保留
  assert.equal(parsed.fm.title, SAMPLE_FM.title)
  // 空串写成 "" 再读回还是 ''
  assert.equal(parsed.fm.blocked_reason, '')
  // WI-2027-0019：块列表读回为字符串数组（唯一非 string 值键；ticket-usage fold.js 不消费该键，其扁平解析器跳过 `- ` 行）
  assert.deepEqual(parsed.fm.scopes, ['autowonder-bundle/lib/', '.agents/roles/'])
  assert.equal(parsed.fm.scopes.every((s) => typeof s === 'string'), true)
})

test('③ 字段顺序锁：样例的 order 与 FM_ORDER 完全一致（无乱序/无缺漏）', async () => {
  const text = await readFile(SAMPLE, 'utf8')
  const parsed = parseFrontmatter(text)
  assert.deepEqual(parsed.order, FM_ORDER, '样例必须覆盖 FM_ORDER 全部键且按序')
})

test('③ 逐字节回归锁：parse → serialize(样例.fm, order, body) 与样例原文全等', async () => {
  const text = await readFile(SAMPLE, 'utf8')
  const parsed = parseFrontmatter(text)
  const out = serializeFrontmatter(parsed.fm, parsed.order, parsed.body)
  assert.equal(out, text, '序列化输出必须与样例文件逐字节全等（引号/顺序/末尾换行都不许漂移）')
  assert.match(parsed.body, /^## 背景/, 'body 与 frontmatter 正确分离')
})
