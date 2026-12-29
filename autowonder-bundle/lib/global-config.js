/**
 * WI-2026-0110 — 工单配置全局单源 store（lib/global-config.js）。
 *
 * 背景（升级范围 2026-12-29，需求方拍板）：per-workspace autowonder.json（lib/autowonder-config.js，
 * WI-2026-0067）在多工作区下与「项目/模式在哪」弱耦合——配置页绑定工作区出错时并发/排序读写错目录。
 * 收敛为**插件全局单源**：
 *
 * - 位置 = 插件数据目录 `.data/config.json`（调查：宿主 ctx 无插件存储路径 API；digital-humans
 *   先例用 ~/.dsh（本票禁碰，排除）；~/.dsh/profiles/desktop/package.json 实读 @local/dsh-autowonder
 *   为 **link 安装** ⇒ 运行目录 = 仓内 bundle 目录，.data 随目录持久，gitignore）。env
 *   `AUTOWONDER_DATA_DIR` 覆盖（测试/e2e/probe 注入 tmp；惰性读取，import 顺序无关）。
 * - 一次性迁移（自动，读触发）：全局文件缺失 → 扫候选旧 per-workspace autowonder.json（调用方按
 *   defaultWorkspace 优先排序传入），取首个存在者的值写全局；每个旧文件先复制备份
 *   `<同目录>/autowonder.json.bak`；**旧文件绝不删除/改写**（只读兜底一个版本期，下票清理）；
 *   旧文件 JSON 损坏 → ERR_CONFIG_CORRUPT 停（0014 纪律，绝不静默清空）。
 * - DR①：迁移后旧文件被外部改动（mtime > migratedAt）→ 读响应 stale:[路径] 警告（不吞不阻塞）。
 * - 保存只写全局（不做 per-workspace 并行双写——不做清单）；partial 读-并-写 + 严格写侧校验
 *   （validateConfigPatch ERR_CONFIG_BAD_*）语义与 0067 一致；withLock + atomicWrite 落盘同纪律。
 */
import { join, dirname } from 'node:path'
import { existsSync, statSync, copyFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { withLock, atomicWrite } from './ticket-store.js'
import { CONFIG_FILENAME, configPath, normalizeConfig, validateConfigPatch, DEFAULT_CONFIG } from './autowonder-config.js'

/** 全局配置文件名（bundle 数据目录内）。 */
export const GLOBAL_CONFIG_FILENAME = 'config.json'

/** 插件数据目录：env AUTOWONDER_DATA_DIR 覆盖；缺省 = bundle 根/.data（lib/ 的上一级）。 */
export function globalDataDir() {
  const env = process.env.AUTOWONDER_DATA_DIR
  if (typeof env === 'string' && env) return env
  // 本文件位于 <bundle>/lib/ → bundle 根 = lib 的上一级
  return join(dirname(dirname(fileURLToPath(import.meta.url))), '.data')
}

export const globalConfigPath = () => join(globalDataDir(), GLOBAL_CONFIG_FILENAME)

const defaultSnapshot = () => ({ concurrency: DEFAULT_CONFIG.concurrency, sort: { ...DEFAULT_CONFIG.sort } })

/** 读全局文件原文：缺失 → null；损坏 → ERR_CONFIG_CORRUPT（先读后写纪律的读半）。 */
async function readGlobalRaw() {
  const f = globalConfigPath()
  if (!existsSync(f)) return null
  try { return JSON.parse(await readFile(f, 'utf8')) } catch (e) {
    throw new Error(`ERR_CONFIG_CORRUPT: 全局配置 config.json 解析失败：${e.message}（请人工修复后再写，避免静默清空数据）`)
  }
}

/** DR① stale 观察：migratedFrom 逐个 stat，mtime 晚于 migratedAt 的旧文件路径列表。 */
function staleOf(meta) {
  const out = []
  const migratedAt = meta && typeof meta.migratedAt === 'string' ? Date.parse(meta.migratedAt) : NaN
  const from = Array.isArray(meta?.migratedFrom) ? meta.migratedFrom : []
  if (Number.isNaN(migratedAt)) return out
  for (const f of from) {
    try {
      if (typeof f === 'string' && f && existsSync(f) && statSync(f).mtimeMs > migratedAt) out.push(f)
    } catch { /* stat 失败：不进 stale（观察面绝不阻塞读） */ }
  }
  return out
}

const okOut = (config, extra = {}) => ({ file: globalConfigPath(), fileMissing: false, stale: [], ...extra, config })

/**
 * 读全局配置。`oldWsPaths` = 候选旧 per-workspace 根（调用方按 defaultWorkspace 优先排序）——仅当
 * 全局文件缺失时用于一次性迁移；已有全局文件时忽略（迁移幂等，重复传参零副作用）。
 * 响应：{ file, fileMissing, config, migrated?, stale }。
 */
export async function readGlobalConfig(oldWsPaths = []) {
  const raw = await readGlobalRaw()
  if (raw !== null) {
    // 兼容两种形态：{ config, meta }（本模块落盘）或平铺 { concurrency, sort }（手写简化文件）
    const config = normalizeConfig(raw && raw.config && typeof raw.config === 'object' ? raw.config : raw)
    return okOut(config, { migrated: false, stale: staleOf(raw.meta) })
  }

  /* ── 全局缺失：一次性迁移（读触发）── */
  const candidates = (Array.isArray(oldWsPaths) ? oldWsPaths : []).filter((p) => typeof p === 'string' && p)
  const present = []
  let legacy = null
  for (const ws of candidates) {
    const f = configPath(ws)
    if (!existsSync(f)) continue
    present.push(f)
    if (legacy !== null) continue // 只取首个存在者（defaultWorkspace 优先），其余进观察清单
    let parsed
    try { parsed = JSON.parse(await readFile(f, 'utf8')) } catch (e) {
      throw new Error(`ERR_CONFIG_CORRUPT: 旧配置 ${f} 解析失败：${e.message}（迁移停机：请人工修复或删除后再试，绝不静默清空数据）`)
    }
    legacy = normalizeConfig(parsed)
  }
  if (legacy === null) {
    // 无旧文件：缺省语义（不写盘——首次保存才创建全局文件）
    return { file: globalConfigPath(), fileMissing: true, migrated: false, stale: [], config: defaultSnapshot() }
  }
  const f = globalConfigPath()
  mkdirSync(dirname(f), { recursive: true })
  for (const src of present) copyFileSync(src, `${src}.bak`) // 迁移前备份（复制；旧文件原样保留）
  await atomicWrite(f, `${JSON.stringify({ config: legacy, meta: { migratedAt: new Date().toISOString(), migratedFrom: present } }, null, 2)}\n`)
  return okOut(legacy, { migrated: true, stale: [] })
}

/**
 * 写全局配置（partial 读-并-写，与 0067 saveConfig 语义一致）。只写全局——不扫描不迁移旧文件
 * （迁移仅由读触发），不做 per-workspace 并行双写。损坏全局文件在读半即抛 ERR_CONFIG_CORRUPT
 * → 拒绝覆盖。成功返回保存后的完整状态。
 */
export async function saveGlobalConfig(patch, io = {}) {
  const v = validateConfigPatch(patch)
  return withLock('config:global', async () => {
    const raw = await readGlobalRaw()
    const cur = raw ? normalizeConfig(raw && raw.config && typeof raw.config === 'object' ? raw.config : raw) : defaultSnapshot()
    const config = {
      concurrency: v.concurrency ?? cur.concurrency,
      sort: { dim: v.sort?.dim ?? cur.sort.dim, dir: v.sort?.dir ?? cur.sort.dir },
    }
    await atomicWrite(globalConfigPath(), `${JSON.stringify({ config, meta: raw?.meta ?? null }, null, 2)}\n`, io)
    return { file: globalConfigPath(), fileMissing: false, migrated: false, stale: staleOf(raw?.meta), config }
  })
}
