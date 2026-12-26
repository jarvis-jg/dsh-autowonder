/**
 * Independent verification of role evidence. Every check returns {check, pass, detail}
 * so the dispatcher can show "what was proven" instead of trusting a summary.
 * All git/process work runs with a bounded timeout and cleans up its own worktree.
 */
import { execFile } from 'node:child_process'
import { mkdtemp, rm, readFile, access } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'

const TIMEOUT = 180_000

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: TIMEOUT, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, CI: '1' } }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}
const head = (s, n = 400) => (s.length > n ? s.slice(0, n) + '…' : s)
const sha = (s) => (String(s || '').match(/\b[0-9a-f]{40}\b/) || [])[0]

/** Extract a scalar field from a markdown bullet list ("- **head_commit**：`abc…`" / "- head_commit: abc…"). */
function fieldFromMarkdown(text, name) {
  const re = new RegExp(`^[-*]\\s*\\*{0,2}${name}\\*{0,2}\\s*[:：]\\s*\`?([0-9a-f]{7,40})\`?`, 'im')
  return (text.match(re) || [])[1]
}

/**
 * Which checks belong to a pipeline step.
 *  - design+plan / implement / reviewing / testing → code-level: head_match, red_replay, tests_green, residue
 *  - releasing / close → artifact-level: artifact_gate, tag_points (when a tag is named), residue
 *  - intake / blocked / unknown → everything except tag_points (nothing to gate on yet)
 * `red_replay` only when a RED sha is present is decided inside verify (it skips itself); here it is
 * always included for code steps because the evidence is read later.
 */
export function pickChecks(step, { hasTag } = {}) {
  const CODE = ['head_match', 'red_replay', 'tests_green', 'residue']
  const ARTIFACT = ['artifact_gate', ...(hasTag ? ['tag_points'] : []), 'residue']
  const s = String(step || '')
  if (['design+plan', 'implement', 'reviewing', 'testing', 'planning', 'implementing'].includes(s)) return { checks: CODE, reason: `step=${s} → 代码级检查` }
  if (['releasing', 'close', 'done'].includes(s)) return { checks: ARTIFACT, reason: `step=${s} → 产物级检查${hasTag ? '（含 tag）' : ''}` }
  return { checks: ['head_match', 'red_replay', 'tests_green', 'artifact_gate', 'residue'], reason: `step=${s || 'unknown'} → 全部适用检查` }
}

function tsOf() { return new Date().toISOString().replace(/[:+]/g, '-') }

export async function verify(ws, args) {
  const dir = join(ws, 'tickets', args.id)
  const ev = (f) => join(dir, 'evidence', f)
  const read = async (f) => (existsSync(ev(f)) ? readFile(ev(f), 'utf8') : '')
  const t = await readTicketLite(dir)
  const repo = t?.fm.repo
  const branch = args.branch_override || t?.fm.branch || `wi/${args.id}`
  const main = args.main || 'main'
  const testCmd = args.test_cmd || 'npm test'
  // Checks to run: explicit `checks`, or auto-selected by the ticket's current step (ROADMAP 6.2)
  // so the dispatcher need not remember which group belongs to which step.
  const step = args.step_override || t?.fm.step
  const hasTag = !!args.tag
  const auto = pickChecks(step, { hasRed: !!args.has_red, hasTag })
  const explicit = Array.isArray(args.checks) && args.checks.length > 0
  const wanted = new Set(explicit ? args.checks : auto.checks)
  const on = (c) => wanted.has(c)
  const results = []

  if (!repo || !existsSync(repo)) {
    return { id: args.id, pass: false, results: [], error: `repo 不存在或未在 frontmatter 指定：${repo}` }
  }
  const git = (...a) => run('git', a, repo)
  const npm = () => run('sh', ['-c', testCmd], repo)

  const delivery = await read('code-delivery.md')
  const deliveryHead = sha(fieldFromMarkdown(delivery, 'head_commit')) || sha(delivery)
  const deliveryRed = sha(fieldFromMarkdown(delivery, 'RED\\s*提交|RED 提交|red_commit')) || sha((delivery.match(/RED[^\n]*?([0-9a-f]{40})/i) || [])[1])

  if (on('head_match')) {
    // `^{commit}` guards against an annotated-tag name landing in the branch field (WI-0002 K-3): rev-parse would return the tag object.
    const r = await git('rev-parse', `${branch}^{commit}`)
    const actual = sha(r.stdout)
    results.push({ check: 'head_match', pass: !!actual && actual === deliveryHead, detail: `code-delivery=${deliveryHead?.slice(0, 12) || '?'} · ${branch}=${actual?.slice(0, 12) || r.stderr.trim()}` })
  }

  if (on('red_replay')) {
    if (!deliveryRed) results.push({ check: 'red_replay', pass: true, detail: '未标注 RED 提交（纯文档/版本号改动可无）', skipped: true })
    else {
      const tmp = await mkdtemp(join(tmpdir(), 'aw-red-'))
      try {
        const add = await git('worktree', 'add', '--detach', tmp, deliveryRed)
        if (add.code !== 0) results.push({ check: 'red_replay', pass: false, detail: `worktree add 失败：${head(add.stderr)}` })
        else {
          const r = await npmIn(tmp, testCmd)
          results.push({ check: 'red_replay', pass: r.code !== 0, detail: `RED ${deliveryRed.slice(0, 12)} 上 ${testCmd} → exit ${r.code}${r.code === 0 ? '（预期失败却通过了）' : ''}；${head(pickSummary(r.stdout + r.stderr), 160)}` })
        }
      } finally {
        await git('worktree', 'remove', '--force', tmp).catch(() => {})
        await git('worktree', 'prune').catch(() => {})
        await rm(tmp, { recursive: true, force: true }).catch(() => {})
      }
    }
  }

  if (on('tests_green')) {
    const co = await git('rev-parse', 'HEAD')
    const br = await git('rev-parse', `${branch}^{commit}`)
    const onBranch = sha(co.stdout) === sha(br.stdout)
    const r = onBranch ? await npm() : await { code: -1, stdout: '', stderr: `HEAD 不在 ${branch} 上（HEAD=${sha(co.stdout)?.slice(0, 12)}），未运行` }
    results.push({ check: 'tests_green', pass: r.code === 0, detail: `${testCmd} → exit ${r.code}；${head(pickSummary(r.stdout + r.stderr), 160)}` })
  }

  if (on('artifact_gate')) {
    const d = await git('diff', deliveryHead || 'HEAD', main, '--stat')
    const ta = await git('rev-parse', `${deliveryHead || 'HEAD'}^{tree}`)
    const tb = await git('rev-parse', `${main}^{tree}`)
    const sameTree = sha(ta.stdout) && sha(ta.stdout) === sha(tb.stdout)
    results.push({ check: 'artifact_gate', pass: d.code === 0 && d.stdout.trim() === '' && !!sameTree, detail: `diff --stat ${d.stdout.trim() ? '非空' : '空'}；tree ${sameTree ? '相同' : '不同'}（${head(ta.stdout.trim(), 12)} vs ${head(tb.stdout.trim(), 12)}）` })
  }

  if (on('tag_points') && args.tag) {
    const tc = await git('rev-parse', `${args.tag}^{commit}`)
    // A release tag points at the merge commit on main, not at the branch head.
    const mainSha = sha((await git('rev-parse', `${main}^{commit}`)).stdout)
    results.push({ check: 'tag_points', pass: !!mainSha && sha(tc.stdout) === mainSha, detail: `${args.tag}^{commit}=${sha(tc.stdout)?.slice(0, 12) || tc.stderr.trim()} · ${main}=${mainSha?.slice(0, 12)}` })
  }

  if (on('no_deps')) {
    const pj = join(repo, 'package.json')
    if (!existsSync(pj)) results.push({ check: 'no_deps', pass: true, detail: '无 package.json', skipped: true })
    else {
      try {
        const j = JSON.parse(await readFile(pj, 'utf8'))
        const n = Object.keys(j.dependencies || {}).length + Object.keys(j.devDependencies || {}).length
        results.push({ check: 'no_deps', pass: n === 0, detail: n === 0 ? 'dependencies/devDependencies 为空' : `有 ${n} 个依赖`, warningOnly: true })
      } catch { results.push({ check: 'no_deps', pass: false, detail: 'package.json 解析失败' }) }
    }
  }

  if (on('residue')) {
    const wt = await git('worktree', 'list', '--porcelain')
    const wtCount = (wt.stdout.match(/^worktree /gm) || []).length
    const tmps = existsSync(tmpdir()) ? (await import('node:fs/promises')).readdir(tmpdir()).then((l) => l.filter((x) => /^(aw-red-|wi-)/.test(x))) : []
    const procs = await run('sh', ['-c', "pgrep -fl 'src/serv[e]r\\.js|npm st[a]rt' || true"], repo)
    const cleanWt = wtCount <= 1 && (await tmps).length === 0
    const cleanProc = procs.stdout.trim() === ''
    results.push({ check: 'residue', pass: cleanWt && cleanProc, detail: `worktrees=${wtCount}；tmp=${(await tmps).join(',') || '无'}；server 进程=${procs.stdout.trim() ? head(procs.stdout.trim().split('\n').join(' | '), 120) : '无'}` })
  }

  const pass = results.every((r) => r.pass || r.warningOnly)
  const out = { id: args.id, pass, results, failed: results.filter((r) => !r.pass && !r.warningOnly).map((r) => r.check), ...(explicit ? {} : { autoChecks: { step, checks: auto.checks, reason: auto.reason } }) }
  // ROADMAP 10.6 evidence spill: full log to disk, return summary + locator (course 12: 大块内容只进线索不进全文).
  try {
    if (delivery || results.length) {
      const spill = join(dir, 'evidence', `verify-${(deliveryHead || tsOf()).slice(0, 12)}.log`)
      await (await import('node:fs/promises')).writeFile(
        spill,
        JSON.stringify({ id: args.id, at: new Date().toISOString(), head: deliveryHead, branch, main, tag: args.tag, step, autoChecks: auto.checks, pass, results }, null, 2) + '\n',
        'utf8')
      out.evidenceLog = `evidence/verify-${(deliveryHead || tsOf()).slice(0, 12)}.log`
    }
  } catch { /* spill is best-effort */ }
  return out
}

async function npmIn(cwd, testCmd) { return run('sh', ['-c', testCmd], cwd) }
function pickSummary(s) {
  const m = s.match(/ℹ (tests|pass|fail) \d+/g) || s.match(/\d+ passed|\d+ failed/gi) || []
  return m.join(' ') || s.trim().split('\n').slice(-2).join(' ')
}

async function readTicketLite(dir) {
  const f = join(dir, 'TICKET.md')
  if (!existsSync(f)) return null
  const text = await readFile(f, 'utf8')
  const fm = {}
  const m = text.match(/^---\n([\s\S]*?)\n---/)
  if (m) for (const line of m[1].split('\n')) { const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/); if (kv) fm[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '') }
  return { fm }
}
