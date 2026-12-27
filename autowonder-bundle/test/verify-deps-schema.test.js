/**
 * WI-2026-0033 (O-2) — VERIFY_DEPS 组合根结构断言：key 全集双向锁。
 *
 * 0018 QA 突变 C：组合根删任一 key → 18/18 仍绿——运行时 ERR_MISSING_DEPS 只是兜底，
 * 没有专门的结构红测试。本文件把组合根锁死：
 *   1. apply(mockCtx) 确实注册了 ticket_verify（VERIFY_DEPS 的唯一消费入口），且其 execute
 *      闭包引用组合根的 VERIFY_DEPS（在场性 + 接线真实性）；
 *   2. 组合根 VERIFY_DEPS 字面量 key 全集 = 0018 契约五 key（缺 key / 多 key / 改名 → 红）；
 *   3. 双向锁：组合根每 key 在 test-support/verify-deps.js 有缺省绑定；helper 无多余 key。
 * index.js 零改动——key 集通过源码字面量断言（同 change-bus.test.js ④ 的结构断言手法）；
 * key 顺序不是契约，集合才是。
 * Run: node --test test/verify-deps-schema.test.js   (from autowonder-bundle/)
 */
process.env.AUTOWONDER_NO_SELF_RELOAD = '1' // apply() 里不得真的起 self-reload 监听

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { apply } from '../index.js'

/** 0018 契约：verify() 的五个必需依赖（与 lib/verifier.js 的 ERR_MISSING_DEPS 校验一一对应）。已按排序存放。 */
const CONTRACT_KEYS = ['PREVIEW_READY_TIMEOUT_MAX', 'previewStart', 'previewStop', 'probeHealthUntil', 'readProject']

/** 最小 Cordis ctx：只复刻本文件用到的 tools.register（捕获完整 def，便于断言 execute 闭包）。 */
function mockCtx() {
  const effects = []
  const registered = { tools: [], web: [] }
  return {
    effects, registered,
    logger: { info() {}, warn() {}, error() {} },
    get: () => undefined,
    effect: (fn, _label) => { effects.push(fn) },
    on: () => () => {},
    emit: () => {},
    tools: { register: (def, _label) => { registered.tools.push(def) } },
    webServer: { register: (r, _label) => { registered.web.push(r) } },
  }
}

/** 从模块源码里抠出一个 `{ a, b, c }` 短标识符字面量的 key 列表；出现嵌套/非常量形态时显式红（解析器需跟进）。 */
function literalKeys(source, re, what) {
  const m = source.match(re)
  assert.ok(m, `源码中找不到 ${what} 字面量（组合根被移动或重命名 → 本断言需同步跟进）`)
  const keys = m[1].split(',').map((k) => k.trim()).filter(Boolean)
  for (const k of keys) assert.match(k, /^[A-Za-z_$][\w$]*$/, `${what} 出现非短标识符 key（解析器需跟进）：${k}`)
  return keys
}

test('O-2 结构锁：apply 注册 ticket_verify 且闭包消费 VERIFY_DEPS；组合根 key 全集 = 契约五 key（缺/多/改名 → 红）', async () => {
  const ctx = mockCtx()
  apply(ctx, {})
  const verifyTool = ctx.registered.tools.find((d) => d.name === 'ticket_verify')
  assert.ok(verifyTool, 'apply 必须注册 ticket_verify——VERIFY_DEPS 的唯一消费入口（组合根在场性）')
  assert.match(String(verifyTool.execute), /VERIFY_DEPS/, 'ticket_verify.execute 必须闭包引用组合根的 VERIFY_DEPS（而非旁路对象）')

  const index = await readFile(join(import.meta.dirname, '..', 'index.js'), 'utf8')
  const keys = literalKeys(index, /const\s+VERIFY_DEPS\s*=\s*\{([^}]*)\}/, 'index.js VERIFY_DEPS')
  assert.deepEqual([...keys].sort(), CONTRACT_KEYS,
    `组合根 VERIFY_DEPS key 全集必须恰好等于 0018 五 key（缺任一 → 红；多出/改名 → 红）；实际=[${keys.join(', ')}]`)
})

test('O-2 双向锁：组合根每 key 在 helper 有缺省绑定；helper 无组合根之外的多余 key', async () => {
  const [index, helper] = await Promise.all([
    readFile(join(import.meta.dirname, '..', 'index.js'), 'utf8'),
    readFile(join(import.meta.dirname, '..', 'test-support', 'verify-deps.js'), 'utf8'),
  ])
  const rootKeys = literalKeys(index, /const\s+VERIFY_DEPS\s*=\s*\{([^}]*)\}/, 'index.js VERIFY_DEPS')
  const helperKeys = literalKeys(helper, /export\s+const\s+realVerifyDeps\s*=\s*\{([^}]*)\}/, 'test-support/verify-deps.js realVerifyDeps')

  const missingInHelper = rootKeys.filter((k) => !helperKeys.includes(k))
  assert.deepEqual(missingInHelper, [], `组合根每 key 都必须在 helper 有缺省绑定；helper 缺：[${missingInHelper.join(', ')}]`)
  const extraInHelper = helperKeys.filter((k) => !rootKeys.includes(k))
  assert.deepEqual(extraInHelper, [], `helper 不得有组合根之外的多余 key；多余：[${extraInHelper.join(', ')}]`)
})
