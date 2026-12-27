/**
 * WI-2026-0053 — 模式→会话预设桥：纯函数层（无 ctx / 无 registrations 依赖）。
 *
 * 单一真源 = 工作区 modes.json + 该模式 dispatcher 的 profile；模式预设是
 * f(mode, profile) 的内存投影，不落第三份文件，插件/DSH 重启从两真源重算恢复
 * （有状态接线 syncModePreset/syncModePresetsAll 在 index.js apply 闭包，见 plan T9）。
 * shadow 不走 normalizeProfile（builder 契约不变）；persona 附加一行模式上下文（A-5）。
 *
 * 常量双向锁定（design §6 落点表 + 0037 P-1 教训）：MODE_CHANGED / DEFAULT_MODE_ID 的
 * 定义处 = autowonder-bundle lib/mode-store.js（bundle 目录间 import 不可解析，绝不跨插件
 * import）——本文件字面量复制，两端测试各自锁定同一字符串（test/mode-presets.test.js 与
 * autowonder-bundle test/mode-change-bus.test.js），任一端漂移即红。
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PRESET_PREFIX, presetIdFor, SLUG_RE } from './store.js'
import { buildPresetDefinition } from './preset-builder.js'

/** 模式变更事件名。定义处：autowonder-bundle/lib/mode-store.js（MODE_CHANGED）。 */
export const MODE_CHANGED = 'autowonder/mode-changed'
/** 缺省种子模式 id（0057：仅补种用途，不参与内置判定）。定义处：autowonder-bundle/lib/mode-store.js（DEFAULT_MODE_ID）。 */
export const DEFAULT_MODE_ID = 'it'

/**
 * 模式预设统一 order=10（A-3）：内置预设 1-5 之后、数字人预设 100+ 之前；
 * 同 order 由 DSH list 按 id 字典序稳定排，免序号维护。
 * 注意：buildPresetDefinition 硬编码 order=100+profile.order，buildModePresetDefinition
 * 在此显式覆写为 MODE_PRESET_ORDER——改排序口径只动这一处。
 */
export const MODE_PRESET_ORDER = 10

/** 预设 id：`dh-mode-<modeId>`（MODE_ID_RE⊂SLUG_RE，最长 8+32=40 位；register 仅要求非空）。 */
export function modeShadowId(modeId) {
  return presetIdFor(`mode-${modeId}`)
}

/** builtin 旗标过滤（AC4/AC6）：只认 mode.builtin === true（保留给 DSH 原生，当前无）；id 退出判定（0057，与 mode-store isBuiltin 同构）。 */
export function isBuiltinMode(mode) {
  return !!mode && mode.builtin === true
}

/** 显示名「模式·<模式名>」（A-2）；缺名回退 id。 */
export function modeDisplayName(mode) {
  return `模式·${mode?.name || mode?.id || ''}`
}

function roleList(mode) {
  return Array.isArray(mode?.roles) && mode.roles.length ? mode.roles.join('、') : '无'
}

/** 描述：含 dispatcher 显示名与角色清单（plan T7 断言锚点）。 */
function modeDescription(mode, dispatcherFull) {
  const who = dispatcherFull?.name || mode.dispatcher || ''
  return `${mode.name || mode.id}模式：以「${who}」为调度人格的模式会话入口；可派工角色：${roleList(mode)}。`
}

/** A-5：persona 附加模式上下文一行（自报家门），既有 extraInstructions 保留在前。 */
function modeContextLine(mode, dispatcherFull) {
  const who = dispatcherFull?.name || mode.dispatcher || ''
  return `模式上下文：本会话由工作区模式「${mode.name || mode.id}」创建，你以「${who}」的人格与技能服务该模式；可派工角色：${roleList(mode)}；模式会话≠工单，正式流程走看板或调度员会话。`
}

/**
 * 模式 shadow profile：{...dispatcherFull, id:'mode-<id>', name:显示名, order:10,
 * delegationTargets:mode.roles 原样（A-4，含 dispatcher 自身→映射 dh-<id>，无循环），
 * description、persona.extraInstructions(+一行模式上下文)}。
 * 其余字段（title/capabilities/avatar/instructionFiles/skills…）100% 继承 dispatcherFull。
 */
export function modeShadowProfile(mode, dispatcherFull) {
  const m = mode && typeof mode === 'object' ? mode : {}
  const full = dispatcherFull && typeof dispatcherFull === 'object' ? dispatcherFull : {}
  const roles = Array.isArray(m.roles) ? m.roles : []
  const extra = full.persona?.extraInstructions
  const context = modeContextLine(m, full)
  return {
    ...full,
    id: `mode-${m.id}`,
    name: modeDisplayName(m),
    order: MODE_PRESET_ORDER,
    delegationTargets: roles.slice(),
    description: modeDescription(m, full),
    persona: {
      ...(full.persona || {}),
      extraInstructions: [extra, context].filter(Boolean).join('\n'),
    },
  }
}

/**
 * 桥用最终 preset 定义：builder 产物 + order 覆写为 MODE_PRESET_ORDER。
 * plugins 100% 复用 dispatcher 构建（skills=dispatcher 技能，dir=dispatcher 目录）。
 */
export function buildModePresetDefinition(mode, dispatcherFull) {
  const shadow = modeShadowProfile(mode, dispatcherFull)
  const def = buildPresetDefinition(shadow, dispatcherFull.dir, dispatcherFull.skills)
  return { ...def, order: MODE_PRESET_ORDER }
}

/**
 * 宽松读工作区 modes.json（DR-5 恢复兜底）：parse 失败/缺失/非数组 → []；
 * 剔除非对象与无 id 条目；绝不抛错、绝不写回。builtin 过滤交给桥侧 isBuiltinMode。
 */
export async function readModesLoose(ws) {
  if (typeof ws !== 'string' || !ws) return []
  try {
    const raw = JSON.parse(await readFile(join(ws, 'modes.json'), 'utf8'))
    if (!Array.isArray(raw)) return []
    return raw.filter((m) => m && typeof m === 'object' && typeof m.id === 'string' && m.id)
  } catch {
    return []
  }
}

/** 桥侧 id 合法性守卫：非 slug 的 mode id 会生成非法预设 id，跳过并告警（AC8 降级）。 */
export function isValidModeId(modeId) {
  return typeof modeId === 'string' && SLUG_RE.test(modeId)
}

export { PRESET_PREFIX, presetIdFor }
