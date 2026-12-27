/**
 * WI-2026-0067（ADR-0004 D3）— workspace 根 autowonder.json 配置 store。
 *
 * 三层（契约 = tickets/WI-2026-0067/evidence/api-contract.md §1-2/§6）：
 * 1. 读侧（readConfig/normalizeConfig）：缺失回落默认（concurrency 5 + sort id-desc，A-⑤）；
 *    损坏抛 ERR_CONFIG_CORRUPT 拒绝覆盖（projects.json 同款）；语义垃圾逐字段净化（读侧永不因值垃圾而炸）。
 * 2. 写侧（saveConfig/validateConfigPatch）：严格白名单校验（ERR_CONFIG_BAD_*，DR-7 钳制 1..99）；
 *    withLock('config:<ws>') 串行 + atomicWrite（tmp+rename，projects.json 先例）；partial 读-并-写。
 * 3. 漂移守卫：排序白名单 client.js inline 副本 ↔ lib 常量对账（api-contract §6 枚举落点表）。
 * Run: node --test test/autowonder-config.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  readConfig, saveConfig, validateConfigPatch, normalizeConfig,
  configPath, SORT_DIMS, SORT_DIRS, CONCURRENCY_MIN, CONCURRENCY_MAX, DEFAULT_CONFIG,
} from '../lib/autowonder-config.js'

const mkWs = () => mkdtemp(join(tmpdir(), 'aw-config-'))

/* ── 1. 读侧：缺失回落默认 / 合法读回 / 损坏拒绝 / 语义垃圾净化 ── */

test('readConfig: 文件缺失 → 默认配置（concurrency 5 + sort id-desc）且 fileMissing:true（A-⑤）', async () => {
  const w = await mkWs()
  try {
    const out = await readConfig(w)
    assert.equal(out.fileMissing, true)
    assert.equal(out.file, join(w, 'autowonder.json'))
    assert.deepEqual(out.config, { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })
    assert.equal(out.workspace, w)
    assert.deepEqual(DEFAULT_CONFIG, { concurrency: 5, sort: { dim: 'id', dir: 'desc' } }, 'DEFAULT_CONFIG 与 A-⑤ 默认一致')
  } finally { await rm(w, { recursive: true, force: true }) }
})

test('readConfig: 合法文件原样读回（configPath = workspace 根，与 projects.json/modes.json 同位）', async () => {
  const w = await mkWs()
  try {
    await writeFile(configPath(w), JSON.stringify({ concurrency: 12, sort: { dim: 'usage', dir: 'asc' } }))
    const out = await readConfig(w)
    assert.equal(out.fileMissing, false)
    assert.deepEqual(out.config, { concurrency: 12, sort: { dim: 'usage', dir: 'asc' } })
  } finally { await rm(w, { recursive: true, force: true }) }
})

test('readConfig: 损坏 JSON → ERR_CONFIG_CORRUPT 拒绝（避免静默清空，projects.json 同款）', async () => {
  const w = await mkWs()
  try {
    await writeFile(configPath(w), '{oops')
    await assert.rejects(() => readConfig(w), /ERR_CONFIG_CORRUPT/)
  } finally { await rm(w, { recursive: true, force: true }) }
})

test('normalizeConfig: 语义垃圾逐字段回落默认（读侧净化，永不炸）', () => {
  assert.deepEqual(normalizeConfig({ concurrency: 0, sort: { dim: 'x', dir: 'y' } }), { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })
  assert.deepEqual(normalizeConfig({ concurrency: '5', sort: 'no' }), { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })
  assert.deepEqual(normalizeConfig({ concurrency: 7 }), { concurrency: 7, sort: { dim: 'id', dir: 'desc' } })
  assert.deepEqual(normalizeConfig(null), { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })
  assert.deepEqual(normalizeConfig([1, 2]), { concurrency: 5, sort: { dim: 'id', dir: 'desc' } }, '数组形态也按垃圾处理')
  assert.deepEqual(normalizeConfig({ concurrency: 99, sort: { dim: 'usage', dir: 'desc' } }), { concurrency: 99, sort: { dim: 'usage', dir: 'desc' } })
})

/* ── 2. 写侧：白名单校验（DR-7）+ partial 读-并-写 + 损坏拒绝覆盖 ── */

test('validateConfigPatch: 合法 patch 原样通过（含空 patch 与 partial sort）', () => {
  assert.deepEqual(validateConfigPatch({ concurrency: 3 }), { concurrency: 3 })
  assert.deepEqual(validateConfigPatch({ sort: { dim: 'usage', dir: 'asc' } }), { sort: { dim: 'usage', dir: 'asc' } })
  assert.deepEqual(validateConfigPatch({ sort: { dim: 'usage' } }), { sort: { dim: 'usage' } }, 'partial sort 只带 dim')
  assert.deepEqual(validateConfigPatch({}), {})
})

test('validateConfigPatch: concurrency 0/负/非整数/越界/字符串 → ERR_CONFIG_BAD_CONCURRENCY（DR-7 钳制 1..99）', () => {
  for (const bad of [0, -1, 1.5, 100, 99.9, '5', null, true, NaN, Infinity]) {
    assert.throws(() => validateConfigPatch({ concurrency: bad }), /ERR_CONFIG_BAD_CONCURRENCY/, `bad=${String(bad)}`)
  }
  assert.equal(CONCURRENCY_MIN, 1)
  assert.equal(CONCURRENCY_MAX, 99)
})

test('validateConfigPatch: dim/dir 白名单外 → ERR_CONFIG_BAD_SORT_DIM / ERR_CONFIG_BAD_SORT_DIR；sort 非对象 → ERR_CONFIG_BAD_SORT', () => {
  assert.throws(() => validateConfigPatch({ sort: { dim: 'created' } }), /ERR_CONFIG_BAD_SORT_DIM/)
  assert.throws(() => validateConfigPatch({ sort: { dir: 'up' } }), /ERR_CONFIG_BAD_SORT_DIR/)
  assert.throws(() => validateConfigPatch({ sort: 'usage-asc' }), /ERR_CONFIG_BAD_SORT/)
  assert.throws(() => validateConfigPatch({ sort: null }), /ERR_CONFIG_BAD_SORT/)
})

test('saveConfig: 全新写入 → 读回一致；partial 合并（只给 sort → concurrency 保留）', async () => {
  const w = await mkWs()
  try {
    const out = await saveConfig(w, { concurrency: 8 })
    assert.equal(out.fileMissing, false)
    assert.deepEqual(out.config, { concurrency: 8, sort: { dim: 'id', dir: 'desc' } })
    const onDisk = JSON.parse(await readFile(configPath(w), 'utf8'))
    assert.deepEqual(onDisk, { concurrency: 8, sort: { dim: 'id', dir: 'desc' } })
    const out2 = await saveConfig(w, { sort: { dim: 'usage', dir: 'asc' } })
    assert.deepEqual(out2.config, { concurrency: 8, sort: { dim: 'usage', dir: 'asc' } }, '只给 sort → concurrency 保留（读-并-写）')
    const out3 = await saveConfig(w, {})
    assert.deepEqual(out3.config, { concurrency: 8, sort: { dim: 'usage', dir: 'asc' } }, '空 patch = 以现值落盘一次')
  } finally { await rm(w, { recursive: true, force: true }) }
})

test('saveConfig: 损坏文件拒绝覆盖（ERR_CONFIG_CORRUPT，先读后写，文件保持原样）', async () => {
  const w = await mkWs()
  try {
    await writeFile(configPath(w), 'not json')
    await assert.rejects(() => saveConfig(w, { concurrency: 5 }), /ERR_CONFIG_CORRUPT/)
    assert.equal(await readFile(configPath(w), 'utf8'), 'not json', '损坏文件未被改写（人工修复前拒绝写）')
  } finally { await rm(w, { recursive: true, force: true }) }
})

/* ── 3. 漂移守卫：排序白名单两侧同步（api-contract §6 枚举落点表） ── */

test('漂移守卫：client.js inline SORT_DIMS/SORT_DIRS ↔ lib 常量一致（枚举落点表锁定）', async () => {
  const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')
  const arrOf = (name) => {
    const m = src.match(new RegExp(`const ${name} = \\[([^\\]]+)\\]`))
    assert.ok(m, `client.js 存在 const ${name} = [...]`)
    return m[1].match(/'[^']+'/g).map((s) => s.slice(1, -1))
  }
  assert.deepEqual(arrOf('SORT_DIMS'), SORT_DIMS, '排序维度白名单两侧同步')
  assert.deepEqual(arrOf('SORT_DIRS'), SORT_DIRS, '排序方向白名单两侧同步')
})

/* ── 4. WI-2026-0074 前端面守卫：配置页 /config 调用显式携带 workspace ──
 * 背景：运行服务器语境下服务端 defaultWorkspace 解析错目录（根因见 test/routes.test.js 同票节），
 * 前端裸调 GET /config 拿回错误 workspace → 分区①面板空显 + POST 把错 workspace 落盘。
 * 口径：workspace 来源与看板其他面板同源（board-all groups[0].workspace = BacklogPanel/LessonsPanel
 * 的 all[0]?.workspace 同款），GET/POST 一律显式携带。 */

test('WI-2026-0074 守卫：/config 调用必须有 board-all 同源显式带参路径（首拉宽容降级 + 到位重拉自愈）', async () => {
  const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')
  // 显式带参调用至少两处：SettingsPage（wsSrc 到位后重拉）+ BoardPage 排序读侧（data 到位后重拉）。
  const explicit = [...src.matchAll(/\/autowonder\/config\?workspace=\$\{encodeURIComponent\(/g)]
  assert.ok(explicit.length >= 2, `显式 ?workspace= 调用至少两处，实测 ${explicit.length}`)
  // 同源口径锁定：workspace 一律取 board-all groups[0].workspace（与 BacklogPanel/LessonsPanel 的
  // all[0]?.workspace 同源——修复前 SettingsPage 唯一来源是 GET /config 回显，恰好是错显链的起点）。
  const sameSource = [...src.matchAll(/(?:data\?)?\.groups\?\.\[0\]\?\.workspace/g)]
  assert.ok(sameSource.length >= 2, `board-all groups[0].workspace 同源接线至少两处（SettingsPage + BoardPage），实测 ${sameSource.length}`)
})

test('WI-2026-0074 守卫：POST /autowonder/config 的调用体首键必须是 workspace（同源显式传参，锁定既有行为）', async () => {
  const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')
  const posts = [...src.matchAll(/post\('\/autowonder\/config',\s*\{\s*workspace/g)]
  assert.ok(posts.length >= 2, `saveConc 与 setSort 两处 POST 都必须带 workspace 键，实测 ${posts.length}`)
})
