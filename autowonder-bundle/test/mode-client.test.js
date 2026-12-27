/**
 * WI-2026-0030 T-8/T-9 — client.js 结构断言（node --test 无 React 运行时的既有手法，同
 * board-sort/rule-gaps 的 __pure / 源码断言先例）：DICT 双语逐键齐全（design §5 键位表）、
 * ModesPanel 存在、页签按钮含「模式」、新建表单 mode→squad 选项过滤与字段传递（K-6）。
 * 渲染层正确性（人眼）显式交接 QA：D-1 页签验收、D-2 表单联动、D-3 校验降级文案。
 * Run: node --test test/mode-client.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')

const dictBlock = (name) => {
  const m = src.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n    \\}`))
  assert.ok(m, `${name} 字典块存在`)
  return m[1]
}
const ZH = dictBlock('DICT_ZH')
const EN = dictBlock('DICT_EN')

/** design §5 键位表 21 键 + 新建表单标签 new.mode（T-9 落地用）。 */
const MODE_KEYS = [
  'tab.modes', 'mode.title', 'mode.subtitle', 'mode.new', 'mode.edit', 'mode.delete',
  'mode.builtin', 'mode.readonly', 'mode.id', 'mode.name', 'mode.dispatcher', 'mode.roles',
  'mode.bindings', 'mode.squads', 'mode.carrier', 'mode.redaction', 'mode.entry', 'mode.empty',
  'mode.invalid', 'mode.validated', 'mode.confirmDelete', 'new.mode',
]

test('DICT_ZH / DICT_EN 逐键齐全：22 个 mode 相关键双语都在（design §5）', () => {
  for (const key of MODE_KEYS) {
    assert.ok(ZH.includes(`'${key}':`), `DICT_ZH 缺 ${key}`)
    assert.ok(EN.includes(`'${key}':`), `DICT_EN 缺 ${key}`)
  }
  assert.ok(/'tab\.modes':\s*'[^']*模式/.test(ZH), 'zh 页签文案含「模式」')
  assert.ok(/'tab\.modes':\s*'Modes'/.test(EN), 'en 页签文案为 Modes')
})

test('ModesPanel 存在且 BoardPage 按页签分发（tab === modes → ModesPanel）', () => {
  assert.match(src, /function ModesPanel\(/, 'ModesPanel 组件')
  // WI-2026-0071 (0062-A T-A9) × WI-2026-0065 (AC3) 融合：页签条=TABS 数据驱动数组（design §2.1），
  // 可选行（projects/modes/backlog 带 row 字段）随 GET /rows 过滤；分发与 aria-selected 用
  // activeTab（双守卫：TAB_IDS 白名单拦垃圾值 + rowOn 拦已关行，失效回 tickets）。
  assert.match(src, /activeTab === 'modes' \? h\(ModesPanel/, 'body 分发：modes 页签挂 ModesPanel')
  assert.match(src, /\{ id: 'modes', label: 'tab\.modes', row: 'autowonder-modes' \}/, 'TABS 数组含 modes 且挂 row（第四页签：tickets/projects/modes/backlog/lessons）')
  assert.match(src, /TABS\.filter\(\(x\) => !x\.row \|\| rowOn\(x\.row\)\)\.map/, '页签条数据驱动渲染+行状态过滤，文案走 DICT label')
  assert.match(src, /const activeTab = TAB_IDS\.includes\(tab\) && tabOk\[tab\] !== false \? tab : 'tickets'/, 'activeTab 双守卫回退 tickets')
})

test('ModesPanel：内置只读卡（无编辑/删除按钮）+ 自定义卡编辑/删除 + 校验按钮走 dryRun', () => {
  // builtin 卡：builtin 标记分支里不渲染 edit/delete（ ProjectsPanel 复刻结构 + builtin 分支）
  assert.match(src, /tr\('mode\.builtin'\) \+ ' · ' \+ tr\('mode\.readonly'\)/, '内置卡标「内置·只读」')
  assert.match(src, /m\.builtin \? null : /, '内置卡无编辑/删除入口')
  assert.match(src, /dryRun: true/, '校验按钮 dryRun（不落盘）')
  assert.match(src, /method: 'DELETE'/, '删除走 DELETE /modes')
})

test('新建工单表单：mode 下拉（缺省 it）在 squad 之前；squad 选项按所选 mode.squads 过滤；提交携带 mode（K-6）', () => {
  assert.match(src, /const \[modes, setModes\] = useState\(\[\]\)/, 'NewTicketModal 拉取 /modes')
  assert.match(src, /mode: 'it'/, '表单初值缺省 it')
  // mode 下拉渲染在 squad 下拉之前（design §5：squad 下拉上方加 mode 下拉）
  const formIdx = src.indexOf("const [modes, setModes]")
  const modeSelIdx = src.indexOf("field(tr('new.mode')", formIdx)
  const squadSelIdx = src.indexOf("field(tr('new.squad')", formIdx)
  assert.ok(modeSelIdx > -1 && squadSelIdx > -1, 'mode 与 squad 下拉都存在')
  assert.ok(modeSelIdx < squadSelIdx, 'mode 下拉在 squad 下拉之前')
  assert.match(src, /modeEntry\?\.squads/, 'squad 选项按所选 mode.squads 过滤')
  assert.match(src, /mode: form\.mode/, '提交体携带 mode 字段（K-6：字段传递有断言）')
})
