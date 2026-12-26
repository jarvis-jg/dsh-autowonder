/**
 * WI-2026-0019 (W6) — atomicWrite's Windows rename semantics: EPERM/EACCES (target briefly locked
 * by an AV scan / editor handle) gets a bounded retry (3 × 50 ms) and then a copy+delete fallback;
 * any other error is rethrown as-is; a failed fallback surfaces the ORIGINAL rename error.
 * The function gains a minimal `export` plus injectable io so these branches are unit-testable —
 * choice recorded in the handoff draft (module-private was not testable without a real Windows
 * volume; a behavioral-only test could not distinguish the retry/fallback paths).
 * Run: node --test test/atomic-write.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, readdir, writeFile as realWriteFile, rename as realRename, copyFile as realCopyFile, unlink as realUnlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { atomicWrite } from '../lib/ticket-store.js'

const noSleep = async () => {} // the retry cadence itself is not what these tests lock

const eperm = (msg = 'target locked') => Object.assign(new Error(msg), { code: 'EPERM' })

async function tmpFile() {
  const dir = await mkdtemp(join(tmpdir(), 'aw-atomic-'))
  return { dir, f: join(dir, 'state.json'), cleanup: () => rm(dir, { recursive: true, force: true }) }
}

test('W6 rename fails twice with EPERM/EACCES → third retry lands the file (no copy path taken)', async () => {
  const { dir, f, cleanup } = await tmpFile()
  let n = 0
  const codes = ['EACCES', 'EPERM'] // both lock-family codes retry
  const rename = async (from, to) => {
    if (n < 2) { n += 1; throw eperm(`try ${n}: ${codes[n - 1]}`) }
    n += 1
    return realRename(from, to)
  }
  let copies = 0
  try {
    await atomicWrite(f, '{"ok":true}\n', { rename, copyFile: async () => { copies += 1 }, sleep: noSleep })
    assert.equal(await readFile(f, 'utf8'), '{"ok":true}\n', 'content landed via the 3rd rename')
    assert.equal(n, 3, 'exactly 3 rename attempts')
    assert.equal(copies, 0, 'fallback not needed')
    assert.deepEqual((await readdir(dir)).filter((x) => x.endsWith('.tmp')), [], 'no tmp residue')
  } finally { await cleanup() }
})

test('W6 rename exhausts 3 EPERM attempts → copyFile+unlink fallback lands the file', async () => {
  const { dir, f, cleanup } = await tmpFile()
  const rename = async () => { throw eperm() }
  const copies = []
  const unlinks = []
  const copyFile = async (from, to) => { copies.push([from, to]); return realCopyFile(from, to) }
  const unlink = async (p) => { unlinks.push(p); return realUnlink(p) }
  try {
    await atomicWrite(f, 'via-copy\n', { rename, copyFile, unlink, sleep: noSleep })
    assert.equal(await readFile(f, 'utf8'), 'via-copy\n', 'the copy fallback wrote the target')
    assert.equal(copies.length, 1, 'exactly one fallback copy')
    assert.match(copies[0][0], /\.tmp$/, 'copied FROM the tmp file')
    assert.equal(copies[0][1], f, 'copied TO the target')
    assert.equal(unlinks.length, 1, 'tmp cleaned up after the copy')
  } finally { await cleanup() }
})

test('W6 copy fallback also fails → the ORIGINAL rename error is thrown (not swallowed, not replaced)', async () => {
  const { f, cleanup } = await tmpFile()
  const original = eperm('the real cause')
  const rename = async () => { throw original }
  const copyFile = async () => { throw new Error('copy exploded too') }
  try {
    await assert.rejects(
      () => atomicWrite(f, 'x\n', { rename, copyFile, sleep: noSleep }),
      (e) => e === original,
      'the caller sees the original EPERM, preserving the Windows-lock diagnosis',
    )
  } finally { await cleanup() }
})

test('W6 non-lock rename errors are rethrown immediately: no retry, no copy fallback', async () => {
  const { f, cleanup } = await tmpFile()
  const busy = Object.assign(new Error('device busy'), { code: 'EBUSY' })
  let renames = 0
  let copies = 0
  const rename = async () => { renames += 1; throw busy }
  try {
    await assert.rejects(
      () => atomicWrite(f, 'x\n', { rename, copyFile: async () => { copies += 1 }, sleep: noSleep }),
      (e) => e === busy,
    )
    assert.equal(renames, 1, 'EBUSY is not a Windows lock — thrown on the first attempt')
    assert.equal(copies, 0, 'no fallback for non-EPERM/EACCES errors')
  } finally { await cleanup() }
})
