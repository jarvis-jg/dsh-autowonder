/**
 * WI-2026-0030 R-1（返工）— resolveAssumption reject+newTitle 自动开后续票的 mode 白名单校验。
 * 修改方向（review.md）：a) caller-inject modes（保持 ticket-store 不 import mode-store 的单向依赖）；
 * b) 后续票以原票 fm.mode（缺省 it）做白名单校验，校验不过 → ERR（与 ticket_init 同语义）；
 * c) 无 modes 参数（旧调用方）行为不变。
 * Run: node --test test/assumption-mode.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

import { initTicket, handoff, resolveAssumption, loadSquads, parseFrontmatter } from '../lib/ticket-store.js'
import { BUILTIN_MODES, saveMode } from '../lib/mode-store.js'
import { handle, handleSafe, defaultDeps } from '../lib/routes.js'

const NURSE_MODE = {
  id: 'nurse', name: '护士主管模式', builtin: false, enabled: true,
  dispatcher: 'dental-nurse-supervisor', roles: ['dental-nurse-supervisor'],
  roleBindings: {}, squads: ['quickfix'], entry: '诊所会话 / IM',
}

async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-assume-mode-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n')
  await mkdir(join(ws, 'repo'), { recursive: true }) // initTicket 只检查 existsSync
  return ws
}

/** 建 nurse 原票（fm.mode=nurse，squad=quickfix ∈ nurse.squads）并登记一条 open 假设 A-1。 */
async function nurseTicketWithAssumption(ws, modes) {
  await initTicket(ws, await loadSquads(join(ws, 'squads')), {
    id: 'WI-2099-5001', title: '原票', squad: 'quickfix', repo: join(ws, 'repo'), type: 'task', size: 'S', body: 'b', mode: 'nurse',
  }, modes)
  await handoff(ws, { id: 'WI-2099-5001', role: 'dev', step: 'implement', verdict: 'DONE', assumptions: ['R-1 返工测试假设'] })
}

const followUpFm = async (ws) => parseFrontmatter(await readFile(join(ws, 'tickets', 'WI-2099-5002', 'TICKET.md'), 'utf8')).fm

test('① nurse 原票推翻假设自动开票：后续 squad 继承原票（∈nurse.squads）→ 创建成功且后续票 fm.mode=nurse', async () => {
  const ws = await tmpWs()
  try {
    const modes = [BUILTIN_MODES.it, NURSE_MODE]
    await nurseTicketWithAssumption(ws, modes)
    const out = await resolveAssumption(ws, 'WI-2099-5001', { n: 1, decision: 'reject', note: '按意见另开', newTitle: '后续票' }, modes)
    assert.ok(out.followUp && out.followUp.id === 'WI-2099-5002', '自动开了后续票')
    const fm = await followUpFm(ws)
    assert.equal(fm.squad, 'quickfix', '继承原票 squad')
    assert.equal(fm.mode, 'nurse', '后续票继承原票 fm.mode（评审推荐项 a）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('② 后续 squad 越界（newSquad=standard ∉ nurse.squads）→ ERR_MODE_SQUAD，与 ticket_init 同语义，不产生后续票', async () => {
  const ws = await tmpWs()
  try {
    const modes = [BUILTIN_MODES.it, NURSE_MODE]
    await nurseTicketWithAssumption(ws, modes)
    await assert.rejects(
      () => resolveAssumption(ws, 'WI-2099-5001', { n: 1, decision: 'reject', note: 'x', newTitle: '后续票', newSquad: 'standard' }, modes),
      /ERR_MODE_SQUAD/,
    )
    assert.ok(!existsSync(join(ws, 'tickets', 'WI-2099-5002')), '校验不过 → ERR，后续票未创建')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('③ 无 modes 参数（旧调用方）→ 行为不变：后续票照建、无校验、不写 mode 键', async () => {
  const ws = await tmpWs()
  try {
    await writeFile(join(ws, 'squads', 'exotic.yaml'), 'steps:\n  - implement\nroles: []\n')
    await nurseTicketWithAssumption(ws, undefined) // 旧路径原票：不传 modes，mode 不写键
    const out = await resolveAssumption(ws, 'WI-2099-5001', { n: 1, decision: 'reject', note: 'x', newTitle: '后续票', newSquad: 'exotic' })
    assert.ok(out.followUp && out.followUp.id === 'WI-2099-5002', '不传 modes：与旧版一致，后续票照建')
    const fm = await followUpFm(ws)
    assert.equal(fm.squad, 'exotic', '越界 squad 不被 mode 校验拦（由 squads 层把关，旧行为）')
    assert.ok(!('mode' in fm), '不写 mode 键')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('④ routes POST /assumption 接线：nurse 票 newSquad 越界 → 400 ERR_MODE_SQUAD（deps 已注入 loadModes）', async () => {
  const ws = await tmpWs()
  try {
    const deps = { ...defaultDeps(null), profileProbe: () => true }
    await saveMode(ws, NURSE_MODE, { profileProbe: () => true })
    await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, id: 'WI-2099-5001', title: '原票', squad: 'quickfix', repo: join(ws, 'repo'), mode: 'nurse', type: 'task', size: 'S', body: 'b' } }, deps)
    await handoff(ws, { id: 'WI-2099-5001', role: 'dev', step: 'implement', verdict: 'DONE', assumptions: ['路由接线假设'] })
    const bad = await handleSafe({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2099-5001', n: 1, decision: 'reject', note: 'x', newTitle: '后续票', newSquad: 'standard' } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_MODE_SQUAD/)
    assert.ok(!existsSync(join(ws, 'tickets', 'WI-2099-5002')), '路由路径同样拦截：后续票未创建')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('⑤ routes POST /assumption 接线：不传 newSquad → 200，后续票 fm.mode=nurse、squad 继承原票', async () => {
  const ws = await tmpWs()
  try {
    const deps = { ...defaultDeps(null), profileProbe: () => true }
    await saveMode(ws, NURSE_MODE, { profileProbe: () => true })
    const ok = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, id: 'WI-2099-5001', title: '原票', squad: 'quickfix', repo: join(ws, 'repo'), mode: 'nurse', type: 'task', size: 'S', body: 'b' } }, deps)
    assert.equal(ok.code, 200)
    await handoff(ws, { id: 'WI-2099-5001', role: 'dev', step: 'implement', verdict: 'DONE', assumptions: ['路由接线假设二'] })
    const rej = await handle({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2099-5001', n: 1, decision: 'reject', note: 'x', newTitle: '后续票' } }, deps)
    assert.equal(rej.code, 200)
    assert.ok(rej.body.followUp && rej.body.followUp.id === 'WI-2099-5002')
    const fm = await followUpFm(ws)
    assert.equal(fm.mode, 'nurse', '后续票继承原票 fm.mode')
    assert.equal(fm.squad, 'quickfix', '继承原票 squad（∈nurse.squads）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
