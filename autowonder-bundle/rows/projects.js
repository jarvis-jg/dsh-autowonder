/**
 * autowonder-projects — 可选 insert 行（ADR-0004 D1 / WI-2026-0065）。
 * 项目配置域：project-store 面板路由（GET/POST/DELETE /projects、POST/GET /preview、POST /workspace）。
 * 关本行 = 三族路由整体退场；ticket_workspace 工具（工单流程件）留在主行，prepare 调用按
 * 「项目不存在」自然报错降级。默认开。
 */
import { mountRowRoutes } from '../lib/row-mount.js'
import { ROW_SUBS } from '../lib/routes.js'

export const name = 'autowonder-projects'
export const inject = ['webServer']

export function apply(ctx) {
  // 三个顶级子路径各注册一个 prefix（webServer 表按 path 唯一，最长前缀优先于主行兜底）。
  mountRowRoutes(ctx, { prefix: '/autowonder/projects', allow: ROW_SUBS.projects, label: 'autowonder-projects: projects-routes' })
  mountRowRoutes(ctx, { prefix: '/autowonder/preview', allow: ROW_SUBS.projects, label: 'autowonder-projects: preview-routes' })
  mountRowRoutes(ctx, { prefix: '/autowonder/workspace', allow: ROW_SUBS.projects, label: 'autowonder-projects: workspace-routes' })
}
