/**
 * WI-2027-0019 — 跨票互斥三层 T-3（design WI-2027-0017 §2.6，advisory 级）：
 *  ① 声明层：ticket_init `scopes:[]` → frontmatter `scopes:` 块列表（FM_ORDER 插 mode 后；缺省空不写键，旧票字节不变）
 *  ② 检测层：ticket_board 顶层 `scopeConflicts:[{a,b,paths}]`——在途票（implementing/testing/releasing/blocked）
 *     两两前缀交集：同文件必冲突 / 父子目录算冲突 / 兄弟目录不冲突 / 空不参与（DR-5 前缀语义，段边界）
 *  ③ 告警层：transition 进 implementing 时与在途票冲突 → `warning:{level:'advisory', scopeConflicts}`（不拦，
 *     canProceed 语义不变）+ LOG 行「scope 冲突告警（advisory）」
 *  ④ release-finish SKILL 常见坑节 K-2 纪律成文（0007 K-2 作用域 stash）。
 * 期望值全部由 AC/设计独立推导，不照抄实现。
 * Run: node --test test/scopes-mutex.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1'

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import * as store from '../lib/ticket-store.js'
import { initTicket, transition, board, readTicket, loadSquads, parseFrontmatter, serializeFrontmatter, FM_ORDER } from '../lib/ticket-store.js'
import { apply } from '../index.js'

const { normalizeScopes, scopeIntersection, pairwiseScopeConflicts, SCOPE_INFLIGHT_STATUSES } = store

/* ─────────────── fixtures ─────────────── */

async function tmpWs() {
  return mkdtemp(join(tmpdir(), 'aw-scopes-'))
}
const squadsOf = (ws) => loadSquads(join(ws, 'squads')) // 目录缺席 → 内置 solo/dev-review/standard/fullchain

const INIT = (ws, over = {}) => ({ id: 'WI-2099-0101', title: 't', squad: 'solo', repo: ws, ...over })

async function fmOf(ws, id) {
  return parseFrontmatter(await readFile(join(ws, 'tickets', id, 'TICKET.md'), 'utf8'))
}

/** 直接落一张最小 TICKET.md（board 只需 frontmatter + 目录）；scopes 以块列表写入。 */
async function seedTicket(ws, id, status, scopes) {
  const dir = join(ws, 'tickets', id)
  await mkdir(dir, { recursive: true })
  const lines = ['---', `id: ${id}`, 'title: t', 'squad: solo', `status: ${status}`, `step: ${status === 'intake' ? 'intake' : 'implement'}`, 'assignee: dev']
  if (scopes && scopes.length) lines.push('scopes:', ...scopes.map((s) => `  - ${s}`))
  lines.push('created: 2027-01-02T20:00:00+08:00', 'updated: 2027-01-02T20:10:00+08:00', '---', '', '# body', '')
  await writeFile(join(dir, 'TICKET.md'), lines.join('\n'))
}

function toolDefs() {
  const registered = { tools: [] }
  apply({
    registeredTools: registered.tools,
    logger: { info() {}, warn() {}, error() {} },
    get: () => undefined,
    effect: () => {},
    on: () => () => {},
    emit: () => {},
    tools: { register: (def) => { registered.tools.push(def) } },
    webServer: { register: () => {} },
  })
  return Object.fromEntries(registered.tools.map((d) => [d.name, d]))
}

/* ─────────────── ① 声明层 ─────────────── */

test('① init scopes → frontmatter 块列表落盘；FM_ORDER 插 mode 后；readTicket.fm.scopes 为数组', async () => {
  const ws = await tmpWs()
  try {
    const r = await initTicket(ws, await squadsOf(ws), INIT(ws, { scopes: ['autowonder-bundle/lib/', '.agents/roles/'] }))
    assert.equal(r.action, 'created')
    assert.deepEqual(r.fm.scopes, ['autowonder-bundle/lib/', '.agents/roles/'], 'init 返回 fm.scopes 为字符串数组')
    const text = await readFile(join(ws, 'tickets', 'WI-2099-0101', 'TICKET.md'), 'utf8')
    assert.match(text, /^scopes:\n  - autowonder-bundle\/lib\/\n  - \.agents\/roles\/$/m, 'YAML 块列表式样（两空格缩进 + 短横线）')
    const p = parseFrontmatter(text)
    assert.deepEqual(p.fm.scopes, ['autowonder-bundle/lib/', '.agents/roles/'], 'parseFrontmatter 读回数组')
    assert.equal(p.order.indexOf('scopes'), p.order.indexOf('squad') + 1, '缺省 it 无 mode：scopes 紧跟 squad')
    assert.equal(FM_ORDER.indexOf('scopes'), FM_ORDER.indexOf('mode') + 1, 'FM_ORDER：scopes 插在 mode 之后（design §3 0014/0030 式样）')
    assert.equal(FM_ORDER.indexOf('mode'), FM_ORDER.indexOf('squad') + 1, 'mode 仍在 squad 之后（不挪位）')
    assert.deepEqual((await readTicket(ws, 'WI-2099-0101')).fm.scopes, ['autowonder-bundle/lib/', '.agents/roles/'])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('① 缺省不传 scopes / 显式 [] → 不写键（旧票零变化）；reset 保留已声明 scopes（回环不压扁）', async () => {
  const ws = await tmpWs()
  try {
    const squads = await squadsOf(ws)
    await initTicket(ws, squads, INIT(ws))
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2099-0102', scopes: [] }))
    for (const id of ['WI-2099-0101', 'WI-2099-0102']) {
      const p = await fmOf(ws, id)
      assert.ok(!('scopes' in p.fm), `${id}：fm 无 scopes 键`)
      assert.ok(!/\nscopes:/m.test(await readFile(join(ws, 'tickets', id, 'TICKET.md'), 'utf8')), `${id}：文件无 scopes 行`)
    }
    // reset 分支 fm = {...t.fm} 再 serialize：块列表必须原样回写
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2099-0103', scopes: ['.agents/roles/'] }))
    const r = await initTicket(ws, squads, { id: 'WI-2099-0103', reset: true })
    assert.equal(r.action, 'reset')
    assert.deepEqual(r.fm.scopes, ['.agents/roles/'], 'reset 保留 scopes 声明')
    assert.deepEqual((await fmOf(ws, 'WI-2099-0103')).fm.scopes, ['.agents/roles/'], 'reset 后文件仍为列表')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('① parse↔serialize 回环：块列表 → 数组 → 块列表逐字节还原；引号项/含冒号项；旧式扁平 frontmatter 字节不变', () => {
  const listSrc = '---\nid: WI-2099-0001\ntitle: t\nscopes:\n  - lib/\n  - "*.json"\n  - "a: b"\nstatus: implementing\n---\n\n# body\n'
  const p = parseFrontmatter(listSrc)
  assert.deepEqual(p.fm.scopes, ['lib/', '*.json', 'a: b'], '列表项成对引号剥离、含冒号值保留')
  assert.equal(p.fm.status, 'implementing', '列表后的下一个键正常解析（listKey 不串键）')
  assert.equal(serializeFrontmatter(p.fm, p.order, p.body), listSrc, 'parse → serialize 逐字节还原（引号需不需引由 fmScalar 判定）')
  // 旧式扁平（空串键 / 引号值 / 中文）必须字节不变：空值键未被 `- ` 行跟随时仍是 ''（frontmatter-contract 契约）
  const flatSrc = '---\nid: WI-2099-0002\ntitle: "契约: 中文"\nblocked_reason: ""\n---\n\nbody\n'
  const q = parseFrontmatter(flatSrc)
  assert.equal(q.fm.blocked_reason, '', '空值键不被误转为列表')
  assert.equal(serializeFrontmatter(q.fm, q.order, q.body), flatSrc, '旧式扁平 frontmatter 字节不变')
  // serialize 侧：数组值 → 块列表（两空格缩进），标量键不受影响
  assert.equal(serializeFrontmatter({ id: 'X', scopes: ['a/', 'b'] }, ['id', 'scopes'], 'z'), '---\nid: X\nscopes:\n  - a/\n  - b\n---\n\nz', '数组序列化为块列表')
})

test('① 非法 scopes → ERR_BAD_SCOPES（非数组 / 含非字符串 / 含空白项），拒写零副作用', async () => {
  const ws = await tmpWs()
  try {
    const squads = await squadsOf(ws)
    for (const bad of ['lib/', ['lib/', 42], ['lib/', '   '], {}]) {
      await assert.rejects(
        async () => initTicket(ws, squads, INIT(ws, { id: 'WI-2099-0104', scopes: bad })),
        (e) => { assert.match(e.message, /ERR_BAD_SCOPES/); assert.match(e.message, /scopes/); return true },
        `scopes=${JSON.stringify(bad)} 应拒`,
      )
    }
    assert.equal(existsSync(join(ws, 'tickets', 'WI-2099-0104')), false, '拒写后工单目录不存在（零副作用）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('① 归一化：首尾空白剥离、./ 与 / 前缀剥离、去重保序（声明层单一口径，board/transition 同源）', async () => {
  assert.deepEqual(normalizeScopes([' ./lib/ ', 'lib/', '/abs/', 'lib/x.js', 'lib/']), ['lib/', 'abs/', 'lib/x.js'])
  assert.deepEqual(normalizeScopes(undefined), [])
  assert.deepEqual(normalizeScopes(''), [])
  assert.deepEqual(normalizeScopes([]), [])
  const ws = await tmpWs()
  try {
    const r = await initTicket(ws, await squadsOf(ws), INIT(ws, { scopes: [' ./lib/ ', 'lib/', 'lib/x.js'] }))
    assert.deepEqual(r.fm.scopes, ['lib/', 'lib/x.js'], 'init 落盘前归一化+去重')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('① index.js schema：ticket_init 参数 scopes 为 string[]（additionalProperties:false 下不被工具层拒收）；INIT_SCHEMA.fm.scopes 声明', () => {
  const defs = toolDefs()
  const init = defs.ticket_init
  assert.equal(init.parameters.properties.scopes?.type, 'array', 'scopes 参数 type=array')
  assert.equal(init.parameters.properties.scopes?.items?.type, 'string', 'scopes 元素 string')
  assert.ok(!init.parameters.required.includes('scopes'), 'scopes 可选')
  const fmSchema = init.output.schema.properties.fm
  assert.equal(fmSchema.properties.scopes?.type, 'array', 'FM_SCHEMA 声明 scopes（fm 为 additionalProperties:false）')
  assert.equal(fmSchema.properties.scopes?.items?.type, 'string')
})

/* ─────────────── ② 检测层 ─────────────── */

test('② 前缀边界四例（纯函数 scopeIntersection，DR-5 段边界）：同文件必冲突 / 父子目录算冲突 / 兄弟目录不冲突 / 空不参与', () => {
  // 同文件
  assert.equal(scopeIntersection('lib/a.js', 'lib/a.js'), 'lib/a.js')
  // 父子：目录前缀含子路径；无尾斜杠的目录声明同样按目录处理；目录∩目录取更深
  assert.equal(scopeIntersection('lib/', 'lib/a.js'), 'lib/a.js')
  assert.equal(scopeIntersection('lib/a.js', 'lib/'), 'lib/a.js', '参数顺序无关')
  assert.equal(scopeIntersection('lib', 'lib/a.js'), 'lib/a.js', '无尾斜杠目录声明 ≡ lib/')
  assert.equal(scopeIntersection('lib/', 'lib/sub/'), 'lib/sub/')
  // 兄弟：不同目录不冲突；段边界而非裸字符串前缀（lib/ 与 libx/ 不冲突）；同目录不同文件不冲突
  assert.equal(scopeIntersection('a/x', 'b/y'), null)
  assert.equal(scopeIntersection('lib/', 'libx/a.js'), null, '段边界：libx/ 不是 lib/ 的子路径')
  // DEF-1 返工 ②（QA 突变 A 存活=强度缺口）：无尾斜杠目录声明同样按段边界，不得退化为裸字符串前缀
  assert.equal(scopeIntersection('lib', 'libx/a.js'), null, 'lib ≢ libx/：无尾斜杠形态也是段边界')
  assert.equal(scopeIntersection('libx/a.js', 'lib'), null, '参数顺序无关')
  assert.equal(scopeIntersection('lib/a.js', 'lib/b.js'), null)
  // 空
  assert.equal(scopeIntersection('', 'lib/'), null)
  assert.deepEqual(pairwiseScopeConflicts([{ id: 'A', scopes: [] }, { id: 'B', scopes: ['lib/'] }]), [], '空 scopes 不参与互斥')
  assert.deepEqual(pairwiseScopeConflicts([]), [])
})

test('② 在途口径常量：implementing / testing / releasing / blocked（需求方拍板③；intake/reviewing/done 不参与）', () => {
  assert.deepEqual(SCOPE_INFLIGHT_STATUSES, ['implementing', 'testing', 'releasing', 'blocked'])
})

test('② pairwiseScopeConflicts 输出式样 {a,b,paths}：交集取更深路径、去重；输入序即 a/b 序（0007/0015 式样）', () => {
  const r = pairwiseScopeConflicts([
    { id: 'WI-2027-0007', scopes: ['.agents/roles/', 'autowonder-bundle/lib/'] },
    { id: 'WI-2027-0015', scopes: ['.agents/roles/'] },
  ])
  assert.deepEqual(r, [{ a: 'WI-2027-0007', b: 'WI-2027-0015', paths: ['.agents/roles/'] }])
  const r2 = pairwiseScopeConflicts([
    { id: 'A', scopes: ['lib/'] }, { id: 'B', scopes: ['lib/x.js', 'lib/y.js', 'other/'] }, { id: 'C', scopes: ['lib/x.js'] },
  ])
  assert.deepEqual(r2, [
    { a: 'A', b: 'B', paths: ['lib/x.js', 'lib/y.js'] },
    { a: 'A', b: 'C', paths: ['lib/x.js'] },
    { a: 'B', b: 'C', paths: ['lib/x.js'] },
  ])
})

test('② board 三态：重叠（0007/0015 式样 .agents/roles/）/ 不重叠 / 缺省空 → 顶层 scopeConflicts；行 scopes 数组', async () => {
  const ws = await tmpWs()
  try {
    // 重叠：0007 implementing、0015 testing（在途两态）同含 .agents/roles/
    await seedTicket(ws, 'WI-2027-0007', 'implementing', ['.agents/roles/', 'autowonder-bundle/lib/'])
    await seedTicket(ws, 'WI-2027-0015', 'testing', ['.agents/roles/'])
    // 不重叠：兄弟目录
    await seedTicket(ws, 'WI-2099-0003', 'releasing', ['a/x'])
    await seedTicket(ws, 'WI-2099-0004', 'blocked', ['b/y'])
    // 缺省空：无 scopes 的在途票
    await seedTicket(ws, 'WI-2099-0005', 'implementing')
    const b = await board(ws)
    assert.deepEqual(b.scopeConflicts, [{ a: 'WI-2027-0007', b: 'WI-2027-0015', paths: ['.agents/roles/'] }], '仅重叠对入列，a/b 按票号序')
    assert.deepEqual(b.tickets.find((r) => r.id === 'WI-2027-0007').scopes, ['.agents/roles/', 'autowonder-bundle/lib/'], '行 scopes 来自 frontmatter')
    assert.deepEqual(b.tickets.find((r) => r.id === 'WI-2099-0005').scopes, [], '无声明 → []（lossless）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('② board 在途口径：intake/reviewing/done 重叠不报；blocked 重叠入列；空工作区 scopeConflicts=[]', async () => {
  const ws = await tmpWs()
  try {
    await seedTicket(ws, 'WI-2099-0011', 'implementing', ['.agents/roles/'])
    await seedTicket(ws, 'WI-2099-0012', 'reviewing', ['.agents/roles/'])
    await seedTicket(ws, 'WI-2099-0013', 'intake', ['.agents/roles/'])
    await seedTicket(ws, 'WI-2099-0014', 'done', ['.agents/roles/'])
    assert.deepEqual((await board(ws)).scopeConflicts, [], '非在途状态不参与互斥')
    await seedTicket(ws, 'WI-2099-0015', 'blocked', ['.agents/roles/'])
    assert.deepEqual((await board(ws)).scopeConflicts, [{ a: 'WI-2099-0011', b: 'WI-2099-0015', paths: ['.agents/roles/'] }], 'blocked 算在途')
  } finally { await rm(ws, { recursive: true, force: true }) }
  const empty = await tmpWs()
  try {
    const b = await board(empty)
    assert.deepEqual(b.scopeConflicts, [], '无 tickets/ 目录 → 空数组（字段恒在场）')
  } finally { await rm(empty, { recursive: true, force: true }) }
})

test('② index.js BOARD_SCHEMA：顶层 scopeConflicts[{a,b,paths}] 与行 scopes 声明齐（0049 系防炸）', () => {
  const defs = toolDefs()
  const s = defs.ticket_board.output.schema
  const conflict = s.properties.scopeConflicts
  assert.equal(conflict?.type, 'array')
  assert.deepEqual(conflict?.items?.required, ['a', 'b', 'paths'])
  assert.equal(conflict?.items?.additionalProperties, false)
  assert.equal(conflict?.items?.properties?.paths?.items?.type, 'string')
  const row = s.properties.tickets.items.oneOf[0]
  assert.equal(row.properties.scopes?.type, 'array', 'BOARD_ROW.scopes 声明')
  assert.equal(row.required.includes('scopes'), false, '行 scopes 为条件字段（不进 required）')
})

/* ─────────────── ③ 告警层 ─────────────── */

test('③ transition 进 implementing 与在途票重叠 → warning{level:advisory, scopeConflicts:[{a:本票,b:他票,paths}]}；canProceed 不变；LOG 行', async () => {
  const ws = await tmpWs()
  try {
    const squads = await squadsOf(ws)
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2027-0007', scopes: ['.agents/roles/'] }))
    const rA = await transition(ws, { id: 'WI-2027-0007', status: 'implementing', step: 'implement', assignee: 'dev', summary: '0007 开工' })
    assert.ok(!('warning' in rA), '首张在途票无对手 → 无 warning 键（字段缺省=旧行为）')
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2027-0015', scopes: ['.agents/roles/', 'autowonder-bundle/lib/'] }))
    const rB = await transition(ws, { id: 'WI-2027-0015', status: 'implementing', step: 'implement', assignee: 'dev', summary: '0015 开工' })
    assert.equal(rB.warning?.level, 'advisory')
    assert.deepEqual(rB.warning.scopeConflicts, [{ a: 'WI-2027-0015', b: 'WI-2027-0007', paths: ['.agents/roles/'] }], 'a=本票，paths=交集')
    assert.equal(rB.canProceed, true, 'advisory 不拦：canProceed 语义不变（无阻塞编号 → true）')
    assert.equal(rB.blockingOpen.length, 0, 'scope 冲突不进 blockingOpen（不是 R/DEF 编号）')
    const logB = await readFile(join(ws, 'tickets', 'WI-2027-0015', 'LOG.md'), 'utf8')
    assert.match(logB, /scope 冲突告警（advisory）/, 'LOG 记告警行')
    assert.match(logB, /WI-2027-0007/, 'LOG 行点名对手票')
    const logA = await readFile(join(ws, 'tickets', 'WI-2027-0007', 'LOG.md'), 'utf8')
    assert.ok(!/scope 冲突告警/.test(logA), '对手票 LOG 不被写')
    // 迁移本身照旧落 frontmatter（告警不改变状态机）
    assert.equal((await readTicket(ws, 'WI-2027-0015')).fm.status, 'implementing')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('③ 不重叠 / 目标非 implementing / 缺省空 → 无 warning 键；自己刚写入的 implementing 不与自身冲突', async () => {
  const ws = await tmpWs()
  try {
    const squads = await squadsOf(ws)
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2099-0021', scopes: ['.agents/roles/'] }))
    await transition(ws, { id: 'WI-2099-0021', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    // 不重叠
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2099-0022', scopes: ['digital-humans/src/'] }))
    const r22 = await transition(ws, { id: 'WI-2099-0022', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    assert.ok(!('warning' in r22), '兄弟目录不告警')
    // 缺省空
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2099-0023' }))
    const r23 = await transition(ws, { id: 'WI-2099-0023', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    assert.ok(!('warning' in r23), '无 scopes 声明不参与互斥')
    // 目标非 implementing：重叠票 0024 先进 implementing（有告警），再迁 testing → 不再告警
    await initTicket(ws, squads, INIT(ws, { id: 'WI-2099-0024', scopes: ['.agents/roles/x.md'] }))
    const r24 = await transition(ws, { id: 'WI-2099-0024', status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' })
    assert.deepEqual(r24.warning?.scopeConflicts, [{ a: 'WI-2099-0024', b: 'WI-2099-0021', paths: ['.agents/roles/x.md'] }], '父子目录（.agents/roles/ ⊃ .agents/roles/x.md）在 transition 同样告警')
    const r24t = await transition(ws, { id: 'WI-2099-0024', status: 'testing', step: 'testing', assignee: 'qa', summary: 's' })
    assert.ok(!('warning' in r24t), '仅在进 implementing 时告警')
    for (const id of ['WI-2099-0022', 'WI-2099-0023']) {
      assert.ok(!/scope 冲突告警/.test(await readFile(join(ws, 'tickets', id, 'LOG.md'), 'utf8')), `${id} LOG 无告警行`)
    }
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('③ index.js TRANSITION_SCHEMA 声明 warning{level, scopeConflicts[{a,b,paths}], hint}（0049 系防炸）', () => {
  const defs = toolDefs()
  const w = defs.ticket_transition.output.schema.properties.warning
  assert.equal(w?.type, 'object')
  assert.equal(w?.additionalProperties, false)
  assert.deepEqual(w?.required, ['level', 'scopeConflicts'])
  assert.deepEqual(w?.properties?.scopeConflicts?.items?.required, ['a', 'b', 'paths'])
  assert.equal(w?.properties?.level?.type, 'string')
  assert.equal(w?.properties?.hint?.type, 'string')
})

test('③ DEF-1 返工 ①：他票间冲突对不报给无关票——在途 0007×0015 重叠时，无 scopes / 不重叠票进 implementing 零 warning 键、LOG 无告警行；第三张重叠票只收本票参与的对', async () => {
  const ws = await tmpWs()
  try {
    const squads = await squadsOf(ws)
    const go = (id, over) => initTicket(ws, squads, INIT(ws, { id, ...over }))
      .then(() => transition(ws, { id, status: 'implementing', step: 'implement', assignee: 'dev', summary: 's' }))
    await go('WI-2027-0007', { scopes: ['.agents/roles/'] })
    const r15 = await go('WI-2027-0015', { scopes: ['.agents/roles/'] })
    assert.deepEqual(r15.warning?.scopeConflicts, [{ a: 'WI-2027-0015', b: 'WI-2027-0007', paths: ['.agents/roles/'] }], '前置自检：他票冲突对 0007×0015 在途成立（否则本测空转）')
    // 无 scopes 的无关票进 implementing：不得收到他票对
    const r100 = await go('WI-2099-0100', {})
    assert.ok(!('warning' in r100), 'DEF-1：无 scopes 票不得收到 warning（他票对 0007×0015 与本票无关）')
    // 不重叠的无关票进 implementing：同上
    const r101 = await go('WI-2099-0101', { scopes: ['digital-humans/src/'] })
    assert.ok(!('warning' in r101), 'DEF-1：不重叠票不得收到 warning')
    for (const id of ['WI-2099-0100', 'WI-2099-0101']) {
      assert.ok(!/scope 冲突告警/.test(await readFile(join(ws, 'tickets', id, 'LOG.md'), 'utf8')), `${id} LOG 无不实告警行`)
    }
    // 第三张重叠票：warning 只含本票参与的对（a=本票），他票对 0007×0015 不得混入
    const r102 = await go('WI-2099-0102', { scopes: ['.agents/roles/'] })
    assert.deepEqual(r102.warning?.scopeConflicts, [
      { a: 'WI-2099-0102', b: 'WI-2027-0007', paths: ['.agents/roles/'] },
      { a: 'WI-2099-0102', b: 'WI-2027-0015', paths: ['.agents/roles/'] },
    ], '只含本票参与的对（a/b 任一为本票），他票对不混入')
    // board 语义不受影响：两两全列（含他票对）
    const pairs = (await board(ws)).scopeConflicts.map((c) => `${c.a}×${c.b}`).sort()
    assert.deepEqual(pairs, ['WI-2027-0007×WI-2027-0015', 'WI-2027-0007×WI-2099-0102', 'WI-2027-0015×WI-2099-0102'], 'board 仍全量两两（他票对在场）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ─────────────── ④ release SKILL K-2 纪律成文 ─────────────── */

test('④ release-finish SKILL 常见坑速查节含 K-2 纪律行：scopeConflicts → 作用域 stash（仅重叠文件）→ merge → pop，禁 add -A（引 WI-2027-0019）', async () => {
  const skill = await readFile(join(import.meta.dirname, '..', '..', '.dsh', 'skills', 'release-finish', 'SKILL.md'), 'utf8')
  const sec = skill.split(/^## /m).find((s) => s.startsWith('常见坑速查')) || ''
  assert.ok(sec, '常见坑速查节在场')
  const line = sec.split('\n').find((l) => /scopeConflicts/.test(l))
  assert.ok(line, '常见坑速查节有引用 ticket_board.scopeConflicts 的纪律行')
  assert.match(line, /stash/)
  assert.match(line, /add -A/)
  assert.match(line, /WI-2027-0019/)
})
