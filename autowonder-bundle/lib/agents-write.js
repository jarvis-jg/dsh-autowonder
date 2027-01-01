/**
 * WI-2027-0010 — 角色文件写面（PUT /agent?id=）：备份原子写 + 骨架保护。
 *
 * 契约 = tickets/WI-2027-0002/evidence/api-contract.md §3.1（写面占位→详设逐条对账见本票
 * evidence/code-delivery.md）。写面 guardrails（任务包细化）：
 * - **校验拒写在前**：形态（ERR_AGENT_BAD_BODY：content 缺/非字符串/超 5KB 红线）与骨架
 *   （ERR_SKELETON_INVALID：frontmatter 键齐 + fm.id=目标 id + 五段 H2 标题齐）任一不过，
 *   文件字节不变、零备份副作用；
 * - **备份先行**（0137 式样：备份=改前原样复制 `${file}.bak`；备份失败即停——绝不无备份
 *   改写，0110 R-1 / 0114 ③「备份失败即停」同族）；
 * - **原子写**（withLock 串行 + atomicWrite tmp+rename，ticket-store 同纪律）；
 * - **生效提示**：effectiveAfterRestart:true（persona 注册器确定性注册，需宿主重启生效）。
 * 只读面零改动：agents-store.js 保持零写面；真实 .agents/roles 在测试中只读（0138 K-4 接缝
 * 式样——写面测试一律 tmp 夹具隔离，骨架校验器有「不得严于真档」只读对账测试）。
 */
import { join } from 'node:path'
import { existsSync, copyFileSync } from 'node:fs'
import { withLock, atomicWrite } from './ticket-store.js'
import { ROLES_REL_DIR, AGENT_ID_RE, OVER_LIMIT_BYTES, parseFrontmatter, sectionsOf, fmValue } from './agents-store.js'

/** frontmatter 键齐清单（真实 14 角色全键实测：id/name/title/description/model；status/capabilities 为可选增量）。 */
export const AGENT_FM_REQUIRED_KEYS = ['id', 'name', 'title', 'description', 'model']

/** 五段结构锚点（骨架保护：任缺一段=拒写——persona 五段是角色定义纪律，0133 角色文件化真源）。 */
export const AGENT_SECTION_ANCHORS = ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions']

export const agentPathOf = (ws, id) => join(ws, ROLES_REL_DIR, `${id}.md`)

/**
 * 骨架校验（纯函数，不碰 fs）：不合格 → ERR_AGENT_BAD_BODY（形态）/ ERR_SKELETON_INVALID
 * （结构），合格 → void。真实 .agents/roles 只读对账测试（test/admin-write.test.js）锁
 * 「校验器不得严于真档」。
 */
export function validateAgentSkeleton(content, id) {
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('ERR_AGENT_BAD_BODY: content required（PUT /agent body 需非空字符串 content）')
  }
  if (Buffer.byteLength(content, 'utf8') > OVER_LIMIT_BYTES) {
    throw new Error(`ERR_AGENT_BAD_BODY: 角色文件超 5KB 红线（${Buffer.byteLength(content, 'utf8')} > ${OVER_LIMIT_BYTES} 字节，契约 §0 overLimit 口径）`)
  }
  const { fm, body } = parseFrontmatter(content)
  const missing = AGENT_FM_REQUIRED_KEYS.filter((k) => !fmValue(fm, k))
  if (missing.length) {
    throw new Error(`ERR_SKELETON_INVALID: frontmatter 键不齐：缺 ${missing.join('/')}（需 ${AGENT_FM_REQUIRED_KEYS.join('/')}）`)
  }
  if (fmValue(fm, 'id') !== id) {
    throw new Error(`ERR_SKELETON_INVALID: frontmatter id=${fmValue(fm, 'id') || '（缺）'} 与目标 ${id} 不一致（身份漂移拒写）`)
  }
  const anchors = new Set(sectionsOf(body).map((s) => s.anchor))
  const missingSec = AGENT_SECTION_ANCHORS.filter((a) => !anchors.has(a))
  if (missingSec.length) {
    throw new Error(`ERR_SKELETON_INVALID: 五段结构不齐：缺 ## ${missingSec.join('/ ## ')}（需 ## ${AGENT_SECTION_ANCHORS.join('/ ## ')}——骨架保护拒写）`)
  }
}

/**
 * 角色文件备份原子写。响应（契约 §3.1）：{ ok, id, path, backupPath, effectiveAfterRestart:true }。
 * 错误码：ERR_AGENT_BAD_ID / ERR_AGENT_NOT_FOUND / ERR_AGENT_BAD_BODY / ERR_SKELETON_INVALID /
 * ERR_BACKUP_FAIL；原子写失败原样上抛（routes handleSafe 兜 400）。
 */
export async function writeAgent(ws, id, { content } = {}, io = {}) {
  if (!AGENT_ID_RE.test(id)) {
    throw new Error(`ERR_AGENT_BAD_ID: 角色 id 不合法：${id}（应为 ^[a-z][a-z0-9-]*$）`)
  }
  const file = agentPathOf(ws, id)
  return withLock(`agent-write:${ws}:${id}`, async () => {
    if (!existsSync(file)) throw new Error(`ERR_AGENT_NOT_FOUND: 角色不存在：${id}（GET /agents 看清单）`)
    validateAgentSkeleton(content, id)
    try {
      copyFileSync(file, `${file}.bak`) // 备份=改前原样复制（0137 先例）；失败即停，绝不无备份改写
    } catch (e) {
      throw new Error(`ERR_BACKUP_FAIL: 备份失败：${e.message}（备份失败即停——绝不无备份改写，0110 R-1 同族）`)
    }
    await atomicWrite(file, content, io)
    return { ok: true, id, path: file, backupPath: `${file}.bak`, effectiveAfterRestart: true }
  })
}
