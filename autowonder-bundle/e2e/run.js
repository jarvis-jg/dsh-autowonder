/**
 * WI-2026-0106 — Playwright 看板冒烟：六页签逐个断言关键 UI 锚点在场，每页签截图留证。
 *
 * 用法：npm run e2e（等价 node e2e/run.js）；--out <dir> 自定义截图输出目录（默认
 * e2e/.output，gitignore）。突变代证：AW_E2E_MUTATE=1 时把工单页签的一个断言锚点故意改坏，
 * 运行必须红（AC2 证据；普通运行勿开）。
 *
 * 覆盖面（页签→UI 映射按 client.js 实读：0067 把项目/模式页签整体迁入工单配置页分区①）：
 *   1 工单（看板主体 + KPI + 六泳道）        2 经验（经验库 + 汇总行 + K/P 计数）
 *   3 待办池（S 表条目）                     4 项目（配置页分区①，fixture 项目卡）
 *   5 模式（配置页分区①，fixture 模式卡）    6 配置（页头 + autowonder.json 回显 + 分区②③）
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

import { chromium } from 'playwright'

import { makeFixtureWorkspace, removeFixtureWorkspace } from './fixture.js'
import { startHarness } from './harness.js'

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const MUTATE = process.env.AW_E2E_MUTATE === '1'
const argOut = (() => {
  const i = process.argv.indexOf('--out')
  return i >= 0 ? process.argv[i + 1] : undefined
})()
const OUT_DIR = resolve(argOut || join(E2E_DIR, '.output'))

const STEP = (msg) => console.log(`[e2e] ${msg}`)
let assertionCount = 0
const ok = (desc) => { assertionCount += 1; STEP(`✓ ${desc}`) }

/** 断言元素可见（自动等待），支持突变代证。 */
async function visible(page, selector, desc, mutateSelector) {
  await page.waitForSelector(MUTATE && mutateSelector ? mutateSelector : selector, { state: 'visible', timeout: 15000 })
  ok(desc)
}

/** 断言文本在场（容器内 waitForFunction，文本精确等值）。 */
async function textAt(page, selector, expected, desc) {
  // MUT- needle 分支（0106 P-2 留观 → 0114 ②注释收口）：预留给「文本突变」型突变代证——desc 以
  // MUT- 前缀触发时断言串替换为破坏串；当前突变仅由 visible 的 mutateSelector 驱动，本分支暂为
  // 死代码，保留以支撑后续文本突变脚本扩展（勿删，删则扩展点消失）。
  const needle = MUTATE && desc.startsWith('MUT-') ? `${expected}（突变破坏串）` : expected
  await page.waitForFunction(
    ([sel, want]) => {
      const el = document.querySelector(sel)
      return !!el && el.textContent.trim() === want
    },
    [selector, needle], { timeout: 15000 },
  )
  ok(desc)
}

async function clickTab(page, name, desc) {
  await page.getByRole('tab', { name }).click()
  ok(desc)
}

async function main() {
  let ws = null
  let harness = null
  let browser = null
  let browserStrategy = '未启动'
  const startedAt = new Date().toISOString()
  let failed = null
  let prevDataDir // WI-2026-0110：AUTOWONDER_DATA_DIR 原值（finally 恢复用）
  try {
    // ── fixture + harness（tmp 最小工作区，绝不触碰真实工作区数据）──
    await rm(OUT_DIR, { recursive: true, force: true }) // 幂等：重跑不残留旧截图
    await mkdir(OUT_DIR, { recursive: true })
    ws = await makeFixtureWorkspace()
    STEP(`fixture workspace: ${ws}`)
    // WI-2026-0110 — 全局配置单源：e2e 必须锚 tmp 数据目录（否则迁移/保存会写真实 bundle .data）。
    // 数据目录放 fixture 内 → finally rm(ws) 一并焚毁；prev 恢复保证并发进程零串扰。
    prevDataDir = process.env.AUTOWONDER_DATA_DIR
    process.env.AUTOWONDER_DATA_DIR = join(ws, '.aw-e2e-data')
    harness = await startHarness({ workspace: ws })
    STEP(`harness: ${harness.url}`)

    // ── 浏览器策略：优先系统 Chrome channel（不下载二进制）；失败回退已安装的 chromium ──
    try {
      browser = await chromium.launch({ channel: 'chrome', headless: true })
      browserStrategy = 'system Chrome (channel=chrome)'
    } catch (e) {
      STEP(`system Chrome 不可用（${String(e.message || e).split('\n')[0]}），回退 bundled chromium`)
      browser = await chromium.launch({ headless: true })
      browserStrategy = 'bundled chromium（需先 npx playwright install chromium，见 README）'
    }
    STEP(`browser: ${browserStrategy}`)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
    const page = await context.newPage()
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(String(err)))

    await page.goto(harness.url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('html[data-boot="ready"]', { timeout: 30000 })
    ok('harness 页面启动（真 client.js + 真 React 渲染）')

    /* ── 页签 1：工单（看板主体，fixture 3 张票）── */
    await textAt(page, '#panel-autowonder .aw-title', 'IT 交付工单看板', '页头标题「IT 交付工单看板」在场')
    await visible(page, '#panel-autowonder .aw-tabs', '页签条（tablist）在场')
    await textAt(page, '#panel-autowonder [role="tab"][aria-selected="true"]', '工单', '当前页签=工单')
    await visible(page, '#panel-autowonder .aw-kpis .aw-kpi', 'KPI 卡片在场', '.aw-kpis-突变坏锚点')
    await visible(page, '#panel-autowonder .aw-lanes .aw-lane', '看板泳道在场')
    await visible(page, '#panel-autowonder .aw-lane-card', '看板工单卡（LaneCard）在场')
    await page.waitForFunction(() => {
      const ids = [...document.querySelectorAll('#panel-autowonder .aw-lane-card .aw-id')]
      return ['WI-2099-0001', 'WI-2099-0002', 'WI-2099-0003'].every((id) => ids.some((el) => el.textContent === id))
    }, undefined, { timeout: 15000 })
    ok('fixture 三张工单卡（WI-2099-0001/2/3）全部在场')
    ok('工单页签断言全过')
    await page.screenshot({ path: join(OUT_DIR, 'tab-1-tickets.png'), fullPage: true })

    /* ── 页签 2：经验 ── */
    await clickTab(page, '经验', '切到经验页签')
    await textAt(page, '#panel-autowonder .aw-title-sm', '经验库', '经验库标题在场')
    await textAt(page, '#panel-autowonder .aw-sumline', '共 2 条经验', '汇总行=fixture 2 条经验（K+P）')
    await page.waitForFunction(() => {
      const tags = [...document.querySelectorAll('#panel-autowonder .aw-card .aw-tag')]
      return tags.some((t) => t.textContent === 'K ×1') && tags.some((t) => t.textContent === 'P ×1')
    }, undefined, { timeout: 15000 })
    ok('经验卡 K ×1 / P ×1 计数在场')
    await page.screenshot({ path: join(OUT_DIR, 'tab-2-lessons.png'), fullPage: true })

    /* ── 页签 3：待办池 ── */
    await clickTab(page, '待办池', '切到待办池页签')
    await textAt(page, '#panel-autowonder .aw-title-sm', '待办池', '待办池标题在场')
    await textAt(page, '#panel-autowonder li.assumption .id', 'S-1', '待消化条目 S-1 在场')
    await page.waitForFunction(() => {
      const rows = [...document.querySelectorAll('#panel-autowonder li.assumption')]
      return rows.length === 2 && rows.every((r) => r.textContent.includes('e2e fixture 待消化条目'))
    }, undefined, { timeout: 15000 })
    ok('待办池 S 表 fixture 2 条在场')
    await page.screenshot({ path: join(OUT_DIR, 'tab-3-backlog.png'), fullPage: true })

    /* ── 页签 4/5/6：工单配置页（项目 / 模式 / 配置三分区）── */
    await page.evaluate(() => window.__aw.show('autowonder-settings'))
    ok('切到工单配置面板（宿主侧栏路由仿真）')
    await textAt(page, '#panel-autowonder-settings .aw-title', '工单配置', '配置页页头「工单配置」在场')
    await visible(page, '#panel-autowonder-settings .aw-pill', 'autowonder.json 回显徽章在场')

    /* 页签 4：项目（分区①左） */
    await textAt(page, '#panel-autowonder-settings .aw-sec h3', '项目配置', '分区①项目配置标题在场')
    await textAt(page, '#panel-autowonder-settings .aw-card .aw-id', 'e2e-fixture', 'fixture 项目卡在场')
    // WI-2026-0110 — 按模式分组端到端：fixture 唯一项目读侧迁移绑 'it'；modes.json 只有 e2e-mode
    // 但 loadModes 缺省种子补种 it（0057 语义）→ 项目落「IT 交付模式」组（组序=数组序，种子在前）；
    // 未分组区不渲染（绑定有效）。
    await textAt(page, '#panel-autowonder-settings .aw-pgroup-head .aw-title-sm', 'IT 交付模式', '项目面板按模式分组：组头=模式名（迁移绑定生效）')
    await page.waitForFunction(() => ![...document.querySelectorAll('#panel-autowonder-settings .aw-pgroup-head .aw-title-sm')]
      .some((el) => el.textContent === '未分组'), undefined, { timeout: 15000 })
    ok('绑定有效 → 未分组区不渲染')
    await page.screenshot({ path: join(OUT_DIR, 'tab-4-projects.png'), fullPage: true })

    /* 页签 5：模式（分区①右） */
    await page.waitForFunction(() => [...document.querySelectorAll('#panel-autowonder-settings .aw-sec h3')]
      .some((el) => el.textContent === '模式管理'), undefined, { timeout: 15000 })
    ok('分区①模式管理标题在场')
    await page.waitForFunction(() => {
      const ids = [...document.querySelectorAll('#panel-autowonder-settings .aw-card .aw-id')]
      return ids.some((el) => el.textContent === 'e2e-mode')
    }, undefined, { timeout: 15000 })
    ok('fixture 模式卡（e2e-mode）在场')
    await page.screenshot({ path: join(OUT_DIR, 'tab-5-modes.png'), fullPage: true })

    /* 页签 6：配置（页头 + 分区②并发度 + 分区③排序） */
    await textAt(page, '#panel-autowonder-settings .aw-pill', '全局配置', '配置值源 pill=「全局配置」（WI-2026-0110 全局单源）')
    await page.waitForFunction(() => {
      const input = document.querySelector('#panel-autowonder-settings input[type="number"]')
      return !!input && input.value === '7'
    }, undefined, { timeout: 15000 })
    ok('分区②并发度回显=fixture 值 7')
    await page.waitForFunction(() => {
      const sels = [...document.querySelectorAll('#panel-autowonder-settings select.aw-select')]
      return sels.length >= 2 && sels[0].value === 'id' && sels[1].value === 'desc'
    }, undefined, { timeout: 15000 })
    ok('分区③默认排序回显=id / desc')
    await page.screenshot({ path: join(OUT_DIR, 'tab-6-settings.png'), fullPage: true })

    // 全局：页面无未捕获异常
    assert.equal(pageErrors.length, 0, `页面未捕获异常：${pageErrors.join(' | ')}`)
    ok('全程零 pageerror')

    // ── 产物清单落盘（QA 复跑核对用）──
    const summary = {
      startedAt, finishedAt: new Date().toISOString(), mutate: MUTATE,
      browser: browserStrategy, harnessUrl: harness.url,
      tabs: ['工单', '经验', '待办池', '项目', '模式', '配置'],
      assertions: assertionCount,
      screenshots: ['tab-1-tickets.png', 'tab-2-lessons.png', 'tab-3-backlog.png', 'tab-4-projects.png', 'tab-5-modes.png', 'tab-6-settings.png'],
    }
    await writeFile(join(OUT_DIR, 'summary.json'), JSON.stringify(summary, null, 1))
    STEP(`全部断言通过：${assertionCount} 条 / 6 页签 / 截图 6 张 → ${OUT_DIR}`)
  } catch (err) {
    failed = err
    const isMutation = MUTATE
    console.error(`\n[e2e] ${isMutation ? '[MUTATION] 预期失败（突变代证）' : 'FAILED'}: ${String((err && err.message) || err)}`)
    if (isMutation) console.error('[e2e] [MUTATION] 断言锚点被故意改坏 → e2e 红 = AC2 证据。还原锚点后普通运行应绿。')
    if (!isMutation && err && err.stack) console.error(err.stack)
  } finally {
    // ── finally 清理（AC5：进程 / 端口 / tmp 零残留）──
    try { if (typeof prevDataDir === 'undefined') delete process.env.AUTOWONDER_DATA_DIR; else process.env.AUTOWONDER_DATA_DIR = prevDataDir } catch { /* 已死 */ }
    try { if (browser) await browser.close() } catch { /* 已死 */ }
    let harnessClosed = false
    try { if (harness) { await harness.close(); harnessClosed = true } } catch { /* 已死 */ }
    try { await removeFixtureWorkspace(ws) } catch { /* 已死 */ }
    if (harness) {
      let portFree = false
      try { await fetch(`${harness.url}__e2e/health`, { signal: AbortSignal.timeout(1500) }); portFree = false } catch { portFree = true }
      STEP(`清理核对：服务已关=${harnessClosed}，端口已释放=${portFree}，fixture 已删（${ws || 'n/a'}）`)
      assert.ok(harnessClosed, 'harness 服务未正常关闭')
      assert.ok(portFree, 'harness 端口未释放')
    }
  }
  if (failed) process.exit(1)
}

main()
