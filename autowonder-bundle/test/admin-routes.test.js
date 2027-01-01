/**
 * WI-2027-0003 — 管理面只读 5 端点（E1-E5）契约测试（ADR-0007 R3-backend）。
 *
 * 契约真源 = tickets/WI-2027-0002/evidence/api-contract.md §1（字段/错误码/无分页约定逐条对账）：
 * E1 GET /agents（列表+状态 pill 推导+group+referencedModes/squadRefs/softRefSkills）
 * E2 GET /agent?id=（详情：frontmatter+五段锚点+skillRefs+delegationTargets；ERR_AGENT_BAD_ID/NOT_FOUND）
 * E3 GET /skills（分类 sdlc|clinic|resource+被引用数+enabled 恒 true）
 * E4 GET /squads（BUILTIN 4+yaml 合并，source/file/stepHints/referencedModes）
 * E5 GET /workspaces（全局零参 readConfig+覆盖层+effectiveConcurrency）
 * 行域：ROW_SUBS.admin 五子路径；关行 → 主行 allow 守卫 404（无假开关）。
 * Run: node --test test/admin-routes.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

process.env.AUTOWONDER_NO_SELF_RELOAD = process.env.AUTOWONDER_NO_SELF_RELOAD || '1'

import { ROW_SUBS, mainRowSubs, handleSafe } from '../lib/routes.js'
import { loadSquads, resolveWorkspace } from '../lib/ticket-store.js'
import { scanAgents } from '../lib/agents-store.js'
import { scanSkills } from '../lib/skills-store.js'
import { readWorkspaceOverride } from '../lib/workspace-config.js'

/* ───────────── 夹具工作空间（合成数据，逐字段可独立推导） ───────────── */

const ROLES = {
  'aw-pm.md': `---
id: aw-pm
name: "IT-产品经理"
title: "需求澄清 · PRD · 验收标准"
description: "IT 交付团队的产品经理。"
model: "未设（ADR-0001）"
---

## role
产品经理正文。

## responsibilities
1. AC 即合同。

## style
精准。

## guardrails
1. 不编造。

## extraInstructions
- 开工加载技能。

## skills
- requirement-clarification → .dsh/skills/requirement-clarification/SKILL.md
- prototype-and-evals → .dsh/skills/prototype-and-evals/SKILL.md
- 重复引用不计 .dsh/skills/requirement-clarification/SKILL.md

## delegationTargets
- aw-reviewer
- aw-qa
`,
  'backend-dev.md': `---
id: backend-dev
name: "IT-后端工程师"
title: "插件服务端文件面 · 契约先行"
description: "后端工程师。"
model: "未设（ADR-0001）"
---

## role
后端工程师正文，技能指路 .dsh/skills/tdd-implementation/SKILL.md 与 .dsh/skills/tdd-implementation（重复字样去重）。

## responsibilities
1. 契约对账。

## delegationTargets
（无）
`,
  'aw-dev.md': `---
id: aw-dev
name: "内部·开发工程师"
title: "TDD 实现 · 返工"
description: "已退役。"
model: "未设（ADR-0001）"
status: retired
---

## role
退役角色正文，指路 .dsh/skills/tdd-implementation/SKILL.md。
`,
  'dental-nurse-supervisor.md': `---
id: dental-nurse-supervisor
name: "口腔护士主管"
title: "排班 · 培训 · 分析"
description: "已停用。"
model: "未设（ADR-0001）"
status: disabled
---

## role
停用角色正文。
`,
  'nurse-one.md': `---
id: nurse-one
name: "口腔·护士"
title: "门诊运营"
description: "护士。"
model: "未设（ADR-0001）"
---

## role
护士正文。
`,
  'other-one.md': `---
id: other-one
name: "通用角色"
title: "无模式归属"
description: "通用。"
model: "未设（ADR-0001）"
---

## role
通用正文。
`,
  'big-role.md': `---
id: big-role
name: "大文件角色"
title: "overLimit 探针"
description: "正文超过 5KB 红线。"
model: "未设（ADR-0001）"
---

## role
${'填充行以突破 5120 字节红线。'.repeat(200)}
`,
}

const SKILLS = {
  'tdd-implementation': `---
name: tdd-implementation
description: "TDD 实现与返工：先红后绿。"
---
`,
  'clinic-scheduling': `---
name: clinic-scheduling
description: "口腔护士排班技能。"
---
`,
  references: null, // 无 SKILL.md → resource
}

const SQUAD_YAML = `# UI 重度流水线（夹具）
steps:
  - clarifying
  - design+plan
  - implement
  - reviewing
  - testing
  - releasing
roles:
  - pm
  - backend-dev
  - reviewer
  - qa
  - release
stepHints:
  - 澄清
  - 设计
  - 实现
  - 评审
  - 测试
  - 发布
`

const MODES = [
  {
    id: 'it', name: 'IT 交付模式', enabled: true,
    roles: ['aw-pm', 'backend-dev', 'aw-dev', 'aw-qa'],
    squads: ['solo', 'standard'],
    roleBindings: { pm: 'aw-pm', dev: 'backend-dev', 'dev-backend': 'backend-dev', qa: 'aw-qa' },
  },
  {
    id: 'nurse', name: '口腔科管理模式', enabled: true,
    roles: ['nurse-one'],
    squads: ['nurse-mgmt'],
    roleBindings: { pm: 'nurse-one' },
  },
]

const GLOBAL_CONCURRENCY = 5

async function makeFixtureWs({ withRolesDir = true, override = { concurrency: 3 } } = {}) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-admin-'))
  if (withRolesDir) {
    await mkdir(join(ws, '.agents', 'roles'), { recursive: true })
    for (const [name, text] of Object.entries(ROLES)) await writeFile(join(ws, '.agents', 'roles', name), text)
    await mkdir(join(ws, '.dsh', 'skills'), { recursive: true })
    for (const [name, fm] of Object.entries(SKILLS)) {
      await mkdir(join(ws, '.dsh', 'skills', name), { recursive: true })
      if (fm) await writeFile(join(ws, '.dsh', 'skills', name, 'SKILL.md'), fm)
    }
    await mkdir(join(ws, 'squads'), { recursive: true })
    await writeFile(join(ws, 'squads', 'standard-ui.yaml'), SQUAD_YAML)
    await writeFile(join(ws, 'squads', 'backend-ref.yaml'), 'steps:\n  - implement\nroles:\n  - backend-dev\n')
    await writeFile(join(ws, 'modes.json'), JSON.stringify(MODES, null, 2))
  }
  // override=null 哨兵 = 不写覆盖文件（缺失态）；其余值原样落盘（含 junk 探针）。
  if (override !== null) {
    await writeFile(join(ws, 'autowonder.workspace.json'), JSON.stringify(override, null, 2) + '\n')
  }
  return ws
}

function depsFor(ws, dataDir) {
  return {
    resolveWorkspace,
    defaultWorkspace: () => ws,
    listWorkspaces: () => [{ path: ws, title: '主工作区' }],
    loadModes: async () => MODES,
    squadsFor: (w) => loadSquads(join(w, 'squads')),
    readConfig: async () => ({
      file: join(dataDir, 'config.json'), fileMissing: false, migrated: false, stale: ['/stale/probe'],
      config: { concurrency: GLOBAL_CONCURRENCY, sort: { dim: 'id', dir: 'desc' } },
    }),
    scanAgents, scanSkills, readWorkspaceOverride,
  }
}

const get = (sub, query = '', deps, allow = ROW_SUBS.admin) =>
  handleSafe({ method: 'GET', path: sub, query: new URLSearchParams(query) }, deps, { allow })

/* ───────────── 行域（无假开关） ───────────── */

test('ROW_SUBS.admin covers exactly the five read-only + three write admin subpaths; main row never serves them', () => {
  assert.deepEqual([...ROW_SUBS.admin].sort(), ['/agent', '/agents', '/config/resolved', '/skills', '/squad', '/squads', '/workspace-config', '/workspaces'])
  for (const sub of ROW_SUBS.admin) assert.ok(!mainRowSubs().has(sub), `主行不得兜底 admin 域：${sub}`)
})

test('main row allow guard 404s /agents; admin row passes it through (关行→404 无假开关)', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const deps = depsFor(ws, dataDir)
    const onMain = await get('/agents', '', deps, mainRowSubs())
    assert.equal(onMain.code, 404, '主行视角 /agents 必须 404（admin 行关掉后落回主行=无假开关）')
    const onAdmin = await get('/agents', '', deps)
    assert.equal(onAdmin.code, 200)
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

/* ───────────── E1 GET /agents ───────────── */

test('E1: 列表全量 7 角色，字段齐套，workspace 回显，无分页', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const deps = depsFor(ws, dataDir)
    const out = await get('/agents', `workspace=${encodeURIComponent(ws)}`, deps)
    assert.equal(out.code, 200)
    assert.equal(out.body.workspace, ws)
    assert.equal(out.body.dirMissing, false)
    assert.equal(out.body.total, 7)
    assert.equal(out.body.agents.length, out.body.total)
    const pm = out.body.agents.find((a) => a.id === 'aw-pm')
    assert.ok(pm, 'aw-pm 在列')
    // 逐字段对账（契约 §1 E1 字段清单）：
    for (const k of ['id', 'name', 'title', 'description', 'model', 'status', 'group', 'sizeBytes', 'overLimit', 'mtime', 'referencedModes', 'squadRefs', 'softRefSkills']) {
      assert.ok(k in pm, `E1 字段在场：${k}`)
    }
    assert.equal(pm.name, 'IT-产品经理')
    assert.equal(pm.title, '需求澄清 · PRD · 验收标准')
    assert.equal(typeof pm.sizeBytes, 'number')
    assert.ok(pm.sizeBytes > 0)
    assert.equal(pm.overLimit, false)
    assert.match(pm.mtime, /^\d{4}-\d{2}-\d{2}T/, 'mtime=ISO8601')
    assert.deepEqual(pm.softRefSkills, ['requirement-clarification', 'prototype-and-evals'], '软引用去重保序')
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('E1: status 推导——frontmatter status 胜出（aw-dev=retired / dental-nurse-supervisor=disabled），缺省 active', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const out = await get('/agents', '', depsFor(ws, dataDir))
    const byId = new Map(out.body.agents.map((a) => [a.id, a]))
    assert.equal(byId.get('aw-dev').status, 'retired', 'DR-1 补行后 pill 数据源=retired')
    assert.equal(byId.get('dental-nurse-supervisor').status, 'disabled', 'DR-1 补行后 pill 数据源=disabled')
    assert.equal(byId.get('aw-pm').status, 'active', 'frontmatter 无 status → 缺省 active')
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('E1: group 推导 it/dental/common + referencedModes binding + squadRefs + overLimit', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const out = await get('/agents', '', depsFor(ws, dataDir))
    const byId = new Map(out.body.agents.map((a) => [a.id, a]))
    assert.equal(byId.get('aw-pm').group, 'it')
    assert.equal(byId.get('nurse-one').group, 'dental')
    assert.equal(byId.get('other-one').group, 'common')
    assert.deepEqual(byId.get('other-one').referencedModes, [], '不在任何 mode roles → referencedModes []')
    assert.deepEqual(byId.get('aw-pm').referencedModes, [{ modeId: 'it', binding: 'pm' }])
    assert.deepEqual(byId.get('backend-dev').referencedModes, [{ modeId: 'it', binding: 'dev' }], 'roleBindings 双键命中取首个（dev 先于 dev-backend）')
    // 夹具两文件 roles 均含 backend-dev（standard-ui: pm/backend-dev/reviewer/qa/release；backend-ref: backend-dev）。
    assert.deepEqual(byId.get('backend-dev').squadRefs.slice().sort(), ['backend-ref', 'standard-ui'], 'squadRefs=文件流水线 roles 含该角色 id')
    assert.deepEqual(byId.get('aw-pm').squadRefs, [], '夹具 yaml roles 用机器键，aw-pm 不被引用')
    assert.equal(byId.get('big-role').overLimit, true, 'sizeBytes>5120 → overLimit')
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('E1: 目录缺失=200+dirMissing:true+空数组（空态引导非错误）；workspace 不存在=400 ERR_WORKSPACE_MISSING', async () => {
  const ws = await makeFixtureWs({ withRolesDir: false })
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const deps = depsFor(ws, dataDir)
    const out = await get('/agents', '', deps)
    assert.equal(out.code, 200)
    assert.equal(out.body.dirMissing, true)
    assert.equal(out.body.total, 0)
    assert.deepEqual(out.body.agents, [])
    const missing = await get('/agents', 'workspace=/definitely/absent/path', deps)
    assert.equal(missing.code, 400)
    assert.ok(missing.body.error.startsWith('ERR_WORKSPACE_MISSING'))
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

/* ───────────── E2 GET /agent?id= ───────────── */

test('E2: 详情字段齐套——五段锚点/skillRefs/delegationTargets 列表/path/正文全文', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const out = await get('/agent', `id=aw-pm&workspace=${encodeURIComponent(ws)}`, depsFor(ws, dataDir))
    assert.equal(out.code, 200)
    const a = out.body.agent
    assert.equal(a.id, 'aw-pm')
    assert.equal(a.status, 'active')
    assert.equal(a.path, '.agents/roles/aw-pm.md', 'path=仓库相对 POSIX 形')
    assert.ok(a.body.includes('## delegationTargets'), 'body=全文')
    assert.deepEqual(a.sections.map((s) => s.anchor),
      ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions', 'skills', 'delegationTargets'],
      'sections=正文 H2 锚点（五段+skills+delegationTargets）')
    assert.ok(a.sections.every((s) => typeof s.title === 'string' && s.title))
    assert.deepEqual(a.skillRefs, ['requirement-clarification', 'prototype-and-evals'])
    assert.deepEqual(a.delegationTargets, ['aw-reviewer', 'aw-qa'], 'delegationTargets=该段列表解析')
    assert.deepEqual(a.referencedModes, [{ modeId: 'it', binding: 'pm' }])
    for (const k of ['name', 'title', 'description', 'model', 'sizeBytes', 'overLimit', 'mtime']) assert.ok(k in a)
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('E2: delegationTargets 空/（无）→ []；bad id / missing id / unknown id 三错误码分列', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const deps = depsFor(ws, dataDir)
    const empty = await get('/agent', 'id=backend-dev', deps)
    assert.deepEqual(empty.body.agent.delegationTargets, [], '（无）段 → []')
    const bad = await get('/agent', `id=../etc/passwd`, deps)
    assert.equal(bad.code, 400)
    assert.ok(bad.body.error.startsWith('ERR_AGENT_BAD_ID'), `非法 id（含路径穿越形态）→ ERR_AGENT_BAD_ID，got：${bad.body.error}`)
    const upper = await get('/agent', 'id=Aw-Pm', deps)
    assert.ok(upper.body.error.startsWith('ERR_AGENT_BAD_ID'))
    const missing = await get('/agent', '', deps)
    assert.equal(missing.code, 400)
    assert.ok(missing.body.error.startsWith('ERR_BAD_PARAMS'), '缺 id → ERR_BAD_PARAMS')
    const unknown = await get('/agent', 'id=aw-nobody', deps)
    assert.equal(unknown.code, 400)
    assert.ok(unknown.body.error.startsWith('ERR_AGENT_NOT_FOUND'))
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

/* ───────────── E3 GET /skills ───────────── */

test('E3: 分类计数 2/0/1（夹具），描述取 SKILL.md frontmatter，被引用数=扫角色正文，enabled 恒 true', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const out = await get('/skills', '', depsFor(ws, dataDir))
    assert.equal(out.code, 200)
    assert.equal(out.body.workspace, ws)
    assert.equal(out.body.dirMissing, false)
    assert.equal(out.body.scanRoot, '.dsh/skills')
    assert.equal(out.body.totalSkillDirs, 2, 'tdd-implementation(sdlc)+clinic-scheduling(clinic)')
    assert.equal(out.body.totalResourceDirs, 1, 'references 无 SKILL.md → resource')
    assert.equal(out.body.skills.length, 3, '清单一次全量（无分页）')
    const byName = new Map(out.body.skills.map((s) => [s.name, s]))
    assert.equal(byName.get('tdd-implementation').category, 'sdlc')
    assert.equal(byName.get('clinic-scheduling').category, 'clinic', 'clinic- 前缀 → clinic')
    const ref = byName.get('references')
    assert.equal(ref.category, 'resource')
    assert.equal(ref.description, '')
    assert.equal(ref.sizeBytes, 0)
    assert.equal(ref.enabled, true, 'enabled 一期恒 true')
    const tdd = byName.get('tdd-implementation')
    assert.equal(tdd.description, 'TDD 实现与返工：先红后绿。')
    assert.deepEqual(tdd.softRefRoles.slice().sort(), ['aw-dev', 'backend-dev'], 'softRefRoles=角色正文含 .dsh/skills/<name> 的角色')
    assert.equal(tdd.softRefCount, 2, 'softRefCount=softRefRoles.length（被引用数）')
    assert.ok(tdd.mtime.startsWith('2'), 'mtime=ISO8601')
    for (const s of out.body.skills) assert.ok(['sdlc', 'clinic', 'resource'].includes(s.category), `category 三值枚举：${s.name}`)
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('E3: 技能目录缺失=200+dirMissing:true+空清单+计数 0', async () => {
  const ws = await makeFixtureWs({ withRolesDir: false })
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const out = await get('/skills', '', depsFor(ws, dataDir))
    assert.equal(out.code, 200)
    assert.equal(out.body.dirMissing, true)
    assert.deepEqual(out.body.skills, [])
    assert.equal(out.body.totalSkillDirs, 0)
    assert.equal(out.body.totalResourceDirs, 0)
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

/* ───────────── E4 GET /squads ───────────── */

test('E4: 合并真源 4 内置+2 文件=6，source/file 徽章，steps/roles/stepHints 与真源一致', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const out = await get('/squads', '', depsFor(ws, dataDir))
    assert.equal(out.code, 200)
    assert.equal(out.body.workspace, ws)
    assert.equal(out.body.builtinCount, 4)
    assert.equal(out.body.fileCount, 2)
    assert.equal(out.body.squads.length, 6)
    const byId = new Map(out.body.squads.map((s) => [s.id, s]))
    const ui = byId.get('standard-ui')
    assert.equal(ui.source, 'file')
    assert.equal(ui.file, 'squads/standard-ui.yaml')
    assert.deepEqual(ui.steps, ['clarifying', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'])
    assert.deepEqual(ui.stepHints, ['澄清', '设计', '实现', '评审', '测试', '发布'])
    assert.ok(ui.roles.includes('backend-dev'))
    const solo = byId.get('solo')
    assert.equal(solo.source, 'builtin')
    assert.equal(solo.file, null, '内置 file:null')
    assert.deepEqual(solo.steps, ['implement', 'testing', 'releasing'])
    assert.equal(solo.stepHints, null, '内置无 stepHints → null')
    assert.deepEqual(solo.referencedModes, [{ modeId: 'it', refType: 'squads' }], 'mode.squads 含 → refType squads')
    assert.deepEqual(byId.get('nurse-mgmt')?.referencedModes ?? [], [], '未入清单的流水线不虚构')
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

/* ───────────── E5 GET /workspaces ───────────── */

test('E5: global 块=零参 readConfig 透传（含 stale），override 三态 effectiveConcurrency，default 锚点+isDefault', async () => {
  const ws = await makeFixtureWs()
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const out = await get('/workspaces', '', depsFor(ws, dataDir))
    assert.equal(out.code, 200)
    assert.equal(out.body.defaultWorkspace, ws, '可解析 default → 锚点值')
    assert.equal(out.body.global.file, join(dataDir, 'config.json'))
    assert.equal(out.body.global.fileMissing, false)
    assert.equal(out.body.global.concurrency, 5)
    assert.deepEqual(out.body.global.stale, ['/stale/probe'], 'stale 透传 global-config DR① 观察值')
    assert.equal(out.body.workspaces.length, 1)
    const w = out.body.workspaces[0]
    assert.equal(w.path, ws)
    assert.equal(w.title, '主工作区')
    assert.equal(w.isDefault, true)
    assert.deepEqual(w.override, { concurrency: 3 }, '覆盖层在场')
    assert.equal(w.effectiveConcurrency, 3, '生效=override.concurrency')
  } finally {
    await rm(ws, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
})

test('E5: 覆盖缺失/junk → override:null+生效=全局；覆盖 JSON 损坏 → 400 ERR_CONFIG_CORRUPT', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-admin-data-'))
  try {
    const noOverride = await makeFixtureWs({ override: null })
    {
      const out = await get('/workspaces', '', depsFor(noOverride, dataDir))
      assert.equal(out.code, 200)
      assert.equal(out.body.workspaces[0].override, null)
      assert.equal(out.body.workspaces[0].effectiveConcurrency, 5, '无覆盖 → 生效=全局 5')
    }
    await rm(noOverride, { recursive: true, force: true })

    const junk = await makeFixtureWs({ override: { concurrency: 'oops' } })
    {
      const out = await get('/workspaces', '', depsFor(junk, dataDir))
      assert.equal(out.body.workspaces[0].override, null, 'junk 归一 → null')
      assert.equal(out.body.workspaces[0].effectiveConcurrency, 5)
    }
    await rm(junk, { recursive: true, force: true })

    const corrupt = await makeFixtureWs({ override: null })
    await writeFile(join(corrupt, 'autowonder.workspace.json'), '{ broken')
    {
      const out = await get('/workspaces', '', depsFor(corrupt, dataDir))
      assert.equal(out.code, 400)
      assert.ok(out.body.error.startsWith('ERR_CONFIG_CORRUPT'))
    }
    await rm(corrupt, { recursive: true, force: true })
  } finally {
    await rm(dataDir, { recursive: true, force: true })
  }
})
