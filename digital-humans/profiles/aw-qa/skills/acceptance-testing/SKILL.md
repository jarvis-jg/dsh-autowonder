---
name: acceptance-testing
description: "验收测试：把 AC-n 映射为用例矩阵，在 head_commit 上执行单元/集成/端到端与探索性测试，核销开发交来的 D-n 验证项，缺陷编号 DEF-n（与 D-n / R-n 命名空间隔离），多进程用局部变量记 PID + 括号技巧防 pgrep 自匹配，记录命令摘要与清理证据，输出 evidence/test-report.md（S ≤ 5 KB / M ≤ 10 KB）。凡设计用例、执行验收、回归测试时调用。当 dispatcher 派工做 testing 步骤时用。"
---

# 验收测试（Acceptance Testing）

> **进入条件**：工单 step=testing、head_commit 对齐　|　**退出条件**：test-report.md 写完（PASS/FAIL）、D-n 核销表齐全

目标：用证据回答一个问题——**head_commit 是否满足 prd.md 的每一条验收标准**。输出 `evidence/test-report.md`。

## 1. 对齐对象

1. 读 `evidence/prd.md`（验收标准 AC-n、边界与异常 §5；solo 模式无 PRD 时读工单的验收标准）、`evidence/code-delivery.md`（head_commit、测试命令、交给 QA 的验证项 D-n）、`evidence/review.md`（评审提示，若有）。
2. 确认仓库处于 `head_commit`（`git rev-parse HEAD`）；不一致则检出正确提交（不要 pull/merge）。
3. 确认环境：依赖是否安装、需要的服务的可用性。环境不可用 → 记录并回复 BLOCKED（环境不可用不是测试通过）。

## 2. 用例矩阵

为每条 AC 至少设计：1 个正向用例 + 1 个异常/边界用例（若 PRD §5 有对应项）。用例格式：

| 用例 | 覆盖 AC | 类型 | 前置 | 步骤 | 期望结果 |
|---|---|---|---|---|---|
| TC-1 | AC-1 | 正向 | … | … | … |
| TC-2 | AC-1 | 边界 | … | … | … |

## 3. 执行

**篇幅纪律**：test-report.md 在 S 规模 ≤ 5 KB、M 规模 ≤ 10 KB。只写用例矩阵、命令与输出**摘要**（每条 ≤ 2 行，不贴完整命令行与完整 JSON）、缺陷、结论；不复述 PRD、不贴完整 curl 输出、不解释测试理论。

- 优先复用仓库已有测试命令（单元/集成），记录命令与输出摘要。
- 对没有自动化覆盖的 AC，手工或脚本验证（curl / 小脚本 / UI 操作），记录步骤与结果。
- 探索性测试 15 分钟：典型误用、重复提交、空输入、并发、超长输入。
- **不修代码**；发现缺陷记录为 `DEF-n`（含复现步骤、期望 vs 实际、证据）。**编号命名空间**：`D-n` 是开发交来的验证项，`DEF-n` 是测试发现的缺陷，`R-n` 是评审问题，不得混用。
- **核销交接项**：开发在 code-delivery 里点名交给 QA 的验证项（D-n），逐条实测并在报告里核销。
- **进程纪律**：多进程场景每个 PID 启动后立即用**局部变量**记录（`PID=$!`），不复用全局变量；`pgrep -f` 模式用括号技巧（`serv[e]r.js`）防自匹配；kill 前用 `lsof -p` 核对 PID 身份。

## 4. 写 `evidence/test-report.md`

```markdown
# 测试报告 — {WID} {title}

- 测试对象：head_commit {sha}（分支 {branch}）
- 测试时间：{ISO}
- 环境状态：可用 / 降级（说明）/ 不可用（说明）
- 测试结论：PASS / FAIL / BLOCKED

## 用例矩阵与结果
| 用例 | 覆盖 AC | 类型 | 结果 | 证据 |
|---|---|---|---|---|
| TC-1 | AC-1 | 正向 | 通过 | 输出摘要 |
| TC-3 | AC-2 | 异常 | 失败 → DEF-1 | 输出摘要 |

## 执行的命令与输出摘要
（命令 + 关键输出摘要，每条 ≤ 2 行；没跑的标“未执行 + 原因”）

## 清理证据
（若启动了服务：每个 PID / 端口；退出证据用 `kill -0 <PID>` 非零 + `lsof -nP -iTCP:<port> -sTCP:LISTEN` 为空 + `pgrep -fl` 无结果；worktree 已 remove + prune）

## 缺陷
| 编号 | 关联 AC / 用例 | 严重度 | 复现步骤 | 期望 | 实际 | 证据 |
|---|---|---|---|---|---|---|
| DEF-1 | AC-2 / TC-3 | major | … | … | … | … |

## 交接项核销
| 编号 | 来源 | 结果 |
|---|---|---|
| D-1（dev） | code-delivery | 已实测：… |

## 遗留风险
（未覆盖的 AC、环境限制、探查发现但未定为缺陷的问题）

## 回归记录（返工后追加）
| 轮次 | head_commit | 结果 | 说明 |
|---|---|---|---|
```

**结论规则**：任一 AC 无通过用例，或存在 major 及以上缺陷 → FAIL；环境不可用导致关键 AC 无法验证 → BLOCKED；其余 PASS。

## 5. 回复调度员

测试结论（PASS / FAIL / BLOCKED）、环境状态、版本、证据、缺陷（DEF-n）、已核销的交接项、给下一棒（发布 / 开发返工）的说明。

## 常见坑速查（来自 lessons）
- **断言来源抽查**：独立核验期望值是否由 AC 推导，标 `assertion_provenance: actual-run|inferred`。
- 独立复跑（worktree 复放 RED、重跑 npm test），不信上棒口头的"绿了"。
- 进程三重证据：`lsof -a -c node`（别 `| grep node`，会误配表头）、`pgrep 'src/serv[e]r.js'` 括号技巧、git status 干净。
- `npm test 2>&1 | grep` 看警告时注意 stdout/stderr 分流（node --test 可能把子进程 stderr 转进 reporter 的 stdout）。
- 构建产物被跟踪的仓库：用 `npm ci` 不用 `npm install`；build 后 `git status` 要干净。
- 前棒遗留的 /tmp 文件别动，报给调度员处理。
- 无 Chrome 等真实环境时，能复现就复现，不能的写"遗留风险待核实"。
- 探索性测试发现的额外问题记入遗留，不开 DEF 除非是本票范围。
