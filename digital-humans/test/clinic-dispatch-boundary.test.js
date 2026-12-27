/**
 * WI-2026-0080 — ADR-0005 A-10 调度/业务职责分离：DR-7 边界交叉污染双向 grep 断言
 * + registry/mode-presets 目标态投影断言（沿 profiles-naming.test.js 风格）。
 *
 * 职责分离（A-10 表）：调度岗（clinic-dispatcher）=纯流程机制（接需求/开票/四问任务单
 * 结构/派工/催办/轮次台账/超限升级），零业务方法论；老总（dental-director，重定位纯
 * 业务岗）=业务判断（拆解业务定义/评审打回/提炼/终审签发），零流程机制词。
 * 豁免口径（TICKET 任务 5）：调度侧四问模板结构词与 V 红线属流程允许；业务侧签发与
 * 评审属业务允许；业务册三线=按线检验点+引用执行岗 references 不复制原文（A-10 表第 4 行）。
 * registry 断言：桥是 f(mode, profile) 内存投影（mode-presets.js），真源=工作区
 * modes.json + dispatcher profile——此处以 A-10 目标态 mode 对象（与
 * tickets/WI-2026-0080/evidence/dev-modes-target.json 一致）驱动桥函数断言投影。
 * Run: node --test test/clinic-dispatch-boundary.test.js   (from digital-humans/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { presetIdFor } from '../lib/store.js'
import { modeShadowId, modeShadowProfile, buildModePresetDefinition, MODE_PRESET_ORDER } from '../lib/mode-presets.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PROFILES = join(ROOT, 'profiles')

const dispatcherProfile = JSON.parse(readFileSync(join(PROFILES, 'clinic-dispatcher', 'profile.json'), 'utf8'))
const directorProfile = JSON.parse(readFileSync(join(PROFILES, 'dental-director', 'profile.json'), 'utf8'))
const dispatchSkill = readFileSync(join(PROFILES, 'clinic-dispatcher', 'skills', 'clinic-management-dispatch', 'SKILL.md'), 'utf8')
const businessSkill = readFileSync(join(PROFILES, 'dental-director', 'skills', 'clinic-business-review', 'SKILL.md'), 'utf8')

/** 轻量 frontmatter 解析（技能文件均为 `---\nname: x\ndescription: "y"\n---` 结构）。 */
function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  assert.ok(m, 'frontmatter 块（首行 --- … ---）缺失')
  const fm = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(name|description):\s*(.*)$/)
    if (kv) fm[kv[1]] = kv[2].replace(/^"(.*)"$/, '$1').trim()
  }
  return fm
}

/** DR-7 ① 调度侧禁词=业务方法论 token（三线框架族+方法论族）；四问结构词与 V 红线属流程豁免。 */
const DISPATCHER_BIZ_TOKENS = ['三线', '经营框架', '经营线', '医疗质量线', '团队线', '拆解方法论', '方法论']

/** DR-7 ② 业务侧禁词=流程机制 token（派工催办/轮次台账/结构模板族）；签发与评审属业务豁免。 */
const DIRECTOR_FLOW_TOKENS = ['派工', '催办', '轮次台账', '结构模板', '四问模板', '任务单结构']

test('DR-7 ① 调度侧档案：clinic-dispatcher profile.json 全文零业务方法论 token', () => {
  const raw = JSON.stringify(dispatcherProfile)
  for (const t of DISPATCHER_BIZ_TOKENS) {
    assert.ok(!raw.includes(t), `clinic-dispatcher/profile.json 含业务方法论 token「${t}」`)
  }
})

test('DR-7 ① 调度侧技能：调度册零业务方法论 token；四问结构词与 V 红线在位（流程豁免正向锚点）', () => {
  for (const t of DISPATCHER_BIZ_TOKENS) {
    assert.ok(!dispatchSkill.includes(t), `调度册含业务方法论 token「${t}」`)
  }
  for (const q of ['要什么产物', '给谁看', '判断标准', '数据从哪来']) {
    assert.ok(dispatchSkill.includes(q), `四问结构词缺失（流程豁免锚点）：${q}`)
  }
  for (const v of ['V-A', 'V-B', 'V-D', 'V-E']) {
    assert.ok(dispatchSkill.includes(v), `V 流程红线缺失（豁免锚点）：${v}`)
  }
  assert.equal(parseFrontmatter(dispatchSkill).name, 'clinic-management-dispatch', 'frontmatter name 与目录不一致')
})

test('DR-7 ② 业务侧档案：dental-director profile.json 全文零流程机制 token', () => {
  const raw = JSON.stringify(directorProfile)
  for (const t of DIRECTOR_FLOW_TOKENS) {
    assert.ok(!raw.includes(t), `dental-director/profile.json 含流程机制 token「${t}」`)
  }
})

test('DR-7 ② 业务侧技能：业务册零流程机制 token；业务判断锚点（V-C 复核/打回格式/签发）在位', () => {
  for (const t of DIRECTOR_FLOW_TOKENS) {
    assert.ok(!businessSkill.includes(t), `业务册含流程机制 token「${t}」`)
  }
  for (const a of ['V-C', '复算', '突变思维', '逐条编号', '签发']) {
    assert.ok(businessSkill.includes(a), `业务判断锚点缺失：${a}`)
  }
  assert.equal(parseFrontmatter(businessSkill).name, 'clinic-business-review', 'frontmatter name 与目录不一致')
})

test('DR-7 ② 三线文字提及+零死链：业务册纯文字提及三线口径，零反引号相对路径加载指令（skill 工具按技能自身目录解析，跨档案死链——0077 R-1 同款）；执行岗母本分别持有（A-10 零重复）', () => {
  // 文字提及正向锚点（R-2 修法）：按线检验点与归属主线表述在位
  for (const t of ['按线核对', '质量线', '经营线', '团队线', '归属主线']) {
    assert.ok(businessSkill.includes(t), `业务册缺三线文字提及：${t}`)
  }
  // 零死链（R-1 修法）：三线只可文字提及，禁反引号相对路径/路径字样
  assert.ok(!businessSkill.includes('clinic-three-lines.md'), '业务册残留三线文件路径字样（跨档案死链，应纯文字提及）')
  assert.doesNotMatch(businessSkill, /`references\/[^`]*`/, '业务册残留反引号相对路径加载指令')
  assert.ok(!JSON.stringify(directorProfile).includes('clinic-three-lines.md'), 'dental-director profile.json 残留三线路径字样（R-1 一并清零）')
  const canonical = readFileSync(join(PROFILES, 'head-nurse', 'skills', 'references', 'clinic-three-lines.md'), 'utf8')
  for (const line of ['质量是诊所的生命线', '下沉执行岗']) {
    assert.ok(!businessSkill.includes(line), `业务册复制了三线原文：「${line}」`)
  }
  assert.equal(existsSync(join(PROFILES, 'clinic-dispatcher', 'skills', 'clinic-management-dispatch', 'references')), false, '流程册迁移不应带 references（三线母本留在执行岗）')
  assert.ok(canonical.includes('医疗质量线') && canonical.includes('经营线') && canonical.includes('团队线'), '执行岗三线母本应在位（引用目标存在性）')
})

test('迁移落位：流程册整体迁移至 clinic-dispatcher/skills/，dental-director 侧旧目录移除', () => {
  assert.equal(existsSync(join(PROFILES, 'dental-director', 'skills', 'clinic-management-dispatch')), false, 'dental-director 侧旧流程册目录未移除')
  assert.equal(existsSync(join(PROFILES, 'clinic-dispatcher', 'skills', 'clinic-management-dispatch', 'SKILL.md')), true, '新岗流程册缺失')
})

test('字符预算：调度册 ≈1000–1200（A-10 预估）、业务册 ≈900–1100（本票预算），均 ≤8192 技能上限', () => {
  assert.ok(dispatchSkill.length >= 1000 && dispatchSkill.length <= 1200, `调度册 ${dispatchSkill.length} 字符超出 1000–1200 预算`)
  assert.ok(businessSkill.length >= 900 && businessSkill.length <= 1100, `业务册 ${businessSkill.length} 字符超出 900–1100 预算`)
  assert.ok(dispatchSkill.length <= 8192 && businessSkill.length <= 8192, '超技能上限 8192')
})

test('A-10 新岗档案规格：显示名/order=19 先于老总/avatar 调·#2B6CB0·assistant/capabilities/delegationTargets 两项/starterPrompts 三条', () => {
  assert.equal(dispatcherProfile.id, 'clinic-dispatcher')
  assert.equal(dispatcherProfile.name, '口腔科管理-调度员', '显示名应按 A-9 规约「口腔科管理-调度员」')
  assert.equal(dispatcherProfile.enabled, true)
  assert.equal(dispatcherProfile.order, 19, 'order=19（入口人格先于老总 20）')
  assert.ok(dispatcherProfile.order < directorProfile.order, '调度员应先于老总出现（入口人格优先）')
  assert.deepEqual(dispatcherProfile.avatar, { preset: 'assistant', color: '#2B6CB0', badge: '调' })
  assert.deepEqual(dispatcherProfile.capabilities, { office: false, webSearch: false, schedule: false, delegation: true, planning: true })
  assert.deepEqual(dispatcherProfile.delegationTargets, ['dental-director', 'head-nurse'], 'delegationTargets 应为两项')
  assert.deepEqual(dispatcherProfile.instructionFiles, [], '本模式不用 instructionFiles（参照 head-nurse 现状）')
  assert.equal(dispatcherProfile.starterPrompts.length, 3, 'starterPrompts 应为 3 条')
  assert.ok(JSON.stringify(dispatcherProfile).includes('clinic-management-dispatch'), '调度岗档案应指向流程册')
})

test('A-10 老总重定位：delegation 关闭+targets 清空（A-10 反方③）、业务岗表述在位、零 ppt-expert 死指向', () => {
  assert.equal(directorProfile.name, '口腔科管理-老总', '显示名应保持 A-9 组合名')
  assert.equal(directorProfile.capabilities.delegation, false, '纯业务岗不再派工（A-10 反方③：delegation 可关）')
  assert.deepEqual(directorProfile.delegationTargets, [], 'delegationTargets 应清空（ppt-expert 死指向清理+派工职责移交调度岗）')
  const raw = JSON.stringify(directorProfile)
  assert.ok(!raw.includes('ppt-expert'), '老总档案残留 ppt-expert 死指向（0078 停用后）')
  assert.ok(raw.includes('clinic-business-review'), '老总档案应指向业务册 clinic-business-review')
  assert.ok(!raw.includes('clinic-management-dispatch'), '老总档案不应再指向流程册（已整体迁移调度岗）')
  assert.ok(directorProfile.title.includes('业务'), 'title 应为业务岗表述（A-10 重定位）')
})

test('registry/mode-presets：nurse 目标态下 dispatcher 映射 dh-clinic-dispatcher、模式预设 dh-mode-nurse 不变', () => {
  assert.equal(presetIdFor('clinic-dispatcher'), 'dh-clinic-dispatcher', '新岗 preset 派生应为 dh-clinic-dispatcher')
  assert.equal(modeShadowId('nurse'), 'dh-mode-nurse', '模式预设 id 口径不变')
})

/** A-10 目标态 nurse 模式（与 tickets/WI-2026-0080/evidence/dev-modes-target.json 一致；roles 顺序采 TICKET 最小换血口径，池无排序语义）。 */
const NURSE_TARGET = {
  id: 'nurse',
  name: '口腔科管理模式',
  enabled: true,
  dispatcher: 'clinic-dispatcher',
  roles: ['dental-director', 'head-nurse', 'clinic-dispatcher'],
}

test('registry/mode-presets：roles 三项投影 + shadow delegationTargets=roles 原样（A-4 桥口径）+ 模式描述含调度员显示名', () => {
  const full = { ...dispatcherProfile, dir: '/tmp/x', skills: [{ name: 'clinic-management-dispatch', description: 'd' }] }
  const shadow = modeShadowProfile(NURSE_TARGET, full)
  assert.equal(shadow.id, 'mode-nurse')
  assert.equal(shadow.order, MODE_PRESET_ORDER)
  assert.equal(NURSE_TARGET.roles.length, 3, 'roles 应为三项（ppt-expert 换血出局、池仍 3）')
  assert.deepEqual(shadow.delegationTargets, NURSE_TARGET.roles, 'shadow.delegationTargets=mode.roles 原样（A-4）')
  assert.ok(shadow.description.includes('口腔科管理-调度员'), '模式描述应含调度员显示名（DR-8 桥联动）')
})

test('registry/mode-presets：buildModePresetDefinition 派工白名单=roles 映射 dh-*（三项）', () => {
  const full = { ...dispatcherProfile, dir: '/tmp/x', skills: [{ name: 'clinic-management-dispatch', description: 'd' }] }
  const def = buildModePresetDefinition(NURSE_TARGET, full)
  assert.equal(def.id, 'dh-mode-nurse')
  assert.equal(def.order, MODE_PRESET_ORDER)
  const delegation = def.plugins.find((p) => p.id === 'delegation')
  const sub = delegation.config.find((c) => c.id === 'tool-subagent')
  assert.deepEqual(sub.config.allowedAgentPresets, ['dh-dental-director', 'dh-head-nurse', 'dh-clinic-dispatcher'], '可派工=mode.roles 映射 dh-*（A-4，0030 口径）')
})
