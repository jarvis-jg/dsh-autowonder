# 6 门课程 → AutoWonder 优化清单（汇总 + 优先级）

> 来源：eval/course-notes/01–06。每条标注来源与对应改动对象。
> 原则：先用零成本的（skill 文案/公约），再动工具；每项改动写清楚"改什么文件"。

## P0 — 本迭代就做（低成本、高收益）

### Charter 层
| # | 改动 | 来源 |
|---|---|---|
| C1 | 顶部加「不可协商（宪法级）」6 条，每条 1:1 映射到硬检查（legalTransition / blockingOpen / verify / evidence / 断言可推导 / 不可逆需授权） | 全链路 27 讲、工程化 20 讲 |
| C2 | **规范缺口闭环**：reviewer/QA 每个 R/DEF 要问"哪条规范没覆盖"→ P-n；dispatcher close 时把 P-n 分流到 公约 / 技能 / repo CLAUDE.md | 全链路 02 讲 |
| C3 | intake 的「不做清单」`out_of_scope` 必填（课程：不写 AI 就顺手做了） | 老项目 17 讲 |
| C4 | 「现状确认」第零步：design 前列 `current_state: exists/absent/partial` | 老项目 20 讲 |

### Skill 层（7 数字人 + sdlc-pipeline）
| # | 改动 | 来源 |
|---|---|---|
| S1 | description 改成**触发条件口吻**（"当…时用"），不是角色介绍 | 工程化 09 讲 |
| S2 | 每个 skill 加「**进入条件 / 退出条件**」两行 | 工程化 04 讲 |
| S3 | 每个 skill 末加「**常见坑速查**」（来自 lessons 的高频 K/P） | 全链路 31 讲 |
| S4 | reviewer：**diff 范围 ⊆ plan 涉及文件**；**审查重心=异常分支**（列 3–5 个"输入不是预期会怎样"） | 全链路 27/23 讲 |
| S5 | qa：**断言来源抽查**（`assertion_provenance: actual-run/inferred`） | 老项目 15 讲 |
| S6 | 每个 skill 加**显式错误路径**："若…不满足 → 登记 BLOCKED/DEF-n 并停" | 工程化 10 讲 |
| S7 | "不盲从工单原文"写进 reviewer/qa 技能（本仓库已有先例 WI-0006 dev 纠正 AC 口径） | 已有 lessons |
| S8 | 写操作收口："仅 dispatcher 派工/用户显式要求时执行" | 工程化 10 讲 |

### 工具层（autowonder-bundle）
| # | 改动 | 来源 |
|---|---|---|
| T1 | 错误信息加**领域错误码**：`ERR_ILLEGAL_TRANSITION` / `ERR_OPEN_BLOCKERS` / `ERR_UNKNOWN_TICKET` / `ERR_UNKNOWN_SQUAD` … 报错文案 = 行动指南 | Agent Harness 05/14 讲 |
| T2 | severity **别名归一化**（low/轻微→minor；critical/严重/p0→major），不吸收语义歧义 | Agent Harness 07 讲 |
| T3 | ticket_init 接受 `outOfScope[]` / `decisions[]` / `currentState`，写入 TICKET 元数据 | 老项目 17/20 讲 |
| T4 | verify 输出加 `evidence` 指针（完整日志落 evidence/verify-<sha>.log，只回摘要） | DSH 12 讲 |

## P1 — 后续迭代
- `ticket_handoff` verdict=DONE/PASS 时原子应用 legalTransition（减少 3 次调用）
- lesson 加结构化标签（step/role/error_code）修正 lessonHints 串台
- 岗位权限矩阵（pre-execute / guard，`exec.agent.session.header.agentPreset`）
- 看板 SSE 推送替 5s 轮询
- 宪法/公约拆分（宪法一页 + 操作公约）
- human 四个硬停点（现状确认 / 决策拍板 / 边界场景 / 最终验收）
- 并行：同工单只读探索可并行；跨工单可并行
- 绿地（greenfield）squad
- LLM 评审模型与 dev 不同（异构互验）

## P2 — 记录备查
- `ctx.effect` 收窄 / `?.y?.()` 清理 / `additionalProperties` 检查
- TicketStore seam 化 / ctx.sessionQuery 替代 projcache 取证 / sessionProjections
- evidence 全量落盘 + 摘要节 5KB 上限（现在 5KB 是整文件上限）
- docs: 一任务一会话 / 任务包指针化
