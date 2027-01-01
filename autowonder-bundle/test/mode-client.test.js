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
  // WI-2026-0067：tab.modes 随页签收敛删除（模式面板迁工单配置页分区①）；mode.* 面板键全保留。
  'mode.title', 'mode.subtitle', 'mode.new', 'mode.edit', 'mode.delete',
  'mode.builtin', 'mode.readonly', 'mode.id', 'mode.name', 'mode.dispatcher', 'mode.roles',
  'mode.bindings', 'mode.squads', 'mode.carrier', 'mode.redaction', 'mode.entry', 'mode.empty',
  'mode.invalid', 'mode.validated', 'mode.confirmDelete', 'new.mode',
]

test('DICT_ZH / DICT_EN 逐键齐全：21 个 mode 相关键双语都在（design §5 − tab.modes，WI-2026-0067）', () => {
  for (const key of MODE_KEYS) {
    assert.ok(ZH.includes(`'${key}':`), `DICT_ZH 缺 ${key}`)
    assert.ok(EN.includes(`'${key}':`), `DICT_EN 缺 ${key}`)
  }
  assert.ok(!ZH.includes(`'tab.modes':`), 'zh 已删 tab.modes（页签收敛 5→3，ADR-0004 D3/A-④）')
  assert.ok(!EN.includes(`'tab.modes':`), 'en 已删 tab.modes')
})

test('ModesPanel 存在且迁入 SettingsPage 分区①（rowOn 守卫）；看板页签分发已移除 modes（WI-2026-0067）', () => {
  assert.match(src, /function ModesPanel\(/, 'ModesPanel 组件')
  // WI-2026-0067：面板整体迁入配置页（组件零改动，workspace=GET /config 回显主工作区）；
  // 行感知粒度不变——modes 块随 autowonder-modes 行开关。
  assert.match(src, /rowOn\('autowonder-modes'\) \? h\(ModesPanel/, '配置页分区①：modes 块随行挂 ModesPanel')
  assert.match(src, /rowOn\('autowonder-projects'\) \? h\(ProjectsPanel/, '配置页分区①：projects 块随行挂 ProjectsPanel')
  assert.ok(!src.includes("activeTab === 'modes' ? h(ModesPanel"), '看板 body 分发不再含 modes（页签收敛）')
  assert.ok(!src.includes("id: 'modes', label: 'tab.modes'"), 'TABS 数组已无 modes（收敛 5→3）')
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

// WI-2026-0076 (ADR-0005 T1/D1)：placeholder 化石清零——「病例档案」术语是需求方误解源头，
// 化石即误解源头（ADR D1 对抗①）；调度人格占位不得再引导指向已停用的 dental-nurse-supervisor。
test('WI-2026-0076：placeholder 化石清零——case-file 与调度人格占位不再指向已停用数字人（ADR-0005 D1）', () => {
  assert.ok(!src.includes('case-file'), 'case-file 化石清零（载体类型占位改 management-deliverables）')
  // WI-2026-0076 原口径=全串清零；WI-2027-0004 admin 花名册按契约 E1 合法展示停用/退役角色
  // （E1 注：dental-nurse-supervisor=disabled 由 implement 补字段），故收窄为「占位引导化石」：
  // 调度人格占位示例不得再指向已停用数字人（placeholder 引导语义）。
  assert.ok(!src.includes("placeholder: 'dental-nurse-supervisor'"), '调度人格占位化石清零（占位示例=aw-dispatcher 现役岗）')
  assert.match(src, /placeholder: 'management-deliverables'/, '载体类型占位=management-deliverables（与 nurse.carrier.type 现值一致）')
  assert.match(src, /placeholder: 'aw-dispatcher'/, '调度人格占位=aw-dispatcher（现役岗通用示例，ADR-0005 D1）')
})

// WI-2026-0076 (ADR-0005 D1)：载体类型中文标签映射——已知三值走词表（zh/en 成对），未知 type 原样回显；
// 模式卡 aw-tags 加一枚载体标签，载体从「只在编辑表单可见」变为「卡上一眼可见」。
const CARRIER_TYPE_KEYS = [
  'mode.carrierType.ticket', 'mode.carrierType.decision', 'mode.carrierType.management-deliverables',
]

test('WI-2026-0076：载体类型中文标签三映射双语齐全（ticket/decision/management-deliverables，ADR-0005 D1）', () => {
  for (const key of CARRIER_TYPE_KEYS) {
    assert.ok(ZH.includes(`'${key}':`), `DICT_ZH 缺 ${key}`)
    assert.ok(EN.includes(`'${key}':`), `DICT_EN 缺 ${key}`)
  }
})

test('WI-2026-0076：模式卡渲染载体标签——carrier.type 存在才渲染，已知走映射、未知原样回显（ADR-0005 D1）', () => {
  assert.match(src, /m\.carrier\?\.type \? h\('span', \{ key: 'carrier:'/, '模式卡 aw-tags 渲染载体标签（无 carrier 不渲染）')
  assert.match(src, /tr\('mode\.carrierType\.' \+ m\.carrier\.type\) \|\| m\.carrier\.type/, '已知 type 走词表映射，未知 type 原样回显兜底')
})
