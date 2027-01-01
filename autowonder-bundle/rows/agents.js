/**
 * autowonder-admin — 可选 insert 行（ADR-0007 / WI-2027-0003）：管理面三页只读端点，行域五个前缀：
 * - /autowonder/agents：E1 角色列表（状态 pill 推导数据源）
 * - /autowonder/agent：E2 单角色详情（契约 GET /agents/:id 记法适配为 GET /agent?id=）
 * - /autowonder/skills：E3 技能清单（分类+被引用数）
 * - /autowonder/squads：E4 流水线清单（内置 4 真源只读标记+yaml 文件）
 * - /autowonder/workspaces：E5 工作空间清单+并发三层视图数据（全局/覆盖/生效）
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §1；二期写面端点 §3 占位不实施。
 * 五前缀共用 ROW_SUBS.admin 行域：关行 → 前缀消失落回主行 → allow 守卫 404（无假开关）。默认开。
 */
import { mountRowRoutes } from '../lib/row-mount.js'
import { ROW_SUBS } from '../lib/routes.js'

export const name = 'autowonder-admin'
export const inject = ['webServer']

export function apply(ctx) {
  for (const prefix of ['/autowonder/agents', '/autowonder/agent', '/autowonder/skills', '/autowonder/squads', '/autowonder/workspaces']) {
    mountRowRoutes(ctx, { prefix, allow: ROW_SUBS.admin, label: 'autowonder-admin: admin-routes' })
  }
}
