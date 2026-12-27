/**
 * WI-2026-0067（ADR-0004 D3）—— 工单配置 store：workspace 根 `autowonder.json`。
 *
 * 与 projects.json / modes.json 同位同模式（ADR-0004 D3 生效路径）：文件不在 bundle 目录内，
 * 不触发 self-reload/HMR ⇒ 读侧现读 = 保存即时生效、零重启。契约 = tickets/WI-2026-0067/
 * evidence/api-contract.md §1-2（R2 跨面票，两面按契约对齐）。
 *
 * 读/写两侧校验语义**有意相反**（api-contract §1 vs §2）：
 * - 读侧净化（normalizeConfig）：语义垃圾逐字段回落默认——GET /config 与徽章预算永不被
 *   手改垃圾值打炸（best-effort 数据面，同徽章静默降级契约）；
 * - 写侧严格（validateConfigPatch）：ERR_CONFIG_BAD_* 400 兜底（DR-7 钳制 1..99）——
 *   写入口只有一个（配置页分区②③），非法值必须在入口被拦住，而不是落盘成垃圾再靠读侧兜。
 *
 * 落盘先例（project-store）：withLock 串行 + atomicWrite（tmp+rename）；损坏 JSON 抛
 * ERR_CONFIG_CORRUPT 拒绝覆盖（先读后写，人工修复前拒绝写——避免静默清空）。
 */
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { withLock, atomicWrite } from './ticket-store.js'

export const CONFIG_FILENAME = 'autowonder.json'
export const configPath = (ws) => join(ws, CONFIG_FILENAME)

export const CONCURRENCY_MIN = 1
export const CONCURRENCY_MAX = 99

/**
 * 排序白名单（api-contract §6 枚举落点表）：与 client.js 的 inline SORT_DIMS/SORT_DIRS 必须
 * 同步——漂移守卫见 test/autowonder-config.test.js（正则对账两侧数组字面量）。
 */
export const SORT_DIMS = ['id', 'usage']
export const SORT_DIRS = ['desc', 'asc']

/** A-⑤ 默认：并发上限 5 不变（仅改为可配置）；排序 id-desc（看板 0059 语义，新票在前）。 */
export const DEFAULT_CONFIG = Object.freeze({ concurrency: 5, sort: Object.freeze({ dim: 'id', dir: 'desc' }) })

const defaultSnapshot = () => ({ concurrency: DEFAULT_CONFIG.concurrency, sort: { ...DEFAULT_CONFIG.sort } })

/** 读侧净化：只认合法字段与合法值，其余逐字段回落默认；数组/标量形态整体按垃圾处理。 */
export function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const c = src.concurrency
  const concurrency = Number.isInteger(c) && c >= CONCURRENCY_MIN && c <= CONCURRENCY_MAX ? c : DEFAULT_CONFIG.concurrency
  const sort = src.sort && typeof src.sort === 'object' && !Array.isArray(src.sort) ? src.sort : {}
  return {
    concurrency,
    sort: {
      dim: SORT_DIMS.includes(sort.dim) ? sort.dim : DEFAULT_CONFIG.sort.dim,
      dir: SORT_DIRS.includes(sort.dir) ? sort.dir : DEFAULT_CONFIG.sort.dir,
    },
  }
}

/**
 * 写侧严格校验（partial）：合法键值 → 规范化 patch（只含提供的字段）；非法 → ERR_CONFIG_BAD_*。
 * concurrency 必须是 number 且 Number.isInteger 且 1..99（0/负/小数/字符串/NaN/Infinity 全拒）；
 * sort.dim/sort.dir 各自走白名单，缺哪个保留哪个（读-并-写的 partial 语义）。
 */
export function validateConfigPatch(patch) {
  const src = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}
  const out = {}
  if (src.concurrency !== undefined) {
    const c = src.concurrency
    if (!Number.isInteger(c) || c < CONCURRENCY_MIN || c > CONCURRENCY_MAX) {
      throw new Error(`ERR_CONFIG_BAD_CONCURRENCY: 并发上限必须是 ${CONCURRENCY_MIN}..${CONCURRENCY_MAX} 的整数，收到：${String(c)}`)
    }
    out.concurrency = c
  }
  if (src.sort !== undefined) {
    if (!src.sort || typeof src.sort !== 'object' || Array.isArray(src.sort)) {
      throw new Error('ERR_CONFIG_BAD_SORT: sort 必须是对象（{dim?, dir?}，两者都可选）')
    }
    const sort = {}
    if (src.sort.dim !== undefined) {
      if (!SORT_DIMS.includes(src.sort.dim)) throw new Error(`ERR_CONFIG_BAD_SORT_DIM: 排序维度必须是 ${SORT_DIMS.join(' / ')}，收到：${String(src.sort.dim)}`)
      sort.dim = src.sort.dim
    }
    if (src.sort.dir !== undefined) {
      if (!SORT_DIRS.includes(src.sort.dir)) throw new Error(`ERR_CONFIG_BAD_SORT_DIR: 排序方向必须是 ${SORT_DIRS.join(' / ')}，收到：${String(src.sort.dir)}`)
      sort.dir = src.sort.dir
    }
    out.sort = sort
  }
  return out
}

/**
 * 读侧：文件缺失 → 默认配置（fileMissing:true）；JSON.parse 失败 → ERR_CONFIG_CORRUPT
 * （projects.json 同款文案：人工修复，拒绝覆盖）；存在 → normalizeConfig 净化后返回。
 * 响应形态 = api-contract §1：{ workspace, file, fileMissing, config }。
 */
export async function readConfig(ws) {
  const f = configPath(ws)
  if (!existsSync(f)) return { workspace: ws, file: f, fileMissing: true, config: defaultSnapshot() }
  let raw
  try { raw = JSON.parse(await readFile(f, 'utf8')) } catch (e) {
    throw new Error(`ERR_CONFIG_CORRUPT: autowonder.json 解析失败：${e.message}（请人工修复后再写，避免静默清空数据）`)
  }
  return { workspace: ws, file: f, fileMissing: false, config: normalizeConfig(raw) }
}

/**
 * 写侧：withLock('config:<ws>') 内读-并-写（partial 合并，未提供字段保留现值），atomicWrite
 * 原子落盘（JSON 2 空格缩进 + 尾换行，projects.json/registry.json 同形）。损坏文件在读侧即抛
 * ERR_CONFIG_CORRUPT → 拒绝覆盖（先读后写）。成功返回保存后的完整状态（api-contract §2）。
 */
export async function saveConfig(ws, patch, io = {}) {
  const v = validateConfigPatch(patch)
  return withLock(`config:${ws}`, async () => {
    const cur = await readConfig(ws)
    const config = {
      concurrency: v.concurrency ?? cur.config.concurrency,
      sort: { dim: v.sort?.dim ?? cur.config.sort.dim, dir: v.sort?.dir ?? cur.config.sort.dir },
    }
    await atomicWrite(configPath(ws), JSON.stringify(config, null, 2) + '\n', io)
    return { workspace: ws, file: configPath(ws), fileMissing: false, config }
  })
}
