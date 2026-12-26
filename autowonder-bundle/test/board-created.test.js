/**
 * WI-2026-0021 V-a — board() rows expose createdAt (ms) for the board sort selector.
 * Parse success → Date.parse ms; unparseable/missing `created` → null (board sinks those
 * tickets last in created sorts, see lib/board-sort.js).
 * Run: node --test test/board-created.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { board } from '../lib/ticket-store.js'

/** Minimal TICKET.md with a chosen `created`; board() only needs frontmatter + dir layout. */
const ticketSrc = (created) =>
  `---\nid: WI-2099-0001\ntitle: t\nstatus: implementing\nstep: implement\n${created ? `created: ${created}\n` : ''}updated: 2026-12-26T10:00:00+08:00\n---\n\n# body\n`

async function wsWithTickets(entries) {
  const ws = await mkdtemp(join(tmpdir(), 'aw-created-'))
  for (const [id, created] of entries) {
    const dir = join(ws, 'tickets', id)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'TICKET.md'), ticketSrc(created))
  }
  return ws
}

test('V-a: board row createdAt = Date.parse(created) ms for a valid frontmatter value', async () => {
  const ws = await wsWithTickets([['WI-2099-0001', '2026-12-26T09:30:00+08:00']])
  try {
    const b = await board(ws)
    assert.equal(b.tickets.length, 1)
    assert.equal(b.tickets[0].createdAt, Date.parse('2026-12-26T09:30:00+08:00'))
    assert.equal(typeof b.tickets[0].createdAt, 'number')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('V-a: unparseable created → createdAt null (row is not an error row)', async () => {
  const ws = await wsWithTickets([['WI-2099-0002', 'not-a-date']])
  try {
    const b = await board(ws)
    assert.equal(b.tickets.length, 1)
    assert.equal(b.tickets[0].createdAt, null)
    assert.equal(b.tickets[0].error, undefined, 'bad created must not turn the row into an error row')
    assert.equal(b.tickets[0].id, 'WI-2099-0002')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('V-a: missing created key → createdAt null', async () => {
  const ws = await wsWithTickets([['WI-2099-0003', '']])
  try {
    const b = await board(ws)
    assert.equal(b.tickets.length, 1)
    assert.equal(b.tickets[0].createdAt, null)
  } finally { await rm(ws, { recursive: true, force: true }) }
})
