/**
 * WI-2026-0018 ③ — frontmatter 契约锁（ticket-usage 侧）。
 *
 * fold.js 私有解析（readTicketRoster 消费）与 autowonder-bundle 的 ticket-store
 * parseFrontmatter 语义重复、无共享代码——本测试用两侧共享的样例文件
 * ../../../autowonder-bundle/test/fixtures/frontmatter-sample.md 锁住 fold 实际
 * 消费的字段子集（id/title/status/size/squad/step/updated）：同一样例输入，
 * fold 解析出的字段必须与 bundle 侧快照（SAMPLE_FM，见
 * autowonder-bundle/test/frontmatter-contract.test.js）逐字段一致。
 * fold.js 行为不改：若两侧解析差异暴露，记录并只锁字段子集。
 * Run: npm test   (from ticket-usage/plugin/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { readTicketRoster } from '../lib/fold.js'

const HERE = dirname(fileURLToPath(import.meta.url))
/** 与 bundle 侧共享的唯一样例输入（③ 契约锁的锚点）。 */
const SAMPLE = join(HERE, '..', '..', '..', 'autowonder-bundle', 'test', 'fixtures', 'frontmatter-sample.md')

/** bundle 侧 SAMPLE_FM 中 fold 实际消费的字段子集（id/title/status/size/squad/step/updated）。 */
const SAMPLE_ROSTER = {
  id: 'WI-2026-0042',
  title: '契约锁样例: WI-2026-0042 frontmatter 中文',
  status: 'implementing',
  size: 'M',
  squad: 'standard',
  step: 'implement',
  updated: '2026-12-26T21:30:00+08:00',
}

test('③ fold 对共享样例产出与 bundle 侧快照一致的字段子集', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-fold-'))
  try {
    await mkdir(join(ws, 'tickets', 'WI-2026-0042'), { recursive: true })
    await copyFile(SAMPLE, join(ws, 'tickets', 'WI-2026-0042', 'TICKET.md'))
    const roster = readTicketRoster(join(ws, 'tickets'))
    assert.deepEqual(Object.keys(roster), ['WI-2026-0042'])
    assert.deepEqual(roster['WI-2026-0042'], SAMPLE_ROSTER, 'fold 消费字段与 bundle 快照漂移 = 契约破坏')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('③ 引号值在 fold 侧同样剥引号：title 与 updated 逐字符一致', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-fold-'))
  try {
    await mkdir(join(ws, 'tickets', 'WI-2026-0042'), { recursive: true })
    await copyFile(SAMPLE, join(ws, 'tickets', 'WI-2026-0042', 'TICKET.md'))
    const { title, updated } = readTicketRoster(join(ws, 'tickets'))['WI-2026-0042']
    assert.ok(!title.startsWith('"') && !title.endsWith('"'), '成对引号被剥离')
    assert.equal(updated, SAMPLE_ROSTER.updated, 'ISO 时间戳（含冒号）不被截断')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('③ 无 TICKET.md / 非 _ 目录的健壮性：roster 跳过，不抛错', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-fold-'))
  try {
    await mkdir(join(ws, 'tickets', '_lessons'), { recursive: true })
    await mkdir(join(ws, 'tickets', 'WI-2099-9999'), { recursive: true })
    await writeFile(join(ws, 'tickets', '_lessons', 'TICKET.md'), '---\nid: X\n---\n')
    const roster = readTicketRoster(join(ws, 'tickets'))
    assert.deepEqual(roster, {}, '_ 目录与缺 TICKET.md 的条目都跳过')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
