/**
 * WI-2027-0021 — ticket_spawn 专票会话排程（T-2 spawn 接线；design 0017 §2.2/§2.3/§2.4）。
 *
 * 转发器（aw-forwarder）唯一写动作之二：对一张票组装「专票启动模板」并经 schedule_create(target:new,
 * now+2min, COUNT=1) 开独立根会话。本文件锁：
 * ① 根会话判定（research K-1：排程工具仅根会话可调）——子代理态 ERR_ROOT_ONLY 且零排程调用；
 * ② 让位目标读 modes.json 当前模式 roleBindings.dispatcher（**勿写死**，TICKET 改法 1②）——it→aw-dispatcher /
 *    nurse→clinic-dispatcher，而非入口 aw-forwarder；角色名/技能指路取自该角色文件（frontmatter name / skills 段）；
 * ③ 模板首行「【专票会话】WI-<id> …」与 aw-forwarder 让位条款（L40）触发形逐字匹配；
 * ④ 幂等：同票 active 排程已存在 → spawned:false 不重复 create（跨分页页也算）；
 * ⑤ 错误面：独立 ERR_* 码，语义对齐（0030 R-2 常规检查）。
 * schedule 全 mock（真 spawn 由调度员真机验收 AC5）；期望值从 AC/规格独立推导，不照抄实现。
 * Run: node --test test/ticket-spawn.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile, cp } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

import { ticketSpawn } from '../lib/ticketSpawn.js'
import { loadSquads } from '../lib/ticket-store.js'

/* ───────────── fixtures ───────────── */

/** 固定「现在」：2027-01-02 13:00Z = 上海 21:00 → +2min = 21:02（DTSTART 与模板首行时间独立可推导）。 */
const NOW = new Date('2027-01-02T13:00:00Z')
const TZ = 'Asia/Shanghai'
const ID = 'WI-2099-0021'

const roleText = (id, name, skill) => [
  '---', `id: ${id}`, `name: "${name}"`, 'title: "t"', 'description: "d"', '---', '',
  '## role', 'r', '', '## responsibilities', 'x', '', '## style', 's', '', '## guardrails', 'g', '',
  '## extraInstructions', 'e', '', '## skills', '（现阶段技能仍由预设注入，指路自阶段2 生效）',
  `- ${skill} → .dsh/skills/${skill}/SKILL.md`, '', '## delegationTargets', '（无）', '',
].join('\n')

/** 合成角色目录：入口转发器 + 两模式调度员（0020 语义：入口=aw-forwarder，调度员由 roleBindings 指定）。 */
const ROLES = {
  'aw-forwarder': roleText('aw-forwarder', '需求入口转发器', 'sdlc-pipeline'),
  'aw-dispatcher': roleText('aw-dispatcher', 'IT-交付调度员', 'sdlc-pipeline'),
  'clinic-dispatcher': roleText('clinic-dispatcher', '口腔科管理-调度员', 'clinic-management-dispatch'),
}
const MODES = [
  {
    id: 'it', name: 'IT 交付模式', enabled: true, dispatcher: 'aw-forwarder',
    roles: ['aw-forwarder', 'aw-dispatcher'], roleBindings: { dispatcher: 'aw-dispatcher' }, squads: ['solo'],
  },
  {
    id: 'nurse', name: '口腔科管理模式', enabled: true, dispatcher: 'aw-forwarder',
    roles: ['aw-forwarder', 'clinic-dispatcher'], roleBindings: { pm: 'clinic-dispatcher', dispatcher: 'clinic-dispatcher' }, squads: ['nurse-mgmt'],
  },
]

/** 手写工单目录（0121 resume 式样：readTask 只读任意结构合法的票）。 */
async function mkTicket(ws, id, fm = {}) {
  const dir = join(ws, 'tickets', id)
  await mkdir(dir, { recursive: true })
  const head = Object.entries({ id, title: 't', type: 'feature', squad: 'solo', size: 'M', status: 'intake', assignee: 'dispatcher', step: 'intake', priority: 'P2', ...fm })
    .map(([k, v]) => `${k}: ${v}`).join('\n')
  await writeFile(join(dir, 'TICKET.md'), `---\n${head}\n---\n\n## 背景\nb\n`)
}

async function mkWs({ modes = MODES, roles = ROLES } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-spawn-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, '.agents', 'roles'), { recursive: true })
  await writeFile(join(ws, 'modes.json'), JSON.stringify(modes, null, 2))
  for (const [id, text] of Object.entries(roles)) await writeFile(join(ws, '.agents', 'roles', `${id}.md`), text)
  return ws
}

/** io mock：排程全 mock，捕获调用；list 可为分页函数 (args, n) => page。 */
function mockIo({ depth = 0, list = { items: [], total: 0 }, create } = {}) {
  const calls = { create: [], list: [] }
  const io = {
    calls, delegationDepth: depth, now: NOW, timeZone: TZ,
    listSchedules: async (a) => { calls.list.push(a); return typeof list === 'function' ? list(a, calls.list.length) : list },
  }
  if (create !== null) {
    io.scheduleCreate = async (a) => {
      calls.create.push(a)
      if (typeof create === 'function') return create(a)
      return create ?? {
        id: 'schedule-new-1', title: a.title, prompt: a.prompt, scheduledAt: '2027-01-02T13:02:00.000Z',
        scheduledAtLocal: '2027-01-02 21:02', target: { kind: 'new', create: {} }, status: 'active', rrule: a.rrule,
      }
    }
  }
  return io
}

async function withWs(opts, fn) {
  const ws = await mkWs(opts)
  try { return await fn(ws) } finally { await rm(ws, { recursive: true, force: true }) }
}

/* ───────────── ① 根会话判定 ───────────── */

test('T-1 ① 根会话判定：io.delegationDepth>0 → ERR_ROOT_ONLY 且零排程调用；args._depth 同拒；depth 0 放行', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID)
    for (const depth of [1, 2]) {
      const io = mockIo({ depth })
      await assert.rejects(() => ticketSpawn(ws, { id: ID }, io), /ERR_ROOT_ONLY/, `depth=${depth} 子代理态拒绝`)
      assert.deepEqual(io.calls, { create: [], list: [] }, '拒绝发生在任何排程调用之前（不查重、不创建）')
    }
    const viaArg = mockIo()
    await assert.rejects(() => ticketSpawn(ws, { id: ID, _depth: 1 }, viaArg), /ERR_ROOT_ONLY/, 'args._depth 回退同样拒绝')
    assert.equal(viaArg.calls.create.length, 0)
    const root = mockIo({ depth: 0 })
    const r = await ticketSpawn(ws, { id: ID }, root)
    assert.equal(r.spawned, true, 'depth 0（根会话）放行')
  })
})

/* ───────────── ② 让位目标读 roleBindings ───────────── */

test('T-1 ② it 票（缺省 mode）：让位目标=roleBindings.dispatcher（aw-dispatcher，非入口 aw-forwarder）+ schedule_create 参数（title 含票号/now+2min/COUNT=1/target new）', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID)
    const io = mockIo()
    const r = await ticketSpawn(ws, { id: ID }, io)
    assert.equal(r.spawned, true)
    assert.equal(r.scheduleId, 'schedule-new-1', 'scheduleId=排程回执 id')
    assert.equal(r.mode, 'it', '缺省 mode=it')
    assert.equal(r.dispatcher, 'aw-dispatcher', '让位目标读 roleBindings.dispatcher——不是 modes[].dispatcher 的入口 aw-forwarder')
    assert.equal(r.scheduledAtLocal, '2027-01-02 21:02', '透传排程回执本地时间')
    assert.equal(r.reason, undefined, '新建分支无 reason 键')
    assert.ok(r.template.startsWith(`【专票会话】${ID}`), 'template 首行以「【专票会话】WI-<id>」开头')
    assert.equal(r.template, `【专票会话】${ID} · 入口排程于 2027-01-02 21:02`, '首行时间=now（上海 21:00 独立可推导）')
    // 查重先于创建；查重只看 active
    assert.deepEqual(io.calls.list, [{ active: true, limit: 100, offset: 0 }], 'schedule_list 只查 active')
    assert.equal(io.calls.create.length, 1)
    const c = io.calls.create[0]
    assert.equal(c.title, `${ID} 专票会话`, 'title 含票号（幂等键）')
    assert.equal(c.target, 'new', 'target=new 开独立根会话（K-1/K-2：预设继承调用方，角色指路靠模板）')
    assert.equal(c.rrule, 'DTSTART;TZID=Asia/Shanghai:20270102T210200\nRRULE:FREQ=DAILY;COUNT=1', 'rrule=now+2min 本地时间 + 一次性投递')
    assert.equal(c.prompt.split('\n')[0], r.template, 'prompt 首行=template 回传')
  })
})

test('T-1 ③ nurse 票（fm.mode=nurse）：目标 clinic-dispatcher；角色名/技能指路取自该角色文件（frontmatter name / skills 段）', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID, { mode: 'nurse', squad: 'nurse-mgmt' })
    const io = mockIo()
    const r = await ticketSpawn(ws, { id: ID }, io)
    assert.equal(r.mode, 'nurse')
    assert.equal(r.dispatcher, 'clinic-dispatcher', 'nurse 让位目标=roleBindings.dispatcher=clinic-dispatcher')
    const lines = io.calls.create[0].prompt.split('\n')
    assert.ok(lines[1].startsWith('你的角色：口腔科管理-调度员。先读 '), '次行=让位条款第二形「你的角色：…调度员。先读 …」；角色名取角色文件 name')
    assert.ok(lines[1].includes(`${ws}/.agents/roles/clinic-dispatcher.md`), '角色路径=工作区 .agents/roles/<dispatcher>.md')
    assert.ok(lines[1].includes('.dsh/skills/clinic-management-dispatch/SKILL.md'), '技能指路取角色文件 skills 段（非写死 sdlc-pipeline）')
    assert.ok(!io.calls.create[0].prompt.includes('aw-dispatcher'), '不串 it 模式调度员')
    // 对照：it 票同名断言（技能=sdlc-pipeline）
    await mkTicket(ws, 'WI-2099-0022')
    const io2 = mockIo()
    await ticketSpawn(ws, { id: 'WI-2099-0022' }, io2)
    const it2 = io2.calls.create[0].prompt.split('\n')[1]
    assert.ok(it2.startsWith('你的角色：IT-交付调度员。先读 '), 'it 角色名取 aw-dispatcher.md name')
    assert.ok(it2.includes('.dsh/skills/sdlc-pipeline/SKILL.md'))
  })
})

/* ───────────── ④ 模板正文（design §2.3/§2.4）───────────── */

test('T-1 ④ 模板正文：ticket_resume 第一步 + 角色指路「以上述调度员角色文件为人格」+ 回报协议（只落盘 evidence / 结论一行 / 不在会话外展开）+ 禁止项；全文不含 aw-forwarder', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID)
    const io = mockIo()
    await ticketSpawn(ws, { id: ID }, io)
    const p = io.calls.create[0].prompt
    const L = p.split('\n')
    assert.equal(L.length, 6, '模板六行（首行/角色/工单目录/第一步/回报协议/禁止）')
    assert.ok(L[1].includes('以上述调度员角色文件为人格'), '角色指路：以上述调度员角色文件为人格')
    assert.equal(L[2], `工单目录：${ws}/tickets/${ID}（TICKET.md 为状态真源）。`)
    assert.equal(L[3], `第一步：ticket_resume {workspace:"${ws}", id:"${ID}"} 取恢复摘要，按「建议下一步」立即派工，不重做已完成棒。`)
    assert.ok(L[4].startsWith('回报协议：'), '回报协议行')
    for (const s of ['只落盘 evidence', '结论一行', '不在会话外展开', `「${ID} <status>/<step>」`]) {
      assert.ok(L[4].includes(s), `回报协议含「${s}」`)
    }
    assert.ok(L[5].startsWith('禁止：') && L[5].includes('不 spawn 其他会话') && L[5].includes('不处理他票'), '禁止项')
    assert.ok(!p.includes('aw-forwarder'), '模板不以转发器为人格（让位目标=调度员）')
    assert.ok(Buffer.byteLength(p) < 2048, '模板精简（<2KB）')
  })
})

/* ───────────── ⑤ 幂等 ───────────── */

const activeTask = (title, id = 'schedule-exist-9') => ({ id, title, prompt: 'p', scheduledAt: 'x', scheduledAtLocal: 'x', target: { kind: 'new', create: {} }, status: 'active', rrule: 'r' })

test('T-1 ⑤ 幂等：同票 active 排程已存在（落在第 2 页）→ {spawned:false, reason:"exists", scheduleId=已有} 且不调 schedule_create', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID)
    const filler = Array.from({ length: 100 }, (_, i) => activeTask(`WI-2099-010${i % 10} 专票会话`, `schedule-filler-${i}`))
    const io = mockIo({ list: (a, n) => (n === 1 ? { items: filler, shown: 100, total: 101, limit: 100, offset: 0 } : { items: [activeTask(`${ID} 专票会话`)], shown: 1, total: 101, limit: 100, offset: 100 }) })
    const r = await ticketSpawn(ws, { id: ID }, io)
    assert.equal(r.spawned, false)
    assert.equal(r.reason, 'exists')
    assert.equal(r.scheduleId, 'schedule-exist-9', '返回已有排程 id，不重复 spawn')
    assert.equal(r.scheduledAt, undefined, 'exists 分支无排程回执时间')
    assert.equal(r.template, `【专票会话】${ID} · 入口排程于 2027-01-02 21:02`, 'exists 分支仍回传模板首行')
    assert.deepEqual(io.calls.list.map((a) => a.offset), [0, 100], '跨页查重直到 offset ≥ total')
    assert.equal(io.calls.create.length, 0, '不调 schedule_create')
  })
})

test('T-1 ⑤ 幂等边界：同票 ended/paused 排程与他票 active 排程不算存在 → 正常 spawn；title 前缀匹配到「WI-<id> 专票」两种尾缀', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID)
    await mkTicket(ws, 'WI-2099-0022')
    const list = { items: [
      { ...activeTask(`${ID} 专票会话`), status: 'ended' },
      { ...activeTask(`${ID} 专票会话`), status: 'paused' },
      activeTask('WI-2099-0022 专票会话'),
      activeTask('WI-2099-002 专票会话'), // 前缀近似票号（后随空格）不得误配
    ], shown: 4, total: 4, limit: 100, offset: 0 }
    const io = mockIo({ list })
    const r = await ticketSpawn(ws, { id: ID }, io)
    assert.equal(r.spawned, true, '仅 active 计入幂等')
    assert.equal(io.calls.create.length, 1)
    // 转发器手工排程式样「WI-<id> 专票」（aw-forwarder.md L29）同样算存在
    const io2 = mockIo({ list: { items: [activeTask(`${ID} 专票`, 'schedule-fwd-1')], shown: 1, total: 1, limit: 100, offset: 0 } })
    const r2 = await ticketSpawn(ws, { id: ID }, io2)
    assert.equal(r2.spawned, false)
    assert.equal(r2.scheduleId, 'schedule-fwd-1')
  })
})

/* ───────────── ⑥ 错误面 ───────────── */

test('T-1 ⑥ 错误面：ERR_BAD_TICKET_ID / ERR_UNKNOWN_TICKET / ERR_UNKNOWN_MODE / ERR_NO_DISPATCHER_BINDING / ERR_DISPATCHER_ROLE_MISSING 独立码', async () => {
  await withWs({}, async (ws) => {
    const io = mockIo()
    await assert.rejects(() => ticketSpawn(ws, { id: 'foo' }, io), /ERR_BAD_TICKET_ID/, '非法 id 独立码（与 ticket-store 同口径）')
    await assert.rejects(() => ticketSpawn(ws, { id: 'WI-2099-0999' }, io), /ERR_UNKNOWN_TICKET/, '票不存在')
    await mkTicket(ws, 'WI-2099-0023', { mode: 'ghost' })
    await assert.rejects(() => ticketSpawn(ws, { id: 'WI-2099-0023' }, io), /ERR_UNKNOWN_MODE.*ghost/, '工单 mode 不在 modes.json')
    assert.deepEqual(io.calls.create, [], '以上均零排程调用')
  })
  await withWs({ modes: [{ ...MODES[0], roleBindings: { pm: 'aw-dispatcher' } }] }, async (ws) => {
    await mkTicket(ws, ID)
    await assert.rejects(() => ticketSpawn(ws, { id: ID }, mockIo()), /ERR_NO_DISPATCHER_BINDING.*it/, 'roleBindings.dispatcher 缺失（让位目标缺失）')
  })
  await withWs({ roles: { 'aw-forwarder': ROLES['aw-forwarder'] } }, async (ws) => {
    await mkTicket(ws, ID)
    await assert.rejects(() => ticketSpawn(ws, { id: ID }, mockIo()), new RegExp(`ERR_DISPATCHER_ROLE_MISSING.*aw-dispatcher\\.md`), '绑定指向的角色文件不在 .agents/roles')
  })
})

test('T-1 ⑥ 排程面：create 回执 code → ERR_SCHEDULE_CREATE 透传 code；list 回执 code → ERR_SCHEDULE_LIST；无 scheduleCreate 注入 → ERR_SCHEDULE_UNAVAILABLE', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID)
    await assert.rejects(() => ticketSpawn(ws, { id: ID }, mockIo({ create: () => ({ code: 'not_future', message: 'DTSTART must be in the future' }) })),
      /ERR_SCHEDULE_CREATE.*not_future.*DTSTART must be in the future/, '排程服务错误不吞：码+原因透传')
    await assert.rejects(() => ticketSpawn(ws, { id: ID }, mockIo({ list: () => ({ code: 'internal_error', message: 'boom' }) })),
      /ERR_SCHEDULE_LIST.*internal_error/, '查重失败不盲目创建')
    const noCreate = mockIo({ create: null })
    await assert.rejects(() => ticketSpawn(ws, { id: ID }, noCreate), /ERR_SCHEDULE_UNAVAILABLE/, '排程工具不在当前 scope（如子代理态被裁）→ 明确报错不静默')
    // 子代理态即便 schedule 工具缺席也先报 ROOT_ONLY（判定顺序：根会话→读票→查重→创建）
    await assert.rejects(() => ticketSpawn(ws, { id: ID }, mockIo({ depth: 1, create: null })), /ERR_ROOT_ONLY/)
  })
})

/* ───────────── ⑦ 真实数据冒烟（AC1）+ ⑧ 让位条款逐字匹配 ───────────── */

/** 真实工作副本根（含 modes.json + .agents/roles + squads）：缺失即硬失败（0007 DEF-1 教训）。 */
function realWsRoot() {
  const wsRoot = fileURLToPath(new URL('../../', import.meta.url))
  assert.ok(existsSync(join(wsRoot, 'modes.json')) && existsSync(join(wsRoot, '.agents', 'roles')), `工作副本根 ${wsRoot} 须含 modes.json 与 .agents/roles（0020 收编后）`)
  return wsRoot
}

test('T-1 ⑦ 真实数据冒烟（AC1）：真实 modes.json+角色文件 → it/nurse 两票让位目标=roleBindings.dispatcher 且文件在场、模板角色行指向真实路径', async () => {
  const root = realWsRoot()
  const realModes = JSON.parse(await readFile(join(root, 'modes.json'), 'utf8'))
  const ws = await mkdtemp(join(tmpdir(), 'aw-spawn-real-'))
  try {
    await mkdir(join(ws, 'tickets'), { recursive: true })
    await cp(join(root, 'modes.json'), join(ws, 'modes.json'))
    await cp(join(root, '.agents'), join(ws, '.agents'), { recursive: true })
    // 期望值独立可推导（0020 事实）：it→aw-dispatcher / nurse→clinic-dispatcher；入口=aw-forwarder
    assert.equal(realModes.find((m) => m.id === 'it').dispatcher, 'aw-forwarder', '真实 modes.json it 入口=转发器')
    assert.equal(realModes.find((m) => m.id === 'nurse').dispatcher, 'aw-forwarder', '真实 modes.json nurse 入口=转发器')
    const expect = { it: 'aw-dispatcher', nurse: 'clinic-dispatcher' }
    for (const [mode, id] of [['it', 'WI-2099-0031'], ['nurse', 'WI-2099-0032']]) {
      await mkTicket(ws, id, mode === 'nurse' ? { mode: 'nurse', squad: 'nurse-mgmt' } : {})
      const io = mockIo()
      const r = await ticketSpawn(ws, { id }, io)
      assert.equal(r.dispatcher, expect[mode], `${mode} 让位目标读真实 roleBindings.dispatcher`)
      assert.equal(realModes.find((m) => m.id === mode).roleBindings.dispatcher, expect[mode], '真实 roleBindings 与期望一致（数据面自证）')
      assert.ok(existsSync(join(ws, '.agents', 'roles', `${expect[mode]}.md`)), '目标角色文件在场')
      const L = io.calls.create[0].prompt.split('\n')
      assert.ok(L[1].includes(`${ws}/.agents/roles/${expect[mode]}.md`), '模板角色行指向真实工作区角色路径')
      assert.equal(r.template.startsWith(`【专票会话】${id}`), true)
    }
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('T-1 ⑧ 让位条款逐字匹配：真实 aw-forwarder.md L40 两触发形 ↔ 模板首行「【专票会话】WI-…」/ 次行「你的角色：…调度员。先读 …/.agents/roles/…」', async () => {
  const root = realWsRoot()
  const fwd = await readFile(join(root, '.agents', 'roles', 'aw-forwarder.md'), 'utf8')
  const clause = fwd.split('\n').find((l) => l.includes('让位条款'))
  assert.ok(clause, 'aw-forwarder 含让位条款行')
  assert.ok(clause.includes('「【专票会话】WI-…」'), '条款触发形①=「【专票会话】WI-…」')
  assert.ok(clause.includes('「你的角色：…调度员。先读 …/.agents/roles/…」'), '条款触发形②=「你的角色：…调度员。先读 …/.agents/roles/…」')
  assert.ok(clause.includes('roleBindings.dispatcher'), '让位目标=roleBindings.dispatcher（与本工具读路径同源）')
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID)
    const io = mockIo()
    const r = await ticketSpawn(ws, { id: ID }, io)
    const [l1, l2] = io.calls.create[0].prompt.split('\n')
    // 形①：首行以「【专票会话】」起、紧跟票号
    assert.equal(l1.startsWith('【专票会话】WI-'), true, '模板首行逐字匹配形①前缀')
    assert.equal(r.template, l1)
    // 形②：次行「你的角色：<名>调度员。先读 <ws>/.agents/roles/<id>.md」
    assert.match(l2, /^你的角色：.+调度员。先读 \S+\/\.agents\/roles\/[a-z-]+\.md/, '模板次行逐字匹配形②')
  })
})

/* ───────────── ⑨ 真实 squads 不受影响（守卫：loadSquads 导入仅用于夹具对账） ───────────── */

test('T-1 ⑨ 票 squad 与模式白名单无关：本工具不校验 squad（开票时已校验），任意 squad 票均可 spawn', async () => {
  await withWs({}, async (ws) => {
    await mkTicket(ws, ID, { squad: 'standard-ui' })
    const r = await ticketSpawn(ws, { id: ID }, mockIo())
    assert.equal(r.spawned, true)
  })
  const squads = await loadSquads(join(realWsRoot(), 'squads'))
  assert.ok(squads['nurse-mgmt'], '真实 squads 含 nurse-mgmt（夹具对账）')
})
