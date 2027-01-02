/**
 * WI-2026-0082 — 详情抽屉滚动与交互断言（backlog-client 同款手法：node --test 无 React 运行时，
 * 对 client.js 源码做静态断言）：
 * AC1 抽屉可滚动：.aw-badge-body 是 .aw-badge（fixed 全高 + flex column）的子项，必须有
 *     min-height:0 收缩约束——flex 子项默认 min-height:auto 不允许收缩到内容高度以下，
 *     内容超高时整抽屉被撑出视口，overflow:auto 永不生效（本票根因）；
 * AC2 打开/切换工单（workspace/id 变化）时抽屉滚动复位到顶部；
 * AC3 关闭路径与焦点回归护栏：Escape / 点击遮罩 / 关闭按钮 / 初始焦点四条既有行为仍在；
 * AC4 长内容在抽屉宽度内换行、不横向溢出。
 * 渲染层正确性（人眼）显式交接 QA：见 code-delivery.md 交 QA 验证项。
 * Run: node --test test/badge-drawer.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')

/** 抽出单行 CSS 规则的声明体（本文件 CSS 为 selector{decls} 单行风格）。 */
const cssDecl = (selector) => {
  const m = src.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\{([^}]*)\\}`))
  assert.ok(m, `CSS 规则 ${selector}{…} 存在`)
  return m[1]
}

test('AC1: .aw-badge-body 具备 flex 收缩约束 min-height:0 且自身滚动 overflow:auto（缺收缩约束时滚动永不出现）', () => {
  const decl = cssDecl('.aw-badge-body')
  assert.match(decl, /min-height:\s*0/, 'flex 子项收缩约束 min-height:0（本票根因修复点）')
  assert.match(decl, /overflow:\s*auto/, '内容区自身滚动 overflow:auto')
})

test('AC1: 抽屉壳 .aw-badge 为 fixed 全高 flex column——标题栏固定、内容区独占剩余高度的布局前提不变', () => {
  const decl = cssDecl('.aw-badge')
  assert.match(decl, /position:\s*fixed/, '右侧固定栏')
  assert.match(decl, /top:\s*0/, '上到视口顶')
  assert.match(decl, /bottom:\s*0/, '下到视口底（高度由视口决定，超出只能在 body 内滚）')
  assert.match(decl, /flex-direction:\s*column/, 'head + body 纵向两段')
})

test('AC2: 打开或切换工单（workspace/id 变化）时抽屉滚动位置复位到顶部', () => {
  assert.match(src, /const bodyRef = useRef\(null\)/, '滚动容器 ref 存在')
  assert.match(src, /bodyRef\.current\.scrollTop = 0/, '滚动复位到顶部')
  assert.match(src, /useEffect\(\(\) => \{ if \(bodyRef\.current\) bodyRef\.current\.scrollTop = 0 \}, \[workspace, id\]\)/, '复位 effect 挂在工单身份 [workspace, id] 上：打开与切换都触发')
  assert.match(src, /className: 'aw-badge-body', ref: bodyRef/, '复位目标即滚动容器 .aw-badge-body')
})

test('AC3: 三种关闭路径与初始焦点不回归（Escape / 点击遮罩 / 关闭按钮 / 初始焦点）', () => {
  assert.match(src, /e\.key === 'Escape'\) onClose\(\)/, 'Escape 关闭（keydown 监听保留）')
  assert.match(src, /className: 'aw-backdrop', onClick: onClose/, '点击遮罩关闭')
  assert.match(src, /onClick: onClose \}, tr\('detail\.close'\)/, '关闭按钮')
  assert.match(src, /document\.querySelector\('\.aw-badge-head \.aw-btn'\)\?\.focus\(\)/, '打开即聚焦标题栏首个按钮（初始焦点行为保留）')
})

test('AC4: 长内容在抽屉宽度内换行不横向溢出（正文容器统一护栏 + 标题栏长标题/长工单号护栏）', () => {
  assert.match(cssDecl('.aw-badge-body'), /overflow-wrap:\s*anywhere/, '正文容器溢出换行护栏（继承到 md/list/kv/ev/pre，长 token 不撑破宽度）')
  assert.match(src, /fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere'/, '标题栏长标题换行，不顶开右侧按钮')
})

/* ── WI-2027-0016 — 抽屉壳令牌回退（需求方截图实证：Agent 详情抽屉背景透明/边框丢失/阴影异常）──
 * 根因：基座 .aw-badge（工单看板详情抽屉 + admin 三抽屉共用壳）裸引用 --dsw-alias-* 三处——宿主令牌缺席
 *   （独立预览/宿主主题未覆盖面板域）时 background/border-left 解析失败→透明；box-shadow 内 color-mix 的
 *   var() 无回退→整条声明 invalid at computed-value time→none。.aw-admin 作用域原只覆盖 background/border-left，
 *   阴影仍裸；原型基准 prototype-hifi .aw-drawer 用 49 token 内 --sh-2。
 * 修法：基座双通道 var(--dsw-alias-*, 回退)（与 ADMIN_STYLES .aw-admin 令牌定义同式样、同回退色）；
 *   admin 面 .aw-admin .aw-badge 补 box-shadow:var(--sh-2) 对齐原型。
 * 全库扫描（AC2）：client.js 引用 14 个别名——宿主 DSH asar 实证全部有定义（141 alias）；裸引用 159 处全在
 *   0045 基座 STYLES 段（设计约定：宿主 Theme 注入、基座零 hex），ADMIN_STYLES 段零裸引用（下方守卫）。
 * Run: node --test test/badge-drawer.test.js   (from autowonder-bundle/) */

test('WI-2027-0016 AC1: 基座 .aw-badge 三处 --dsw-alias-* 引用全部带回退——宿主令牌缺席时背景/边框/阴影不再整条丢弃', () => {
  const decl = cssDecl('.aw-badge')
  assert.doesNotMatch(decl, /var\(--dsw-alias-[a-z0-9-]+\)/, '基座抽屉壳零裸引用 var(--dsw-alias-*)（裸引用=宿主令牌缺席即整条声明失效）')
  assert.match(decl, /background:\s*var\(--dsw-alias-bg-layer-1,\s*#[0-9a-f]{6}\)/, 'background 双通道回退（与 .aw-admin --bg-l1 定义同式样同色）')
  assert.match(decl, /border-left:\s*1px solid var\(--dsw-alias-border-l2,\s*#[0-9a-f]{6}\)/, 'border-left 双通道回退（与 .aw-admin --border-l2 同色）')
  assert.match(decl, /box-shadow:[^;]*var\(--dsw-alias-state-idle-primary,\s*#[0-9a-f]{6}\)/, 'box-shadow 内 color-mix 的 idle 令牌带回退（否则整条阴影 invalid→none）')
})

test('WI-2027-0016 AC1: admin 面抽屉壳背景/边框/阴影三面齐备，阴影对齐原型 hifi .aw-drawer 的 --sh-2（49 token 内已定义）', () => {
  const decl = cssDecl('.aw-admin .aw-badge')
  assert.match(decl, /background:\s*var\(--bg-l1\)/, '背景=--bg-l1（.aw-admin 双通道令牌，hex 回退兜底）')
  assert.match(decl, /border-left:\s*1px solid var\(--border-l2\)/, '左边框=--border-l2')
  assert.match(decl, /box-shadow:\s*var\(--sh-2\)/, '阴影=--sh-2（prototype-hifi .aw-drawer 基准；此前缺失→基座裸 color-mix 在令牌缺席时整条丢弃）')
})

test('WI-2027-0016 AC2: ADMIN_STYLES 段零裸引用 --dsw-alias-*（admin 面全部经 .aw-admin 双通道令牌，回退面自洽）', () => {
  const adminStart = src.indexOf('const ADMIN_STYLES = `')
  assert.ok(adminStart > 0, 'ADMIN_STYLES 段存在')
  const admin = src.slice(adminStart)
  const bare = admin.match(/var\(--dsw-alias-[a-z0-9-]+\)/g) || []
  assert.deepEqual(bare, [], `ADMIN_STYLES 段不得出现裸引用 var(--dsw-alias-*)，实得 ${bare.length} 处：${bare.join(' ')}`)
})
