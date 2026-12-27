/**
 * Self-reload: watch this bundle's own source files and, on change, nudge the
 * profile into a recomposition so the new code is imported.
 *
 * DSH's HMR recomposes only when the *profile's* patch files change (profile
 * patch, home patch, overlays) — not a bundle's own cordis.patch.yml — and its
 * recomposition then detects changed files inside linked packages by
 * inode:size:mtime. So the one legitimate trigger is appending a timestamped
 * comment to the profile patch: it is a real content change to a file HMR
 * already watches, and the recomposition it causes is HMR's own mechanism.
 *
 * Disabled with AUTOWONDER_NO_SELF_RELOAD=1.
 */
import { watch, statSync, existsSync, appendFileSync, readFileSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const WATCHED = ['lib', 'rows', 'index.js'] // WI-2026-0065: rows/ 可选行入口同属宿主半边源码
/** Browser-side code: syntax-checked on change but never triggers a Host recomposition (needs a page reload). */
const CLIENT = 'client.js'
/** Must exceed HMR's chokidar awaitWriteFinish window (2 s) so the bump is its own event batch. */
const DEBOUNCE_MS = 2600
const MARKER = '# autowonder self-reload'

export function startSelfReload(ctx, { log } = {}) {
  const diag = (msg) => {
    log?.info?.(`autowonder: ${msg}`)
    try { appendFileSync(join(tmpdir(), 'autowonder-selfreload.log'), `${new Date().toISOString()} ${msg}\n`) } catch { /* diagnostics only */ }
  }
  if (process.env.AUTOWONDER_NO_SELF_RELOAD) { diag('self-reload disabled by env'); return () => {} }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  // The Host process does not carry DSH_PROFILE_DIR (only shell calls do); read the live profile context instead.
  const profile = ctx?.get?.('profileContext')
  const profileDir = profile?.dir || process.env.DSH_PROFILE_DIR
  if (!profileDir || !existsSync(profileDir)) {
    diag(`self-reload disabled: profile dir unavailable (profileContext=${profile ? 'ok' : 'none'}, env=${process.env.DSH_PROFILE_DIR ?? 'unset'})`)
    return () => {}
  }
  const patch = join(profileDir, 'cordis.patch.yml')
  let timer = null
  let closing = false

  const bump = async () => {
    timer = null
    if (closing) return
    try {
      const stamp = new Date().toISOString()
      const before = await readFile(patch, 'utf8')
      const kept = before.split('\n').filter((l) => !l.startsWith(MARKER)).join('\n').replace(/\s+$/, '')
      await writeFile(patch, `${kept}\n${MARKER} ${stamp}\n`, 'utf8')
      log?.info?.(`autowonder: source changed; recomposing (${stamp})`)
    } catch (err) {
      diag(`bump failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const schedule = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(bump, DEBOUNCE_MS)
    timer.unref?.()
  }

  const watchers = []
  for (const rel of WATCHED) {
    const target = join(root, rel)
    try {
      if (!statSync(target)) continue
      const w = watch(target, { persistent: false }, schedule)
      w.on('error', (e) => diag(`watcher error ${rel}: ${e}`))
      watchers.push(w)
    } catch (e) { diag(`watch ${rel} failed: ${e}`) }
  }
  // client.js: syntax check only (catches the class of bug behind WI-0007 P-1 before a page reload ships it).
  let clientTimer = null
  try {
    const clientPath = join(root, CLIENT)
    if (statSync(clientPath)) {
      const checkClient = () => {
        clientTimer = null
        try {
          const src = readFileSync(clientPath, 'utf8')
          // Wrap in a function so top-level `return` inside the module factory is legal; only syntax is judged.
          new Function('window', src)
          diag('client.js syntax OK')
        } catch (e) { diag(`client.js SYNTAX ERROR: ${e instanceof Error ? e.message : String(e)}`) }
      }
      const wc = watch(clientPath, { persistent: false }, () => {
        if (clientTimer) clearTimeout(clientTimer)
        clientTimer = setTimeout(checkClient, 600)
        clientTimer.unref?.()
      })
      wc.on('error', (e) => diag(`watcher error ${CLIENT}: ${e}`))
      watchers.push(wc)
      checkClient()
    }
  } catch (e) { diag(`watch ${CLIENT} failed: ${e}`) }
  diag(`v3 watching [${WATCHED.join(', ')}] at ${root} → ${patch}`)

  return () => {
    diag('disposing')
    closing = true
    if (timer) clearTimeout(timer)
    for (const w of watchers) w.close()
  }
}

// reload
