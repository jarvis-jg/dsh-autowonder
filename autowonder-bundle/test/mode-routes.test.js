/**
 * WI-2026-0030 T-6/T-7 — /modes 路由（仿 WI-2026-0014 projects 段）与 POST /ticket 的 modes 接线。
 * deps 注入：profileProbe 覆盖数字人存在性探测（单测不依赖真实 ~/.dsh，DR-1 语义在 store 测试锁定）。
 * Run: node --test test/mode-routes.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

import { handle, handleSafe, defaultDeps } from '../lib/routes.js'
import { loadModes } from '../lib/mode-store.js'

const q = (obj) => new URLSearchParams(obj)

/** 真实 store + 隔离 workspace；数字人存在性探测恒真（确定性）。 */
async function world() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-mode-routes-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\n  - testing\n  - releasing\nroles:\n  - dev\n  - qa\n  - release\n')
  const deps = {
    ...defaultDeps(null),
    profileProbe: () => true,
  }
  return { ws, deps, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

const NURSE = {
  id: 'nurse', name: '护士主管模式', dispatcher: 'dental-nurse-supervisor',
  roles: ['dental-nurse-supervisor', 'ppt-expert'],
  roleBindings: { dev: 'dental-nurse-supervisor', qa: 'ppt-expert', release: 'dental-nurse-supervisor' },
  squads: ['quickfix'], entry: '诊所会话 / IM',
}

test('GET /modes 无配置 → 200 兜底 it（builtin:false 缺省种子，0057）；缺 workspace → 400', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const ok = await handle({ method: 'GET', path: '/modes', query: q({ workspace: ws }) }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.workspace, ws)
    assert.deepEqual(ok.body.modes.map((m) => m.id), ['it'])
    assert.equal(ok.body.modes[0].builtin, false, '缺省种子=普通自定义模式（同待遇）')
    const bad = await handle({ method: 'GET', path: '/modes', query: q({}) }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /workspace/)
  } finally { await cleanup() }
})

test('POST /modes dryRun:true → 200 ok:true 校验不落盘；未知 squad → 400 ERR_UNKNOWN_SQUAD 报文', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const ok = await handle({ method: 'POST', path: '/modes', body: { workspace: ws, mode: NURSE, dryRun: true } }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.ok, true)
    assert.equal(ok.body.mode.id, 'nurse')
    assert.ok(!existsSync(join(ws, 'modes.json')), 'dryRun 不落盘')
    const bad = await handleSafe({ method: 'POST', path: '/modes', body: { workspace: ws, mode: { ...NURSE, squads: ['ghost-squad'] }, dryRun: true } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_UNKNOWN_SQUAD/)
    assert.match(bad.body.error, /ghost-squad/, '报文点名未知 squad')
    assert.match(bad.body.error, /可用：/, '报文列出可用 squads')
  } finally { await cleanup() }
})

test('POST /modes 落盘（种子化 it + 自定义）；GET 回读 2 条；同名 id → updated', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    const created = await handle({ method: 'POST', path: '/modes', body: { workspace: ws, mode: NURSE } }, deps)
    assert.equal(created.code, 200)
    assert.equal(created.body.action, 'created')
    assert.equal(created.body.total, 2)
    const list = await handle({ method: 'GET', path: '/modes', query: q({ workspace: ws }) }, deps)
    assert.deepEqual(list.body.modes.map((m) => m.id), ['it', 'nurse'])
    const upd = await handle({ method: 'POST', path: '/modes', body: { workspace: ws, mode: { ...NURSE, name: '护士主管模式 v2' } } }, deps)
    assert.equal(upd.body.action, 'updated')
    assert.equal(JSON.parse(await readFile(join(ws, 'modes.json'), 'utf8'))[1].name, '护士主管模式 v2')
  } finally { await cleanup() }
})

test('DELETE /modes nurse → deleted；DELETE it → 同待遇 deleted（0057）；合成 builtin:true → 400 ERR_MODE_BUILTIN', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    await handle({ method: 'POST', path: '/modes', body: { workspace: ws, mode: NURSE } }, deps)
    const ok = await handle({ method: 'DELETE', path: '/modes', query: q({ workspace: ws, id: 'nurse' }) }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.action, 'deleted')
    assert.deepEqual((await loadModes(ws)).map((m) => m.id), ['it'])
    const delIt = await handle({ method: 'DELETE', path: '/modes', query: q({ workspace: ws, id: 'it' }) }, deps)
    assert.equal(delIt.code, 200, 'it 缺省种子同待遇可删')
    assert.equal(delIt.body.action, 'deleted')
    assert.deepEqual(JSON.parse(await readFile(join(ws, 'modes.json'), 'utf8')), [], '磁盘清单空（种子已删，写侧不复活）')
    assert.deepEqual((await loadModes(ws)).map((m) => m.id), ['it'], '读侧「无 it 条目 → 前插缺省种子」兜底保留（DEC-4 之三 + AC5 向后兼容）')
    await writeFile(join(ws, 'modes.json'), JSON.stringify([{ id: 'zz', name: '合成原生', builtin: true, dispatcher: 'dental-nurse-supervisor', roles: [] }], null, 2) + '\n')
    const bad = await handleSafe({ method: 'DELETE', path: '/modes', query: q({ workspace: ws, id: 'zz' }) }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_MODE_BUILTIN/, 'builtin:true 旗标条目仍只读（保留给 DSH 原生）')
  } finally { await cleanup() }
})

test('POST /modes 对损坏 modes.json → 400 ERR_MODES_CORRUPT（写侧拒绝，不静默清空）', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    await writeFile(join(ws, 'modes.json'), '{ oops')
    const bad = await handleSafe({ method: 'POST', path: '/modes', body: { workspace: ws, mode: NURSE } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_MODES_CORRUPT/)
    assert.match(await readFile(join(ws, 'modes.json'), 'utf8'), /^\{ oops/, '损坏内容未被改写')
  } finally { await cleanup() }
})

test('POST /ticket modes 接线：nurse+standard → 400 ERR_MODE_SQUAD；nurse+quickfix → 200 且 fm.mode=nurse', async () => {
  const { ws, deps, cleanup } = await world()
  try {
    await mkdir(join(ws, 'tickets'), { recursive: true })
    await handle({ method: 'POST', path: '/modes', body: { workspace: ws, mode: NURSE } }, deps)
    const bad = await handleSafe({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't', squad: 'standard', repo: ws, mode: 'nurse', id: 'WI-2099-3009' } }, deps)
    assert.equal(bad.code, 400)
    assert.match(bad.body.error, /ERR_MODE_SQUAD/)
    const ok = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't', squad: 'quickfix', repo: ws, mode: 'nurse', id: 'WI-2099-3009' } }, deps)
    assert.equal(ok.code, 200)
    assert.equal(ok.body.fm.mode, 'nurse', '开票 frontmatter 带 mode')
    const defIt = await handle({ method: 'POST', path: '/ticket', body: { workspace: ws, title: 't2', squad: 'quickfix', repo: ws, id: 'WI-2099-3010' } }, deps)
    assert.equal(defIt.code, 200)
    assert.ok(!('mode' in defIt.body.fm), '缺省 mode 不写键（向后兼容）')
  } finally { await cleanup() }
})
