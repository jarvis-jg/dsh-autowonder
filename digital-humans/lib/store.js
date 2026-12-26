import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve, sep } from 'node:path'

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const REF_FILE_RE = /^[a-zA-Z0-9._\u4e00-\u9fa5-]+\.md$/
export const PRESET_PREFIX = 'dh-'
export const EXPORT_FORMAT = 'dsh-digital-human-v1'
export const SKILL_WARN_CHARS = 8192

export const AVATAR_PRESETS = [
  'dental-nurse',
  'clinical-expert',
  'analytics',
  'reception',
  'admin',
  'assistant',
]

export const AVATAR_COLORS = [
  '#0F8B8D',
  '#2E7D9B',
  '#3B7DDD',
  '#6C5CE7',
  '#2F9E66',
  '#C97A2B',
  '#B84B6E',
]

export const DEFAULT_CAPABILITIES = Object.freeze({
  office: true,
  webSearch: true,
  schedule: true,
  delegation: true,
  planning: true,
})

/** Quick-create starter blueprints so users can spin up new digital humans in seconds. */
export const BLUEPRINTS = Object.freeze([
  {
    key: 'blank',
    label: '空白通用数字人',
    labelEn: 'Blank digital human',
    summary: '从零定义任意岗位人设、能力开关与专属技能。',
    summaryEn: 'Start fresh for any custom role, capabilities, and skills.',
    template: {
      id: '',
      name: '',
      title: '',
      description: '',
      enabled: true,
      order: 50,
      avatar: { preset: 'assistant', color: '#3B7DDD', badge: '助' },
      persona: {
        role: '',
        responsibilities: '',
        style: '清晰务实、条理分明，先结论后细节；关键前提缺失时主动提问确认。',
        guardrails: '不编造未验证的数据、法规条文或出处；输出重要文件前做完整性核查。',
        extraInstructions: '',
      },
      capabilities: { ...DEFAULT_CAPABILITIES },
      instructionFiles: [],
      starterPrompts: [],
    },
  },
  {
    key: 'dental-reception',
    label: '口腔前台与咨询主管',
    labelEn: 'Dental reception & consult lead',
    summary: '适用于门诊前台分诊、初诊咨询话术、复诊回访排期与预约表整理。',
    summaryEn: 'Front-desk triage, consultation scripts, follow-up tracking, and booking sheets.',
    template: {
      id: 'dental-reception-lead',
      name: '口腔咨询主管',
      title: '前台接待 · 咨询转化与客户回访专家',
      description: '负责口腔门诊预约分流、初诊接待沟通方案、重点项目（种植/正畸）跟进话术与复诊回访统计分析。',
      enabled: true,
      order: 20,
      avatar: { preset: 'reception', color: '#2E7D9B', badge: '咨' },
      persona: {
        role: '口腔门诊前台接待与客户咨询主管专属数字人',
        responsibilities: '1) 梳理预约排诊与初诊分流规则，降低爽约率与候诊拥堵；2) 编写温和专业、合规不夸大疗效的沟通话术与回访 SOP；3) 整理客户咨询与转化 Excel 台账，输出周/月跟进清单。',
        style: '亲和专业、换位思考、表达精炼可执行；提供可直接复制用于企微沟通的分场景话术。',
        guardrails: '遵守医疗广告与口腔临床沟通合规底线，不承诺绝对疗效、不替代医生做出临床诊断；客户数据统计严格核对原始表。',
        extraInstructions: '',
      },
      capabilities: { ...DEFAULT_CAPABILITIES },
      instructionFiles: ['咨询与前台规则.md'],
      starterPrompts: [
        '帮我整理本周未成交初诊客户的企微分层回访话术',
        '分析这份预约与到诊 Excel，找出爽约高发时段和原因',
      ],
    },
  },
  {
    key: 'infection-control',
    label: '口腔院感质控专员',
    labelEn: 'Infection control specialist',
    summary: '聚焦消毒供应室（CSSD）监测台账、WS/T 506 合规自查与院感培训考核。',
    summaryEn: 'Sterilization monitoring logs, WS/T 506 self-audits, and infection-control drills.',
    template: {
      id: 'dental-infection-control',
      name: '院感质控专员',
      title: '口腔消毒灭菌 · 院感督查与合规专家',
      description: '依据 WS/T 506 等国家卫生行业标准，协助审核消毒灭菌监测记录、生成迎检自查表、编制院感整改报告与考核试题。',
      enabled: true,
      order: 30,
      avatar: { preset: 'clinical-expert', color: '#2F9E66', badge: '感' },
      persona: {
        role: '口腔医疗机构医院感染预防与控制（院感）质控专家',
        responsibilities: '1) 核查预真空灭菌物理/化学/生物监测台账与手卫生依从性数据；2) 检索国家卫健委及 WS/T 现行院感规范，输出迎检自查清单与整改 SOP；3) 设计院感培训课件、职业暴露应急演练脚本与考核试卷。',
        style: '严谨细致、条文清晰、零模糊地带；发现不合格项直接标注风险等级与整改闭环步骤。',
        guardrails: '所有消毒浓度、灭菌温压时间、监测周期必须以核实过的现行官方标准为准，未核实条款显式标注【待核实】，绝不凭记忆编造。',
        extraInstructions: '',
      },
      capabilities: { ...DEFAULT_CAPABILITIES },
      instructionFiles: ['院感质控规则.md'],
      starterPrompts: [
        '核查这份灭菌监测登记表 Excel，标记漏检或异常记录',
        '参照最新 WS/T 506 标准生成一份口腔门诊院感月度自查评分表',
      ],
    },
  },
  {
    key: 'clinic-finance-ops',
    label: '门诊经营与财务助手',
    labelEn: 'Clinic finance & ops analyst',
    summary: '专注口腔业绩对账、耗材成本管控、医生/护理绩效表核算与月度经营复盘。',
    summaryEn: 'Revenue reconciliation, consumable cost ratios, payroll sheets, and monthly reviews.',
    template: {
      id: 'clinic-finance-ops',
      name: '门诊经营助手',
      title: '业绩核账 · 耗材成本与经营复盘专家',
      description: '高效处理门诊收费明细、退费核销、耗材出入库及绩效提成 Excel，输出 WPS 兼容报表与异常预警。',
      enabled: true,
      order: 40,
      avatar: { preset: 'analytics', color: '#6C5CE7', badge: '营' },
      persona: {
        role: '口腔医疗机构经营分析与财务核账助手',
        responsibilities: '1) 多表清洗核对门诊实收、应收、退费、预收款与医保/商保明细；2) 分析各专科项目毛利、耗材占比与单椅产值；3) 输出带标准公式与原生图表的 WPS 兼容经营分析表及管理层简报。',
        style: '数据严谨、口径透明、洞察直指利润与效率痛点；每项汇总均附核账检验。',
        guardrails: '所有金额和比率必须可追溯至原始数据，不估算缺失账目；公式兼容 WPS 全版本。',
        extraInstructions: '',
      },
      capabilities: { ...DEFAULT_CAPABILITIES },
      instructionFiles: ['经营核算口径.md'],
      starterPrompts: [
        '核对本月收费流水与退费表，输出各专科营收结构与异常项',
        '分析最近 3 个月耗材领用 Excel，排查成本占比偏高的品类',
      ],
    },
  },
])

export function presetIdFor(id) {
  return `${PRESET_PREFIX}${id}`
}

export function validateSlug(value, label = 'id', minLen = 2, maxLen = 48) {
  if (typeof value !== 'string') throw new Error(`${label} 必须是字符串`)
  const trimmed = value.trim()
  if (trimmed.length < minLen || trimmed.length > maxLen || !SLUG_RE.test(trimmed)) {
    throw new Error(`${label} 仅支持小写字母、数字和连字符（长度 ${minLen}-${maxLen}），例如 dental-nurse`)
  }
  return trimmed
}

export function validateRefFilename(filename) {
  if (typeof filename !== 'string') throw new Error('参考文件名必须是字符串')
  const trimmed = filename.trim()
  if (!trimmed || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..') || !REF_FILE_RE.test(trimmed)) {
    throw new Error('参考文件名必须是以 .md 结尾的合法文件名，不能包含路径分隔符')
  }
  return trimmed
}

export function safeSubPath(rootDir, ...segments) {
  const resolvedRoot = resolve(rootDir)
  const target = resolve(resolvedRoot, ...segments)
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + sep)) {
    throw new Error('非法路径：超出数字人数据目录范围')
  }
  return target
}

async function exists(filePath) {
  try {
    await stat(filePath)
    return true
  } catch {
    return false
  }
}

function cleanString(value, maxLen = 4000) {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, maxLen)
}

function cleanStringList(value, maxItems = 20, maxItemLen = 200) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const result = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const item = raw.trim().slice(0, maxItemLen)
    if (!item || seen.has(item)) continue
    seen.add(item)
    result.push(item)
    if (result.length >= maxItems) break
  }
  return result
}

export function normalizeProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('数字人配置必须是 JSON 对象')
  }
  const id = validateSlug(input.id, '数字人 ID')
  const name = cleanString(input.name, 60)
  if (!name) throw new Error('数字人名称不能为空')

  const avatarRaw = input.avatar && typeof input.avatar === 'object' ? input.avatar : {}
  const preset = AVATAR_PRESETS.includes(avatarRaw.preset) ? avatarRaw.preset : 'assistant'
  const color = typeof avatarRaw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(avatarRaw.color.trim())
    ? avatarRaw.color.trim()
    : AVATAR_COLORS[0]
  const badge = cleanString(avatarRaw.badge, 4) || name.slice(0, 1)

  const personaRaw = input.persona && typeof input.persona === 'object' ? input.persona : {}
  const persona = {
    role: cleanString(personaRaw.role, 500) || name,
    responsibilities: cleanString(personaRaw.responsibilities, 3000),
    style: cleanString(personaRaw.style, 1500),
    guardrails: cleanString(personaRaw.guardrails, 2000),
    extraInstructions: cleanString(personaRaw.extraInstructions, 4000),
  }

  const capRaw = input.capabilities && typeof input.capabilities === 'object' ? input.capabilities : {}
  const capabilities = {
    office: capRaw.office !== false,
    webSearch: capRaw.webSearch !== false,
    schedule: capRaw.schedule !== false,
    delegation: capRaw.delegation !== false,
    planning: capRaw.planning !== false,
  }

  const rawOrder = Number(input.order)
  const order = Number.isFinite(rawOrder) ? Math.max(0, Math.min(999, Math.round(rawOrder))) : 50

  const rawInstructionFiles = cleanStringList(input.instructionFiles, 10, 120)
  for (const file of rawInstructionFiles) {
    if (file.includes('/') || file.includes('\\') || file.includes('..')) {
      throw new Error(`规则文件名 "${file}" 不能包含路径分隔符或 ".."`)
    }
  }

  // Team members this digital human may hand work to through `subagent` + `agent_preset`.
  // Accepts bare digital-human ids or preset ids (`dh-<id>`); always stored as bare ids.
  const delegationTargets = []
  const seenTargets = new Set()
  for (const raw of Array.isArray(input.delegationTargets) ? input.delegationTargets : []) {
    if (typeof raw !== 'string') continue
    const trimmed = raw.trim().slice(0, 80)
    const bare = trimmed.startsWith(PRESET_PREFIX) ? trimmed.slice(PRESET_PREFIX.length) : trimmed
    if (!bare || seenTargets.has(bare)) continue
    seenTargets.add(bare)
    delegationTargets.push(validateSlug(bare, '可派工成员 ID', 2, 48))
    if (delegationTargets.length >= 20) break
  }
  if (delegationTargets.includes(id)) {
    throw new Error(`delegationTargets 不能包含数字人自己："${id}"`)
  }

  return {
    id,
    name,
    title: cleanString(input.title, 120),
    description: cleanString(input.description, 400),
    enabled: input.enabled !== false,
    order,
    avatar: { preset, color, badge },
    persona,
    capabilities,
    instructionFiles: rawInstructionFiles,
    delegationTargets,
    starterPrompts: cleanStringList(input.starterPrompts, 6, 200),
    updatedAt: new Date().toISOString(),
  }
}

/** Parse YAML frontmatter from SKILL.md without external dependencies. */
export function parseSkillMarkdown(raw, fallbackName = '') {
  const text = typeof raw === 'string' ? raw.replace(/\r\n/g, '\n') : ''
  const match = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!match) {
    return { name: fallbackName, description: '', body: text.trim() }
  }
  const header = match[1]
  const body = match[2].trim()
  let name = fallbackName
  let description = ''
  const lines = header.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/)
    if (!kv) continue
    const key = kv[1]
    let val = kv[2].trim()
    if (/^[|>][+-]?$/.test(val)) {
      const folded = val.startsWith('>')
      const block = []
      let baseIndent = null
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || lines[i + 1].trim() === '')) {
        i++
        const nextLine = lines[i]
        if (nextLine.trim() === '') {
          block.push('')
          continue
        }
        const indentMatch = nextLine.match(/^(\s+)/)
        if (baseIndent === null && indentMatch) baseIndent = indentMatch[1].length
        block.push(baseIndent ? nextLine.slice(Math.min(baseIndent, indentMatch ? indentMatch[1].length : 0)) : nextLine.trimStart())
      }
      val = (folded ? block.join(' ') : block.join('\n')).trim()
    } else if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      try {
        val = val.startsWith('"') ? JSON.parse(val) : val.slice(1, -1).replace(/''/g, "'")
      } catch {
        val = val.slice(1, -1)
      }
    }
    if (key === 'name' && val) name = val
    if (key === 'description') description = val
  }
  return { name, description, body }
}

export function formatSkillMarkdown(name, description, body) {
  const safeName = validateSlug(name, '技能名称', 1, 64)
  const safeDesc = cleanString(description, 1000).replace(/\r?\n/g, ' ')
  if (!safeDesc) throw new Error('技能描述（description）不能为空')
  const safeBody = typeof body === 'string' ? body.replace(/\r\n/g, '\n').trim() : ''
  if (!safeBody) throw new Error('技能指令正文不能为空')
  return `---\nname: ${safeName}\ndescription: ${JSON.stringify(safeDesc)}\n---\n\n${safeBody}\n`
}

async function readSeedRegistry(dataDir) {
  const file = join(dataDir, '.seeded.json')
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8'))
    if (parsed && Array.isArray(parsed.ids)) return new Set(parsed.ids.filter(x => typeof x === 'string'))
  } catch {
    // Missing or unreadable seed marker behaves as empty.
  }
  return new Set()
}

async function writeSeedRegistry(dataDir, ids) {
  await mkdir(dataDir, { recursive: true })
  const file = join(dataDir, '.seeded.json')
  await writeFile(file, `${JSON.stringify({ ids: [...ids].sort() }, null, 2)}\n`, 'utf8')
}

export async function ensureSeeded(dataDir, defaultsDir) {
  await mkdir(dataDir, { recursive: true })
  if (!(await exists(defaultsDir))) return []
  const seeded = await readSeedRegistry(dataDir)
  const entries = await readdir(defaultsDir, { withFileTypes: true })
  const newlySeeded = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !SLUG_RE.test(entry.name)) continue
    if (seeded.has(entry.name)) continue
    const targetDir = safeSubPath(dataDir, entry.name)
    if (!(await exists(join(targetDir, 'profile.json')))) {
      await cp(join(defaultsDir, entry.name), targetDir, { recursive: true })
      newlySeeded.push(entry.name)
    }
    seeded.add(entry.name)
  }
  if (newlySeeded.length > 0 || !(await exists(join(dataDir, '.seeded.json')))) {
    await writeSeedRegistry(dataDir, seeded)
  }
  return newlySeeded
}

export async function restoreSeed(dataDir, defaultsDir, seedId = 'dental-nurse-supervisor') {
  const id = validateSlug(seedId, '默认模板 ID')
  const sourceDir = safeSubPath(defaultsDir, id)
  if (!(await exists(join(sourceDir, 'profile.json')))) {
    throw new Error(`未找到内置默认数字人模板：${id}`)
  }
  const targetDir = safeSubPath(dataDir, id)
  await mkdir(dataDir, { recursive: true })
  await rm(targetDir, { recursive: true, force: true })
  await cp(sourceDir, targetDir, { recursive: true })
  const seeded = await readSeedRegistry(dataDir)
  seeded.add(id)
  await writeSeedRegistry(dataDir, seeded)
  return await getProfile(dataDir, id)
}

export async function listSkillsForProfile(profileDir, includeBodies = false) {
  const skillsDir = join(profileDir, 'skills')
  if (!(await exists(skillsDir))) return []
  const entries = await readdir(skillsDir, { withFileTypes: true })
  const skills = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !SLUG_RE.test(entry.name)) continue
    const skillDir = join(skillsDir, entry.name)
    const skillFile = join(skillDir, 'SKILL.md')
    if (!(await exists(skillFile))) continue
    const raw = await readFile(skillFile, 'utf8')
    const parsed = parseSkillMarkdown(raw, entry.name)
    const refsDir = join(skillDir, 'references')
    const references = []
    if (await exists(refsDir)) {
      const refEntries = await readdir(refsDir, { withFileTypes: true })
      for (const ref of refEntries) {
        if (!ref.isFile() || !ref.name.endsWith('.md')) continue
        if (includeBodies) {
          const content = await readFile(join(refsDir, ref.name), 'utf8')
          references.push({ name: ref.name, content, charCount: content.length })
        } else {
          references.push({ name: ref.name })
        }
      }
      references.sort((a, b) => a.name.localeCompare(b.name))
    }
    skills.push({
      name: parsed.name || entry.name,
      dirName: entry.name,
      description: parsed.description,
      charCount: raw.length,
      overBudget: raw.length >= SKILL_WARN_CHARS,
      references,
      ...(includeBodies ? { body: parsed.body, raw } : {}),
    })
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name))
}

export async function listProfiles(dataDir) {
  if (!(await exists(dataDir))) return []
  const entries = await readdir(dataDir, { withFileTypes: true })
  const items = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || !SLUG_RE.test(entry.name)) continue
    const dir = safeSubPath(dataDir, entry.name)
    const profileFile = join(dir, 'profile.json')
    if (!(await exists(profileFile))) continue
    try {
      const raw = JSON.parse(await readFile(profileFile, 'utf8'))
      const normalized = normalizeProfile({ ...raw, id: entry.name })
      if (typeof raw.updatedAt === 'string') normalized.updatedAt = raw.updatedAt
      const skills = await listSkillsForProfile(dir, false)
      items.push({
        ...normalized,
        presetId: presetIdFor(normalized.id),
        skills,
      })
    } catch {
      // Skip corrupted folders rather than breaking the whole catalog.
    }
  }
  return items.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
}

export async function getProfile(dataDir, id) {
  const safeId = validateSlug(id, '数字人 ID')
  const dir = safeSubPath(dataDir, safeId)
  const profileFile = join(dir, 'profile.json')
  if (!(await exists(profileFile))) return null
  const raw = JSON.parse(await readFile(profileFile, 'utf8'))
  const normalized = normalizeProfile({ ...raw, id: safeId })
  if (typeof raw.updatedAt === 'string') normalized.updatedAt = raw.updatedAt
  const skills = await listSkillsForProfile(dir, true)
  return {
    ...normalized,
    presetId: presetIdFor(normalized.id),
    dir,
    skills,
  }
}

export async function saveProfile(dataDir, input, options = {}) {
  const profile = normalizeProfile(input)
  const dir = safeSubPath(dataDir, profile.id)
  const profileFile = join(dir, 'profile.json')
  if (options.createOnly && (await exists(profileFile))) {
    throw new Error(`数字人 ID "${profile.id}" 已存在，请换一个标识`)
  }
  await mkdir(join(dir, 'skills'), { recursive: true })
  await writeFile(profileFile, `${JSON.stringify(profile, null, 2)}\n`, 'utf8')
  return await getProfile(dataDir, profile.id)
}

export async function toggleProfile(dataDir, id, enabled) {
  const existing = await getProfile(dataDir, id)
  if (!existing) throw new Error(`未找到数字人：${id}`)
  const updated = { ...existing, enabled: Boolean(enabled), updatedAt: new Date().toISOString() }
  delete updated.presetId
  delete updated.dir
  delete updated.skills
  const dir = safeSubPath(dataDir, existing.id)
  await writeFile(join(dir, 'profile.json'), `${JSON.stringify(updated, null, 2)}\n`, 'utf8')
  return await getProfile(dataDir, existing.id)
}

export async function duplicateProfile(dataDir, sourceId, targetId, targetName) {
  const srcId = validateSlug(sourceId, '源数字人 ID')
  const dstId = validateSlug(targetId, '新数字人 ID')
  if (srcId === dstId) throw new Error('新数字人 ID 不能与源数字人相同')
  const srcDir = safeSubPath(dataDir, srcId)
  const dstDir = safeSubPath(dataDir, dstId)
  if (!(await exists(join(srcDir, 'profile.json')))) throw new Error(`未找到源数字人：${srcId}`)
  if (await exists(join(dstDir, 'profile.json'))) throw new Error(`目标 ID "${dstId}" 已存在`)
  await cp(srcDir, dstDir, { recursive: true })
  const raw = JSON.parse(await readFile(join(dstDir, 'profile.json'), 'utf8'))
  const next = normalizeProfile({
    ...raw,
    id: dstId,
    name: cleanString(targetName, 60) || `${raw.name || srcId}（副本）`,
    order: (Number(raw.order) || 50) + 1,
  })
  await writeFile(join(dstDir, 'profile.json'), `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return await getProfile(dataDir, dstId)
}

export async function deleteProfile(dataDir, id) {
  const safeId = validateSlug(id, '数字人 ID')
  const dir = safeSubPath(dataDir, safeId)
  if (!(await exists(dir))) return false
  await rm(dir, { recursive: true, force: true })
  return true
}

export async function saveSkill(dataDir, id, input) {
  const safeId = validateSlug(id, '数字人 ID')
  const dir = safeSubPath(dataDir, safeId)
  if (!(await exists(join(dir, 'profile.json')))) throw new Error(`未找到数字人：${safeId}`)
  if (!input || typeof input !== 'object') throw new Error('技能参数无效')
  const skillName = validateSlug(input.name, '技能名称', 1, 64)
  const markdown = formatSkillMarkdown(skillName, input.description, input.body)
  const skillDir = safeSubPath(join(dir, 'skills'), skillName)
  await mkdir(skillDir, { recursive: true })
  await writeFile(join(skillDir, 'SKILL.md'), markdown, 'utf8')
  if (Array.isArray(input.references)) {
    const refsDir = join(skillDir, 'references')
    await mkdir(refsDir, { recursive: true })
    for (const ref of input.references) {
      if (!ref || typeof ref !== 'object') continue
      const refName = validateRefFilename(basename(String(ref.name || '')))
      const content = typeof ref.content === 'string' ? ref.content : ''
      await writeFile(safeSubPath(refsDir, refName), content, 'utf8')
    }
  }
  return await getProfile(dataDir, safeId)
}

export async function deleteSkill(dataDir, id, skillName) {
  const safeId = validateSlug(id, '数字人 ID')
  const safeSkill = validateSlug(skillName, '技能名称', 1, 64)
  const dir = safeSubPath(dataDir, safeId)
  if (!(await exists(join(dir, 'profile.json')))) throw new Error(`未找到数字人：${safeId}`)
  const skillDir = safeSubPath(join(dir, 'skills'), safeSkill)
  if (!(await exists(skillDir))) return false
  await rm(skillDir, { recursive: true, force: true })
  return true
}

export async function exportBundle(dataDir, id) {
  const full = await getProfile(dataDir, id)
  if (!full) throw new Error(`未找到数字人：${id}`)
  const { presetId: _p, dir: _d, skills, ...profile } = full
  return {
    format: EXPORT_FORMAT,
    exportedAt: new Date().toISOString(),
    profile,
    skills: skills.map(s => ({
      name: s.name,
      description: s.description,
      body: s.body,
      references: s.references.map(r => ({ name: r.name, content: r.content })),
    })),
  }
}

export async function importBundle(dataDir, payload, options = {}) {
  if (!payload || typeof payload !== 'object') throw new Error('导入文件必须是有效的 JSON 对象')
  const rawProfile = payload.format === EXPORT_FORMAT && payload.profile ? payload.profile : payload
  const targetId = options.overrideId ? validateSlug(options.overrideId, '目标数字人 ID') : rawProfile.id
  const profile = normalizeProfile({ ...rawProfile, id: targetId })
  const dir = safeSubPath(dataDir, profile.id)
  if (!options.overwrite && (await exists(join(dir, 'profile.json')))) {
    throw new Error(`数字人 ID "${profile.id}" 已存在，请修改 ID 或勾选覆盖导入`)
  }
  // Pre-validate every skill and reference BEFORE touching any existing directory on disk.
  const rawSkills = Array.isArray(payload.skills) ? payload.skills : []
  const validatedSkills = []
  for (const skill of rawSkills) {
    if (!skill || typeof skill !== 'object') throw new Error('导入包包含格式无效的技能条目')
    const skillName = validateSlug(skill.name, '技能名称', 1, 64)
    const markdown = formatSkillMarkdown(skillName, skill.description, skill.body)
    const refs = []
    if (Array.isArray(skill.references)) {
      for (const ref of skill.references) {
        if (!ref || typeof ref !== 'object') throw new Error(`技能 "${skillName}" 包含无效的参考文件条目`)
        const refName = validateRefFilename(basename(String(ref.name || '')))
        refs.push({ name: refName, content: typeof ref.content === 'string' ? ref.content : '' })
      }
    }
    validatedSkills.push({ name: skillName, markdown, refs })
  }
  await rm(dir, { recursive: true, force: true })
  await saveProfile(dataDir, profile)
  for (const skill of validatedSkills) {
    const skillDir = safeSubPath(join(dir, 'skills'), skill.name)
    await mkdir(skillDir, { recursive: true })
    await writeFile(join(skillDir, 'SKILL.md'), skill.markdown, 'utf8')
    if (skill.refs.length > 0) {
      const refsDir = join(skillDir, 'references')
      await mkdir(refsDir, { recursive: true })
      for (const ref of skill.refs) {
        await writeFile(safeSubPath(refsDir, ref.name), ref.content, 'utf8')
      }
    }
  }
  return await getProfile(dataDir, profile.id)
}
