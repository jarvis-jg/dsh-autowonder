/**
 * WI-2026-0100 — 全插件面板统一加载编排（client.js 结构断言 + helper 行为断言；
 * node --test 无 React 运行时，0099 board-panel-err 断言式样推广到全场）：
 * AC1 枚举锁定——全部面板级 loader（盘点全集 12 个，0104 增 SettingsPage.loadBoard 同源源）接入统一编排：err 面板类走共享
 *     loadWithRecovery（成功清 err+写 data；失败仅 setErr；失败不清已有 data=降级不遮）+
 *     useLoadRetry（err 值驱动 2s 单次重试，不级联不风暴）；面板级 loader 全部注册进
 *     panel-loaders 注册表，refreshAll（挂载拍/SSE onmessage/onopen/5s 轮询兜底）跑全集；
 *     loader 总数锁定——新增 loader 漏接（未注册且未更新本枚举）会红。
 *     详情抽屉（Detail）按参数 keying，按工单目标 2 显式豁免全局轮询但语义对齐。
 * AC2 helper 三语义行为断言（真跑 helper/钩子源码：成功清 err 且先于写 data；失败仅
 *     setErr 绝不动 data；失败信息 String(message||e)；重试钩子 2s 单次定时+cleanup+deps）。
 * AC5 渲染降级枚举——7 个 err 面板全数接入 0099 staleBanner 式样（err && data 降级细提示
 *     条不遮数据，err && !data 才全错误态）；空 workspace 等待态语义保留。
 * AC1/AC6 静默降级契约单独锁定——gaps/conc/rows（两处）失败→null 不渲染、不设全局 err、
 *     不进 err 重试体系，但注册进共享编排（refreshAll 全量接线）。
 * 渲染层正确性（人眼：细提示条位置/不遮数据/等待态样式）显式交接 QA。
 * Run: node --test test/panel-orchestration.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')

/** 同级组件切片：`function Name(` 起，到下一个 4 缩进级组件声明/分节注释为止。 */
const componentSrc = (name) => {
  const start = src.indexOf(`function ${name}(`)
  assert.ok(start > 0, `组件 ${name} 在 client.js 中存在`)
  const rest = src.slice(start)
  const m = rest.slice(1).match(/\n    function |\n    \/\* ─/)
  return m ? rest.slice(0, m.index + 1) : rest
}

/** AC1 枚举①②——err 面板类 loader：[组件, loader 名, err state 名]。 */
const ERR_LOADERS = [
  ['Detail', 'load', 'err'], // 详情抽屉：语义对齐（helper+单次重试），不进全局轮询（按参数 keying）
  ['LessonsPanel', 'load', 'err'],
  ['ProjectsPanel', 'load', 'err'],
  ['ModesPanel', 'load', 'err'],
  ['BacklogPanel', 'load', 'err'],
  ['SettingsPage', 'loadConfig', 'cfgErr'],
  ['SettingsPage', 'loadBoard', 'boardErr'], // WI-2026-0104：同源源（board-all groups[0].workspace 提取）
]
/** AC1 枚举③——注册进共享编排的面板级 loader（= 全部，除 Detail 豁免）：[组件, loader 名]。 */
const REGISTRY_LOADERS = [
  ['LessonsPanel', 'load'],
  ['ProjectsPanel', 'load'],
  ['ModesPanel', 'load'],
  ['BacklogPanel', 'load'],
  ['SettingsPage', 'loadConfig'],
  ['SettingsPage', 'loadRows'],
  ['SettingsPage', 'loadBoard'], // WI-2026-0104：同源源入册
  ['BoardPage', 'load'],
  ['BoardPage', 'loadGaps'],
  ['BoardPage', 'loadConc'],
  ['BoardPage', 'loadRows'],
  ['WorkspacesAdminPanel', 'loadResolved'], // WI-2027-0011：§3.4 resolved 回显入册（seam auto 回落合成，失败静默降级本地公式）
]

test('AC1-枚举①: err 面板 loader 全部走共享 helper loadWithRecovery（三语义单点真源）', () => {
  const helper = src.match(/const loadWithRecovery = \(fetcher, \{ setErr, setData \}\) => Promise\.resolve\(\)\s*\.then\(fetcher\)\s*\.then\(\(d\) => \{ setErr\(null\); setData\(d\) \}\)\s*\.catch\(\(e\) => setErr\(String\(e\.message \|\| e\)\)\)/)
  assert.ok(helper, '共享 helper loadWithRecovery 存在（成功清 err+写 data；失败仅 setErr；不清 data）')
  for (const [comp, name] of ERR_LOADERS) {
    const cs = componentSrc(comp)
    assert.match(cs, new RegExp(`const ${name} = useCallback\\(`), `${comp}.${name} loader 定义在场`)
    assert.match(cs, /loadWithRecovery\(\s*\(\) => api\(/,
      `${comp} 经统一编排 helper（err 面板类：三语义单点真源，不再各面板手写 then/catch 漂移）`)
  }
})

test('AC1-枚举②: err 面板全部挂 useLoadRetry——err 值驱动 2s 单次重试（不级联不风暴）', () => {
  for (const [comp, name, errState] of ERR_LOADERS) {
    assert.match(componentSrc(comp), new RegExp(`useLoadRetry\\(${errState}, ${name}\\)`),
      `${comp} 失败后由 useLoadRetry 单次重试（${errState} 值驱动）`)
  }
  assert.match(componentSrc('BoardPage'), /useLoadRetry\(err, load\)/,
    'board 主面板（0099 参照实现）同样挂共享重试钩子——0099 面板内 effect 已收敛进 useLoadRetry')
})

test('AC1-枚举③: 全部面板级 loader（11/12）注册进 panel-loaders 注册表；详情抽屉显式豁免', () => {
  for (const [comp, name] of REGISTRY_LOADERS) {
    assert.match(componentSrc(comp), new RegExp(`useEffect\\(\\(\\) => registerPanelLoader\\(${name}\\), \\[${name}\\]\\)`),
      `${comp}.${name} 注册进共享编排（refreshAll 全量接线，卸载即注销）`)
  }
  const detailSrc = componentSrc('Detail')
  assert.ok(!/registerPanelLoader/.test(detailSrc),
    '详情抽屉按参数 keying 不进全局轮询（工单目标 2：可不进全局轮询但语义对齐）')
  assert.match(src, /const panelLoaders = new Set\(\)/, '注册表容器')
  assert.match(src, /const registerPanelLoader = \(load\) => \{ panelLoaders\.add\(load\); return \(\) => \{ panelLoaders\.delete\(load\) \} \}/,
    '注册/注销成对（组件卸载不再误刷）')
})

test('AC1-枚举④: loader 总数锁定 19——新增 loader 漏接（未编排+未入本枚举）会红', () => {
  const names = [...src.matchAll(/const (load\w*) = useCallback/g)].map((m) => m[1])
  assert.equal(names.length, 19,
    `面板级 loader 总数锁定 19（盘点全集：8×load【6 既有 + SquadsAdminPanel + AdminAgentDrawer 抽屉按参数 keying】+ loadConfig + 2×loadRows + loadGaps + loadConc + loadBoard + admin 四面板 loadAgents/loadSkills/loadWs/loadProjects【WI-2027-0004，全部 registerPanelLoader 接入统一编排】+ loadResolved【WI-2027-0011 §3.4 resolved 回显，registerPanelLoader 接入统一编排；失败静默降级=AC1/AC6 静默契约】），实得 ${names.length}——新增 loader 必须接入统一编排并更新本枚举，漏接会红`)
  const count = {}
  for (const n of names) count[n] = (count[n] || 0) + 1
  assert.deepEqual(count, { load: 8, loadConfig: 1, loadRows: 2, loadGaps: 1, loadConc: 1, loadBoard: 1, loadAgents: 1, loadSkills: 1, loadWs: 1, loadProjects: 1, loadResolved: 1 },
    'loader 名录与盘点一致（loadRows 两处=同职责双组件态；loadBoard=0104 SettingsPage 同源源；admin 四 loader=WI-2027-0004 三页，均注册进 panelLoaders；loadResolved=WI-2027-0011 §3.4；两个抽屉 load=按参数 keying 豁免全局轮询，与 Detail 同语义）')
})

test('AC1-枚举⑤: refreshAll=注册表全集——挂载拍/SSE onmessage/onopen/5s 轮询兜底全走 runPanelLoaders', () => {
  const boardSrc = componentSrc('BoardPage')
  assert.match(boardSrc, /setSseDown\(false\)\s*runPanelLoaders\(\)/,
    '挂载拍跑全集（旧：四 loader 直调且 refreshAll 仅 3 个）')
  assert.match(boardSrc, /const refreshAll = \(\) => runPanelLoaders\(\)/,
    'refreshAll 编排 = 注册表全集（旧病灶：仅 board-all/gaps/conc 三个）')
  assert.match(boardSrc, /es\.onmessage = refreshAll/, 'SSE 每条消息触发全量刷新')
  assert.match(boardSrc, /es\.onerror = \(\) => \{ setSseDown\(true\); if \(!iv\) iv = setInterval\(refreshAll, 5000\) \}/,
    'SSE 断 → 5s 轮询兜底跑同一全集（0071 修复保留）')
  assert.match(boardSrc, /\} catch \{ setSseDown\(true\); iv = setInterval\(refreshAll, 5000\) \}/,
    'EventSource 构造异常 → 同款轮询兜底')
  assert.match(boardSrc, /es\.onopen = \(\) => \{ setSseDown\(false\); if \(iv\) \{ clearInterval\(iv\); iv = null \} \}/,
    '重连成功停轮询（0071 修复保留）')
  assert.match(src, /const runPanelLoaders = \(\) => \{ for \(const load of panelLoaders\) \{ try \{ load\(\) \} catch \{/,
    '全集单拍执行，单个 loader 同步异常不拖垮同拍其余面板')
})

test('AC1-枚举⑥: 静默降级契约保留——gaps/conc/rows（两处）失败→null、不设 err、不进 err 重试体系', () => {
  const boardSrc = componentSrc('BoardPage')
  const settingsSrc = componentSrc('SettingsPage')
  const silent = [
    [boardSrc, 'loadGaps', 'setGapTotal', /api\('\/autowonder\/rule-gaps\?status=open'\)/],
    [boardSrc, 'loadConc', 'setConc', /api\('\/autowonder\/concurrency'\)/],
    [boardSrc, 'loadRows', 'setRows', /api\('\/autowonder\/rows'\)/],
    [settingsSrc, 'loadRows', 'setRows', /api\('\/autowonder\/rows'\)/],
  ]
  for (const [cs, name, setter, apiRe] of silent) {
    const m = cs.match(new RegExp(`const ${name} = useCallback\\(\\(\\) => api\\([^\\n]*\\n[\\s\\S]*?\\.catch\\(\\(\\) => ${setter}\\(null\\)\\), \\[\\]\\)`))
    assert.ok(m, `${name} 静默降级契约保留（失败→null，徽章/页签开关不渲染）`)
    assert.match(m[0], apiRe, `${name} 端点不变`)
    assert.ok(!/setErr/.test(m[0]), `${name} 不设全局 err（静默契约）`)
  }
  assert.ok(!/useLoadRetry\(err, loadGaps\)|useLoadRetry\(err, loadConc\)|useLoadRetry\(err, loadRows\)/.test(boardSrc),
    '静默类不进 err 重试体系（失败即 null，无重试语义）')
})

/* ─── AC2 helper 三语义 + 重试钩子行为断言（提取源码真跑，0099 结构断言式样升级） ─── */

const helperDef = src.match(/const loadWithRecovery = \(fetcher, \{ setErr, setData \}\) => Promise\.resolve\(\)[\s\S]*?\.catch\(\(e\) => setErr\(String\(e\.message \|\| e\)\)\)/)
assert.ok(helperDef, '共享 helper loadWithRecovery 定义存在（AC2 行为断言提取源）')
const loadWithRecovery = new Function(`return (${helperDef[0].slice('const loadWithRecovery = '.length)})`)()

test('AC2-行为①: 成功——先清 err 再写 data（顺序锁定，错误条不粘滞）', async () => {
  const calls = []
  await loadWithRecovery(() => Promise.resolve({ ok: 1 }), {
    setErr: (e) => calls.push(['err', e]),
    setData: (d) => calls.push(['data', d]),
  })
  assert.deepEqual(calls, [['err', null], ['data', { ok: 1 }]], '成功清 err 且 setErr(null) 先于 setData')
})

test('AC2-行为②: 失败——仅 setErr 绝不动 data（降级不遮：已有数据保持原样继续渲染）', async () => {
  const calls = []
  await loadWithRecovery(() => Promise.reject(new Error('boom')), {
    setErr: (e) => calls.push(['err', e]),
    setData: (d) => calls.push(['data', d]),
  })
  assert.deepEqual(calls, [['err', 'boom']], '失败仅 setErr(String(message))')
  assert.ok(!calls.some(([k]) => k === 'data'), '失败绝不写 data（不清已有数据 = 0099 降级不遮语义）')
})

test('AC2-行为③: 失败信息规整——非 Error reject 同样 String(message||e)', async () => {
  const seen = []
  await loadWithRecovery(() => Promise.reject('plain string'), { setErr: (e) => seen.push(e), setData: () => {} })
  assert.equal(seen[0], 'plain string')
  await loadWithRecovery(() => Promise.reject({ message: 'obj msg' }), { setErr: (e) => seen.push(e), setData: () => {} })
  assert.equal(seen[1], 'obj msg')
})

test('AC2-行为④: useLoadRetry——err 驱动 2s 单次定时；err=null 不排定时；cleanup 清定时', () => {
  const m = src.match(/const useLoadRetry = (\(err, load\) => useEffect\(\(\) => \{[\s\S]*?\}, \[err, load\]\))/)
  assert.ok(m, 'useLoadRetry 钩子存在（AC2 行为断言提取源）')
  const useLoadRetry = new Function('useEffect', `return (${m[1]})`)
  let effectFn = null
  let deps = null
  const useLoadRetryImpl = useLoadRetry((fn, d) => { effectFn = fn; deps = d })
  const load = () => {}
  const st = globalThis.setTimeout
  const ct = globalThis.clearTimeout
  const scheduled = []
  const cleared = []
  let nextId = 1
  globalThis.setTimeout = (fn, ms) => { scheduled.push(ms); return nextId++ }
  globalThis.clearTimeout = (id) => cleared.push(id)
  try {
    useLoadRetryImpl('boom', load)
    assert.deepEqual(deps, ['boom', load],
      'deps=[err, load]：同一错误串不改变 deps → React 不重跑 effect（单次重试不级联的机制点）')
    let cleanup1 = effectFn()
    assert.equal(scheduled.length, 1, 'err 非 null：恰好排一个定时（单次）')
    assert.equal(scheduled[0], 2000, '延迟 2s')
    cleanup1()
    assert.deepEqual(cleared, [1], '上一拍定时被清理（React 重渲染语义：新拍前先清旧拍，不叠定时器）')
    let cleanup2 = effectFn()
    assert.equal(scheduled.length, 2, '清理后新拍重新排定（重试节奏由 deps 驱动，不级联）')
    assert.equal(typeof cleanup2, 'function', '返回清理函数')
    cleanup2()
    assert.deepEqual(cleared, [1, 2], '每拍 cleanup 各清自己的定时')
    useLoadRetryImpl(null, load)
    assert.equal(effectFn(), undefined, 'err=null：不排定时（成功清 err 即卸载重试）')
    assert.equal(scheduled.length, 2, 'err=null 拍没有新增定时')
  } finally {
    globalThis.setTimeout = st
    globalThis.clearTimeout = ct
  }
})

test('AC5: 渲染降级枚举——7 个 err 面板全数接入 staleBanner 细提示条（err&&data 降级不遮数据）', () => {
  const banners = [...src.matchAll(/const staleBanner = (err|cfgErr) && (d|data|cfg) \? h\('div', \{ className: 'aw-state-banner', role: 'status' \}/g)].length
  assert.ok(banners >= 7, `staleBanner 式样应 ≥7 处（board/详情/lessons/projects/modes/backlog/config），实得 ${banners}`)
  assert.match(componentSrc('Detail'), /if \(err && !d\) body =/, '详情抽屉全错误态仅当尚无数据')
  assert.match(componentSrc('LessonsPanel'), /if \(err && !data\) body =/, 'lessons 全错误态仅当尚无数据')
  assert.match(componentSrc('ProjectsPanel'), /else if \(err && !data\) body =/, 'projects 全错误态仅当尚无数据')
  assert.match(componentSrc('ModesPanel'), /else if \(err && !data\) body =/, 'modes 全错误态仅当尚无数据')
  assert.match(componentSrc('BacklogPanel'), /else if \(err && !data\) body =/, 'backlog 全错误态仅当尚无数据')
  assert.match(componentSrc('SettingsPage'), /else if \(cfgErr && !cfg\) body =/, 'config 全错误态仅当尚无数据')
  // 空 workspace 等待态语义保留（0040/0061 守卫不动）
  assert.match(componentSrc('ProjectsPanel'), /if \(!workspace && !err\) body =/, '空 workspace 等待态保留（projects）')
  assert.match(componentSrc('ModesPanel'), /if \(!workspace && !err\) body =/, '空 workspace 等待态保留（modes）')
  assert.match(componentSrc('BacklogPanel'), /if \(!workspace && !err\) body =/, '空 workspace 等待态保留（backlog）')
})
