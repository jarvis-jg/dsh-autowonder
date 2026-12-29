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
 */
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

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
