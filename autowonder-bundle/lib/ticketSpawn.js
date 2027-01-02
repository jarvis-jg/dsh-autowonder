/**
 * WI-2027-0021 — ticket_spawn 专票会话排程（入口无状态模型 T-2；design 0017 §2.2 spawn 机制 / §2.3 启动模板 / §2.4 回报协议）。
 *
 * 转发器（aw-forwarder）对一张票组装「专票启动模板」并经 schedule_create(target:new, now+2min, COUNT=1) 开独立
 * 根会话。研究硬约束：K-1 排程工具仅根会话可调 → 子代理态调用抛 ERR_ROOT_ONLY 明确报错不静默（先于任何读写）；
 * K-2 专票会话预设=调用方（转发器）composedPreset → 角色指路只能靠模板指令层：让位目标读 modes.json 当前模式的
 * roleBindings.dispatcher（it→aw-dispatcher / nurse→clinic-dispatcher；工单 frontmatter mode 缺省 it），**勿写死**；
 * 模板首行「【专票会话】WI-<id> …」与次行「你的角色：…调度员。先读 <ws>/.agents/roles/<dispatcher>.md」逐字匹配
 * aw-forwarder 让位条款两触发形。角色名取该角色文件 frontmatter name，技能指路取其 skills 段首条（数据驱动，不按模式写死）。
 * 幂等：schedule_list(active) 跨页查 title 前缀「<id> 专票」且 status=active → 返回已有 scheduleId 不重复 spawn
 * （兼容转发器手工排程式样「WI-<id> 专票」）；查重/创建任一失败即抛错，不盲建。
 * io 注入（生产=index.js 接 ctx.tools.getRegistration('schedule_create'|'schedule_list').execute，排程工具自己做
 * 根会话/取消语义）：{ delegationDepth, scheduleCreate(args), listSchedules(args), now?, timeZone? }——测试全 mock，
 * 真 spawn 由调度员真机验收（AC5）。全程对工单目录零写回（只读 TICKET frontmatter / modes.json / 角色文件）。
 */
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { WID_RE, parseFrontmatter, readTicket } from './ticket-store.js'
import { loadModes, DEFAULT_MODE_ID } from './mode-store.js'

/** title=「<id> 专票会话」；幂等前缀「<id> 专票」（含空格，WI-2027-002 不误配 WI-2027-0021）。 */
const TITLE_SUFFIX = ' 专票会话'
const IDEMPOTENT_PREFIX = ' 专票'
/** schedule_list DEFAULT_LIST_LIMIT=100（宿主上限 500）；分页上限防死循环。 */
const LIST_LIMIT = 100
const MAX_PAGES = 50
const SPAWN_DELAY_MS = 2 * 60 * 1000
const DEFAULT_TZ = 'Asia/Shanghai'

export function spawnTitle(id) { return `${id}${TITLE_SUFFIX}` }

/** 系统时区（IANA）；不可解析 → Asia/Shanghai（design §2.2 式样）。 */
function systemZone() {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone
    return z && z !== 'Etc/Unknown' ? z : DEFAULT_TZ
  } catch { return DEFAULT_TZ }
}

/** 某时区的本地时间片段（hourCycle h23：午夜不得为 24）。 */
function zonedParts(d, tz) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d)
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]))
  return { ymd: `${p.year}${p.month}${p.day}`, hms: `${p.hour}${p.minute}${p.second}`, stamp: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` }
}

/** 角色文件 skills 段首条「- <name> → .dsh/skills/<x>/SKILL.md」→ { name, path }；无则 null。 */
function roleSkill(text) {
  const m = String(text || '').match(/^- ([\w-]+) → (\.dsh\/skills\/[\w-]+\/SKILL\.md)/m)
  return m ? { name: m[1], path: m[2] } : null
}

/** 专票启动模板（design §2.3 六行；首行/次行=aw-forwarder 让位条款两触发形）。 */
export function buildTemplate({ id, ws, roleFile, roleName, skill, stamp }) {
  const skillClause = skill ? `；开工先 skill 加载 ${skill.name}（${ws}/${skill.path}）` : ''
  return [
    `【专票会话】${id} · 入口排程于 ${stamp}`,
    `你的角色：${roleName}。先读 ${roleFile}（五段定义，按其执行；以上述调度员角色文件为人格——入口转发器路由规则在本会话不适用）${skillClause}。`,
    `工单目录：${ws}/tickets/${id}（TICKET.md 为状态真源）。`,
    `第一步：ticket_resume {workspace:"${ws}", id:"${id}"} 取恢复摘要，按「建议下一步」立即派工，不重做已完成棒。`,
    `回报协议：本会话是独立根会话，无人接收回复——完成只落盘 evidence（evidence/*；HANDOFF/LOG/registry 只经 ticket_* 工具记账）；每棒 handoff 后继续下一棒直至 done/blocked；结论一行：最后一句只写「${id} <status>/<step>」，不在会话外展开。`,
    `禁止：不 spawn 其他会话（相位 1 为指令层禁令——专票继承入口预设）；不改人格 / 注册器 / 排程；不处理他票。`,
  ].join('\n')
}

/** schedule_list(active) 跨页查同票 active 排程；回执带 code 即抛（查重失败不盲建）。 */
async function findActive(list, id) {
  const prefix = `${id}${IDEMPOTENT_PREFIX}`
  let offset = 0
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await list({ active: true, limit: LIST_LIMIT, offset })
    if (!res || typeof res !== 'object' || res.code) {
      throw new Error(`ERR_SCHEDULE_LIST: schedule_list 查重失败：${res?.code || 'bad-response'} ${res?.message || ''}`.trim())
    }
    const items = Array.isArray(res.items) ? res.items : []
    const hit = items.find((it) => it && it.status === 'active' && typeof it.title === 'string' && it.title.startsWith(prefix))
    if (hit) return hit
    const total = Number.isFinite(res.total) ? res.total : offset + items.length
    offset += items.length
    if (!items.length || offset >= total) break
  }
  return null
}

/**
 * 组装专票启动模板并排程独立根会话。参数 (ws, { id }, io)；返回 schema 见 index.js SPAWN_SCHEMA：
 * { id, mode, dispatcher, spawned, scheduleId, template(首行), reason?='exists', scheduledAt?, scheduledAtLocal? }
 */
export async function ticketSpawn(ws, args = {}, io = {}) {
  const id = String(args?.id ?? '').trim()
  if (!WID_RE.test(id)) throw new Error(`ERR_BAD_TICKET_ID: 工单 ID 不合法：${id}（应为 WI-YYYY-NNNN）`)
  // ① 根会话判定（K-1）先于任何读写：子代理态排程工具被宿主拒——明确报错，不静默降级
  const depth = Math.max(Number(io.delegationDepth ?? 0), Number(args?._depth ?? 0)) // 任一来源报子代理态即拒
  if (Number.isFinite(depth) && depth > 0) {
    throw new Error(`ERR_ROOT_ONLY: ticket_spawn 仅根会话可用（排程工具仅根会话可调，research K-1；当前 delegationDepth=${depth}）——请在入口会话直调或手点看板`)
  }
  // ② 读工单 frontmatter → 当前模式 → 让位目标 roleBindings.dispatcher（勿写死）
  const t = await readTicket(ws, id)
  if (!t) throw new Error(`ERR_UNKNOWN_TICKET: 工单不存在：${id}（先用 ticket_board 看可用工单）`)
  const modeId = String(t.fm.mode || DEFAULT_MODE_ID).trim() || DEFAULT_MODE_ID
  const modes = await loadModes(ws)
  const mode = modes.find((m) => m && m.id === modeId)
  if (!mode) throw new Error(`ERR_UNKNOWN_MODE: 工单 mode "${modeId}" 不在 modes.json（可用：${modes.map((m) => m?.id).filter(Boolean).join(' / ')}）`)
  const dispatcher = String(mode.roleBindings?.dispatcher || '').trim()
  if (!dispatcher) throw new Error(`ERR_NO_DISPATCHER_BINDING: 模式 "${modeId}" 的 roleBindings.dispatcher 未配置（专票会话让位目标缺失；见 modes.json）`)
  const roleFile = join(ws, '.agents', 'roles', `${dispatcher}.md`)
  if (!existsSync(roleFile)) throw new Error(`ERR_DISPATCHER_ROLE_MISSING: 让位目标角色文件不存在：${roleFile}（modes.json roleBindings.dispatcher → .agents/roles/<id>.md）`)
  const roleText = await readFile(roleFile, 'utf8')
  const roleName = String(parseFrontmatter(roleText)?.fm?.name || dispatcher).trim()
  // ③ 模板（首行时间=投递时刻本地时间；rrule=now+2min 一次性）
  const now = io.now instanceof Date ? io.now : new Date()
  const tz = String(io.timeZone || systemZone())
  const z = zonedParts(new Date(now.getTime() + SPAWN_DELAY_MS), tz)
  const template = buildTemplate({ id, ws, roleFile, roleName, skill: roleSkill(roleText), stamp: z.stamp })
  const firstLine = template.split('\n')[0]
  // ④ 排程工具可用性：查重与创建必须同在（幂等是硬约束——缺查重不盲建）
  const missing = [['schedule_list', io.listSchedules], ['schedule_create', io.scheduleCreate]].filter(([, fn]) => typeof fn !== 'function').map(([n]) => n)
  if (missing.length) {
    throw new Error(`ERR_SCHEDULE_UNAVAILABLE: 排程工具不在当前会话可用面：${missing.join(' / ')}（子代理态不可排程）——请在入口会话直调或手点看板`)
  }
  // ⑤ 幂等：同票 active 排程已存在 → 返回已有不重复 spawn
  const existing = await findActive(io.listSchedules, id)
  if (existing) return { id, mode: modeId, dispatcher, spawned: false, reason: 'exists', scheduleId: String(existing.id), template: firstLine }
  // ⑥ 创建：target=new 开独立根会话（预设继承调用方，角色指路靠模板）
  const rrule = `DTSTART;TZID=${tz}:${z.ymd}T${z.hms}\nRRULE:FREQ=DAILY;COUNT=1`
  const created = await io.scheduleCreate({ title: spawnTitle(id), prompt: template, rrule, target: 'new' })
  if (!created || typeof created !== 'object' || created.code || !created.id) {
    throw new Error(`ERR_SCHEDULE_CREATE: schedule_create 失败：${created?.code || 'no-id'} ${created?.message || ''}`.trim())
  }
  return {
    id, mode: modeId, dispatcher, spawned: true, scheduleId: String(created.id), template: firstLine,
    ...(created.scheduledAt ? { scheduledAt: String(created.scheduledAt) } : {}),
    ...(created.scheduledAtLocal ? { scheduledAtLocal: String(created.scheduledAtLocal) } : {}),
  }
}
