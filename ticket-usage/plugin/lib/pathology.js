/**
 * WI-2026-0138 — 值守产出熔断（插件级）：病理会话检测 + 看板告警。
 *
 * 背景（backlog 事故防线行，三次发作：2026-12-29 23:32→12-30 07:28 约 8 小时、
 * 12-30 21:50→22:00 两轮，约数千次无效调用）：模型生成层塌缩为琐碎 no-op 调用空转，
 * 特征 = 调用数高、产出趋零。本模块从 fold-cache 的会话记录（inputTokens/outputTokens/
 * calls/mtime 只读消费，绝不写回）派生病理信号：
 *
 *   命中 ⇔ calls ≥ minCalls 且 outputTokens/calls < maxOutputPerCall
 *
 * 档位（mode）：'warning'（默认，看板横幅告警，不强制）/ 'off'（告警面静音，检测数据仍
 * 如实上报 /summary 供核对）。**强制熔断不在插件面**——宿主层拦截工具调用/goal 续轮需
 * 宿主支持，正式提案见 tickets/WI-2026-0138/evidence/host-proposal.md；配置里给
 * 'enforce' 等未知档位一律掉回 'warning'（告警档是安全缺省，不静音也不越权）。
 *
 * 与 WI-2026-0060 的边界：0060 按需求方拍板移除的是「成本（日预算）告警与自动停工」；
 * 本票是需求方 2027-01-01 通过的**病理检测+告警**，信号不同（调用多产出趋零 vs 日 token
 * 总量）、默认档不同（warning 仅告警 vs 强制熔断语义），不复活 0060 移除的功能。
 *
 * UI 挂点沿用 WI-2026-0047 式样：/summary 顶层派生块 + 用量页 tu-banner + client 内联
 * 副本防漂移（V-f 无相对 require 模式）。阈值配置位 = 插件自有 config（cordis.patch.yml
 * config 块加 pathology: {...}），理由：本插件既有配置机制即 apply(ctx, config)
 * （workspacePath/stateDir 已在此）；0032 的 env 阈值已随 0060 移除；bundle 的
 * autowonder.json 属 bundle 插件面，跨插件耦合违反插件边界先例（workspaces.js 注 1）。
 *
 * 一切皆纯函数，无 IO、不调模型、不碰会话存储。
 */

export const PATHOLOGY_DEFAULTS = Object.freeze({ minCalls: 30, maxOutputPerCall: 50, mode: 'warning' })
export const PATHOLOGY_MODES = Object.freeze(['off', 'warning'])

/** 归一配置：junk/越界回默认；档位仅 off/warning，其余（含 enforce）→ warning。 */
export function pathologyConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const minCalls = Number(src.minCalls)
  const out = Number(src.maxOutputPerCall)
  return {
    minCalls: Number.isInteger(minCalls) && minCalls >= 1 ? minCalls : PATHOLOGY_DEFAULTS.minCalls,
    maxOutputPerCall: Number.isFinite(out) && out >= 1 ? out : PATHOLOGY_DEFAULTS.maxOutputPerCall,
    mode: PATHOLOGY_MODES.includes(src.mode) ? src.mode : PATHOLOGY_DEFAULTS.mode,
  }
}

/** 会话级判定：calls ≥ minCalls 且 每调用产出 < maxOutputPerCall（两条边界都严格）。 */
export function sessionIsPathological(record, cfg = PATHOLOGY_DEFAULTS) {
  const c = pathologyConfig(cfg)
  const calls = Number(record?.calls)
  if (!Number.isFinite(calls) || calls < c.minCalls) return false
  const output = Number(record?.outputTokens)
  if (!Number.isFinite(output)) return false
  return output / calls < c.maxOutputPerCall
}

/**
 * 批量检测：只评估真实对象（null/junk 跳过且不计 checked），命中项抽成特征对象
 * （id/标签/岗位/工作区 + calls/产出数字），顺序与输入一致、绝不改输入。
 */
export function detectPathologicalSessions(records, cfg) {
  const c = pathologyConfig(cfg)
  const list = Array.isArray(records) ? records : []
  const sessions = []
  let checked = 0
  for (const r of list) {
    if (!r || typeof r !== 'object') continue
    checked += 1
    if (!sessionIsPathological(r, c)) continue
    const calls = Number(r.calls) || 0
    const outputTokens = Number(r.outputTokens) || 0
    sessions.push({
      id: String(r.id || ''),
      label: String(r.label || ''),
      preset: String(r.preset || ''),
      title: String(r.title || ''),
      workspace: String(r.workspace || ''),
      calls,
      outputTokens,
      outputPerCall: calls ? Math.round((outputTokens / calls) * 10) / 10 : 0,
      last: Number.isFinite(Number(r.last)) ? Number(r.last) : null,
    })
  }
  return { sessions, checked }
}

/**
 * 告警面视图：mode=off / 无命中 / junk → null（横幅不渲染，off 只静音告警面）；
 * 命中 → { count, mode, config, sessions } 供渲染层取数与标注。
 */
export function pathologyBannerView(pathology) {
  if (!pathology || typeof pathology !== 'object') return null
  if (pathology.mode === 'off') return null
  const sessions = Array.isArray(pathology.sessions) ? pathology.sessions : []
  if (sessions.length === 0) return null
  return {
    count: sessions.length,
    mode: pathology.mode || 'warning',
    config: pathologyConfig(pathology.config),
    sessions,
  }
}
