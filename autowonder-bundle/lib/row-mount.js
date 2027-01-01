/**
 * WI-2026-0065（ADR-0004 D1）——可选 insert 行的统一挂载骨架。
 *
 * 每个可选行把自己域内的每个顶级子路径注册成 webServer prefix（最长前缀优先匹配，先于主行的
 * `/autowonder` 兜底），并把请求 remap 回 lib/routes.js 的全局 handle（allow=本行域）。
 * 关一行 = 只移除它自己的路由（wallpaper-engine 语义）；关行后请求落回主行前缀，主行的
 * allow 不含本行域 → 404，不形成假开关。
 *
 * 生命周期走 ctx.effect（WI-2026-0044 契约：apply 的返回值不作为 disposer，框架只认 effect 收集的清理）。
 *
 * 与主行 handler 的差异（有意为之，申报项）：POST/PATCH/PUT 都解析 JSON body——现状主行只解析
 * POST，而 client.js 的 backlog 面板用 PATCH 发 body（client.js `patch('/autowonder/backlog', …)`），
 * 拆分骨架按 client 实际契约解析；WI-2027-0010 契约 §3 写面用 PUT 带 body（§3.1-3.3），故 PUT
 * 同解析。DELETE 维持 query 传参（client 现状）。
 */
import { defaultDeps, handleSafe } from './routes.js'

/**
 * @param {Context} ctx — 可选行的插件上下文
 * @param {{row: string, prefix: string, allow: Set<string>, label: string}} spec
 *   row: 域名（ROW_SUBS 键）；prefix: webServer 注册路径；allow: 本行域；label: effect 名。
 * @returns {() => void} nothing — 注册本身在 ctx.effect 内，框架负责清理。
 */
export function mountRowRoutes(ctx, { prefix, allow, label }) {
  const deps = defaultDeps(ctx)
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: prefix,
    handler: async (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') { res.statusCode = 403; res.end(); return }
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      let body
      if (req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT') {
        const chunks = []
        for await (const c of req) chunks.push(c)
        const text = Buffer.concat(chunks).toString('utf8')
        body = text ? JSON.parse(text) : {}
      }
      // remap：剥宿主前缀 /autowonder，取全局子路径（routes.js 全局口径，与主行 handler 同式）。
      // WI-2027-0010 起支持多段前缀（/autowonder/config/resolved → sub=/config/resolved）——旧
      // 尾段式 remap 会把它误映射成 /resolved。对既有单段前缀（/agents 等）结果逐字节一致，
      // 零回归。
      const sub = url.pathname.slice('/autowonder'.length) || '/'
      const { code, body: out } = await handleSafe({ method: req.method, path: sub, query: url.searchParams, body }, deps, { allow })
      res.statusCode = code
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify(out))
    },
  }), label)
}
