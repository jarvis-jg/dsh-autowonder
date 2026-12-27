/**
 * WI-2026-0077 T-1 — digital-humans 技能内容结构校验（内容工程票，无 JS 实现代码）。
 * WI-2026-0078 增量 — ADR-0005 v5 A-8 乙案 + A-5：clinic-deck-production 第七技能、
 * 两技能去 nurse 前缀（clinic-scheduling / clinic-training-program）、调度判定表 PPT 行自产化。
 * WI-2026-0080 增量 — ADR-0005 v5 A-10：clinic-management-dispatch 流程册自
 * dental-director 整体迁移至新调度岗 clinic-dispatcher/skills/；老总侧拆出业务册
 * clinic-business-review（V-C 独立复核/终审签发标准/按线检验点）；T3/T4/T10/T13 断言对象随之落位。
 *
 * 校验面（ADR-0005 T2 / D3 回收合并方案 + A-7 调度纯化决议 + DR-1）：
 * 1. head-nurse 六技能 + dental-director 调度技能 frontmatter 与 markdown 结构完整；
 * 2. 每份技能字符数 ≤ SKILL_WARN_CHARS(8192)——与 lib/store.js overBudget 同口径；
 * 3. 调度技能更名 nurse-management-dispatch → clinic-management-dispatch（零注册代价改名）；
 *    三线框架 §1 剥离下沉（A-7：调度员只持流程），四问任务单模板与 V-A~V-E 红线保留；
 * 4. 三线框架下沉共享 references/clinic-three-lines.md + 三份合并技能各含归属引用行；
 * 5. 停用 dental-nurse-supervisor 三技能只读拷贝归档入仓（enabled=false 不删，A-6）。
 *
 * Run: node --test test/skills-structure.test.js   (from digital-humans/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, access } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PROFILES = join(ROOT, 'profiles')
const SKILL_WARN_CHARS = 8192 // 锁定 lib/store.js:8 同一常量，漂移即红

const exists = async (p) => {
  try { await access(p); return true } catch { return false }
}

/** 轻量 frontmatter 解析（技能文件均为 `---\nname: x\ndescription: "y"\n---` 结构，无多行块）。 */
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

async function readSkill(profileId, skillName) {
  const raw = await readFile(join(PROFILES, profileId, 'skills', skillName, 'SKILL.md'), 'utf8')
  return { raw, fm: parseFrontmatter(raw) }
}

const HEAD_NURSE_SKILLS = [
  'clinic-scheduling', 'clinic-training-program', 'clinic-operations-analytics',
  'clinic-infection-qc', 'consumables-ledger', 'marketing-mining-compliance',
  'clinic-deck-production',
]
const ARCHIVED_SKILLS = [
  { name: 'dental-scheduling', ref: 'rules-template.md' },
  { name: 'dental-training-sop', ref: 'sop-and-ppt-structure.md' },
  { name: 'dental-ops-analytics', ref: 'dental-kpi-framework.md' },
]

test('T1 head-nurse 六技能：SKILL.md 存在、frontmatter name 与目录一致、有一级标题', async () => {
  for (const name of HEAD_NURSE_SKILLS) {
    const { raw, fm } = await readSkill('head-nurse', name)
    assert.equal(fm.name, name, `${name}: frontmatter name 与目录名不一致`)
    assert.ok(fm.description?.length > 10, `${name}: description 缺失或过短`)
    assert.match(raw, /^# /m, `${name}: 缺一级标题`)
  }
})

test('T2 每份现役技能字符数 ≤ 8192（store.js SKILL_WARN_CHARS 同口径）', async () => {
  for (const name of HEAD_NURSE_SKILLS) {
    const { raw } = await readSkill('head-nurse', name)
    assert.ok(raw.length <= SKILL_WARN_CHARS, `${name}: ${raw.length} > ${SKILL_WARN_CHARS} 超预算`)
  }
})

test('T3 技能更名与迁移：流程册迁 clinic-dispatcher（0080 A-10）、排班/培训去 nurse 前缀（0078 A-5）、旧目录不复存在', async () => {
  const oldDir = join(PROFILES, 'dental-director', 'skills', 'nurse-management-dispatch')
  assert.equal(await exists(oldDir), false, '旧目录 nurse-management-dispatch 仍在（应已更名）')
  const migratedDir = join(PROFILES, 'dental-director', 'skills', 'clinic-management-dispatch')
  assert.equal(await exists(migratedDir), false, 'dental-director 侧流程册未迁移（0080 A-10 应整体迁至 clinic-dispatcher）')
  const { raw, fm } = await readSkill('clinic-dispatcher', 'clinic-management-dispatch')
  assert.equal(fm.name, 'clinic-management-dispatch')
  assert.match(raw, /^# /m, '缺一级标题')
  assert.ok(raw.length <= SKILL_WARN_CHARS, `字符数 ${raw.length} 超预算`)
  const biz = await readSkill('dental-director', 'clinic-business-review')
  assert.equal(biz.fm.name, 'clinic-business-review', '老总业务册 clinic-business-review 落位失败')
  for (const [oldName, newName] of [['nurse-scheduling', 'clinic-scheduling'], ['nurse-training-program', 'clinic-training-program']]) {
    assert.equal(await exists(join(PROFILES, 'head-nurse', 'skills', oldName)), false, `旧目录 ${oldName} 仍在（A-5 应已更名）`)
    const r = await readSkill('head-nurse', newName)
    assert.equal(r.fm.name, newName, `${newName}: frontmatter name 与目录名不一致`)
  }
})

test('T4 A-7 纯化+A-10 拆分：调度册留四问与 V-A/B/D/E 流程红线、V-C 转介；业务册持 V-C 复核与签发标准', async () => {
  const { raw } = await readSkill('clinic-dispatcher', 'clinic-management-dispatch')
  assert.doesNotMatch(raw, /经营三线框架（拆解的坐标系）/, '§1 三线框架段未剥离')
  // 四问任务单结构模板（D3 对抗④：结构框架保留在调度技能）
  assert.match(raw, /要什么产物/, '四问缺失：要什么产物')
  assert.match(raw, /给谁看/, '四问缺失：给谁看')
  assert.match(raw, /判断标准/, '四问缺失：判断标准')
  assert.match(raw, /数据从哪来/, '四问缺失：数据从哪来')
  // 流程红线四件套在调度册；V-C 拆出（只留转介）
  for (const v of ['V-A', 'V-B', 'V-D', 'V-E']) {
    assert.ok(raw.includes(v), `调度册流程红线 ${v} 缺失`)
  }
  assert.ok(raw.includes('V-C'), '调度册缺 V-C 转介（复核归老总业务册）')
  assert.ok(!raw.includes('复算'), 'V-C 复核方法未拆出（应归业务册）')
  const biz = (await readSkill('dental-director', 'clinic-business-review')).raw
  for (const a of ['复算', '突变思维', '签发', '逐条编号']) {
    assert.ok(biz.includes(a), `业务册缺业务判断锚点：${a}`)
  }
  assert.ok(biz.includes('按线核对'), '业务册缺三线文字提及（按线检验点）')
  assert.ok(!biz.includes('clinic-three-lines.md'), '业务册残留三线文件路径（跨档案死链，应纯文字提及——0080 R-1/R-2）')
})

test('T5 AC2 三线下沉：仓内母本落位 + 各技能 references/clinic-three-lines.md 逐字节一致（0078 起含 clinic-deck-production）', async () => {
  const p = join(PROFILES, 'head-nurse', 'skills', 'references', 'clinic-three-lines.md')
  assert.equal(await exists(p), true, '仓内母本 skills/references/clinic-three-lines.md 缺失')
  const canonical = await readFile(p, 'utf8')
  for (const line of ['医疗质量线', '经营线', '团队线']) {
    assert.ok(canonical.includes(line), `三线定义缺失：${line}`)
  }
  assert.ok(canonical.includes('主线条'), '缺「主线条与牵连线条」归位用法说明')
  for (const name of ['clinic-scheduling', 'clinic-training-program', 'clinic-operations-analytics', 'clinic-deck-production']) {
    const copyPath = join(PROFILES, 'head-nurse', 'skills', name, 'references', 'clinic-three-lines.md')
    assert.equal(await exists(copyPath), true, `${name}: 技能自身 references/clinic-three-lines.md 拷贝缺失（运行时仅可达技能目录内 references）`)
    const copy = await readFile(copyPath, 'utf8')
    assert.equal(copy, canonical, `${name}: 拷贝与仓内母本不一致（逐字节断言防漂移）`)
  }
})

test('T6 AC2 合并技能与汇报工艺技能各含三线归属引用行（相对技能自身目录解析，禁旧共享路径）', async () => {
  for (const name of ['clinic-scheduling', 'clinic-training-program', 'clinic-operations-analytics', 'clinic-deck-production']) {
    const { raw } = await readSkill('head-nurse', name)
    assert.ok(raw.includes('`references/clinic-three-lines.md`'), `${name}: 缺三线归属引用（references/clinic-three-lines.md）`)
    assert.ok(!raw.includes('skills/references/clinic-three-lines.md'), `${name}: 残留旧共享路径 skills/references/clinic-three-lines.md（运行时死链）`)
  }
})

test('T7 references 随迁/裁剪：排班规则模板与 KPI 词典原样随迁，SOP 结构文件删 PPT 半段', async () => {
  const sched = await readFile(join(PROFILES, 'head-nurse', 'skills', 'clinic-scheduling', 'references', 'rules-template.md'), 'utf8')
  assert.ok(sched.includes('排班与管理规则模板'), 'rules-template.md 随迁缺失')
  assert.ok(!sched.includes('自动加载'), 'rules-template.md 残留「自动加载」旧语义（r2/R-3：head-nurse instructionFiles=[]，自动加载为假）')
  assert.ok(!/复制到.*工作区.*根目录/.test(sched), 'rules-template.md 残留「复制到工作区根目录」旧语义（r2/R-3）')
  const kpi = await readFile(join(PROFILES, 'head-nurse', 'skills', 'clinic-operations-analytics', 'references', 'dental-kpi-framework.md'), 'utf8')
  assert.ok(kpi.includes('KPI 口径词典'), 'dental-kpi-framework.md 随迁缺失')
  const ana = (await readSkill('head-nurse', 'clinic-operations-analytics')).raw
  assert.ok(ana.includes('references/dental-kpi-framework.md'), '分析技能缺 KPI 词典入口句（r2/R-2：随迁文件孤儿化）')
  const sop = await readFile(join(PROFILES, 'head-nurse', 'skills', 'clinic-training-program', 'references', 'sop-and-ppt-structure.md'), 'utf8')
  assert.ok(sop.includes('SOP'), 'sop 结构文件随迁缺失')
  assert.doesNotMatch(sop, /培训 PPT 教学大纲骨架/, 'PPT 半段未裁剪（0077 裁剪落位；A-8 后 PPT 工艺内建 clinic-deck-production）')
})

test('T8 回收精华抽查：约束求解/勾稽核账/溯源纪律各落对应技能（0078 更名后路径）', async () => {
  const sched = (await readSkill('head-nurse', 'clinic-scheduling')).raw
  assert.match(sched, /无解.*冲突|冲突.*零静默|零静默违规/, '排班：无解冲突零静默违规缺失')
  assert.match(sched, /XLOOKUP/, '排班：WPS 经典公式红线（禁 XLOOKUP）缺失')
  assert.match(sched, /\.xls/, '排班：.xls 先转换缺失')
  const train = (await readSkill('head-nurse', 'clinic-training-program')).raw
  assert.match(train, /WS\/T/, '培训：权威标准（WS/T）溯源缺失')
  assert.match(train, /本院待核定|待核实/, '培训：【本院待核定】【待核实】红线缺失')
  const ana = (await readSkill('head-nurse', 'clinic-operations-analytics')).raw
  assert.match(ana, /小计|合计/, '分析：脏数据体检（小计行剔除）缺失')
  assert.match(ana, /勾稽/, '分析：100% 勾稽核账缺失')
})

test('T9 AC4 归档快照：dental-nurse-supervisor 三技能+references 只读拷贝入仓，enabled=false', async () => {
  const profRaw = JSON.parse(await readFile(join(PROFILES, 'dental-nurse-supervisor', 'profile.json'), 'utf8'))
  assert.equal(profRaw.enabled, false, '归档档案必须保持 enabled=false')
  assert.equal(profRaw.id, 'dental-nurse-supervisor')
  for (const { name, ref } of ARCHIVED_SKILLS) {
    const raw = await readFile(join(PROFILES, 'dental-nurse-supervisor', 'skills', name, 'SKILL.md'), 'utf8')
    const fm = parseFrontmatter(raw)
    assert.equal(fm.name, name, `归档 ${name}: name 与目录不一致`)
    await readFile(join(PROFILES, 'dental-nurse-supervisor', 'skills', name, 'references', ref), 'utf8')
  }
  const readme = await readFile(join(PROFILES, 'dental-nurse-supervisor', 'README.md'), 'utf8')
  assert.ok(readme.includes('停用'), '归档 README 缺停用来源注记')
  assert.ok(readme.includes('head-nurse'), '归档 README 缺回收去向映射')
})

test('T10 AC3 引用同步：dental-director profile.json 技能名指向新名且 JSON 可解析', async () => {
  const prof = JSON.parse(await readFile(join(PROFILES, 'dental-director', 'profile.json'), 'utf8'))
  const extra = JSON.stringify(prof)
  assert.ok(extra.includes('clinic-business-review'), 'dental-director profile.json 未指向业务册 clinic-business-review（0080）')
  assert.ok(!extra.includes('clinic-management-dispatch'), 'dental-director profile.json 残留流程册引用（0080 已迁移调度岗）')
  assert.ok(!extra.includes('nurse-management-dispatch'), 'profile.json 残留旧技能名 nurse-management-dispatch')
  const disp = JSON.parse(await readFile(join(PROFILES, 'clinic-dispatcher', 'profile.json'), 'utf8'))
  assert.ok(JSON.stringify(disp).includes('clinic-management-dispatch'), 'clinic-dispatcher profile.json 未指向流程册（迁移后指向）')
})

test('T11 结构完整性：head-nurse 七技能（0077 六技能 + 0078 A-8 汇报工艺第七技能）', async () => {
  const { readdir, stat } = await import('node:fs/promises')
  const skillsDir = join(PROFILES, 'head-nurse', 'skills')
  const dirs = []
  for (const d of (await readdir(skillsDir, { withFileTypes: true })).filter(d => d.isDirectory())) {
    if (await exists(join(skillsDir, d.name, 'SKILL.md'))) dirs.push(d.name)
  }
  assert.equal(dirs.length, 7, `head-nurse 技能数应为 7，实际 ${dirs.length}：${dirs.join(',')}`)
})

test('T12 AC3 引用同步：head-nurse profile.json 技能名指向新名 + 汇报自产，零 ppt-expert 残留', async () => {
  const prof = JSON.parse(await readFile(join(PROFILES, 'head-nurse', 'profile.json'), 'utf8'))
  const extra = JSON.stringify(prof)
  for (const name of ['clinic-scheduling', 'clinic-training-program', 'clinic-deck-production']) {
    assert.ok(extra.includes(name), `profile.json 未指向 ${name}`)
  }
  assert.ok(!extra.includes('nurse-scheduling'), 'profile.json 残留旧技能名 nurse-scheduling')
  assert.ok(!extra.includes('nurse-training-program'), 'profile.json 残留旧技能名 nurse-training-program')
  assert.ok(!extra.includes('ppt-expert'), 'profile.json 残留 ppt-expert 协作表述（A-8 乙案应自产）')
  assert.ok(prof.persona.guardrails.includes('ppt_audit'), 'persona.guardrails 缺审计纪律（ppt_audit+render_preview 不过不交）')
  assert.ok(prof.persona.guardrails.includes('ppt-design-mastery'), 'persona.guardrails 缺全局技能加载指引')
})

test('T13 AC2 零 ppt-expert：调度册与业务册均零 ppt-expert 表述，判定表 PPT 行自产口径在位', async () => {
  const { raw } = await readSkill('clinic-dispatcher', 'clinic-management-dispatch')
  const biz = (await readSkill('dental-director', 'clinic-business-review')).raw
  assert.ok(!raw.includes('ppt-expert'), '调度册残留 ppt-expert 表述（A-8 乙案应自产）')
  assert.ok(!biz.includes('ppt-expert'), '业务册残留 ppt-expert 表述')
  assert.ok(raw.includes('同岗一次产出'), '判定表缺「内容+版式同岗一次产出」自产口径')
})

test('T14 AC1 clinic-deck-production 结构：guardrails 三行 + 工具链 + 内容来源口径在位', async () => {
  const { raw, fm } = await readSkill('head-nurse', 'clinic-deck-production')
  assert.equal(fm.name, 'clinic-deck-production')
  assert.ok(raw.includes('ppt-design-mastery'), '缺全局技能 ppt-design-mastery 加载指引')
  for (const tool of ['ppt_build_deck', 'ppt_generate_chart', 'ppt_audit', 'ppt_render_preview']) {
    assert.ok(raw.includes(tool), `缺 PPT Studio 工具链：${tool}`)
  }
  for (const line of ['审计纪律', '不过不交', '内容忠实', '逐一对账', '场景适配']) {
    assert.ok(raw.includes(line), `guardrails 三行缺失：${line}`)
  }
  assert.ok(raw.includes('任务单'), '场景适配口径缺失：受众与场景按任务单')
  assert.match(raw, /老总结论清单/, '内容来源口径缺失：老总结论清单')
  assert.ok(raw.includes('evidence/'), '交付纪律缺失：初稿交 evidence/')
})
