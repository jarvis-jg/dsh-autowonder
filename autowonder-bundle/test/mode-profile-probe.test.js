/**
 * WI-2026-0053 T3 — defaultProfileProbe 路径修正（DR-4，0030 遗留缺陷顺带修一行）。
 *
 * 缺陷：探测 `~/.dsh/digital-humans/profiles/<id>/profile.json`，而 digital-humans 的真实数据层
 * 是 `~/.dsh/digital-humans/<id>/profile.json`（无 profiles 子层；cordis.patch.yml
 * `dataDir: dshHomePath('digital-humans')` 与 lib/store.js listProfiles/getProfile 均按此层读写）
 * → probe 恒 unknown，ERR_UNKNOWN_PROFILE 从未生效。修正后与 patch.yml dshHomePath 对齐，
 * 注释双向锚定 digital-humans/cordis.patch.yml；dataDir 若迁移须两端同步改（DR-4 注记）。
 * 既有 mode-store.test.js 全部走 deps.profileExists 注入，不受本修影响（design §6 表已核）。
 * Run: node --test test/mode-profile-probe.test.js   (from autowonder-bundle/)
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { defaultProfileProbe, validateMode, saveMode } from '../lib/mode-store.js'

// WI-2026-0090 附带：本文件自建 tmp 目录自清。0089 test-report 实测的 aw-probe-empty-* 泄漏存量
// 出自 T3 第二测（HOME=mkdtemp('aw-probe-empty-') 后未 rm）——登记到 probeTmpDirs，after 统一删除，
// 跑一次不再泄漏（AC5）；存量目录清理属环境操作，证据见 code-delivery。
const probeTmpDirs = []
after(async () => { for (const d of probeTmpDirs.splice(0)) await rm(d, { recursive: true, force: true }) })

test('T3 defaultProfileProbe：真实层级 ~/.dsh/digital-humans/<id>/profile.json（无 profiles 子层）', async () => {
  const home = await mkdtemp(join(tmpdir(), 'aw-probe-home-'))
  const prev = process.env.HOME
  try {
    await mkdir(join(home, '.dsh', 'digital-humans', 'dental-nurse-supervisor'), { recursive: true })
    await writeFile(join(home, '.dsh', 'digital-humans', 'dental-nurse-supervisor', 'profile.json'), '{}')
    process.env.HOME = home
    const probe = defaultProfileProbe()
    assert.equal(probe('dental-nurse-supervisor'), true, '存在的数字人 → true（修正后 ERR_UNKNOWN_PROFILE 可生效）')
    assert.equal(probe('ghost'), false, '不存在的数字人 → false')
    // 回归锁：老错误层级（profiles/ 子层）不得再被探测命中
    await mkdir(join(home, '.dsh', 'digital-humans', 'profiles', 'legacy-dh'), { recursive: true })
    await writeFile(join(home, '.dsh', 'digital-humans', 'profiles', 'legacy-dh', 'profile.json'), '{}')
    assert.equal(probe('legacy-dh'), false, 'profiles/ 子层路径不应命中（DR-4 修正回归锁）')
  } finally {
    if (prev === undefined) delete process.env.HOME
    else process.env.HOME = prev
    await rm(home, { recursive: true, force: true })
  }
})

test('T3 defaultProfileProbe：HOME 未设或目录不可读 → 降级 unknown（DR-1 契约不变）', async () => {
  const prev = process.env.HOME
  try {
    delete process.env.HOME
    const noHome = defaultProfileProbe()
    assert.equal(noHome('anyone'), 'unknown', 'HOME 未设 → 存在性未校验降级')
    const empty = await mkdtemp(join(tmpdir(), 'aw-probe-empty-'))
    probeTmpDirs.push(empty) // 自清登记：after 统一删除，不再泄漏 aw-probe-empty-*（WI-2026-0090）
    process.env.HOME = empty
    assert.equal(defaultProfileProbe()('anyone'), 'unknown', 'digital-humans 目录不存在 → 降级 unknown，绝不硬错')
  } finally {
    if (prev === undefined) delete process.env.HOME
    else process.env.HOME = prev
  }
})

test('T3 defaultProfileProbe：validateMode 联动——默认探测现在能抓出真实缺失（AC8 前置）', async () => {
  const home = await mkdtemp(join(tmpdir(), 'aw-probe-mode-'))
  const prev = process.env.HOME
  const ws = await mkdtemp(join(tmpdir(), 'aw-probe-ws-'))
  try {
    await mkdir(join(home, '.dsh', 'digital-humans'), { recursive: true }) // 目录存在但为空 → probe 可用且报 false
    process.env.HOME = home
    // squads 引用注入：本用例只测默认 probe（deps.profileExists 不注入），与 squad 白名单无关
    const DEPS = { squads: { quickfix: { name: 'quickfix', steps: ['implement'], roles: ['dev'] } } }
    const input = { id: 'ghostmode', name: '幽灵模式', dispatcher: 'ghost-dh', roles: [], squads: ['quickfix'] }
    await assert.rejects(() => validateMode(ws, input, DEPS), /ERR_UNKNOWN_PROFILE/, '默认探测可用时 dispatcher 缺失为硬错（probe 修复后）')
    await assert.rejects(() => saveMode(ws, input, DEPS), /ERR_UNKNOWN_PROFILE/)
  } finally {
    if (prev === undefined) delete process.env.HOME
    else process.env.HOME = prev
    await rm(home, { recursive: true, force: true })
    await rm(ws, { recursive: true, force: true })
  }
})
