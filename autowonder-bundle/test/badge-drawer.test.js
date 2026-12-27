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
