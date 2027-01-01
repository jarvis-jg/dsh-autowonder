/**
 * WI-2027-0010 — 二期写面端点 3 组（契约 = tickets/WI-2027-0002/evidence/api-contract.md §3.1–3.4）。
 *
 * guardrails（任务包细化）：校验拒写（形态/骨架，拒写零副作用）→ 备份先行（0137 式样：备份=改前
 * 原样复制，备份失败即停）→ 原子写（tmp+rename）→ 生效提示（角色/流水线重启生效；配置类即时）。
 * 隔离纪律（0138 K-4 接缝式样）：全部写面测试用 tmp 夹具工作区；真实 .agents/roles 只读对账
 * （骨架校验器不得严于真档）。
 * Run: node --test test/admin-write.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile, readFile, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

process.env.AUTOWONDER_NO_SELF_RELOAD = process.env.AUTOWONDER_NO_SELF_RELOAD || '1'

import { ROW_SUBS, mainRowSubs, handleSafe } from '../lib/routes.js'
import { writeAgent, validateAgentSkeleton, AGENT_FM_REQUIRED_KEYS, AGENT_SECTION_ANCHORS } from '../lib/agents-write.js'
import { writeSquad, validateSquadYaml } from '../lib/squads-write.js'
import { saveWorkspaceOverride, readWorkspaceOverride, workspaceConfigPath, resolvedConcurrency } from '../lib/workspace-config.js'
import { mountRowRoutes } from '../lib/row-mount.js'
import { resolveWorkspace, BUILTIN_SQUADS } from '../lib/ticket-store.js'

const mkTmp = () => mkdtemp(join(tmpdir(), 'aw-write-'))

const VALID_FM = `---
id: backend-dev
name: "IT-后端工程师"
title: "插件服务端文件面"
description: "后端工程师。"
model: "未设（ADR-0001）"
---

`
const fiveSections = (body = '') => [`## role`, '后端正文。', `## responsibilities`, '1. 契约。', `## style`, '精准。', `## guardrails`, '1. 不越面。', `## extraInstructions`, '- 指路。', body].join('\n')
const VALID_PERSONA = VALID_FM + fiveSections()
const VALID_YAML = 'steps:\n  - implement\n  - reviewing\nroles:\n  - dev\n  - reviewer\nstepHints:\n  - 写\n  - 审\n'

/** 夹具工作区：1 角色 + 1 文件流水线（全部合成，可独立推导）。 */
async function makeWs() {
  const ws = await mkTmp()
  await mkdir(join(ws, '.agents', 'roles'), { recursive: true })
  await writeFile(join(ws, '.agents', 'roles', 'backend-dev.md'), VALID_PERSONA)
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'standard-ui.yaml'), VALID_YAML)
  return ws
}

/** 错误断言：reject 且 message 以指定 ERR_ 码开头（routes handleSafe 同口径透传）。 */
const errStartsWith = (code) => (e) => e instanceof Error && e.message.startsWith(code)

async function noSideEffect(ws, file, before, expectBak = false) {
  assert.equal(await readFile(file, 'utf8'), before, '拒写=文件字节不变')
  assert.equal(existsSync(`${file}.bak`), expectBak, expectBak ? '备份在场' : '拒写不产生备份副作用')
}

/* ───────────── T-1 PUT /agent?id=：备份原子写（lib/agents-write.js） ───────────── */

test('writeAgent happy：备份先行（.bak=改前原样复制）→原子写→生效提示返回', async () => {
  const ws = await makeWs()
  try {
    const file = join(ws, '.agents', 'roles', 'backend-dev.md')
    const before = await readFile(file, 'utf8')
    const next = VALID_FM.replace('插件服务端文件面', '改后标题') + fiveSections()
    const out = await writeAgent(ws, 'backend-dev', { content: next })
    assert.equal(out.ok, true)
    assert.equal(out.effectiveAfterRestart, true, '角色文件重启生效提示（契约 §3.1）')
    assert.equal(out.path, file)
    assert.equal(out.backupPath, `${file}.bak`)
    assert.equal(await readFile(file, 'utf8'), next, '文件=新内容（原子写落地）')
    assert.equal(await readFile(`${file}.bak`, 'utf8'), before, '.bak=改前原样复制（0137 先例：字节级）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeAgent 五段不齐 → ERR_SKELETON_INVALID 拒写（文件不变+零备份副作用）', async () => {
  const ws = await makeWs()
  try {
    const file = join(ws, '.agents', 'roles', 'backend-dev.md')
    const before = await readFile(file, 'utf8')
    const broken = VALID_FM + VALID_FM + fiveSections().replace('## guardrails', '## 守则')
    await assert.rejects(() => writeAgent(ws, 'backend-dev', { content: broken }), errStartsWith('ERR_SKELETON_INVALID'))
    await noSideEffect(ws, file, before)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeAgent frontmatter 键不齐 / id 与目标不一致 → ERR_SKELETON_INVALID', async () => {
  const ws = await makeWs()
  try {
    const noModel = VALID_FM.replace(/^model:.*\n/m, '') + fiveSections()
    await assert.rejects(() => writeAgent(ws, 'backend-dev', { content: noModel }), errStartsWith('ERR_SKELETON_INVALID'), '缺 model 键')
    const idDrift = VALID_FM.replace('id: backend-dev', 'id: other-dev') + fiveSections()
    await assert.rejects(() => writeAgent(ws, 'backend-dev', { content: idDrift }), errStartsWith('ERR_SKELETON_INVALID'), 'fm.id 必须等于目标 id')
    for (const k of AGENT_FM_REQUIRED_KEYS) assert.ok(['id', 'name', 'title', 'description', 'model'].includes(k))
    assert.deepEqual([...AGENT_SECTION_ANCHORS], ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions'])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeAgent 超 5KB 红线 → ERR_AGENT_BAD_BODY；缺/非字符串 content → ERR_AGENT_BAD_BODY', async () => {
  const ws = await makeWs()
  try {
    const before = await readFile(join(ws, '.agents', 'roles', 'backend-dev.md'), 'utf8')
    const big = VALID_PERSONA + 'x'.repeat(6000)
    await assert.rejects(() => writeAgent(ws, 'backend-dev', { content: big }), errStartsWith('ERR_AGENT_BAD_BODY'))
    await assert.rejects(() => writeAgent(ws, 'backend-dev', { content: '' }), errStartsWith('ERR_AGENT_BAD_BODY'))
    await assert.rejects(() => writeAgent(ws, 'backend-dev', {}), errStartsWith('ERR_AGENT_BAD_BODY'))
    await noSideEffect(ws, join(ws, '.agents', 'roles', 'backend-dev.md'), before)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeAgent 不存在 → ERR_AGENT_NOT_FOUND；id 非法 → ERR_AGENT_BAD_ID', async () => {
  const ws = await makeWs()
  try {
    await assert.rejects(() => writeAgent(ws, 'no-such', { content: VALID_PERSONA }), errStartsWith('ERR_AGENT_NOT_FOUND'))
    await assert.rejects(() => writeAgent(ws, '../escape', { content: VALID_PERSONA }), errStartsWith('ERR_AGENT_BAD_ID'))
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeAgent 备份失败即停 → ERR_BACKUP_FAIL（.bak 目录占位；绝不无备份改写，0110 R-1 同族）', async () => {
  const ws = await makeWs()
  try {
    const file = join(ws, '.agents', 'roles', 'backend-dev.md')
    const before = await readFile(file, 'utf8')
    await mkdir(`${file}.bak`) // 备份目标被目录占位 → copyFileSync 必败
    await assert.rejects(() => writeAgent(ws, 'backend-dev', { content: VALID_PERSONA.replace('精准。', '新。') }), errStartsWith('ERR_BACKUP_FAIL'))
    assert.equal(await readFile(file, 'utf8'), before, '备份失败即停=文件字节不变（绝不无备份改写）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('骨架校验器不得严于真档：真实 .agents/roles 14 角色全部通过（只读，零写面）', async () => {
  const realRoles = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.agents', 'roles')
  assert.ok(existsSync(realRoles), '仓库跟踪 .agents/roles（14 角色文件化，ADR-0007）')
  for (const f of (await readdir(realRoles)).filter((x) => x.endsWith('.md'))) {
    const id = f.replace(/\.md$/, '')
    const text = await readFile(join(realRoles, f), 'utf8')
    validateAgentSkeleton(text, id) // 不抛 = 通过；本测试全程只读
  }
})

/* ───────────── T-2 PUT /squad?id=：yaml 校验写（lib/squads-write.js） ───────────── */

test('writeSquad 内置 4 条真源只读拒写 → ERR_SQUAD_BUILTIN_READONLY（file:null 标记同源）', async () => {
  const ws = await makeWs()
  try {
    assert.deepEqual(Object.keys(BUILTIN_SQUADS).sort(), ['dev-review', 'fullchain', 'solo', 'standard'])
    for (const id of Object.keys(BUILTIN_SQUADS)) {
      await assert.rejects(() => writeSquad(ws, id, { content: VALID_YAML }), errStartsWith('ERR_SQUAD_BUILTIN_READONLY'))
    }
    assert.ok(!existsSync(join(ws, 'squads', 'solo.yaml')), '内置拒写不落盘')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeSquad yaml 校验拒写：解析垃圾/steps 缺失/steps 空/roles 非数组 → ERR_YAML_INVALID', async () => {
  const ws = await makeWs()
  try {
    const file = join(ws, 'squads', 'standard-ui.yaml')
    const before = await readFile(file, 'utf8')
    for (const [label, bad] of [
      ['解析垃圾', '{"steps": ["x"]}'],
      ['steps 缺失', 'roles:\n  - dev\n'],
      ['steps 空', 'steps: []\n'],
      ['steps 标量', 'steps: implement\n'],
      ['roles 非数组', 'steps:\n  - implement\nroles: dev\n'],
      ['steps 元素非字符串', 'steps:\n  - 1\n'],
    ]) {
      await assert.rejects(() => writeSquad(ws, 'standard-ui', { content: bad }), errStartsWith('ERR_YAML_INVALID'), label)
    }
    await noSideEffect(ws, file, before)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeSquad happy：既有文件备份原子写（.bak 原样）→新文件 backupPath:null', async () => {
  const ws = await makeWs()
  try {
    const file = join(ws, 'squads', 'standard-ui.yaml')
    const before = await readFile(file, 'utf8')
    const next = 'steps:\n  - implement\n  - reviewing\n  - testing\nroles:\n  - dev\n'
    const out = await writeSquad(ws, 'standard-ui', { content: next })
    assert.equal(out.ok, true)
    assert.equal(out.file, 'squads/standard-ui.yaml')
    assert.equal(out.backupPath, `${file}.bak`)
    assert.equal(out.effectiveAfterRestart, true, '流水线重启生效（契约 §3.2）')
    assert.equal(await readFile(file, 'utf8'), next)
    assert.equal(await readFile(`${file}.bak`, 'utf8'), before)
    const created = await writeSquad(ws, 'new-flow', { content: VALID_YAML })
    assert.equal(created.backupPath, null, '新建无改前文件 → 无备份')
    assert.equal(created.file, 'squads/new-flow.yaml')
    assert.ok(existsSync(join(ws, 'squads', 'new-flow.yaml')))
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('writeSquad id 非法 → ERR_SQUAD_BAD_ID；content 缺失 → ERR_BAD_PARAMS；.json 目标冲突 → ERR_SQUAD_BAD_TARGET', async () => {
  const ws = await makeWs()
  try {
    await assert.rejects(() => writeSquad(ws, 'Bad_Id', { content: VALID_YAML }), errStartsWith('ERR_SQUAD_BAD_ID'))
    await assert.rejects(() => writeSquad(ws, 'new-flow', {}), errStartsWith('ERR_BAD_PARAMS'))
    await writeFile(join(ws, 'squads', 'legacy.json'), '{"steps":["x"]}')
    await assert.rejects(() => writeSquad(ws, 'legacy', { content: VALID_YAML }), errStartsWith('ERR_SQUAD_BAD_TARGET'), 'yaml 写面不落 .json（防覆盖损坏）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ───────────── T-3 PUT /workspace-config + GET /config/resolved：覆盖写链 ───────────── */

test('saveWorkspaceOverride happy：新文件创建 + 生效值=覆盖（配置类即时生效）', async () => {
  const ws = await makeWs()
  try {
    const out = await saveWorkspaceOverride(ws, { concurrency: 3 })
    assert.equal(out.ok, true)
    assert.equal(out.effectiveAfterRestart, false, '配置类即时生效（契约 §3 注：非重启面）')
    assert.equal(out.file, workspaceConfigPath(ws))
    assert.equal(out.fileMissing, false)
    assert.deepEqual(out.override, { concurrency: 3 })
    assert.deepEqual((await readWorkspaceOverride(ws)).override, { concurrency: 3 })
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('saveWorkspaceOverride 部分覆盖 merge：只写提供的键，文件其余键原样保留', async () => {
  const ws = await makeWs()
  try {
    await writeFile(workspaceConfigPath(ws), JSON.stringify({ concurrency: 3, note: '保留我' }, null, 2) + '\n')
    await saveWorkspaceOverride(ws, { concurrency: 7 })
    const raw = JSON.parse(await readFile(workspaceConfigPath(ws), 'utf8'))
    assert.equal(raw.concurrency, 7, '提供的键=新值')
    assert.equal(raw.note, '保留我', '未提供键原样保留（部分覆盖 merge 语义）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('saveWorkspaceOverride 全局默认不动：全局 config.json 字节不变（分层写链只碰覆盖层）', async () => {
  const prev = process.env.AUTOWONDER_DATA_DIR
  const dataDir = await mkTmp()
  const ws = await makeWs()
  process.env.AUTOWONDER_DATA_DIR = dataDir
  try {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    mkdirSync(dataDir, { recursive: true })
    const g = join(dataDir, 'config.json')
    writeFileSync(g, JSON.stringify({ config: { concurrency: 5, sort: { dim: 'id', dir: 'desc' } }, meta: null }, null, 2) + '\n')
    const before = await readFile(g, 'utf8')
    await saveWorkspaceOverride(ws, { concurrency: 3 })
    assert.equal(await readFile(g, 'utf8'), before, '全局默认不动')
  } finally {
    if (prev === undefined) delete process.env.AUTOWONDER_DATA_DIR
    else process.env.AUTOWONDER_DATA_DIR = prev
    await rm(dataDir, { recursive: true, force: true })
    await rm(ws, { recursive: true, force: true })
  }
})

test('saveWorkspaceOverride 写侧严格：0/100/小数/字符串 → ERR_CONFIG_BAD_CONCURRENCY；缺失 → ERR_BAD_PARAMS', async () => {
  const ws = await makeWs()
  try {
    for (const c of [0, 100, 3.5, 'x']) {
      await assert.rejects(() => saveWorkspaceOverride(ws, { concurrency: c }), errStartsWith('ERR_CONFIG_BAD_CONCURRENCY'), `并发 ${c} 拒写`)
    }
    await assert.rejects(() => saveWorkspaceOverride(ws, {}), errStartsWith('ERR_BAD_PARAMS'), 'concurrency 必缺参')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('saveWorkspaceOverride 损坏覆盖文件 → ERR_CONFIG_CORRUPT 拒覆盖（先读后写，绝不静默清空）', async () => {
  const ws = await makeWs()
  try {
    await writeFile(workspaceConfigPath(ws), '{ not json')
    await assert.rejects(() => saveWorkspaceOverride(ws, { concurrency: 3 }), errStartsWith('ERR_CONFIG_CORRUPT'))
    assert.equal(await readFile(workspaceConfigPath(ws), 'utf8'), '{ not json', '拒写=损坏原样保留')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ───────────── T-4 路由层（handleSafe + allow=ROW_SUBS.admin） ───────────── */

function depsFor(ws, { readConfig } = {}) {
  return {
    resolveWorkspace,
    defaultWorkspace: () => ws,
    listWorkspaces: () => [{ path: ws, title: '主工作区' }],
    readConfig: readConfig || (async () => ({ file: '/fake/config.json', fileMissing: true, migrated: false, stale: [], config: { concurrency: 5, sort: { dim: 'id', dir: 'desc' } } })),
    scanAgents: async () => ({ dir: join(ws, '.agents', 'roles'), dirMissing: false, agents: [] }),
    scanSkills: async () => ({ dirMissing: true, skills: [] }),
    readWorkspaceOverride,
    writeAgent, writeSquad, saveWorkspaceOverride,
  }
}
const call = (method, sub, query, body, deps, allow = ROW_SUBS.admin) =>
  handleSafe({ method, path: sub, query: new URLSearchParams(query), body }, deps, { allow })

test('路由 PUT /agent?id= happy：200 {ok, backupPath, effectiveAfterRestart:true}；主行 404（无假开关）', async () => {
  const ws = await makeWs()
  try {
    const deps = depsFor(ws)
    const next = VALID_FM.replace('插件服务端文件面', '路由层改写') + fiveSections()
    const out = await call('PUT', '/agent', `id=backend-dev&workspace=${encodeURIComponent(ws)}`, { content: next }, deps)
    assert.equal(out.code, 200)
    assert.equal(out.body.ok, true)
    assert.equal(out.body.effectiveAfterRestart, true)
    assert.ok(String(out.body.backupPath).endsWith('.bak'))
    const onMain = await call('PUT', '/agent', `id=backend-dev`, { content: next }, deps, mainRowSubs())
    assert.equal(onMain.code, 404, 'admin 写面路由不落主行（关行 404 无假开关）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('路由 PUT /agent 错误码分列：缺 id→ERR_BAD_PARAMS / id 非法→ERR_AGENT_BAD_ID / 骨架→ERR_SKELETON_INVALID', async () => {
  const ws = await makeWs()
  try {
    const deps = depsFor(ws)
    const e1 = await call('PUT', '/agent', `workspace=${encodeURIComponent(ws)}`, { content: VALID_PERSONA }, deps)
    assert.equal(e1.code, 400); assert.ok(e1.body.error.startsWith('ERR_BAD_PARAMS'))
    const e2 = await call('PUT', '/agent', `id=Bad_Id&workspace=${encodeURIComponent(ws)}`, { content: VALID_PERSONA }, deps)
    assert.equal(e2.code, 400); assert.ok(e2.body.error.startsWith('ERR_AGENT_BAD_ID'))
    const e3 = await call('PUT', '/agent', `id=backend-dev&workspace=${encodeURIComponent(ws)}`, { content: VALID_FM }, deps)
    assert.equal(e3.code, 400); assert.ok(e3.body.error.startsWith('ERR_SKELETON_INVALID'))
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('路由 PUT /squad：happy 200；内置 → 400 ERR_SQUAD_BUILTIN_READONLY；yaml 垃圾 → 400 ERR_YAML_INVALID', async () => {
  const ws = await makeWs()
  try {
    const deps = depsFor(ws)
    const out = await call('PUT', '/squad', `id=standard-ui&workspace=${encodeURIComponent(ws)}`, { content: 'steps:\n  - implement\n' }, deps)
    assert.equal(out.code, 200); assert.equal(out.body.ok, true); assert.equal(out.body.effectiveAfterRestart, true)
    const ro = await call('PUT', '/squad', `id=solo&workspace=${encodeURIComponent(ws)}`, { content: VALID_YAML }, deps)
    assert.equal(ro.code, 400); assert.ok(ro.body.error.startsWith('ERR_SQUAD_BUILTIN_READONLY'))
    const yv = await call('PUT', '/squad', `id=standard-ui&workspace=${encodeURIComponent(ws)}`, { content: 'steps: []\n' }, deps)
    assert.equal(yv.code, 400); assert.ok(yv.body.error.startsWith('ERR_YAML_INVALID'))
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('路由 PUT /workspace-config + GET /config/resolved：写→resolved 即时反映；三态（全局 only/覆盖生效/部分覆盖）', async () => {
  const ws = await makeWs()
  try {
    const deps = depsFor(ws)
    const r0 = await call('GET', '/config/resolved', `workspace=${encodeURIComponent(ws)}`, undefined, deps)
    assert.equal(r0.code, 200)
    assert.equal(r0.body.global.concurrency, 5)
    assert.equal(r0.body.override.override, null, '全局 only：覆盖缺失 → null')
    assert.equal(r0.body.resolved.concurrency, 5, '生效=全局')
    const w = await call('PUT', '/workspace-config', `workspace=${encodeURIComponent(ws)}`, { concurrency: 3 }, deps)
    assert.equal(w.code, 200); assert.equal(w.body.effectiveAfterRestart, false, '配置类即时生效'); assert.deepEqual(w.body.override, { concurrency: 3 })
    const r1 = await call('GET', '/config/resolved', `workspace=${encodeURIComponent(ws)}`, undefined, deps)
    assert.deepEqual(r1.body.override.override, { concurrency: 3 })
    assert.equal(r1.body.resolved.concurrency, 3, '覆盖生效')
    await writeFile(workspaceConfigPath(ws), JSON.stringify({ concurrency: 'junk' }))
    const r2 = await call('GET', '/config/resolved', `workspace=${encodeURIComponent(ws)}`, undefined, deps)
    assert.equal(r2.body.override.override, null, '部分覆盖（junk）→ null')
    assert.equal(r2.body.resolved.concurrency, 5, '生效回落全局')
    assert.equal(resolvedConcurrency(5, { concurrency: 3 }), 3)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('路由 PUT /workspace-config 错误码：缺参/越界/损坏 → 400 分列', async () => {
  const ws = await makeWs()
  try {
    const deps = depsFor(ws)
    const e1 = await call('PUT', '/workspace-config', `workspace=${encodeURIComponent(ws)}`, {}, deps)
    assert.equal(e1.code, 400); assert.ok(e1.body.error.startsWith('ERR_BAD_PARAMS'))
    const e2 = await call('PUT', '/workspace-config', `workspace=${encodeURIComponent(ws)}`, { concurrency: 100 }, deps)
    assert.equal(e2.code, 400); assert.ok(e2.body.error.startsWith('ERR_CONFIG_BAD_CONCURRENCY'))
    await writeFile(workspaceConfigPath(ws), '{ corrupt')
    const e3 = await call('PUT', '/workspace-config', `workspace=${encodeURIComponent(ws)}`, { concurrency: 3 }, deps)
    assert.equal(e3.code, 400); assert.ok(e3.body.error.startsWith('ERR_CONFIG_CORRUPT'))
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('ROW_SUBS.admin 域含三写面子路径；GET /config/resolved 多段前缀经 row-mount remap 正确到达', async () => {
  for (const s of ['/squad', '/workspace-config', '/config/resolved']) {
    assert.ok(ROW_SUBS.admin.has(s), `admin 域含 ${s}`)
    assert.ok(!mainRowSubs().has(s), `${s} 不落主行`)
  }
  const ws = await makeWs()
  try {
    const ctx = { logger: { info() {}, warn() {}, error() {} }, get() { return undefined }, emit() {}, on() { return () => {} }, effect(fn) { fn() }, webServer: { register(spec) { ctx.__spec = spec } } }
    mountRowRoutes(ctx, { prefix: '/autowonder/config/resolved', allow: ROW_SUBS.admin, label: 'test: resolved' })
    const handler = ctx.__spec.handler
    const chunks = []
    const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v }, end(b) { chunks.push(b) } }
    await handler({ method: 'GET', url: `/autowonder/config/resolved?workspace=${encodeURIComponent(ws)}` }, res, { principal: { kind: 'owner' } })
    const body = JSON.parse(chunks[0])
    assert.equal(res.statusCode, 200, '多段前缀 remap sub=/config/resolved 命中 admin 域')
    assert.equal(body.resolved.concurrency, 5)
    assert.equal(body.workspace, ws)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('row-mount 解析 PUT body（契约 PUT 端点带 JSON body）：body 到达 routes（ERR_AGENT_NOT_FOUND 判别）', async () => {
  const ws = await makeWs()
  try {
    const ctx = { logger: { info() {}, warn() {}, error() {} }, get() { return undefined }, emit() {}, on() { return () => {} }, effect(fn) { fn() }, webServer: { register(spec) { ctx.__spec = spec } } }
    mountRowRoutes(ctx, { prefix: '/autowonder/agent', allow: ROW_SUBS.admin, label: 'test: agent-put' })
    const handler = ctx.__spec.handler
    const chunks = []
    const res = { statusCode: 0, headers: {}, setHeader() {}, end(b) { chunks.push(b) } }
    const marked = VALID_PERSONA.replace('插件服务端文件面', 'mount-put-marker')
    const bodyText = JSON.stringify({ content: marked })
    const req = { method: 'PUT', url: `/autowonder/agent?id=backend-dev&workspace=${encodeURIComponent(ws)}`, [Symbol.asyncIterator]: async function* () { yield Buffer.from(bodyText) } }
    await handler(req, res, { principal: { kind: 'owner' } })
    const body = JSON.parse(chunks[0])
    // body 已解析 → writeAgent 成功（夹具存在 backend-dev.md）→ 200 ok + 文件落 marker；
    // 若 PUT body 未解析 → content=undefined → 400 ERR_AGENT_BAD_BODY。
    assert.equal(res.statusCode, 200, `PUT body 必须被 row-mount 解析（未解析则 400 BAD_BODY；实得 ${res.statusCode}）`)
    assert.equal(body.ok, true)
    assert.ok((await readFile(join(ws, '.agents', 'roles', 'backend-dev.md'), 'utf8')).includes('mount-put-marker'), '写面经挂载端到端落地')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
