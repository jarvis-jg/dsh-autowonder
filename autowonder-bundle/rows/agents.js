/**
 * autowonder-admin — 可选 insert 行（ADR-0007 / WI-2027-0003）：管理面三页只读端点，行域五个前缀：
 * - /autowonder/agents：E1 角色列表（状态 pill 推导数据源）
 * - /autowonder/agent：E2 单角色详情（契约 GET /agents/:id 记法适配为 GET /agent?id=）
 * - /autowonder/skills：E3 技能清单（分类+被引用数）
 * - /autowonder/squads：E4 流水线清单（内置 4 真源只读标记+yaml 文件）
 * - /autowonder/workspaces：E5 工作空间清单+并发三层视图数据（全局/覆盖/生效）
 * WI-2027-0010 — 二期写面三前缀（契约=tickets/WI-2027-0002/evidence/api-contract.md §3.1-3.4）：
 * - /autowonder/squad：PUT 流水线 yaml 校验写（内置真源只读拒写）
 * - /autowonder/workspace-config：PUT 并发覆盖写链（withLock+部分覆盖 merge，全局默认不动）
 * - /autowonder/config/resolved：GET 全局⊕覆盖生效值（多段前缀——row-mount remap 全路径映射）
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §1；二期写面端点 §3 占位不实施。
 * 八前缀（五读+三写）共用 ROW_SUBS.admin 行域：关行 → 前缀消失落回主行 → allow 守卫 404
 * （无假开关）。默认开。写面需宿主重启生效（角色/流水线）；配置类即时生效。
 */
import { mountRowRoutes } from '../lib/row-mount.js'
import { ROW_SUBS } from '../lib/routes.js'

export const name = 'autowonder-admin'
export const inject = ['webServer']

export function apply(ctx) {
  for (const prefix of ['/autowonder/agents', '/autowonder/agent', '/autowonder/skills', '/autowonder/squads', '/autowonder/workspaces', '/autowonder/squad', '/autowonder/workspace-config', '/autowonder/config/resolved']) {
    mountRowRoutes(ctx, { prefix, allow: ROW_SUBS.admin, label: 'autowonder-admin: admin-routes' })
  }
}
