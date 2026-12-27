/**
 * WI-2026-0035 — lesson 结构化标签：`<!-- tags: … -->` 属性替代 title 岗位标记作为匹配依据。
 * 覆盖：tags 提取（显式属性 + title 推导）/ 迁移幂等（备份 + 重复跑零变化）/ 匹配切换（tags 命中）
 * / 无 tags 旧条目回退 title 匹配 / promote 语义（tags 指定岗位，不扩散到全部角色）。
 * Run: node --test test/lesson-tags.test.js   (from autowonder-bundle/)
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

import { extractLessons, indexLessons, relevantLessons, promoteRecurringLessons, migrateLessonTags } from '../lib/ticket-store.js'
import { createFixtureRepo, destroyFixtureRepo } from './helpers/fixture-repo.js'

let REPO
let fixture
before(async () => { fixture = await createFixtureRepo(); REPO = fixture.repoPath })
after(async () => { await destroyFixtureRepo(fixture) })

async function tmpWs() {
  const ws = await mkdtemp(join(tmpdir(), 'aw-tags-'))
  await mkdir(join(ws, 'tickets', '_lessons'), { recursive: true })
  return ws
}

/**
 * Write a legacy-shaped _lessons/index.md (no tags attributes unless a bullet carries one) — the
 * pre-migration file format. `blocks`: [{ id, bullets, header? }].
 */
async function writeLegacyIndex(ws, blocks) {
  const file = join(ws, 'tickets', '_lessons', 'index.md')
  const text = ['# 经验库', '',
    ...blocks.flatMap(({ id, bullets, header = 'squad=solo size=S repo=/nope/other' }) =>
      [`<!-- ${id}:begin -->`, `## ${id} — t`, '', header, '', ...bullets, '', `<!-- ${id}:end -->`, '']),
  ].join('\n')
  await writeFile(file, text)
  return file
}

test('11.5 tags 提取：显式属性解析优先；无属性回退 title 推导（单角色/复合/非角色丢弃）；title 原文保留', () => {
  const text = [
    '- **K-1 （dev）测试先行**：先写失败测试再实现',
    '  <!-- tags: dev -->',
    '- **K-2 三方闭环**：编号化交接零丢项',
    '  <!-- tags: qa, release -->',
    '- **K-3 （跨岗位）流程改进**：不属于任何单一岗位',
    '- **K-4 （dev + qa + release）多岗位闭环**：结构化后可命中三个岗位',
    '- **K-5 （dispatcher）派工**：任务包指针化',
    '- **K-6 （owner）观察项**：owner 不是流水线岗位',
    '- **K-7 无标记普通经验**：谁都需要知道',
  ].join('\n')
  const items = extractLessons(text)
  assert.deepEqual(items.map((i) => i.tags), [
    ['dev'],                    // explicit attribute wins
    ['qa', 'release'],          // explicit attribute parsed
    [],                         // CJK marker is not a role → no tags
    ['dev', 'qa', 'release'],   // compound marker derived
    ['dispatcher'],             // single marker derived
    [],                         // unknown latin token is not a pipeline role
    [],                         // no marker → no tags
  ])
  assert.equal(items[0].title, '（dev）测试先行', 'title 原文保留（岗位标记不被剥离）')
  assert.equal(items[0].body, '先写失败测试再实现', 'tags 属性行不混入 body')
  // empty explicit attribute (`<!-- tags: -->`) is an author override: stays empty even with a title marker
  const override = extractLessons('- **K-9 （qa）标记但明确不指派**：x\n  <!-- tags: -->')
  assert.deepEqual(override[0].tags, [], '空 tags 属性 = 显式清空，不再回退 title')
})

test('11.5 迁移幂等：存量条目全部带 tags 属性；重复跑零变化且不再写备份', async () => {
  const ws = await tmpWs()
  try {
    const file = await writeLegacyIndex(ws, [{ id: 'WI-2099-0001', bullets: [
      '- **K-1 （dev）测试先行**：先写失败测试再实现',
      '- **K-2 （dev + qa + release）三方闭环**：编号化交接',
      '- **K-3 （跨岗位）流程改进**：不属于单一岗位',
      '- **P-1 （高）风险提示**：severity 不是岗位',
      '- **P-2 无标记条目**：普通经验',
    ] }])
    const dir = join(ws, 'tickets', '_lessons')
    const before = await readFile(file, 'utf8')

    const r1 = await migrateLessonTags(ws)
    assert.equal(r1.total, 5, '存量条目全部被处理')
    assert.equal(r1.changed, 1)
    assert.deepEqual([r1.tagged, r1.empty], [2, 3], '2 条带角色 tags；3 条（跨岗位/高/无标记）为空')
    assert.ok(r1.backup && existsSync(r1.backup), '迁移前备份已落盘')
    assert.match(r1.backup, /index\.md\.bak-\d{8}$/)

    const after1 = await readFile(file, 'utf8')
    const lines = after1.split('\n')
    assert.equal(lines.filter((l) => l.includes('**K-1')).length, 1)
    assert.ok(lines[lines.indexOf(lines.find((l) => l.includes('**K-1'))) + 1].includes('<!-- tags: dev -->'), '每条 bullet 下一行紧跟 tags 属性')
    assert.ok(after1.includes('<!-- tags: dev, qa, release -->'), '复合标记展开为三个 tags')
    assert.equal((after1.match(/<!-- tags:/g) || []).length, 5, '全部条目都带 tags 属性（含空）')
    assert.ok(lines.some((l) => l.includes('（dev）测试先行')), 'title 原文保留（岗位标记不被删除）')
    assert.notEqual(after1, before)

    // idempotent: second run changes nothing and writes no second backup
    const backupsAfterFirst = (await readdir(dir)).filter((f) => f.startsWith('index.md.bak-'))
    const r2 = await migrateLessonTags(ws)
    assert.equal(r2.changed, 0, '重复跑零变化')
    assert.equal(r2.total, 5); assert.deepEqual([r2.tagged, r2.empty], [2, 3])
    assert.equal(r2.backup, null, '无变化时不写新备份')
    assert.equal(await readFile(file, 'utf8'), after1, '文件字节级不变')
    assert.deepEqual((await readdir(dir)).filter((f) => f.startsWith('index.md.bak-')), backupsAfterFirst, '备份不重复')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('11.5 匹配切换：tags 命中岗位加权（title 无标记也命中）；不相关岗位不得分', async () => {
  const ws = await tmpWs()
  try {
    await writeFile(join(ws, 'tickets', '_lessons', 'index.md'), [
      '# 经验库', '',
      '<!-- WI-2099-0001:begin -->', '## WI-2099-0001 — t', '', 'squad=solo size=S repo=/nope/other', '',
      '- **K-2 测试先行**：先写失败测试再实现',
      '  <!-- tags: dev -->',
      '- **K-3 发布纪律**：tag 严格等于清单',
      '  <!-- tags: release -->',
      '', '<!-- WI-2099-0001:end -->', '',
    ].join('\n'))
    // header squad=solo / repo=other 不与查询重叠（repo 基名避开字段标签 "repo="）；type=bug 与 title 也不重叠 → 唯一得分来源只能是 tags
    const hints = await relevantLessons(ws, { squad: 'standard', type: 'bug', repo: '/nonexistent/zzz', roles: ['dev'] })
    assert.ok(hints.some((x) => x.id === 'K-2'), 'tags:dev 命中 roles:[dev]')
    assert.equal(hints.some((x) => x.id === 'K-3'), false, 'tags:release 对 roles:[dev] 不得分')
    const byQa = await relevantLessons(ws, { squad: 'standard', type: 'bug', repo: '/nonexistent/zzz', roles: ['qa'] })
    assert.equal(byQa.length, 0, '岗位不交叉时两条都不得分')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('11.5 无 tags 回退：旧条目（仅 title 标记）仍按岗位命中（渐进兼容）', async () => {
  const ws = await tmpWs()
  try {
    await writeLegacyIndex(ws, [{ id: 'WI-2099-0001', bullets: [
      '- **K-1 （dev）旧格式经验**：迁移前形状，无 tags 属性',
      '- **K-2 （qa）另一岗位经验**：同上',
    ] }])
    const hints = await relevantLessons(ws, { squad: 'standard', type: 'bug', repo: '/nonexistent/zzz', roles: ['dev'] })
    assert.ok(hints.some((x) => x.id === 'K-1' && /旧格式/.test(x.title)), '无 tags 属性回退 title 匹配仍命中')
    assert.equal(hints.some((x) => x.id === 'K-2'), false)
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('11.5 promote：tags 指定岗位（不向全部角色扩散）；title 标记路径语义不变', async () => {
  const fakeHome = await mkdtemp(join(tmpdir(), 'aw-tags-promote-'))
  const realHome = process.env.HOME
  process.env.HOME = fakeHome
  const ws = await tmpWs()
  try {
    // sandbox two role skills; if promotion targets the WRONG role (e.g. falls back to all roles) the assertion fails
    for (const dh of ['aw-dev', 'aw-qa']) {
      const skillDir = join(fakeHome, '.dsh', 'digital-humans', dh, 'skills', 's')
      await mkdir(skillDir, { recursive: true })
      await writeFile(join(skillDir, 'SKILL.md'), '---\nname: s\ndescription: x\n---\n\n## 常见坑速查（来自 lessons）\n')
    }
    // ticket 1: legacy shape (title marker, no tags attr) — first occurrence
    // ticket 2: migrated shape (same normalized title + explicit tags [qa]) — recurrence promotes ONLY into aw-qa
    await writeLegacyIndex(ws, [
      { id: 'WI-2099-0001', bullets: ['- **K-1 （qa）测试挂起**：记得 t.after'] },
      { id: 'WI-2099-0002', bullets: ['- **K-1 （qa）测试挂起**：又忘了 t.after', '  <!-- tags: qa -->'] },
    ])
    const p = await promoteRecurringLessons(ws, 'WI-2099-0002')
    assert.equal(p.promoted.length, 1, 'qa-skill only')
    assert.deepEqual(p.promoted[0].skill, 'aw-qa/s', 'tags 指定岗位：写入 aw-qa')
    const qaSkill = await readFile(join(fakeHome, '.dsh', 'digital-humans', 'aw-qa', 'skills', 's', 'SKILL.md'), 'utf8')
    const devSkill = await readFile(join(fakeHome, '.dsh', 'digital-humans', 'aw-dev', 'skills', 's', 'SKILL.md'), 'utf8')
    assert.ok(qaSkill.includes('flywheel: 测试挂起') && qaSkill.includes('又忘了 t.after'))
    assert.equal(devSkill.includes('flywheel'), false, '未扩散到 aw-dev（tags 为准，不再全员广播）')

    // tags WITHOUT any title marker: recurrence promotes into exactly the tagged role
    await writeLegacyIndex(ws, [
      { id: 'WI-2099-0003', bullets: ['- **K-7 无标记经验**：首次出现'] },
      { id: 'WI-2099-0004', bullets: ['- **K-7 无标记经验**：再次出现', '  <!-- tags: dev -->'] },
    ])
    const p2 = await promoteRecurringLessons(ws, 'WI-2099-0004')
    assert.deepEqual(p2.promoted.map((x) => x.skill), ['aw-dev/s'], 'title 无标记时 tags 是唯一岗位来源')
    const devSkill2 = await readFile(join(fakeHome, '.dsh', 'digital-humans', 'aw-dev', 'skills', 's', 'SKILL.md'), 'utf8')
    assert.ok(devSkill2.includes('flywheel: 无标记经验'))
    const qaSkill2 = await readFile(join(fakeHome, '.dsh', 'digital-humans', 'aw-qa', 'skills', 's', 'SKILL.md'), 'utf8')
    assert.equal(qaSkill2.includes('无标记经验'), false)
  } finally {
    process.env.HOME = realHome
    await rm(fakeHome, { recursive: true, force: true })
    await rm(ws, { recursive: true, force: true })
  }
})

test('11.5 indexLessons 写回自动带 tags（新经验入库即结构化；再索引字节级幂等）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-tags-idx-'))
  await mkdir(join(ws, 'tickets'), { recursive: true })
  await mkdir(join(ws, 'squads'), { recursive: true })
  await writeFile(join(ws, 'squads', 'quickfix.yaml'), 'steps:\n  - implement\nroles:\n  - dev\n  - qa\n  - release\n')
  try {
    const { initTicket, loadSquads } = await import('../lib/ticket-store.js')
    const r = await initTicket(ws, await loadSquads(join(ws, 'squads')), { id: 'WI-2099-0001', title: 't', squad: 'quickfix', repo: REPO, body: 'b' })
    await writeFile(join(r.dir, 'evidence', 'lessons.md'), '# L\n- **K-1 （dev）测试先行**：先写失败测试\n- **P-1 无标记条目**：普通经验\n')
    await indexLessons(ws, 'WI-2099-0001')
    const file = join(ws, 'tickets', '_lessons', 'index.md')
    const t1 = await readFile(file, 'utf8')
    assert.ok(t1.includes('- **K-1 （dev）测试先行**：先写失败测试\n  <!-- tags: dev -->'), 'bullet 下一行紧跟 tags 属性')
    assert.equal((t1.match(/<!-- tags:/g) || []).length, 2, '全部条目带 tags（无标记为空）')
    await indexLessons(ws, 'WI-2099-0001')
    assert.equal(await readFile(file, 'utf8'), t1, '再索引字节级不变（写回幂等）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
