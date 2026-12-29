/**
 * WI-2026-0110 — 工单配置全局单源（lib/global-config.js）。
 *
 * 契约（evidence/design-notes.md §3）：
 * - 位置：bundle 数据目录 .data/config.json（env AUTOWONDER_DATA_DIR 可覆盖；@local link 安装
 *   ⇒ 运行目录=仓内 bundle 目录，重启持久）；
 * - 迁移（自动，读触发）：全局文件缺失时扫候选旧 per-workspace autowonder.json（defaultWorkspace
 *   优先排序），取首个存在者的值写全局；迁移前每个旧文件备份 <同目录>/autowonder.json.bak（复制，
 *   绝不删除/改写旧文件）；旧文件 JSON 损坏 → ERR_CONFIG_CORRUPT 停（0014 纪律，绝不静默清空）；
 * - DR①：迁移后旧文件被外部改动（mtime > migratedAt）→ 响应 stale:[路径]（警告不吞，不阻塞）；
 * - 保存只写全局（不做 per-workspace 并行双写——不做清单），partial 读-并-写语义不变。
 * Run: node --test test/global-config.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile, stat, utimes } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { readGlobalConfig, saveGlobalConfig, globalDataDir, globalConfigPath, GLOBAL_CONFIG_FILENAME } from '../lib/global-config.js'
import { CONFIG_FILENAME } from '../lib/autowonder-config.js'

const mkTmp = () => mkdtemp(join(tmpdir(), 'aw-globalcfg-'))

/** 每用例独立 dataDir：进入置 env，finally 恢复。 */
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

const legacyWrite = async (ws, config) => writeFile(join(ws, CONFIG_FILENAME), JSON.stringify(config, null, 2) + '\n')

test('readGlobalConfig: 无全局无旧文件 → 默认配置 + fileMissing:true（原缺省语义，不写盘）', async () => {
  await withDataDir(async (dir) => {
    const ws = await mkTmp()
    try {
      const out = await readGlobalConfig([ws])
      assert.equal(out.fileMissing, true)
      assert.deepEqual(out.config, { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })
      assert.equal(out.migrated, false)
      assert.deepEqual(out.stale, [])
      await assert.rejects(() => stat(globalConfigPath(dir)), '缺省读绝不创建全局文件')
    } finally { await rm(ws, { recursive: true, force: true }) }
  })
})

test('readGlobalConfig: 全局缺失 + 旧文件在场 → 一次性迁移（值进全局 + .bak 备份 + 旧文件原样保留）', async () => {
  await withDataDir(async (dir) => {
    const ws = await mkTmp()
    try {
      const raw = await legacyWrite(ws, { concurrency: 9, sort: { dim: 'usage', dir: 'asc' } })
      const out = await readGlobalConfig([ws])
      assert.equal(out.migrated, true, '本次读完成迁移')
      assert.equal(out.fileMissing, false)
      assert.deepEqual(out.config, { concurrency: 9, sort: { dim: 'usage', dir: 'asc' } }, '旧配置值原样进全局')
      assert.equal(out.file, globalConfigPath(dir))
      // 全局文件落盘 + 形态
      const stored = JSON.parse(await readFile(globalConfigPath(dir), 'utf8'))
      assert.equal(stored.config.concurrency, 9)
      assert.ok(stored.meta?.migratedAt, 'meta.migratedAt 记录迁移时刻')
      assert.deepEqual(stored.meta.migratedFrom, [join(ws, CONFIG_FILENAME)], 'migratedFrom 记录迁移源（DR① 观察面）')
      // 旧文件：原样保留 + .bak 备份在场
      assert.equal(await readFile(join(ws, CONFIG_FILENAME), 'utf8'), raw, '旧文件字节级原样（只读兜底，绝不改写）')
      assert.equal(await readFile(join(ws, `${CONFIG_FILENAME}.bak`), 'utf8'), raw, '.bak 同目录备份在场')
    } finally { await rm(ws, { recursive: true, force: true }) }
  })
})

test('readGlobalConfig: 迁移幂等——第二次读不再迁移不重写（migrated=false，全局值保持）', async () => {
  await withDataDir(async (dir) => {
    const ws = await mkTmp()
    try {
      await legacyWrite(ws, { concurrency: 9 })
      await readGlobalConfig([ws])
      const first = JSON.parse(await readFile(globalConfigPath(dir), 'utf8'))
      const second = await readGlobalConfig([ws])
      assert.equal(second.migrated, false)
      assert.deepEqual(second.config, { concurrency: 9, sort: { dim: 'id', dir: 'desc' } })
      const after = JSON.parse(await readFile(globalConfigPath(dir), 'utf8'))
      assert.deepEqual(after, first, '全局文件字节级未变（零重写）')
    } finally { await rm(ws, { recursive: true, force: true }) }
  })
})

test('readGlobalConfig: 旧文件 JSON 损坏 → ERR_CONFIG_CORRUPT 停（不迁移不清空不写全局）', async () => {
  await withDataDir(async (dir) => {
    const ws = await mkTmp()
    try {
      await writeFile(join(ws, CONFIG_FILENAME), '{oops')
      await assert.rejects(() => readGlobalConfig([ws]), /ERR_CONFIG_CORRUPT/)
      await assert.rejects(() => stat(globalConfigPath(dir)), '损坏停机时不落全局')
    } finally { await rm(ws, { recursive: true, force: true }) }
  })
})

test('readGlobalConfig: 多候选旧文件 → defaultWorkspace（首候选）优先，其余进 migratedFrom 观察', async () => {
  await withDataDir(async (dir) => {
    const wsA = await mkTmp()
    const wsB = await mkTmp()
    try {
      await legacyWrite(wsA, { concurrency: 11 })
      await legacyWrite(wsB, { concurrency: 22 })
      const out = await readGlobalConfig([wsA, wsB])
      assert.equal(out.config.concurrency, 11, '首候选（defaultWorkspace 排序由调用方保证）优先')
      const stored = JSON.parse(await readFile(globalConfigPath(dir), 'utf8'))
      assert.deepEqual(stored.meta.migratedFrom, [join(wsA, CONFIG_FILENAME), join(wsB, CONFIG_FILENAME)], '两个旧文件都进观察清单')
    } finally { await rm(wsA, { recursive: true, force: true }); await rm(wsB, { recursive: true, force: true }) }
  })
})

test('DR① readGlobalConfig: 迁移后旧文件被外部改动（mtime 新于 migratedAt）→ stale 警告不吞不阻塞', async () => {
  await withDataDir(async (dir) => {
    const ws = await mkTmp()
    try {
      await legacyWrite(ws, { concurrency: 9 })
      await readGlobalConfig([ws])
      // 外部改动旧文件（mtime 推后）
      const f = join(ws, CONFIG_FILENAME)
      const { mtimeMs, atimeMs } = await stat(f)
      await utimes(f, new Date(atimeMs), new Date(Date.now() + 5000))
      void mtimeMs
      const out = await readGlobalConfig([ws])
      assert.deepEqual(out.stale, [f], 'stale 列出被外部改动的旧文件路径（警告面）')
      assert.equal(out.fileMissing, false, '警告不阻塞正常读')
    } finally { await rm(ws, { recursive: true, force: true }) }
  })
})

test('saveGlobalConfig: 只写全局（partial 合并），旧文件零接触', async () => {
  await withDataDir(async (dir) => {
    const ws = await mkTmp()
    try {
      const raw = await legacyWrite(ws, { concurrency: 9 })
      await readGlobalConfig([ws])
      await saveGlobalConfig({ concurrency: 3 })
      const stored = JSON.parse(await readFile(globalConfigPath(dir), 'utf8'))
      assert.equal(stored.config.concurrency, 3)
      assert.deepEqual(stored.config.sort, { dim: 'id', dir: 'desc' }, '未提供字段保留现值（partial）')
      assert.equal(await readFile(join(ws, CONFIG_FILENAME), 'utf8'), raw, '旧文件零接触（不做并行双写）')
    } finally { await rm(ws, { recursive: true, force: true }) }
  })
})

test('saveGlobalConfig: 全局缺失时保存=从默认起步（不触发迁移扫描）；全局 JSON 损坏 → ERR_CONFIG_CORRUPT', async () => {
  await withDataDir(async (dir) => {
    try {
      const out = await saveGlobalConfig({ concurrency: 4 })
      assert.equal(out.config.concurrency, 4)
      await saveGlobalConfig({ concurrency: 4 })
      await writeFile(globalConfigPath(dir), '{oops')
      await assert.rejects(() => saveGlobalConfig({ concurrency: 5 }), /ERR_CONFIG_CORRUPT/, '损坏拒绝覆盖（先读后写）')
    } finally { /* withDataDir 清理 */ }
  })
})

test('路径契约：globalDataDir 环境覆盖 + 默认 bundle 内 .data；全局文件名常量导出', () => {
  delete process.env.AUTOWONDER_DATA_DIR
  try {
    assert.ok(globalConfigPath().endsWith(join('.data', GLOBAL_CONFIG_FILENAME)), '默认= bundle 数据目录 .data/config.json')
    assert.notEqual(globalConfigPath(), join(process.cwd(), '.data', GLOBAL_CONFIG_FILENAME), '不是进程 cwd（宿主启动目录）')
    process.env.AUTOWONDER_DATA_DIR = '/tmp/aw-x'
    assert.equal(globalDataDir(), '/tmp/aw-x')
    assert.equal(globalConfigPath(), join('/tmp/aw-x', GLOBAL_CONFIG_FILENAME))
  } finally { delete process.env.AUTOWONDER_DATA_DIR }
})
