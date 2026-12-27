/**
 * autowonder-backlog — 可选 insert 行（ADR-0004 D1 / WI-2026-0065）。
 * 待办池 + 值守联动：GET/POST/PATCH/DELETE /backlog 与 POST /backlog/open（立即开票）。
 * 关本行 = 待办池页签隐藏（看板页按 GET /rows 过滤）+ 路由退场；文件 tickets/_backlog.md 原样保留。默认开。
 */
import { mountRowRoutes } from '../lib/row-mount.js'
import { ROW_SUBS } from '../lib/routes.js'

export const name = 'autowonder-backlog'
export const inject = ['webServer']

export function apply(ctx) {
  // /autowonder/backlog 一个前缀同时覆盖 /backlog 与 /backlog/open（前缀目录语义）。
  mountRowRoutes(ctx, { prefix: '/autowonder/backlog', allow: ROW_SUBS.backlog, label: 'autowonder-backlog: backlog-routes' })
}
