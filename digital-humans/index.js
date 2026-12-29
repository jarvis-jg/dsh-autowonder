import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AVATAR_COLORS,
  AVATAR_PRESETS,
  BLUEPRINTS,
  SKILL_WARN_CHARS,
  deleteProfile,
  deleteSkill,
  duplicateProfile,
  ensureSeeded,
  exportBundle,
  getProfile,
  importBundle,
  listProfiles,
  presetIdFor,
  restoreSeed,
  saveProfile,
  saveSkill,
  toggleProfile,
} from './lib/store.js'
import { buildPresetDefinition } from './lib/preset-builder.js'
import {
  MODE_CHANGED,
  modeShadowId,
  isBuiltinMode,
  isValidModeId,
  readModesLoose,
  buildModePresetDefinition,
} from './lib/mode-presets.js'

export const name = 'digital-humans'
export const inject = ['agentPresets', 'webServer', 'tools']

const ROUTE_PREFIX = '/digital-humans'
const MAX_BODY_BYTES = 512 * 1024

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req) {
  const essence = String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase()
  if (essence !== 'application/json') {
    const err = new Error('content-type must be application/json')
    err.status = 415
    throw err
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > MAX_BODY_BYTES) {
      req.resume()
      const err = new Error('request body exceeds 512 KiB limit')
      err.status = 413
      throw err
    }
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks, size).toString('utf8')
  try {
    return JSON.parse(text)
  } catch {
    const err = new Error('invalid JSON body')
    err.status = 400
    throw err
  }
}

export async function apply(ctx, config) {
  const dataDir = typeof config?.dataDir === 'string' && config.dataDir.trim()
    ? config.dataDir.trim()
    : join(homedir(), '.dsh', 'digital-humans')
  const defaultsDir = fileURLToPath(new URL('./defaults', import.meta.url))

  const registrations = new Map()
  let disposed = false
  let queue = Promise.resolve()

  function serialize(task) {
    const next = queue.then(task, task)
    queue = next.catch(() => {})
    return next
  }

  /* ───────────── WI-2026-0053 — 模式→会话预设桥（内存投影，不落第三份文件） ───────────── */

  /** modeId → mode 快照：事件/恢复扫描喂入；dispatcher profile 变更级联时按快照重算（AC5）。 */
  const modePresets = new Map()

  function warn(msg) {
    ctx.logger?.warn?.(`digital-humans: ${msg}`)
  }

  /**
   * 单个模式预设重算：先注销桥 id（agentPresets.register 同 id 抛 Duplicate），再按两真源
   * （modes.json 条目 + dispatcher profile）重算注册。builtin / 停用 / 调度员缺失 → 保持注销
   * 并告警（AC6/AC7/AC8）；Duplicate → 捕获+warn+跳过，先到先得（DR-1）。全程 serialize 调用。
   */
  async function syncModePreset(mode) {
    const modeId = mode?.id
    if (!isValidModeId(modeId)) {
      warn(`模式 id 非法，跳过模式预设：${String(modeId)}`)
      return
    }
    modePresets.set(modeId, mode)
    const presetId = modeShadowId(modeId)
    await unregisterPreset(presetId)
    if (disposed) return
    if (isBuiltinMode(mode)) return // AC6：it / builtin:true 全通道过滤（桥侧保险）
    if (mode.enabled === false) return // AC7：停用 → 保持注销
    let full = null
    try {
      full = await getProfile(dataDir, mode.dispatcher)
    } catch (err) {
      warn(`模式 "${modeId}" 的调度员 "${mode.dispatcher}" 读取失败，跳过模式预设：${String(err?.message ?? err)}`)
      return
    }
    if (!full || !full.enabled) {
      warn(`模式 "${modeId}" 的调度员 "${mode.dispatcher}" 不存在或已停用，跳过模式预设（保存/恢复该数字人后自动跟随）`)
      return
    }
    const def = buildModePresetDefinition(mode, full)
    try {
      const disposer = await ctx.agentPresets.register(def)
      if (disposed) {
        await disposer()
        return
      }
      registrations.set(presetId, disposer) // 桥 id 进 registrations → 卸载清理/孤儿清扫自动覆盖
    } catch (err) {
      // DR-1：预设 id 撞车（数字人 id 恰为 mode-<x> 或跨工作区同名）→ 先到先得，不炸
      warn(`模式预设 "${presetId}" 注册失败（撞车或挂载错误），跳过：${String(err?.message ?? err)}`)
    }
  }

  /** 删除模式 → 注销桥预设（registrations 无则 no-op，幂等）。 */
  async function dropModePreset(modeId) {
    modePresets.delete(modeId)
    if (!isValidModeId(modeId)) return
    await unregisterPreset(modeShadowId(modeId))
  }

  /** dispatcher profile 变更级联（AC5/DR-3）：名下模式按快照重算（悬空 → 注销 + warn）。 */
  async function syncModePresetsOf(dispatcherId) {
    for (const mode of [...modePresets.values()]) {
      if (mode?.dispatcher === dispatcherId) await syncModePreset(mode)
    }
  }

  async function unregisterPreset(id) {
    const dispose = registrations.get(id)
    if (!dispose) return
    registrations.delete(id)
    try {
      await dispose()
    } catch (err) {
      ctx.logger?.warn?.(`digital-humans: failed to unregister ${id}: ${String(err)}`)
    }
  }

  async function syncOne(id) {
    await unregisterPreset(id)
    if (disposed) return
    const full = await getProfile(dataDir, id)
    if (!full || !full.enabled) {
      await syncModePresetsOf(id) // dispatcher 消失/停用 → 名下模式预设一并注销（DR-3 安全方向）
      return
    }
    const def = buildPresetDefinition(full, full.dir, full.skills)
    const disposer = await ctx.agentPresets.register(def)
    if (disposed) {
      await disposer()
      return
    }
    registrations.set(id, disposer)
    await syncModePresetsOf(id) // AC5：profile 保存/停启/技能变更 → 名下模式预设跟随重算
  }

  async function syncAll() {
    const profiles = await listProfiles(dataDir)
    const activeIds = new Set(profiles.filter(p => p.enabled).map(p => p.id))
    // 桥预设以 modeShadowId 为键（dh-mode-<id>），不属 profile 清扫范围——由事件/恢复扫描管理
    const bridgeIds = new Set([...modePresets.keys()].filter(isValidModeId).map(modeShadowId))
    for (const id of [...registrations.keys()]) {
      if (bridgeIds.has(id)) continue
      if (!activeIds.has(id)) await unregisterPreset(id)
    }
    for (const profile of profiles) {
      if (!profile.enabled) continue
      try {
        await syncOne(profile.id)
      } catch (err) {
        ctx.logger?.warn?.(`digital-humans: failed to register ${profile.id}: ${String(err)}`)
      }
    }
  }

  async function presetStatuses() {
    const map = new Map()
    try {
      const roster = await ctx.agentPresets.list()
      for (const row of roster) {
        map.set(row.id, { broken: row.broken || null })
      }
    } catch {
      // Ignore if roster cannot be inspected yet.
    }
    return map
  }

  /** Shared domain operations invoked by both Web UI routes and the Agent tool. */
  const service = {
    async list() {
      const [profiles, statuses] = await Promise.all([listProfiles(dataDir), presetStatuses()])
      return {
        dataDir,
        avatarPresets: AVATAR_PRESETS,
        avatarColors: AVATAR_COLORS,
        skillWarnChars: SKILL_WARN_CHARS,
        blueprints: BLUEPRINTS,
        items: profiles.map(item => ({
          ...item,
          active: registrations.has(item.id),
          broken: statuses.get(item.presetId)?.broken || null,
        })),
      }
    },

    async get(id) {
      const full = await getProfile(dataDir, id)
      if (!full) throw new Error(`未找到数字人：${id}`)
      const statuses = await presetStatuses()
      const { dir: _dir, ...publicItem } = full
      return {
        ...publicItem,
        active: registrations.has(full.id),
        broken: statuses.get(full.presetId)?.broken || null,
      }
    },

    save(input, options = {}) {
      return serialize(async () => {
        const saved = await saveProfile(dataDir, input, options)
        await syncOne(saved.id)
        return await service.get(saved.id)
      })
    },

    toggle(id, enabled) {
      return serialize(async () => {
        const updated = await toggleProfile(dataDir, id, enabled)
        await syncOne(updated.id)
        return await service.get(updated.id)
      })
    },

    duplicate(sourceId, targetId, targetName) {
      return serialize(async () => {
        const created = await duplicateProfile(dataDir, sourceId, targetId, targetName)
        await syncOne(created.id)
        return await service.get(created.id)
      })
    },

    remove(id) {
      return serialize(async () => {
        await unregisterPreset(id)
        const removed = await deleteProfile(dataDir, id)
        await syncModePresetsOf(id) // DR-3：悬空 dispatcher → 名下模式预设注销 + warn，不残留
        return { removed, id, presetId: presetIdFor(id) }
      })
    },

    saveSkill(id, skillInput) {
      return serialize(async () => {
        const updated = await saveSkill(dataDir, id, skillInput)
        await syncOne(updated.id)
        return await service.get(updated.id)
      })
    },

    deleteSkill(id, skillName) {
      return serialize(async () => {
        const removed = await deleteSkill(dataDir, id, skillName)
        await syncOne(id)
        return { removed, profile: await service.get(id) }
      })
    },

    restoreDefault(seedId = 'dental-nurse-supervisor') {
      return serialize(async () => {
        const restored = await restoreSeed(dataDir, defaultsDir, seedId)
        await syncOne(restored.id)
        return await service.get(restored.id)
      })
    },

    exportItem(id) {
      return exportBundle(dataDir, id)
    },

    importItem(payload, options = {}) {
      return serialize(async () => {
        const imported = await importBundle(dataDir, payload, options)
        await syncOne(imported.id)
        return await service.get(imported.id)
      })
    },
  }

  await ensureSeeded(dataDir, defaultsDir)
  await syncAll()

  /* ───────────── WI-2026-0108 — 恢复扫描晚就绪有限重试（AC-1/AC-2） ─────────────
   *
   * 根因（实证）：0.4.0-rc.2 workspaceRegistry 实体缓存在其 [Service.init] 异步填充
   * （dsh-workspace src/index.ts：init L409-439，L437 rebuildEntities 才落缓存；init 前
   * list() 经 requireState 抛 'workspace registry is not started yet'，L1446-1448）。
   * 本插件 apply 与其并发启动：单次扫描时 list() 抛错被裸 catch 吞掉（sawRegistry 已置
   * true，连 DR-2 warn 都不发）→ cwd 兜底（宿主进程目录无 modes.json）→ 零模式 → 两
   * 模式预设静默丢失。官方等待机制比对：loader `await:true` 拦截会推迟整个 apply（12
   * 数字人预设与 web 路由全部延后）且覆盖不了 list() 恒空的登记册态；就绪事件无公开
   * API——故按票面约束择「有限次退避重试」：仅包恢复扫描，不动主装载时序。
   *
   * 语义：每轮 = 枚举（registry 目录 + cwd 兜底，行为不回退）→ 宽松读 modes.json →
   * 既有过滤（builtin/停用/调度员缺失）→ 重算注册。登记册 ready 即终局（不再重试，
   * 即使零模式——此刻扫描结果即最终真值）；missing/empty/error 有限重试，扫完即停；
   * 超限发 AC-2 显式 warn（含枚举到的目录清单），不再静默。单发 setTimeout + unref：
   * 有限次数与上限时长，无常驻定时器，卸载/退出即止。事件桥（MODE_CHANGED）行为不变。
   */
  const MODE_SCAN_RETRY_DEFAULTS = Object.freeze({
    maxAttempts: 6, // 总扫描轮数 = 首轮 + 5 重试
    delaysMs: Object.freeze([200, 400, 800, 1600, 3200]), // 轮间退避，累计等待 ≤ 6.2s
    deadlineMs: 8000, // 上限时长硬顶
  })

  /** 归一化重试参数（config.modeScan 可覆盖，测试传微小值；带安全钳位防配置失控）。 */
  function modeScanRetry(input) {
    const d = MODE_SCAN_RETRY_DEFAULTS
    const clamp = (v, lo, hi) => (Number.isFinite(v) && v >= lo ? Math.min(v, hi) : undefined)
    const maxAttempts = clamp(Number(input?.maxAttempts), 1, 20) ?? d.maxAttempts
    const delaysMs = Array.isArray(input?.delaysMs) && input.delaysMs.length > 0 && input.delaysMs.every((n) => Number.isFinite(n) && n >= 0)
      ? input.delaysMs.slice(0, 32).map((n) => clamp(n, 0, 5000))
      : [...d.delaysMs]
    const deadlineMs = clamp(Number(input?.deadlineMs), 0, 30000) ?? d.deadlineMs
    return { maxAttempts, delaysMs, deadlineMs }
  }

  /**
   * 读一次登记册：'ready'=list() 给出非空工作区表；'empty'=表为空（0.4.0-rc.2 下同样
   * 可能是 init 未完成的面相，AC-1「先空后有」）；'missing'=服务未挂；'error'=list()
   * 抛（init 未完成的实证路径）。任何路径都不抛——判定交给状态，兜底交给 cwd（DR-2）。
   */
  function readWorkspaceRegistryOnce() {
    try {
      const reg = ctx.get('workspaceRegistry')
      if (!reg || typeof reg.list !== 'function') return { state: 'missing', dirs: [] }
      const list = reg.list() || []
      const dirs = []
      for (const w of list) {
        const envId = w?.defaultEnvironmentId
        const main = envId ? reg?.environments?.mainDirectory?.(envId) : undefined
        if (typeof main === 'string' && main) dirs.push(main)
        for (const legacy of [w?.path, w?.directory, w?.cwd]) {
          if (typeof legacy === 'string' && legacy) dirs.push(legacy)
        }
      }
      return { state: list.length ? 'ready' : 'empty', dirs }
    } catch {
      return { state: 'error', dirs: [] }
    }
  }

  /** 每轮枚举目录：registry 目录 + workingDirectory cwd 兜底（DR-2，行为不回退）+ 终极 process.cwd()。 */
  function enumerateWorkspaceDirs(registryDirs) {
    const dirs = registryDirs.filter((d) => typeof d === 'string' && d)
    try {
      const wd = ctx.get('workingDirectory')
      const cwd = wd ? (wd.cwd ?? (typeof wd.current === 'function' ? wd.current() : undefined)) : undefined
      if (typeof cwd === 'string' && cwd) dirs.push(cwd)
    } catch { /* ignore */ }
    if (!dirs.length) dirs.push(process.cwd())
    return [...new Set(dirs)]
  }

  /** 单轮注册：逐目录宽松读 modes.json（损坏 → 跳过，绝不写回）→ 过滤 builtin → 重算。 */
  async function syncModePresetsAll(dirs) {
    for (const dir of dirs) {
      const modes = await readModesLoose(dir)
      for (const mode of modes) {
        if (isBuiltinMode(mode)) continue
        try {
          await syncModePreset(mode)
        } catch (err) {
          warn(`模式 "${mode?.id}" 恢复注册失败，跳过：${String(err?.message ?? err)}`)
        }
      }
    }
  }

  /**
   * 重启/热重载恢复扫描（AC4/DR-2/DR-5 + 0108 AC-1/AC-2）：ctx.get('workspaceRegistry')
   * 枚举工作区（v3 mainDirectory 读法照抄 autowonder routes.js listWorkspaces 先例）+
   * cwd 兜底，晚就绪有限重试见上方 WI-2026-0108 段注释。
   */
  const retry = modeScanRetry(config?.modeScan)
  let scanTimer = null
  const scanStartedAt = Date.now()

  /**
   * 单轮扫描：返回 true=终局（ready / 超限 / 已卸载），false=需再试。轮内全程在调用方
   * serialize 任务里执行，与既有 profile 操作/后续事件 handler 串行，不抢写 registrations。
   */
  async function recoveryScanRound(attempt) {
    if (disposed) return true
    const { state, dirs: registryDirs } = readWorkspaceRegistryOnce()
    const dirs = enumerateWorkspaceDirs(registryDirs)
    await syncModePresetsAll(dirs)
    if (state === 'ready') return true // 登记册就绪：本轮即最终真值，扫完即停
    if (attempt >= retry.maxAttempts || Date.now() - scanStartedAt >= retry.deadlineMs) {
      warn(`模式预设恢复扫描：等待工作区登记册就绪超限（已扫 ${attempt}/${retry.maxAttempts} 次、耗时 ${Date.now() - scanStartedAt}ms，登记册状态：${state}），本次按 cwd 兜底收尾不再重试；已枚举目录：[${dirs.join(' , ')}]`)
      return true
    }
    return false
  }

  /** 派下一轮：单发定时器 + unref（不保活事件循环，卸载/退出即止，禁止常驻）。 */
  function scheduleRecoveryScanRound(attempt) {
    const delay = retry.delaysMs[Math.min(attempt - 1, retry.delaysMs.length - 1)]
    scanTimer = setTimeout(() => {
      scanTimer = null
      if (disposed) return
      serialize(async () => {
        if (await recoveryScanRound(attempt + 1)) return
        scheduleRecoveryScanRound(attempt + 1)
      }).catch(() => {})
    }, delay)
    scanTimer.unref?.()
  }

  // 首轮入 serialize 队列等待落定（登记册 ready 时行为与 0053 完全一致）；未就绪转后台有限重试
  await serialize(async () => {
    if (await recoveryScanRound(1)) return
    scheduleRecoveryScanRound(1)
  })
  ctx.effect(() => () => {
    if (scanTimer) {
      clearTimeout(scanTimer)
      scanTimer = null
    }
  }, 'digital-humans: mode scan retry timer')

  /**
   * 桥事件（autowonder 落盘成功后 emit）：created/updated 带 mode 快照、deleted 带 id。
   * handler 只做增量（重算/注销），全程 serialize；任何异常降级为 warn 不炸（DR-5）。
   */
  const offModeEvents = ctx.on(MODE_CHANGED, (e) => {
    if (!e || typeof e !== 'object' || typeof e.action !== 'string') return
    serialize(async () => {
      try {
        if (e.action === 'deleted') {
          await dropModePreset(typeof e.id === 'string' ? e.id : '')
          return
        }
        const mode = e.mode && typeof e.mode === 'object' && typeof e.mode.id === 'string' ? e.mode : null
        if (!mode) return
        await syncModePreset(mode)
      } catch (err) {
        warn(`mode-changed 事件处理失败：${String(err?.message ?? err)}`)
      }
    })
  })
  ctx.effect(() => offModeEvents, 'digital-humans: mode bridge')

  ctx.effect(() => async () => {
    disposed = true
    const ids = [...registrations.keys()]
    for (const id of ids) {
      await unregisterPreset(id)
    }
  }, 'digital-humans: presets')

  // Authenticated Host HTTP routes for the Digital Human Studio Web UI.
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    auth: 'required',
    path: ROUTE_PREFIX,
    handler: async (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, { error: 'owner access required' })
        return
      }
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const subpath = url.pathname.slice(ROUTE_PREFIX.length) || '/'
      try {
        if (req.method === 'GET' && subpath === '/list') {
          sendJson(res, 200, await service.list())
          return
        }
        if (req.method === 'GET' && subpath === '/item') {
          const id = url.searchParams.get('id') || ''
          sendJson(res, 200, await service.get(id))
          return
        }
        if (req.method === 'GET' && subpath === '/export') {
          const id = url.searchParams.get('id') || ''
          sendJson(res, 200, await service.exportItem(id))
          return
        }
        if (req.method === 'POST' && subpath === '/save') {
          const body = await readJsonBody(req)
          const profile = body.profile && typeof body.profile === 'object' ? body.profile : body
          const item = await service.save(profile, { createOnly: body.createOnly === true })
          sendJson(res, 200, { item })
          return
        }
        if (req.method === 'POST' && subpath === '/toggle') {
          const body = await readJsonBody(req)
          const item = await service.toggle(body.id, body.enabled)
          sendJson(res, 200, { item })
          return
        }
        if (req.method === 'POST' && subpath === '/duplicate') {
          const body = await readJsonBody(req)
          const item = await service.duplicate(body.sourceId, body.targetId, body.targetName)
          sendJson(res, 200, { item })
          return
        }
        if (req.method === 'POST' && subpath === '/delete') {
          const body = await readJsonBody(req)
          const result = await service.remove(body.id)
          sendJson(res, 200, result)
          return
        }
        if (req.method === 'POST' && subpath === '/skill/save') {
          const body = await readJsonBody(req)
          const item = await service.saveSkill(body.id, body.skill)
          sendJson(res, 200, { item })
          return
        }
        if (req.method === 'POST' && subpath === '/skill/delete') {
          const body = await readJsonBody(req)
          const result = await service.deleteSkill(body.id, body.skillName)
          sendJson(res, 200, result)
          return
        }
        if (req.method === 'POST' && subpath === '/restore-default') {
          const body = await readJsonBody(req)
          const item = await service.restoreDefault(body.seedId || 'dental-nurse-supervisor')
          sendJson(res, 200, { item })
          return
        }
        if (req.method === 'POST' && subpath === '/import') {
          const body = await readJsonBody(req)
          const item = await service.importItem(body.bundle, {
            overrideId: body.overrideId,
            overwrite: body.overwrite === true,
          })
          sendJson(res, 200, { item })
          return
        }
        sendJson(res, 404, { error: `Unknown digital-humans route: ${req.method} ${subpath}` })
      } catch (err) {
        const status = Number.isInteger(err?.status) ? err.status : 400
        sendJson(res, status, { error: err instanceof Error ? err.message : String(err) })
      }
    },
  }), 'digital-humans: http routes')

  // Shared Agent Tool exposing the exact same Host service operations (minus destructive delete).
  ctx.effect(() => ctx.tools.register({
    name: 'manage_digital_humans',
    description: 'List, inspect, create, update, toggle, duplicate, or edit skills for reusable Digital Humans registered as DSH Agent Presets. Changes persist under ~/.dsh/digital-humans and apply immediately to new sessions.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'get', 'save', 'toggle', 'duplicate', 'save_skill', 'delete_skill', 'restore_default'],
          description: 'Operation to perform on the digital-humans studio.',
        },
        id: {
          type: 'string',
          description: 'Kebab-case digital human id (e.g. dental-nurse-supervisor). Required for get, toggle, save_skill, delete_skill.',
        },
        enabled: {
          type: 'boolean',
          description: 'Target enabled state when action is toggle.',
        },
        createOnly: {
          type: 'boolean',
          description: 'When action is save, reject if id already exists.',
        },
        profile: {
          type: 'object',
          description: 'Digital human profile object for action save (id, name, title, description, enabled, order, avatar, persona, capabilities, instructionFiles, delegationTargets, starterPrompts).',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
            title: { type: 'string' },
            description: { type: 'string' },
            enabled: { type: 'boolean' },
            order: { type: 'number' },
            avatar: {
              type: 'object',
              properties: {
                preset: { type: 'string', enum: AVATAR_PRESETS },
                color: { type: 'string' },
                badge: { type: 'string' },
              },
            },
            persona: {
              type: 'object',
              properties: {
                role: { type: 'string' },
                responsibilities: { type: 'string' },
                style: { type: 'string' },
                guardrails: { type: 'string' },
                extraInstructions: { type: 'string' },
              },
            },
            capabilities: {
              type: 'object',
              properties: {
                office: { type: 'boolean' },
                webSearch: { type: 'boolean' },
                schedule: { type: 'boolean' },
                delegation: { type: 'boolean' },
                planning: { type: 'boolean' },
              },
            },
            instructionFiles: { type: 'array', items: { type: 'string' } },
            delegationTargets: {
              type: 'array',
              items: { type: 'string' },
              description: 'Digital-human ids (dh- prefix optional) this dispatcher may hand work to via the subagent tool\'s agent_preset. Empty hides preset selection. Cannot include the digital human itself.',
            },
            starterPrompts: { type: 'array', items: { type: 'string' } },
          },
        },
        sourceId: {
          type: 'string',
          description: 'Existing digital human id to clone when action is duplicate.',
        },
        targetId: {
          type: 'string',
          description: 'New kebab-case id when action is duplicate.',
        },
        targetName: {
          type: 'string',
          description: 'Display name for the cloned digital human when action is duplicate.',
        },
        skill: {
          type: 'object',
          description: 'Skill payload when action is save_skill (name, description, body, optional references).',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            body: { type: 'string' },
            references: {
              type: 'array',
              description: 'Optional on-demand Markdown reference files stored under skills/<name>/references/.',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: 'Filename ending in .md, e.g. rules-template.md.' },
                  content: { type: 'string', description: 'Markdown content of the reference file.' },
                },
                required: ['name', 'content'],
              },
            },
          },
        },
        skillName: {
          type: 'string',
          description: 'Kebab-case skill name to delete when action is delete_skill.',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        description: 'Structured digital-human operation result.',
      },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    isConcurrencySafe(args) {
      return args?.action === 'list' || args?.action === 'get'
    },
    async execute(args) {
      const action = args?.action
      switch (action) {
        case 'list':
          return await service.list()
        case 'get':
          return await service.get(args.id)
        case 'save':
          return await service.save(args.profile, { createOnly: args.createOnly === true })
        case 'toggle':
          return await service.toggle(args.id, args.enabled)
        case 'duplicate':
          return await service.duplicate(args.sourceId, args.targetId, args.targetName)
        case 'save_skill':
          return await service.saveSkill(args.id, args.skill)
        case 'delete_skill':
          return await service.deleteSkill(args.id, args.skillName)
        case 'restore_default':
          return await service.restoreDefault(args.id || 'dental-nurse-supervisor')
        default:
          throw new Error(`Unsupported action: ${String(action)}`)
      }
    },
  }), 'digital-humans: tool')
}
