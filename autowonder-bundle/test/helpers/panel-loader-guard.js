/**
 * WI-2026-0128 — api( 调用点守卫（面板 loader 命名约定机检，AC1）。
 *
 * 约定源：digital-humans/README.md「数据位置与注意事项」——面板 loader 必须 load* 命名，
 * 枚举护栏（panel-orchestration ④ `const (load\w*) = useCallback` 计数）依赖此约定；
 * fetch* 等约定外命名不在计数集合里 → 静默穿透（0100 R-1 M5 实证，0126 lessons P-1 候补）。
 *
 * 守卫口径=「面板 loader 类调用点」三信号（约定只约束面板 loader；best-effort effect、
 * DELETE 动作类裸 api( 不在范围）：
 *   ① registry —— registerPanelLoader(X)：X 必须 load* 命名且指向 const X = useCallback 声明；
 *   ② helper   —— loadWithRecovery( 包裹的 api( 调用点必须落在最近一个 const load\w* = useCallback 声明体内；
 *   ③ retry    —— useLoadRetry(errState, X)：X 必须 load* 命名。
 * 结构断言启发式与 panel-orchestration componentSrc 同款：向前最近 useCallback 声明即宿主
 * （loadWithRecovery( 调用点索引单调递增，宿主游标随之单调前进）。
 *
 * @param {string} src client.js 形态源码文本（真实源码或合成夹具）
 * @returns {Array<{signal: string, name: string|null, why: string}>} 违规清单（空=守卫绿）
 */
const LOAD_NAME = /^load\w*$/

export function guardPanelLoaders(src) {
  const violations = []
  // ① registry：注册表引用必须指向 load* 命名的 useCallback loader（fetchData 入册即红）
  for (const m of src.matchAll(/registerPanelLoader\((\w+)\)/g)) {
    const name = m[1]
    if (!LOAD_NAME.test(name)) {
      violations.push({ signal: 'registry', name, why: `registerPanelLoader(${name})：面板 loader 必须 load* 命名（README loader 命名约定；枚举④计数不数约定外命名）` })
    } else if (!src.includes(`const ${name} = useCallback`)) {
      violations.push({ signal: 'registry', name, why: `registerPanelLoader(${name}) 引用的 loader 缺 const ${name} = useCallback 声明` })
    }
  }
  // ② helper：loadWithRecovery( 包裹的 api( 调用点宿主声明必须 load* 命名
  const decls = [...src.matchAll(/const (\w+) = useCallback/g)]
  let d = 0
  let host = null
  for (const m of src.matchAll(/loadWithRecovery\(/g)) {
    while (d < decls.length && decls[d].index < m.index) { host = decls[d]; d += 1 }
    if (!host || !LOAD_NAME.test(host[1])) {
      const name = host ? host[1] : null
      violations.push({ signal: 'helper', name, why: `loadWithRecovery 包裹的 api( 调用点@${m.index} 宿主声明${name ? ` ${name} 非约定内（必须 load*）` : '缺失（未落在 useCallback loader 体内）'}` })
    }
  }
  // ③ retry：重试钩子第二参必须 load* 命名（半接入形态同样红）
  for (const m of src.matchAll(/useLoadRetry\(\w+,\s*(\w+)\)/g)) {
    const name = m[1]
    if (!LOAD_NAME.test(name)) {
      violations.push({ signal: 'retry', name, why: `useLoadRetry 第二参 ${name}：重试钩子只接 load* 命名的面板 loader` })
    }
  }
  return violations
}
