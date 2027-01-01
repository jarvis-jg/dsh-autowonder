/**
 * WI-2027-0011 — 二期写面前端测试面（契约=tickets/WI-2027-0002/evidence/api-contract.md §3.1–3.4）。
 *
 * 独立文件（node --test 每文件独立进程 → 夹具突变不与 admin-client.test.js 静态断言串扰）。
 * 锁五件事：
 * 1. 写面 seam（0004 ADMIN_DATA_MODE 式样）：ADMIN_WRITE_MODE='auto'；adminWriteModeApi
 *    GET/PUT 三分支——live 成功 / 404（backend 票合入前窗口，契约 §0）回落合成 stub /
 *    校验类 4xx 照实抛不回落；fetch 网络异常照实抛。
 * 2. 合成写 stub 契约对账（backend 0010 定稿语义——互引契约以变更后为准）：PUT agent（{ok,id,path,
 *    backupPath,effectiveAfterRestart}+status 翻转落夹具；冲突流已裁剪=baseMtimeMs 兼容忽略无 409；
 *    骨架 ERR_SKELETON_INVALID[fm 键齐含 id+fm.id=目标+五段齐]/形态 ERR_AGENT_BAD_BODY[content 缺/超 5KB]）；
 *    PUT squad（内置 ERR_SQUAD_BUILTIN_READONLY；id 非法 ERR_SQUAD_BAD_ID；yaml 拒写 ERR_YAML_INVALID；
 *    新建允许 backupPath:null）；PUT workspace-config（concurrency 缺失 ERR_BAD_PARAMS；1..99 严格
 *    ERR_CONFIG_BAD_CONCURRENCY；成功落 SYNTH override）。
 * 3. 合成读 stub：GET /workspace-config（§3.3 字段）与 GET /config/resolved（§3.4 定稿形态：
 *    global/override 读链块 + resolved={concurrency}，前端 override??global 本地推导同值）。
 * 4. 内容纯函数：adminAgentBuildFile（合成详情→带 frontmatter 全文）/adminAgentWithStatus
 *    （frontmatter status 翻转/插入）/adminValidateAgentContent（≤5KB+frontmatter 键齐含 id+
 *    fm.id=expectedId+五段标题齐——backend agents-write.validateAgentSkeleton 镜像）/
 *    adminSplitAgentBody+adminJoinAgentBody（五段编辑、其余段原样保留零丢失）/
 *    adminDiffLines（增删同三色）/adminSquadYamlDraft（E4 重构草稿）/
 *    adminSquadPreflight（steps/roles 键+≤5KB 预检）/resolvedGlobalOf+payloadOverrideOf+
 *    resolvedValueOf（§3.4 定稿形态容错解析）。
 * 5. adminSynthReset：写后恢复原始夹具（测试间零串扰）。
 * Run: node --test test/admin-write.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

let pure = null

test('setup: load client.js __pure surface', async () => {
  const reactStub = {
    createElement: (...a) => ({ __el: a }),
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  }
  let captured = null
  globalThis.window = { __ModuleLoader__: { load: (def) => { captured = def } } }
  try {
    await import('../client.js')
    assert.ok(captured, 'client.js called __ModuleLoader__.load')
    const plugin = captured.factory((id) => { if (id === 'react') return reactStub; throw new Error(`stub require: ${id}`) })
    pure = plugin && plugin.__pure
    assert.ok(pure, 'client.js must expose __pure')
  } finally {
    delete globalThis.window
  }
})

test('写面 seam：ADMIN_WRITE_MODE=auto（0004 式样）+ adminWriteModeApi 三分支', async () => {
  assert.equal(pure.ADMIN_WRITE_MODE, 'auto')
  const wsPath = pure.SYNTH_WORKSPACES.workspaces[0].path
  const prevFetch = globalThis.fetch
  try {
    // ① live 成功：真实端点在（backend 票合入后）→ via=live
    globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => ({ ok: true, backupPath: '/roles/x.md.bak', effectiveAfterRestart: true }) })
    const r1 = await pure.adminWriteModeApi('/autowonder/agent?id=aw-pm', { method: 'PUT', body: { content: 'x', baseMtimeMs: 1 } })
    assert.equal(r1.via, 'live')
    assert.equal(r1.body.ok, true)
    // ② 404（路由不存在——backend 票合入前窗口，契约 §0）→ auto 回落合成 stub
    globalThis.fetch = async () => ({ status: 404, ok: false, json: async () => ({ error: 'not found' }) })
    const r2 = await pure.adminWriteModeApi(`/autowonder/workspace-config?workspace=${encodeURIComponent(wsPath)}`, { method: 'PUT', body: { concurrency: 4 } })
    assert.equal(r2.via, 'synthetic')
    assert.equal(r2.body.ok, true)
    // ③ 校验类 4xx 照实抛（骨架拒写 ERR_SKELETON_INVALID 不回落——backend 定稿错误码）
    globalThis.fetch = async () => ({ status: 409, ok: false, json: async () => ({ error: 'ERR_AGENT_CONFLICT: 冲突' }) })
    await assert.rejects(
      () => pure.adminWriteModeApi('/autowonder/agent?id=aw-pm', { method: 'PUT', body: { content: 'x', baseMtimeMs: 1 } }),
      /ERR_AGENT_CONFLICT/,
    )
    globalThis.fetch = async () => ({ status: 400, ok: false, json: async () => ({ error: 'ERR_SKELETON_INVALID: 五段结构不齐' }) })
    await assert.rejects(
      () => pure.adminWriteModeApi('/autowonder/agent?id=aw-pm', { method: 'PUT', body: { content: 'x' } }),
      /ERR_SKELETON_INVALID/,
    )
    // ④ fetch 网络异常照实抛（不吞不回落）
    globalThis.fetch = async () => { throw new TypeError('fetch failed') }
    await assert.rejects(() => pure.adminWriteModeApi('/autowonder/squads', { method: 'GET' }), /fetch failed/)
    // ⑤ GET 二期读面同 seam：404 → 合成读夹具（§3.4 resolved）
    globalThis.fetch = async () => ({ status: 404, ok: false, json: async () => ({ error: 'not found' }) })
    const r3 = await pure.adminWriteModeApi(`/autowonder/config/resolved?workspace=${encodeURIComponent(wsPath)}`, { method: 'GET' })
    assert.equal(r3.via, 'synthetic')
    // ② 已把 ws[0] 覆盖写成 4 → resolved 预览按当前夹具态（override??global 语义）
    const w0 = pure.SYNTH_WORKSPACES.workspaces.find((x) => x.path === wsPath)
    assert.deepEqual(r3.body.resolved, { concurrency: pure.resolvedConcurrency(pure.SYNTH_WORKSPACES.global.concurrency, w0.override) }) // backend 定稿：resolved={concurrency}
  } finally {
    globalThis.fetch = prevFetch
    pure.adminSynthReset()
  }
})

test('PUT /agent stub（§3.1 定稿）：成功体 + status 翻转落夹具 + 骨架拒写 ERR_SKELETON_INVALID + 形态拒写 ERR_AGENT_BAD_BODY（冲突流已裁剪）', () => {
  const a = pure.SYNTH_AGENTS.agents.find((x) => x.id === 'aw-pm')
  const file = pure.adminAgentBuildFile({ ...a, body: pure.adminSynthetic(`/autowonder/agent?id=aw-pm`).agent.body })
  assert.match(file, /^---\n[\s\S]+\n---\n/) // 带完整 frontmatter
  const next = pure.adminAgentWithStatus(file, 'disabled')
  assert.match(next, /^status: disabled$/m)
  // 成功：响应体 {ok, id, path, backupPath, effectiveAfterRestart:true}，status 翻转落合成夹具；
  // baseMtimeMs 兼容忽略（backend 冲突流裁剪——陈旧 mtime 不得再触发 409）
  const r1 = pure.adminWriteSynthetic(`/autowonder/agent?id=aw-pm`, { content: next, baseMtimeMs: Date.parse(a.mtime) - 99999 })
  assert.equal(r1.ok, true)
  assert.equal(r1.id, 'aw-pm')
  assert.match(r1.backupPath, /\.bak$/)
  assert.equal(r1.effectiveAfterRestart, true)
  assert.equal(pure.SYNTH_AGENTS.agents.find((x) => x.id === 'aw-pm').status, 'disabled')
  // 复写（同一陈旧 mtime）→ 照常成功（无冲突流）
  const r2 = pure.adminWriteSynthetic(`/autowonder/agent?id=aw-pm`, { content: next, baseMtimeMs: Date.parse(a.mtime) - 99999 })
  assert.equal(r2.ok, true)
  pure.adminSynthReset()
  // 骨架拒写：fm.id 与目标不一致 → ERR_SKELETON_INVALID（身份漂移拒写）
  const drifted = '---\nid: other-id\nname: x\ntitle: y\ndescription: z\nmodel: m\n---\n## role\nr\n## responsibilities\nr\n## style\nr\n## guardrails\nr\n## extraInstructions\nr'
  assert.throws(() => pure.adminWriteSynthetic(`/autowonder/agent?id=aw-pm`, { content: drifted }), /ERR_SKELETON_INVALID/)
  // 骨架拒写：五段标题缺失 → ERR_SKELETON_INVALID
  assert.throws(
    () => pure.adminWriteSynthetic(`/autowonder/agent?id=aw-pm`, { content: '---\nid: aw-pm\nname: x\ntitle: y\ndescription: z\nmodel: m\n---\n## role\n仅一段' }),
    /ERR_SKELETON_INVALID/,
  )
  // 形态拒写：content 缺失 → ERR_AGENT_BAD_BODY
  assert.throws(() => pure.adminWriteSynthetic(`/autowonder/agent?id=aw-pm`, {}), /ERR_AGENT_BAD_BODY/)
  assert.equal(pure.SYNTH_AGENTS.agents.find((x) => x.id === 'aw-pm').status, 'active') // 拒写零落夹具
  // 骨架校验镜像纯函数：缺键/缺段/超限逐项报
  const bad1 = pure.adminValidateAgentContent('## role\n正文')
  assert.equal(bad1.ok, false)
  assert.ok(bad1.errors.some((e) => e.code === 'frontmatter'))
  assert.ok(bad1.errors.some((e) => e.code === 'sections'))
  // 骨架镜像：fm.id 与 expectedId 不一致 → 报错（backend ERR_SKELETON_INVALID 同语义）
  const okFile = '---\nid: aw-pm\nname: x\ntitle: y\ndescription: z\nmodel: m\n---\n## role\nr\n## responsibilities\nr\n## style\nr\n## guardrails\nr\n## extraInstructions\nr'
  const mismatch = pure.adminValidateAgentContent(okFile, 'aw-reviewer')
  assert.equal(mismatch.ok, false)
  assert.ok(mismatch.errors.some((e) => e.msg.includes('不一致')))
  assert.equal(pure.adminValidateAgentContent(okFile, 'aw-pm').ok, true)
  const big = '---\nname: x\ntitle: y\ndescription: z\nmodel: m\n---\n' + ['## role', '## responsibilities', '## style', '## guardrails', '## extraInstructions'].join('\n') + '\n' + 'x'.repeat(5200)
  const bad2 = pure.adminValidateAgentContent(big)
  assert.ok(bad2.errors.some((e) => e.code === 'size')) // ≤5KB 红线（契约 §0 overLimit）
  pure.adminSynthReset()
})

test('PUT /squad stub（§3.2 定稿）：内置只读 + id 非法 ERR_SQUAD_BAD_ID + yaml 拒写 ERR_YAML_INVALID + 文件源写成功落 steps/roles', () => {
  // id 非法 → ERR_SQUAD_BAD_ID；content 缺失 → ERR_BAD_PARAMS
  assert.throws(() => pure.adminWriteSynthetic(`/autowonder/squad?id=Bad_ID`, { content: 'steps: []' }), /ERR_SQUAD_BAD_ID/)
  assert.throws(() => pure.adminWriteSynthetic(`/autowonder/squad?id=quickfix`, {}), /ERR_BAD_PARAMS/)
  // 内置 → ERR_SQUAD_BUILTIN_READONLY（契约 §3.2）
  assert.throws(
    () => pure.adminWriteSynthetic(`/autowonder/squad?id=solo`, { content: 'steps: []', baseMtimeMs: null }),
    /ERR_SQUAD_BUILTIN_READONLY/,
  )
  // 文件源：E4 无 mtime/yaml 读面（契约缺口 D-n）→ baseMtimeMs=null 跳过冲突检测
  const draft = pure.adminSquadYamlDraft(pure.SYNTH_SQUADS.squads.find((x) => x.id === 'quickfix'))
  assert.match(draft, /^steps:/m)
  assert.match(draft, /^roles:/m)
  const edited = draft.replace(/^roles:(?:\n {2}- .*)*$/m, 'roles:\n  - dev\n  - qa')
  const r = pure.adminWriteSynthetic(`/autowonder/squad?id=quickfix`, { content: edited })
  assert.equal(r.ok, true)
  assert.equal(r.id, 'quickfix')
  assert.match(r.file, /^squads\/quickfix\.ya?ml$/)
  assert.equal(r.effectiveAfterRestart, true)
  assert.match(r.backupPath, /squads\/quickfix\.yaml\.bak$/)
  const sq = pure.SYNTH_SQUADS.squads.find((x) => x.id === 'quickfix')
  assert.deepEqual(sq.roles, ['dev', 'qa'])
  // yaml 拒写：缺 steps 键 → ERR_YAML_INVALID（校验在前+原子写=零副作用回滚语义）
  assert.throws(
    () => pure.adminWriteSynthetic(`/autowonder/squad?id=quickfix`, { content: 'roles:\n  - dev' }),
    /ERR_YAML_INVALID/,
  )
  assert.ok(!pure.adminSquadPreflight('roles:\n  - dev').ok)
  assert.ok(pure.adminSquadPreflight(draft).ok)
  pure.adminSynthReset()
})

test('PUT /workspace-config stub（§3.3）：1..99 严格 + 覆盖落夹具；GET 读夹具字段（§3.3/§3.4）', () => {
  const wsPath = pure.SYNTH_WORKSPACES.workspaces[0].path
  // 缺 concurrency → ERR_BAD_PARAMS（必缺参）；非法：0/100/小数/非整数 → ERR_CONFIG_BAD_CONCURRENCY
  assert.throws(
    () => pure.adminWriteSynthetic(`/autowonder/workspace-config?workspace=${encodeURIComponent(wsPath)}`, {}),
    /ERR_BAD_PARAMS/,
  )
  for (const c of [0, 100, 3.5, 'x']) {
    assert.throws(
      () => pure.adminWriteSynthetic(`/autowonder/workspace-config?workspace=${encodeURIComponent(wsPath)}`, { concurrency: c }),
      /ERR_CONFIG_BAD_CONCURRENCY/,
    )
  }
  // 合法：覆盖落夹具（生效值联动）
  const r = pure.adminWriteSynthetic(`/autowonder/workspace-config?workspace=${encodeURIComponent(wsPath)}`, { concurrency: 4 })
  assert.equal(r.ok, true)
  assert.equal(r.effectiveAfterRestart, false) // 配置类即时生效（契约 §3 尾注）
  const w = pure.SYNTH_WORKSPACES.workspaces.find((x) => x.path === wsPath)
  assert.deepEqual(w.override, { concurrency: 4 })
  assert.equal(w.effectiveConcurrency, 4)
  // GET /workspace-config（§3.3）：{workspace, file, fileMissing, override}
  const g1 = pure.adminSynthetic(`/autowonder/workspace-config?workspace=${encodeURIComponent(wsPath)}`)
  for (const f of ['workspace', 'file', 'fileMissing', 'override']) assert.ok(f in g1, `§3.3 field ${f}`)
  assert.deepEqual(g1.override, { concurrency: 4 })
  assert.match(g1.file, /autowonder\.workspace\.json$/)
  // GET /config/resolved（§3.4 backend 定稿形态）：global/override=读链块 + resolved={concurrency}
  const g2 = pure.adminSynthetic(`/autowonder/config/resolved?workspace=${encodeURIComponent(wsPath)}`)
  for (const f of ['global', 'override', 'resolved']) assert.ok(f in g2, `§3.4 field ${f}`)
  assert.equal(g2.global.concurrency, pure.SYNTH_WORKSPACES.global.concurrency)
  assert.deepEqual(g2.override.override, { concurrency: 4 })
  assert.deepEqual(g2.resolved, { concurrency: 4 })
  assert.equal(pure.resolvedValueOf(g2), 4) // 生效层解析（前端 override??global 本地推导同值）
  assert.deepEqual(pure.payloadOverrideOf(g2), { concurrency: 4 })
  // 容错：resolved 数值旧形 / override {concurrency} 旧形
  assert.equal(pure.resolvedValueOf({ resolved: 6 }), 6)
  assert.deepEqual(pure.payloadOverrideOf({ override: { concurrency: 3 } }), { concurrency: 3 })
  assert.equal(pure.resolvedGlobalOf({ global: { concurrency: 6 }, override: null, resolved: 6 }), 6)
  // workspace 不存在 → ERR_WORKSPACE_MISSING（契约 §0）
  assert.throws(() => pure.adminSynthetic('/autowonder/config/resolved?workspace=/no/such/ws'), /ERR_WORKSPACE_MISSING/)
  // resolvedGlobalOf：§3.4 global 数值/对象双形兼容（契约未详设形态，D-n——前端容错解析）
  assert.equal(pure.resolvedGlobalOf({ global: 5, override: null, resolved: 5 }), 5)
  assert.equal(pure.resolvedGlobalOf({ global: { concurrency: 6 }, override: null, resolved: 6 }), 6)
  assert.equal(pure.resolvedGlobalOf({}), null)
  pure.adminSynthReset()
})

test('五段表单化纯函数：split/join 五段编辑零丢失（skills/delegationTargets 原样保留）+ diff 三色', () => {
  const detail = pure.adminSynthetic(`/autowonder/agent?id=aw-pm`).agent
  const file = pure.adminAgentBuildFile(detail)
  const split = pure.adminSplitAgentBody(file)
  assert.ok(split.fm.startsWith('---'))
  const anchors = split.sections.map((s) => s.anchor)
  assert.deepEqual(anchors.slice(0, 5), ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions'])
  assert.ok(anchors.includes('skills') && anchors.includes('delegationTargets')) // 其余段在场
  // 编辑五段之一 + join → 其余段原样（零丢失）
  split.sections.find((s) => s.anchor === 'role').text = '编辑后的 role 正文'
  const joined = pure.adminJoinAgentBody(split)
  assert.match(joined, /编辑后的 role 正文/)
  assert.match(joined, /## skills/) // 保留段不丢
  assert.match(joined, /## delegationTargets/)
  assert.equal(pure.adminValidateAgentContent(joined).ok, true) // join 产物仍过骨架校验
  // diff 三色
  const d = pure.adminDiffLines(file, joined)
  assert.ok(d.some((x) => x.t === '-' && x.s.includes('把需求原话澄清为可执行 Spec'))) // 旧 role 正文行
  assert.ok(d.some((x) => x.t === '+' && x.s === '编辑后的 role 正文'))
  assert.ok(d.every((x) => ['=', '+', '-'].includes(x.t)))
})

test('adminSynthReset：写后恢复原始夹具（synthetic=live 等值 / override 复位 / status 复位）', () => {
  const wsPath = pure.SYNTH_WORKSPACES.workspaces[0].path
  pure.adminWriteSynthetic(`/autowonder/workspace-config?workspace=${encodeURIComponent(wsPath)}`, { concurrency: 9 })
  pure.adminWriteSynthetic(`/autowonder/agent?id=aw-pm`, { content: pure.adminAgentWithStatus(pure.adminAgentBuildFile({ ...pure.SYNTH_AGENTS.agents.find((x) => x.id === 'aw-pm'), body: pure.adminSynthetic(`/autowonder/agent?id=aw-pm`).agent.body }), 'disabled'), baseMtimeMs: Date.parse(pure.SYNTH_MTIME) })
  pure.adminSynthReset()
  assert.equal(pure.SYNTH_WORKSPACES.workspaces.find((x) => x.path === wsPath).override, null)
  assert.equal(pure.SYNTH_AGENTS.agents.find((x) => x.id === 'aw-pm').status, 'active')
})
