/**
 * WI-2026-0128 AC1 — api( 调用点守卫测试：面板 loader 命名约定机检（0126 lessons P-1 候补落地）。
 *
 * 背景：README「数据位置与注意事项」loader 命名约定已成文，但 panel-orchestration 枚举④
 * `const (load\w*) = useCallback` 计数只数约定内命名——fetch* 等约定外命名静默穿透
 * （0100 R-1 M5 实证）。本守卫按三信号（registry/helper/retry）扫面板 loader 类调用点。
 * 突变式 RED 式样（0104 同源）：穿透用合成夹具构造，不改真实 client.js——
 * 夹具带 fetch* 穿透 → 守卫恰红（RED 停点=守卫未实现时该断言红）；移除穿透 → 守卫绿。
 * Run: node --test test/api-call-site-guard.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { guardPanelLoaders } from './helpers/panel-loader-guard.js'

const src = await readFile(join(import.meta.dirname, '..', 'client.js'), 'utf8')

/** 合成夹具：client.js 真实声明形态（共享 helper/注册表/重试钩子/loader）的等比缩影。 */
const mkFixture = (loaderName) => `
  const loadWithRecovery = (fetcher, { setErr, setData }) => Promise.resolve().then(fetcher).then((d) => { setErr(null); setData(d) }).catch((e) => setErr(String(e.message || e)))
  const panelLoaders = new Set()
  const registerPanelLoader = (load) => { panelLoaders.add(load); return () => { panelLoaders.delete(load) } }
  const useLoadRetry = (err, load) => {}
  function Panel() {
    const [data, setData] = useState(null)
    const [err, setErr] = useState(null)
    const ${loaderName} = useCallback(() => loadWithRecovery(() => api('/autowonder/board-all'), { setErr, setData }), [])
    useLoadRetry(err, ${loaderName})
    useEffect(() => registerPanelLoader(${loaderName}), [${loaderName}])
  }
`

test('AC1-守卫①: 真实 client.js 零违规——面板 loader 全集（12）约定内，守卫与枚举④互证', () => {
  assert.deepEqual(guardPanelLoaders(src), [],
    '真实源码面板 loader 类调用点全部 load* 命名（registry/helper/retry 三信号零违规）')
})

test('AC1-守卫② 突变式 RED: 合成夹具 fetch* 穿透恰红——守卫可构造，不改真实源码（0104 式样）', () => {
  const violations = guardPanelLoaders(mkFixture('fetchData'))
  assert.ok(violations.length >= 1,
    'fetch* 穿透必须被守卫红（枚举④计数不数 fetch*——穿透面恰由本守卫封死；RED 停点=守卫未实现恒 []）')
  assert.ok(violations.every((v) => v.name === 'fetchData'), '恰该穿透命中：违规全指向 fetchData，无误伤')
  assert.match(violations[0].signal, /^(registry|helper|retry)$/, '违规带三信号归类其一')
})

test('AC1-守卫③: 移除穿透（同构夹具按约定命名 load*）→ 守卫绿（RED/GREEN 对照面）', () => {
  assert.deepEqual(guardPanelLoaders(mkFixture('load')), [], '同构夹具 load* 命名 → 零违规（GREEN 面）')
})
