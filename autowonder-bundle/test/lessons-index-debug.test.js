/**
 * WI-2026-0122 ⑤ — handoff autoAdvance done 路径的 indexLessons 吞错加 debug 日志。
 * 病灶（0120 评审观察）：lib/ticket-store.js handoff() 的 autoAdvance done 分支
 * `catch { out.lessonsIndexed = 0 }` 把折入失败静默吞掉（对照 transition() 同路径已有
 * lessonsIndexError 上报）——本票给该 catch 加 console.debug 输出（式样随 lib 内先例：
 * project-store.js 的「[前缀] 消息」标签式样），返回形状零变化（无新增输出字段）。
 * Run: node --test test/lessons-index-debug.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { initTicket, loadSquads, transition, handoff } from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

async function world() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-idxdbg-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  const squads = await loadSquads(join(ws, 'squads'))
  await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'solo', repo: REPO, body: 'b' })
  // 真折入注入：夹具必须有一条可解析 lessons（空集会在触盘前提前返回 {indexed:0}，注入失效——
  // RED v1 的注入缺陷，本文件随提交如实披露），折入才会走到 mkdir/_lessons 落盘路径。
  const ev = join(ws, 'tickets', 'WI-2099-0001', 'evidence')
  await mkdir(ev, { recursive: true })
  await writeFile(join(ev, 'lessons.md'), '- **K-1 测试夹具经验**：折入可观测性注入用。\n  <!-- tags: -->\n', 'utf8')
  // 推到 releasing（0103 守卫下的调度员显式放行路径），下一棒 handoff autoAdvance → done
  await transition(ws, { id: 'WI-2099-0001', status: 'implementing', step: 'implement', assignee: 'dev', summary: '派 dev' })
  await handoff(ws, { id: 'WI-2099-0001', role: 'dev', step: 'implement', verdict: 'DONE', summary: 'x', autoAdvance: true })
  await transition(ws, { id: 'WI-2099-0001', status: 'releasing', step: 'releasing', assignee: 'release', summary: '调度员显式放行' })
  return { ws, cleanup: () => rm(ws, { recursive: true, force: true }) }
}

/** 捕获 console.debug（式样随 test/workspace.test.js 的 console.warn 捕获先例）。 */
async function captureDebug(fn) {
  const orig = console.debug
  const lines = []
  console.debug = (...args) => lines.push(args.map(String).join(' '))
  try { return { result: await fn(), lines } } finally { console.debug = orig }
}

test('0122-⑤ 折入失败可观测：autoAdvance done 路径 indexLessons 抛错 → console.debug 留痕 + lessonsIndexed=0 + 不阻断收口', async () => {
  const { ws, cleanup } = await world()
  try {
    // 破坏折入落点：tickets/_lessons 落成普通文件 → indexLessons 的 mkdir 必抛（确定性失败注入）
    await writeFile(join(ws, 'tickets', '_lessons'), 'not a dir', 'utf8')
    const { result, lines } = await captureDebug(() =>
      handoff(ws, { id: 'WI-2099-0001', role: 'release', step: 'releasing', verdict: 'DONE', summary: 'x', autoAdvance: true }))
    assert.equal(result.autoAdvance?.advanced, true, '折入失败不阻断收口推进')
    assert.equal(result.autoAdvance?.to?.status, 'done')
    assert.equal(result.lessonsIndexed, 0, '失败时折入计数仍为 0（返回形状不变）')
    const hit = lines.find((l) => /indexLessons/.test(l) && l.includes('WI-2099-0001'))
    assert.ok(hit, '吞错分支必须留下 debug 级日志：至少一行含 indexLessons 与工单号的 console.debug 输出')
  } finally { await cleanup() }
})

test('0122-⑤ 零噪声守卫：折入成功路径不产生「折入失败」debug 输出且计数正常', async () => {
  const { ws, cleanup } = await world()
  try {
    const { result, lines } = await captureDebug(() =>
      handoff(ws, { id: 'WI-2099-0001', role: 'release', step: 'releasing', verdict: 'DONE', summary: 'x', autoAdvance: true }))
    assert.equal(result.autoAdvance?.to?.status, 'done')
    assert.equal(result.lessonsIndexed, 1, '真折入成功：1 条经验入索引')
    assert.equal(lines.length, 0, '成功路径零 debug 输出（失败才留痕）')
  } finally { await cleanup() }
})
