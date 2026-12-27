/**
 * WI-2026-0031 — client.js 结构断言（mode-client 同款手法，node --test 无 React 运行时）：
 * 1. DICT 双语键集合等量齐平（0040 QA 验收项：键数与键集合必须完全一致，单边缺漏零容忍）；
 * 2. backlog 20 键双语齐全；页签文案 zh「待办池」/ en Backlog；
 * 3. BacklogPanel 存在、第五页签分发（tickets/projects/modes/backlog/lessons）；
 * 4. 面板行为：加条目表单（POST）、PATCH 改优先级、DELETE 删条目、立即开票（/backlog/open）、
 *    P0/授权类客户端护栏（authBlocked 禁用）、workspace 未定守卫（0040 同款）。
 * 渲染层正确性（人眼）显式交接 QA：页签布局、表单交互、开票 toast。
 * Run: node --test test/backlog-client.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')

const dictKeys = (name) => {
  const m = src.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n    \\}`))
  assert.ok(m, `${name} 字典块存在`)
  return [...m[1].matchAll(/'([^']+)':/g)].map((x) => x[1])
}

/** design 键位表：backlog 面板 20 键（tab + 面板头尾 + 表单 + 行操作 + 状态）。 */
const BACKLOG_KEYS = [
  'tab.backlog', 'backlog.title', 'backlog.subtitle', 'backlog.waiting',
  'backlog.count.inflight', 'backlog.count.pending', 'backlog.sectionS', 'backlog.sectionM',
  'backlog.add', 'backlog.desc', 'backlog.priority', 'backlog.source',
  'backlog.empty', 'backlog.confirmDelete', 'backlog.open', 'backlog.openHint',
  'backlog.openDone', 'backlog.statusPending', 'backlog.statusOpened', 'backlog.viewTicket',
]

test('DICT_ZH / DICT_EN 键集合等量齐平：键数一致、无重复键、差集为空（0040 QA 验收项）', () => {
  const zh = dictKeys('DICT_ZH')
  const en = dictKeys('DICT_EN')
  assert.equal(new Set(zh).size, zh.length, 'DICT_ZH 无重复键')
  assert.equal(new Set(en).size, en.length, 'DICT_EN 无重复键')
  assert.equal(zh.length, en.length, `键数一致（zh=${zh.length} / en=${en.length}）`)
  assert.deepEqual([...new Set(zh)].sort(), [...new Set(en)].sort(), 'zh/en 键集合差集为空')
})

test('双语 DICT：20 个 backlog 键双语都在；页签文案为「待办池」/ Backlog', () => {
  const zh = new Set(dictKeys('DICT_ZH'))
  const en = new Set(dictKeys('DICT_EN'))
  for (const k of BACKLOG_KEYS) {
    assert.ok(zh.has(k), `DICT_ZH 缺 ${k}`)
    assert.ok(en.has(k), `DICT_EN 缺 ${k}`)
  }
  assert.match(src, /'tab\.backlog':\s*'[^']*待办池/, 'zh 页签文案含「待办池」')
  assert.match(src, /'tab\.backlog':\s*'Backlog'/, 'en 页签文案为 Backlog')
})

test('BacklogPanel 存在且 BoardPage 按页签分发（第五页签：tickets/projects/modes/backlog/lessons）', () => {
  assert.match(src, /function BacklogPanel\(/, 'BacklogPanel 组件')
  // WI-2026-0071 (0062-A T-A9) × WI-2026-0065 (AC3) 融合：页签条=TABS 数据驱动数组（design §2.1），
  // backlog 挂 row 随 GET /rows 过滤；分发用 activeTab（双守卫失效回 tickets）。
  assert.match(src, /activeTab === 'backlog' \? h\(BacklogPanel/, 'body 分发：backlog 页签挂 BacklogPanel')
  assert.match(src, /\{ id: 'backlog', label: 'tab\.backlog', row: 'autowonder-backlog' \}/, 'TABS 数组含 backlog 且挂 row')
  assert.match(src, /TABS\.filter\(\(x\) => !x\.row \|\| rowOn\(x\.row\)\)\.map/, '页签条数据驱动渲染+行状态过滤，文案走 DICT label')
})

test('面板行为：POST 加条目 + PATCH 改优先级 + DELETE 删条目（带确认）+ workspace 守卫（0040 同款）', () => {
  assert.match(src, /post\('\/autowonder\/backlog', \{ workspace, title: form\.title\?\.trim\(\)/, '加条目走 POST /backlog（description 必填前置 trim）')
  assert.match(src, /patch\('\/autowonder\/backlog', \{ workspace, id, priority \}/, '改优先级走 PATCH /backlog')
  assert.match(src, /backlog\.confirmDelete/, '删除有确认弹窗')
  assert.match(src, /backlog\?workspace=\$\{encodeURIComponent\(workspace\)\}&id=/, '删除走 DELETE /backlog')
  assert.match(src, /if \(!workspace\) \{ setErr\(null\); setData\(null\); return Promise\.resolve\(\) \}/, 'workspace 未定不发请求（0040 守卫同款）')
  assert.match(src, /backlog\.waiting/, '等待态文案（非报错）')
})

test('立即开票：走 POST /backlog/open（单次单条）+ P0/授权类客户端护栏（authBlocked 禁用按钮）', () => {
  assert.match(src, /post\('\/autowonder\/backlog\/open', \{ workspace, id: entry\.id \}/, '开票走 /backlog/open 且单条触发')
  assert.match(src, /const authBlocked = \(e\) => e\.priority === 'P0' \|\| \/授权\/\.test/, 'P0/授权类客户端判定（服务端同款硬校验兜底）')
  assert.match(src, /disabled: busy \|\| authBlocked\(e\), title: tr\('backlog\.openHint'\)/, '护栏条目禁用开票按钮并带提示')
  assert.match(src, /backlog\.openDone/, '开票成功 toast')
})

test('值守联动展示：在途/待消化徽标 + 已开票条目可跳工单（onOpenTicket 回调）', () => {
  assert.match(src, /backlog\.count\.inflight/, '在途 N 张徽标')
  assert.match(src, /backlog\.count\.pending/, '待消化 M 条徽标')
  assert.match(src, /onOpenTicket\?\.\(data\.workspace, e\.ticketId\)/, '已开票条目回跳工单详情')
  assert.match(src, /const openBacklogTicket = \(wsx, id\) => \{ setSelected\(\{ workspace: wsx, id \}\); setTab\('tickets'\); load\(\) \}/, 'BoardPage 接 onOpenTicket：切页签+选票+刷新')
})
