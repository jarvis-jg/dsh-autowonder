/**
 * WI-2027-0010 — 流水线文件写面（PUT /squad?id=）：yaml 校验写 + 内置真源只读。
 *
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §3.2（仅 file 源；内置 → 400
 * ERR_SQUAD_BUILTIN_READONLY；「yaml 校验失败回滚」由「校验拒写在前 + 原子写」实现——校验不过
 * 零落盘，强于事后回滚）。结构校验与 loadSquads 读侧语义对齐（steps 非空字符串数组；roles/
 * stepHints 可选字符串数组），写侧严格（0067 先例：读侧净化/写侧严格有意相反）——loadSquads
 * 会静默跳过/净化的垃圾在写入口拦截，不落盘成假配置。
 */
import { join } from 'node:path'
import { existsSync, copyFileSync, readdirSync, mkdirSync } from 'node:fs'
import { withLock, atomicWrite, BUILTIN_SQUADS, parseMiniYaml } from './ticket-store.js'

/** id 白名单（loadSquads/AGENT_ID_RE 同口径）防路径穿越。 */
export const SQUAD_ID_RE = /^[a-z][a-z0-9-]*$/

const isStringArray = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')

/** yaml 校验（与 loadSquads 同一解析器 parseMiniYaml）：不合格 → ERR_YAML_INVALID，合格 → parsed。 */
export function validateSquadYaml(text) {
  let parsed
  try {
    parsed = parseMiniYaml(String(text ?? ''))
  } catch (e) {
    throw new Error(`ERR_YAML_INVALID: yaml 解析失败：${e.message}`)
  }
  if (!parsed || typeof parsed !== 'object') throw new Error('ERR_YAML_INVALID: yaml 顶层应为键值结构')
  if (!isStringArray(parsed.steps) || !parsed.steps.length) {
    throw new Error('ERR_YAML_INVALID: steps 必须是非空字符串数组（loadSquads 读侧同语义）')
  }
  if (parsed.roles !== undefined && !isStringArray(parsed.roles)) {
    throw new Error('ERR_YAML_INVALID: roles 必须是字符串数组（可选，缺省不写）')
  }
  if (parsed.stepHints !== undefined && !isStringArray(parsed.stepHints)) {
    throw new Error('ERR_YAML_INVALID: stepHints 必须是字符串数组（可选，缺省不写）')
  }
  return parsed
}

/** 目标解析：既有 <id>.yaml/.yml 原样覆盖；<id>.json 在场 → ERR_SQUAD_BAD_TARGET；新建 → <id>.yaml。 */
function resolveSquadTarget(dir, id) {
  const hit = readdirSync(dir).find((f) => {
    const lower = f.toLowerCase()
    return lower === `${id}.yaml` || lower === `${id}.yml` || lower === `${id}.json`
  })
  if (!hit) return `${id}.yaml`
  if (hit.toLowerCase().endsWith('.json')) {
    throw new Error(`ERR_SQUAD_BAD_TARGET: 已存在 ${hit}，PUT /squad 只写 yaml 目标（防 yaml 文本覆盖 json 损坏流水线，请人工迁移后再编辑）`)
  }
  return hit
}

/**
 * 流水线 yaml 校验写。响应（契约 §3.2）：{ ok, id, file, backupPath|null, effectiveAfterRestart:true }。
 * 新建（id 非 builtin 且无同名文件）= 允许（file 源新增，同走校验+原子写）；内置真源只读；
 * 既有文件备份先行（0137 式样），新建无改前文件 → backupPath:null。
 */
export async function writeSquad(ws, id, { content } = {}, io = {}) {
  if (!SQUAD_ID_RE.test(id)) {
    throw new Error(`ERR_SQUAD_BAD_ID: 流水线 id 不合法：${id}（应为 ^[a-z][a-z0-9-]*$，loadSquads 同口径）`)
  }
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('ERR_BAD_PARAMS: content required（PUT /squad body 需非空字符串 content）')
  }
  if (Object.prototype.hasOwnProperty.call(BUILTIN_SQUADS, id)) {
    throw new Error(`ERR_SQUAD_BUILTIN_READONLY: 内置流水线真源只读：${id}（BUILTIN_SQUADS 4 条——PUT /squad 仅 file 源可编辑，契约 §3.2）`)
  }
  validateSquadYaml(content)
  return withLock(`squad-write:${ws}:${id}`, async () => {
    const dir = join(ws, 'squads')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const target = resolveSquadTarget(dir, id)
    const file = join(dir, target)
    let backupPath = null
    if (existsSync(file)) {
      try {
        copyFileSync(file, `${file}.bak`) // 备份=改前原样复制（0137 先例）；失败即停，绝不无备份改写
      } catch (e) {
        throw new Error(`ERR_BACKUP_FAIL: 备份失败：${e.message}（备份失败即停——绝不无备份改写，0110 R-1 同族）`)
      }
      backupPath = `${file}.bak`
    }
    await atomicWrite(file, content, io)
    return { ok: true, id, file: `squads/${target}`, backupPath, effectiveAfterRestart: true }
  })
}
