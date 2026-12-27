/**
 * WI-2026-0026 — ticket_init schema 声明 judgement / reason（0025 R-1 收口）。
 *
 * 0025 已在 store 层（initTicket）支持 judgement / reset reason，但其范围守卫排除了
 * index.js：工具 schema additionalProperties:false 未声明两参数，DSH 工具调用层会拒收。
 * index.js 是插件 entry（模块内 defineTool shim 不可单独 import），复用既有 mock-ctx
 * 设施（同 change-bus.test.js）：apply() 后直接断言注册产物——即 DSH 工具调用层
 * 真正看到的投影后 schema。store 层 judgement/reset 行为由 WI-2026-0025 的测试锁定
 * （两票同批 merge，本分支暂不含该用例）。
 * Run: node --test test/ticket-init-schema.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1' // apply() 里不得真的起 self-reload 监听

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { apply } from '../index.js'

/** 复刻 schema 测试所需的最小 Cordis ctx（tools.register 留全量 def 供断言）。 */
function mockCtx() {
  const registeredTools = []
  return {
    registeredTools,
    logger: { info() {}, warn() {}, error() {} },
    get: () => undefined,
    effect: () => {},
    on: () => () => {},
    emit: () => {},
    tools: { register: (def) => { registeredTools.push(def) } },
    webServer: { register: () => {} },
  }
}

test('ticket_init schema 声明 judgement / reason：均为可选 string（additionalProperties:false 下不再被工具层拒收）', () => {
  const ctx = mockCtx()
  apply(ctx)
  const tool = ctx.registeredTools.find((t) => t.name === 'ticket_init')
  assert.ok(tool, 'ticket_init 已注册')

  const params = tool.parameters
  assert.equal(params.additionalProperties, false, '既有收紧保留：未声明参数照旧拒收')
  assert.deepEqual(params.required, ['id'], 'required 不变：judgement / reason 均可选')

  assert.equal(params.properties.judgement.type, 'string')
  assert.match(params.properties.judgement.description, /五行维度表/, '按 TICKET 措辞：判定表内容')
  assert.match(params.properties.judgement.description, /intake 必填判定表/, '指向调度员 SKILL 模板段')

  assert.equal(params.properties.reason.type, 'string')
  assert.match(params.properties.reason.description, /reset:true/, '标注仅 reset:true 时使用')
  assert.match(params.properties.reason.description, /错在①~⑤/, '按 TICKET 措辞：重置归因格式')
})

test('ticket_init execute 整包透传 args（无白名单过滤；0025 同批合入后 judgement/reason 直达 store）', async () => {
  const ctx = mockCtx()
  apply(ctx)
  const tool = ctx.registeredTools.find((t) => t.name === 'ticket_init')
  assert.equal(typeof tool.execute, 'function', 'execute 已注册')
  const index = await readFile(join(import.meta.dirname, '..', 'index.js'), 'utf8')
  // WI-2026-0030：execute 现把 loadModes 结果作第 4 参注入（mode 白名单校验），args 仍原样透传。
  assert.match(index, /lj\(initTicket\)\(workspace, squads, args, modes\)/, 'args 原样传给 initTicket（第 4 参为 modes 清单）')
})
