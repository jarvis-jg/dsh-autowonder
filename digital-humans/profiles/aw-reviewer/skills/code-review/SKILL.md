---
name: code-review
description: "独立代码审查：先核对 head_commit 并运行测试，全量审查 base..head diff，按 blocker/major/minor 分级并编号 R-n，输出 evidence/review.md（PASS/REJECT）；复审时按原编号逐条核销并检查回归。吸收 requesting-code-review。凡审查代码、复审、设计文档评审时调用。"
---

# 代码审查（Code Review）

> **进入条件**：工单 step=reviewing、head 对齐　|　**退出条件**：review.md 写完（PASS/REJECT + R-n），未改一行业务代码

吸收 superpowers `requesting-code-review` 的“按严重度分级、先跑再看”与 AutoWonder 的“编号核销”交接约定。目标：产出 `evidence/review.md`，让开发能逐条修复、让调度员能判定 PASS/REJECT。

## 1. 对齐版本（必须先做）

1. 读 `evidence/code-delivery.md`、`evidence/design.md`、`evidence/prd.md`（若有）。
2. 在仓库中：`git rev-parse <branch>` 与 `code-delivery.md` 的 `head_commit` **必须一致**；不一致 → 直接回复 BLOCKED（版本不对，不审）。
3. 审查范围：`git diff base_commit..head_commit`（**全部改动**，不是最后一轮）。

## 2. 先跑，再看

- 运行仓库的测试命令（从 code-delivery.md 或仓库配置推断），记录结果。测试不过 → 直接是 blocker。
- 查看 `git diff --stat`，把文件分组：业务代码 / 测试 / 配置 / 文档 / 无关文件（无关文件本身就是问题）。

## 3. 审查维度

| 维度 | 看什么 |
|---|---|
| 正确性 | 逻辑是否正确；是否满足 design.md 的 AC 映射 |
| 边界与异常 | 空值、非法输入、并发、下游失败是否处理；PRD §5 是否覆盖 |
| 测试充分性 | 有没有先行的失败测试；断言是否真实（不是恒真）；异常路径有没有测 |
| 可读性与一致性 | 命名、结构、与仓库风格一致；没有“顺手重构” |
| 架构一致性 | 是否违背 design.md 或仓库分层；是否引入未讨论的依赖 |
| 安全 | 注入、越权、敏感信息泄漏、不安全反序列化 |
| 性能 | 明显的 N+1、无界循环、内存泄漏 |

## 4. 分级与编号

- **blocker**：错误/数据丢失/安全漏洞/测试不过/违背核心需求 → 必须 REJECT。
- **major**：设计不一致、缺异常处理、测试不足、可预见的性能问题 → 必须 REJECT。
- **minor**：命名、注释、格式、可读性 → 不阻塞，列出即可。

编号从 `R-1` 开始连续；**复审时沿用原编号，新增问题续编**（如 `R-6`）。

## 5. 写 `evidence/review.md`

```markdown
# 代码评审 — {WID} {title}（第 n 轮）

- 审查范围：{base_commit}..{head_commit}
- 测试执行：`<命令>` → <结果摘要>
- 结论：PASS / REJECT

## 问题清单
| 编号 | 严重度 | 位置 | 问题 | 修改方向 |
|---|---|---|---|---|
| R-1 | blocker | src/x.ts:42 | … | … |
| R-2 | major | tests/y.ts:10 | … | … |
| R-3 | minor | README.md | … | … |

## 复审核销表（仅复审时）
| 编号 | 状态 | 说明 |
|---|---|---|
| R-1 | 已核销 | 提交 abc123 |
| R-2 | 未解决 | … |

## 回归检查（仅复审时）
（修复是否引入新问题；有则续编号）

## 备注
（亮点一句；对后续测试的提示）
```

PASS 时问题清单可以只有 minor，并明确写“无阻塞问题”。

## 6. 回复调度员

结论（PASS / REJECT / BLOCKED）、版本、证据（`evidence/review.md`）、未决问题（未核销的 R-n）、给下一棒（开发返工包或测试）的说明。

## 编号与严重度（工具约束）
- blocker / major 问题：`opens: ["R: 描述"]`（默认 major，阻塞推进，必须返工）
- minor 问题：`opens: ["R:minor: 描述"]`——照常登记追踪，**不阻塞**，交给后续票；不要为了"不阻塞"而不登记
- 描述不要以 `词:` 开头（如 `bug:` `note:`），工具会当成严重度解析报错；改写措辞

## 常见坑速查（来自 lessons）
- 期望值**手算**验证用例独立性：挑 3–4 个从 AC 独立推导，别照抄实现（测试代码的评审重点）。
- 突变验证独立复跑：改 → `npm test` → 看哪几个红 → `git checkout -- src/` → 确认干净 → 绿。
- **diff 范围 ⊆ plan.md 的涉及文件**；多出来的文件要 dev 说明，AI "顺手重构"是头号坑。
- 审查重心放**异常分支**：列 3–5 个"这一步输入不是预期会怎样"逐条核对。
- minor 问题写 `opens: ["R:minor: …"]` ——不阻塞但仍登记；别为"不阻塞"不登记。
- 别把"亮点"写成"可以抵消问题"；一句带过。
- 不改被评审的代码；复跑后必须还原工作区。
- reviewer 与 dev 用不同模型/实例更好（异构互验）；**清单仅单一 provider/model 时显式降级**（ADR-0001）：评审 evidence 开头写「评审所选模型 vs 开发所用模型，同源降级」，以宪法第 5 条独立手法（手算期望 + 突变验证 + RED 复跑）补位，硬检查不得省略（WI-2026-0037 P-2）。
- 静态源码断言**断结构约束，不逐字绑定实现文本**：整行照抄实现文本会把行为等价的写法误报红——那是过度拟合而非恒真，宪法#5 的反面风险；要容忍写法变体（换行/引号/大括号风格）。实例：WI-2026-0082 R-1 badge-drawer AC2 整行正则照抄实现，突变 M2 证等价大括号写法误报红——正解=拆「ref 存在 / 复位语句存在 / effect 依赖数组含 workspace,id」三条子断言。
- 打包型负面用例**逐子规则可独立失败**：一条测试打包覆盖多条子规则时，突变掉任意一条子规则，其余子规则仍绿会掩盖这一条的红（突变盲区）——宪法#5「断言独立可推导」的打包稀释形态。评审测试改动时核对：每条子规则各有一个能**单独红掉**的断言/用例（专属 detail 子串断言或拆独立用例），突变验证逐条做，不做「打包绿=全子规则有防护」的推断。实例：WI-2026-0087 R-1 test-gate schema 打包用例三条子规则共用一个 FAIL 断言，M2 短路 version 校验后 17 测仍全绿（0087 P-1）。
- **测试改动 diff 同口径审查（0092）**：返工含测试文件改动时逐条核对——不得删 test()/降断言强度（强→弱）/新增 .skip、.only、空 `.catch(()=>{})`/把失败输出 Received·actual 值抄进期望/改测试标题（会破坏 cases.json 的 automation.testName 绑定）；删断言数须与 fix-note 登记一致。工单有快照时跑 `node autowonder-bundle/lib/test-diff-guard.js --ticket <工单目录> --case <caseId>` 机械复核（exit 1=拦截），结果与 ticket_verify test_integrity 同口径，逐条写进 review.md。
- **护栏类夹具双形态**：字符串与数字字面量期望都要覆盖（夹具形态单一=对自身测试不可见的盲区；0087 P-1 同族第二现，来源 WI-2026-0092 K-3）。
