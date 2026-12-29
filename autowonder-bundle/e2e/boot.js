/**
 * WI-2026-0106 — 浏览器侧宿主仿真（ModuleLoader / slots / locale）。
 *
 * 与 e2e/harness.js 的 Node 侧同一套 require 语义：先捕获 window.__ModuleLoader__.load 的
 * chunk 注册，再按 DSH 聚合块 provides 手动执行 factory。渲染面只做宿主必然做的三件事：
 * 1) 注册面板进 slots；2) 合并 locale 字典；3) 把两个面板组件挂到 DOM（侧栏导航 + 双面板容器）。
 * 不 mock 任何 bundle 逻辑——渲染的就是 bundle/client.js 里的 BoardPage 与 SettingsPage。
 */
(async () => {
  const captured = []
  window.__ModuleLoader__ = { load(spec) { captured.push(spec) } }

  const REACT_CHUNKS = [
    'client.rolldown-runtime.js', 'client.react.js', 'client.react-jsx-runtime.js',
    'client.react-dom.js', 'client.react-dom-client.js', 'client.react-virtual.js', 'client.js',
  ]
  const fetchText = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`boot: ${url} HTTP ${r.status}`); return r.text() }
  // 先 bundle（它是最先 load() 的），再 react 聚合块与各 chunk——顺序只影响捕获数组，执行在后面。
  await fetchText('/autowonder.client.js').then((src) => { new Function(src)() })
  for (const chunk of REACT_CHUNKS) {
    const src = await fetchText(`/__e2e/react/${chunk}`)
    new Function(src)()
  }

  const BUNDLE_ID = '@local/dsh-autowonder'
  const UI_REACT_ID = '@deepseek-ai/dsh-client-ui-react'
  const bundleSpec = captured.find((s) => s && s.id === BUNDLE_ID)
  const reactAgg = captured.find((s) => s && s.id === UI_REACT_ID && s.provides)
  if (!bundleSpec) throw new Error('boot: bundle chunk 未捕获')
  if (!reactAgg) throw new Error('boot: react aggregator 未捕获')

  const cache = new Map()
  const execChunk = (name) => {
    if (cache.has(name)) return cache.get(name)
    const spec = captured.find((s) => s && s.chunk === name)
    if (!spec) throw new Error(`boot: chunk 未捕获：${name}`)
    const out = spec.factory(makeRequire())
    cache.set(name, out)
    return out
  }
  function makeRequire() {
    return (name) => {
      if (name.startsWith('./')) return execChunk(name.slice(2))
      if (reactAgg.provides[name]) return reactAgg.provides[name](makeRequire())
      throw new Error(`boot: cannot require '${name}'`)
    }
  }

  // ── ctx 桩（浏览器侧）：slots/locale 与 harness.js 同构 ──
  const zh = {}
  const panels = []
  const mains = {}
  const ctx = {
    get(name) { return name === 'uiWorkspace' ? undefined : undefined },
    effect(fn) { const d = fn(); return typeof d === 'function' ? d : undefined },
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
  }

  const mod = bundleSpec.factory(makeRequire())
  mod.apply(ctx)

  // 渲染：侧栏导航（order 排序）+ 双面板容器（互斥显示，替代宿主的路由面）
  const React = makeRequire()('react')
  const reactDomClient = execChunk('client.react-dom-client.js')
  const e = React.createElement
  const BOARD_ID = 'autowonder'
  const SETTINGS_ID = 'autowonder-settings'

  function show(id) {
    for (const p of panels) {
      const host = document.getElementById(`panel-${p.id}`)
      if (host) host.hidden = p.id !== id
    }
    for (const btn of document.querySelectorAll('#aw-nav button')) {
      btn.classList.toggle('on', btn.getAttribute('data-panel-nav') === id)
    }
  }

  const nav = document.getElementById('aw-nav')
  panels.sort((a, b) => a.order - b.order).forEach((p) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.setAttribute('data-panel-nav', p.id)
    btn.textContent = String(p.label())
    btn.addEventListener('click', () => show(p.id))
    nav.appendChild(btn)
  })
  for (const p of panels) {
    const host = document.getElementById(`panel-${p.id}`)
    const Component = mains[p.id]
    if (host && Component) reactDomClient.createRoot(host).render(e(Component))
  }
  show(BOARD_ID)
  window.__aw = { show, panels: panels.map((p) => p.id) }
  document.documentElement.setAttribute('data-boot', 'ready')
})().catch((err) => {
  document.documentElement.setAttribute('data-boot', 'error')
  document.documentElement.setAttribute('data-boot-error', String((err && err.message) || err))
  console.error('boot failed:', err)
})
