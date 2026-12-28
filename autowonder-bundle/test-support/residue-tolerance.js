/**
 * WI-2026-0090 (0089 R-3) — ticket.test.js 的 residue「兄弟互踩」容忍判据抽出为可测函数。
 *
 * 判据与 ticket.test.js 原内联版同款（0089 DEF-1）：residue 红 ∧ worktrees=1 ∧ tmp 段非空
 * → 复扫窗口（6×500ms）逐拍与全局重扫取交集，交集空（条目全消失/持续更迭）= 兄弟瞬时互踩
 * → 容忍；交集非空（每拍都在的稳定核）= 真残留 → 不容忍保持红。rescan 注入（调用方传
 * readdir(tmpdir()) 的同口径过滤），便于单元级模拟「进程泄漏 ∩ tmp 瞬时互踩」场景。
 * 产品侧 lib/verifier.js residue 语义零改动（真残留/进程泄漏仍是硬检查）。
 */
export const segOf = (name, d) => (String(d).match(new RegExp(`${name}=([^；]*)`)) || [])[1] || ''

/** 返回 true = 该次 residue 红可容忍（兄弟互踩）；false = 保持红（真残留/前置不满足/检查本身绿）。 */
export async function residueTolerable(residue, rescan) {
  if (!residue || residue.pass !== false) return false
  if (segOf('worktrees', residue.detail) !== '1') return false
  // 0089 R-3 前置：进程段非空 = 进程泄漏嫌疑（pgrep 真跑实报）→ 不容忍、保持红——
  // 防「进程泄漏 ∩ 同刻 tmp 瞬时互踩」双小概率合取下，交集空把进程红连带放行。
  if (segOf('server 进程', residue.detail) !== '无') return false
  const tmpSeg = segOf('tmp', residue.detail)
  if (!tmpSeg || tmpSeg === '无') return false
  let stable = new Set(tmpSeg.split(',').filter(Boolean))
  for (let i = 0; i < 6 && stable.size; i++) {
    await new Promise((res) => setTimeout(res, 500))
    const now = await rescan()
    stable = new Set([...stable].filter((x) => now.includes(x)))
  }
  return !stable.size
}
