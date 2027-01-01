/**
 * WI-2027-0003 — 工作空间并发覆盖层（读半）+ 生效值纯函数。
 *
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §1 E5 + design.md §2.3：
 * - **决策：覆盖层用新文件 `<ws>/autowonder.workspace.json`，不复活 autowonder.json**——兼容
 *   by construction：global-config 的迁移候选扫描与 DR① stale 观察（staleOf 仅看 migratedFrom
 *   列表）对本文件零改动零误报。旧名 autowonder.json=已归档旧全局（.bak/.migrated 只读兜底，
 *   勿复活——0134 教训：新写 mtime>migratedAt 会触发 stale 误报）。
 * - 读半：文件缺失 → fileMissing:true + override:null；JSON 损坏 → ERR_CONFIG_CORRUPT
 *   （拒显不清，0014 纪律绝不静默清空）；normalize 只认 concurrency（1..99，autowonder-config
 *   同口径），缺失/无字段/越界 → override=null → 生效=全局。
 * - 生效计算 resolvedConcurrency(global, override)=override?.concurrency ?? global（纯函数，
 *   两面单测）。
 * - WI-2027-0010 写半 saveWorkspaceOverride（PUT /workspace-config，契约 §3.3）：withLock +
 *   部分覆盖 merge（只写提供的键，文件其余键原样保留；**全局 config.json 恒不动**——分层写链
 *   只碰覆盖层）。先读后写：既有文件损坏/顶层非对象 → ERR_CONFIG_CORRUPT 拒覆盖（绝不静默
 *   清空）；并发值写侧严格复用 validateConfigPatch（ERR_CONFIG_BAD_CONCURRENCY，1..99），
 *   concurrency 缺失 → ERR_BAD_PARAMS（契约 §4 必缺参）。响应带 effectiveAfterRestart:false
 *   ——配置类即时生效（契约 §3 注「配置类即时生效」如实呈现，角色/流水线才重启生效）。
 */
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { withLock, atomicWrite } from './ticket-store.js'
import { CONCURRENCY_MIN, CONCURRENCY_MAX, validateConfigPatch } from './autowonder-config.js'

/** 工作空间覆盖层文件名（新文件，避开旧迁移链 autowonder.json）。 */
export const WORKSPACE_CONFIG_FILENAME = 'autowonder.workspace.json'

export const workspaceConfigPath = (ws) => join(ws, WORKSPACE_CONFIG_FILENAME)

/**
 * 生效值纯函数：覆盖层 concurrency（1..99）在场且合法 → 胜出；否则生效=全局。
 * 两面单测（test/workspace-config.test.js 三态：全局 only/覆盖生效/部分覆盖回落）。
 */
export function resolvedConcurrency(globalConcurrency, override) {
  const c = override && typeof override === 'object' && !Array.isArray(override) ? override.concurrency : undefined
  return Number.isInteger(c) && c >= CONCURRENCY_MIN && c <= CONCURRENCY_MAX ? c : globalConcurrency
}

/**
 * 覆盖层读半（零写面——一期只读展示，写链二期占位）。
 * 响应：{ file, fileMissing, override: {concurrency}|null }；损坏 JSON → ERR_CONFIG_CORRUPT。
 */
export async function readWorkspaceOverride(ws) {
  const file = workspaceConfigPath(ws)
  if (!existsSync(file)) return { file, fileMissing: true, override: null }
  let raw
  try {
    raw = JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    throw new Error(`ERR_CONFIG_CORRUPT: 工作空间覆盖配置 ${WORKSPACE_CONFIG_FILENAME} 解析失败：${e.message}（请人工修复后再试，避免静默清空数据）`)
  }
  const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.concurrency : undefined
  const override = Number.isInteger(c) && c >= CONCURRENCY_MIN && c <= CONCURRENCY_MAX ? { concurrency: c } : null
  return { file, fileMissing: false, override }
}

/**
 * 覆盖写半（契约 §3.3）：响应 { ok:true, workspace, file, fileMissing:false,
 * override:{concurrency}, effectiveAfterRestart:false }。
 */
export async function saveWorkspaceOverride(ws, patch, io = {}) {
  const src = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {}
  if (src.concurrency === undefined) {
    throw new Error('ERR_BAD_PARAMS: concurrency required（PUT /workspace-config body 需 {concurrency}，契约 §3.3）')
  }
  const { concurrency } = validateConfigPatch({ concurrency: src.concurrency }) // 1..99 严格 → ERR_CONFIG_BAD_CONCURRENCY
  return withLock(`config:ws-override:${ws}`, async () => {
    const file = workspaceConfigPath(ws)
    let cur = {}
    if (existsSync(file)) {
      let raw
      try {
        raw = JSON.parse(await readFile(file, 'utf8'))
      } catch (e) {
        throw new Error(`ERR_CONFIG_CORRUPT: 工作空间覆盖配置 ${WORKSPACE_CONFIG_FILENAME} 解析失败：${e.message}（请人工修复后再写，避免静默清空数据）`)
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error(`ERR_CONFIG_CORRUPT: 工作空间覆盖配置 ${WORKSPACE_CONFIG_FILENAME} 顶层应为对象`)
      }
      cur = raw
    }
    const next = { ...cur, concurrency } // 部分覆盖 merge：只写提供的键，其余原样保留（全局默认不动）
    await atomicWrite(file, `${JSON.stringify(next, null, 2)}\n`, io)
    return { ok: true, workspace: ws, file, fileMissing: false, override: { concurrency }, effectiveAfterRestart: false }
  })
}
