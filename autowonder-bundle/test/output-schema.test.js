/**
 * WI-2026-0049 — 工具返回值 output schema 契约测试（先红后绿）。
 *
 * 现象：index.js 六个 ticket_* 工具的 output.schema 共用空 OBJ（{type:'object',additionalProperties:false}
 * 且无 properties）→ handler 返回的任何带字段对象都被 DSH 工具层拒（ToolOutputError「返回输出违反 schema」），
 * 而副作用（写盘 / frontmatter 推进）已经落盘——0038/0047 dev 与调度员会话每次调用均实报。
 *
 * 本文件把「真实 execute 返回」对「注册到 ctx.tools.register 的 output.schema」逐工具校验：
 * mockCtx + apply() 拿注册定义（照 change-bus.test.js），fixture 工单 + fixture repo 上真实调用
 * execute（照 workspace-e2e.test.js），再对 schema 校验返回值。修法是补齐 properties 声明
 * （保持 additionalProperties:false 严格风格——修声明，不弱化校验）。
 *
 * 校验器为 ajv 风格子集自实现，语义对齐 @deepseek-ai/dsh-tools validateJsonSchemaValue 强制子集：
 * 支持 type（单值）/ properties / required / additionalProperties:false / items / oneOf；
 * properties 声明了但值缺失（或 undefined，经 lj() lossless 后已被剔除）的键跳过子校验；
 * 违规不截断，全部列出（与运行时 ToolOutputError 的 violations 一致）。
 * Run: node --test test/output-schema.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1' // apply() 里不得真的起 self-reload 监听

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { apply } from '../index.js'
import { initTicket, loadSquads, transition } from '../lib/ticket-store.js'
import { validateProject, saveProject } from '../lib/project-store.js'
import { makeRepo } from '../test-support/git-fixture.js'

/* ── mini 校验器：语义对齐 @deepseek-ai/dsh-tools 的强制 JSON-Schema 子集 ── */

function validate(schema, value, path = 'value') {
  const v = []
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((b) => validate(b, value, path).length === 0).length
    if (matches !== 1) v.push(`"${path}" must match exactly one oneOf branch (matched ${matches})`)
    return v
  }
  const t = schema.type
  if (t === undefined) return v // 无约束节点：值已是 lossless JSON（handler 经 lj() 包装）
  switch (t) {
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) { v.push(`"${path}" must be an object`); return v }
      for (const k of schema.required || []) {
        if (!(k in value) || value[k] === undefined) v.push(`missing required property "${path}.${k}"`)
      }
      for (const [k, sub] of Object.entries(schema.properties || {})) {
        if (!(k in value) || value[k] === undefined) continue
        v.push(...validate(sub, value[k], `${path}.${k}`))
      }
      if (schema.additionalProperties === false) {
        for (const k of Object.keys(value)) {
          if (!(k in (schema.properties || {}))) v.push(`"${path}.${k}" is not a declared property (additionalProperties: false)`)
        }
      }
      return v
    }
    case 'array': {
      if (!Array.isArray(value)) { v.push(`"${path}" must be an array`); return v }
      if (schema.items) value.forEach((x, i) => v.push(...validate(schema.items, x, `${path}[${i}]`)))
      return v
    }
    case 'string': if (typeof value !== 'string') v.push(`"${path}" must be a string`); return v
    case 'boolean': if (typeof value !== 'boolean') v.push(`"${path}" must be a boolean`); return v
    case 'number': if (typeof value !== 'number' || !Number.isFinite(value)) v.push(`"${path}" must be a number`); return v
    case 'integer': if (typeof value !== 'number' || !Number.isInteger(value)) v.push(`"${path}" must be an integer`); return v
    case 'null': if (value !== null) v.push(`"${path}" must be null`); return v
    default: return v
  }
}

/** 校验「execute 真实返回」对「注册的 output.schema」；违规全列出，断言失败信息可直接当差集清单读。 */
async function executeConforms(defs, name, args, exec = {}) {
  const def = defs[name]
  assert.ok(def, `工具 ${name} 已注册`)
  const value = await def.execute(args, exec)
  const violations = validate(def.output.schema, value)
  assert.deepEqual(violations, [], `${name} 返回值违反其 output.schema（声明漂移）：\n${violations.join('\n')}`)
  return value
}

/* ── mockCtx（照 change-bus.test.js：保存完整 def 而不只是名字）── */

function mockCtx() {
  const listeners = new Map()
  const effects = []
  const registered = { tools: [], web: [] }
  // WI-2027-0021：ticket_spawn 生产 io 经 ctx.tools.getRegistration('schedule_create'|'schedule_list') 接宿主排程
  // 工具；mock 以假排程工具顶替（真 spawn 不在测试内）。scheduleItems 可由用例拨动以构造 exists 幂等分支。
  const scheduleItems = []
  const fakeSchedule = {
    schedule_create: {
      execute: async (a) => ({ id: 'schedule-mock-1', title: a.title, prompt: a.prompt, scheduledAt: '2027-01-02T13:02:00.000Z',
        scheduledAtLocal: '2027-01-02 21:02', target: { kind: 'new', create: {} }, status: 'active', rrule: a.rrule }),
    },
    schedule_list: { execute: async () => ({ items: scheduleItems, shown: scheduleItems.length, total: scheduleItems.length, limit: 100, offset: 0 }) },
  }
  const on = (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, [])
    listeners.get(name).push(fn)
    return () => {
      const l = listeners.get(name) || []
      const i = l.indexOf(fn)
      if (i >= 0) l.splice(i, 1)
      return i >= 0
    }
  }
  return {
    listeners, effects, registered,
    logger: { info() {}, warn() {}, error() {} },
    get: () => undefined,
    effect: (fn, label) => { effects.push({ fn, label }) },
    on,
    emit: (name, ...args) => { for (const fn of listeners.get(name) || []) fn(...args) },
    tools: { register: (def) => { registered.tools.push(def) }, getRegistration: (name) => fakeSchedule[name] },
    scheduleItems,
    webServer: { register: () => {} },
  }
}

/** 注册表快照：apply 一次，拿全部六个工具的完整定义（output.schema + execute）。 */
/** 注册表快照 + 其 ctx（0021：用例需拨动同一 ctx 的 scheduleItems 构造幂等分支）。 */
function toolDefsWithCtx() {
  const ctx = mockCtx()
  apply(ctx, {})
  const defs = Object.fromEntries(ctx.registered.tools.map((d) => [d.name, d]))
  assert.deepEqual(Object.keys(defs).sort(), ['ticket_board', 'ticket_handoff', 'ticket_init', 'ticket_lessons_health', 'ticket_resume', 'ticket_spawn', 'ticket_test', 'ticket_transition', 'ticket_verify', 'ticket_workspace'])
  return { defs, ctx }
}
function toolDefs() {
  return toolDefsWithCtx().defs
}

/** fixture：注册项目 + 开票（带 project → fm.project/branch 就位），返回 workspace 上下文。 */
async function world(prefix, { serverFixture = false } = {}) {
  const ws = await mkdtemp(join(tmpdir(), prefix))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  const { root, mainSha } = await makeRepo(ws, { serverFixture })
  const p = await validateProject(ws, {
    id: 'fixture', name: 'Fixture', repo: root, prodBranch: 'main',
    preview: { install: '', build: 'true', test: 'node --test', start: 'node server.js', health: 'http://127.0.0.1:{port}/health' },
  })
  await saveProject(ws, p)
  const open = async (id, extra = {}) => initTicket(ws, await loadSquads(join(ws, 'squads')), {
    id, title: 't', type: 'bug', squad: 'solo', repo: root, project: 'fixture', body: 'b', ...extra,
  })
  return { ws, root, mainSha, open, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

/* ── 结构断言：schema 保持严格风格，防退回空 OBJ ── */

test('0049 ①: 六个工具的 output.schema 都是严格对象 schema（additionalProperties:false 且声明了 properties）', () => {
  const defs = toolDefs()
  for (const [name, def] of Object.entries(defs)) {
    const s = def.output.schema
    assert.equal(s.type, 'object', `${name}.schema.type`)
    assert.equal(s.additionalProperties, false, `${name}.schema 保持 additionalProperties:false（修声明，不弱化校验）`)
    assert.ok(s.properties && Object.keys(s.properties).length > 0, `${name}.schema 必须声明 properties（空 OBJ = 只允许空对象返回）`)
  }
})

/* ── board / transition / handoff / init：账本面四工具 ── */

test('0049 ②: ticket_board 返回（含 blocked_reason / stale / expectedMinutes 条件字段）符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-board-')
  try {
    const id = 'WI-2099-0491'
    await open(id)
    // 条件字段构造：fm.updated 拨到过去 + 写入 blocked_reason → board 行出现 stale/expectedMinutes/blocked_reason
    const f = join(ws, 'tickets', id, 'TICKET.md')
    const text = await readFile(f, 'utf8')
    await writeFile(f, text.replace(/^updated: .*$/m, 'updated: 2026-01-01T00:00:00+08:00\nblocked_reason: 测试阻塞'))
    await executeConforms(defs, 'ticket_board', { workspace: ws })
  } finally { await cleanup() }
})

test('0049 ③: ticket_transition 返回（含 delegationHint 分支）符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-tr-')
  try {
    const id = 'WI-2099-0492'
    await open(id)
    // exec 无 agent 会话 → callerCapability depth=0/preset=null → 岗位派工必附 delegationHint
    await executeConforms(defs, 'ticket_transition', { workspace: ws, id, status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
  } finally { await cleanup() }
})

test('0049 ④: ticket_handoff 返回（opens/ruleGaps/autoAdvance 推进分支）符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-hd-')
  try {
    const id = 'WI-2099-0493'
    await open(id)
    // solo：intake → implement 先落位，autoAdvance 才有「下一步」可推
    await transition(ws, { id, status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    await executeConforms(defs, 'ticket_handoff', {
      workspace: ws, id, role: 'dev', step: 'implement', verdict: 'DONE',
      opens: ['D:契约测试登记', 'R:minor: 轻微问题'], ruleGaps: [{ rule: '缺一条规范', source: '公约' }], autoAdvance: true,
    })
  } finally { await cleanup() }
})

test('0049 ⑤: ticket_init 三个分支（created / exists / reset）均符合 schema', async () => {
  const defs = toolDefs()
  const { ws, root, open, cleanup } = await world('aw-osc-in-')
  try {
    const id = 'WI-2099-0494'
    await executeConforms(defs, 'ticket_init', { workspace: ws, id, title: 't', type: 'bug', squad: 'solo', repo: root, project: 'fixture', body: 'b', currentState: 'absent' })
    await executeConforms(defs, 'ticket_init', { workspace: ws, id }) // exists 分支
    await executeConforms(defs, 'ticket_init', { workspace: ws, id, reset: true, reason: '错在①~⑤：契约测试重置' }) // reset 分支
    await open('WI-2099-0495') // 重置后再开一张，保持账本面健康（防测试间互染）
  } finally { await cleanup() }
})

/* ── verify：autoChecks 主路径（真跑 preview_gate）+ repo 缺失早退分支 ── */

test('0049 ⑥: ticket_verify 返回（autoChecks 主路径，preview_gate 真跑）符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-vf-', { serverFixture: true })
  try {
    const id = 'WI-2099-0496'
    await open(id)
    await executeConforms(defs, 'ticket_verify', { workspace: ws, id }) // 空 checks → pickChecks 自动选
  } finally { await cleanup() }
})

test('0049 ⑦: ticket_verify 早退分支（repo 不存在 → { id, pass:false, results:[], error }）符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-ve-')
  try {
    const id = 'WI-2099-0497'
    await open(id)
    const f = join(ws, 'tickets', id, 'TICKET.md')
    await writeFile(f, (await readFile(f, 'utf8')).replace(/^repo: .*$/m, 'repo: /nonexistent/repo-for-verify-early-exit'))
    await executeConforms(defs, 'ticket_verify', { workspace: ws, id })
  } finally { await cleanup() }
})

/* ── workspace：prepare（fresh/reuse）→ start → status → stop 全链 ── */

test('0049 ⑧: ticket_workspace prepare/start/status/stop 全链返回均符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-ws-', { serverFixture: true })
  try {
    const id = 'WI-2099-0498'
    await open(id)
    const prep = await executeConforms(defs, 'ticket_workspace', { workspace: ws, id, action: 'prepare' })
    assert.equal(prep.reused, false)
    await executeConforms(defs, 'ticket_workspace', { workspace: ws, id, action: 'prepare' }) // 复用分支 reused:true
    const st = await executeConforms(defs, 'ticket_workspace', { workspace: ws, id, action: 'start', options: { port: 0 } })
    assert.equal(st.running, true)
    const stat = await executeConforms(defs, 'ticket_workspace', { workspace: ws, id, action: 'status' })
    assert.equal(stat.running, true)
    await executeConforms(defs, 'ticket_workspace', { workspace: ws, id, action: 'stop' })
    const dead = await executeConforms(defs, 'ticket_workspace', { workspace: ws, id, action: 'status' })
    assert.equal(dead.running, false)
  } finally { await cleanup() }
})

/* ── ticket_test：用例级结果总账（WI-2026-0088，0049 先例——新工具即锁 output schema）── */

test('0088: ticket_test report/status/finalize（含无 test 目录的 skipped 分支）返回均符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-tt-')
  try {
    const id = 'WI-2099-0499'
    await open(id)
    await mkdir(join(ws, 'tickets', id, 'evidence', 'test'), { recursive: true })
    await writeFile(join(ws, 'tickets', id, 'evidence', 'test', 'cases.json'), JSON.stringify({
      version: 1, ticket: id,
      cases: [1, 2].map((n) => ({ id: `TC-${n}`, title: `用例 ${n}`, type: 'happy_path', priority: 'P0', covers: [`AC-${n}`], steps: [{ step: 'S01', action: 'a', expected: 'e' }] })),
    }), 'utf8')
    await executeConforms(defs, 'ticket_test', { workspace: ws, id, action: 'report', caseId: 'tc1', status: 'passed', durationMs: 120, evidence: ['evidence/test/out.txt'] })
    // 0091：归因参数与扩展回执（classification/classificationSource/cases 行 classification）同锁 schema
    await executeConforms(defs, 'ticket_test', { workspace: ws, id, action: 'report', caseId: 'TC-2', status: 'failed', error: '期望与实际不符', classification: 'script', fault: '选择器过期' })
    await executeConforms(defs, 'ticket_test', { workspace: ws, id, action: 'status' })
    await executeConforms(defs, 'ticket_test', { workspace: ws, id, action: 'finalize' })
    // AC4 兼容：无 evidence/test/ 的票 → status/finalize 降级返回同样过 schema
    await open('WI-2099-0500')
    await executeConforms(defs, 'ticket_test', { workspace: ws, id: 'WI-2099-0500', action: 'status' })
    await executeConforms(defs, 'ticket_test', { workspace: ws, id: 'WI-2099-0500', action: 'finalize' })
  } finally { await cleanup() }
})

/* ── WI-2026-0095 — decision 载体的 stepHints / nextHint 输出声明（0094 两连炸实证，先红后绿）──
 *
 * 0094 现场：initTicket created 分支 out.squad = { name, ...squad } 会把 squads/decision.yaml 的
 * stepHints（0051 store 层已解析）带进返回，但 SQUAD_SCHEMA（additionalProperties:false）只声明
 * name/steps/roles → init 输出校验炸（副作用已落盘）。transition 同族——out.nextHint（0051 给
 * transition 加的目标步 stepHints 回传）未在 TRANSITION_SCHEMA 声明 → decision 票 transition
 * 校验炸。本节照 0049 手法：真实 decision.yaml 副本进临时工作区 squads/（it 模式白名单含
 * decision），真实 execute 对注册 output.schema 校验——修声明，不弱化校验。
 */

/** 0094 现场复刻：真实载体 decision.yaml（带 stepHints）放进临时工作区 squads/。 */
async function seedDecisionSquad(ws) {
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(
    join(ws, 'squads', 'decision.yaml'),
    await readFile(join(import.meta.dirname, '..', '..', 'squads', 'decision.yaml'), 'utf8'),
    'utf8',
  )
}

test('0095 ①: ticket_init created（decision 载体 yaml 带 stepHints）返回符合 schema（0094 现场实证）', async () => {
  const defs = toolDefs()
  const { ws, root, cleanup } = await world('aw-osc-0095a-')
  try {
    await seedDecisionSquad(ws)
    const r = await executeConforms(defs, 'ticket_init', {
      workspace: ws, id: 'WI-2099-0951', title: '决策票', type: 'feature', squad: 'decision', repo: root, currentState: 'absent',
    })
    assert.match(r.squad.stepHints?.[0] || '', /澄清/, '前置自检：out.squad 确实带出 stepHints（否则本测空转）')
  } finally { await cleanup() }
})

test('0095 ②: ticket_transition（decision 票 intake→clarifying）返回带 nextHint 且符合 schema（0094 同族）', async () => {
  const defs = toolDefs()
  const { ws, root, cleanup } = await world('aw-osc-0095b-')
  try {
    await seedDecisionSquad(ws)
    await executeConforms(defs, 'ticket_init', {
      workspace: ws, id: 'WI-2099-0952', title: '决策票', type: 'feature', squad: 'decision', repo: root,
    })
    const r = await executeConforms(defs, 'ticket_transition', {
      workspace: ws, id: 'WI-2099-0952', status: 'clarifying', step: 'clarifying', assignee: 'pm', summary: '澄清开工',
    })
    assert.match(r.nextHint || '', /澄清/, '前置自检：out.nextHint 确实带出（否则本测空转）')
  } finally { await cleanup() }
})

/* ── WI-2026-0120: ticket_lessons_health（只读体检）output schema 契约 ── */

test('0120: ticket_lessons_health 返回（分级报告 + adoption 统计面）符合 schema', async () => {
  const defs = toolDefs()
  const ws = await mkdtemp(join(tmpdir(), 'aw-osc-health-'))
  try {
    await mkdir(join(ws, 'tickets', '_lessons'), { recursive: true })
    await writeFile(join(ws, 'tickets', '_lessons', 'index.md'), [
      '# 经验库', '',
      '<!-- WI-2099-0121:begin -->', '## WI-2099-0121 — t', '', 'squad=solo size=S repo=/nope/gone', '',
      '- **K-1 a**：引 WI-2099-0999\n  <!-- tags: -->', '', '<!-- WI-2099-0121:end -->', '',
    ].join('\n'))
    const r = await executeConforms(defs, 'ticket_lessons_health', { workspace: ws })
    assert.equal(r.totalItems, 1, '前置自检：确实扫到了条目（否则本测空转）')
    assert.equal(r.counts.deadLink, 2, '前置自检：死链口径在真实 execute 返回里生效（源票 0121 目录缺失 + body 引 0999 不存在）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── WI-2026-0128: ticket_lessons_health 归档段 archived 面符合扩展 schema（0049 系照实声明） ── */

test('0128: ticket_lessons_health 归档段感知（archived 计数+清单）符合扩展 schema', async () => {
  const defs = toolDefs()
  const ws = await mkdtemp(join(tmpdir(), 'aw-osc-arch-'))
  try {
    await mkdir(join(ws, 'tickets', '_lessons'), { recursive: true })
    await writeFile(join(ws, 'tickets', '_lessons', 'index.md'), [
      '# 经验库', '',
      '## 归档（死链块，源票已不存在）', '',
      '<!-- PHASE-9:begin -->', '## PHASE-9 — t', '', 'squad=— size=— repo=/nope/gone', '',
      '- **K-1 a**：源票已不在\n  <!-- tags: -->', '', '<!-- PHASE-9:end -->', '',
    ].join('\n'))
    const r = await executeConforms(defs, 'ticket_lessons_health', { workspace: ws })
    assert.equal(r.counts.archived, 1, '前置自检：archived 计数在真实 execute 返回里生效（否则本测空转）')
    assert.deepEqual(r.archived, ['PHASE-9'], '前置自检：archived 清单带出')
    assert.equal(r.counts.deadLink, 0, '前置自检：归档段源票消失不再计 deadLink')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── WI-2026-0121: ticket_resume（只读恢复摘要）output schema 契约 ── */

test('0121: ticket_resume 返回（在途五要素 + ended 两分支）符合 schema', async () => {
  const defs = toolDefs()
  const ws = await mkdtemp(join(tmpdir(), 'aw-osc-resume-'))
  try {
    const dir = join(ws, 'tickets', 'WI-2099-0506')
    await mkdir(dir, { recursive: true })
    const f = join(dir, 'TICKET.md')
    const mk = (status, step, assignee) => `---\nid: WI-2099-0506\nstatus: ${status}\nstep: ${step}\nassignee: ${assignee}\n---\n\n## 验收标准\n\n1. AC1：x；\n`
    await writeFile(f, mk('testing', 'testing', 'qa'))
    const r = await executeConforms(defs, 'ticket_resume', { workspace: ws, id: 'WI-2099-0506' })
    assert.equal(r.ended, false, '前置自检：在途分支 ended=false')
    await writeFile(f, mk('done', 'close', 'dispatcher'))
    const d = await executeConforms(defs, 'ticket_resume', { workspace: ws, id: 'WI-2099-0506' })
    assert.equal(d.ended, true, '前置自检：done 分支 ended=true（ended 式样走同一 schema）')
    assert.ok(d.endedNote)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── WI-2027-0019: 跨票互斥三层新字段面（init fm.scopes 列表键 / board scopeConflicts / transition warning）契约 ── */

test('0019 ①: ticket_init created（带 scopes）返回符合 schema——fm.scopes 为 FM_SCHEMA 声明的列表键（不再是全 string）', async () => {
  const defs = toolDefs()
  const { ws, root, cleanup } = await world('aw-osc-scopes-in-')
  try {
    const r = await executeConforms(defs, 'ticket_init', { workspace: ws, id: 'WI-2099-0519', title: 't', squad: 'solo', repo: root, scopes: ['autowonder-bundle/lib/', '.agents/roles/'] })
    assert.deepEqual(r.fm.scopes, ['autowonder-bundle/lib/', '.agents/roles/'], '前置自检：fm.scopes 数组真实出现在返回里（否则本测空转）')
    const e = await executeConforms(defs, 'ticket_init', { workspace: ws, id: 'WI-2099-0519' }) // exists 分支不带 fm
    assert.equal(e.action, 'exists')
  } finally { await cleanup() }
})

test('0019 ②: ticket_board 返回（含 scopeConflicts 冲突对与行 scopes）符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-scopes-board-')
  try {
    await open('WI-2099-0520', { scopes: ['.agents/roles/'] })
    await open('WI-2099-0521', { scopes: ['.agents/roles/'] })
    await transition(ws, { id: 'WI-2099-0520', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    await transition(ws, { id: 'WI-2099-0521', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    const b = await executeConforms(defs, 'ticket_board', { workspace: ws })
    assert.deepEqual(b.scopeConflicts, [{ a: 'WI-2099-0520', b: 'WI-2099-0521', paths: ['.agents/roles/'] }], '前置自检：冲突对真实出现在返回里')
  } finally { await cleanup() }
})

test('0019 ③: ticket_transition 返回（含 warning.scopeConflicts advisory 分支）符合 schema', async () => {
  const defs = toolDefs()
  const { ws, open, cleanup } = await world('aw-osc-scopes-tr-')
  try {
    await open('WI-2099-0522', { scopes: ['autowonder-bundle/lib/'] })
    await transition(ws, { id: 'WI-2099-0522', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    await open('WI-2099-0523', { scopes: ['autowonder-bundle/lib/ticket-store.js'] })
    const r = await executeConforms(defs, 'ticket_transition', { workspace: ws, id: 'WI-2099-0523', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    assert.equal(r.warning?.level, 'advisory', '前置自检：warning 分支真实出现在返回里（否则本测空转）')
    assert.deepEqual(r.warning.scopeConflicts, [{ a: 'WI-2099-0523', b: 'WI-2099-0522', paths: ['autowonder-bundle/lib/ticket-store.js'] }])
    assert.equal(r.canProceed, true, 'advisory：canProceed 语义不变')
  } finally { await cleanup() }
})

/* ── WI-2027-0021 — ticket_spawn（专票会话排程，根会话专用）：新工具即锁 output schema（0049/0088 先例）── */

test('0021: ticket_spawn 返回（spawned 新建分支 + exists 幂等分支）均符合 schema', async () => {
  const { defs, ctx } = toolDefsWithCtx()
  const { ws, open, cleanup } = await world('aw-osc-spawn-')
  try {
    const id = 'WI-2099-0530'
    await open(id)
    // world() 无 modes.json → loadModes 兜底缺省 it（roleBindings.dispatcher=aw-dispatcher）；让位目标角色文件须在场
    await mkdir(join(ws, '.agents', 'roles'), { recursive: true })
    await writeFile(join(ws, '.agents', 'roles', 'aw-dispatcher.md'), '---\nid: aw-dispatcher\nname: "IT-交付调度员"\n---\n\n## role\nr\n', 'utf8')
    const fresh = await executeConforms(defs, 'ticket_spawn', { workspace: ws, id })
    assert.equal(fresh.spawned, true, '前置自检：新建分支')
    assert.equal(fresh.scheduleId, 'schedule-mock-1')
    assert.equal(fresh.dispatcher, 'aw-dispatcher')
    assert.ok(fresh.template.startsWith(`【专票会话】${id}`))
    // exists 幂等分支：mock schedule_list 回同票 active → spawned:false + reason + 已有 id，无回执时间键
    ctx.scheduleItems.push({ id: 'schedule-exist-1', title: `${id} 专票会话`, prompt: 'p', scheduledAt: 'x', scheduledAtLocal: 'x', target: { kind: 'new', create: {} }, status: 'active', rrule: 'r' })
    const again = await executeConforms(defs, 'ticket_spawn', { workspace: ws, id })
    assert.equal(again.spawned, false, '前置自检：exists 分支真实出现（否则本测空转）')
    assert.equal(again.reason, 'exists')
    assert.equal(again.scheduleId, 'schedule-exist-1')
  } finally { await cleanup() }
})
