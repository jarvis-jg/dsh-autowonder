/**
 * WI-2027-0003 — 技能清单 store（只读扫描）：`.dsh/skills/`。
 *
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §1 E3 + design §2.5：
 * - 只收目录（readdir withFileTypes isDirectory）；无 SKILL.md → category 'resource'
 *   （references 目录先例）；名字命中 clinic-/dental-/consumables-/marketing- 前缀 → 'clinic'；
 *   其余 → 'sdlc'（design 实测 12/12/1）；
 * - description 取 SKILL.md frontmatter（agents-store.parseFrontmatter 同解析器）；无 SKILL.md
 *   → description '' + sizeBytes 0 + mtime ''；
 * - 软引用 softRefRoles = 角色文件正文含 `.dsh/skills/<name>`——**复用 agents-store 同一次角色
 *   扫描**（roleBodies 参数由 routes 传入 scanAgents 结果，零二次 IO），softRefCount=其长度；
 * - enabled 一期恒 true（停用机制待 Q-2，契约 §3.5 占位勿消费）；
 * - 目录缺失 = dirMissing:true + 空清单（契约 §0 空态引导非错误）。
 */
import { join } from 'node:path'
import { readdir, readFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { parseFrontmatter, fmValue, skillRefsOf } from './agents-store.js'

export const SKILLS_REL_DIR = '.dsh/skills'
export const SKILL_ENTRY_FILENAME = 'SKILL.md'

const CLINIC_PREFIX_RE = /^(clinic|dental|consumables|marketing)-/

/** 分类规则（design §2.5）：无 SKILL.md→resource；clinic 系前缀→clinic；余→sdlc。 */
export function skillCategoryOf(name, hasSkillMd) {
  if (!hasSkillMd) return 'resource'
  return CLINIC_PREFIX_RE.test(name) ? 'clinic' : 'sdlc'
}

/**
 * 只读扫描技能目录：{dir, dirMissing, skills:[{name, category, description, sizeBytes, mtime,
 * softRefRoles, softRefCount, enabled}]}。roleBodies=[{id, body}]（scanAgents 结果投影）。
 * 按 name 排序保证确定性；单目录 SKILL.md 不可读不炸清单（数据面）。
 */
export async function scanSkills(ws, roleBodies = []) {
  const dir = join(ws, SKILLS_REL_DIR)
  if (!existsSync(dir)) return { dir, dirMissing: true, skills: [] }
  const refsBySkill = new Map()
  for (const rb of Array.isArray(roleBodies) ? roleBodies : []) {
    if (!rb || typeof rb.body !== 'string') continue
    for (const name of skillRefsOf(rb.body)) {
      if (!refsBySkill.has(name)) refsBySkill.set(name, [])
      refsBySkill.get(name).push(typeof rb.id === 'string' ? rb.id : String(rb.id))
    }
  }
  const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const skills = []
  for (const e of entries) {
    const entryPath = join(dir, e.name, SKILL_ENTRY_FILENAME)
    const has = existsSync(entryPath)
    let description = ''
    let sizeBytes = 0
    let mtime = ''
    if (has) {
      try {
        const [text, st] = await Promise.all([readFile(entryPath, 'utf8'), stat(entryPath)])
        description = fmValue(parseFrontmatter(text).fm, 'description')
        sizeBytes = st.size
        mtime = st.mtime.toISOString()
      } catch { /* 读取失败按无 SKILL.md 口径降级（resource 空描述），不炸清单 */ }
    }
    const softRefRoles = refsBySkill.get(e.name) || []
    skills.push({
      name: e.name,
      category: skillCategoryOf(e.name, has),
      description,
      sizeBytes,
      mtime,
      softRefRoles,
      softRefCount: softRefRoles.length,
      enabled: true, // 一期恒 true（停用机制待 Q-2，契约 §3.5 占位）
    })
  }
  return { dir, dirMissing: false, skills }
}
