/**
 * autowonder-settings — 可选 insert 行（ADR-0004 D1 / WI-2026-0065）。
 * 配置页 + 并发度估算域。本票只拆 row、挂路由：GET /concurrency（看板页头徽章的数据源，
 * 客户端已有静默降级——行关时徽章不渲染，看板不受影响）；配置页功能与 autowonder.json
 * 落盘按工单不做清单另票实现，届时在同一行内扩展前缀与分区。默认开。
 */
import { mountRowRoutes } from '../lib/row-mount.js'
import { ROW_SUBS } from '../lib/routes.js'

export const name = 'autowonder-settings'
export const inject = ['webServer']

export function apply(ctx) {
  mountRowRoutes(ctx, { prefix: '/autowonder/concurrency', allow: ROW_SUBS.settings, label: 'autowonder-settings: concurrency-routes' })
}
