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
  try {
    const ok = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't', squad: 'quickfix', repo: REPO, size: 'S', body: 'b' } }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.action, 'created')
    assert.equal(ok.body.id, 'WI-2026-0001', 'id auto-numbered')
    assert.deepEqual(ok.body.squad.steps, ['implement', 'testing', 'releasing'])
    assert.ok(existsSync(join(ws, 'tickets', 'WI-2026-0001', 'TICKET.md')))

    // Second auto-id continues the series.
    const ok2 = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't2', squad: 'quickfix', repo: REPO } }, deps)
    assert.equal(ok2.body.id, 'WI-2026-0002')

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

test('GET/POST /config: workspace 缺省主工作区 + CRUD + partial 合并 + 钳制 400 + 损坏拒绝 + notify 恰一次（WI-2026-0067）', async () => {
  const ws0 = await mkdtemp(join(tmpdir(), 'aw-config-main-'))
  try {
    const deps = { ...defaultDeps(null), defaultWorkspace: () => ws0 }

    // GET 缺省主工作区：文件缺失 → fileMissing:true + 默认配置（A-⑤ concurrency 5 + sort id-desc）
    const get0 = await handle({ method: 'GET', path: '/config', query: q({}) }, deps)
    assert.equal(get0.code, 200)
    assert.equal(get0.body.workspace, ws0)
    assert.equal(get0.body.fileMissing, true)
    assert.deepEqual(get0.body.config, { concurrency: 5, sort: { dim: 'id', dir: 'desc' } })

    // POST：写入 + 落盘 workspace 根 autowonder.json + 响应 fileMissing:false
    const post1 = await handle({ method: 'POST', path: '/config', query: q({}), body: { concurrency: 8, sort: { dim: 'usage', dir: 'asc' } } }, deps)
    assert.equal(post1.code, 200)
    assert.deepEqual(post1.body.config, { concurrency: 8, sort: { dim: 'usage', dir: 'asc' } })
    assert.equal(existsSync(join(ws0, 'autowonder.json')), true)
    assert.equal(JSON.parse(await readFile(join(ws0, 'autowonder.json'), 'utf8')).concurrency, 8)

    // POST partial：只给 concurrency → sort 保留（读-并-写）
    const post2 = await handle({ method: 'POST', path: '/config', body: { concurrency: 2 } }, deps)
    assert.deepEqual(post2.body.config, { concurrency: 2, sort: { dim: 'usage', dir: 'asc' } })

    // POST 带 workspace 参数路由到指定工作区，主工作区文件不受影响
    const ws1 = await mkdtemp(join(tmpdir(), 'aw-config-other-'))
    const post3 = await handle({ method: 'POST', path: '/config', body: { workspace: ws1, concurrency: 3 } }, deps)
    assert.equal(post3.body.workspace, ws1)
    assert.equal(JSON.parse(await readFile(join(ws1, 'autowonder.json'), 'utf8')).concurrency, 3)
    assert.equal(JSON.parse(await readFile(join(ws0, 'autowonder.json'), 'utf8')).concurrency, 2)

    // GET 带 workspace 参数读指定工作区
    const get1 = await handle({ method: 'GET', path: '/config', query: q({ workspace: ws1 }) }, deps)
    assert.equal(get1.body.workspace, ws1)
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

    // 损坏文件：GET 400 + POST 拒绝覆盖（同错误码，文件保持原样）
    await writeFile(join(ws0, 'autowonder.json'), 'oops')
    const corrupt = await handleSafe({ method: 'GET', path: '/config', query: q({}) }, deps)
    assert.equal(corrupt.code, 400)
    assert.match(corrupt.body.error, /ERR_CONFIG_CORRUPT/)
    const corruptPost = await handleSafe({ method: 'POST', path: '/config', body: { concurrency: 5 } }, deps)
    assert.equal(corruptPost.code, 400)
    assert.match(corruptPost.body.error, /ERR_CONFIG_CORRUPT/)
    assert.equal(await readFile(join(ws0, 'autowonder.json'), 'utf8'), 'oops', '损坏文件未被改写')

    // notifyConfigChanged：成功保存恰好一次；400 不调（SSE emit 缝隙，T-6 注入真实现）
    let notified = 0
    const depsN = { ...deps, notifyConfigChanged: () => { notified += 1 } }
    await rm(join(ws0, 'autowonder.json')) // 修复损坏文件 → 空 patch 以默认落盘一次
    const okN = await handle({ method: 'POST', path: '/config', body: {} }, depsN)
    assert.equal(okN.code, 200)
    assert.equal(notified, 1, '成功保存恰好 emit 一次')
    const badN = await handleSafe({ method: 'POST', path: '/config', body: { concurrency: 0 } }, depsN)
    assert.equal(badN.code, 400)
    assert.equal(notified, 1, '校验失败不 emit')

    // 无 workspace 且无 defaultWorkspace → 400（不让 resolveWorkspace 吞 undefined）
    const noWs = await handle({ method: 'GET', path: '/config', query: q({}) }, { ...defaultDeps(null), defaultWorkspace: undefined })
    assert.equal(noWs.code, 400)
  } finally { await rm(ws0, { recursive: true, force: true }) }
})

/* ───────────── WI-2026-0074: defaultWorkspace 锚定 v3 注册表（cwd 降为最终 fallback） ─────────────
 * 根因实锤（本票 evidence/code-delivery.md）：ctx.get('workingDirectory') 是 dsh-working-directory 的
 * WorkingDirectoryService 实例——只有 defaultDirectory 属性与 get(session)/set/ensure/host 方法，没有
 * cwd 字段（cordis Service 基类亦无）→ 旧写法 ?.cwd 恒 undefined，恒走 process.cwd()；运行服务器语境下
 * 进程 cwd 是宿主启动目录而非注册工作区 → /config 缺省解析错工作区（配置页分区①空显 + 配置落错目录）。
 * 修复口径：锚定 workspaceRegistry v3（主工作区 mainDirectory，legacy 字段兜底），解析不到注册表时
 * 宽容降级 process.cwd()（与旧实现行为等价——?.cwd 那半截从未生效过）。 */

test('defaultWorkspace 锚定 workspaceRegistry v3：返回首个注册工作区的 mainDirectory（优先于 legacy 字段）', () => {
  const reg = {
    list: () => [{ id: 'w-main', title: '主工作区', defaultEnvironmentId: 'env-1', path: '/legacy/spelling' }],
    environments: { mainDirectory: (id) => (id === 'env-1' ? '/registered/main' : undefined) },
  }
  const ctx = { get: (id) => (id === 'workspaceRegistry' ? reg : undefined) }
  assert.equal(defaultDeps(ctx).defaultWorkspace(), '/registered/main',
    '锚定注册表 environments.mainDirectory(envId)（v3 canonical 源，与 listWorkspaces WI-2026-0043 同源）')
})

test('defaultWorkspace：mainDirectory 缺失 → legacy path/directory/cwd 字段兜底（listWorkspaces 同序）', () => {
  const mk = (w) => ({ get: (id) => (id === 'workspaceRegistry' ? { list: () => [w] } : undefined) })
  assert.equal(defaultDeps(mk({ id: 'w', path: '/via-path' })).defaultWorkspace(), '/via-path', '无 envId → legacy path')
  assert.equal(defaultDeps(mk({ id: 'w', defaultEnvironmentId: 'gone', directory: '/via-directory' })).defaultWorkspace(), '/via-directory',
    'envId 无主目录 → legacy directory')
  assert.equal(defaultDeps(mk({ id: 'w', defaultEnvironmentId: 'gone', cwd: '/via-cwd' })).defaultWorkspace(), '/via-cwd',
    'legacy cwd 字段（注册表实体的，非进程 cwd）')
})

test('defaultWorkspace：无注册表 / 空列表 / 抛异常 → 宽容降级 process.cwd()（现有行为保持，绝不炸）', () => {
  assert.equal(defaultDeps({ get: () => undefined }).defaultWorkspace(), process.cwd(), '无注册表服务')
  assert.equal(defaultDeps({ get: (id) => (id === 'workspaceRegistry' ? { list: () => [] } : undefined) }).defaultWorkspace(), process.cwd(), '空列表')
  assert.equal(defaultDeps({ get: () => { throw new Error('ctx.get boom') } }).defaultWorkspace(), process.cwd(), 'ctx.get 抛异常')
  const reg = { list: () => { throw new Error('storage down') } }
  assert.equal(defaultDeps({ get: (id) => (id === 'workspaceRegistry' ? reg : undefined) }).defaultWorkspace(), process.cwd(), 'list() 抛异常')
  const junk = { get: (id) => (id === 'workspaceRegistry' ? { list: () => [null, 42, { title: '无路径' }] } : undefined) }
  assert.equal(defaultDeps(junk).defaultWorkspace(), process.cwd(), '垃圾条目（无任何路径字段）→ 降级')
})

test('GET /config 缺省 workspace：经锚定 defaultWorkspace 读注册表主工作区（运行服务器语境修复口径）', async () => {
  const ws0 = await mkdtemp(join(tmpdir(), 'aw-config-anchored-'))
  try {
    await writeFile(join(ws0, 'autowonder.json'), JSON.stringify({ concurrency: 11 }))
    const reg = {
      list: () => [{ id: 'w-main', title: '主', defaultEnvironmentId: 'env-x', path: '/not/a/real/dir' }],
      environments: { mainDirectory: (id) => (id === 'env-x' ? ws0 : undefined) },
    }
    // 不注入 defaultWorkspace：走 defaultDeps(ctx) 的真实锚定实现（旧实现此场景返回 process.cwd() → RED）。
    const deps = { ...defaultDeps({ get: (id) => (id === 'workspaceRegistry' ? reg : undefined) }) }
    const out = await handle({ method: 'GET', path: '/config', query: q({}) }, deps)
    assert.equal(out.code, 200)
    assert.equal(out.body.workspace, ws0, '缺省解析 = 注册表主工作区 mainDirectory（而非进程 cwd / legacy 误导字段）')
    assert.equal(out.body.config.concurrency, 11, '读到的是主工作区真实配置')
  } finally { await rm(ws0, { recursive: true, force: true }) }
})
