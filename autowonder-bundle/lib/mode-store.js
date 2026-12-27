/**
 * Mode store (WI-2026-0030): a modes.json registry at the workspace root — 模式同构同清单落盘。
 * WI-2026-0057 语义收敛：内置判定只认 `builtin === true` 旗标（保留给 DSH 原生模式，当前无），
 * id 完全退出内置判定——it 是缺省种子自定义模式（builtin:false，与自定义模式同待遇，可编辑删除）；
 * `DEFAULT_MODES` 常量=缺省种子模板：modes.json 不存在 / 损坏 / 无 it 条目时读侧提供缺省 it
 * （保「无配置 → 缺省 it」向后兼容）；写侧对损坏数据拒绝覆盖（ERR_MODES_CORRUPT，不静默清空）。
 *
 * Patterns mirror project-store: ERR_* style errors, withLock serialization, atomicWrite durability.
 * One-way dependency: mode-store → ticket-store (ticket-store never imports mode-store, so
 * initTicket can stay free of mode knowledge — callers inject the modes array).
 */
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { withLock, atomicWrite, nowLocal, loadSquads, SIZE_BASES } from './ticket-store.js'

export const MODE_ID_RE = /^[a-z][a-z0-9-]{0,31}$/
/** 缺省种子模式 id（WI-2026-0057）：仅供「modes.json 缺失 / 无 it 条目」时补种；不参与内置判定。 */
export const DEFAULT_MODE_ID = 'it'
const DH_PREFIX = 'dh-'

/**
 * WI-2026-0053 — 模式变更事件名（Cordis 总线 namespace/action 形态，同 TICKET_CHANGED 先例）。
 * 定义处=本文件（design §6 落点表）：index.js import 后 ctx.emit(MODE_CHANGED, e)；
 * digital-humans 桥侧为跨插件不可 import，字面量复制并由两端测试双向锁定（0037 P-1 教训）。
 */
export const MODE_CHANGED = 'autowonder/mode-changed'

/**
 * Default-seed template (DEC-4 降级为兜底；WI-2026-0057 种子 builtin:false，同自定义模式待遇)。
 * squads = 全部（BUILTIN_SQUADS 四条 + 仓内 squads/*.yaml 的 quickfix / greenfield / decision /
 * standard-ui（WI-2026-0038），design §4「全部 8 条」）；单测锁定 squads ⊇ 内置四条、
 * roles 含 aw-* 六岗（DR-2）。漂移风险由 test/mode-store.test.js 锁定。
 */
export const DEFAULT_MODES = {
  it: {
    id: 'it',
    name: 'IT 交付模式',
    builtin: false,
    enabled: true,
    dispatcher: 'aw-dispatcher',
    roles: ['aw-dispatcher', 'aw-pm', 'aw-dev', 'aw-reviewer', 'aw-qa', 'aw-release'],
    roleBindings: {
      pm: 'aw-pm', dev: 'aw-dev', reviewer: 'aw-reviewer', qa: 'aw-qa', release: 'aw-release', dispatcher: 'aw-dispatcher',
    },
    squads: ['solo', 'quickfix', 'dev-review', 'standard', 'fullchain', 'greenfield', 'decision', 'standard-ui'],
    carrier: { type: 'ticket', note: 'TICKET / HANDOFF / LOG / evidence + ADR（decisions/）' },
    entry: '看板或会话直呼调度员',
  },
}

const modesFile = (ws) => join(ws, 'modes.json')
const fallbackIt = () => JSON.parse(JSON.stringify(DEFAULT_MODES.it))
/** WI-2026-0057：内置判定只认旗标；id 完全退出（it 缺省种子同自定义模式待遇）。 */
const isBuiltin = (m) => !!m && m.builtin === true

/* ───────────────────────── WI-2026-0053: mode change bus ───────────────────────── */

/**
 * setModeChangeBus(fn): the composition root (index.js) bridges it to ctx.emit so the
 * digital-humans bridge can ctx.on(MODE_CHANGED, …) instead of polling modes.json
 * (ticket-store setChangeBus 先例). With no bus set the store behaves byte-identically to
 * before; the hook resets when this plugin unloads. Emission happens INSIDE the workspace
 * lock only AFTER atomicWrite succeeded, so subscribers always observe committed state.
 */
let modeChangeBus = null
export function setModeChangeBus(fn) {
  const prev = modeChangeBus
  modeChangeBus = fn
  return () => { if (modeChangeBus === fn) modeChangeBus = prev }
}

/** Dead-subscriber isolation: a throwing bus must never break a committed write. */
function emitModeChanged(payload) {
  if (!modeChangeBus) return
  try { modeChangeBus(payload) } catch { /* bus 崩溃不得影响已落盘数据 */ }
}

/* ───────────────────────── registry read ───────────────────────── */

/** Raw array from modes.json; null = file missing. Corrupt → ERR_MODES_CORRUPT (never silently wiped). */
async function readModesRaw(ws) {
  const f = modesFile(ws)
  if (!existsSync(f)) return null
  let arr
  try { arr = JSON.parse(await readFile(f, 'utf8')) } catch (e) {
    throw new Error(`ERR_MODES_CORRUPT: modes.json 解析失败：${e.message}（请人工修复后再写，避免静默清空数据）`)
  }
  if (!Array.isArray(arr)) throw new Error('ERR_MODES_CORRUPT: modes.json 顶层应为数组')
  return arr
}

/**
  * Read-side list for consumers (ticket_init / GET /modes). DEC-4: missing / corrupt / no-it
  * → the default-seed it is prepended so 「无配置 → 缺省 it」 keeps old workspaces working.
 * Read is pure (never writes the fallback to disk).
 */
export async function loadModes(ws) {
  let arr = null
  try { arr = await readModesRaw(ws) } catch { arr = null } // corrupt → 兜底（读侧可用，写侧仍拒）
  const list = Array.isArray(arr) ? arr : []
  return list.some((m) => m && m.id === DEFAULT_MODE_ID) ? list : [fallbackIt(), ...list]
}

/* ───────────────────────── normalize + validate ───────────────────────── */

/** DEC-1 — accepts bare digital-human ids or preset ids (`dh-<id>`); always stored as bare ids. */
const bareId = (v) => {
  const s = String(v ?? '').trim()
  return s.startsWith(DH_PREFIX) ? s.slice(DH_PREFIX.length) : s
}

/**
 * Default DR-1 probe: `<HOME>/.dsh/digital-humans/<id>/profile.json` — the digital-humans
 * plugin's default dataDir is `<HOME>/.dsh/digital-humans` (cordis.patch.yml
 * `dataDir: dshHomePath('digital-humans')`; lib/store.js listProfiles/getProfile read that
 * same level). WI-2026-0053 T3 fixed the legacy `profiles/` sub-layer: the probe used to look
 * one level too deep, degrade to 'unknown' forever, and ERR_UNKNOWN_PROFILE never fired.
 * If the digital-humans dataDir ever moves, BOTH sides must change together (DR-4).
 * HOME unset or dataDir unreadable → 'unknown' (existence check
 * degrades to a warning, never a hard error). Injected via deps.profileExists in tests.
 */
export function defaultProfileProbe() {
  const dir = process.env.HOME ? join(process.env.HOME, '.dsh', 'digital-humans') : null
  if (!dir || !existsSync(dir)) return () => 'unknown'
  return (id) => (existsSync(join(dir, String(id), 'profile.json')) ? true : false)
}

/**
 * Normalize + validate a mode input. Throws ERR_* on hard errors (design §2); never writes to disk.
 * Hard: unknown squad reference, roleBindings value ∉ roles, digital human missing (when probe is
 * usable). Warnings: squad role without binding, binding key unused by the selected squads,
 * profile existence unverifiable (DR-1). Returns { mode, warnings }.
 */
export async function validateMode(ws, input, deps = {}) {
  const src = input && typeof input === 'object' ? input : {}
  const missing = []
  for (const k of ['id', 'name', 'dispatcher']) {
    if (!src[k] || !String(src[k]).trim()) missing.push(k)
  }
  if (missing.length) throw new Error(`ERR_MISSING_FIELD: 模式缺少必填项：${missing.join('、')}`)
  const id = String(src.id).trim()
  if (!MODE_ID_RE.test(id)) throw new Error(`ERR_BAD_MODE_ID: 模式 id 不合法：${id}（应为 ${MODE_ID_RE}）`)
  const name = String(src.name).trim()
  if (name.length > 80) throw new Error(`ERR_BAD_NAME: name 超长（≤80 字）`) // R-2：非缺字段，独立错误码

  const dispatcher = bareId(src.dispatcher)
  const roles = [...new Set((Array.isArray(src.roles) ? src.roles : []).map((r) => bareId(r)).filter(Boolean))]
  const roleBindings = {}
  const rawBindings = src.roleBindings && typeof src.roleBindings === 'object' ? src.roleBindings : {}
  for (const [k, v] of Object.entries(rawBindings)) {
    if (v == null || String(v).trim() === '') continue
    roleBindings[String(k).trim()] = bareId(v)
  }
  const squads = (Array.isArray(src.squads) ? src.squads : []).map((s) => String(s).trim()).filter(Boolean)

  // WI-2026-0051 — carrier.sizeBasis（规模口径：bytes | lines）保存时硬校验，与 initTicket 的
  // ERR_BAD_SIZE_BASIS 同码；缺省/空串不写键（向后兼容，既有 modes.json 逐字节不变）。
  if (src.carrier && typeof src.carrier === 'object' && !Array.isArray(src.carrier)
    && src.carrier.sizeBasis != null && String(src.carrier.sizeBasis).trim() !== ''
    && !SIZE_BASES.includes(src.carrier.sizeBasis)) {
    throw new Error(`ERR_BAD_SIZE_BASIS: carrier.sizeBasis 不合法：${src.carrier.sizeBasis}（可用：${SIZE_BASES.join(' / ')}）`)
  }

  const warnings = []
  // DEC-3 — squads 侧引用必须真实存在（modes.json 是 mode→squads 白名单的唯一权威）
  const squadMap = deps.squads ?? await loadSquads(join(ws, 'squads'))
  const unknown = squads.filter((s) => !squadMap[s])
  if (unknown.length) throw new Error(`ERR_UNKNOWN_SQUAD: 未知 squad 引用：${unknown.join('、')}（可用：${Object.keys(squadMap).join(' / ')}）`)
  // roleBindings 值必须 ∈ roles
  const badBindings = Object.entries(roleBindings).filter(([, v]) => !roles.includes(v))
  if (badBindings.length) {
    throw new Error(`ERR_BINDING_NOT_IN_ROLES: roleBindings 引用的数字人不在角色池 roles 里：${badBindings.map(([k, v]) => `${k}→${v}`).join('、')}`)
  }
  // 数字人存在性：探测可用 → 硬错；不可用 → 降级 warning（DR-1，不阻塞保存）
  const probe = deps.profileExists ?? defaultProfileProbe()
  for (const pid of [...new Set([dispatcher, ...roles])]) {
    const r = probe(pid)
    if (r === false) throw new Error(`ERR_UNKNOWN_PROFILE: 数字人不存在：${pid}（digital-humans profiles 里没有这个 id）`)
    if (r !== true) warnings.push(`数字人存在性未校验（profiles 目录不可读），跳过：${pid}`)
  }
  // 告警：所选 squad 的角色无绑定 / 绑定键未被任何所选 squad 使用
  const usedRoles = new Set(squads.flatMap((s) => (Array.isArray(squadMap[s]?.roles) ? squadMap[s].roles : [])))
  for (const s of squads) {
    for (const r of Array.isArray(squadMap[s]?.roles) ? squadMap[s].roles : []) {
      if (!(r in roleBindings)) warnings.push(`squad "${s}" 的角色 "${r}" 无 roleBindings 绑定`)
    }
  }
  for (const k of Object.keys(roleBindings)) {
    if (!usedRoles.has(k)) warnings.push(`绑定键 "${k}" 未被任何所选 squad 的角色使用`)
  }

  const mode = { id, name, enabled: src.enabled !== false, dispatcher, roles, roleBindings, squads, builtin: false }
  if (src.carrier && typeof src.carrier === 'object' && !Array.isArray(src.carrier)) mode.carrier = src.carrier
  if (src.entry != null && String(src.entry).trim()) mode.entry = String(src.entry).trim()
  return { mode, warnings }
}

/* ───────────────────────── registry CRUD ───────────────────────── */

/** Upsert by id. Serialized per workspace; atomic on disk. builtin:true 条目只读（DEC-4 + 0057 旗标语义）。 */
export async function saveMode(ws, input, deps = {}) {
  const { mode, warnings } = await validateMode(ws, input, deps)
  return withLock(`modes:${ws}`, async () => {
    let arr = await readModesRaw(ws) // corrupt → throws ERR_MODES_CORRUPT: refuse to write over it
    if (arr === null) arr = [fallbackIt()] // first save seeds the default it entry (DEC-4 同清单落盘；0057 种子非内置)
    const ts = nowLocal()
    const idx = arr.findIndex((m) => m && m.id === mode.id)
    if (idx >= 0) {
      if (isBuiltin(arr[idx])) throw new Error(`ERR_MODE_BUILTIN: 模式 "${mode.id}" 是内置模式（builtin:true，只读），不可编辑`)
      mode.createdAt = arr[idx].createdAt || ts
      arr[idx] = mode
    } else {
      mode.createdAt = ts
      arr.push(mode)
    }
    mode.updatedAt = ts
    await atomicWrite(modesFile(ws), `${JSON.stringify(arr, null, 2)}\n`)
    emitModeChanged({ action: idx >= 0 ? 'updated' : 'created', workspace: ws, mode, total: arr.length })
    return { action: idx >= 0 ? 'updated' : 'created', mode, warnings, total: arr.length }
  })
}

/** Delete by id. builtin:true 条目只读（DEC-4 + 0057 旗标语义；it 缺省种子同待遇可删）。 */
export async function deleteMode(ws, id) {
  return withLock(`modes:${ws}`, async () => {
    const arr = await readModesRaw(ws) ?? []
    const idx = arr.findIndex((m) => m && m.id === id)
    if (idx < 0) throw new Error(`ERR_UNKNOWN_MODE: 模式不存在：${id}（先看板「模式」页确认 id）`)
    if (isBuiltin(arr[idx])) throw new Error(`ERR_MODE_BUILTIN: 模式 "${id}" 是内置模式（builtin:true，只读），不可删除`)
    arr.splice(idx, 1)
    await atomicWrite(modesFile(ws), `${JSON.stringify(arr, null, 2)}\n`)
    emitModeChanged({ action: 'deleted', workspace: ws, id, total: arr.length })
    return { action: 'deleted', id, total: arr.length }
  })
}
