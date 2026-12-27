/**
 * autowonder-modes — 可选 insert 行（ADR-0004 D1 / WI-2026-0065）。
 * 模式管理 + 桥 emit 侧：GET/POST/DELETE /modes 路由与 MODE_CHANGED 总线发布。
 * 关本行 = 桥静默（digital-humans 侧 preset 不受影响，重载由其恢复扫描兜底——ADR-0004 D5）。
 * ticket_init 的 squads 白名单校验读 modes.json 文件本身，不依赖本行，留在主行。默认开。
 */
import { mountRowRoutes } from '../lib/row-mount.js'
import { ROW_SUBS } from '../lib/routes.js'
import { setModeChangeBus, MODE_CHANGED } from '../lib/mode-store.js'

export const name = 'autowonder-modes'
export const inject = ['webServer']

export function apply(ctx) {
  mountRowRoutes(ctx, { prefix: '/autowonder/modes', allow: ROW_SUBS.modes, label: 'autowonder-modes: modes-routes' })
  // WI-2026-0053 的 emit 侧随本行走（D1/D5：关 modes row ⇒ 无事件）。digital-humans 持桥
  // （模式→会话预设）经 ctx.on(MODE_CHANGED) 增量注册/注销；无 bus 时 store 行为逐字节不变。
  const offModeBus = setModeChangeBus((e) => ctx.emit(MODE_CHANGED, e))
  ctx.effect(() => offModeBus(), 'autowonder-modes: mode change bus')
}
