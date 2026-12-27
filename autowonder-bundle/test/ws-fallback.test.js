/**
 * WI-2026-0048 — ws() 回退分支的 existsSync 未导入回归测试。
 *
 * 背景：index.js 的 ws() 在 L72（workingDirectory 服务的 cwd 探测）与 L75（process.cwd()
 * 探测）使用 existsSync，但文件头只从 node:path 导入了 join——运行时走到任一分支即
 * ReferenceError。由于两处各自包在 try/catch（空 catch 直接 fall through）里，错误被
 * 静默吞掉，真实症状是：cwd 下明明有 tickets/ 也报「无法确定工作区」。
 *
 * 路径选择：ws() 未导出，走最小真实路径——通过 apply→tools.register 拿到 ticket_board
 * 的 execute 直调（stub ctx，get 对 workingDirectory/workspaceRegistry 均返回 undefined
 * 或提供 { cwd } 字符串），完整覆盖「工具 execute → ws() → 回退分支」链路，零生产行为改动。
 * 修复前：用例①②因 ReferenceError 被吞而落到兜底 throw → RED；用例③为防退化特性测试。
 *
 * Run: node --test test/ws-fallback.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Deterministic: never let a stray DSH_PROFILE_DIR spin up real fs.watchers under test
// (same guard as test/plugin-lifecycle.test.js).
process.env.AUTOWONDER_NO_SELF_RELOAD = process.env.AUTOWONDER_NO_SELF_RELOAD || '1'

import { apply } from '../index.js'

/**
 * Minimal stub ctx: enough surface for apply() to register tools without touching the host —
 * get(key) is the seam under test (workingDirectory / workspaceRegistry both undefined
 * unless a case injects a service object).
 */
function makeStubCtx({ workingDirectory } = {}) {
  const tools = new Map()
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get(key) {
      if (key === 'workingDirectory') return workingDirectory
      return undefined
    },
    emit() {},
    on() { return () => {} },
    effect() {},
    tools: { register(def, label) { tools.set(label ?? def?.name, def) } },
    webServer: { register() { return () => {} } },
  }
  return { ctx, tools } // tools 以 register 的 label 为 key；按 def.name 查找更稳
}

/** Temp workspace dir; withTickets=true creates the tickets/ probe target of ws(). */
function tempWorkspace(withTickets) {
  const dir = mkdtempSync(join(tmpdir(), 'wi-0048-ws-'))
  if (withTickets) mkdirSync(join(dir, 'tickets'))
  return dir
}

function cleanup(dir) {
  rmSync(dir, { recursive: true, force: true })
}

async function boardExecute(workingDirectory) {
  const { ctx, tools } = makeStubCtx({ workingDirectory })
  apply(ctx, {})
  const board = [...tools.values()].find((d) => d.name === 'ticket_board')
  assert.ok(board, 'ticket_board 未注册')
  // args 无 workspace（触发回退链）；exec 无 agent（sessionId/sid 分支跳过）。
  return board.execute({}, {})
}

test('ws() ① L75 回退：process.cwd() 下有 tickets/ 时解析为 cwd（修复前 ReferenceError 被吞 → 误报无法确定工作区）', async () => {
  const dir = tempWorkspace(true)
  const prevCwd = process.cwd()
  process.chdir(dir)
  try {
    const r = await boardExecute(undefined)
    // ws() 返回 resolveWorkspace(process.cwd())：Node 的 cwd 已是物理路径（/var → /private/var 已解），
    // 故与 realpathSync 对齐而非 mkdtemp 原串。
    assert.equal(r.workspace, realpathSync(dir))
    assert.ok(Array.isArray(r.tickets))
  } finally {
    process.chdir(prevCwd)
    cleanup(dir)
  }
})

test('ws() ② L72 回退：workingDirectory 服务返回 { cwd } 时优先采用该目录', async () => {
  const withTickets = tempWorkspace(true)
  const empty = tempWorkspace(false)
  const prevCwd = process.cwd()
  process.chdir(empty) // cwd 无 tickets/，确保命中 L72 服务分支而非 L75
  try {
    const r = await boardExecute({ cwd: withTickets })
    assert.equal(r.workspace, resolve(withTickets))
    assert.ok(Array.isArray(r.tickets))
  } finally {
    process.chdir(prevCwd)
    cleanup(withTickets)
    cleanup(empty)
  }
})

test('ws() ③ 兜底：无任何来源可解析时报中文错误（防退化特性测试，修复前后均应绿）', async () => {
  const empty = tempWorkspace(false)
  const prevCwd = process.cwd()
  process.chdir(empty)
  try {
    await assert.rejects(
      () => boardExecute(undefined),
      (err) => err instanceof Error && /无法确定工作区/.test(err.message),
    )
  } finally {
    process.chdir(prevCwd)
    cleanup(empty)
  }
})
