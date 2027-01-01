/**
 * WI-2027-0003 — 角色文件面 store（只读扫描）：`.agents/roles/*.md`。
 *
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §1 E1/E2：
 * - frontmatter 解析（key: value 平面式样，引号剥离）；status 推导（design §2.4 / DR-1）：
 *   `status:` ∈ {active, retired, disabled}，缺省 active（aw-dev=retired / dental-nurse-supervisor=
 *   disabled 由本票 implement 补字段——additive，注册器只读 dispatcher 两文件不涉）；
 * - 正文 H2 锚点 sections（五段 role/responsibilities/style/guardrails/extraInstructions +
 *   skills + delegationTargets）；软引用 = 正文含 `.dsh/skills/<name>` 字样（去重保序）；
 *   delegationTargets = 该段 `- <name>` 列表解析（无段/（无）→ []）；
 * - group：modes.json it.roles 含 → 'it'，nurse.roles 含 → 'dental'，否则 'common'；
 *   referencedModes = 含该角色的 mode（binding=roleBindings 命中键，多键取首个，无则省略）；
 * - 目录缺失 = dirMissing:true + 空清单（空态引导非错误，契约 §0）。
 * 只读：本模块零写面；id 白名单 `^[a-z][a-z0-9-]*$` 防路径穿越（loadSquads 同款）。
 */
import { join } from 'node:path'
import { readdir, readFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'

export const ROLES_REL_DIR = '.agents/roles'
export const AGENT_ID_RE = /^[a-z][a-z0-9-]*$/
export const AGENT_STATUSES = ['active', 'retired', 'disabled']
/** overLimit 红线（契约 §0：5KB）。 */
export const OVER_LIMIT_BYTES = 5120

const FM_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

/** 平面 frontmatter 解析：--- 块内 `key: value` 行 → {fm, body}；无块 → {fm:{}, body:原文}。 */
export function parseFrontmatter(text) {
  const s = String(text ?? '')
  const m = s.match(FM_RE)
  if (!m) return { fm: {}, body: s }
  const fm = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][\w-]*):\s*(.*)$/)
    if (kv) fm[kv[1]] = kv[2].trim()
  }
  return { fm, body: s.slice(m[0].length) }
}

/** frontmatter 标量取值：剥离成对引号；缺键 → ''。 */
export function fmValue(fm, key) {
  const v = fm?.[key]
  if (typeof v !== 'string') return ''
  const t = v.trim()
  return (t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")) ? t.slice(1, -1) : t
}

/** 状态推导：frontmatter status ∈ 枚举 → 值；缺省/垃圾 → active（design §2.4）。 */
export function agentStatusOf(fm) {
  const v = fmValue(fm, 'status')
  return AGENT_STATUSES.includes(v) ? v : 'active'
}

/** 正文 H2 锚点：`## 标题` → {anchor, title}（本仓角色文件五段+skills+delegationTargets）。 */
export function sectionsOf(body) {
  const out = []
  for (const m of String(body ?? '').matchAll(/^##\s+(.+?)\s*$/gm)) {
    const title = m[1].trim()
    out.push({ anchor: title, title })
  }
  return out
}

/** 软引用：正文含 `.dsh/skills/<name>` 字样，去重保序（E1 softRefSkills / E3 softRefRoles 共用口径）。 */
export function skillRefsOf(body) {
  const seen = new Set()
  const out = []
  for (const m of String(body ?? '').matchAll(/\.dsh\/skills\/([a-z0-9][a-z0-9-]*)/g)) {
    if (!seen.has(m[1])) { seen.add(m[1]); out.push(m[1]) }
  }
  return out
}

/** `## delegationTargets` 段列表解析：`- <name>` 行（取首词，剥修饰符）；无段/（无）→ []。 */
export function delegationTargetsOf(body) {
  const s = String(body ?? '')
  const m = s.match(/^##\s*delegationTargets\s*$/m)
  if (!m) return []
  const rest = s.slice(m.index + m[0].length)
  const next = rest.search(/^##\s/m)
  const seg = next >= 0 ? rest.slice(0, next) : rest
  const out = []
  for (const line of seg.split(/\r?\n/)) {
    const li = line.match(/^\s*-\s+(.+?)\s*$/)
    if (!li) continue
    const name = li[1].split(/\s+/)[0].replace(/[`*]/g, '')
    if (name && !/^[（(]/.test(name)) out.push(name)
  }
  return out
}

/** group 推导：it.roles 含 → 'it'；nurse.roles 含 → 'dental'；否则 'common'（契约 §1 E1）。 */
export function groupOf(id, modes) {
  const rolesIn = (modeId) => {
    const mode = (Array.isArray(modes) ? modes : []).find((m) => m?.id === modeId)
    return Array.isArray(mode?.roles) && mode.roles.includes(id)
  }
  if (rolesIn('it')) return 'it'
  if (rolesIn('nurse')) return 'dental'
  return 'common'
}

/** referencedModes：含该角色的 mode → {modeId, binding?}；binding=roleBindings 命中键（多键取首个键序）。 */
export function referencedModesOf(id, modes) {
  const out = []
  for (const mode of Array.isArray(modes) ? modes : []) {
    if (!mode || typeof mode.id !== 'string') continue
    const roles = Array.isArray(mode.roles) ? mode.roles : []
    if (!roles.includes(id)) continue
    const bindings = mode.roleBindings && typeof mode.roleBindings === 'object' ? mode.roleBindings : {}
    const bindingKey = Object.keys(bindings).find((k) => bindings[k] === id)
    out.push(bindingKey ? { modeId: mode.id, binding: bindingKey } : { modeId: mode.id })
  }
  return out
}

/**
 * 只读扫描角色目录：{dir, dirMissing, agents:[{id, path, fm, body, sizeBytes, mtime}]}。
 * 文件名（去 .md）不符 AGENT_ID_RE 的跳过；mtime=ISO8601；按 id 排序保证确定性。
 * E1 列表视图与 E3 softRefRoles 共享本扫描（routes 一次调用两处消费）。
 */
export async function scanAgents(ws) {
  const dir = join(ws, ROLES_REL_DIR)
  if (!existsSync(dir)) return { dir, dirMissing: true, agents: [] }
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md')).sort()
  const agents = []
  for (const f of files) {
    const id = f.replace(/\.md$/, '')
    if (!AGENT_ID_RE.test(id)) continue
    const path = join(dir, f)
    let text = ''
    let st = null
    try {
      const [t, s] = await Promise.all([readFile(path, 'utf8'), stat(path)])
      text = t
      st = s
    } catch { /* 单文件不可读：跳过不炸清单（数据面） */ continue }
    const { fm, body } = parseFrontmatter(text)
    agents.push({ id, path, fm, body, sizeBytes: st ? st.size : 0, mtime: st ? st.mtime.toISOString() : '' })
  }
  return { dir, dirMissing: false, agents }
}
