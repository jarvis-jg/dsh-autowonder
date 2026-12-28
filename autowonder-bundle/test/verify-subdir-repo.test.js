/**
 * WI-2026-0097 (engine-r1/P-1) — ticket_verify 子目录仓 test_cmd 自动定位。
 *
 * 缺陷（源=lessons 0082 K-1 两次实锤）：tests_green 不传 test_cmd 时在 code/ 根跑 npm test；
 * package.json 在子目录（autowonder-bundle/）→ ENOENT 假失败，0091/0092/0093 每张子目录仓票
 * 都得人工显式传参，漏传即假红打回。
 *
 * 修法：默认命令执行处「子目录探测」——args.test_cmd 为空时在 repo 内就近定位最近的
 * package.json（根优先，其次一层子目录字典序），命令在其所在目录执行；显式 test_cmd
 * 仍最高优先级（不探测，向后兼容）；根仓与无 package.json 仓回退根 → 行为不变。
 *
 * fixture：tmpdir 真实 git 仓直接落 tickets/<id>/code/（V13 代码副本语义）；真实 npm 执行用
 * 「marker 文件」证明命令落点；cwd 精确断言走 runCmd seam（同 windows-compat W1 手法）。
 * Run: node --test test/verify-subdir-repo.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { verify } from '../lib/verifier.js'
import { realVerifyDeps } from '../test-support/verify-deps.js'

const run = promisify(execFile)
const GIT = (args, cwd) => run('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@test', ...args], { cwd })

/** npm test 落点证明：脚本在自己 cwd 写 marker → 用 marker 出现在哪个目录反证执行位置。 */
const PJ = JSON.stringify({
  name: 'fixture',
  version: '0.1.0',
  private: true,
  scripts: { test: `node -e "require('fs').writeFileSync('npmtest-ran-here','1')"` },
}, null, 2)

/**
 * 在 tmp 工作区造 tickets/<id>/code/ 真实 git 仓（main HEAD，无 code-delivery）。
 * layout='subdir'：package.json 只在 autowonder-bundle/ 子目录（0082 实锤形态）；
 * layout='root'：package.json 在根（现行正常形态）；
 * layout='both'：根+子目录都有（探测应取根——「最近优先」）；
 * layout='none'：无 package.json（回退根，行为不变）。
 */
async function makeCodeRepo(ws, id, layout) {
  const code = join(ws, 'tickets', id, 'code')
  await mkdir(join(code, 'autowonder-bundle'), { recursive: true })
  await mkdir(join(ws, 'tickets', id, 'evidence'), { recursive: true })
  await writeFile(join(ws, 'tickets', id, 'TICKET.md'), `---\nid: ${id}\n---\n`)
  await writeFile(join(code, 'README.md'), '# fixture code copy\n') // 保证任何 layout 都有可提交内容
  if (layout === 'root' || layout === 'both') await writeFile(join(code, 'package.json'), PJ)
  if (layout === 'subdir' || layout === 'both') await writeFile(join(code, 'autowonder-bundle', 'package.json'), PJ)
  await GIT(['init', '-b', 'main'], code)
  await GIT(['add', '-A'], code)
  await GIT(['commit', '-m', 'fixture: code copy'], code)
  return code
}

const testsGreen = (v) => v.results.find((x) => x.check === 'tests_green')

test('AC1 子目录仓不传 test_cmd → 自动定位子目录 package.json 就近执行（0082 K-1 修复）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-0097-'))
  try {
    const id = 'WI-2099-0097'
    const code = await makeCodeRepo(ws, id, 'subdir')
    const v = await verify(ws, { id, checks: ['tests_green'], branch_override: 'main' }, realVerifyDeps)
    const r = testsGreen(v)
    assert.equal(r?.pass, true, `tests_green 应自动定位子目录仓并绿：${r?.detail}`)
    assert.ok(existsSync(join(code, 'autowonder-bundle', 'npmtest-ran-here')),
      'marker 在子目录：npm test 实际在 autowonder-bundle/ 内执行')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('AC2 显式 test_cmd 仍最高优先级：不探测，原样落在 code/ 根（向后兼容）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-0097-'))
  try {
    const id = 'WI-2099-0098'
    const code = await makeCodeRepo(ws, id, 'subdir')
    const cmds = []
    const deps = {
      ...realVerifyDeps,
      runCmd: async (cmd, cwd) => { cmds.push([cmd, cwd]); return { code: 0, stdout: 'ℹ pass 1', stderr: '' } },
    }
    const v = await verify(ws, { id, checks: ['tests_green'], test_cmd: 'node --test', branch_override: 'main' }, deps)
    assert.equal(testsGreen(v)?.pass, true, JSON.stringify(v.results))
    assert.deepEqual(cmds, [['node --test', code]], '显式 test_cmd 原样在 code/ 根执行——子目录探测不得介入')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('AC3 根仓行为不变：不传 test_cmd → 仍在根执行且绿', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-0097-'))
  try {
    const id = 'WI-2099-0099'
    const code = await makeCodeRepo(ws, id, 'root')
    const v = await verify(ws, { id, checks: ['tests_green'], branch_override: 'main' }, realVerifyDeps)
    const r = testsGreen(v)
    assert.equal(r?.pass, true, `根仓 tests_green 应保持绿：${r?.detail}`)
    assert.ok(existsSync(join(code, 'npmtest-ran-here')), 'marker 在根：命令仍在 code/ 根执行')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('探测「最近优先」：根与子目录都有 package.json → 取根（根仓语义不变）', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-0097-'))
  try {
    const id = 'WI-2099-0101'
    const code = await makeCodeRepo(ws, id, 'both')
    const cmds = []
    const deps = {
      ...realVerifyDeps,
      runCmd: async (cmd, cwd) => { cmds.push([cmd, cwd]); return { code: 0, stdout: 'ℹ pass 1', stderr: '' } },
    }
    const v = await verify(ws, { id, checks: ['tests_green'], branch_override: 'main' }, deps)
    assert.equal(testsGreen(v)?.pass, true, JSON.stringify(v.results))
    assert.deepEqual(cmds, [['npm test', code]], '根有 package.json → 探测取根（最近优先）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})

test('无 package.json（docs-only 仓）→ 回退根执行，行为不变', async () => {
  const ws = await mkdtemp(join(tmpdir(), 'aw-0097-'))
  try {
    const id = 'WI-2099-0102'
    const code = await makeCodeRepo(ws, id, 'none')
    const cmds = []
    const deps = {
      ...realVerifyDeps,
      runCmd: async (cmd, cwd) => { cmds.push([cmd, cwd]); return { code: 0, stdout: 'ℹ pass 1', stderr: '' } },
    }
    const v = await verify(ws, { id, checks: ['tests_green'], branch_override: 'main' }, deps)
    assert.equal(testsGreen(v)?.pass, true, JSON.stringify(v.results))
    assert.deepEqual(cmds, [['npm test', code]], '探测不中 → 回退根（原行为）')
  } finally { await rm(ws, { recursive: true, force: true }) }
})
