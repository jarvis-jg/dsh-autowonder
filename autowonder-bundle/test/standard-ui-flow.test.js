/**
 * WI-2026-0038 — standard-ui 全流程 fixture：clarifying → prototype → design+plan → implement
 * → reviewing → testing → releasing → close，逐棒 handoff(autoAdvance:true) mock 走通（不派真数字人）。
 * tmpWs 注入仓内同款 squads/standard-ui.yaml + loadModes 兜底缺省 it（modes.json 不存在）。
 * 断言 plan §3b：init 白名单/无 mode 键/七步齐；每棒 to.{status,step,assignee} 与
 * STEP_STATUS/STEP_ROLE 一致；close 后 lessons 索引可跑；exotic 对照仍 ERR（DEC-3 不 loosening）。
 * Run: node --test test/standard-ui-flow.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { initTicket, loadSquads, transition, handoff, readTicket } from '../lib/ticket-store.js'
import { DEFAULT_MODES, loadModes } from '../lib/mode-store.js'

const STANDARD_UI_YAML =
  'steps:\n  - clarifying\n  - prototype\n  - design+plan\n  - implement\n  - reviewing\n  - testing\n  - releasing\n' +
  'roles:\n  - pm\n  - ui-designer\n  - architect\n  - dev\n  - reviewer\n  - qa\n  - release\n'

/** 七步序列上每棒的岗位/状态（与 lib/ticket-store.js STEP_STATUS / STEP_ROLE 表同构，漂移即红）。 */
const CHAIN = [
  { step: 'clarifying', role: 'pm', verdict: 'DONE' },
  { step: 'prototype', role: 'ui-designer', verdict: 'DONE' },
  { step: 'design+plan', role: 'architect', verdict: 'DONE' },
  { step: 'implement', role: 'dev', verdict: 'DONE' },
  { step: 'reviewing', role: 'reviewer', verdict: 'PASS' },
  { step: 'testing', role: 'qa', verdict: 'PASS' },
  { step: 'releasing', role: 'release', verdict: 'DONE' },
]

async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-sui-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await writeFile(join(ws, 'squads', 'standard-ui.yaml'), STANDARD_UI_YAML)
  return ws
}

test('standard-ui 全流程：init 白名单 → 逐棒 handoff autoAdvance 原子推进 → close 索引 lessons', async () => {
  const ws = await tmpWs()
  try {
    // 1. initTicket（squad=standard-ui，mode 缺省 it）→ created、无 mode 键、squad.steps 七步齐
    const modes = await loadModes(ws) // 无 modes.json → 兜底 [it]
    const squads = await loadSquads(join(ws, 'squads'))
    const id = 'WI-2099-4001'
    const r = await initTicket(ws, squads, { id, title: 'UI 重度需求样例票', squad: 'standard-ui', repo: ws, body: 'mock' }, modes)
    assert.equal(r.action, 'created')
    assert.ok(!('mode' in r.fm), '缺省 it 不写 mode 键')
    assert.deepEqual(r.squad.steps, ['clarifying', 'prototype', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'])
    assert.equal(r.squad.roles.includes('ui-designer'), true)
    assert.equal(r.fm.assignee, 'dispatcher')

    // 2. intake → clarifying（pm）：首个迁移显式 transition
    await transition(ws, { id, status: 'clarifying', step: 'clarifying', assignee: 'pm', summary: '派 pm 澄清' })

    // 3. 逐棒 handoff(autoAdvance:true) 原子推进；每棒 to 与 STEP_STATUS/STEP_ROLE 断言一致
    const expected = { clarifying: 'prototype', prototype: 'design+plan', 'design+plan': 'implement', implement: 'reviewing', reviewing: 'testing', testing: 'releasing' }
    for (const seg of CHAIN) {
      const h = await handoff(ws, { id, role: seg.role, step: seg.step, verdict: seg.verdict, summary: 'mock 内容', autoAdvance: true })
      assert.equal(h.autoAdvance?.advanced, true, `${seg.step} 棒应原子推进`)
      const fm = (await readTicket(ws, id)).fm
      if (seg.step === 'releasing') {
        assert.deepEqual(h.autoAdvance.to, { status: 'done', step: 'close', assignee: 'dispatcher' }, '最后一棒 autoAdvance → done/close/dispatcher')
        assert.equal(fm.status, 'done')
        assert.equal(typeof h.lessonsIndexed, 'number', 'close 后 lessons 索引可跑（计数不崩）')
      } else {
        // 逐棒精确断言 status/step/assignee（prototype 与 design+plan 共享 planning）
        const byStep = {
          prototype: { status: 'planning', step: 'prototype', assignee: 'ui-designer' },
          'design+plan': { status: 'planning', step: 'design+plan', assignee: 'architect' },
          implement: { status: 'implementing', step: 'implement', assignee: 'dev' },
          reviewing: { status: 'reviewing', step: 'reviewing', assignee: 'reviewer' },
          testing: { status: 'testing', step: 'testing', assignee: 'qa' },
          releasing: { status: 'releasing', step: 'releasing', assignee: 'release' },
        }
        assert.deepEqual(h.autoAdvance.to, byStep[expected[seg.step]], `${seg.step} → ${expected[seg.step]} 的 to 应匹配 STEP_STATUS/STEP_ROLE`)
        assert.deepEqual({ status: fm.status, step: fm.step, assignee: fm.assignee }, byStep[expected[seg.step]], 'frontmatter 已同步')
      }
    }
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('standard-ui 集成守卫：prototype 步 assignee=dev 被拒（DR-1 工具级）、handoff 岗位不符被拒', async () => {
  const ws = await tmpWs()
  try {
    const modes = await loadModes(ws)
    const squads = await loadSquads(join(ws, 'squads'))
    const id = 'WI-2099-4002'
    await initTicket(ws, squads, { id, title: '守卫样例票', squad: 'standard-ui', repo: ws, body: 'mock' }, modes)
    await assert.rejects(
      async () => transition(ws, { id, status: 'planning', step: 'prototype', assignee: 'dev', summary: '越权派 dev' }),
      /ERR_ILLEGAL_TRANSITION[\s\S]*岗位/,
      'prototype 步拒 dev（legalTransition 岗位守卫）',
    )
    await transition(ws, { id, status: 'clarifying', step: 'clarifying', assignee: 'pm', summary: '派 pm' })
    await transition(ws, { id, status: 'planning', step: 'prototype', assignee: 'ui-designer', summary: '派 ui-designer' })
    await assert.rejects(
      async () => handoff(ws, { id, role: 'dev', step: 'prototype', verdict: 'DONE', summary: '岗位不符' }),
      /ERR_ROLE_MISMATCH/,
      'handoff 的 role 必须是该步岗位（dispatcher 除外）',
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('白名单双断言：standard-ui 在 it 白名单内（常量+兜底 loadModes）；对照 exotic 仍 ERR（DEC-3 不 loosening）', async () => {
  const ws = await tmpWs()
  try {
    assert.ok(DEFAULT_MODES.it.squads.includes('standard-ui'), 'DEFAULT_MODES.it.squads 常量含 standard-ui（A-1）')
    const modes = await loadModes(ws)
    assert.equal(modes[0].id, 'it')
    assert.ok(modes[0].squads.includes('standard-ui'), '兜底 it 条目白名单含 standard-ui')
    await writeFile(join(ws, 'squads', 'exotic.yaml'), 'steps:\n  - implement\nroles: []\n')
    const squads = await loadSquads(join(ws, 'squads'))
    await assert.rejects(
      async () => initTicket(ws, squads, { id: 'WI-2099-4003', title: 'x', squad: 'exotic', repo: ws, body: 'b' }, modes),
      /ERR_MODE_SQUAD/,
      'it 白名单外（exotic）仍拒绝：增值不 loosening',
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})
