---
name: acceptance-testing
description: "验收测试：先把用例写成结构化契约 evidence/test/cases.json（先用例后执行）并过 lib/test-gate.js 门禁，矩阵由脚本从 cases.json 渲染；执行时逐用例状态经 ticket_test 工具上报（results.json 单一写方，禁止手改）；在 head_commit 上执行单元/集成/端到端与探索性测试，核销开发交来的 D-n 验证项，缺陷编号 DEF-n（与 D-n / R-n 命名空间隔离），多进程用局部变量记 PID + 括号技巧防 pgrep 自匹配，记录命令摘要与清理证据，输出 evidence/test-report.md（S ≤ 5 KB / M ≤ 10 KB）。凡设计用例、执行验收、回归测试时调用。当 dispatcher 派工做 testing 步骤时用。"
---

# 验收测试（Acceptance Testing）

> **进入条件**：工单 step=testing、head_commit 对齐　|　**退出条件**：test-report.md 写完（PASS/FAIL）、D-n 核销表齐全

目标：用证据回答一个问题——**head_commit 是否满足 prd.md 的每一条验收标准**。输出 `evidence/test-report.md`。

## 1. 对齐对象

1. 读 `evidence/prd.md`（验收标准 AC-n、边界与异常 §5；solo 模式无 PRD 时读工单的验收标准）、`evidence/code-delivery.md`（head_commit、测试命令、交给 QA 的验证项 D-n）、`evidence/review.md`（评审提示，若有）。
2. 确认仓库处于 `head_commit`（`git rev-parse HEAD`）；不一致则检出正确提交（不要 pull/merge）。
3. 确认环境：依赖是否安装、需要的服务的可用性。环境不可用 → 记录并回复 BLOCKED（环境不可用不是测试通过）。

## 2. 用例契约（cases.json 权威，先用例后执行）

**机器可读标注纪律**：用例的权威产物是结构化契约 `evidence/test/cases.json`，test-report.md 的用例矩阵**由脚本从它渲染**（不手写表格）；`evidence/test/gate.json` 是门禁的机读结论、`evidence/test/results.json` 是逐用例结果总账，**均不得手改**——results.json 只能经 `ticket_test` 工具写（单一写方），手工破坏会被工具拒读（ERR_BAD_RESULTS）。先写用例、过门禁，再执行。

字段契约（version 1）：`{version:1, ticket, requirement_hash, generated_by, cases:[{id, title, type, priority, covers, preconditions, steps:[{step,action,expected}], automation:{kind,file,testName,reason}}]}`

门禁规则（`autowonder-bundle/lib/test-gate.js` 机检，违者 gate FAIL）：

- schema：type ∈ happy_path|negative|edge_case|exception|regression，priority ∈ P0|P1|P2，automation.kind ∈ unit|integration|api|e2e|manual；每条用例 covers 非空、steps 非空。
- ac_coverage：每条 AC 至少 **1 条正向用例**（type=happy_path）；PRD §5 有对应项的补一条异常/边界用例。
- covers_ac_real：covers 只引 prd.md（无 PRD 读 TICKET.md 验收标准）里真实存在的 `AC-n` 编号。
- case_id_unique：用例 id 唯一（TC-1、TC-2…）。
- case_has_step_expected：每个步骤必须写 `expected`——期望是断言的出处，无出处步骤硬拦。
- manual_reason：kind=manual 必须写 `automation.reason` 说明无法自动化的原因；非 manual 必须给 file 或 testName。

跑门禁（AutoWonder 仓库根目录下；FAIL 就改 cases.json 重跑直到绿）：

```bash
node autowonder-bundle/lib/test-gate.js <workspace根目录> <ticketId>   # 写 evidence/test/gate.json；exit 0 绿 / 1 红
```

矩阵渲染（输出粘进 test-report.md「用例矩阵」节，只补「结果/证据」列）：

```bash
node autowonder-bundle/lib/test-gate.js <workspace根目录> <ticketId> --matrix
```

兼容：工单无 `evidence/test/cases.json`（docs-only/旧票）→ 门禁 skipped 不报错。

## 3. 执行

**逐用例上报（强制步骤，WI-2026-0088）**：每条用例**执行前**上报 `running`，**执行后**按实际结果上报 `passed / failed / skipped`——`failed/skipped` 必须附 `error` 理由，有证据附 `evidence` 路径（相对工单目录），耗时附 `durationMs`。results.json 是唯一结果通道：不上报的用例 finalize 判 missing，绕过工具的手改会被拒读。全部用例终态后跑 `finalize`：**pass=true 才允许写测试结论**；返回的 `matrix`（含状态列结果表）粘进 test-report.md「用例矩阵」节。

```text
ticket_test(workspace=<工作区根>, id=<工单ID>, action=report, caseId=TC-1, status=failed, error="期望 A 实际 B", classification=code, fault="AC-2 计算分支漏判", evidence=["evidence/test/shots/TC-1.png"], durationMs=120)
ticket_test(workspace=<工作区根>, id=<工单ID>, action=finalize)   # 全终态校验 + 渲染结果表 + 报告覆盖核对
```

**失败归因上报（WI-2026-0091 起）**：failed 上报须带归因——`classification`（script|code|env|indeterminate）与 `fault?`（归责说明）。failed 未显式给 classification 时工具按 error 自动建议入库（回执 classificationSource=suggested），显式给即人工覆盖（manual）——机器建议+人工确认双层；期望值不符默认建议 indeterminate（数据可能是脏的，宁交人不误派）。分流与调度员路由一致：code→登 DEF 回 implement；script→**不建 DEF**、调度员回 testing 重派，QA 修脚本后该用例重跑重报（每用例 ≤2）；env→skipped+理由且显式 `classification=env`；indeterminate→不判类，交调度员 blocked。test-report.md 缺陷表增「归因」列（classification/fault）。

**修复护栏（WI-2026-0092 起，script 类修脚本必走）**：修脚本前先把修复前状态存快照 `evidence/test/.snapshots/<caseId>.before/`——脚本文件**必须与当前脚本同名**（含相对子目录路径；异名/改名=无效快照，guard 按 `current_file_missing` 拦截，不会静默放行）+ fix-note.json 登记 `{caseId, root, files, removedAssertions, note}`（root 建议写工单目录绝对路径或 '.'=工单根；**确需删断言先写 removedAssertions 再修**）+ 失败日志 `fail-log.txt`；**每轮只存一次，第二轮不覆盖**。修完必须先过护栏再重跑：

```bash
node autowonder-bundle/lib/test-diff-guard.js --ticket <工单目录> --case <caseId>   # exit 0 过 / 1 拦截 / 2 用法或快照缺失（不写报告文件）
```

五类机械拦截：①新增字面量含失败输出 Received/actual 的值（抄实际值，字符串与数字）②删断言数与登记不符 ③强断言换弱（toBe/toEqual/toStrictEqual/toHaveText/toHaveCount/strictEqual/deepStrictEqual 为强）④新增 .skip/.only/空 `.catch(()=>{})`（含单参 `.catch(e => {})`）⑤改期望字面量（字符串+数字）/删 test()/改测试标题。exit 1 = 本轮修复作废：恢复快照重修（计入每用例 ≤2 轮），**不过不交**；ticket_verify 的 test_integrity 会对快照自动复检，作弊必现形。

**篇幅纪律**：test-report.md 在 S 规模 ≤ 5 KB、M 规模 ≤ 10 KB。只写用例矩阵、命令与输出**摘要**（每条 ≤ 2 行，不贴完整命令行与完整 JSON）、缺陷、结论；不复述 PRD、不贴完整 curl 输出、不解释测试理论。

- 自动化用例（automation.kind≠manual）按 cases.json 的 automation.file/testName 复用仓库已有测试命令（单元/集成），记录命令与输出摘要。
- manual 用例按 cases.json 的步骤手工或脚本验证（curl / 小脚本 / UI 操作），记录步骤与结果；manual 用例的 AC 若因此无自动化覆盖，在遗留风险里说明。
- 探索性测试 15 分钟：典型误用、重复提交、空输入、并发、超长输入。
- **不修代码**；发现缺陷记录为 `DEF-n`（含复现步骤、期望 vs 实际、证据）。**编号命名空间**：`D-n` 是开发交来的验证项，`DEF-n` 是测试发现的缺陷，`R-n` 是评审问题，不得混用。
- **核销交接项**：开发在 code-delivery 里点名交给 QA 的验证项（D-n），逐条实测并在报告里核销。
- **进程纪律**：多进程场景每个 PID 启动后立即用**局部变量**记录（`PID=$!`），不复用全局变量；`pgrep -f` 模式用括号技巧（`serv[e]r.js`）防自匹配；kill 前用 `lsof -p` 核对 PID 身份。

## 4. 写 `evidence/test-report.md`

（「用例矩阵」节由 ticket_test finalize 渲染的 matrix 粘贴——含状态列；或 `--matrix` 渲染用例后按 results.json 补「结果」列。不手写用例与状态，状态以 results.json 为准）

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
| 编号 | 关联 AC / 用例 | 严重度 | 复现步骤 | 期望 | 实际 | 归因 | 证据 |
|---|---|---|---|---|---|---|---|
| DEF-1 | AC-2 / TC-3 | major | … | … | … | code | … |

## 交接项核销
| 编号 | 来源 | 结果 |
|---|---|---|
| D-1（dev） | code-delivery | 已实测：… |

## 遗留风险
（未覆盖的 AC、环境限制、探查发现但未定为缺陷的问题）

## 回归记录（返工后追加）
回归记录表由 `ticket_test finalize` 回执的 `regression` 字段自动生成（轮次 / head_commit / 重跑用例 / 结果四列），照抄进下表，不手拼：

| 轮次 | head_commit | 重跑用例 | 结果 |
|---|---|---|---|

### 定向复测策略（AW-T6）
- 返工后先跑 `ticket_test action=stale` 拿定向复测清单 `rerun`：failed 已修好用例 + case_hash 过期用例（用例定义改动后旧结果不可信）；旧账无 case_hash 不误报。
- 只照清单重跑并逐条 `ticket_test report` 重新上报（同用例覆盖原条目）；不在清单的用例不重跑。
- 全量终验保留：全部修复完 / 发布前仍跑一次全量——**tests_green 全量门禁不放松**，定向复测是执行策略，不是门禁豁免。
- 回归表是账本留存视角：同用例多轮以最终一条为准（head_commit 为该用例最后一次执行的提交）。
```

**结论规则**：ticket_test finalize pass=false（有 running 残留 / missing 未上报 / orphans 清单外）不得写 PASS；任一 AC 无通过用例，或存在 major 及以上缺陷 → FAIL；环境不可用导致关键 AC 无法验证 → BLOCKED；其余 PASS。

## 5. 回复调度员

测试结论（PASS / FAIL / BLOCKED）、环境状态、版本、证据、缺陷（DEF-n）、已核销的交接项、给下一棒（发布 / 开发返工）的说明。

## 常见坑速查（来自 lessons）
- **results.json 单一写方（0088）**：逐用例状态只经 ticket_test 上报；手改 results.json = 造假，工具遇损坏账本直接拒读（ERR_BAD_RESULTS），结论以 ticket_test status/finalize 返回为准。
- **cases.json 是用例权威**：手写矩阵、手改 gate.json 绕过门禁 = 造假；矩阵一律 `--matrix` 渲染，结论以 gate.json 为准。
- **AC 提取防漏（0087 R-3）**：PRD 需逐条列 AC 编号；范围简写（AC1-AC5）虽已支持区间展开（0088 R-3），工单未逐条列 AC 时必须显式传 acIds，防覆盖校验 universe 不完整致假 PASS。
- **断言来源抽查**：独立核验期望值是否由 AC 推导，标 `assertion_provenance: actual-run|inferred`。
- 独立复跑（worktree 复放 RED、重跑 npm test），不信上棒口头的"绿了"。
- 进程三重证据：`lsof -a -c node`（别 `| grep node`，会误配表头）、`pgrep 'src/serv[e]r.js'` 括号技巧、git status 干净。
- `npm test 2>&1 | grep` 看警告时注意 stdout/stderr 分流（node --test 可能把子进程 stderr 转进 reporter 的 stdout）。
- 构建产物被跟踪的仓库：用 `npm ci` 不用 `npm install`；build 后 `git status` 要干净。
- 前棒遗留的 /tmp 文件别动，报给调度员处理。
- 无 Chrome 等真实环境时，能复现就复现，不能的写"遗留风险待核实"。
- 探索性测试发现的额外问题记入遗留，不开 DEF 除非是本票范围。
