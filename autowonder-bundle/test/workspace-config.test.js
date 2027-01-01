/**
 * WI-2027-0003 — 并发分层覆盖层（lib/workspace-config.js）+ 生效值纯函数三态。
 *
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §1 E5 + design.md §2.3：
 * - 覆盖层用**新文件** `<ws>/autowonder.workspace.json`，不复活旧名 autowonder.json（0134 教训：
 *   旧名在 global-config 迁移候选扫描与 DR① stale 观察链上，复活会误报）；
 * - 读半：缺失 → fileMissing:true + override:null；JSON 损坏 → ERR_CONFIG_CORRUPT（拒显不清）；
 *   normalize 只认 concurrency 1..99，缺失/无字段/越界 → override=null → 生效=全局；
 * - resolvedConcurrency(global, override) = override?.concurrency ?? global（纯函数，两面单测）。
 * Run: node --test test/workspace-config.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  WORKSPACE_CONFIG_FILENAME, workspaceConfigPath, readWorkspaceOverride, resolvedConcurrency,
} from '../lib/workspace-config.js'
import { CONFIG_FILENAME, configPath } from '../lib/autowonder-config.js'
import { readGlobalConfig } from '../lib/global-config.js'

const mkTmp = () => mkdtemp(join(tmpdir(), 'aw-wscfg-'))

/** 每用例独立 dataDir：进入置 env，finally 恢复（global-config.test 同款）。 */
async function withDataDir(fn) {
  const prev = process.env.AUTOWONDER_DATA_DIR
  const dir = await mkTmp()
  process.env.AUTOWONDER_DATA_DIR = dir
  try {
    return await fn(dir)
  } finally {
    if (prev === undefined) delete process.env.AUTOWONDER_DATA_DIR
    else process.env.AUTOWONDER_DATA_DIR = prev
    await rm(dir, { recursive: true, force: true })
  }
}

/* ───────────── 文件名：新文件避开旧迁移链（0134 教训） ───────────── */

test('override layer uses the NEW filename autowonder.workspace.json, never the archived autowonder.json', () => {
  assert.equal(WORKSPACE_CONFIG_FILENAME, 'autowonder.workspace.json')
  assert.notEqual(WORKSPACE_CONFIG_FILENAME, CONFIG_FILENAME, '不得复活旧全局名 autowonder.json（迁移/stale 链零触碰）')
  const ws = '/tmp/whatever'
  assert.notEqual(workspaceConfigPath(ws), configPath(ws), '覆盖层路径 ≠ 旧全局配置路径')
})

test('a workspace override file is NOT picked up as a migration source and never turns stale (0134 lesson)', async () => {
  await withDataDir(async (dataDir) => {
    const ws = await mkTmp()
    try {
      // 工作区里只有新覆盖文件（旧 autowonder.json 不存在）——全局缺失时读全局不得把它当迁移源。
      await writeFile(workspaceConfigPath(ws), JSON.stringify({ concurrency: 3 }, null, 2) + '\n')
      const out = await readGlobalConfig([ws])
      assert.equal(out.fileMissing, true, '全局仍缺失：覆盖文件不是迁移源')
      assert.equal(out.migrated, false, '未触发迁移')
      assert.deepEqual(out.stale, [], '覆盖文件不进 stale 观察清单')
    } finally {
      await rm(ws, { recursive: true, force: true })
    }
  })
})

/* ───────────── 读半三态：缺失 / 覆盖生效 / 部分覆盖 ───────────── */

test('missing override file → fileMissing:true + override:null', async () => {
  const ws = await mkTmp()
  try {
    const out = await readWorkspaceOverride(ws)
    assert.equal(out.file, workspaceConfigPath(ws))
    assert.equal(out.fileMissing, true)
    assert.equal(out.override, null)
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

test('valid override {concurrency:3} → override:{concurrency:3}', async () => {
  const ws = await mkTmp()
  try {
    await writeFile(workspaceConfigPath(ws), JSON.stringify({ concurrency: 3 }, null, 2) + '\n')
    const out = await readWorkspaceOverride(ws)
    assert.equal(out.fileMissing, false)
    assert.deepEqual(out.override, { concurrency: 3 })
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

test('normalize only accepts concurrency 1..99: junk/missing/out-of-range → override:null', async () => {
  const ws = await mkTmp()
  try {
    for (const raw of [{}, { concurrency: 'x' }, { concurrency: 0 }, { concurrency: 100 }, { concurrency: 3.5 }, { other: 1 }]) {
      await writeFile(workspaceConfigPath(ws), JSON.stringify(raw))
      const out = await readWorkspaceOverride(ws)
      assert.equal(out.override, null, `junk 覆盖回落 null：${JSON.stringify(raw)}`)
    }
    for (const c of [1, 99]) {
      await writeFile(workspaceConfigPath(ws), JSON.stringify({ concurrency: c }))
      const out = await readWorkspaceOverride(ws)
      assert.deepEqual(out.override, { concurrency: c }, `边界 ${c} 合法`)
    }
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

test('corrupt override JSON → ERR_CONFIG_CORRUPT（拒显不清，绝不静默清空）', async () => {
  const ws = await mkTmp()
  try {
    await writeFile(workspaceConfigPath(ws), '{ not json')
    await assert.rejects(
      () => readWorkspaceOverride(ws),
      (e) => e instanceof Error && e.message.startsWith('ERR_CONFIG_CORRUPT'),
    )
  } finally {
    await rm(ws, { recursive: true, force: true })
  }
})

/* ───────────── resolvedConcurrency 纯函数三态（design §2.3 两面单测） ───────────── */

test('resolvedConcurrency three states: global-only / override effective / partial junk falls back', () => {
  assert.equal(resolvedConcurrency(5, null), 5, '全局 only：无覆盖 → 生效=全局')
  assert.equal(resolvedConcurrency(5, { concurrency: 3 }), 3, '覆盖生效：override.concurrency 胜出')
  assert.equal(resolvedConcurrency(5, {}), 5, '部分覆盖（无合法 concurrency）→ 生效=全局')
  assert.equal(resolvedConcurrency(5, { concurrency: 'x' }), 5, 'junk 值 → 生效=全局')
  assert.equal(resolvedConcurrency(5, undefined), 5, 'override 缺席 → 生效=全局')
  assert.equal(resolvedConcurrency(5, { concurrency: 99 }), 99, '上边界 99 合法')
  assert.equal(resolvedConcurrency(5, { concurrency: 1 }), 1, '下边界 1 合法')
})
