---
name: tdd-implementation
description: "TDD 实现与返工：先读目标仓库的项目指令（CLAUDE.md/AGENTS.md 硬约束优先），在工单分支上按 plan 逐任务执行 RED→GREEN→REFACTOR，补齐异常路径测试，有版本清单的仓库在末尾升版本号，真实运行测试并写 evidence/code-delivery.md（≤ 5 KB，含交给 QA 的验证项编号）；评审打回后按 R-n 编号逐条返工。凡写代码、实现任务、返工时调用。当 dispatcher 派工做 implement 步骤，或收到评审 R-n 要返工时用。"
---

# TDD 实现与返工

> **进入条件**：工单 step=implement 或收到 R-n 返工　|　**退出条件**：code-delivery.md 写完、head_commit 交给调度员、测试真实跑过

吸收 superpowers `test-driven-development` 与 `receiving-code-review` 的核心铁律：**没有失败的测试，不写实现；返工按编号逐条核销。**

## 1. 准备

1. 读 `TICKET.md`（取 `branch`、`repo`）、`HANDOFF.md`、`evidence/design.md`、`evidence/plan.md`（solo 模式无 design/plan 则直接读工单验收标准）。
1a. **读目标仓库根目录的项目指令**（`CLAUDE.md` / `AGENTS.md`，若存在）：其中的硬约束（熔断、密钥、放量、人工环节）优先于本技能；在 code-delivery.md 开头写一行"已读项目指令：<文件>，关键约束：…"。
2. 在 `repo` 中：`git status` 确认干净；创建/切换到 `branch`（基于主分支最新）；记录 `git rev-parse HEAD` 为 **base_commit**。
3. 确认测试命令（从 plan 或仓库 README/package.json 等推断），先跑一次确保基线绿。

## 2. 红绿重构循环（每个任务 T-n）

1. **RED**：先写一个描述预期行为的测试；**运行它，看到它失败**（失败原因必须是“功能不存在”，而不是语法错）。
2. **GREEN**：写**最少**的实现让测试通过，不多写一行。
3. **REFACTOR**：在绿灯下整理代码；每一步都重跑测试。
4. 提交：`{T-n}: 简述`。

**不找借口**：逻辑简单也要测；不允许“先实现后补测试”；不允许为了通过而削弱断言或跳过测试。

## 3. 异常路径与边界

对 PRD §5（边界与异常）的每一条，至少一个测试：空值、非法输入、权限失败、重复/并发、下游超时。

## 3b. 版本号（有 package.json / pyproject / Cargo 等版本清单时）

若仓库用版本清单（`package.json#version` 等）且发布靠 tag：在实现完成的最后一个提交里**按语义化版本升版本号**（feature → minor，fix → patch，breaking → major），提交信息 `chore: bump version to X.Y.Z`。这样发布阶段的 tag 与清单一致，产物一致性门禁不需要例外。没有版本清单的仓库跳过。

## 4. 交付 `evidence/code-delivery.md`

**篇幅纪律**：S 规模 ≤ 5 KB、M 规模 ≤ 10 KB。只写版本、任务完成表、测试摘要、交接项；不复述 plan、不贴完整 diff。

```markdown
# 开发交付 — {WID} {title}

- 分支：{branch}
- base_commit：{sha}
- head_commit：{sha}
- **RED**：{40位完整sha}（独立单行 bullet；机检 red_replay 依赖此格式解析；无 RED 时写「无 RED，突变验证代证」亦须单行）
- 改动文件：（git diff --stat base..head，≤ 10 行）
- 已读项目指令：<文件 / 无>，关键约束：…

## 任务完成情况
| T | 状态 | 验证命令 | 结果摘要 |
|---|---|---|---|
| T-1 | 完成 | `npm test -- x` | 3 passed |

## 测试总览
（运行的完整命令与输出摘要，≤ 5 行）

## 版本
（新版本号 X.Y.Z 与提交 sha；或“仓库无版本清单”）

## 交给 QA 的验证项
| 编号 | 内容 | 为什么要 QA 验 |
|---|---|---|
| D-1 | 404 运行时行为 | 单元测试未覆盖，需运行时实测 |

## 未完成项
（无 / 列表 + 原因）

## 自评风险
（≤ 3 条）
```

**真实**：只写真实运行过的命令与真实输出；没有运行的测试不能写“通过”。

## 5. 返工（评审打回后）

1. 读 `evidence/review.md`，取全部未核销的问题编号（R-1..n）。
2. 沿用原分支；**不重新编号、不跳过**任何一条。
3. 每条修复仍然先写/改测试再改实现。
4. 在 `code-delivery.md` 追加“返工记录”表：

```markdown
## 返工记录（第 n 轮）
| R | 状态 | 修复说明 | 提交 |
|---|---|---|---|
| R-1 | 已修复 | … | abc123 |
| R-2 | 未解决 | 原因：… | — |
| R-3 | 引入回归 | 说明：… | — |
```

5. 若某条意见你不同意：写明技术理由与证据，标“未解决（有异议）”，不要默默不改，也不要盲从。
6. 更新 head_commit；重跑全部测试；回复调度员。

## 6. 接收评审意见的态度

- 先理解每条意见要解决的问题，再验证它是否成立（看代码、复现）。
- 成立的：修。不成立的：用证据说明。部分成立的：修成立的部分并说明。
- 不情绪化，不防御，不敷衍。

## 常见坑速查（来自 lessons）
- 先 RED 后 GREEN；纯测试/文档类工单没有可失败的断言 → 用**突变验证**代证（改坏实现 → 对应用例红 → `git checkout -- src/` → 绿）。
- 断言期望值要**独立可推导**（从 AC/规格来，不照抄实现）——reviewer 会手算。
- 突变验证后**必须**还原 `src/` 并 `git diff --stat src/` 确认空。
- 构建产物（dist/libs）被 git 跟踪的仓库：只 `npm ci` 不 `npm install`；build 后 `git status` 要干净。
- 改了 `package.json` 的 version 别动 `package-lock.json`（A-1 惯例）。
- 发现 AC 口径/基线数字不对：写进 code-delivery 并说明，**别照错误口径硬做**。
- 无 RED 提交时在 code-delivery 明确写"无 RED，突变验证代证"。
- 改函数签名/新增语义参数前：`grep` 盘点**全部既有调用点**（生产+测试）逐一同步或显式豁免披露——WI-2026-0030 R-1 根因即漏盘第 3 个生产调用点造成校验旁路（major）。
- 新语义的错误用**独立 ERR_* 码**且语义对齐（缺字段≠超长≠只读≠不存在），枚举要对齐调用方分支逻辑——错误码语义错位已三处出现（0030 R-2/DEF-1、跨票 R-3），升级为常规检查。
