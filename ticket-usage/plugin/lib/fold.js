/**
 * Ticket usage folding.
 *
 * Reads DSH persistent session logs (session.v4.jsonl.zstd), sums the
 * provider-reported `usage` on every `assistant/message`, and attributes each
 * sub-agent session to a work item using the `subagent/descriptor` label.
 *
 * Everything here is pure and synchronous-friendly; the Host entry wraps it
 * with caching. Nothing in this file calls a model or writes to the session
 * store.
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'

export const ROLE_ORDER = ['pm', 'dev', 'reviewer', 'qa', 'release', 'direct', 'other']
export const ROLE_LABEL_ZH = {
  pm: '需求',
  dev: '开发',
  reviewer: '评审',
  qa: '测试',
  release: '发布',
  direct: '直跑',
  other: '其他',
}

/** Parse a `WI-2026-0001` or short `WI-0011` token out of a subagent label. */
export function ticketIdFromLabel(label) {
  const text = String(label || '')
  let m = text.match(/\bWI-(\d{4})-(\d{4})\b/)
  if (m) return `WI-${m[1]}-${m[2]}`
  m = text.match(/\bWI-(\d{4})\b/)
  if (m) return null // ambiguous short form needs a year; resolved by caller with the ticket dir
  return null
}

/** Resolve a label against the known ticket directory so `WI-0011` maps to `WI-2026-0011`. */
export function resolveTicketId(label, knownIds) {
  const text = String(label || '')
  let m = text.match(/\bWI-(\d{4})-(\d{4})\b/)
  if (m) {
    const id = `WI-${m[1]}-${m[2]}`
    return knownIds.has(id) ? id : id
  }
  m = text.match(/\bWI-(\d{4})\b/)
  if (m) {
    const suffix = m[1]
    const hit = [...knownIds].find((id) => id.endsWith(`-${suffix}`))
    if (hit) return hit
  }
  return null
}

/** Derive a squad role from the agent preset or the label. */
export function roleOfSession(preset, label) {
  const p = String(preset || '').replace(/^dh-aw-/, '')
  if (['pm', 'dev', 'reviewer', 'qa', 'release', 'dispatcher'].includes(p)) {
    return p === 'dispatcher' ? 'other' : p
  }
  const l = String(label || '').toLowerCase()
  if (/\bpm\b|prd|clarif|需求|澄清/i.test(l)) return 'pm'
  if (/review|评审/i.test(l)) return 'reviewer'
  if (/\bqa\b|testing|验收|测试/i.test(l)) return 'qa'
  if (/release|合并|tag|发布/i.test(l)) return 'release'
  if (/\bdev\b|implement|design|plan|rework|返工|实现|设计/i.test(l)) return 'dev'
  return 'direct'
}

function parseFrontmatter(text) {
  const out = {}
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return out
  for (const line of m[1].split(/\r?\n/)) {
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    let value = line.slice(idx + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

/** Read the frontmatter of every tickets/<id>/TICKET.md for the roster. */
export function readTicketRoster(ticketsDir) {
  const roster = {}
  if (!ticketsDir || !existsSync(ticketsDir)) return roster
  for (const name of readdirSync(ticketsDir)) {
    const file = join(ticketsDir, name, 'TICKET.md')
    if (!existsSync(file)) continue
    if (name.startsWith('_')) continue
    let text
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    const fm = parseFrontmatter(text)
    roster[name] = {
      id: fm.id || name,
      title: fm.title || '',
      status: fm.status || '',
      size: fm.size || '',
      squad: fm.squad || '',
      step: fm.step || '',
      updated: fm.updated || '',
    }
  }
  return roster
}

function decodeLog(file) {
  const buf = readFileSync(file)
  const text = zstdDecompressSync(buf).toString('utf8')
  const events = []
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      events.push(JSON.parse(line))
    } catch {
      // skip malformed line
    }
  }
  return events
}

/** Fold one session log into a compact usage record. Returns null if unreadable. */
export function foldSession(sessionsDir, sessionId) {
  const file = join(sessionsDir, sessionId, 'session.v4.jsonl.zstd')
  if (!existsSync(file)) return null
  let events
  try {
    events = decodeLog(file)
  } catch {
    return null
  }
  const head = events.find((e) => e.type === 'session')
  if (!head) return null
  const descriptor = events.find((e) => e.type === 'subagent/descriptor')
  const title = events.find((e) => e.type === 'session/title')
  let context = null
  let inputTokens = 0
  let outputTokens = 0
  let calls = 0
  let first = Infinity
  let last = 0
  for (const e of events) {
    if (e.type === 'request/context' && e.data) context = e.data
    if (e.type === 'assistant/message' && e.data?.usage) {
      const u = e.data.usage
      inputTokens += Number(u.inputTokens) || 0
      outputTokens += Number(u.outputTokens) || 0
      calls += 1
      if (e.time) {
        first = Math.min(first, e.time)
        last = Math.max(last, e.time)
      }
    }
  }
  return {
    id: head.id || sessionId,
    origin: head.origin || 'root',
    parent: head.parentSession || null,
    preset: head.agentPreset || '',
    label: descriptor?.data?.label || '',
    title: title?.data?.title || '',
    cwd: head.cwd || '',
    createdAt: head.createdAt || null,
    first: first === Infinity ? head.createdAt || null : first,
    last: last || head.createdAt || null,
    model: context ? `${context.provider}/${context.model}` : '',
    inputTokens,
    outputTokens,
    calls,
    mtime: statSync(file).mtimeMs,
  }
}

/**
 * Fold every session under a workspace-scoped sessions dir and attribute.
 *
 * @param {object} opts
 * @param {string} opts.sessionsDir  e.g. ~/.dsh/sessions/--<workspace>--
 * @param {object} opts.roster       from readTicketRoster
 * @param {Map<string, {mtime:number, record:object}>} opts.cache  reuse records whose file mtime is unchanged
 */
export function foldAll({ sessionsDir, roster, cache }) {
  const known = new Set(Object.keys(roster))
  const sessions = []
  if (!sessionsDir || !existsSync(sessionsDir)) return { sessions, scanned: 0 }
  let scanned = 0
  for (const name of readdirSync(sessionsDir)) {
    const file = join(sessionsDir, name, 'session.v4.jsonl.zstd')
    if (!existsSync(file)) continue
    let mtime
    try {
      mtime = statSync(file).mtimeMs
    } catch {
      continue
    }
    const cached = cache.get(name)
    if (cached && cached.mtime === mtime && cached.record) {
      sessions.push(cached.record)
      continue
    }
    const record = foldSession(sessionsDir, name)
    scanned += 1
    if (record) {
      cache.set(name, { mtime, record })
      sessions.push(record)
    }
  }
  return { sessions, scanned }
}

/** Attribute folded sessions to tickets and compute aggregates. */
export function attribute(sessions, roster) {
  const known = new Set(Object.keys(roster))
  const tickets = {}
  for (const id of Object.keys(roster)) {
    tickets[id] = {
      id,
      meta: roster[id],
      runs: [],
      inputTokens: 0,
      outputTokens: 0,
      calls: 0,
      roles: {},
      first: null,
      last: null,
    }
  }
  const dispatcher = []
  const nonTicket = []
  const otherRoots = []

  const bump = (t, s, role) => {
    t.runs.push({ ...s, role })
    t.inputTokens += s.inputTokens
    t.outputTokens += s.outputTokens
    t.calls += s.calls
    const r = (t.roles[role] ||= { runs: 0, inputTokens: 0, outputTokens: 0, calls: 0 })
    r.runs += 1
    r.inputTokens += s.inputTokens
    r.outputTokens += s.outputTokens
    r.calls += s.calls
    t.first = t.first == null ? s.first : Math.min(t.first, s.first)
    t.last = t.last == null ? s.last : Math.max(t.last, s.last)
  }

  for (const s of sessions) {
    if (s.origin === 'root') {
      if (/工单|tickets\//.test(s.title || '') || s.preset === 'dh-aw-dispatcher') dispatcher.push(s)
      else otherRoots.push(s)
      continue
    }
    const id = resolveTicketId(s.label, known)
    const role = roleOfSession(s.preset, s.label)
    if (id && tickets[id]) bump(tickets[id], s, role)
    else nonTicket.push({ ...s, role })
  }

  // daily buckets in local time
  const dayKey = (ms) => {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const days = {}
  const dayOf = (ms) => {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const dayBucket = (ms) => {
    const key = dayOf(ms)
    return (days[key] ||= { date: key, ticketTokens: 0, ticketCalls: 0, dispatcherTokens: 0, otherTokens: 0 })
  }
  for (const t of Object.values(tickets)) {
    for (const r of t.runs) {
      const d = dayBucket(r.first)
      d.ticketTokens += r.inputTokens + r.outputTokens
      d.ticketCalls += r.calls
    }
  }
  for (const s of dispatcher) dayBucket(s.first).dispatcherTokens += s.inputTokens + s.outputTokens
  for (const s of [...nonTicket, ...otherRoots]) dayBucket(s.first).otherTokens += s.inputTokens + s.outputTokens

  const sum = (arr, k) => arr.reduce((a, s) => a + (s[k] || 0), 0)
  const sumTicket = (k) => Object.values(tickets).reduce((a, t) => a + t[k], 0)

  return {
    tickets: Object.values(tickets).sort((a, b) => a.id.localeCompare(b.id)),
    days: Object.values(days).sort((a, b) => a.date.localeCompare(b.date)),
    summary: {
      sessions: sessions.length,
      ticketSessions: Object.values(tickets).reduce((a, t) => a + t.runs.length, 0),
      ticketInputTokens: sumTicket('inputTokens'),
      ticketOutputTokens: sumTicket('outputTokens'),
      ticketCalls: sumTicket('calls'),
      dispatcherSessions: dispatcher.length,
      dispatcherTokens: sum(dispatcher, 'inputTokens') + sum(dispatcher, 'outputTokens'),
      nonTicketSessions: nonTicket.length + otherRoots.length,
      nonTicketTokens: sum(nonTicket, 'inputTokens') + sum(nonTicket, 'outputTokens') + sum(otherRoots, 'inputTokens') + sum(otherRoots, 'outputTokens'),
    },
    runs: {
      dispatcher,
      nonTicket,
      otherRoots,
    },
  }
}

/** Slugify a workspace path the way DSH names its session directory (--<slug>--). */
export function workspaceSlug(workspacePath) {
  return workspacePath.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/** Encode a workspace path the way DSH names its session directory. */
export function workspaceSessionDir(home, workspacePath) {
  return join(home, '.dsh', 'sessions', `--${workspaceSlug(workspacePath)}--`)
}
