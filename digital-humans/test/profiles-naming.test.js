/**
 * WI-2026-0079 — A-9 内置数字人显示名命名规约（12 项映射表，实做 11 项）结构断言。
 *
 * 规约（ADR-0005 A-9 已拍板）：显示名 = {模式短名}-{名称}；仅 profile.json `name`
 * 字段 + persona/title/description 内旧名引用同步；presetId（dh-<id>）、数字人 id
 * （目录名）、skills 目录、delegationTargets 一律零变动；ppt-expert 行按 A-8 乙案
 * 作废不更名（停用同停用纪律，0078 落地）；aw-dev（待退役 0070）与已停用
 * dental-nurse-supervisor 不在更名表。
 * 边界注：delegationTargets / instructionFiles 快照为 A-9 落版时点值（改前后逐字段
 * 对比证据见票据 evidence/code-delivery.md）；后续票若按拍板调整（如 0080 老总
 * delegation 关闭），须同步更新本快照并在票据中留痕。
 * WI-2026-0080 留痕：dental-director.delegationTargets 按 A-10 反方③关闭清空
 * （原 ['head-nurse','ppt-expert']，ppt-expert 系 0078 停用后的死指向）；版本锚点
 * 按 0080 minor（新档案+技能迁移）升 1.4.0。
 * WI-2026-0081 留痕：版本锚点随文案层 patch 升 1.4.1（head-nurse 文案去护士系残留
 * title/desc/badge、ui-designer 去字面重复；见 tickets/WI-2026-0081/evidence/）；
 * 映射表与 AC1 旧名清零 token 表零变动。
 * skills/ 目录零变动由证据侧 git diff 证明（本票 diff 仅 profile.json + package.json），
 * 此处仅做目录名 slug 结构校验，不锁内容清单（0077 在途技能面零冲突）。
 * Run: node --test test/profiles-naming.test.js   (from digital-humans/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { presetIdFor, SLUG_RE } from '../lib/store.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PROFILES = join(ROOT, 'profiles')

/** A-9 映射表（12 项；ppt-expert 行乙案作废——此处断言「保持原名」） */
const MAPPING = [
  ['aw-dispatcher', '内部·交付调度员', 'IT-交付调度员'],
  ['aw-pm', '内部·产品经理', 'IT-产品经理'],
  ['frontend-dev', '内部·前端工程师', 'IT-前端工程师'],
  ['backend-dev', '内部·后端工程师', 'IT-后端工程师'],
  ['aw-reviewer', '内部·代码评审员', 'IT-代码评审员'],
  ['aw-qa', '内部·测试工程师', 'IT-测试工程师'],
  ['aw-release', '内部·发布工程师', 'IT-发布工程师'],
  ['aw-architect', '内部·技术架构师', 'IT-技术架构师'],
  ['ui-designer', 'UI 设计师', 'IT-UI设计师'],
  ['dental-director', '口腔部门老总', '口腔科管理-老总'],
  ['head-nurse', '护士长', '口腔科管理-门诊运营主管'],
  ['ppt-expert', 'PPT 专家', 'PPT 专家'], // A-8 乙案：不更名
]
const IN_SCOPE = MAPPING.map(([id]) => id)

const loadProfile = (id) => JSON.parse(readFileSync(join(PROFILES, id, 'profile.json'), 'utf8'))
const loadRaw = (id) => readFileSync(join(PROFILES, id, 'profile.json'), 'utf8')

test('AC1 十一项逐一断言：name 按映射表更新为 {模式短名}-{名称}', () => {
  for (const [id, , next] of MAPPING) {
    assert.equal(loadProfile(id).name, next, `${id}.name 应为「${next}」`)
  }
})

test('AC1 ppt-expert 不更名（A-8 乙案）：保持「PPT 专家」，组合名「口腔科管理-PPT专家」不得出现', () => {
  const p = loadProfile('ppt-expert')
  assert.equal(p.name, 'PPT 专家')
  for (const key of ['title', 'description']) {
    assert.ok(!String(p[key]).includes('口腔科管理-PPT专家'), `ppt-expert.${key} 不得含作废组合名`)
  }
})

test('AC1 旧名引用清零：12 个目标 profile.json 原文不含任何旧显示名 token', () => {
  // 「门诊运维主管」为 DR-6 勘误前笔误口径，一并清零；「内部·」前缀整组不得出现
  const OLD_TOKENS = [
    '内部·', 'UI 设计师', '口腔部门老总', '护士长', '门诊运维主管', '口腔科管理-PPT专家',
  ]
  for (const id of IN_SCOPE) {
    const raw = loadRaw(id)
    for (const token of OLD_TOKENS) {
      assert.ok(!raw.includes(token), `${id}/profile.json 仍含旧名 token「${token}」`)
    }
  }
})

test('AC2 数字人 id 零变动：profile.id === 目录名，且 12 档案目录名与映射表一致', () => {
  for (const [id] of MAPPING) {
    const p = loadProfile(id)
    assert.equal(p.id, id, `${id}/profile.json 的 id 字段应与目录名一致`)
  }
  const dirs = readdirSync(PROFILES, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
  for (const id of IN_SCOPE) {
    assert.ok(dirs.includes(id), `profiles/ 下应存在目录 ${id}（目录名零变动）`)
  }
})

test('AC2 presetId 零变动：presetIdFor(id) 恒为 dh-<id>，12 个 preset id 与基线快照一致', () => {
  const EXPECTED_PRESET_IDS = Object.fromEntries(
    MAPPING.map(([id]) => [id, `dh-${id}`]),
  )
  for (const id of IN_SCOPE) {
    const derived = presetIdFor(loadProfile(id).id)
    assert.equal(derived, EXPECTED_PRESET_IDS[id], `${id} 的 preset id 应为 ${EXPECTED_PRESET_IDS[id]}`)
    assert.ok(derived.startsWith('dh-'))
  }
})

test('AC2 delegationTargets / instructionFiles 零变动（A-9 落版时点快照）', () => {
  const IT_INSTRUCTION_FILES = ['CONSTITUTION.md', 'IT_TEAM_CHARTER.md']
  const SNAPSHOT = {
    'aw-dispatcher': { delegationTargets: ['aw-pm', 'aw-dev', 'aw-reviewer', 'aw-qa', 'aw-release'], instructionFiles: IT_INSTRUCTION_FILES },
    'aw-pm': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    'frontend-dev': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    'backend-dev': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    'aw-reviewer': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    'aw-qa': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    'aw-release': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    'aw-architect': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    'ui-designer': { delegationTargets: [], instructionFiles: IT_INSTRUCTION_FILES },
    // 0080 A-10 反方③：delegation 关闭 + ppt-expert 死指向清理（A-9 快照原值 ['head-nurse','ppt-expert']）
    'dental-director': { delegationTargets: [], instructionFiles: [] },
    'head-nurse': { delegationTargets: [], instructionFiles: [] },
    'ppt-expert': { delegationTargets: [], instructionFiles: [] },
  }
  for (const id of IN_SCOPE) {
    const p = loadProfile(id)
    assert.deepEqual(p.delegationTargets, SNAPSHOT[id].delegationTargets, `${id}.delegationTargets 应零变动`)
    assert.deepEqual(p.instructionFiles, SNAPSHOT[id].instructionFiles, `${id}.instructionFiles 应零变动`)
  }
})

test('AC2 skills 目录零变动（结构面）：12 档案 skills/ 子目录名均为合法 slug，且不被本票改名', () => {
  for (const id of IN_SCOPE) {
    const dir = join(PROFILES, id, 'skills')
    let entries = []
    try {
      entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    } catch {
      entries = [] // 无 skills 目录 = 零本地技能（如 ppt-expert），合法
    }
    for (const s of entries) {
      assert.ok(SLUG_RE.test(s), `${id}/skills/${s} 目录名应为合法 slug`)
    }
  }
  // 结构面锚点：老总名下流程册仍挂原技能名（技能更名归 0077/0078，不在本票范围）
  const directorSkills = readdirSync(join(PROFILES, 'dental-director', 'skills'), { withFileTypes: true })
    .filter((e) => e.isDirectory()).map((e) => e.name)
  assert.ok(directorSkills.length >= 1, 'dental-director 应至少持有一个技能目录')
})

test('版本锚点：0081 文案层 patch 落版 1.4.1（继 0080 落 1.4.0，单调成立）', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.version, '1.4.1')
})
