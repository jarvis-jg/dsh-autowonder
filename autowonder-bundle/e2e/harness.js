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

  /* WI-2027-0011 — phase2 写面 harness 测试替身（契约 §3.1–3.4，按 backend WI-2027-0010 定稿语义镜像，
   * 只作用于 tmp fixture）：PUT /agent?id=（骨架校验 fm 键齐含 id+fm.id=目标+五段齐=ERR_SKELETON_INVALID；
   * content 缺/超 5KB=ERR_AGENT_BAD_BODY；备份 .bak 先行失败即停；冲突流已裁剪=baseMtimeMs 兼容忽略无 409）+
   * PUT /squad?id=（ERR_SQUAD_BAD_ID/ERR_SQUAD_BUILTIN_READONLY/ERR_YAML_INVALID/ERR_SQUAD_BAD_TARGET+
   * 新建允许 backupPath:null）+ GET/PUT /workspace-config（ERR_BAD_PARAMS/ERR_CONFIG_BAD_CONCURRENCY，
   * effectiveAfterRestart:false 即时生效）+ GET /config/resolved（global/override 读链块+resolved={concurrency}）。
   * 目的：E2E 写面流全链闭环（写→读回→UI 刷新），客户端行为按契约验证；**非生产实现**——真实现
   * （withLock+tmp+rename 原子写/parseMiniYaml 全量校验）在 backend 票分支，本替身于 integrate 票退役。 */
  const readBody = async (req) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const text = Buffer.concat(chunks).toString('utf8')
    return text ? JSON.parse(text) : {}
  }
  const json = (res, code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)) }
  const FIVE_SECTIONS = ['## role', '## responsibilities', '## style', '## guardrails', '## extraInstructions']
  const BUILTIN_SQUADS = ['solo', 'dev-review', 'standard', 'fullchain'] // 同名对账 lib/ticket-store.js BUILTIN_SQUADS
  const fmValueOf = (content, k) => { const m = new RegExp(`^${k}:[ \\t]*(.+)$`, 'm').exec(content); return m ? m[1].trim() : null }
  const yamlList = (content, key) => {
    const km = new RegExp(`^${key}:[ \\t]*(?:#.*)?$`, 'm').exec(content)
    if (!km) return null
    const out = []
    for (const line of content.slice(km.index + km[0].length).split('\n')) {
      if (!line.trim()) { if (out.length) break; continue }
      const li = /^ {2}- (.+)$/.exec(line)
      if (!li) break
      out.push(li[1])
    }
    return out
  }
  const phase2 = async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const p = url.pathname
    const q = url.searchParams
    if (req.method === 'PUT' && p === '/autowonder/agent') {
      const id = q.get('id')
      if (!id) return json(res, 400, { error: 'ERR_BAD_PARAMS: id required' }), true
      if (!/^[a-z][a-z0-9-]*$/.test(id)) return json(res, 400, { error: `ERR_AGENT_BAD_ID: 角色 id 不合法：${id}（应为 ^[a-z][a-z0-9-]*$）` }), true
      const file = join(workspace, '.agents/roles', `${id}.md`)
      let cur
      try { cur = await readFile(file, 'utf8') } catch { return json(res, 400, { error: `ERR_AGENT_NOT_FOUND: 角色不存在：${id}（GET /agents 看清单）` }), true }
      const body = await readBody(req)
      const content = body.content
      if (typeof content !== 'string' || !content.trim()) return json(res, 400, { error: 'ERR_AGENT_BAD_BODY: content required（PUT /agent body 需非空字符串 content）' }), true
      if (Buffer.byteLength(content, 'utf8') > 5120) return json(res, 400, { error: 'ERR_AGENT_BAD_BODY: 角色文件超 5KB 红线（契约 §0 overLimit 口径）' }), true
      const missingKeys = ['id', 'name', 'title', 'description', 'model'].filter((k) => !fmValueOf(content, k))
      if (missingKeys.length) return json(res, 400, { error: `ERR_SKELETON_INVALID: frontmatter 键不齐：缺 ${missingKeys.join('/')}` }), true
      if (fmValueOf(content, 'id') !== id) return json(res, 400, { error: `ERR_SKELETON_INVALID: frontmatter id=${fmValueOf(content, 'id')} 与目标 ${id} 不一致（身份漂移拒写）` }), true
      if (!FIVE_SECTIONS.every((hd) => content.includes(hd))) return json(res, 400, { error: 'ERR_SKELETON_INVALID: 五段结构不齐（骨架保护拒写）' }), true
      try { await writeFile(`${file}.bak`, cur, 'utf8') } catch (e) { return json(res, 400, { error: `ERR_BACKUP_FAIL: 备份失败：${e.message}（备份失败即停——绝不无备份改写）` }), true }
      await writeFile(file, content, 'utf8') // 真原子写（withLock+tmp+rename）=backend 票实现
      return json(res, 200, { ok: true, id, path: file, backupPath: `${file}.bak`, effectiveAfterRestart: true }), true
    }
    if (req.method === 'PUT' && p === '/autowonder/squad') {
      const id = q.get('id')
      if (!/^[a-z][a-z0-9-]*$/.test(id || '')) return json(res, 400, { error: `ERR_SQUAD_BAD_ID: 流水线 id 不合法：${id}（应为 ^[a-z][a-z0-9-]*$，loadSquads 同口径）` }), true
      const body = await readBody(req)
      if (typeof body.content !== 'string' || !body.content.trim()) return json(res, 400, { error: 'ERR_BAD_PARAMS: content required（PUT /squad body 需非空字符串 content）' }), true
      if (BUILTIN_SQUADS.includes(id)) return json(res, 400, { error: `ERR_SQUAD_BUILTIN_READONLY: 内置流水线真源只读：${id}（PUT /squad 仅 file 源可编辑，契约 §3.2）` }), true
      const steps = yamlList(body.content, 'steps')
      if (!Array.isArray(steps) || steps.length === 0 || !steps.every((x) => typeof x === 'string' && x.trim())) return json(res, 400, { error: 'ERR_YAML_INVALID: steps 必须是非空字符串数组（loadSquads 读侧同语义）' }), true
      for (const key of ['roles', 'stepHints']) {
        const list = yamlList(body.content, key)
        if (list !== null && !list.every((x) => typeof x === 'string')) return json(res, 400, { error: `ERR_YAML_INVALID: ${key} 必须是字符串数组（可选，缺省不写）` }), true
      }
      const dir = join(workspace, 'squads')
      const files = await readdir(dir).catch(() => [])
      const conflict = files.find((f) => f.toLowerCase() === `${id}.json`)
      if (conflict) return json(res, 400, { error: `ERR_SQUAD_BAD_TARGET: 已存在 ${conflict}，PUT /squad 只写 yaml 目标（防 yaml 文本覆盖 json 损坏流水线）` }), true
      const target = files.find((f) => f.toLowerCase() === `${id}.yaml` || f.toLowerCase() === `${id}.yml`) || `${id}.yaml`
      const file = join(dir, target)
      let backupPath = null
      if (files.includes(target)) {
        try { await writeFile(`${file}.bak`, await readFile(file, 'utf8'), 'utf8'); backupPath = `${file}.bak` } catch (e) { return json(res, 400, { error: `ERR_BACKUP_FAIL: 备份失败：${e.message}（备份失败即停）` }), true }
      }
      await writeFile(file, body.content, 'utf8')
      return json(res, 200, { ok: true, id, file: `squads/${target}`, backupPath, effectiveAfterRestart: true }), true
    }
    if (p === '/autowonder/workspace-config' || p === '/autowonder/config/resolved') {
      const ws = q.get('workspace') || (await deps.defaultWorkspace?.()) || workspace
      const ovFile = join(ws, 'autowonder.workspace.json')
      let override = null
      try {
        const parsed = JSON.parse(await readFile(ovFile, 'utf8'))
        override = parsed && parsed.concurrency != null ? { concurrency: parsed.concurrency } : null
      } catch { override = null }
      if (req.method === 'PUT' && p === '/autowonder/workspace-config') {
        const body = await readBody(req)
        if (body.concurrency === undefined) return json(res, 400, { error: 'ERR_BAD_PARAMS: concurrency required' }), true
        if (!Number.isInteger(body.concurrency) || body.concurrency < 1 || body.concurrency > 99)
          return json(res, 400, { error: 'ERR_CONFIG_BAD_CONCURRENCY: 并发覆盖值须为 1..99 整数' }), true
        await writeFile(ovFile, `${JSON.stringify({ concurrency: body.concurrency }, null, 1)}\n`, 'utf8')
        return json(res, 200, { ok: true, effectiveAfterRestart: false }), true // 配置类即时生效（契约 §3 尾注）
      }
      const g = await deps.readConfig()
      const globalConc = g.config?.concurrency
      if (p === '/autowonder/workspace-config') return json(res, 200, { workspace: ws, file: ovFile, fileMissing: override == null, override }), true
      return json(res, 200, { workspace: ws, global: { file: g.file, fileMissing: !!g.fileMissing, concurrency: globalConc, stale: Array.isArray(g.stale) ? g.stale : [] }, override: { file: ovFile, fileMissing: override == null, override }, resolved: { concurrency: override?.concurrency ?? globalConc } }), true
    }
    return false // 未接管（GET /agent 等读面）→ 落回原 handler（admin-routes 真链路）
  }
  const wrapPhase2 = (prefix, register) => {
    const hit = routes.find((r) => r.path === prefix)
    if (hit) {
      const orig = hit.handler
      hit.handler = async (req, res, peer) => {
        if (await phase2(req, res)) return
        return orig(req, res, peer)
      }
      return
    }
    if (register) routes.push({ path: prefix, handler: async (req, res) => { if (!(await phase2(req, res))) json(res, 404, { error: 'not found: ' + req.url }) } })
  }
  wrapPhase2('/autowonder/agent', false) // rows/agents.js 已有该前缀 → 包装（PUT 拦截，读面落回真链路）
  wrapPhase2('/autowonder/squad', true) // 一期 rows 仅 /squads 复数——单数写面前缀本替身注册（backend 合入后其真实路由先行，wrap 让位）
  wrapPhase2('/autowonder/workspace-config', true)
  wrapPhase2('/autowonder/config/resolved', true)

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
