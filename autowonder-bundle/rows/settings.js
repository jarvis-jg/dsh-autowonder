/**
 * autowonder-settings — 可选 insert 行（ADR-0004 D1 / WI-2026-0065；配置页功能 WI-2026-0067）。
 * 配置页 + 并发度估算域，行域两个前缀：
 * - /autowonder/concurrency：GET /concurrency（看板页头徽章的数据源，客户端已有静默降级——
 *   行关时徽章不渲染，看板不受影响）；WI-2026-0067 起 budget 值源=主工作区 autowonder.json
 *   现读（缺失/损坏回落默认 5）。
 * - /autowonder/config：GET/POST /config（workspace 根 autowonder.json 读写，配置页四分区的
 *   数据面；契约见 tickets/WI-2026-0067/evidence/api-contract.md §1-2）。
 * 两前缀共用 ROW_SUBS.settings 行域：关行 → 前缀消失落回主行 → allow 守卫 404（无假开关，
 * WI-2026-0067 T-5 修复 handleSafe 透传 opts 后该守卫真正生效）。默认开。
 */
import { mountRowRoutes } from '../lib/row-mount.js'
import { ROW_SUBS } from '../lib/routes.js'

export const name = 'autowonder-settings'
export const inject = ['webServer']

export function apply(ctx) {
  mountRowRoutes(ctx, { prefix: '/autowonder/concurrency', allow: ROW_SUBS.settings, label: 'autowonder-settings: concurrency-routes' })
  mountRowRoutes(ctx, { prefix: '/autowonder/config', allow: ROW_SUBS.settings, label: 'autowonder-settings: config-routes' })
}
