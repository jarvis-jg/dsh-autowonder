/**
 * WI-2026-0099 — client.js 结构断言（0031/0040/0061 同款手法，node --test 无 React 运行时）。
 * WI-2026-0100：三语义收敛为共享 helper loadWithRecovery + useLoadRetry 单点真源（0099 断言
 * 随式样迁移到 helper 形态，语义等价且更强——全场接线枚举见 test/panel-orchestration.test.js）：
 * AC1 工单主面板（board-all）load 成功清 err——对齐 0040/0061 先例式样（错误不再粘滞，
 *     SSE/轮询下一拍自愈）；
 * AC2 失败后单次延迟自动重试（约 2s，err 值驱动 effect——不级联不风暴），覆盖插件热重载/
 *     宿主重组窗口（该窗口首拍必失败，重试拍即成功）；
 * AC3 data 在场时错误降级为顶部细提示条不遮数据（仅 err && !data 才全错误态）。
 * 渲染层正确性（人眼）显式交接 QA：细提示条不遮看板、全错误态仍带重试按钮。
 * Run: node --test test/board-panel-err.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')

/** 工单主面板 load 片段（board-all 加载函数，WI-2026-0099 病灶点；0100 起走共享 helper）。 */
const boardLoad = src.match(/const load = useCallback\(\(\) => loadWithRecovery\(\(\) => api\('\/autowonder\/board-all'\), \{ setErr, setData \}\), \[\]\)/)
assert.ok(boardLoad, '工单主面板 load（board-all）片段存在')

test('AC1: 工单主面板 load 成功分支清 err——0100 收敛为共享 helper 单点（语义等价：错误不再粘滞）', () => {
  assert.match(boardLoad[0], /loadWithRecovery\(\(\) => api\('\/autowonder\/board-all'\)/,
    'board-all load 经统一编排 helper（成功清 err+写 data 由 helper 单点保证）')
  assert.match(src, /const loadWithRecovery = \(fetcher, \{ setErr, setData \}\) => Promise\.resolve\(\)[\s\S]*?\.then\(\(d\) => \{ setErr\(null\); setData\(d\) \}\)/,
    '成功分支 setErr(null) 收敛进 helper（0040/0061/0099 同款式样，单点真源）')
  assert.ok(!/api\('\/autowonder\/board-all'\)\.then\(setData\)/.test(src),
    '旧病灶（.then(setData) 成功不清 err → 错误条粘滞）已消除')
})

test('AC5: 成功清 err 式样收敛为 helper 单点——全场 err 面板 load 全部经统一编排 ≥7 处', () => {
  const wired = [...src.matchAll(/loadWithRecovery\(/g)].length
  assert.ok(wired >= 7, `经统一编排的 err 面板 load 应 ≥7 处（board/详情/lessons/projects/modes/backlog/config），实得 ${wired}；逐面板枚举锁定见 panel-orchestration.test.js`)
})

test('AC2: 失败后单次延迟自动重试（约 2s，err 值驱动——0100 收敛为共享 useLoadRetry）', () => {
  assert.match(src,
    /const useLoadRetry = \(err, load\) => useEffect\(\(\) => \{ if \(!err\) return; const id = setTimeout\(load, 2000\); return \(\) => clearTimeout\(id\) \}, \[err, load\]\)/,
    'err 非 null 时 2s 后单次 load 重试（toast 自动消失同款值驱动 effect：同一错误串不重触发=单次；成功清 err 即卸载定时器；0100 起全场共享此钩子）')
  assert.match(boardLoad[0], /loadWithRecovery/,
    '失败仅 setErr（helper catch）——重试由 useLoadRetry 单点驱动，catch 内不嵌定时器（不级联不风暴）')
})

test('AC3: data 在场时错误降级为顶部细提示条不遮数据（仅 err && !data 才全错误态）', () => {
  assert.match(src, /: err && !data \? h\('div', \{ className: 'aw-state-error' \}/,
    '全错误态（aw-state-error 大条+重试按钮）仅当尚无任何数据')
  assert.match(src, /const staleBanner = err && data \? h\('div', \{ className: 'aw-state-banner', role: 'status' \}/,
    'data 在场时新错误降级为顶部细提示条（staleBanner），看板继续用最后成功载荷渲染')
  assert.match(src, /header, kpis, staleBanner, body/,
    '细提示条插在页面顶（header/kpis 之后、body 之前）——不遮数据')
  assert.match(src, /\.aw-state-banner\{/, '细提示条 CSS（aw-state-banner）在场')
})
