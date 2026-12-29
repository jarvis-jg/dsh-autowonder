/**
 * WI-2026-0104 — SettingsPage board-all 裸 api() 升级共享编排（client.js 结构断言；
 * node --test 无 React 运行时，0099/0100 断言式样）：
 * AC1 同源源 loadBoard 三件套全挂——loadWithRecovery（三语义单点真源）+ useLoadRetry
 *     （boardErr 值驱动 2s 单次重试，不级联不风暴）+ registerPanelLoader（入册共享编排）。
 * AC1+ ws 同源提取去重——applyBoard 仅在 groups[0].workspace 变化拍显式带参重拉 config
 *     （0074 首拉宽容降级 + 到位重拉自愈语义保留；重试/轮询拍不冗余请求）。
 * AC2 SettingsPage 内裸 api() 消除——白名单（helper 包裹的数据加载 + loadRows 静默降级
 *     契约）之外零残留；POST 变更类（saveConc/setSort）显式契约不属清扫对象。
 * AC3 渲染降级——boardBanner 细条不遮数据（0099 aw-state-banner 式样复用，零新增 CSS）；
 *     全错误态仍仅 cfgErr && !cfg（0100 锁定式样）；重试按钮/工具栏刷新双 loader 触发。
 * AC4 版本锚点三处（package.json / rows.test.js / cordis.patch.yml 主行注释）。
 * AC5 与 0099/0100 式样一致——boardBanner/staleBanner/loadBoard 形态对照 grep。
 * 渲染层正确性（人眼：细条位置/不遮数据/全错误态按钮）显式交接 QA。
 * Run: node --test test/settings-board-recovery.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')

/** 同级组件切片（panel-orchestration.test.js 同款）：`function Name(` 起，到下一个 4 缩进级组件声明/分节注释为止。 */
const componentSrc = (name) => {
  const start = src.indexOf(`function ${name}(`)
  assert.ok(start > 0, `组件 ${name} 在 client.js 中存在`)
  const rest = src.slice(start)
  const m = rest.slice(1).match(/\n    function |\n    \/\* ─/)
  return m ? rest.slice(0, m.index + 1) : rest
}

const settingsSrc = componentSrc('SettingsPage')

test('AC1: board-all 同源源升级共享编排——loadBoard 三件套全挂（helper+重试+入册）', () => {
  assert.match(settingsSrc,
    /const loadBoard = useCallback\(\(\) => loadWithRecovery\(\(\) => api\('\/autowonder\/board-all'\), \{ setErr: setBoardErr, setData: applyBoard \}\), \[applyBoard\]\)/,
    'loadBoard 经共享 helper（三语义单点真源；不再裸 api().then/.catch 手写漂移）')
  assert.match(settingsSrc, /useLoadRetry\(boardErr, loadBoard\)/,
    '失败后 useLoadRetry 2s 单次重试（boardErr 值驱动；同一错误串 deps 不变不重跑=不级联不风暴）')
  assert.match(settingsSrc, /useEffect\(\(\) => registerPanelLoader\(loadBoard\), \[loadBoard\]\)/,
    'loadBoard 注册进共享编排（与 loadConfig/loadRows 同册，卸载即注销）')
  assert.match(settingsSrc, /const \[boardErr, setBoardErr\] = useState\(null\)/, 'board loader 独立 err 态')
  assert.match(settingsSrc, /const \[boardAll, setBoardAll\] = useState\(null\)/, 'board loader 独立 data 态（降级不遮载体）')
})

test('AC1+: ws 同源提取去重——applyBoard 仅变化拍带参重拉 config（0074 语义保留）', () => {
  const m = settingsSrc.match(/const applyBoard = useCallback\(\(d\) => \{[\s\S]*?\}, \[loadConfig\]\)/)
  assert.ok(m, 'applyBoard 提取器在场（setData 侧车：写 boardAll + 提取 groups[0].workspace）')
  assert.match(m[0], /d\?\.groups\?\.\[0\]\?\.workspace/, '同源口径不变：board-all groups[0].workspace（0074 守卫）')
  assert.match(m[0], /if \(ws && wsRef\.current !== ws\)/, 'wsRef 去重守卫：重试/轮询拍不冗余重拉 config')
  assert.match(m[0], /wsRef\.current = ws; setWsSrc\(ws\); loadConfig\(\)/, '变化拍：ref+state 双写+显式带参重拉（0074 到位重拉自愈）')
  assert.match(settingsSrc, /useEffect\(\(\) => \{ loadConfig\(\); loadRows\(\); loadBoard\(\) \}, \[loadConfig, loadRows, loadBoard\]\)/,
    '挂载拍三 loader 直调（SettingsPage 无 SSE 编排拍；入册为跨面板一致性）')
})

test('AC2: SettingsPage 内裸 api() 消除——白名单（helper 包裹+loadRows 静默契约）之外零残留', () => {
  // 白名单①：loadWithRecovery 包裹的数据加载（loadConfig/loadBoard）——helper 单点保证三语义。
  const stripped = settingsSrc
    .replace(/loadWithRecovery\(\s*\(\) => api\([\s\S]*?\), \{ setErr: \w+, setData: \w+ \}\)/g, '')
    // 白名单②：loadRows 静默降级契约（0100 锁定保留：失败→null 不设 err，页签开关不渲染）。
    .replace(/const loadRows = useCallback\(\(\) => api\('\/autowonder\/rows'\)[\s\S]*?\.catch\(\(\) => setRows\(null\)\), \[\]\)/, '')
  const bare = [...stripped.matchAll(/\bapi\(/g)]
  assert.equal(bare.length, 0,
    `SettingsPage 组件内白名单外零 api() 残留（病灶：board-all 裸调 .catch(() => {}) 无重试无恢复——热重载/瞬断窗口失败即工作区失源、项目/模式面板空显），实得 ${bare.length}`)
  // POST 变更类显式契约不属数据加载清扫对象——workspace 键由 autowonder-config.test.js 0074 守卫锁定。
  assert.match(settingsSrc, /post\('\/autowonder\/config', \{ workspace, concurrency: concParsed \}\)/, 'saveConc POST 契约不变')
  assert.match(settingsSrc, /post\('\/autowonder\/config', \{ workspace, sort: \{ dim, dir \} \}\)/, 'setSort POST 契约不变')
})

test('AC3: 渲染降级——boardBanner 细条不遮数据；全错误态仍 cfgErr&&!cfg；重试/刷新双 loader 触发', () => {
  assert.match(settingsSrc,
    /const boardBanner = boardErr && \(boardAll \|\| cfg\) \? h\('div', \{ className: 'aw-state-banner', role: 'status' \}/,
    'board 同源源失败且页面已有数据（boardAll 或 cfg）→ 顶部细提示条不遮数据（0099 aw-state-banner 同款，零新增 CSS）')
  assert.match(settingsSrc, /else if \(cfgErr && !cfg\) body =/, '全错误态仅当 config 尚无任何数据（0100 锁定式样不动）')
  assert.match(settingsSrc, /onClick: \(\) => \{ loadConfig\(\); loadBoard\(\) \} \}, t\('page\.retry'\)\)/,
    '全错误态重试按钮同时触发两 loader（board 失败不再只靠 2s 自动重试）')
  assert.match(settingsSrc, /onClick: \(\) => \{ loadConfig\(\); loadBoard\(\) \} \}, t\('page\.refresh'\)\)/,
    '工具栏刷新同时触发两 loader')
  assert.match(settingsSrc, /staleBanner,\s*\n\s*boardBanner,\s*\n[\s\S]*?settings\.staleOld[\s\S]*?\n\s*body,/,
    'boardBanner 插在 staleBanner 之后、body 之前（降级细条不遮数据位；0110 在 boardBanner 与 body 之间插入旧配置 stale 警示条，同样不遮数据位）')
})
