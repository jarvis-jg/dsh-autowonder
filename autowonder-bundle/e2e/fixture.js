/**
 * WI-2026-0106 — tmp 最小工作区 fixture（e2e 专用，绝不触碰真实工作区数据）。
 *
 * 内容面（对齐六个页签的数据读取路径，锚点全部从源码实读提取）：
 * - tickets/WI-2099-000{1,2,3}/TICKET.md  frontmatter 仿 test/fixtures/frontmatter-sample.md
 *   契约（Wi-2099 段位是测试专用保留段位，见 test/workspace-e2e.test.js 先例）
 * - tickets/_lessons/index.md             一条 K + 一条 P（extractLessons 解析契约格式）
 * - tickets/_backlog.md                   待消化 S 表 2 条（parseBacklog 契约格式）
 * - projects.json / modes.json            各 1 条（面板列表非空断言）
 * - squads/standard.json                  看板分组需要 squads 可加载
 * - autowonder.json                       配置页分区②③回显（并发度 7）
 * - WI-2027-0005 — admin 真源树只读拷贝（联调后 E1-E5 吃真实数据）：.agents/roles/*.md（14 角色）、
 *   .dsh/skills/<dir>/SKILL.md（24 包；references 无 SKILL.md → resource 口径保留）、squads/*.yaml
 *   （5 文件真源）——拷贝源=bundle 所在工作区根（本仓 layout），只读不触碰真实数据；真源树在场时
 *   撤 fixture 自建 standard.json（避免文件源 6/内置 3 破坏 4 内置+5 文件=9 的 AC-9 对账）。
 */
import { copyFile, mkdir, readdir, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

/** bundle 所在工作区根（e2e/ 的上一级再上一级）——admin 真源树锚点。 */
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')

/**
 * WI-2027-0005 — admin 三真源树只读拷贝进 fixture（逐字节副本，sizeBytes 与真源一致）。
 * 真源树缺席（外来环境）时静默跳过 → 回落 0004 合成锚点语义，既有断言面不炸。
 * @returns {Promise<number>} 拷贝文件数（诊断用，0=真源缺席走合成回落）。
 */
async function enrichAdminTrees(ws) {
  let copied = 0
  for (const [rel, filter] of [
    ['.agents/roles', (f) => f.endsWith('.md')],
    ['squads', (f) => /\.(ya?ml)$/i.test(f)],
  ]) {
    const srcDir = join(REPO_ROOT, rel)
    if (!existsSync(srcDir)) continue
    await mkdir(join(ws, rel), { recursive: true })
    for (const f of await readdir(srcDir)) {
      if (!filter(f)) continue
      await copyFile(join(srcDir, f), join(ws, rel, f))
      copied += 1
    }
  }
  // 技能树：每目录只拷 SKILL.md（skills-store 只读 SKILL.md）；references 无 → resource 口径保留
  const skillsSrc = join(REPO_ROOT, '.dsh/skills')
  if (existsSync(skillsSrc)) {
    const dstRoot = join(ws, '.dsh/skills')
    await mkdir(dstRoot, { recursive: true })
    for (const d of await readdir(skillsSrc, { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      await mkdir(join(dstRoot, d.name), { recursive: true })
      const entry = join(skillsSrc, d.name, 'SKILL.md')
      if (existsSync(entry)) { await copyFile(entry, join(dstRoot, d.name, 'SKILL.md')); copied += 1 }
    }
  }
  // 真源 squads yaml 已落位 → 撤 fixture 自建 standard.json（AC-9 对账：4 内置+5 文件=9）
  if (copied > 0 && existsSync(join(ws, 'squads', 'standard.json'))) {
    await rm(join(ws, 'squads', 'standard.json'))
  }
  return copied
}

const NOW = '2026-12-29T12:00:00+08:00'

const fm = (id, title, status, step, assignee, extra = '') => [
  '---',
  `id: ${id}`,
  `title: "${title}"`,
  'type: feature',
  'squad: standard',
  'mode: it',
  'size: M',
  `status: ${status}`,
  `assignee: ${assignee}`,
  `step: ${step}`,
  'priority: P2',
  `repo: /tmp/aw-e2e-fixture-repo`,
  `branch: aw/${id}`,
  'project: e2e-fixture',
  extra,
  `created: ${NOW}`,
  `updated: ${NOW}`,
  '---',
  '',
  '## 背景',
  '',
  'E2E fixture 工单（自动生成，用后即焚）。',
  '',
].join('\n')

const BACKLOG = [
  '# 待办池',
  '',
  '<!-- 由 autowonder-bundle 维护：文件即状态。受管区块：待消化 / 待专票会话 / 已开票 -->',
  '',
  '## 待消化',
  '',
  '| 优先级 | 规模 | squad | 标题 | 来源 |',
  '|---|---|---|---|---|',
  '| P1 | S | solo | e2e fixture 待消化条目甲 | e2e |',
  '| P2 | S | solo | e2e fixture 待消化条目乙 | e2e |',
  '',
  '## 待专票会话',
  '',
  '| 优先级 | 规模 | 标题 | 说明 |',
  '|---|---|---|---|',
  '',
  '## 已开票',
  '',
].join('\n')

const LESSONS = [
  '<!-- WI-2099-0001:begin -->',
  '## WI-2099-0001 — e2e fixture 经验源票',
  'squad=standard',
  '',
  '- **K-1 测试专用经验标题**：fixture 生成的一条可复用经验（用后即焚）。',
  '  <!-- tags: e2e, fixture -->',
  '- **P-1 测试专用改进建议**：fixture 生成的一条改进建议（用后即焚）。',
  '  <!-- tags: e2e -->',
  '',
  '<!-- WI-2099-0001:end -->',
].join('\n')

const PROJECTS = [{
  id: 'e2e-fixture',
  name: 'E2E Fixture',
  repo: '/tmp/aw-e2e-fixture-repo',
  prodBranch: 'main',
  preview: { port: 0, install: '', build: '', test: '', start: '', health: '' },
}]

const MODES = [{
  id: 'e2e-mode',
  name: 'E2E 模式',
  dispatcher: 'aw-dispatcher',
  roles: ['aw-pm', 'frontend-dev'],
  bindings: { dev: 'frontend-dev' },
  squads: ['standard', 'quickfix'],
  carrier: { type: 'ticket', sizeBasis: 'bytes' },
  entry: '',
  builtin: false,
  enabled: true,
}]

/** 建一个完整 fixture 工作区，返回其根路径。中途失败自清 root（不留半建 tmp）。 */
export async function makeFixtureWorkspace(root) {
  const ws = root || await import('node:fs/promises').then((m) => m.mkdtemp(join(tmpdir(), 'aw-e2e-ws-')))
  try {
    const tickets = join(ws, 'tickets')
    await mkdir(tickets, { recursive: true })
    await mkdir(join(ws, 'squads'), { recursive: true })
    await mkdir(join(tickets, '_lessons'), { recursive: true })

    for (const id of ['WI-2099-0001', 'WI-2099-0002', 'WI-2099-0003']) {
      await mkdir(join(tickets, id), { recursive: true })
    }
    await writeFile(join(tickets, 'WI-2099-0001', 'TICKET.md'), fm('WI-2099-0001', 'e2e fixture 开发中工单', 'implementing', 'implement', 'dev'))
    await writeFile(join(tickets, 'WI-2099-0002', 'TICKET.md'), fm('WI-2099-0002', 'e2e fixture 待处理工单', 'intake', 'clarifying', 'dispatcher'))
    await writeFile(join(tickets, 'WI-2099-0003', 'TICKET.md'), fm('WI-2099-0003', 'e2e fixture 阻塞工单', 'blocked', 'implement', 'dev', 'blocked_reason: e2e fixture 阻塞原因\nblocked_from: implement'))
    await writeFile(join(tickets, '_backlog.md'), BACKLOG)
    await writeFile(join(tickets, '_lessons', 'index.md'), LESSONS)
    await writeFile(join(ws, 'projects.json'), JSON.stringify(PROJECTS, null, 1))
    await writeFile(join(ws, 'modes.json'), JSON.stringify(MODES, null, 1))
    await writeFile(join(ws, 'autowonder.json'), JSON.stringify({ concurrency: 7 }, null, 1))
    await writeFile(join(ws, 'squads', 'standard.json'), JSON.stringify({
      name: 'standard',
      steps: ['clarifying', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'],
      roles: ['pm', 'dev', 'reviewer', 'qa', 'release'],
    }, null, 1))
    await enrichAdminTrees(ws) // WI-2027-0005：admin 真源树（真源缺席静默跳过，回落合成锚点语义）
    return ws
  } catch (err) {
    await rm(ws, { recursive: true, force: true }) // 半建即焚（AC5：失败路径也不残留 tmp）
    throw err
  }
}

/** 删 fixture（用后即焚；幂等——路径不存在时静默）。 */
export async function removeFixtureWorkspace(ws) {
  if (ws) await rm(ws, { recursive: true, force: true })
}
