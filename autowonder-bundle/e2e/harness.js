/**
 * WI-2026-0106 — 本地 E2E harness：仿真宿主 webServer + 浏览器侧 ModuleLoader/slots/locale 仿真。
 *
 * 原则：测的是**真的 bundle 代码**——
 * - 服务端：lib/routes.js 的 handleSafe/defaultDeps + 五个可选行 rows/*.js 真链路，只把
 *   ctx.get('workspaceRegistry') 锚到 tmp fixture（workspace 参数透传先例：routes.js
 *   defaultWorkspace/listWorkspaces 读 v3 注册表，WI-2026-0074 注释实读）。
 * - 客户端：bundle/client.js 原样加载（Node 与浏览器两侧都只 provide 'react'，取自
 *   e2e/react/ 内 DSH 自带的 @deepseek-ai/dsh-client-ui-react 构建，零新依赖）。
 */
import http from 'node:http'
import { readFile, writeFile, stat, readdir } from 'node:fs/promises'
import { join, dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { handleSafe, mainRowSubs, defaultDeps } from '../lib/routes.js'
import { apply as applyProjects } from '../rows/projects.js'
import { apply as applyModes } from '../rows/modes.js'
import { apply as applyBacklog } from '../rows/backlog.js'
import { apply as applySettings } from '../rows/settings.js'
// WI-2027-0005 — admin 行域挂载（0003 QA D-1 遗留测试基建缺口收口：此前 harness 未挂
// autowonder-admin，admin 三页冒烟只能吃前端合成回落；补挂后 E2E 直吃真实 E1-E5 生产链路）
import { apply as applyAgents } from '../rows/agents.js'

const E2E_DIR = dirname(fileURLToPath(import.meta.url))
const BUNDLE_DIR = dirname(E2E_DIR)
const REACT_DIR = join(E2E_DIR, 'react')

const BUNDLE_ID = '@local/dsh-autowonder'
const UI_REACT_ID = '@deepseek-ai/dsh-client-ui-react'
const REACT_CHUNKS = ['client.rolldown-runtime.js', 'client.react.js', 'client.react-jsx-runtime.js', 'client.react-dom.js', 'client.react-dom-client.js', 'client.react-virtual.js', 'client.js']

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' }

/** 在 import 任何 chunk 前装好 window 桩：只捕获 load() 参数，不执行 factory。 */
function withWindowStub() {
  const captured = []
  globalThis.window = { __ModuleLoader__: { load(spec) { captured.push(spec) } } }
  return captured
}

/* WI-2027-0005 — 模块级捕获缓存：ESM import 缓存使 client.js/react chunks 只在进程内
 * 执行一次，原实现二次 startHarness 捕获为空（「window 桩失灵？」）——同进程多 harness
 * 实例是联调探针（0005 tmp mini-harness 多场景）的刚需。首捕获后复用同一 bundleSpec/
 * reactAgg 元数据；factory 仍每实例重执行（插件实例互相独立，chunkCache 每实例新建）。 */
let bundleSpecs = null
async function captureBundleSpecs() {
  if (bundleSpecs) return bundleSpecs
  const captured = withWindowStub()
  await import(pathToFileURL(join(BUNDLE_DIR, 'client.js')).href)
  for (const chunk of REACT_CHUNKS) await import(pathToFileURL(join(REACT_DIR, chunk)).href)
  bundleSpecs = {
    captured,
    bundleSpec: captured.find((s) => s && s.id === BUNDLE_ID),
    reactAgg: captured.find((s) => s && s.id === UI_REACT_ID && s.provides),
  }
  return bundleSpecs
}

/**
 * 起 harness 服务。返回 { url, panels, deps, close }。
 * @param {{ workspace: string, port?: number, registry?: object }} opts workspace=tmp fixture 工作区绝对路径。
 *   WI-2026-0110 probe 扩展：`registry` 可注入自定义 workspaceRegistry 桩（缺省=单工作区 fixture 桩，
 *   形状与 0106 逐字节一致）；`deps` 暴露 defaultDeps(ctx)（probe 直调 defaultWorkspace() 实证解析值）。
 */
export async function startHarness({ workspace, port = 0, registry } = {}) {
  if (!workspace) throw new Error('startHarness: workspace required')

  // ── 1) Node 侧加载 chunk（window 桩捕获一次模块级缓存；factory 按 require 语义手动执行）──
  const { captured, bundleSpec, reactAgg } = await captureBundleSpecs()
  if (!bundleSpec || typeof bundleSpec.factory !== 'function') throw new Error('harness: bundle client.js 未捕获（window 桩失灵？）')
  if (!reactAgg) throw new Error('harness: react aggregator 未捕获')

  const chunkCache = new Map()
  const requireFor = (dir) => (name) => {
    if (name.startsWith('./')) return execChunk(join(dir, name.slice(2)))
    if (reactAgg.provides[name]) return reactAgg.provides[name](requireFor(REACT_DIR))
    throw new Error(`harness: cannot require '${name}'`)
  }
  function execChunk(file) {
    if (chunkCache.has(file)) return chunkCache.get(file)
    const spec = captured.find((s) => s && s.chunk && resolve(REACT_DIR, s.chunk) === resolve(file))
    if (!spec) throw new Error(`harness: chunk 未捕获：${file}`)
    const exports = spec.factory(requireFor(dirname(file)))
    chunkCache.set(file, exports)
    return exports
  }

  // ── 2) ctx 桩：slots/locale/effect/webServer + workspaceRegistry 锚 fixture ──
  const zh = {}
  const panels = []
  const mains = {}
  const routes = [] // { path, handler } —— webServer.register 语义（最长前缀匹配在下方路由分发）
  const disposers = []
  // WI-2026-0110 probe：registry 可注入覆盖；缺省形状=0106 单工作区桩（既有 e2e 零变化）。
  const registry0 = registry || {
    list: () => [{ title: 'e2e-fixture', defaultEnvironmentId: 'env-e2e' }],
    environments: { mainDirectory: (envId) => workspace },
  }
  const ctx = {
    get(name) { return name === 'workspaceRegistry' ? registry0 : undefined },
    effect(fn) { const d = fn(); if (typeof d === 'function') disposers.push(d); return d },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    emit() {},
    on() { return () => {} },
    slots: {
      inject(_name, fn) { fn() },
      register(opts, Component) {
        if (opts.name === 'sidebar.panellist') panels.push({ id: opts.id, order: opts.order, label: opts.label })
        else if (opts.name === 'main') mains[opts.key] = Component
      },
    },
    locale: {
      register(_ns, dict) { Object.assign(zh, (dict && dict.zh) || {}) },
      bind() { return (k) => (Object.prototype.hasOwnProperty.call(zh, k) ? zh[k] : k) },
    },
    webServer: { register(entry) { routes.push(entry) } },
  }

  // 主行 handler（对齐 index.js：/events SSE 特判 + 其余交给 handleSafe，allow=主行域）
  const deps = defaultDeps(ctx)
  const mainHandler = async (req, res, peer) => {
    if (peer?.principal?.kind !== 'owner') { res.statusCode = 403; res.end(); return }
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    let body
    if (req.method === 'POST') {
      const chunks = []
      for await (const c of req) chunks.push(c)
      const text = Buffer.concat(chunks).toString('utf8')
      body = text ? JSON.parse(text) : {}
    }
    if (req.method === 'GET' && url.pathname === '/autowonder/events') {
      res.statusCode = 200
      res.setHeader('content-type', 'text/event-stream')
      res.setHeader('cache-control', 'no-store')
      res.setHeader('connection', 'keep-alive')
      res.write(': stream open\n\n')
      const ping = setInterval(() => { try { res.write(': ping\n\n') } catch { /* closed */ } }, 15000)
      req.on('close', () => clearInterval(ping))
      return
    }
    const { code, body: out } = await handleSafe(
      { method: req.method, path: url.pathname.slice('/autowonder'.length) || '/', query: url.searchParams, body },
      deps, { allow: mainRowSubs() },
    )
    res.statusCode = code
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify(out))
  }
  routes.push({ path: '/autowonder', handler: mainHandler })

  // 真模块 apply：bundle 主行（面板注册）+ 五个可选行（路由前缀注册）
  const mod = bundleSpec.factory(requireFor(REACT_DIR))
  mod.apply(ctx)
  applyProjects(ctx); applyModes(ctx); applyBacklog(ctx); applySettings(ctx); applyAgents(ctx)

  /* WI-2027-0012 integrate：phase2 写面测试替身退役（WI-2027-0011 引入，契约 §3.1–3.4 镜像）。backend WI-2027-0010 已并入 main——rows/agents.js 八前缀（五读+三写）全量经生产 mountRowRoutes挂载，PUT /agent、PUT /squad、GET/PUT /workspace-config、GET /config/resolved 直吃真实写链（agents-write/squads-write/workspace-config：校验拒写→备份先行→withLock+tmp+rename 原子写）。
   * 联调收口证据：本仓 e2e/run.js 写面断言 + 本票 evidence 联调探针（tmp fixture，真档零接触）。 */

  // ── 3) node:http 服务：静态 harness 页 + 路由表分发 ──
  const sockets = new Set()
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const p = url.pathname
      if (p === '/__e2e/health') { res.statusCode = 200; res.setHeader('content-type', 'text/plain'); res.end('ok'); return }
      if (p === '/' || p === '/index.html') return sendFile(res, join(E2E_DIR, 'page.html'))
      if (p === '/boot.js') return sendFile(res, join(E2E_DIR, 'boot.js'))
      if (p === '/autowonder.client.js') return sendFile(res, join(BUNDLE_DIR, 'client.js'))
      if (p.startsWith('/__e2e/')) {
        const rel = p.slice('/__e2e/'.length)
        const inE2E = resolve(E2E_DIR, rel)
        const inReact = resolve(REACT_DIR, rel.replace(/^react[/\\]/, ''))
        if (inE2E.startsWith(E2E_DIR + sep)) return sendFile(res, inE2E)
        if (inReact.startsWith(REACT_DIR + sep)) return sendFile(res, inReact)
      }
      const hit = routes
        .filter((r) => p === r.path || p.startsWith(r.path + '/'))
        .sort((a, b) => b.path.length - a.path.length)[0]
      if (hit) return await hit.handler(req, res, { principal: { kind: 'owner' } })
      res.statusCode = 404
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'not found: ' + p }))
    } catch (err) {
      if (!res.headersSent) res.statusCode = 500
      res.end(JSON.stringify({ error: String((err && err.message) || err) }))
    }
  })
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)) })

  await new Promise((ok, bad) => { server.once('error', bad); server.listen(port, '127.0.0.1', ok) })
  const addr = server.address()
  return {
    url: `http://127.0.0.1:${addr.port}/`,
    panels,
    deps, // WI-2026-0110 probe：真 defaultDeps（defaultWorkspace() 直调实证用）
    close: async () => {
      for (const s of sockets) s.destroy()
      await new Promise((ok) => server.close(ok))
      for (const d of disposers.splice(0)) { try { d() } catch { /* 幂等清理 */ } }
    },
  }
}

async function sendFile(res, file) {
  let data
  try { data = await readFile(file) } catch { res.statusCode = 404; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify({ error: 'not found: ' + file })); return }
  res.statusCode = 200
  res.setHeader('content-type', MIME[extname(file)] || 'application/octet-stream')
  res.end(data)
}
