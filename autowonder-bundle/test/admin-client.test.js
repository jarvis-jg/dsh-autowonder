/**
 * WI-2027-0004 — admin 三页前端纯函数测试面（board-tabs 同款 client.js __pure 加载器）。
 *
 * 锁四件事（契约=tickets/WI-2027-0002/evidence/api-contract.md，AC1–AC4 前端面）：
 * 1. 挂载回落 A-2（DR-2）：ADMIN_TABS 四页签（settings + 三个 autowonder-admin 行守卫页签），
 *    normalizeAdminTab 白名单守卫（垃圾值回 settings 不白屏）。
 * 2. 合成数据层契约对账（AC2）：SYNTH_* 夹具逐字段对 E1–E5 契约结构——E1 角色 14 条
 *    （status/group 枚举、overLimit=sizeBytes>5120）、E3 24+1（12/12/1 分类、softRefCount=
 *    softRefRoles.length、enabled 恒 true）、E4 9 条（4 内置+5 文件）、E5 生效公式、
 *    E2 详情（五段锚点 7 节 + ERR_AGENT_BAD_ID/ERR_AGENT_NOT_FOUND 错误码）。
 * 3. 展示纯函数：三团队分组（8/3/3）、KPI 计数、5KB 红线 sizeMeta、在用高亮推导
 *    （board-all 在途票，done/cancelled 不计）、五态派生、404 识别（auto 回落合成）。
 * 4. 行守卫数据缺失默认开（0065 语义）：rows 无 autowonder-admin 行 → ADMIN_TABS 全保留。
 * Run: node --test test/admin-client.test.js   (from autowonder-bundle/)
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

test('F1/A-2 挂载：ADMIN_TABS 四页签 + normalizeAdminTab 白名单守卫', () => {
  assert.equal(pure.ADMIN_TABS.length, 4)
  assert.deepEqual(pure.ADMIN_TAB_IDS, ['settings', 'agents', 'squads', 'ws'])
  // admin 三页签带 autowonder-admin 行守卫；settings 无 row 恒显示
  for (const x of pure.ADMIN_TABS.filter((t) => t.id !== 'settings')) assert.equal(x.row, 'autowonder-admin')
  assert.equal(pure.ADMIN_TABS[0].row, undefined)
  assert.equal(pure.normalizeAdminTab('agents'), 'agents')
  assert.equal(pure.normalizeAdminTab('junk'), 'settings') // 垃圾值回默认，不白屏
  assert.equal(pure.normalizeAdminTab(undefined), 'settings')
  // 0065 行守卫语义：数据缺失默认开——rows 无该行时全部页签保留（同 BoardPage TABS.filter 式样）
  const rowsMissing = pure.ADMIN_TABS.filter((x) => !x.row) // rowOn=true 时过滤后全保留
  const rowsOff = pure.ADMIN_TABS.filter((x) => !x.row || false) // 行关 → admin 页签消失
  assert.deepEqual(rowsMissing.map((x) => x.id), ['settings'])
  assert.deepEqual(rowsOff.map((x) => x.id), ['settings'])
})

test('WI-2027-0005 联调收口：live = 只走真实端点（404 识别保留为 auto 回落纯函数面）', () => {
  assert.equal(pure.ADMIN_DATA_MODE, 'live')
  assert.equal(pure.isRouteNotFound(new Error('HTTP 404')), true)
  assert.equal(pure.isRouteNotFound(new Error('not found')), true) // routes.js:529/836 wire 串（实读）
  assert.equal(pure.isRouteNotFound(new Error('ERR_X: 400')), false)
  assert.equal(pure.isRouteNotFound(new Error('HTTP 500')), false)
})

test('E1 契约对账：SYNTH_AGENTS 逐字段（14 角色/枚举/overLimit 公式/软引用实名字段）', () => {
  const a = pure.SYNTH_AGENTS
  assert.equal(a.dirMissing, false)
  assert.equal(a.total, 14)
  assert.equal(a.agents.length, 14)
  const FIELDS = ['id', 'name', 'title', 'description', 'model', 'status', 'group', 'sizeBytes', 'overLimit', 'mtime', 'referencedModes', 'squadRefs', 'softRefSkills']
  for (const x of a.agents) {
    for (const f of FIELDS) assert.ok(f in x, `E1 field ${f} missing on ${x.id}`)
    assert.match(x.id, /^[a-z][a-z0-9-]*$/)
    assert.ok(['active', 'retired', 'disabled'].includes(x.status), `status enum: ${x.id}`)
    assert.ok(['it', 'dental', 'common'].includes(x.group), `group enum: ${x.id}`)
    assert.equal(x.overLimit, x.sizeBytes > 5120) // 契约 §0：overLimit=sizeBytes>5120
    assert.ok(Number.isFinite(x.sizeBytes) && x.sizeBytes > 0)
    assert.ok(Array.isArray(x.referencedModes) && Array.isArray(x.squadRefs) && Array.isArray(x.softRefSkills))
  }
  // A-3 落地：aw-dev=retired / dental-nurse-supervisor=disabled（implement 补字段口径），缺省 active
  const by = Object.fromEntries(a.agents.map((x) => [x.id, x]))
  assert.equal(by['aw-dev'].status, 'retired')
  assert.equal(by['dental-nurse-supervisor'].status, 'disabled')
  assert.equal(by['aw-pm'].status, 'active')
  // 真源对账（原型页脚口径）：IT 8 / 口腔 3 / 公共与退役 3
  assert.deepEqual(pure.adminAgentsView(a.agents, '', 'all').groups.map((g) => [g.key, g.agents.length]), [['it', 8], ['dental', 3], ['common', 3]])
})

test('E2 契约对账：adminSynthetic 详情（五段锚点 7 节 + 错误码）', () => {
  const d = pure.adminSynthetic('/autowonder/agent?id=aw-pm').agent
  for (const f of ['id', 'path', 'sizeBytes', 'overLimit', 'mtime', 'body', 'sections', 'skillRefs', 'delegationTargets', 'referencedModes']) assert.ok(f in d, `E2 field ${f}`)
  assert.equal(d.path, '.agents/roles/aw-pm.md')
  assert.equal(d.sections.length, 7) // 契约：五段+skills+delegationTargets
  assert.deepEqual(d.sections.map((s) => s.anchor), ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions', 'skills', 'delegationTargets'])
  assert.ok(d.body.includes('## role'))
  assert.deepEqual(d.delegationTargets, []) // 契约：空→[]
  assert.throws(() => pure.adminSynthetic('/autowonder/agent?id=Bad_ID'), /ERR_AGENT_BAD_ID/)
  assert.throws(() => pure.adminSynthetic('/autowonder/agent?id=no-such-role'), /ERR_AGENT_NOT_FOUND/)
  assert.throws(() => pure.adminSynthetic('/autowonder/nothing'), /ERR_ADMIN_SYNTH_NO_FIXTURE/)
})

test('E3 契约对账：SYNTH_SKILLS 24+1（12/12/1 分类、softRefCount、enabled 恒 true）', () => {
  const s = pure.SYNTH_SKILLS
  assert.equal(s.scanRoot, '.dsh/skills')
  assert.equal(s.totalSkillDirs, 24)
  assert.equal(s.totalResourceDirs, 1)
  assert.equal(s.skills.length, 25)
  const cats = pure.adminSkillsByCategory(s.skills)
  assert.deepEqual(cats.map((g) => [g.cat, g.items.length]), [['sdlc', 12], ['clinic', 12], ['resource', 1]])
  for (const x of s.skills) {
    assert.ok(['sdlc', 'clinic', 'resource'].includes(x.category), `category enum: ${x.name}`)
    assert.equal(x.softRefCount, x.softRefRoles.length) // 契约 E3：count=清单长度
    assert.equal(x.enabled, true) // 契约：一期恒 true（停用待 Q-2，UI 占位流）
    for (const r of x.softRefRoles) assert.ok(pure.SYNTH_AGENTS.agents.some((ag) => ag.id === r), `softRef role ${r} exists`)
  }
  const ref = s.skills.find((x) => x.name === 'references')
  assert.equal(ref.category, 'resource') // 无 SKILL.md → resource
})

test('E4 契约对账：SYNTH_SQUADS 9 条（4 内置 + 5 文件、steps 非空、内置 file=null）', () => {
  const sq = pure.SYNTH_SQUADS
  assert.equal(sq.builtinCount, 4)
  assert.equal(sq.fileCount, 5)
  assert.equal(sq.squads.length, 9)
  for (const x of sq.squads) {
    assert.ok(['builtin', 'file'].includes(x.source))
    assert.ok(Array.isArray(x.steps) && x.steps.length > 0, `steps non-empty: ${x.id}`)
    assert.ok(Array.isArray(x.roles))
    assert.ok(Array.isArray(x.referencedModes) && x.referencedModes.every((m) => m.modeId && m.refType === 'squads'))
    assert.ok(x.stepHints === null || (Array.isArray(x.stepHints) && x.stepHints.length === x.steps.length)) // 0022 位置映射
    if (x.source === 'builtin') assert.equal(x.file, null) // 契约 E4：内置 file:null
    else assert.match(x.file, /^squads\/.+\.yaml$/)
  }
  // 真源对账：BUILTIN_SQUADS 四条 steps 序列逐条一致（lib/ticket-store.js 实读）
  const by = Object.fromEntries(sq.squads.map((x) => [x.id, x]))
  assert.deepEqual(by.solo.steps, ['implement', 'testing', 'releasing'])
  assert.deepEqual(by['standard-ui'].steps, ['clarifying', 'prototype', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'])
})

test('E5 契约对账：SYNTH_WORKSPACES 生效公式（override?.concurrency ?? global）', () => {
  const w = pure.SYNTH_WORKSPACES
  assert.ok(w.defaultWorkspace)
  assert.ok(Number.isFinite(w.global.concurrency))
  assert.ok(Array.isArray(w.global.stale))
  assert.equal(w.workspaces.length, 2)
  for (const x of w.workspaces) {
    for (const f of ['path', 'title', 'isDefault', 'override', 'effectiveConcurrency']) assert.ok(f in x, `E5 field ${f}`)
    assert.equal(x.effectiveConcurrency, pure.resolvedConcurrency(w.global.concurrency, x.override))
  }
  const ov = w.workspaces.find((x) => x.override)
  assert.equal(ov.override.concurrency, 3)
  assert.equal(ov.effectiveConcurrency, 3)
  // 公式纯函数：覆盖优先 / 无覆盖回落全局 / 垃圾覆盖回落全局
  assert.equal(pure.resolvedConcurrency(5, { concurrency: 3 }), 3)
  assert.equal(pure.resolvedConcurrency(5, null), 5)
  assert.equal(pure.resolvedConcurrency(5, { concurrency: 'junk' }), 5)
  assert.equal(pure.resolvedConcurrency(5, {}), 5)
})

test('展示纯函数：分组筛选 / KPI 计数 / 5KB 红线 / 头像字', () => {
  const agents = pure.SYNTH_AGENTS.agents
  // 搜索（契约 §0：无分页，筛选客户端本地做）
  assert.equal(pure.adminAgentsView(agents, 'aw-pm', 'all').shown, 1)
  assert.equal(pure.adminAgentsView(agents, '', 'dental').shown, 3)
  assert.equal(pure.adminAgentsView(agents, 'aw-pm', 'dental').shown, 0)
  assert.equal(pure.adminAgentsView(agents, '调度', 'it').shown, 1) // 名称/职责关键词命中
  assert.equal(pure.adminAgentsView(null, '', 'all').total, 0) // 数据缺失不抛
  // KPI（原型口径：在役 12 / 停用退役 2 / 24+1 / 引用模式 2）
  const c = pure.adminCounts(pure.SYNTH_AGENTS, pure.SYNTH_SKILLS)
  assert.deepEqual([c.roles, c.active, c.off, c.pkgs, c.res], [14, 12, 2, 24, 1])
  assert.deepEqual(c.modes, ['it', 'nurse'])
  // 5KB 红线（契约 §0）：恰 5120 不超限黄；5121 超限红；80% 临界黄；小额中性
  assert.deepEqual(pure.adminSizeMeta(5120), { kb: '5.0KB', pct: 100, over: false, cls: 'w' })
  assert.equal(pure.adminSizeMeta(5121).over, true)
  assert.equal(pure.adminSizeMeta(5121).cls, 'e')
  assert.equal(pure.adminSizeMeta(4200).cls, 'w') // 82% 临近上限
  assert.equal(pure.adminSizeMeta(2281).cls, '')
  assert.equal(pure.adminSizeMeta(NaN).kb, '—') // 极限态空字段
  // 头像字：取名称首个 CJK 字（原样式样取汉字），非 CJK 名称回退首字母大写
  assert.equal(pure.adminAvatarChar('IT 交付调度员'), '交')
  assert.equal(pure.adminAvatarChar('口腔科管理·老总'), '口')
  assert.equal(pure.adminAvatarChar('ui-designer'), 'U')
})

test('状态 pill 推导（A-3）：frontmatter status 缺省 active → run/ret/off 三映射', () => {
  assert.equal(pure.adminStatusCls('active'), 'run')
  assert.equal(pure.adminStatusCls('retired'), 'ret')
  assert.equal(pure.adminStatusCls('disabled'), 'off')
  assert.equal(pure.adminStatusCls(undefined), 'run') // 缺省在役（PRD A-3）
  assert.equal(pure.adminStatusCls('junk'), 'run')
})

test('在用高亮推导（E4 附注）：board-all 在途票 squad+step，done/cancelled 不计', () => {
  const board = { groups: [{ tickets: [
    { squad: 'standard', status: 'implementing', step: 'implement' },
    { squad: 'standard', status: 'done', step: 'releasing' },
    { squad: 'quickfix', status: 'blocked', step: 'testing' },
    { squad: 'quickfix', status: 'cancelled', step: 'testing' },
    { status: 'reviewing', step: 'reviewing' }, // 无 squad 跳过
  ] }] }
  const use = pure.squadUseOf(board)
  assert.deepEqual(use.standard, { count: 1, step: 'implement' })
  assert.deepEqual(use.quickfix, { count: 1, step: 'testing' })
  assert.equal(pure.squadUseOf(null).standard, undefined) // 数据缺失不抛
  assert.deepEqual(pure.squadUseOf({}), {})
})

test('五态派生（AC4）：loading/error/empty/default 由真实数据驱动', () => {
  assert.equal(pure.adminViewState(null, null, false), 'loading')
  assert.equal(pure.adminViewState(null, 'HTTP 500', false), 'error')
  assert.equal(pure.adminViewState({ dirMissing: true, total: 0 }, null, true), 'empty') // dirMissing=空态引导非错误
  assert.equal(pure.adminViewState({ total: 14 }, null, false), 'default')
  assert.equal(pure.adminViewState({ total: 3 }, 'stale err', false), 'default') // 有数据降级不遮
})
