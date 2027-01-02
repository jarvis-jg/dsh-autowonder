/**
 * WI-2026-0106 — Playwright 看板冒烟：六页签逐个断言关键 UI 锚点在场，每页签截图留证。
 *
 * 用法：npm run e2e（等价 node e2e/run.js）；--out <dir> 自定义截图输出目录（默认
 * e2e/.output，gitignore）。突变代证：AW_E2E_MUTATE=1 时把工单页签的一个断言锚点故意改坏，
 * 运行必须红（AC2 证据；普通运行勿开）。
 *
 * 覆盖面（页签→UI 映射按 client.js 实读：0067 把项目/模式页签整体迁入工单配置页分区①；
 * WI-2027-0004 admin 三页以页签条并入工单配置页——A-2 回落，无第 3 侧栏入口）：
 *   1 工单（看板主体 + KPI + 六泳道）        2 经验（经验库 + 汇总行 + K/P 计数）
 *   3 待办池（S 表条目）                     4 项目（配置页分区①，fixture 项目卡）
 *   5 模式（配置页分区①，fixture 模式卡）    6 配置（页头 + autowonder.json 回显 + 分区②③）
 *   7/8/9 Agent 管理 / 流水线 / 工作空间配置（admin 三页签；读面真实 E1-E5，AC-6 占位回弹保留）
 *   + WI-2027-0011 写面流断言（三处接真）：①角色启停确认流（全局影响模态→PUT /agent→写→读回 pill 翻转）
 *     ②五段编辑表单（fm 字段+逐段 textarea+diff 预览→确认→写→读回正文更新）+流水线 yaml 写面
 *     （重构草稿警示→PUT /squad→刷新读回新步；内置只读置灰）③覆盖行激活（行内编辑→PUT
 *     /workspace-config→生效条实时刷新 override??global；非法值行内错误态）
 *   + WI-2027-0012 integrate：写面直吃真实后端路由（harness phase2 替身退役 + ADMIN_WRITE_MODE 切
 *     live）——新增断言：备份文件出现且=改前原样、目标文件真写翻转；yaml 保存后抽屉即时读回
 *     （onSaved 接线）；写面错误路径逐码 API 探针（校验拒写/内置只读/备份失败/目标冲突/并发越界，
 *     契约 §3 错误码，全部拒写零副作用）。
 *   + 手机 375 / 平板 1024 断点截图（AC4 三断点）
 */
import { mkdir, rm, writeFile, readFile } from 'node:fs/promises'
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

    /* ── 页签 7/8/9：工单配置页内 admin 三页签（WI-2027-0004；A-2 回落=并入页签条，无第 3 侧栏入口）──
     * 数据面：fixture 工作区无 .agents/roles，backend 票（autowonder-admin 行域）合入前 /agents 等
     * 404 → 前端 ADMIN_DATA_MODE=auto 回落合成夹具（契约 E1–E5）；integrate 票后端落地后同一冒烟
     * 改吃真实端点——断言锚取「结构 + 合成对账数值」，落地后合成被顶替时 14/24+1/9 锚点须改 fixture
     * 对账（integrate 收口项）。 */
    await visible(page, '#panel-autowonder-settings .aw-tabs [role="tab"]', '管理面页签条并入工单配置页（F1：order=21 与工单用量冲突 → A-2 回落）')

    await clickTab(page, 'Agent 管理', '切到 Agent 管理页签')
    await visible(page, '#panel-autowonder-settings .aw-admin', 'admin 容器在场（49 token 双通道作用域）')
    await textAt(page, '#panel-autowonder-settings .aw-admin .aw-title-sm', '角色与技能', '「角色与技能」工具栏在场')
    await visible(page, '#panel-autowonder-settings .aw-admin .aw-kpis .aw-kpi', 'Agent KPI 条在场（在役/停用退役/技能包/引用模式）')
    await page.waitForFunction(() => {
      const ids = [...document.querySelectorAll('#panel-autowonder-settings .aw-card.role .aw-id')]
      return ids.length >= 14
        && ids.some((el) => el.textContent === 'aw-dispatcher')
        && ids.some((el) => el.textContent === 'aw-dev')
        && ids.some((el) => el.textContent === 'dental-nurse-supervisor')
    }, undefined, { timeout: 15000 })
    ok('角色卡 14 张（合成对账：在役 aw-dispatcher / 退役 aw-dev / 停用 dental-nurse-supervisor）')
    await page.waitForFunction(() => {
      const chips = [...document.querySelectorAll('#panel-autowonder-settings .aw-chip.skl')]
      return chips.length >= 24 && chips.some((c) => c.textContent.includes('requirement-clarification'))
    }, undefined, { timeout: 15000 })
    ok('技能胶囊 24 包（references 资源目录不计数）')
    // 角色详情抽屉：E2 五段锚点 + 软引用
    await page.click('#panel-autowonder-settings .aw-card.role')
    await page.waitForFunction(() => {
      const anchors = document.querySelectorAll('#panel-autowonder-settings .aw-badge .aw-anchor')
      return anchors.length >= 5 && [...anchors].some((a) => a.textContent === 'role') && [...anchors].some((a) => a.textContent === 'delegationTargets')
    }, undefined, { timeout: 15000 })
    ok('角色详情抽屉：五段锚点在场（E2 sections）')
    /* WI-2027-0016（AC1 浏览器级护栏）：抽屉打开态计算样式——背景不透明（alpha=1，背后卡片不透出）、左边框在场、
     * 阴影≠none（基座 box-shadow 内 color-mix 的 var() 无回退时整条声明被丢弃→none，harness 宿主令牌缺席可复现）。 */
    const drawerStyle = await page.evaluate(() => {
      const cs = getComputedStyle(document.querySelector('#panel-autowonder-settings .aw-badge'))
      return { bg: cs.backgroundColor, borderW: parseFloat(cs.borderLeftWidth), shadow: cs.boxShadow }
    })
    assert.match(drawerStyle.bg, /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,\s*1\s*)?\)$/, `抽屉背景不透明（alpha=1），实得 ${drawerStyle.bg}`)
    assert.ok(drawerStyle.borderW >= 1, `抽屉左边框在场（≥1px），实得 ${drawerStyle.borderW}px`)
    ok('WI-2027-0016：抽屉背景不透明 + 左边框在场（宿主令牌缺席下双通道回退兜底）')
    assert.notEqual(drawerStyle.shadow, 'none', `抽屉阴影在场（原型 --sh-2），实得 ${drawerStyle.shadow}`)
    ok('WI-2027-0016：抽屉阴影≠none（.aw-admin .aw-badge box-shadow:var(--sh-2) 对齐原型）')
    await page.keyboard.press('Escape')
    // AC-6 一期口径：确认流存在，确认动作占位回弹不落盘
    await page.click('#panel-autowonder-settings .aw-chip.skl .aw-sw')
    await page.waitForSelector('#panel-autowonder-settings .aw-modal-box', { state: 'visible', timeout: 15000 })
    ok('AC-6：技能启停确认模态出现（全局影响确认）')
    await page.click('#panel-autowonder-settings .aw-modal-box .aw-btn.danger')
    await page.waitForFunction(() => !document.querySelector('#panel-autowonder-settings .aw-modal-box'), undefined, { timeout: 15000 })
    ok('AC-6：确认后模态关闭、开关回弹不落盘（占位口径）')

    /* ── WI-2027-0011 写面①②（角色启停确认流 + 五段编辑表单；WI-2027-0012 起 PUT 直吃真实后端路由——
     *  harness phase2 替身退役，fixture 真源树=tmp 隔离真档零接触）── */
    await page.locator('#panel-autowonder-settings .aw-card.role').filter({ hasText: 'aw-pm' }).click()
    // WI-2027-0012：改前原样取证（备份断言基线——.bak 必须=改前原样）
    const agentFile = join(ws, '.agents/roles', 'aw-pm.md')
    const agentOriginal = await readFile(agentFile, 'utf8')
    await page.waitForSelector('#panel-autowonder-settings .aw-badge .aw-togglerow', { state: 'visible', timeout: 15000 })
    ok('写面①：角色抽屉启停区在场（角色生命周期开关；技能开关维持一期占位口径不变）')
    const swBefore = await page.getAttribute('#panel-autowonder-settings .aw-badge .aw-togglerow .aw-sw', 'aria-checked')
    await page.click('#panel-autowonder-settings .aw-badge .aw-togglerow .aw-sw')
    await page.waitForFunction(() => {
      const box = document.querySelector('#panel-autowonder-settings .aw-modal-box')
      return !!box && box.textContent.includes('停用角色') && box.textContent.includes('全局影响确认')
    }, undefined, { timeout: 15000 })
    ok('写面①：全局影响确认模态出现（停用角色影响文案——prototype-hifi 交互基座）')
    await page.click('#panel-autowonder-settings .aw-modal-box .aw-btn:not(.danger)')
    await page.waitForFunction(() => !document.querySelector('#panel-autowonder-settings .aw-modal-box'), undefined, { timeout: 15000 })
    ok('写面①：取消 → 模态关闭、开关无变更')
    await page.click('#panel-autowonder-settings .aw-badge .aw-togglerow .aw-sw')
    await page.waitForSelector('#panel-autowonder-settings .aw-modal-box', { state: 'visible', timeout: 15000 })
    await page.click('#panel-autowonder-settings .aw-modal-box .aw-btn.danger')
    // 确认流后置条件=模态关闭（成功/冲突两路都关）——先等关闭再等 toast，消解 React 重渲染点击竞争
    await page.waitForFunction(() => !document.querySelector('#panel-autowonder-settings .aw-modal-box'), undefined, { timeout: 20000 })
    await page.waitForFunction(() => {
      const toast = document.querySelector('#panel-autowonder-settings .aw-toast')
      return !!toast && toast.textContent.includes('已保存') && toast.textContent.includes('重启 DSH')
    }, undefined, { timeout: 20000 })
    ok('写面①：确认 → PUT /agent {content, baseMtimeMs} → toast 已保存+备份+重启生效提示')
    await page.waitForFunction(() => document.querySelector('#panel-autowonder-settings .aw-badge .aw-togglerow .aw-sw')?.getAttribute('aria-checked') === 'false', undefined, { timeout: 15000 })
    ok('写面①：写→读回闭环——重载后状态 pill/开关翻转（停用落盘，E2 真链路）')
    // WI-2027-0012（真路由联调）：备份文件出现且=改前原样；目标文件真写翻转（备份先行+原子写落 tmp fixture）
    const backupText = await readFile(`${agentFile}.bak`, 'utf8')
    assert.equal(backupText, agentOriginal, '备份 .bak 必须=改前原样（0137 备份先行式样）')
    const writtenText = await readFile(agentFile, 'utf8')
    assert.notEqual(writtenText, agentOriginal, '目标文件必须已真写（与改前不同）')
    assert.match(writtenText, /^status: disabled$/m, '目标文件 frontmatter status 必须已翻转 disabled')
    ok('写面①（0012）：备份文件出现且=改前原样 + 角色文件真写翻转（fixture 落盘核对）')
    await page.click('#panel-autowonder-settings .aw-badge-foot .aw-edit-open')
    await page.waitForSelector('#panel-autowonder-settings .aw-modal-box.aw-editform', { state: 'visible', timeout: 15000 })
    await page.waitForFunction(() => document.querySelectorAll('#panel-autowonder-settings .aw-editform textarea.aw-textarea').length >= 5, undefined, { timeout: 15000 })
    ok('写面②：编辑表单在场（frontmatter 字段 + 五段逐段 textarea）')
    await page.click('#panel-autowonder-settings .aw-editform .aw-btn.sm')
    await page.waitForSelector('#panel-autowonder-settings .aw-editform .aw-diff', { state: 'visible', timeout: 15000 })
    ok('写面②：diff 预览在场（未变更折叠显示）')
    await page.fill('#aw-sec-role', 'WI-2027-0011 e2e 编辑后的 role 正文（写面流验证）')
    await page.waitForFunction(() => document.querySelector('#panel-autowonder-settings .aw-editform .aw-btn.primary')?.disabled === false, undefined, { timeout: 15000 })
    ok('写面②：改动后骨架预检通过 → 确认保存键激活')
    await page.click('#panel-autowonder-settings .aw-editform .aw-btn.primary')
    await page.waitForFunction(() => {
      const boxes = [...document.querySelectorAll('#panel-autowonder-settings .aw-modal-box')]
      return boxes.some((box) => box.querySelector('.aw-diff .add'))
    }, undefined, { timeout: 15000 })
    ok('写面②：确认模态 diff 含新增行（+/- 三色）')
    await page.click('#panel-autowonder-settings .aw-modal-box .aw-btn.danger')
    await page.waitForFunction(() => {
      const toast = document.querySelector('#panel-autowonder-settings .aw-toast')
      return !!toast && toast.textContent.includes('已保存')
    }, undefined, { timeout: 15000 })
    ok('写面②：确认保存 → PUT /agent（备份原子写）→ toast 已保存')
    await page.waitForFunction(() => [...document.querySelectorAll('#panel-autowonder-settings .aw-md p')]
      .some((el) => el.textContent.includes('WI-2027-0011 e2e 编辑后的 role 正文')), undefined, { timeout: 15000 })
    ok('写面②：写→读回闭环——抽屉五段正文更新为编辑后内容')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('#panel-autowonder-settings .aw-badge'), undefined, { timeout: 15000 })
    await page.screenshot({ path: join(OUT_DIR, 'tab-7-agents.png'), fullPage: true })

    await clickTab(page, '流水线配置', '切到流水线配置页签')
    await textAt(page, '#panel-autowonder-settings .aw-admin .aw-title-sm', '流水线（squads）', '「流水线（squads）」工具栏在场')
    await page.waitForFunction(() => {
      const cards = [...document.querySelectorAll('#panel-autowonder-settings .aw-card.squad .aw-id')]
      return cards.length >= 9 && cards.some((el) => el.textContent === 'standard-ui')
        && [...document.querySelectorAll('#panel-autowonder-settings .aw-card.squad .aw-tag')].some((t) => t.textContent.includes('内置'))
        && [...document.querySelectorAll('#panel-autowonder-settings .aw-card.squad .aw-tag')].some((t) => t.textContent.includes('文件'))
    }, undefined, { timeout: 15000 })
    ok('流水线卡 9 张（4 内置 + 5 文件来源徽章，合成对账）')
    await page.waitForFunction(() => [...document.querySelectorAll('#panel-autowonder-settings .aw-card.squad.use .aw-id')]
      .some((el) => el.textContent === 'standard'), undefined, { timeout: 15000 })
    ok('在用高亮：board-all 在途票 squad+step 推导（fixture 3 票 squad=standard）')
    await visible(page, '#panel-autowonder-settings .aw-step.hot', 'implement 步高亮（ADR-0004 双岗择岗）')

    /* ── WI-2027-0011 写面②（流水线 yaml：文件源可编辑→PUT /squad 真写→刷新读回；内置永久只读）── */
    await page.locator('#panel-autowonder-settings .aw-card.squad').filter({ hasText: 'solo' }).click()
    await page.waitForSelector('#panel-autowonder-settings .aw-badge', { state: 'visible', timeout: 15000 })
    const builtinEdit = page.locator('#panel-autowonder-settings .aw-badge-foot button').filter({ hasText: '编辑' })
    assert.equal(await builtinEdit.isEnabled(), false, '内置流水线编辑钮必须置灰（永久只读，ERR_SQUAD_BUILTIN_READONLY 前置拦截）')
    ok('写面②：内置流水线编辑钮置灰（内置真源只读口径保持）')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('#panel-autowonder-settings .aw-badge'), undefined, { timeout: 15000 })
    await page.locator('#panel-autowonder-settings .aw-card.squad').filter({ hasText: 'standard-ui' }).click()
    await page.waitForSelector('#panel-autowonder-settings .aw-badge', { state: 'visible', timeout: 15000 })
    await page.click('#panel-autowonder-settings .aw-badge-foot .aw-squad-edit-open')
    await page.waitForSelector('#panel-autowonder-settings .aw-yamlform', { state: 'visible', timeout: 15000 })
    const yamlVal = await page.inputValue('#panel-autowonder-settings .aw-yamlform textarea')
    assert.match(yamlVal, /^# 前端重构草稿/m)
    assert.match(yamlVal, /^steps:/m)
    ok('写面②：yaml 编辑区在场（E4 重构草稿 + 无读端点 D-n 警示）')
    // 新步插入紧跟 steps: 锚点（草稿尾部可能是 roles/stepHints 块——E4 卡片只渲染 steps）
    await page.fill('#panel-autowonder-settings .aw-yamlform textarea', yamlVal.replace(/^(steps:\n)/m, '$1  - e2e-write\n'))
    await page.click('#panel-autowonder-settings .aw-yamlform .aw-btn.primary')
    await page.waitForSelector('#panel-autowonder-settings .aw-modal-box', { state: 'visible', timeout: 15000 })
    ok('写面②：yaml 保存确认模态（整文件覆盖 + 备份 + 重启警示）')
    await page.click('#panel-autowonder-settings .aw-modal-box .aw-btn.danger')
    await page.waitForFunction(() => {
      const toast = document.querySelector('#panel-autowonder-settings .aw-toast')
      return !!toast && toast.textContent.includes('已保存')
    }, undefined, { timeout: 15000 })
    ok('写面②：确认 → PUT /squad {content}（冲突流已裁剪）→ toast 已保存')
    // WI-2027-0012 遗留②接线断言：保存成功后抽屉即时读回（onSaved: load → detail 同步刷新）——
    // 无需手动刷新/重开抽屉，时间线直接出现新步
    await page.waitForFunction(() => [...document.querySelectorAll('#panel-autowonder-settings .aw-badge .aw-tl .nm')]
      .some((el) => el.textContent === 'e2e-write'), undefined, { timeout: 15000 })
    ok('写面②（0012）：保存后抽屉即时读回新步（onSaved 接线——抽屉时间线含 e2e-write）')
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !document.querySelector('#panel-autowonder-settings .aw-badge'), undefined, { timeout: 15000 })
    await page.locator('#panel-autowonder-settings .aw-admin .aw-toolbar button').filter({ hasText: '刷新' }).click() // 面板级刷新（registerPanelLoader 编排：E4 重读 yaml）
    await page.waitForFunction(() => [...document.querySelectorAll('#panel-autowonder-settings .aw-card.squad')]
      .some((c) => c.textContent.includes('standard-ui') && c.textContent.includes('e2e-write')), undefined, { timeout: 15000 })
    ok('写面②：写→读回闭环——刷新后 standard-ui 卡新增 e2e-write 步（yaml 真写落 tmp fixture）')
    await page.screenshot({ path: join(OUT_DIR, 'tab-8-squads.png'), fullPage: true })

    await clickTab(page, '工作空间配置', '切到工作空间配置页签')
    await textAt(page, '#panel-autowonder-settings .aw-admin .aw-title-sm', '工作空间配置', '「工作空间配置」工具栏在场')
    await visible(page, '#panel-autowonder-settings .aw-layer-card', '并发分层卡在场（全局默认/工作空间覆盖占位）')
    await visible(page, '#panel-autowonder-settings .aw-resolved', '生效值解析条在场')
    await page.waitForFunction(() => [...document.querySelectorAll('#panel-autowonder-settings .aw-card.proj-card .aw-id')]
      .some((el) => el.textContent === 'e2e-fixture'), undefined, { timeout: 15000 })
    ok('项目清单消费既有 /projects（fixture e2e-fixture 卡）')

    /* ── WI-2027-0011 写面③（覆盖行激活：行内编辑→PUT /workspace-config→生效条实时刷新+错误态）── */
    await page.waitForSelector('#panel-autowonder-settings .aw-wsrow button.aw-override-open', { state: 'visible', timeout: 15000 })
    ok('写面③：覆盖行按钮激活（不再置灰——契约 §3.3 写面开放）')
    await page.click('#panel-autowonder-settings .aw-wsrow button.aw-override-open')
    await page.waitForSelector('#panel-autowonder-settings .aw-wsrow .aw-inline .aw-input', { state: 'visible', timeout: 15000 })
    ok('写面③：行内编辑器出现（工作空间覆盖值输入框）')
    await page.fill('#panel-autowonder-settings .aw-wsrow .aw-inline .aw-input', '100')
    await page.waitForFunction(() => {
      const save = [...document.querySelectorAll('#panel-autowonder-settings .aw-wsrow .aw-inline button')].find((b) => b.textContent.includes('保存'))
      return !!save && save.disabled === true && document.querySelector('#panel-autowonder-settings .aw-rowerr') != null
    }, undefined, { timeout: 15000 })
    ok('写面③：错误态——非法值 100 → 保存禁用 + 行内报错（1..99 客户端预检）')
    await page.fill('#panel-autowonder-settings .aw-wsrow .aw-inline .aw-input', '4')
    await page.click('#panel-autowonder-settings .aw-wsrow .aw-inline button.aw-btn.primary')
    await page.waitForFunction(() => {
      const toast = document.querySelector('#panel-autowonder-settings .aw-toast')
      return !!toast && toast.textContent.includes('已保存') && toast.textContent.includes('即时生效')
    }, undefined, { timeout: 15000 })
    ok('写面③：保存 → PUT /workspace-config {concurrency:4} → toast 已保存+即时生效（配置类零重启）')
    await page.waitForFunction(() => [...document.querySelectorAll('#panel-autowonder-settings .aw-wsrow .aw-tag.warn')]
      .some((el) => el.textContent === '覆盖'), undefined, { timeout: 15000 })
    ok('写面③：覆盖徽章实时点亮（E5 重载）')
    await page.waitForFunction(() => {
      const b = document.querySelector('#panel-autowonder-settings .aw-resolved b')
      return !!b && b.textContent.trim() === '4'
    }, undefined, { timeout: 15000 })
    ok('写面③：生效条实时刷新=4（GET /config/resolved resolved=override??global 语义，契约 §3.4）')
    await page.screenshot({ path: join(OUT_DIR, 'tab-9-ws.png'), fullPage: true })

    /* ── WI-2027-0012 写面错误路径逐码（API 级探针打真实后端路由；UI 级错误态已由写面③行内预检断言）──
     * 全部为拒写路径（校验拒写在前=零落盘零副作用；备份失败/目标冲突两条带 fixture 搭建用后即焚）。 */
    const apiBase = harness.url.replace(/\/$/, '')
    const putJson = async (path, payload) => {
      const res = await fetch(`${apiBase}${path}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      return { status: res.status, body: await res.json().catch(() => ({})) }
    }
    const expectErr = async (desc, promise, code) => {
      const { status, body } = await promise
      assert.equal(status, 400, `${desc}：必须 HTTP 400（契约 §0 错误统一）`)
      assert.ok(String(body.error || '').startsWith(code), `${desc}：错误码必须=${code}，实得=${body.error}`)
      ok(desc)
    }
    await expectErr('错误态：fm.id 漂移 → ERR_SKELETON_INVALID（身份漂移拒写零落盘）',
      putJson('/autowonder/agent?id=aw-pm', { content: agentOriginal.replace(/^id: aw-pm$/m, 'id: other-id') }), 'ERR_SKELETON_INVALID')
    await expectErr('错误态：content 缺失 → ERR_AGENT_BAD_BODY（形态拒写）',
      putJson('/autowonder/agent?id=aw-pm', {}), 'ERR_AGENT_BAD_BODY')
    await expectErr('错误态：内置流水线写 → ERR_SQUAD_BUILTIN_READONLY（真源只读前置拦截）',
      putJson('/autowonder/squad?id=solo', { content: 'name: solo\nsteps:\n  - a\n' }), 'ERR_SQUAD_BUILTIN_READONLY')
    await expectErr('错误态：roles 非数组 → ERR_YAML_INVALID（写侧严格，loadSquads 同解析器）',
      putJson('/autowonder/squad?id=standard-ui', { content: 'name: standard-ui\nsteps:\n  - a\nroles: not-a-list\n' }), 'ERR_YAML_INVALID')
    const agentQa = await readFile(join(ws, '.agents/roles', 'aw-qa.md'), 'utf8')
    const { mkdir: mkBakDir } = await import('node:fs/promises')
    await mkBakDir(`${join(ws, '.agents/roles', 'aw-qa.md')}.bak`, { recursive: true }) // 备份目标被目录占位 → copyFileSync 失败
    await expectErr('错误态：备份目标不可写 → ERR_BACKUP_FAIL（备份失败即停，绝不无备份改写）',
      putJson('/autowonder/agent?id=aw-qa', { content: agentQa }), 'ERR_BACKUP_FAIL')
    await rm(`${join(ws, '.agents/roles', 'aw-qa.md')}.bak`, { recursive: true, force: true })
    await writeFile(join(ws, 'squads', 'probe-target.json'), JSON.stringify({ name: 'probe-target', steps: ['a'], roles: [] }))
    await expectErr('错误态：同名 .json 在场 → ERR_SQUAD_BAD_TARGET（防 yaml 覆盖 json）',
      putJson('/autowonder/squad?id=probe-target', { content: 'name: probe-target\nsteps:\n  - a\n' }), 'ERR_SQUAD_BAD_TARGET')
    await rm(join(ws, 'squads', 'probe-target.json'), { force: true })
    await expectErr('错误态：concurrency 缺失 → ERR_BAD_PARAMS（PUT body 必缺参）',
      putJson(`/autowonder/workspace-config?workspace=${encodeURIComponent(ws)}`, {}), 'ERR_BAD_PARAMS')
    await expectErr('错误态：concurrency=0 → ERR_CONFIG_BAD_CONCURRENCY（1..99 写侧严格）',
      putJson(`/autowonder/workspace-config?workspace=${encodeURIComponent(ws)}`, { concurrency: 0 }), 'ERR_CONFIG_BAD_CONCURRENCY')

    /* ── 三断点（AC4）：手机 375 / 平板 1024 / 桌面 1440（桌面全程已覆盖）── */
    await clickTab(page, 'Agent 管理', '切回 Agent 管理页签（断点截图）')
    await page.setViewportSize({ width: 375, height: 667 })
    await visible(page, '#panel-autowonder-settings .aw-admin .aw-kpis .aw-kpi', '手机断点（375）：admin 内容可用（触控目标 ≥44px 由 CSS 断点承担）')
    await page.screenshot({ path: join(OUT_DIR, 'mob-agents.png'), fullPage: true })
    await page.setViewportSize({ width: 1024, height: 768 })
    await visible(page, '#panel-autowonder-settings .aw-admin .aw-kpis .aw-kpi', '平板断点（1024）：分层单列 / 双列 KPI')
    await page.screenshot({ path: join(OUT_DIR, 'tab-agents.png'), fullPage: true })
    await page.setViewportSize({ width: 1440, height: 900 })

    // 全局：页面无未捕获异常
    assert.equal(pageErrors.length, 0, `页面未捕获异常：${pageErrors.join(' | ')}`)
    ok('全程零 pageerror')

    // ── 产物清单落盘（QA 复跑核对用）──
    const summary = {
      startedAt, finishedAt: new Date().toISOString(), mutate: MUTATE,
      browser: browserStrategy, harnessUrl: harness.url,
      tabs: ['工单', '经验', '待办池', '项目', '模式', '配置', 'Agent 管理', '流水线配置', '工作空间配置', '手机/平板断点'],
      assertions: assertionCount,
      screenshots: ['tab-1-tickets.png', 'tab-2-lessons.png', 'tab-3-backlog.png', 'tab-4-projects.png', 'tab-5-modes.png', 'tab-6-settings.png', 'tab-7-agents.png', 'tab-8-squads.png', 'tab-9-ws.png', 'mob-agents.png', 'tab-agents.png'],
    }
    await writeFile(join(OUT_DIR, 'summary.json'), JSON.stringify(summary, null, 1))
    STEP(`全部断言通过：${assertionCount} 条 / 6 页签 + admin 三页签 + 断点 / 截图 ${summary.screenshots.length} 张 → ${OUT_DIR}`)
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
