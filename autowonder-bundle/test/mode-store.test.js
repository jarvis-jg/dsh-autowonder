/**
 * WI-2026-0030 T-1/T-2 — mode 配置读写（lib/mode-store.js）单测；WI-2026-0057 语义收敛：
 * 内置判定只认 builtin===true 旗标（保留给 DSH 原生，当前无），id 退出判定——it 为缺省种子
 * 自定义模式（builtin:false，同待遇可编辑删除）；DEFAULT_MODES 常量=缺省种子模板——无文件 /
 * 损坏 / 无 it 条目时提供缺省 it（向后兼容 158 基线）；损坏 JSON 在写路径拒绝（ERR_MODES_CORRUPT）。
 * validateMode 规则见 design §2：硬错（未知 squad / bindings 值 ∉ roles / 数字人不存在），
 * 告警（squad role 无绑定、绑定键未被使用、profiles 目录不可读降级——DR-1），dh- 前缀归一化（DEC-1）。
 * Run: node --test test/mode-store.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

import { DEFAULT_MODES, loadModes, saveMode, deleteMode, validateMode } from '../lib/mode-store.js'
import { BUILTIN_SQUADS } from '../lib/ticket-store.js'

// 存在性探测全部注入：单测不依赖真实 ~/.dsh/digital-humans（DR-1 降级分支单独注入 'unknown'）。
const OK = { profileExists: () => true }

// quickfix 不是代码内置 squad（BUILTIN_SQUADS 只有四条），而是 workspace 的 squads/quickfix.yaml
// 声明——tmp 工作区写入同款 yaml（与 routes.test.js world() 一致：roles=dev/qa/release）。
async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-mode-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n')
  return ws
}

/** 与 modes.json 落盘结构同构的自定义模式；squads 用内置 quickfix（loadSquads 恒含内置四条+quickfix 无需 yaml）。 */
const NURSE = {
  id: 'nurse', name: '护士主管模式', dispatcher: 'dental-nurse-supervisor',
  roles: ['dental-nurse-supervisor', 'ppt-expert'],
  roleBindings: { dev: 'dental-nurse-supervisor', qa: 'ppt-expert', release: 'dental-nurse-supervisor' },
  squads: ['quickfix'], entry: '诊所会话 / IM',
}

test('DEFAULT_MODES.it 缺省种子常量：squads ⊇ 内置四条、roles 含 aw-* 六岗、builtin:false（DR-2 锁 + 0057）', () => {
  const it = DEFAULT_MODES.it
  assert.equal(it.id, 'it')
  assert.equal(it.builtin, false, '0057：缺省种子=普通自定义模式，可编辑删除')
  for (const s of Object.keys(BUILTIN_SQUADS)) assert.ok(it.squads.includes(s), `it.squads 应含内置 squad ${s}`)
  for (const r of ['aw-dispatcher', 'aw-pm', 'aw-dev', 'aw-reviewer', 'aw-qa', 'aw-release']) {
    assert.ok(it.roles.includes(r), `it.roles 应含 ${r}`)
  }
  assert.equal(it.dispatcher, 'aw-dispatcher')
})

test('WI-2026-0038（A-1）：it.squads 白名单含 standard-ui——常量追加，不经 modes.json 落盘', () => {
  assert.ok(DEFAULT_MODES.it.squads.includes('standard-ui'), 'standard-ui 应为 it 白名单第 8 条')
  assert.equal(DEFAULT_MODES.it.squads.length, 8, '种子白名单全部 8 条（7 旧 + standard-ui）')
})

test('种子兜底（0057）：无 modes.json → loadModes 兜底缺省 it（builtin:false；保「无配置 → 缺省 it」向后兼容）', async () => {
  const ws = await tmpWs()
  try {
    const modes = await loadModes(ws)
    assert.equal(modes.length, 1)
    assert.equal(modes[0].id, 'it')
    assert.equal(modes[0].builtin, false, '缺省种子=普通自定义模式（同待遇）')
    assert.ok(!existsSync(join(ws, 'modes.json')), '读不写盘：兜底是纯内存行为')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('modes.json 含 it 条目 → 原样回读（DEC-4：it 条目落盘可回读，不重复前插）', async () => {
  const ws = await tmpWs()
  try {
    const itOnDisk = { id: 'it', name: 'IT 交付模式', builtin: true, dispatcher: 'aw-dispatcher', roles: ['aw-dispatcher'], roleBindings: {}, squads: ['solo'] }
    await writeFile(join(ws, 'modes.json'), JSON.stringify([itOnDisk, NURSE], null, 2) + '\n')
    const modes = await loadModes(ws)
    assert.deepEqual(modes.map((m) => m.id), ['it', 'nurse'], '清单顺序与落盘一致，不额外前插兜底 it')
    assert.equal(modes[0].squads.length, 1, '落盘的 it 条目以文件为准（不被常量覆盖）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('modes.json 无 it 条目 → 前插常量兜底 it（DEC-4 触发条件之三；0057 种子 builtin:false）', async () => {
  const ws = await tmpWs()
  try {
    await writeFile(join(ws, 'modes.json'), JSON.stringify([NURSE], null, 2) + '\n')
    const modes = await loadModes(ws)
    assert.deepEqual(modes.map((m) => m.id), ['it', 'nurse'])
    assert.equal(modes[0].builtin, false, '兜底种子与落盘种子同语义')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('损坏 JSON：loadModes 兜底缺省 it（读侧可用）；saveMode 拒写 ERR_MODES_CORRUPT（写侧不静默清空）', async () => {
  const ws = await tmpWs()
  try {
    await writeFile(join(ws, 'modes.json'), '{ oops')
    const modes = await loadModes(ws)
    assert.deepEqual(modes.map((m) => m.id), ['it'], 'DEC-4：损坏 → 兜底缺省 it')
    await assert.rejects(() => saveMode(ws, NURSE, OK), /ERR_MODES_CORRUPT/, '写侧拒绝覆盖损坏数据')
    await assert.rejects(() => deleteMode(ws, 'x'), /ERR_MODES_CORRUPT/)
    assert.match(await readFile(join(ws, 'modes.json'), 'utf8'), /^\{ oops/, '原损坏内容未被改写')
    // 顶层非数组同罪
    await writeFile(join(ws, 'modes.json'), '{"id":"nurse"}')
    await assert.rejects(() => saveMode(ws, NURSE, OK), /ERR_MODES_CORRUPT/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('CRUD：首个 save 种子化 it + 自定义落盘回读；同名 id 更新；delete 生效', async () => {
  const ws = await tmpWs()
  try {
    const created = await saveMode(ws, NURSE, OK)
    assert.equal(created.action, 'created')
    const onDisk = JSON.parse(await readFile(join(ws, 'modes.json'), 'utf8'))
    assert.deepEqual(onDisk.map((m) => m.id), ['it', 'nurse'], 'DEC-4：it 与自定义同清单落盘（种子）')
    assert.equal(onDisk[0].builtin, false, '0057：种子 it=普通自定义模式')
    assert.equal(onDisk[1].builtin, false, '自定义条目显式 builtin:false（与内置 true 相对）')
    const reread = await loadModes(ws)
    assert.equal(reread[1].id, 'nurse')
    assert.deepEqual(reread[1].roleBindings, NURSE.roleBindings)
    // update by same id
    const upd = await saveMode(ws, { ...NURSE, name: '护士主管模式 v2' }, OK)
    assert.equal(upd.action, 'updated')
    assert.equal(upd.total, 2, '更新不增行')
    assert.equal((await loadModes(ws))[1].name, '护士主管模式 v2')
    // delete
    const del = await deleteMode(ws, 'nurse')
    assert.equal(del.action, 'deleted')
    assert.deepEqual((await loadModes(ws)).map((m) => m.id), ['it'])
    await assert.rejects(() => deleteMode(ws, 'ghost'), /ERR_UNKNOWN_MODE/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('旗标只读（0057）：合成 builtin:true 条目 save/delete 仍 ERR_MODE_BUILTIN；it 同待遇可 update 可 delete', async () => {
  const ws = await tmpWs()
  try {
    await saveMode(ws, NURSE, OK)
    // it 与自定义模式同待遇：update 成功（0057 前被 id===it 特判拒绝）
    const upd = await saveMode(ws, { ...NURSE, id: 'it', name: 'IT 交付模式 v2' }, OK)
    assert.equal(upd.action, 'updated')
    assert.equal(upd.mode.builtin, false, 'it 更新保持 builtin:false（同待遇）')
    assert.equal((await loadModes(ws))[0].name, 'IT 交付模式 v2')
    // it 可 delete（0057 前被拒绝）
    const del = await deleteMode(ws, 'it')
    assert.equal(del.action, 'deleted')
    // 旗标即契约：条目标成 builtin:true → save/delete 均拒（保留给 DSH 原生模式）
    await saveMode(ws, NURSE, OK)
    const file = join(ws, 'modes.json')
    const arr = JSON.parse(await readFile(file, 'utf8')).map((m) => (m.id === 'nurse' ? { ...m, builtin: true } : m))
    await writeFile(file, JSON.stringify(arr, null, 2) + '\n')
    await assert.rejects(() => saveMode(ws, NURSE, OK), /ERR_MODE_BUILTIN/, '旗标条目 update 拒绝')
    await assert.rejects(() => deleteMode(ws, 'nurse'), /ERR_MODE_BUILTIN/, '旗标条目 delete 拒绝')
    // 合成 builtin:true 条目（模拟 DSH 原生）同样只读
    const arr2 = JSON.parse(await readFile(file, 'utf8'))
    arr2.push({ id: 'zz', name: '合成原生', builtin: true, dispatcher: 'dental-nurse-supervisor', roles: [] })
    await writeFile(file, JSON.stringify(arr2, null, 2) + '\n')
    await assert.rejects(() => saveMode(ws, { ...NURSE, id: 'zz' }, OK), /ERR_MODE_BUILTIN/, '合成 builtin 条目 save 拒绝')
    await assert.rejects(() => deleteMode(ws, 'zz'), /ERR_MODE_BUILTIN/, '合成 builtin 条目 delete 拒绝')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateMode 硬错：未知 squad 引用 / bindings 值 ∉ roles / 数字人不存在（dispatcher 与 roles 都查）', async () => {
  const ws = await tmpWs()
  try {
    await assert.rejects(() => validateMode(ws, { ...NURSE, squads: ['ghost-squad'] }, OK), /ERR_UNKNOWN_SQUAD/)
    await assert.rejects(
      () => validateMode(ws, { ...NURSE, roleBindings: { dev: 'not-in-roles' } }, OK),
      /ERR_BINDING_NOT_IN_ROLES/,
    )
    await assert.rejects(() => validateMode(ws, NURSE, { profileExists: () => false }), /ERR_UNKNOWN_PROFILE/, 'dispatcher 不存在')
    await assert.rejects(
      () => validateMode(ws, { ...NURSE, roles: ['ghost-dh'], roleBindings: {} }, { profileExists: () => false }),
      /ERR_UNKNOWN_PROFILE/, 'roles 成员不存在同样硬错',
    )
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateMode 归一化（DEC-1）：dispatcher / roles / bindings 值的 dh- 前缀一律剥成裸 id', async () => {
  const ws = await tmpWs()
  try {
    const { mode } = await validateMode(ws, {
      ...NURSE,
      dispatcher: 'dh-dental-nurse-supervisor',
      roles: ['dh-dental-nurse-supervisor', 'dh-ppt-expert'],
      roleBindings: { dev: 'dh-dental-nurse-supervisor', qa: 'dh-ppt-expert', release: 'dental-nurse-supervisor' },
    }, OK)
    assert.equal(mode.dispatcher, 'dental-nurse-supervisor')
    assert.deepEqual(mode.roles, ['dental-nurse-supervisor', 'ppt-expert'])
    assert.deepEqual(mode.roleBindings, { dev: 'dental-nurse-supervisor', qa: 'ppt-expert', release: 'dental-nurse-supervisor' })
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateMode 告警：squad role 无绑定、绑定键未被使用、profiles 目录不可读降级 warning（DR-1）', async () => {
  const ws = await tmpWs()
  try {
    const { warnings } = await validateMode(ws, NURSE, OK)
    // quickfix 的 roles=dev/qa/release：NURSE 绑定齐 dev/qa/release → 无未绑定；此处应零告警
    assert.deepEqual(warnings, [], '绑定齐全时零告警')
    const partial = await validateMode(ws, { ...NURSE, roleBindings: { pm: 'dental-nurse-supervisor', dev: 'dental-nurse-supervisor' } }, OK)
    assert.ok(partial.warnings.some((w) => w.includes('qa') && w.includes('无')), 'squad role 无绑定 → 告警')
    assert.ok(partial.warnings.some((w) => w.includes('pm') && w.includes('未')), '绑定键未被所选 squad 使用 → 告警')
    const degraded = await validateMode(ws, NURSE, { profileExists: () => 'unknown' })
    assert.ok(degraded.warnings.every((w) => w.includes('未校验')), '探测不可用 → 降级 warning 而非硬错（DR-1）')
    assert.equal(degraded.warnings.length >= 2, true, 'dispatcher + roles 各降级一条')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('validateMode 必填与格式：缺 id/name/dispatcher → ERR_MISSING_FIELD；坏 id → ERR_BAD_MODE_ID', async () => {
  const ws = await tmpWs()
  try {
    for (const drop of ['id', 'name', 'dispatcher']) {
      const input = { ...NURSE }
      delete input[drop]
      await assert.rejects(() => validateMode(ws, input, OK), /ERR_MISSING_FIELD/, drop)
    }
    await assert.rejects(() => validateMode(ws, { ...NURSE, id: 'Bad_ID' }, OK), /ERR_BAD_MODE_ID/)
    await assert.rejects(() => validateMode(ws, { ...NURSE, name: '名'.repeat(81) }, OK), /ERR_BAD_NAME/, 'R-2：name 超长（>80 字）用独立错误码，非缺字段')
    await assert.rejects(() => validateMode(ws, null, OK), /ERR_MISSING_FIELD/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})
