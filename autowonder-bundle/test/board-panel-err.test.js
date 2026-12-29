/**
 * WI-2026-0099 — client.js 结构断言（0031/0040/0061 同款手法，node --test 无 React 运行时）：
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

/** 工单主面板 load 片段（board-all 加载函数，WI-2026-0099 病灶点）。 */
const boardLoad = src.match(/const load = useCallback\(\(\) => api\('\/autowonder\/board-all'\)[\s\S]*?\), \[\]\)/)
assert.ok(boardLoad, '工单主面板 load（board-all）片段存在')

test('AC1: 工单主面板 load 成功分支清 err——对齐 0040/0061 先例式样（错误不再粘滞）', () => {
  assert.match(boardLoad[0], /\.then\(\(d\) => \{ setErr\(null\); setData\(d\) \}\)/,
    'board-all load 成功分支 setErr(null)（0040/0061 同款式样）')
  assert.ok(!/api\('\/autowonder\/board-all'\)\.then\(setData\)/.test(src),
    '旧病灶（.then(setData) 成功不清 err → 错误条粘滞）已消除')
})

test('AC5: 成功清 err 式样全场 ≥5 处——4 处先例（projects/modes/backlog/lessons）+ 本票 board-all', () => {
  const count = [...src.matchAll(/\.then\(\(d\) => \{ setErr\(null\); setData\(d\) \}\)/g)].length
  assert.ok(count >= 5, `成功清 err 式样全场应 ≥5 处，实得 ${count}（先例 4 + 本票 1）`)
})

test('AC2: 失败后单次延迟自动重试（约 2s，err 值驱动 effect——不级联不风暴）', () => {
  assert.match(src,
    /useEffect\(\(\) => \{ if \(!err\) return; const id = setTimeout\(load, 2000\); return \(\) => clearTimeout\(id\) \}, \[err, load\]\)/,
    'err 非 null 时 2s 后单次 load 重试（toast 自动消失同款值驱动 effect：同一错误串不重触发=单次；成功清 err 即卸载定时器）')
  assert.match(boardLoad[0], /catch\(\(e\) => setErr\(String\(e\.message \|\| e\)\)\)/,
    '失败仅 setErr——重试由 effect 单点驱动，catch 内不嵌定时器（不级联不风暴）')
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
