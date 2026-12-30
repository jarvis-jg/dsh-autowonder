/**
 * WI-2026-0030 T-3/T-4 — ticket_init 的 mode 白名单校验（DEC-3 单向权威 + DEC-4 兜底语义）。
 * modes 数组由调用方注入（routes / index.js 都传 loadModes 结果）；未传时跳过校验——
 * 旧调用（158 基线全部测试）零行为变化。缺省 mode=it：不传 / 显式 'it' 都不写 frontmatter 键
 * （0014 先例：serializeFrontmatter 只输出 fm 已有键，旧票字节不变）。
 * Run: node --test test/mode-init.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { initTicket, loadSquads, parseFrontmatter } from '../lib/ticket-store.js'
import { DEFAULT_MODES, loadModes } from '../lib/mode-store.js'
import { apply } from '../index.js'

async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-mode-init-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n')
  return ws
}

const NURSE_MODE = {
  id: 'nurse', name: '护士主管模式', builtin: false, enabled: true,
  dispatcher: 'dental-nurse-supervisor', roles: ['dental-nurse-supervisor'],
  roleBindings: {}, squads: ['quickfix'], entry: '诊所会话 / IM',
}

const ARGS = (over = {}) => ({ id: 'WI-2099-3001', title: 't', squad: 'quickfix', repo: ws2, type: 'task', size: 'S', body: 'b', ...over })

async function ticketFm(ws, id = 'WI-2099-3001') {
  const t = parseFrontmatter(await readFile(join(ws, 'tickets', id, 'TICKET.md'), 'utf8'))
  return t
}

let ws2 // repo 路径占位（存在即可，initTicket 只检查 existsSync）

test('mode=nurse + squad ∈ nurse.squads → 创建成功，frontmatter mode 键紧跟 squad 之后', async () => {
  const ws = await tmpWs()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    const modes = [DEFAULT_MODES.it, NURSE_MODE]
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ mode: 'nurse' }), modes)
    assert.equal(r.action, 'created')
    const t = await ticketFm(ws)
    assert.equal(t.fm.mode, 'nurse')
    assert.equal(t.order.indexOf('mode'), t.order.indexOf('squad') + 1, 'FM_ORDER：mode 插在 squad 之后（design §6）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('mode=nurse + squad ∉ nurse.squads → ERR_MODE_SQUAD，报错列出该模式可用 squads', async () => {
  const ws = await tmpWs()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    const modes = [DEFAULT_MODES.it, NURSE_MODE]
    await assert.rejects(
      async () => initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ mode: 'nurse', squad: 'standard' }), modes),
      (e) => {
        assert.match(e.message, /ERR_MODE_SQUAD/)
        assert.match(e.message, /standard/, '越界的 squad 名出现')
        assert.match(e.message, /quickfix/, '列出该模式可用 squads（DEC-3）')
        return true
      },
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('mode=ghost → ERR_UNKNOWN_MODE，报错列出可用 mode id（含兜底 it）', async () => {
  const ws = await tmpWs()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    await assert.rejects(
      async () => initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ mode: 'ghost' }), [DEFAULT_MODES.it, NURSE_MODE]),
      (e) => {
        assert.match(e.message, /ERR_UNKNOWN_MODE/)
        assert.match(e.message, /it/, '可用清单含兜底缺省 it')
        assert.match(e.message, /nurse/, '可用清单含已登记自定义模式')
        return true
      },
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('缺省（不传 mode）+ 兜底 it → 创建成功且无 mode 键，序列化字节与不传 modes 的旧路径逐字节一致', async () => {
  const wsA = await tmpWs()
  const wsB = await tmpWs()
  try {
    ws2 = join(wsA, 'repo')
    await mkdir(ws2, { recursive: true })
    // wsA：传 modes（兜底缺省 it）+ 不传 mode；wsB：完全不传 modes（158 基线旧路径）
    const a = await initTicket(wsA, await loadSquads(join(wsA, 'squads')), ARGS(), await loadModes(wsA))
    const b = await initTicket(wsB, await loadSquads(join(wsB, 'squads')), ARGS())
    assert.equal(a.action, 'created')
    assert.equal(b.action, 'created')
    const ta = await readFile(join(wsA, 'tickets', 'WI-2099-3001', 'TICKET.md'), 'utf8')
    const tb = await readFile(join(wsB, 'tickets', 'WI-2099-3001', 'TICKET.md'), 'utf8')
    // 0114 ⑦ 加固：created/updated 是秒级时间戳，两次 initTicket 跨秒即逐字节不等（历史 flake 根因）。
    // 时间戳归一后再比对——容忍窗口仅限时间戳两行，其余任何字节差异仍精准打红。
    const scrubTs = (s) => s.replace(/^(created|updated): .*$/gm, '$1: <TS>')
    assert.equal(scrubTs(ta), scrubTs(tb), '缺省 it 不写 mode 键：两路径除时间戳外逐字节一致（基线零变化；0114 ⑦ 跨秒加固）')
    assert.ok(!/^mode:/m.test(ta), 'frontmatter 无 mode 键')
  } finally { await rm(wsA, { recursive: true, force: true }); await rm(wsB, { recursive: true, force: true }) }
})

test('显式 mode=it 同样不写键（缺省语义）；it.squads 白名单对 squad 仍生效（越界 ERR）', async () => {
  const ws = await tmpWs()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    const modes = await loadModes(ws) // 兜底 [it]
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ mode: 'it' }), modes)
    assert.equal(r.action, 'created')
    const t = await ticketFm(ws)
    assert.ok(!('mode' in t.fm), '显式 it == 缺省：不写键')
    // it.squads 不含 nurse 之外的假想值：用一个不在 it.squads 的 squad 名（先注入 yaml 使 squads 认识它）
    await writeFile(join(ws, 'squads', 'exotic.yaml'), 'steps:\n  - implement\nroles: []\n')
    await assert.rejects(
      async () => initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ id: 'WI-2099-3002', mode: 'it', squad: 'exotic' }), modes),
      /ERR_MODE_SQUAD/, 'it 兜底白名单外开票 → ERR（DEC-3 单向权威）',
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('WI-2026-0038：mode=it + squad=standard-ui → 创建成功、无 mode 键、序列七步齐（白名单第 8 条生效）', async () => {
  const ws = await tmpWs()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    // 注入仓内同款 standard-ui.yaml（tmp 工作区不共享主仓 squads/），loadModes 兜底缺省 it
    await writeFile(join(ws, 'squads', 'standard-ui.yaml'),
      'steps:\n  - clarifying\n  - prototype\n  - design+plan\n  - implement\n  - reviewing\n  - testing\n  - releasing\n' +
      'roles:\n  - pm\n  - ui-designer\n  - architect\n  - dev\n  - reviewer\n  - qa\n  - release\n')
    const modes = await loadModes(ws)
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ id: 'WI-2099-3003', squad: 'standard-ui' }), modes)
    assert.equal(r.action, 'created')
    const t = await ticketFm(ws, 'WI-2099-3003')
    assert.ok(!('mode' in t.fm), 'it 缺省语义：不写 mode 键')
    assert.equal(t.fm.squad, 'standard-ui')
    assert.ok(r.squad, 'initTicket 返回 squad 定义')
    assert.deepEqual(r.squad.steps, ['clarifying', 'prototype', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'], '七步齐')
    assert.ok(r.squad.roles.includes('ui-designer'))
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('modes 未传（旧调用）→ 不校验不写键：任意 squad 名照旧由 squads 层把关', async () => {
  const ws = await tmpWs()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    await writeFile(join(ws, 'squads', 'exotic.yaml'), 'steps:\n  - implement\nroles: []\n')
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ squad: 'exotic', mode: 'nurse' }))
    assert.equal(r.action, 'created', '未传 modes：mode 参数被忽略，行为与旧版一致')
    const t = await ticketFm(ws)
    assert.ok(!('mode' in t.fm))
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('index.js ticket_init schema 声明可选 mode 参数（additionalProperties:false 下不被工具层拒收）', () => {
  const registeredTools = []
  apply({
    registeredTools,
    logger: { info() {}, warn() {}, error() {} },
    get: () => undefined,
    effect: () => {},
    on: () => () => {},
    emit: () => {},
    tools: { register: (def) => { registeredTools.push(def) } },
    webServer: { register: () => {} },
  })
  const tool = registeredTools.find((t) => t.name === 'ticket_init')
  assert.ok(tool, 'ticket_init 已注册')
  assert.equal(tool.parameters.properties.mode?.type, 'string', 'mode 为可选 string')
  assert.deepEqual(tool.parameters.required, ['id'], 'mode 不在 required 里')
})

test('index.js ticket_init execute 把 loadModes 结果作为第 4 参传给 initTicket（routes 同款接线）', async () => {
  const index = await readFile(join(import.meta.dirname, '..', 'index.js'), 'utf8')
  assert.match(index, /loadModes\(workspace\)/, 'execute 内加载 modes 清单')
  assert.match(index, /initTicket\)\(workspace, squads, args, modes\)/, '第 4 参注入 initTicket')
})

/* ─────────────── WI-2026-0029 — nurse 正式白名单（squads:['nurse-mgmt']，复用 0030 initTicket 校验） ─────────────── */

// 0029 正式条目 fixture（与 release 经 POST /modes 建档的 payload 同构；roleBindings 键=机器岗位，A-4 拍板）
const NURSE_MODE_0029 = {
  id: 'nurse', name: '护士主管模式', builtin: false, enabled: true,
  dispatcher: 'dental-director', roles: ['dental-director', 'head-nurse', 'ppt-expert'],
  roleBindings: { pm: 'dental-director', architect: 'head-nurse', reviewer: 'dental-director', release: 'dental-director' },
  squads: ['nurse-mgmt'], entry: '诊所会话 / IM',
}

async function tmpWsNurse() {
  const ws = await tmpWs()
  await writeFile(
    join(ws, 'squads', 'nurse-mgmt.yaml'),
    'steps:\n  - clarifying\n  - design+plan\n  - reviewing\n  - releasing\nroles:\n  - pm\n  - architect\n  - reviewer\n  - release\n',
  )
  return ws
}

test('0029: mode=nurse + squad=nurse-mgmt → 创建成功且 fm.mode=nurse（白名单正向落盘）', async () => {
  const ws = await tmpWsNurse()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    const modes = [DEFAULT_MODES.it, NURSE_MODE_0029]
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ mode: 'nurse', squad: 'nurse-mgmt' }), modes)
    assert.equal(r.action, 'created')
    const t = await ticketFm(ws)
    assert.equal(t.fm.mode, 'nurse', 'fm.mode 落盘（非 it 模式写键，0030 FM_ORDER 语义）')
    assert.equal(t.fm.squad, 'nurse-mgmt')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0029: nurse 票传 standard → ERR_MODE_SQUAD（nurse 白名单不含 IT 流水线）', async () => {
  const ws = await tmpWsNurse()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    await assert.rejects(
      async () => initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ mode: 'nurse', squad: 'standard' }), [DEFAULT_MODES.it, NURSE_MODE_0029]),
      (e) => {
        assert.match(e.message, /ERR_MODE_SQUAD/)
        assert.match(e.message, /standard/, '越界的 squad 名出现')
        assert.match(e.message, /nurse-mgmt/, '报错列出 nurse 模式可用流水线（DEC-3 单向权威）')
        return true
      },
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0029: it 票传 nurse-mgmt → ERR_MODE_SQUAD（IT 白名单不含护士流水线，双向防串）', async () => {
  const ws = await tmpWsNurse()
  try {
    ws2 = join(ws, 'repo')
    await mkdir(ws2, { recursive: true })
    await assert.rejects(
      async () => initTicket(ws, await loadSquads(join(ws, 'squads')), ARGS({ mode: 'it', squad: 'nurse-mgmt' }), [DEFAULT_MODES.it, NURSE_MODE_0029]),
      (e) => {
        assert.match(e.message, /ERR_MODE_SQUAD/)
        assert.match(e.message, /nurse-mgmt/, '越界的 squad 名出现')
        return true
      },
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})
