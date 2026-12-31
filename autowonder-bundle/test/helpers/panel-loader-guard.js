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
 * 结构断言启发式与 panel-orchestration componentSrc 同款：向前最近 useCallback 声明即宿主。
 *
 * @param {string} src client.js 形态源码文本（真实源码或合成夹具）
 * @returns {Array<{signal: string, name: string|null, why: string}>} 违规清单（空=守卫绿）
 */
export function guardPanelLoaders(src) {
  return [] // RED 停点：守卫未实现，恒返 []——突变式 RED 由合成夹具 fetch* 穿透恰红（GREEN 提交落实现）
}
