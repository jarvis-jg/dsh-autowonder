/**
 * Unit tests for the pure HTTP route handlers (lib/routes.js).
 * Run: node --test test/*.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

import { handle, handleSafe, defaultDeps } from '../lib/routes.js'
import * as store from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

// WI-2026-0017: self-built git fixture replaces the gitignored external demo repo.
let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })
const q = (obj) => new URLSearchParams(obj)

/** Real store, isolated workspace; `listWorkspaces` seeded with the temp dir. */
async function world() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-routes-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n')
  const deps = {
    ...defaultDeps(null),
    listWorkspaces: () => [{ path: ws, title: 'ws' }, { path: join(ws, 'missing'), title: 'gone' }],
  }
  return { ws, deps, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

test('POST /ticket: auto-numbers when id omitted; rejects missing workspace/title/squad/repo', async () => {
  const { ws, deps, cleanup } = await world()
  // WI-2026-0135 基线修复（与本票功能面无关，随票披露）：auto-numbering 的年份源 =
  // lib/ticket-store.js nextTicketId 的 new Date().getFullYear()——日历年滚动 2026→2027 后
  // 硬编码 WI-2026-* 即假红（base 提交 3ec364f 实跑即红）。断言年份跟随同一实现来源推导。
  const YEAR = String(new Date().getFullYear())
  try {
    const ok = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't', squad: 'quickfix', repo: REPO, size: 'S', body: 'b' } }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.action, 'created')
    assert.equal(ok.body.id, `WI-${YEAR}-0001`, 'id auto-numbered')
    assert.deepEqual(ok.body.squad.steps, ['implement', 'testing', 'releasing'])
    assert.ok(existsSync(join(ws, 'tickets', `WI-${YEAR}-0001`, 'TICKET.md')))

    // Second auto-id continues the series.
    const ok2 = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't2', squad: 'quickfix', repo: REPO } }, deps)
    assert.equal(ok2.body.id, `WI-${YEAR}-0002`)

    // Each missing required field → 400 naming it.
    for (const drop of ['workspace', 'title', 'squad', 'repo']) {
      const b = { workspace: ws, title: 't', squad: 'quickfix', repo: REPO }
      delete b[drop]
      const bad = await handle({ method: 'POST', path: '/ticket', body: b }, deps)
      assert.equal(bad.code, 400)
      assert.match(bad.body.error, new RegExp(drop))
    }
    // Empty body (what the client sends if form state is lost) → 400, not a crash.
    const empty = await handle({ method: 'POST', path: '/ticket', body: {} }, deps)
    assert.equal(empty.code, 400)
    // Store errors (unknown squad) surface through handleSafe as 400 with the message.
    const unknown = await handleSafe({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't', squad: 'nope', repo: REPO } }, deps)
    assert.equal(unknown.code, 400)
    assert.match(unknown.body.error, /未知模式/)
  } finally { await cleanup() }
})

test('POST /assumption: validates, resolves, and opens a follow-up ticket on reject', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    await store.handoff(ws, { id: 'WI-2026-0001', role: 'dev', step: 'implement', verdict: 'DONE', assumptions: ['x', 'y'] })

    for (const drop of ['workspace', 'id', 'n']) {
      const b = { workspace: ws, id: 'WI-2026-0001', n: 1, decision: 'accept' }
      delete b[drop]
      const bad = await handle({ method: 'POST', path: '/assumption', body: b }, deps)
      assert.equal(bad.code, 400)
    }
    const acc = await handle({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2026-0001', n: 1, decision: 'accept', note: 'ok' } }, deps)
    assert.equal(acc.code, 200); assert.equal(acc.body.decision, 'accept'); assert.equal(acc.body.openAssumptions, 1)

    const rej = await handle({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2026-0001', n: 2, decision: 'reject', note: 'why', newTitle: 'follow' } }, deps)
    assert.equal(rej.code, 200); assert.equal(rej.body.decision, 'reject')
    assert.equal(rej.body.followUp.id, 'WI-2026-0002')
    assert.equal(JSON.stringify(rej.body).includes('undefined'), false, 'response is lossless JSON')

    // Double close → store error → 400 via handleSafe.
    const again = await handleSafe({ method: 'POST', path: '/assumption', body: { workspace: ws, id: 'WI-2026-0001', n: 1, decision: 'accept' } }, deps)
    assert.equal(again.code, 400); assert.match(again.body.error, /closed/)
  } finally { await cleanup() }
})

test('GET /board-all: aggregates only workspaces with tickets; skips missing dirs', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const empty = await handle({ method: 'GET', path: '/board-all' }, deps)
    assert.equal(empty.code, 200); assert.deepEqual(empty.body.groups, [], 'no tickets → no groups')

    await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    const r = await handle({ method: 'GET', path: '/board-all' }, deps)
    assert.equal(r.code, 200)
    assert.equal(r.body.groups.length, 1, 'missing-dir workspace skipped')
    assert.equal(r.body.groups[0].workspace, ws)
    assert.equal(r.body.groups[0].tickets[0].id, 'WI-2026-0001')
    assert.equal(JSON.stringify(r.body).includes('undefined'), false)
  } finally { await cleanup() }
})

test('GET /board and /ticket: require params; return lossless JSON; unknown route → 404', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    assert.equal((await handle({ method: 'GET', path: '/board' }, deps)).code, 400)
    assert.equal((await handle({ method: 'GET', path: '/board', query: q({ workspace: ws }) }, deps)).code, 200)

    assert.equal((await handle({ method: 'GET', path: '/ticket' }, deps)).code, 400)
    await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
    const t = await handle({ method: 'GET', path: '/ticket', query: q({ workspace: ws, id: 'WI-2026-0001' }) }, deps)
    assert.equal(t.code, 200); assert.equal(t.body.id, 'WI-2026-0001')
    assert.equal(JSON.stringify(t.body).includes('undefined'), false, 'readTicket output is lossless')

    assert.equal((await handle({ method: 'GET', path: '/nope' }, deps)).code, 404)
    assert.equal((await handle({ method: 'DELETE', path: '/ticket' }, deps)).code, 404)
  } finally { await cleanup() }
})

test('GET /lessons: parses index into tickets + items; filters by q and kind', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const empty = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws }) }, deps)
    assert.equal(empty.code, 200); assert.deepEqual(empty.body.items, []); assert.deepEqual(empty.body.tickets, [])
    const a = await store.initTicket(ws, await store.loadSquads(join(ws, 'squads')), { id: 'WI-2026-0001', title: 'a', squad: 'solo', repo: REPO, body: 'b' })
    await writeFile(join(a.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 Alpha**：keep\n- **P-1 Beta**：problem\n')
    await store.indexLessons(ws, 'WI-2026-0001')
    const all = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws }) }, deps)
    assert.equal(all.body.items.length, 2); assert.equal(all.body.tickets[0].k, 1); assert.equal(all.body.tickets[0].p, 1)
    const kOnly = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws, kind: 'K' }) }, deps)
    assert.deepEqual(kOnly.body.items.map((x) => x.id), ['K-1'])
    const search = await handle({ method: 'GET', path: '/lessons', query: q({ workspace: ws, q: 'beta' }) }, deps)
    assert.deepEqual(search.body.items.map((x) => x.id), ['P-1'], 'search is case-insensitive on title/body')
    assert.equal(JSON.stringify(all.body).includes('undefined'), false)
  } finally { await cleanup() }
})

/* ───────────────────────── WI-2026-0014: projects / preview / workspace ───────────────────────── */

test('GET/POST(含 dryRun)/DELETE /projects: CRUD + validation (WI-0014)', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    assert.equal((await handle({ method: 'GET', path: '/projects' }, deps)).code, 400, 'workspace required')
    const empty = await handle({ method: 'GET', path: '/projects', query: q({ workspace: ws }) }, deps)
    assert.equal(empty.code, 200)
    assert.deepEqual(empty.body.projects, [])
    assert.equal(empty.body.workspace, ws, 'workspace echoed back resolved')

    // dryRun: validate-only, nothing persisted
    const dry = await handle({ method: 'POST', path: '/projects', body: { workspace: ws, project: { id: 'demo', name: 'Demo', repo: 'https://example.com/x/y.git', prodBranch: 'main' }, dryRun: true } }, deps)
    assert.equal(dry.code, 200)
    assert.equal(dry.body.ok, true)
    assert.ok(dry.body.warnings.length >= 1, 'remote repo carries a prepare-time warning')
    assert.deepEqual((await handle({ method: 'GET', path: '/projects', query: q({ workspace: ws }) }, deps)).body.projects, [], 'dryRun does not persist')

    const bad = await handleSafe({ method: 'POST', path: '/projects', body: { workspace: ws, project: { id: 'demo' } } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_MISSING_FIELD/)

    const saved = await handle({ method: 'POST', path: '/projects', body: { workspace: ws, project: { id: 'demo', name: 'Demo', repo: 'https://example.com/x/y.git', prodBranch: 'main' } } }, deps)
    assert.equal(saved.code, 200)
    assert.equal(saved.body.action, 'created')
    assert.equal(saved.body.total, 1)
    const listed = await handle({ method: 'GET', path: '/projects', query: q({ workspace: ws }) }, deps)
    assert.equal(listed.body.projects[0].id, 'demo')
    const del = await handle({ method: 'DELETE', path: '/projects', query: q({ workspace: ws, id: 'demo' }) }, deps)
    assert.equal(del.code, 200)
    assert.equal(del.body.action, 'deleted')
    assert.equal(del.body.total, 0)
    const gone = await handleSafe({ method: 'DELETE', path: '/projects', query: q({ workspace: ws, id: 'demo' }) }, deps)
    assert.equal(gone.code, 400)
    assert.match(gone.body.error, /ERR_UNKNOWN_PROJECT/)
    assert.equal(JSON.stringify(saved.body).includes('undefined'), false, 'responses stay lossless')
  } finally { await cleanup() }
})

test('POST /preview start|stop + GET /preview status: injected store, lossless passthrough', async () => {
  const { ws, cleanup } = await world()
  try {
    const calls = []
    const deps = {
      ...defaultDeps(null),
      previewStart: async (w, id, o) => { calls.push(['start', w, id, o]); return { id, running: true, pid: 4242, port: 3000 } },
      previewStop: async (w, id) => { calls.push(['stop', w, id]); return { id, stopped: true, pid: 4242, killed: 'group' } },
      previewStatus: async (w, id) => { calls.push(['status', w, id]); return { id, running: false } },
    }
    const start = await handle({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'WI-2099-0001', action: 'start', options: { port: 0 } } }, deps)
    assert.equal(start.code, 200)
    assert.equal(start.body.pid, 4242)
    assert.deepEqual(calls[0], ['start', ws, 'WI-2099-0001', { port: 0 }], 'options forwarded')
    const stop = await handle({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'WI-2099-0001', action: 'stop' } }, deps)
    assert.equal(stop.body.stopped, true)
    const status = await handle({ method: 'GET', path: '/preview', query: q({ workspace: ws, id: 'WI-2099-0001' }) }, deps)
    assert.equal(status.body.running, false)
    assert.equal(JSON.stringify(start.body).includes('undefined'), false)
    assert.equal((await handle({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'x' } }, deps)).code, 400, 'id+action required')
  } finally { await cleanup() }
})

test('POST /workspace: prepares via the injected store; project/force forwarded; no real clone', async () => {
  const { ws, cleanup } = await world()
  try {
    const calls = []
    const deps = { ...defaultDeps(null), prepareWorkspace: async (w, id, o) => { calls.push([w, id, o]); return { id, reused: false, branch: `aw/${id}` } } }
    const r = await handle({ method: 'POST', path: '/workspace', body: { workspace: ws, id: 'WI-2099-0001', project: 'demo', options: { force: true } } }, deps)
    assert.equal(r.code, 200)
    assert.equal(r.body.branch, 'aw/WI-2099-0001')
    assert.deepEqual(calls[0], [ws, 'WI-2099-0001', { project: 'demo', force: true }])
    assert.equal(existsSync(join(ws, 'tickets', 'WI-2099-0001', 'code')), false, 'fake store → no real clone happened')
    assert.equal((await handle({ method: 'POST', path: '/workspace', body: { workspace: ws } }, deps)).code, 400, 'id required')
  } finally { await cleanup() }
})

test('POST /preview with an unknown action → 400 ERR_BAD_ACTION', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const bad = await handleSafe({ method: 'POST', path: '/preview', body: { workspace: ws, id: 'WI-2099-0001', action: 'reboot' } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_BAD_ACTION/)
    assert.equal((await handle({ method: 'GET', path: '/preview' }, deps)).code, 400, 'workspace+id required')
    assert.equal((await handle({ method: 'DELETE', path: '/preview' }, deps)).code, 404)
  } finally { await cleanup() }
})

/* ───────────── WI-2026-0067: GET/POST /config（工单配置，ADR-0004 D3；契约 = evidence/api-contract.md §1-2） ───────────── */

test('GET/POST /config: 全局单源 CRUD + partial 合并 + 钳制 400 + 损坏拒绝 + notify 恰一次（0067 → 0110 契约演进）', async () => {
  const prevData = process.env.AUTOWONDER_DATA_DIR
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-config-global-'))
  process.env.AUTOWONDER_DATA_DIR = dataDir
  try {
    const deps = { ...defaultDeps(null) }
    const gpath = join(dataDir, 'config.json')

    // GET：无全局无旧文件 → fileMissing:true + 默认配置（A-⑤）+ 无 workspace 字段（0110：全局无归属）
    const get0 = await handle({ method: 'GET', path: '/config', query: q({}) }, deps)
    assert.equal(get0.code, 200)
    assert.equal(get0.body.fileMissing, true)
    assert.equal(get0.body.workspace, undefined, '0110：响应无 workspace 字段（全局单源无归属）')
    assert.deepEqual(get0.body.config, { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })

    // POST：写全局 + 响应 fileMissing:false + file=全局路径
    const post1 = await handle({ method: 'POST', path: '/config', query: q({}), body: { concurrency: 8, sort: { dim: 'usage', dir: 'asc' } } }, deps)
    assert.equal(post1.code, 200)
    assert.deepEqual(post1.body.config, { concurrency: 8, sort: { dim: 'usage', dir: 'asc' } })
    assert.equal(post1.body.file, gpath)
    assert.equal(JSON.parse(await readFile(gpath, 'utf8')).config.concurrency, 8)

    // POST partial：只给 concurrency → sort 保留（读-并-写）
    const post2 = await handle({ method: 'POST', path: '/config', body: { concurrency: 2 } }, deps)
    assert.deepEqual(post2.body.config, { concurrency: 2, sort: { dim: 'usage', dir: 'asc' } })

    // workspace 参数兼容忽略（0110）：body/query 带了也不炸、不落 per-workspace 文件（不做并行双写）
    const ws1 = await mkdtemp(join(tmpdir(), 'aw-config-other-'))
    const post3 = await handle({ method: 'POST', path: '/config', body: { workspace: ws1, concurrency: 3 } }, deps)
    assert.equal(post3.code, 200)
    assert.equal(existsSync(join(ws1, 'autowonder.json')), false, '不写 per-workspace 文件')
    assert.equal(JSON.parse(await readFile(gpath, 'utf8')).config.concurrency, 3)
    const get1 = await handle({ method: 'GET', path: '/config', query: q({ workspace: ws1 }) }, deps)
    assert.equal(get1.body.config.concurrency, 3)
    await rm(ws1, { recursive: true, force: true })

    // 400 钳制（DR-7）：错误码逐个点名
    for (const [body, errRe] of [
      [{ concurrency: 0 }, /ERR_CONFIG_BAD_CONCURRENCY/],
      [{ concurrency: 100 }, /ERR_CONFIG_BAD_CONCURRENCY/],
      [{ concurrency: '5' }, /ERR_CONFIG_BAD_CONCURRENCY/],
      [{ sort: { dim: 'created' } }, /ERR_CONFIG_BAD_SORT_DIM/],
      [{ sort: { dir: 'up' } }, /ERR_CONFIG_BAD_SORT_DIR/],
      [{ sort: 'usage-asc' }, /ERR_CONFIG_BAD_SORT/],
    ]) {
      const bad = await handleSafe({ method: 'POST', path: '/config', body }, deps)
      assert.equal(bad.code, 400, `bad body=${JSON.stringify(body)}`)
      assert.match(bad.body.error, errRe)
    }

    // 损坏全局文件：GET 400 + POST 拒绝覆盖（同错误码，文件保持原样）
    await writeFile(gpath, 'oops')
    const corrupt = await handleSafe({ method: 'GET', path: '/config', query: q({}) }, deps)
    assert.equal(corrupt.code, 400)
    assert.match(corrupt.body.error, /ERR_CONFIG_CORRUPT/)
    const corruptPost = await handleSafe({ method: 'POST', path: '/config', body: { concurrency: 5 } }, deps)
    assert.equal(corruptPost.code, 400)
    assert.match(corruptPost.body.error, /ERR_CONFIG_CORRUPT/)
    assert.equal(await readFile(gpath, 'utf8'), 'oops', '损坏文件未被改写')

    // notifyConfigChanged：成功保存恰好一次；400 不调（SSE emit 缝隙，T-6 注入真实现）
    let notified = 0
    const depsN = { ...deps, notifyConfigChanged: () => { notified += 1 } }
    await rm(gpath) // 修复损坏文件 → 空 patch 以默认落盘一次
    const okN = await handle({ method: 'POST', path: '/config', body: {} }, depsN)
    assert.equal(okN.code, 200)
    assert.equal(notified, 1, '成功保存恰好 emit 一次')
    const badN = await handleSafe({ method: 'POST', path: '/config', body: { concurrency: 0 } }, depsN)
    assert.equal(badN.code, 400)
    assert.equal(notified, 1, '校验失败不 emit')

    // 无注册表无候选 → 仍 200（0110：全局单源不再依赖 defaultWorkspace 解析成败）
    const noWs = await handle({ method: 'GET', path: '/config', query: q({}) }, { ...defaultDeps(null), defaultWorkspace: undefined })
    assert.equal(noWs.code, 200)
    assert.deepEqual(noWs.body.config, { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })
  } finally {
    if (prevData === undefined) delete process.env.AUTOWONDER_DATA_DIR
    else process.env.AUTOWONDER_DATA_DIR = prevData
    await rm(dataDir, { recursive: true, force: true })
  }
})

/* ───────────── WI-2026-0074: defaultWorkspace 锚定 v3 注册表（cwd 降为最终 fallback） ─────────────
 * 根因实锤（本票 evidence/code-delivery.md）：ctx.get('workingDirectory') 是 dsh-working-directory 的
 * WorkingDirectoryService 实例——只有 defaultDirectory 属性与 get(session)/set/ensure/host 方法，没有
 * cwd 字段（cordis Service 基类亦无）→ 旧写法 ?.cwd 恒 undefined，恒走 process.cwd()；运行服务器语境下
 * 进程 cwd 是宿主启动目录而非注册工作区 → /config 缺省解析错工作区（配置页分区①空显 + 配置落错目录）。
 * 修复口径：锚定 workspaceRegistry v3（主工作区 mainDirectory，legacy 字段兜底），解析不到注册表时
 * 宽容降级 process.cwd()（与旧实现行为等价——?.cwd 那半截从未生效过）。 */

test('defaultWorkspace 锚定 workspaceRegistry v3：无 default() → 首个注册工作区的 mainDirectory（优先于 legacy 字段；0110 起 async 契约）', async () => {
  const reg = {
    list: () => [{ id: 'w-main', title: '主工作区', defaultEnvironmentId: 'env-1', path: '/legacy/spelling' }],
    environments: { mainDirectory: (id) => (id === 'env-1' ? '/registered/main' : undefined) },
  }
  const ctx = { get: (id) => (id === 'workspaceRegistry' ? reg : undefined) }
  assert.equal(await defaultDeps(ctx).defaultWorkspace(), '/registered/main',
    '锚定注册表 environments.mainDirectory(envId)（v3 canonical 源，与 listWorkspaces WI-2026-0043 同源）')
})

test('defaultWorkspace：mainDirectory 缺失 → legacy path/directory/cwd 字段兜底（listWorkspaces 同序；async 契约）', async () => {
  const mk = (w) => ({ get: (id) => (id === 'workspaceRegistry' ? { list: () => [w] } : undefined) })
  assert.equal(await defaultDeps(mk({ id: 'w', path: '/via-path' })).defaultWorkspace(), '/via-path', '无 envId → legacy path')
  assert.equal(await defaultDeps(mk({ id: 'w', defaultEnvironmentId: 'gone', directory: '/via-directory' })).defaultWorkspace(), '/via-directory',
    'envId 无主目录 → legacy directory')
  assert.equal(await defaultDeps(mk({ id: 'w', defaultEnvironmentId: 'gone', cwd: '/via-cwd' })).defaultWorkspace(), '/via-cwd',
    'legacy cwd 字段（注册表实体的，非进程 cwd）')
})

test('defaultWorkspace：无注册表 / 空列表 / 抛异常 → 宽容降级 process.cwd()（现有行为保持，绝不炸；async 契约）', async () => {
  assert.equal(await defaultDeps({ get: () => undefined }).defaultWorkspace(), process.cwd(), '无注册表服务')
  assert.equal(await defaultDeps({ get: (id) => (id === 'workspaceRegistry' ? { list: () => [] } : undefined) }).defaultWorkspace(), process.cwd(), '空列表')
  assert.equal(await defaultDeps({ get: () => { throw new Error('ctx.get boom') } }).defaultWorkspace(), process.cwd(), 'ctx.get 抛异常')
  const reg = { list: () => { throw new Error('storage down') } }
  assert.equal(await defaultDeps({ get: (id) => (id === 'workspaceRegistry' ? reg : undefined) }).defaultWorkspace(), process.cwd(), 'list() 抛异常')
  const junk = { get: (id) => (id === 'workspaceRegistry' ? { list: () => [null, 42, { title: '无路径' }] } : undefined) }
  assert.equal(await defaultDeps(junk).defaultWorkspace(), process.cwd(), '垃圾条目（无任何路径字段）→ 降级')
})

test('GET /config: 迁移候选按 defaultWorkspace 优先排序（default() 可解析 → 其旧配置值胜出，而非注册表首条）', async () => {
  const prevData = process.env.AUTOWONDER_DATA_DIR
  const dataDir = await mkdtemp(join(tmpdir(), 'aw-config-migrate-'))
  process.env.AUTOWONDER_DATA_DIR = dataDir
  const wsFirst = await mkdtemp(join(tmpdir(), 'aw-config-first-'))
  const wsPrefer = await mkdtemp(join(tmpdir(), 'aw-config-prefer-'))
  try {
    await writeFile(join(wsFirst, 'autowonder.json'), JSON.stringify({ concurrency: 22 }))
    await writeFile(join(wsPrefer, 'autowonder.json'), JSON.stringify({ concurrency: 11 }))
    const reg = {
      list: () => [
        { id: 'w-first', title: '首条', defaultEnvironmentId: 'env-first' },
        { id: 'w-prefer', title: '默认', defaultEnvironmentId: 'env-prefer' },
      ],
      environments: { mainDirectory: (id) => (id === 'env-first' ? wsFirst : id === 'env-prefer' ? wsPrefer : undefined) },
      default: async () => ({ id: 'w-prefer', title: '默认', defaultEnvironmentId: 'env-prefer' }),
    }
    // 走 defaultDeps(ctx) 真实锚定实现：GET /config 迁移候选 = [wsPrefer, wsFirst]（defaultWorkspace 优先）
    const deps = { ...defaultDeps({ get: (id) => (id === 'workspaceRegistry' ? reg : undefined) }) }
    const out = await handle({ method: 'GET', path: '/config', query: q({}) }, deps)
    assert.equal(out.code, 200)
    assert.equal(out.body.migrated, true, '一次性迁移完成')
    assert.equal(out.body.config.concurrency, 11, 'defaultWorkspace（wsPrefer=11）胜出首条（wsFirst=22）')
    assert.ok(existsSync(join(wsPrefer, 'autowonder.json.bak')), '迁移前 .bak 备份在场')
  } finally {
    if (prevData === undefined) delete process.env.AUTOWONDER_DATA_DIR
    else process.env.AUTOWONDER_DATA_DIR = prevData
    await rm(dataDir, { recursive: true, force: true })
    await rm(wsFirst, { recursive: true, force: true })
    await rm(wsPrefer, { recursive: true, force: true })
  }
})
