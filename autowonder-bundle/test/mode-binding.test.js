/**
 * WI-2026-0110 — 项目按模式绑定（projects.json 数据模型升级 + 一次性迁移）。
 *
 * 契约（evidence/design-notes.md §4）：
 * - 数据模型：项目增加 modeIds: []（数组多绑；字符串数组、MODE_ID_RE、去重）；
 * - 一次性迁移（读触发）：任一项目缺 modeIds 字段 → withLock 内备份 projects.json.bak → 迁移写回：
 *   唯一项目 → 绑 'it'（IT 交付模式，真实 modes.json 实读 id=it）；多项目 → 全部 []（不猜归属）；
 *   字段全在 → 零写（幂等）；旧文件字节级保留 + .bak 备份；
 * - GET /projects 响应加 modes:[{id,name,enabled}]（modes.json 数组序 = 面板组序，DR③）；
 * - DR②：modeIds 引用不存在/停用模式 → POST 响应 warnings（非阻塞 200）；
 * - saveProject 保留 modeIds（编辑不丢绑定）。
 * Run: node --test test/mode-binding.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { listProjects, validateProject, saveProject } from '../lib/project-store.js'
import { handle } from '../lib/routes.js'

const mkWs = () => mkdtemp(join(tmpdir(), 'aw-modebind-'))
const PROJECTS_FILE = 'projects.json'

const baseProject = { id: 'autowonder', name: 'AutoWonder 平台', repo: 'https://example.com/aw/modebind-fixture.git', prodBranch: 'main',
  preview: { port: 0, install: '', build: '', test: '', start: '', health: '' } }

/* ── 一次性迁移（读触发）── */

test('modeIds 迁移: 旧数据（缺字段）唯一项目 → 绑 IT 交付模式 it + .bak 备份 + 旧内容字节级保留 + 幂等', async () => {
  const ws = await mkWs()
  try {
    const old = [baseProject]
    const oldRaw = `${JSON.stringify(old, null, 2)}\n`
    await writeFile(join(ws, PROJECTS_FILE), oldRaw)
    const out = await listProjects(ws)
    assert.deepEqual(out[0].modeIds, ['it'], '唯一项目迁移绑到 IT 交付模式（真实 modes.json id=it）')
    assert.ok(await readFile(join(ws, `${PROJECTS_FILE}.bak`), 'utf8') === oldRaw, '.bak 备份在场且=旧内容')
    // 幂等：字段全在 → 零写（字节不变）
    const after = await readFile(join(ws, PROJECTS_FILE), 'utf8')
    await listProjects(ws)
    assert.equal(await readFile(join(ws, PROJECTS_FILE), 'utf8'), after, '第二次读零写（幂等）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('modeIds 迁移: .bak 备份失败（同路径被目录占位 EISDIR）→ 异常传播停机，projects.json 字节不变（0114 ③=0110 R-1：备份失败即停=行为）', async () => {
  const ws = await mkWs()
  try {
    const oldRaw = `${JSON.stringify([baseProject], null, 2)}\n`
    await writeFile(join(ws, PROJECTS_FILE), oldRaw)
    // EISDIR 注入：同路径 .bak 被目录占位 → 仅备份这一步必然失败，后续 atomicWrite 不受影响，
    // 是区分「备份吞错后继续写」与「备份传播即停」的判别点（吞错版会静默迁移成功 → 本测红）。
    await mkdir(join(ws, `${PROJECTS_FILE}.bak`), { recursive: true })
    await assert.rejects(
      listProjects(ws),
      (e) => e && (e.code === 'EISDIR' || /\.bak/.test(String(e.path || e.message || e))),
      '备份失败必须向上传播（0110 R-1：注释「备份失败即停：绝不无备份改写」必须等于行为）'
    )
    assert.equal(await readFile(join(ws, PROJECTS_FILE), 'utf8'), oldRaw, '停机后 projects.json 字节不变（绝不无备份改写）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('modeIds 迁移: 旧数据多项目 → 全部 modeIds: []（不猜归属，进未分组区）', async () => {
  const ws = await mkWs()
  try {
    const p2 = { ...baseProject, id: 'second', name: '第二项目' }
    await writeFile(join(ws, PROJECTS_FILE), `${JSON.stringify([baseProject, p2], null, 2)}\n`)
    const out = await listProjects(ws)
    assert.equal(out.length, 2)
    assert.deepEqual(out.map((p) => p.modeIds), [[], []], '多项目不猜归属')
    assert.ok(await readFile(join(ws, `${PROJECTS_FILE}.bak`), 'utf8'), '.bak 备份在场')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('modeIds 迁移: 已有 modeIds 字段 → 零写（字节级不变）', async () => {
  const ws = await mkWs()
  try {
    const already = [{ ...baseProject, modeIds: ['it'] }]
    const raw = `${JSON.stringify(already, null, 2)}\n`
    await writeFile(join(ws, PROJECTS_FILE), raw)
    const out = await listProjects(ws)
    assert.deepEqual(out[0].modeIds, ['it'])
    assert.equal(await readFile(join(ws, PROJECTS_FILE), 'utf8'), raw, '零写')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('modeIds 迁移: 空 projects.json（无项目）→ 零写', async () => {
  const ws = await mkWs()
  try {
    const raw = '[]\n'
    await writeFile(join(ws, PROJECTS_FILE), raw)
    const out = await listProjects(ws)
    assert.deepEqual(out, [])
    assert.equal(await readFile(join(ws, PROJECTS_FILE), 'utf8'), raw, '零写')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── 数据模型校验 ── */

test('validateProject: modeIds 合法数组原样保留；结构非法（非数组/非字符串/坏 id/重复）→ ERR_BAD_MODE_IDS', async () => {
  const ws = await mkWs()
  try {
    const okP = await validateProject(ws, { ...baseProject, modeIds: ['it', 'clinic-mode'] })
    assert.deepEqual(okP.modeIds, ['it', 'clinic-mode'], '合法多绑原样')
    await assert.rejects(() => validateProject(ws, { ...baseProject, modeIds: 'it' }), /ERR_BAD_MODE_IDS/, '非数组')
    await assert.rejects(() => validateProject(ws, { ...baseProject, modeIds: [42] }), /ERR_BAD_MODE_IDS/, '非字符串元素')
    await assert.rejects(() => validateProject(ws, { ...baseProject, modeIds: ['Bad_ID'] }), /ERR_BAD_MODE_IDS/, '坏 id 形（MODE_ID_RE）')
    await assert.rejects(() => validateProject(ws, { ...baseProject, modeIds: ['it', 'it'] }), /ERR_BAD_MODE_IDS/, '重复绑定去重拒绝（入口严格）')
    const none = await validateProject(ws, baseProject)
    assert.deepEqual(none.modeIds, [], '缺省=空数组（新项目不落悬空字段）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('saveProject: modeIds 往返保留（编辑不丢绑定）', async () => {
  const ws = await mkWs()
  try {
    const p = await validateProject(ws, { ...baseProject, modeIds: ['it'] })
    await saveProject(ws, p)
    const out = await listProjects(ws)
    assert.deepEqual(out[0].modeIds, ['it'])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── 路由面（modes 元数据 + DR② 警告）── */

const MODES = [{ id: 'it', name: 'IT 交付模式', enabled: true }, { id: 'clinic-mode', name: '口腔科模式', enabled: false }]

const mkHandleDeps = (ws) => ({
  resolveWorkspace: (x) => x,
  listProjects: (w) => listProjects(w),
  saveProject: (w, p) => saveProject(w, p),
  loadModes: async () => MODES,
})

test('GET /projects 响应: 附 modes 元数据（modes.json 数组序=组序，DR③）', async () => {
  const ws = await mkWs()
  try {
    await writeFile(join(ws, PROJECTS_FILE), `${JSON.stringify([{ ...baseProject, modeIds: ['it'] }], null, 2)}\n`)
    const out = await handle({ method: 'GET', path: '/projects', query: new URLSearchParams({ workspace: ws }) }, mkHandleDeps(ws))
    assert.equal(out.code, 200)
    assert.deepEqual(out.body.modes, [{ id: 'it', name: 'IT 交付模式', enabled: true }, { id: 'clinic-mode', name: '口腔科模式', enabled: false }], '数组序透传')
    assert.deepEqual(out.body.projects[0].modeIds, ['it'])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('DR② POST /projects: modeIds 引用不存在/停用模式 → 200 + warnings 点名（不阻塞不丢数据）', async () => {
  const ws = await mkWs()
  try {
    const out = await handle({ method: 'POST', path: '/projects', body: { workspace: ws, project: { ...baseProject, modeIds: ['it', 'ghost-mode', 'clinic-mode'] } } }, mkHandleDeps(ws))
    assert.equal(out.code, 200)
    const warnings = out.body.warnings || []
    assert.ok(warnings.some((w) => w.includes('ghost-mode')), '未知模式 id 点名警告')
    assert.ok(warnings.some((w) => w.includes('clinic-mode') && w.includes('停用')), '停用模式点名警告')
    assert.ok(!warnings.some((w) => w.includes("it'") || w === 'it'), '在场且启用的绑定不警告')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
