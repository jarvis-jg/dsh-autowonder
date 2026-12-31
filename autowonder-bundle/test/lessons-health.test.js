/**
 * WI-2026-0120 — lessons 健康体检（只读）+ 采纳台账最小闭环。
 *
 * ① lessonsHealth(ws)：扫 tickets/_lessons/index.md 输出分级报告——重复（跨票同题/同票同编号多次折入）、
 *    死链（引用不存在的票，含索引块源票已消失）、过期（失效路径：头部 repo= 与工作区内可核验路径）、
 *    健康。全程只读：readFile 索引 + readdir/stat，零写回（测试断言快照字节级不变）。
 *    查询预算：单次调用文件读 ≤3（index.md + adoption.md 统计面），其余仅目录列举与 stat。
 * ② 采纳台账：extractAdopted（lessons.md 的 `<!-- adopted: K-n@WI-x -->` 契约解析）+ recordAdoption
 *    （tickets/_lessons/adoption.md，同票重折幂等）+ indexLessons 收口接线 + readAdoption 统计面。
 *
 * Run: node --test test/lessons-health.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  lessonsHealth, extractAdopted, recordAdoption, readAdoption, indexLessons, initTicket, loadSquads,
} from '../lib/ticket-store.js'

async function tmpWs(prefix = 'aw-health-') {
  const ws = await mkdtemp(join(tmpdir(), prefix))
  await mkdir(join(ws, 'tickets', '_lessons'), { recursive: true })
  return ws
}

/** 手写一份索引（不经 indexLessons，便于精确构造病灶）；mustExist 票目录补 stub，防「源票消失」噪声。 */
async function writeIndex(ws, blocks, mustExist = []) {
  for (const id of mustExist) {
    await mkdir(join(ws, 'tickets', id), { recursive: true })
    await writeFile(join(ws, 'tickets', id, 'TICKET.md'), `---\nid: ${id}\n---\n\nstub\n`)
  }
  const text = ['# 经验库 — 按工单汇总', '',
    ...blocks.flatMap(([id, title, header, bullets]) =>
      [`<!-- ${id}:begin -->`, `## ${id} — ${title}`, '', header, '', ...bullets, '', `<!-- ${id}:end -->`, '']),
  ].join('\n')
  await writeFile(join(ws, 'tickets', '_lessons', 'index.md'), text)
  return ws
}

/** 递归快照：相对路径 → size:mtimeMs。体检只读 ⇒ 调用前后逐文件不变（含未新建文件）。 */
async function snapshot(ws, dir = ws, out = {}) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) await snapshot(ws, p, out)
    else { const s = await stat(p); out[p.slice(ws.length)] = `${s.size}:${s.mtimeMs}` }
  }
  return out
}

const HEADER = (repo) => `squad=solo size=S repo=${repo}`

test('0120-① 体检分级：重复/死链/过期/健康 各命中且口径正确', async () => {
  const ws0 = await tmpWs() // 0002 的 repo= 指向一个真实存在的目录（用 ws0 自身，零额外残留）
  const ws = await writeIndex(await tmpWs(), [
    ['WI-2099-0001', '票一', HEADER('/nope/repo-gone'), [ // repo 失效 → stale header-repo（块级，不连坐条目）
      '- **K-1 （dev）进程纪律**：pgrep 用括号技巧，引用 WI-2099-0999 的结论\n  <!-- tags: dev -->',
      '- **K-1 （dev）编号撞车**：同票第二条 K-1（同票同编号多次折入）\n  <!-- tags: dev -->',
      '- **P-1 独有健康条目**：没有任何病灶\n  <!-- tags: -->',
    ]],
    ['WI-2099-0002', '票二', HEADER(ws0), [
      '- **K-2 （qa）进程纪律**：同题跨票（相似标题重复折入）\n  <!-- tags: qa -->',
      '- **P-2 过期路径**：详见 tickets/WI-2099-0001/evidence/gone.md\n  <!-- tags: -->',
    ]],
    ['WI-2099-0003', '票三已消失', HEADER('/nope/repo-gone-too'), [
      '- **K-3 源票不在**：索引块源票目录已删\n  <!-- tags: -->',
    ]],
  ], ['WI-2099-0001', 'WI-2099-0002'])
  try {
    const r = await lessonsHealth(ws)
    assert.equal(r.totalTickets, 3)
    assert.equal(r.totalItems, 6)
    assert.deepEqual(r.counts, { duplicate: 2, deadLink: 2, stale: 3, healthy: 1, archived: 0 })
    // 重复：1 跨票同题（normalizedTitle 去（role）标记）+ 1 同票同编号
    const cross = r.duplicates.find((d) => d.normalizedTitle === '进程纪律')
    assert.deepEqual(cross.froms.sort(), ['WI-2099-0001', 'WI-2099-0002'])
    assert.equal(cross.items.length, 2)
    const inline = r.duplicates.find((d) => d.normalizedTitle === '编号撞车')
    assert.deepEqual(inline.froms, ['WI-2099-0001'])
    assert.equal(inline.items.length, 2)
    // 死链：body 引用不存在的票 + 索引块源票消失
    const deadBody = r.deadLinks.find((d) => d.ref === 'WI-2099-0999')
    assert.equal(deadBody.from, 'WI-2099-0001')
    assert.equal(deadBody.where, 'body')
    assert.equal(deadBody.item, 'K-1')
    const deadSrc = r.deadLinks.find((d) => d.ref === 'WI-2099-0003' && d.where === 'header')
    assert.ok(deadSrc, '源票消失记为 header 死链')
    // 过期：头部 repo= 失效（0001/0003 两块，块级不连坐条目）+ 工作区可核验相对路径失效（0002）
    assert.ok(r.stale.some((s) => s.where === 'header-repo' && s.from === 'WI-2099-0001'))
    assert.ok(r.stale.some((s) => s.where === 'header-repo' && s.from === 'WI-2099-0003'))
    const stalePath = r.stale.find((s) => s.where === 'body-path' && s.path === 'tickets/WI-2099-0001/evidence/gone.md')
    assert.equal(stalePath.from, 'WI-2099-0002')
    // 健康：totalItems 6 − 病灶条目 5（0001 K-1×2、0002 K-2、0002 P-2、0003 K-3 源票死链连坐）= 1
    // ——源票消失连坐整块条目，只有 0001 P-1 全净。
    assert.equal(r.healthy, 1)
  } finally { await rm(ws, { recursive: true, force: true }); await rm(ws0, { recursive: true, force: true }) }
})

test('0120-① 体检严格只读：全树快照字节级不变、不新建任何文件', async () => {
  const ws = await writeIndex(await tmpWs(), [
    ['WI-2099-0001', 't', HEADER('/nope/x'), ['- **K-1 a**：引 WI-2099-0999\n  <!-- tags: -->']],
  ], [])
  try {
    const before = await snapshot(ws)
    await lessonsHealth(ws)
    assert.deepEqual(await snapshot(ws), before, '零写回：mtime/内容/文件集合全不变')
    assert.equal(await readFile(join(ws, 'tickets', '_lessons', 'adoption.md'), 'utf8').then(() => true, () => false), false,
      '体检不落地 adoption.md')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0120-① 缺索引优雅降级：零崩溃零发现', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-health-empty-'))
  try {
    const r = await lessonsHealth(ws)
    assert.equal(r.totalTickets, 0)
    assert.equal(r.totalItems, 0)
    assert.deepEqual(r.counts, { duplicate: 0, deadLink: 0, stale: 0, healthy: 0, archived: 0 })
    assert.deepEqual(r.archived, [], '归档清单缺省面（0128）')
    assert.deepEqual(r.duplicates, [])
    assert.deepEqual(r.deadLinks, [])
    assert.deepEqual(r.stale, [])
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0120-① 死链口径：只认完整 WI-YYYY-NNN+ 票号，非票编号与残缺票号不误报', async () => {
  const ws = await writeIndex(await tmpWs(), [
    ['WI-2099-0001', 't', HEADER('/nope/x'), [
      '- **K-1 a**：按 WI-2026-0103 的 D-1 与 P-3 处理；残缺票号 WI-2099-12 与年份 WI-2026 不算\n  <!-- tags: -->',
    ]],
  ], ['WI-2099-0001', 'WI-2026-0103'])
  try {
    const r = await lessonsHealth(ws)
    assert.deepEqual(r.deadLinks, [], '存在票与残缺票号均不判死链')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0120-① 过期口径：仅核工作区内可解析路径；/tmp 与外来相对路径不误报，工作区根绝对路径失效判 stale', async () => {
  const ws = await writeIndex(await tmpWs(), [
    ['WI-2099-0001', 't', HEADER('/nope/x'), [
      '- **K-1 a**：历史 /tmp/wi-0002-qa 已清（不核）；外来相对 src/server.js 不核\n  <!-- tags: -->',
      '- **P-1 b**：工作区绝对路径失效 ' + join('%WORKSPACE%', 'aw-health-gone-abs', 'deep.md') + '\n  <!-- tags: -->',
    ]],
  ], ['WI-2099-0001'])
  const idxFile = join(ws, 'tickets', '_lessons', 'index.md')
  await writeFile(idxFile, (await readFile(idxFile, 'utf8')).replace('%WORKSPACE%', ws))
  try {
    const r = await lessonsHealth(ws)
    assert.equal(r.stale.filter((s) => s.where !== 'header-repo').length, 1, '只有工作区内可核验路径判 stale')
    assert.match(r.stale.find((s) => s.where === 'abs-path').path, /aw-health-gone-abs/)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0120-① adoption 统计面：adoption.md 在场时回传统计，缺席时字段缺省', async () => {
  const ws = await writeIndex(await tmpWs(), [
    ['WI-2099-0001', 't', HEADER('/nope/x'), ['- **K-1 a**：b\n  <!-- tags: -->']],
  ], [])
  try {
    const none = await lessonsHealth(ws)
    assert.equal(none.adoption, undefined, '无台账不造字段')
    await recordAdoption(ws, 'WI-2099-0001', [{ lesson: 'K-1', adopted: ['K-3@WI-2026-0003'] }])
    const withLedger = await lessonsHealth(ws)
    assert.deepEqual(withLedger.adoption, { file: join(ws, 'tickets', '_lessons', 'adoption.md'), tickets: 1, records: 1 })
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── ② 采纳台账 ── */

test('0120-② extractAdopted：契约属性行解析；非法行忽略；同 bullet 多来源支持', async () => {
  const text = [
    '# L',
    '- **K-1 主条目**：正文',
    '  <!-- tags: dispatcher -->',
    '  <!-- adopted: K-3@WI-2026-0003, P-5@WI-2026-0002 -->',
    '- **K-2 无 tags 直接 adopted**：正文',
    '  <!-- adopted: K-1@WI-2026-0001 -->',
    '- **K-3 坏格式**：正文',
    '  <!-- adopted: 随便写 -->',
    '- **K-4 正常条目**：没有 adopted',
    '  <!-- tags: -->',
    'adopted: 不在属性行位置的裸词不算',
  ].join('\n')
  const r = extractAdopted(text)
  assert.deepEqual(r.rows, [
    { lesson: 'K-1', adopted: ['K-3@WI-2026-0003', 'P-5@WI-2026-0002'] },
    { lesson: 'K-2', adopted: ['K-1@WI-2026-0001'] },
  ], '坏格式行忽略、裸词不算、无 tags 的 adopted 照收')
  assert.deepEqual(extractAdopted('# 空\n').rows, [])
})

test('0120-② recordAdoption：首写带头部与块；同票重折字节级幂等；跨票追加；空行不写盘', async () => {
  const ws = await tmpWs('aw-adoption-')
  try {
    const file = join(ws, 'tickets', '_lessons', 'adoption.md')
    const r1 = await recordAdoption(ws, 'WI-2099-0001', [{ lesson: 'K-1', adopted: ['K-3@WI-2026-0003'] }])
    assert.equal(r1.records, 1)
    assert.ok(r1.changed)
    const t1 = await readFile(file, 'utf8')
    assert.ok(t1.includes('# 采纳台账'), '首版文件带标题头部')
    assert.ok(t1.includes('| 收口票 |'), '首版文件带表头')
    assert.ok(t1.includes('<!-- WI-2099-0001:begin -->') && t1.includes('| WI-2099-0001 | K-1 | K-3@WI-2026-0003 |'))
    const r1b = await recordAdoption(ws, 'WI-2099-0001', [{ lesson: 'K-1', adopted: ['K-3@WI-2026-0003'] }])
    assert.equal(await readFile(file, 'utf8'), t1, '同票同数据重折字节级不变')
    assert.deepEqual(r1b, { records: 1, changed: 0 }, '内容未变不写盘')
    const r1c = await recordAdoption(ws, 'WI-2099-0001', [{ lesson: 'K-1', adopted: ['K-3@WI-2026-0003'] }, { lesson: 'K-2', adopted: ['P-1@WI-2026-0004'] }])
    assert.equal(r1c.records, 2, '同票重折以新数据整块覆盖')
    assert.ok((await readFile(file, 'utf8')).includes('| WI-2099-0001 | K-2 | P-1@WI-2026-0004 |'))
    const r2 = await recordAdoption(ws, 'WI-2099-0002', [{ lesson: 'P-1', adopted: ['K-7@WI-2026-0009'] }])
    const t2 = await readFile(file, 'utf8')
    assert.ok(t2.includes('<!-- WI-2099-0002:begin -->') && t2.includes('| WI-2099-0002 | P-1 | K-7@WI-2026-0009 |'), '跨票追加')
    assert.ok(t2.indexOf('WI-2099-0002:begin') > t2.indexOf('WI-2099-0001:end'), '新票块追加在尾部')
    const stats = await readAdoption(ws)
    assert.deepEqual(stats, { file, tickets: 2, records: 3 })
    const empty = await recordAdoption(ws, 'WI-2099-0003', [])
    assert.deepEqual(empty, { records: 0, changed: 0 }, '空采纳不写盘')
    assert.equal(await readFile(file, 'utf8'), t2, '空采纳不产生块')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0120-② indexLessons 接线：收口折入带 adopted 标记 → 台账落行；无标记不建台账；重折幂等', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-adoption-wire-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await mkdir(join(ws, 'repo'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\nroles:\n  - dev\n  - qa\n  - release\n')
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    const r = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'quickfix', repo: join(ws, 'repo'), body: 'b' })
    await writeFile(join(r.dir, 'evidence', 'lessons.md'), [
      '# L',
      '- **K-1 采纳自 hints**：先写失败测试',
      '  <!-- tags: dev -->',
      '  <!-- adopted: K-3@WI-2026-0003 -->',
      '- **P-1 无标记**：普通',
    ].join('\n'))
    const a = await indexLessons(ws, 'WI-2099-0001')
    assert.equal(a.indexed, 2)
    assert.equal(a.adopted, 1, '返回采纳条数')
    const ledger = join(ws, 'tickets', '_lessons', 'adoption.md')
    const t1 = await readFile(ledger, 'utf8')
    assert.ok(t1.includes('| WI-2099-0001 | K-1 | K-3@WI-2026-0003 |'))
    const b = await indexLessons(ws, 'WI-2099-0001')
    assert.equal(await readFile(ledger, 'utf8'), t1, '重折字节级幂等')
    assert.equal(b.adopted, 1)
    // 无标记票：不建台账（最小接线）
    const r2 = await initTicket(ws, squads, { id: 'WI-2099-0002', title: 't2', squad: 'quickfix', repo: join(ws, 'repo'), body: 'b' })
    await writeFile(join(r2.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 无采纳**：普通\n')
    const c = await indexLessons(ws, 'WI-2099-0002')
    assert.equal(c.adopted, 0)
    assert.equal((await readFile(ledger, 'utf8')), t1, '无采纳票零写回台账')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0120-② 契约防炸：adopted 写在 bullet 同行内不影响折叠与台账（必须独立属性行）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-adoption-inline-'))
  await mkdir(join(ws, 'squads'), { recursive: true })
  await mkdir(join(ws, 'repo'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\nroles:\n  - dev\n  - qa\n  - release\n')
  try {
    const squads = await loadSquads(join(ws, 'squads'))
    const r = await initTicket(ws, squads, { id: 'WI-2099-0001', title: 't', squad: 'quickfix', repo: join(ws, 'repo'), body: 'b' })
    await writeFile(join(r.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 行内标记**：正文 <!-- adopted: K-3@WI-2026-0003 -->\n')
    const a = await indexLessons(ws, 'WI-2099-0001')
    assert.equal(a.indexed, 1, '行内标记不破坏 extractLessons 折叠')
    assert.equal(a.adopted, 0, '行内标记不计采纳（契约要求独立属性行）')
    assert.equal(await readFile(join(ws, 'tickets', '_lessons', 'adoption.md'), 'utf8').then(() => true, () => false), false)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── WI-2026-0120 返工轮 1（R-1 major / R-2、R-3 minor）── */

test('0120-R1 体检 cwd 无关：双 cwd 真跑同参数同结果，相对 repo= 锚定 ws', async () => {
  const ws0 = await tmpWs() // 绝对 repo= 锚用 ws0 自身（真实存在，零额外目录）
  const ws = await writeIndex(ws0, [
    ['WI-2099-0001', 't1', HEADER('note-helper'), [ // 相对 repo= 且 ws 下存在 → 锚定 ws 不判 stale（cwd 漂移实现下会误判）
      '- **K-1 a**：b\n  <!-- tags: -->',
    ]],
    ['WI-2099-0002', 't2', HEADER(ws0), [ // 绝对 repo= 且存在 → 任何实现都不判（锁 join 误拼回归）
      '- **K-2 b**：c\n  <!-- tags: -->',
    ]],
    ['WI-2099-0003', 't3', HEADER('gone-rel'), [ // 相对 repo= 且 ws 下不存在 → 锚定 ws 判 stale，双 cwd 一致
      '- **K-3 c**：d\n  <!-- tags: -->',
    ]],
  ], ['WI-2099-0001', 'WI-2099-0002', 'WI-2099-0003'])
  await mkdir(join(ws, 'note-helper'), { recursive: true })
  const prev = process.cwd()
  try {
    process.chdir(ws)
    const inWs = await lessonsHealth(ws)
    process.chdir(tmpdir())
    const elsewhere = await lessonsHealth(ws)
    assert.deepEqual(elsewhere.counts, inWs.counts, '双 cwd 同参数必须同结果（R-1：修复前 stale 随宿主 cwd 漂移）')
    assert.equal(inWs.counts.stale, 1, '锚定 ws：仅 gone-rel 判 stale；note-helper/repo-here 都在 ws 基准下存在')
    assert.equal(inWs.stale[0].where, 'header-repo')
    assert.equal(inWs.stale[0].path, 'gone-rel', '报告路径保持原文写法')
  } finally { process.chdir(prev); await rm(ws, { recursive: true, force: true }) }
})

test('0120-R2 recordAdoption 保删：重折零行清掉本票旧块；无块零行仍零写盘', async () => {
  const ws = await tmpWs('aw-adoption-del-')
  try {
    const file = join(ws, 'tickets', '_lessons', 'adoption.md')
    await recordAdoption(ws, 'WI-2099-0001', [{ lesson: 'K-1', adopted: ['K-3@WI-2026-0003'] }])
    assert.ok((await readFile(file, 'utf8')).includes('<!-- WI-2099-0001:begin -->'))
    const r = await recordAdoption(ws, 'WI-2099-0001', []) // lessons.md 已删 adopted 行的重折 → 有→无迁移必须清账
    assert.deepEqual(r, { records: 0, changed: 1 })
    const t2 = await readFile(file, 'utf8')
    assert.ok(!t2.includes('WI-2099-0001'), '本票块已删')
    assert.ok(t2.includes('# 采纳台账'), '头部保留')
    const before = await readFile(file, 'utf8')
    const r2 = await recordAdoption(ws, 'WI-2099-0001', []) // 无块零行 → 不写盘
    assert.deepEqual(r2, { records: 0, changed: 0 })
    assert.equal(await readFile(file, 'utf8'), before)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0120-R3 重复①口径=跨票同题：同票同题不判①；同票同编号同题仅②计一次不双计', async () => {
  const ws = await writeIndex(await tmpWs(), [
    ['WI-2099-0001', 't1', HEADER('/nope/x'), [
      '- **K-1 （dev）同题 X**：a\n  <!-- tags: -->',
      '- **K-2 （qa）同题 X**：b\n  <!-- tags: -->', // 同票同题不同编号 → 文档口径下不判①
      '- **K-9 （dev）同题 Y**：y1\n  <!-- tags: -->',
      '- **K-9 （dev）同题 Y**：y2\n  <!-- tags: -->', // 同票同编号同题 → 仅②一次（不与①双计）
    ]],
    ['WI-2099-0002', 't2', HEADER('/nope/y'), [
      '- **P-1 同题 X**：c\n  <!-- tags: -->', // 跨票同题 → ①成立（froms 2 票，items 3）
    ]],
  ], ['WI-2099-0001', 'WI-2099-0002'])
  try {
    const r = await lessonsHealth(ws)
    assert.equal(r.counts.duplicate, 2, '①跨票同题 X ×1 + ②同票同编号同题 Y ×1（修复前 3：X 误判①+Y 双计）')
    const dup1 = r.duplicates.find((d) => d.normalizedTitle === '同题 x')
    assert.deepEqual(dup1.froms.sort(), ['WI-2099-0001', 'WI-2099-0002'], '①只收跨票组')
    assert.equal(dup1.items.length, 3)
    const dup2 = r.duplicates.find((d) => d.normalizedTitle === '同题 y')
    assert.deepEqual(dup2.froms, ['WI-2099-0001'], '②同票同编号照常')
    assert.equal(dup2.items.length, 2)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

/* ── WI-2026-0128：归档段感知（0122 评审 P-1）——`## 归档（死链块…）` 段内块单列 archived，不入 deadLink ── */

/** 归档段夹具：活跃块（源票在场）+ PHASE-9 块（源票消失，含 body 死引/失效 repo/路径/跨票同题噪声）。 */
async function writeArchiveIndex(ws, withHeading) {
  const stub = '---\nid: WI-2099-0301\n---\n\nstub\n'
  await mkdir(join(ws, 'tickets', 'WI-2099-0301'), { recursive: true })
  await writeFile(join(ws, 'tickets', 'WI-2099-0301', 'TICKET.md'), stub)
  const lines = [
    '# 经验库 — 按工单汇总', '',
    '<!-- WI-2099-0301:begin -->', '## WI-2099-0301 — 活跃票', '', 'squad=solo size=S repo=?', '',
    '- **K-1 活跃健康条目**：无病灶条目\n  <!-- tags: -->', '',
    '<!-- WI-2099-0301:end -->', '',
  ]
  if (withHeading) lines.push('## 归档（死链块，源票已不存在）', '')
  lines.push(
    '<!-- PHASE-9:begin -->', '## PHASE-9 — 归档死链', '', 'squad=— size=— repo=/nope/repo-gone', '',
    '- **K-9 活跃健康条目**：源票已不在，还引 WI-2099-0999 与 tickets/WI-2099-0001/evidence/gone.md\n  <!-- tags: -->', '',
    '<!-- PHASE-9:end -->', '',
  )
  await writeFile(join(ws, 'tickets', '_lessons', 'index.md'), lines.join('\n'))
  return ws
}

test('0128-① 归档段感知：段内块单列 archived——deadLink/stale/duplicate/healthy 全不入（0122 P-1）', async () => {
  const ws = await writeArchiveIndex(await tmpWs(), true)
  try {
    const r = await lessonsHealth(ws)
    assert.equal(r.counts.archived, 1, '归档段块单列 archived 计数（fixture RED：实现前 counts.archived 缺省）')
    assert.deepEqual(r.archived, ['PHASE-9'], 'archived 清单=归档段块源')
    assert.equal(r.counts.deadLink, 0, '归档段源票消失不再计 deadLink（修复前 1：header 死链+条目连坐）')
    assert.equal(r.counts.stale, 0, '归档段失效 repo=/路径不再核 stale')
    assert.equal(r.counts.duplicate, 0, '归档段条目不参与重复分组（与活跃块同题不再误判跨票同题）')
    assert.equal(r.counts.healthy, 1, 'healthy 口径=活跃段无病灶条目；归档条目既非健康也非病灶（口径变化如实申报）')
    assert.equal(r.totalTickets, 2, 'totalTickets 保持全集口径（含归档段）——变化如实申报')
    assert.equal(r.totalItems, 2, 'totalItems 保持全集口径（含归档段条目）——变化如实申报')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0128-② 归档段判据=段标题行在场：无 `## 归档（死链块…）` 标题时同块照常判死链（降级对照）', async () => {
  const ws = await writeArchiveIndex(await tmpWs(), false)
  try {
    const r = await lessonsHealth(ws)
    assert.equal(r.counts.archived, 0, '无归档段标题 → archived 0（缺省面）')
    assert.deepEqual(r.archived, [])
    assert.equal(r.counts.deadLink, 3, '同一 PHASE-9 块在段外照旧判死链（header 源票消失 + body WI-2099-0999 + body 路径内票号 WI-2099-0001）——判据是段标题行，不是块形态')
    assert.equal(r.counts.healthy, 0, '段外死链只连坐归属条目，但跨票同题重复组（活跃块与 PHASE-9 同题）连坐组内全部条目——归档感知缺位时活跃条目被归档噪声拖累')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('0128-③ 归档段带终点=其后第一个常规工单块：真实索引式样（折入块恒追加文末，归档段后恢复常规块）不误判', async () => {
  // 真实索引式样：归档段（PHASE-9 死链块）之后 indexLessons 继续追加常规工单块 → 该块必须照常体检。
  const ws = await tmpWs()
  const stub = '---\nid: WI-2099-0301\n---\n\nstub\n'
  await mkdir(join(ws, 'tickets', 'WI-2099-0301'), { recursive: true })
  await writeFile(join(ws, 'tickets', 'WI-2099-0301', 'TICKET.md'), stub)
  const lines = [
    '# 经验库 — 按工单汇总', '',
    '## 归档（死链块，源票已不存在）', '',
    '<!-- PHASE-9:begin -->', '## PHASE-9 — 归档死链', '', 'squad=— size=— repo=/nope/repo-gone', '',
    '- **K-9 归档条目**：源票已不在\n  <!-- tags: -->', '',
    '<!-- PHASE-9:end -->', '',
    '<!-- WI-2099-0301:begin -->', '## WI-2099-0301 — 归档段后折入', '', 'squad=solo size=S repo=?', '',
    '- **K-1 折入健康条目**：常规工单块，在归档段带之后\n  <!-- tags: -->', '',
    '<!-- WI-2099-0301:end -->', '',
  ]
  await writeFile(join(ws, 'tickets', '_lessons', 'index.md'), lines.join('\n'))
  try {
    const r = await lessonsHealth(ws)
    assert.deepEqual(r.archived, ['PHASE-9'], '归档段带=标题后至第一个常规工单块（WI-* begin）前——只收死链块')
    assert.equal(r.counts.archived, 1, '真实索引式样 archived=死链块数（工作区实跑=5，修复前误判 14）')
    assert.equal(r.counts.deadLink, 0, '段内死链块不再计 deadLink')
    assert.equal(r.counts.healthy, 1, '归档段带之后的常规折入块照常体检：其健康条目计入 healthy')
    assert.equal(r.totalTickets, 2, 'totalTickets 全集口径（归档块+常规块）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
