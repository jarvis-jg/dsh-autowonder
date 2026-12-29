/**
 * WI-2026-0110 — 运行时实证 probe（AC1）：镜像真实注册表 × 两种顺序 × 真 routes.js + 真 client.js。
 *
 * 镜像源（**只读**，~/Users/twelve/.dsh/storages/workspace.json 实读转写，绝不写回）：
 * - 工作区① dsh-workspace（40d12e54…）env→ /Volumes/.../dsh-workspace（有 tickets/projects/modes/autowonder.json）
 * - 工作区② kq-workspace（840ff34a…）env→ /Volumes/.../kq-workspace（仅 tickets/，无 projects.json）
 * - global.defaultWorkspaceId=2bd42e26… **空悬**（不匹配任何已列工作区）→ mock default() 返回 undefined（镜像宿主真实语义）
 *
 * 两种顺序各跑一遍：dsh-first（真实持久序）/ kq-first（假设翻转序）。每序四件实证：
 * ① board-all groups 顺序与 groups[0].workspace 归属
 * ② deps.defaultWorkspace() 解析值归属
 * ③ GET /projects?workspace=groups[0] 响应（几条项目）
 * ④ Playwright 渲染真 client.js：配置页「项目」面板显示几条卡、面板是否标明工作区
 *
 * fixture 全部 tmp 合成（绝不触碰真实工作区/注册表文件）；用后即焚。
 * 运行：node e2e/probe-registry.js --out <dir>
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

import { startHarness } from './harness.js'

const E2E_DIR = fileURLToPath(new URL('.', import.meta.url))
const argOut = (() => {
  const i = process.argv.indexOf('--out')
  return i >= 0 ? process.argv[i + 1] : undefined
})()
// --order dsh-first|kq-first：单序模式（独立进程跑——client.js 的 ESM import 每个 node 进程只
// 执行一次，两序同进程会「bundle client.js 未捕获」）。缺省=两序各起一个自身子进程再合并。
const argOrder = (() => {
  const i = process.argv.indexOf('--order')
  return i >= 0 ? process.argv[i + 1] : undefined
})()
const OUT_DIR = resolve(argOut || join(E2E_DIR, '.probe-output'))
const STEP = (msg) => console.log(`[probe] ${msg}`)

const NOW = '2026-12-29T12:00:00+08:00'
const fm = (id, title) => ['---', `id: ${id}`, `title: "${title}"`, 'type: feature', 'squad: standard', 'mode: it',
  'size: M', 'status: implementing', 'assignee: dev', 'step: implement', 'priority: P2',
  'repo: /tmp/aw-probe-repo', `branch: aw/${id}`, 'project: probe', `created: ${NOW}`, `updated: ${NOW}`, '---', '',
  '## 背景', '', 'probe fixture 工单（自动生成，用后即焚）。', ''].join('\n')

/** dsh-like：镜像真实 dsh-workspace 数据面（tickets×3 + squads + projects.json×1 + modes.json(it) + autowonder.json） */
const DSH_PROJECTS = [{ id: 'autowonder', name: 'AutoWonder 平台', repo: '/tmp/aw-probe-repo', prodBranch: 'main',
  preview: { port: 0, install: '', build: '', test: 'cd autowonder-bundle && npm test', start: '', health: '' },
  createdAt: '2026-12-26T19:45:58+08:00', updatedAt: '2026-12-26T19:45:58+08:00' }]
const DSH_MODES = [{ id: 'it', name: 'IT 交付模式', enabled: true, dispatcher: 'aw-dispatcher',
  roles: ['aw-pm', 'frontend-dev', 'backend-dev', 'aw-reviewer', 'aw-qa', 'aw-release'],
  roleBindings: { pm: 'aw-pm', dev: 'backend-dev', reviewer: 'aw-reviewer', qa: 'aw-qa', release: 'aw-release' },
  squads: ['solo', 'quickfix', 'dev-review', 'standard', 'fullchain'], builtin: false,
  carrier: { type: 'ticket' }, entry: '看板或会话直呼调度员' }]
const SQUAD = { name: 'standard', steps: ['clarifying', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'],
  roles: ['pm', 'dev', 'reviewer', 'qa', 'release'] }

/** 建两个镜像 fixture 工作区，返回 { dsh, kq }。 */
async function makeMirrorWorkspaces(root) {
  const dsh = join(root, 'dsh-workspace')
  const kq = join(root, 'kq-workspace')
  const { mkdir: mk } = await import('node:fs/promises')
  await mk(join(dsh, 'tickets', 'WI-2099-0001'), { recursive: true })
  await mk(join(dsh, 'tickets', 'WI-2099-0002'), { recursive: true })
  await mk(join(dsh, 'tickets', 'WI-2099-0003'), { recursive: true })
  await mk(join(dsh, 'squads'), { recursive: true })
  await mk(join(kq, 'tickets', 'WI-2099-0110'), { recursive: true })
  const w = (f, s) => writeFile(f, s)
  await w(join(dsh, 'tickets', 'WI-2099-0001', 'TICKET.md'), fm('WI-2099-0001', 'probe fixture 开发中工单'))
  await w(join(dsh, 'tickets', 'WI-2099-0002', 'TICKET.md'), fm('WI-2099-0002', 'probe fixture 待处理工单'))
  await w(join(dsh, 'tickets', 'WI-2099-0003', 'TICKET.md'), fm('WI-2099-0003', 'probe fixture 阻塞工单'))
  await w(join(dsh, 'projects.json'), JSON.stringify(DSH_PROJECTS, null, 2))
  await w(join(dsh, 'modes.json'), JSON.stringify(DSH_MODES, null, 2))
  await w(join(dsh, 'autowonder.json'), JSON.stringify({ concurrency: 7 }, null, 2))
  await w(join(dsh, 'squads', 'standard.json'), JSON.stringify(SQUAD, null, 2))
  await w(join(kq, 'tickets', 'WI-2099-0110', 'TICKET.md'), fm('WI-2099-0110', 'probe fixture 口腔科侧工单'))
  return { dsh, kq }
}

/** 镜像真实注册表（真实 id/title/envId + defaultWorkspaceId 空悬），order 决定 list() 顺序。 */
function mkRegistry({ dsh, kq }, order) {
  const W = {
    dsh: { id: '40d12e54-c1e0-4950-ab48-92e8c6b14867', title: 'dsh-workspace', defaultEnvironmentId: 'aba69708-47e1-4c22-9533-ed78391300c1', dir: dsh },
    kq: { id: '840ff34a-36b3-48d7-a73b-6592d9e25696', title: 'kq-workspace', defaultEnvironmentId: 'f635662b-8774-4372-8162-e7163d9142f8', dir: kq },
  }
  const envDirs = Object.fromEntries(Object.values(W).map((w) => [w.defaultEnvironmentId, w.dir]))
  return {
    // 镜像真实宿主 WorkspaceRegistry.list()：持久 workspaceIds 顺序（order 参数）
    list: () => order.map((k) => W[k]),
    environments: { mainDirectory: (envId) => envDirs[envId] },
    // 镜像真实 default()：global.defaultWorkspaceId 空悬 → entities.get(未知id)=undefined，不回退
    default: async () => undefined,
  }
}

const which = (path, dirs) => (path === dirs.dsh ? 'dsh' : path === dirs.kq ? 'kq' : String(path))

async function runOrder(name, order, dirs, browser) {
  STEP(`===== 顺序 ${name}: ${order.join(' → ')} =====`)
  // WI-2026-0110 fix 起：/config 为全局单源（读触发迁移）——probe 必须锚 tmp 数据目录，
  // 绝不让仿真宿主把迁移写进真实 bundle .data（只读镜像纪律）。
  const prevDataDir = process.env.AUTOWONDER_DATA_DIR
  process.env.AUTOWONDER_DATA_DIR = join(dirs.dsh, '.aw-probe-data')
  const harness = await startHarness({ workspace: dirs.dsh, registry: mkRegistry(dirs, order) })
  const out = { order, groupsOrder: null, groups0: null, defaultWorkspace: null, defaultWsWhich: null, projectsCount: null, projectIds: [], panelCards: null, panelWorkspaceLabel: null, screenshot: null }
  try {
    // ② defaultWorkspace() 解析（真 defaultDeps 直调；0110 起 async 契约——await 兼容同步/异步值）
    const dw = await harness.deps.defaultWorkspace()
    out.defaultWorkspace = typeof dw === 'string' ? dw : String(dw)
    out.defaultWsWhich = which(out.defaultWorkspace, dirs)

    // ① board-all groups 顺序与 groups[0] 归属
    const board = await (await fetch(`${harness.url}autowonder/board-all`)).json()
    out.groupsOrder = (board.groups || []).map((g) => which(g.workspace, dirs))
    out.groups0 = which(board.groups?.[0]?.workspace || '', dirs)

    // ③ /projects?workspace=groups[0]
    const proj = await (await fetch(`${harness.url}autowonder/projects?workspace=${encodeURIComponent(board.groups?.[0]?.workspace || '')}`)).json()
    out.projectsCount = Array.isArray(proj.projects) ? proj.projects.length : null
    out.projectIds = (proj.projects || []).map((p) => p.id)

    // ④ Playwright 渲染真 client.js：配置页项目面板
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
    const page = await context.newPage()
    await page.goto(harness.url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('html[data-boot="ready"]', { timeout: 30000 })
    await page.evaluate(() => window.__aw.show('autowonder-settings'))
    await page.waitForFunction(() => {
      const secs = [...document.querySelectorAll('#panel-autowonder-settings .aw-sec')]
      return secs.some((s) => s.querySelector('h3')?.textContent === '项目配置')
    }, undefined, { timeout: 20000 })
    await page.waitForTimeout(1200) // 面板异步加载拍
    out.panelCards = await page.evaluate(() => {
      const sec = [...document.querySelectorAll('#panel-autowonder-settings .aw-sec')]
        .find((s) => s.querySelector('h3')?.textContent === '项目配置')
      return sec ? sec.querySelectorAll('.aw-card .aw-id').length : null
    })
    out.panelWorkspaceLabel = await page.evaluate(() => {
      const sec = [...document.querySelectorAll('#panel-autowonder-settings .aw-sec')]
        .find((s) => s.querySelector('h3')?.textContent === '项目配置')
      if (!sec) return null
      const txt = sec.textContent || ''
      return /dsh-workspace|kq-workspace|工作区/.test(txt)
    })
    const shot = join(OUT_DIR, `probe-${name}-settings.png`)
    await page.screenshot({ path: shot, fullPage: true })
    out.screenshot = shot
    await context.close()
    STEP(`①groups=${out.groupsOrder.join(',')} groups0=${out.groups0} ②default=${out.defaultWsWhich} ③projects=${out.projectsCount}(${out.projectIds.join(',') || '∅'}) ④panelCards=${out.panelCards} wsLabel=${out.panelWorkspaceLabel}`)
  } finally {
    await harness.close()
    if (prevDataDir === undefined) delete process.env.AUTOWONDER_DATA_DIR
    else process.env.AUTOWONDER_DATA_DIR = prevDataDir
  }
  return out
}

async function main() {
  // 两序必须各起独立进程（见 --order 注释）：缺省时 spawn 自身两次再合并。
  if (!argOrder) {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const run = promisify(execFile)
    const self = fileURLToPath(import.meta.url)
    for (const order of ['dsh-first', 'kq-first']) {
      STEP(`spawn 自身子进程：--order ${order}`)
      await run(process.execPath, [self, '--order', order, '--out', OUT_DIR], { stdio: 'inherit' })
    }
    // 合并两序结果
    const { readFile } = await import('node:fs/promises')
    const merged = { startedAt: new Date().toISOString(), orders: {} }
    for (const order of ['dsh-first', 'kq-first']) {
      merged.orders[order] = JSON.parse(await readFile(join(OUT_DIR, `results-${order}.json`), 'utf8')).orders[order]
    }
    merged.finishedAt = new Date().toISOString()
    await writeFile(join(OUT_DIR, 'results.json'), JSON.stringify(merged, null, 2))
    STEP(`probe 完成（两序合并）→ ${join(OUT_DIR, 'results.json')}`)
    return
  }
  let root = null
  let browser = null
  const order = argOrder === 'dsh-first' ? ['dsh', 'kq'] : ['kq', 'dsh']
  const results = { startedAt: new Date().toISOString(), mirror: { globalDefaultWorkspaceId: '2bd42e26-c77b-4d00-9cd0-913e38a6f3d5（空悬，真实值镜像，只读）' }, orders: {} }
  try {
    await mkdir(OUT_DIR, { recursive: true })
    root = await mkdtemp(join(tmpdir(), 'aw-probe-'))
    const dirs = await makeMirrorWorkspaces(root)
    STEP(`fixture workspaces: ${dirs.dsh} | ${dirs.kq}`)
    try { browser = await chromium.launch({ channel: 'chrome', headless: true }) } catch { browser = await chromium.launch({ headless: true }) }
    results.orders[argOrder] = await runOrder(argOrder, order, dirs, browser)
    results.finishedAt = new Date().toISOString()
    await writeFile(join(OUT_DIR, `results-${argOrder}.json`), JSON.stringify(results, null, 2))
    STEP(`probe 完成（${argOrder}）→ results-${argOrder}.json`)
  } finally {
    if (browser) { try { await browser.close() } catch { /* 已死 */ } }
    if (root) await rm(root, { recursive: true, force: true })
    STEP(`tmp fixture 已焚（${root || 'n/a'}）`)
  }
}

main().catch((err) => { console.error('[probe] FAILED:', err); process.exit(1) })
