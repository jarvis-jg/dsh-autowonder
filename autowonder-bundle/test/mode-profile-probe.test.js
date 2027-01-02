/**
 * WI-2026-0053 T3 → WI-2027-0021 DR-1 — defaultProfileProbe 真源切换（ADR-0007 迁移漏项修复）。
 *
 * 0020 实锤：探测仍读 ~/.dsh/digital-humans/<id>/profile.json（旧 profile.json 真源），而 ADR-0007（0133）起
 * 数字人真源=工作区 .agents/roles/<id>.md（模式预设 persona / 角色预设均读它）→ 新角色文件 aw-forwarder 在
 * ~/.dsh 下无 profile → 看板「模式」保存两模式抛 ERR_UNKNOWN_PROFILE（0020 D-2 / 0021 DR-1）。
 * 修正：defaultProfileProbe(ws) 读 <ws>/.agents/roles/<id>.md（existsSync）；注入式样（deps.profileExists）保留。
 * DR-1 契约不变：ws 缺失或 .agents/roles 不可读 → 'unknown' 降级 warning，绝不硬错。
 * 0021 P-2 教训：本文件全部用**真实默认 probe**（不注入 profileExists），注入 probe 只证结构。
 * Run: node --test test/mode-profile-probe.test.js   (from autowonder-bundle/)
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { defaultProfileProbe, validateMode, saveMode, loadModes } from '../lib/mode-store.js'
import { loadSquads } from '../lib/ticket-store.js'

// 自建 tmp 目录自清（0090 附带式样）
const probeTmpDirs = []
after(async () => { for (const d of probeTmpDirs.splice(0)) await rm(d, { recursive: true, force: true }) })

const roleText = (id) => `---\nid: ${id}\nname: "${id}"\n---\n\n## role\nr\n`

async function mkWs(prefix, roleIds = []) {
  const ws = await mkdtemp(join(tmpdir(), prefix))
  probeTmpDirs.push(ws)
  await mkdir(join(ws, 'tickets'), { recursive: true })
  if (roleIds.length) {
    await mkdir(join(ws, '.agents', 'roles'), { recursive: true })
    for (const id of roleIds) await writeFile(join(ws, '.agents', 'roles', `${id}.md`), roleText(id))
  }
  return ws
}

test('DR-1 defaultProfileProbe：真源=<ws>/.agents/roles/<id>.md（不再读 ~/.dsh profile.json）', async () => {
  const ws = await mkWs('aw-probe-roles-', ['aw-forwarder', 'aw-dispatcher'])
  const probe = defaultProfileProbe(ws)
  assert.equal(typeof probe, 'function', '返回 (id) => boolean|unknown 探测函数（注入式样同形）')
  assert.equal(probe('aw-forwarder'), true, '角色文件在场 → true（0020 D-2：新角色无 ~/.dsh profile 也能过）')
  assert.equal(probe('ghost'), false, '角色文件缺席 → false → ERR_UNKNOWN_PROFILE 可生效')
  assert.equal(probe('dh-aw-dispatcher'), false, '探测不剥 dh- 前缀（归一在 validateMode bareId，0057 语义不变）')
  // 回归锁：旧真源 ~/.dsh/digital-humans/<id>/profile.json 不再被命中——HOME 指到含该 profile 的目录，probe 仍报 false
  const home = await mkdtemp(join(tmpdir(), 'aw-probe-home-'))
  const prev = process.env.HOME
  try {
    await mkdir(join(home, '.dsh', 'digital-humans', 'legacy-dh'), { recursive: true })
    await writeFile(join(home, '.dsh', 'digital-humans', 'legacy-dh', 'profile.json'), '{}')
    process.env.HOME = home
    assert.equal(defaultProfileProbe(ws)('legacy-dh'), false, '~/.dsh profile.json 不再是真源（DR-1 回归锁）')
  } finally {
    if (prev === undefined) delete process.env.HOME
    else process.env.HOME = prev
    await rm(home, { recursive: true, force: true })
  }
})

test('DR-1 defaultProfileProbe：ws 缺失或 .agents/roles 不可读 → 降级 unknown（DR-1 契约不变）', async () => {
  assert.equal(defaultProfileProbe(undefined)('anyone'), 'unknown', 'ws 缺失 → 存在性未校验降级')
  assert.equal(defaultProfileProbe('')('anyone'), 'unknown', 'ws 空串 → 降级')
  const bare = await mkWs('aw-probe-bare-') // 无 .agents/roles
  assert.equal(defaultProfileProbe(bare)('anyone'), 'unknown', '.agents/roles 目录不存在 → 降级 unknown，绝不硬错')
})

test('DR-1 validateMode 联动：真实默认 probe 下 dispatcher 角色文件缺失为硬错（ERR_UNKNOWN_PROFILE）、在场通过、目录缺席降级 warning', async () => {
  const ws = await mkWs('aw-probe-mode-', ['real-dh'])
  // 只注入 squads；profileExists 不注入 = 走真实默认 probe
  const DEPS = { squads: { quickfix: { name: 'quickfix', steps: ['implement'], roles: ['dev'] } } }
  const ghost = { id: 'ghostmode', name: '幽灵模式', dispatcher: 'ghost-dh', roles: [], squads: ['quickfix'] }
  await assert.rejects(() => validateMode(ws, ghost, DEPS), /ERR_UNKNOWN_PROFILE.*ghost-dh/, '默认探测可用时 dispatcher 缺失为硬错')
  await assert.rejects(() => saveMode(ws, ghost, DEPS), /ERR_UNKNOWN_PROFILE/, 'saveMode 同链拒绝（不落盘）')
  const ok = { ...ghost, id: 'okmode', dispatcher: 'real-dh', roles: ['real-dh'], roleBindings: { dev: 'real-dh' } }
  const r = await validateMode(ws, ok, DEPS)
  assert.equal(r.mode.dispatcher, 'real-dh')
  assert.ok(!r.warnings.some((w) => w.includes('未校验')), '角色文件在场 → 零降级')
  const bare = await mkWs('aw-probe-mode-bare-')
  const degraded = await validateMode(bare, ok, DEPS)
  assert.ok(degraded.warnings.some((w) => w.includes('未校验') && w.includes('real-dh')), '.agents/roles 缺席 → 降级 warning 不硬错（DR-1 契约）')
})

test('AC2（0021 DR-1）：真实默认 probe 下真实工作副本 modes.json 两模式（it/nurse）validateMode 全过——不再抛 ERR_UNKNOWN_PROFILE: aw-forwarder', async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  assert.ok(existsSync(join(root, 'modes.json')) && existsSync(join(root, '.agents', 'roles')), `工作副本根 ${root} 须含 modes.json 与 .agents/roles（0020 收编后）`)
  const modes = await loadModes(root)
  assert.deepEqual(modes.map((m) => m.id).sort(), ['it', 'nurse'], '真实两模式在场')
  const squads = await loadSquads(join(root, 'squads'))
  for (const m of modes) {
    const { mode, warnings } = await validateMode(root, m, { squads }) // profileExists 不注入=真实默认 probe
    assert.equal(mode.id, m.id)
    assert.ok(!warnings.some((w) => w.includes('未校验')), `${m.id}：真实 probe 可用，零「未校验」降级`)
  }
  // 反证锁（0020 现场复刻）：同一真实 probe 对 modes.json 中不存在的数字人 → 硬错
  await assert.rejects(
    () => validateMode(root, { ...modes[0], id: 'x-ghost', dispatcher: 'aw-forwarder-ghost' }, { squads }),
    /ERR_UNKNOWN_PROFILE: 数字人不存在：aw-forwarder-ghost/,
  )
})
