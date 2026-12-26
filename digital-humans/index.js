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
    if (!full || !full.enabled) return
    const def = buildPresetDefinition(full, full.dir, full.skills)
    const disposer = await ctx.agentPresets.register(def)
    if (disposed) {
      await disposer()
      return
    }
    registrations.set(id, disposer)
  }

  async function syncAll() {
    const profiles = await listProfiles(dataDir)
    const activeIds = new Set(profiles.filter(p => p.enabled).map(p => p.id))
    for (const id of [...registrations.keys()]) {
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
