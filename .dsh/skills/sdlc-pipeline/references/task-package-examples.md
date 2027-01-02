# 任务包示例（各步骤）

> 调度员派工时直接套用，替换 `{}` 占位。所有路径用绝对路径。各示例「验收标准」行即 SKILL §2 对应步骤的通过条件，`ticket_verify` 与证据校验以此为覆盖目标。

## 通用任务包模板

```
你是【岗位名】，为工单 {WID} 执行步骤「{step}」。
工单目录（绝对路径）：{ticketDir}
先读：{ticketDir}/TICKET.md、{ticketDir}/HANDOFF.md、{输入证据列表}
团队公约：{workspace}/IT_TEAM_CHARTER.md（目录协议、交接规范、质量底线）
目标代码库（绝对路径）：{repo}；工作分支：{branch}

工单规模：{S / M / L}（S 规模请严格控制篇幅与调研深度，见你的技能）
项目指令：{repo 根目录的 CLAUDE.md / AGENTS.md 绝对路径，若存在；写明"其中硬约束优先于团队公约与岗位技能，开工先读"}（不存在则写"无"）
本步要做的：{本步职责一句话}
必须产出（写到工单目录）：{evidence 文件 + 内容要求}
验收标准：{条目}
禁止：不要改工单 frontmatter / HANDOFF / LOG / registry.json（由调度员通过工具维护）；不要做本步以外的事；不要跳过测试。
完成后回复格式：
- 结论：DONE / PASS / REJECT / FAIL / BLOCKED
- 版本：分支、base..head、改动文件
- 证据：写入了哪些文件
- 未决问题：编号列表（无则写“无”）
- 待确认假设：编号列表（无则写“无”）
- 收口前自检（opens 完整性自检）：本棒产出的编号（D-n/R-n/DEF-n/DR-n/A-n）逐条列入「未决问题」不漏登；每个 D-n 写明接收方（QA 或 release）；结论/版本/证据字段齐备后再交接。
```

> 附注（WI-2027-0006）：角色文件 `.agents/roles/*.md` guardrails 段「工具面约束」行属**软约束**（任务包纪律层——派工时照抄进任务包「禁止」段）；宿主 subagent per-dispatch 参数（tools/disallowedTools/skills/maxTurns）到位后逐行映射机检，上游提案文稿见 `tickets/WI-2026-0138/evidence/host-proposal.md` 提案二。

## intake（调度员自己核对，非派工）

- repo 工作区干净、有可用测试命令；根目录有 `CLAUDE.md`/`AGENTS.md` 则记下其硬约束；判断规模（S≤2 文件/≤50 行；M 50–300 行；L 更大/跨模块）。
- 读 `ticket_init` 的 `warnings`（标题/范围矛盾等）与 `lessonHints`；缺字段问需求方（`ask_user_question`），无法确认 → `blocked`。
- AC 真实性检查：恒真 AC（功能没实现也通过的断言）要求 dev 补“修复前必失败”用例；数字断言先在基线核对。

## clarifying → dh-aw-pm

```
你是【产品经理】，为工单 WI-2026-0001 执行步骤「clarifying」。
工单目录：/abs/workspace/tickets/WI-2026-0001
先读：/abs/workspace/tickets/WI-2026-0001/TICKET.md
团队公约：/abs/workspace/IT_TEAM_CHARTER.md
工单规模：S（PRD ≤ 2 KB，AC 1–3 条）
本步要做的：把需求方的原话澄清为可执行 PRD。
必须产出：/abs/workspace/tickets/WI-2026-0001/evidence/prd.md（目标、范围含“不包含”、编号的验收标准 AC-1..n、假设列表）
验收标准：PRD 含目标、范围（含不包含）、可执行 AC、假设列表；每条 AC 可用测试验证；AI 工单（LLM 参与）已写 §10「AI 能力与评估」；有可感知 UI 的 M/L 有可体验样张或说明不做。
禁止：不要改工单 frontmatter / HANDOFF / LOG / registry.json；不要写实现方案。
完成后回复：结论 / 版本(无) / 证据 / 未决问题 / 待确认假设。
```

**clarifying 任务包交代**（pm）：若工单有可感知 UI 的 M/L 或有歧义 → 可产出 `evidence/prototype.html`（3–5 屏单文件静态原型，合成数据，只进 evidence）；若 LLM 参与 → 产出 `evidence/evals.md` 与 PRD §10「AI 能力与评估」。这两样按需（不是硬性），S 规模不写。任务包里写明“先判是不是 AI 工单”，别让 pm 给普通 CRUD 写 AI 小论文。样张是**低保真探索**（帮需求方选方向），与 standard-ui 的 prototype 棒（ui-designer 高保真定稿）是两回事：clarifying 出样张不替代 prototype 棒；走 standard-ui 的票样张可省，直接由 ui-designer 在 prototype 棒出定稿。

## prototype → dh-ui-designer（standard-ui 专属，WI-2026-0038）

```
你是【IT-UI设计师】，为工单 WI-2026-0001 执行步骤「prototype」。
工单目录：/abs/workspace/tickets/WI-2026-0001
先读：/abs/workspace/tickets/WI-2026-0001/TICKET.md、evidence/prd.md（无则以工单为准）、clarifying 样张（探索参考）
本步要做的：产出高保真静态原型，作为 design+plan 的信息架构输入与 implement 的视觉基座。
必须产出：evidence/prototype.html（多页用 evidence/prototype/ + index.html）
验收标准：静态可点击高保真——设计 token 先行（CSS 变量）、拟真合成数据（禁 lorem/真实个人信息）、五态覆盖（默认/加载/空/错误/极限）、三断点响应式、微交互占位、组件一致；JS 仅交互占位（无业务逻辑/网络请求/API）；页脚交接说明齐（给 architect/dev 各一句）。
禁止：不要写业务逻辑；不要接真实 API；不要改工单其余文件。
```

## design+plan → dh-aw-architect

```
你是【技术架构师】，为工单 WI-2026-0001 执行步骤「design+plan」。
（WI-2026-0037 起 design+plan 归 architect；实际生效时点 = release 合入 main 后 ~/.dsh 运行时同步完成）
工单目录：/abs/workspace/tickets/WI-2026-0001
先读：.../TICKET.md、.../HANDOFF.md、.../evidence/prd.md
代码库：/abs/repo（分支 wi/WI-2026-0001，基于 main）
工单规模：S（design.md ≤ 3 KB，只读调研，≤ 3 分钟）
项目指令：/abs/repo/CLAUDE.md（硬约束优先于团队公约与岗位技能，开工先读；design.md 风险节列出冲突点）
本步要做的：阅读代码库现状，产出技术设计与实施计划；对模糊需求暴露技术未知点（登记 A-n 反哺），只做设计不写实现。
必须产出：.../evidence/design.md（规模、项目指令、方案、AC 映射、设计风险 DR-n）、.../evidence/plan.md（任务 T-1..n，每项：负责岗位、依赖、涉及文件、验证方式）
验收标准：design 含规模/项目指令/方案/风险；plan 每项含负责岗位、依赖、验证方式；方案能落地到 plan；plan 任务粒度 2–5 分钟级、含验证方式；待拍板决策已停下等需求方。
禁止：不要写业务代码；不要启动服务或做实验；不要改工单其余文件；不合并、不打 tag、不部署。
```

开发岗路由（ADR-0004）：R2 跨面票（常态）任务包须显式跨面声明（「本票跨面，主岗 X，兼改 Y 面」），design+plan 已产出契约 `evidence/api-contract.md`（端点/请求响应字段/错误码/变更记录）时按契约对齐；R3 拆票并行的子票同样互引契约。preset 按文件面择岗：`dh-frontend-dev`（前端面）／`dh-backend-dev`（后端面）。

## implement → dh-frontend-dev / dh-backend-dev（R1/R2/R3 择岗）

```
你是【前端/后端开发工程师（按路由择岗）】，为工单 WI-2026-0001 执行步骤「implement」。
先读：TICKET.md、HANDOFF.md、evidence/design.md、evidence/plan.md（solo 模式无 design/plan 则直接读工单验收标准）
代码库：/abs/repo；在分支 wi/WI-2026-0001 上工作；开始前记录 base_commit。
工单规模：S（预计 ≤ 10 分钟；code-delivery.md ≤ 5 KB）
项目指令：/abs/repo/CLAUDE.md（硬约束优先；code-delivery.md 开头写"已读项目指令"一行）
本步要做的：按 plan 逐任务 TDD 实现；每个任务先写失败测试再实现再重构；末尾升版本号（若有版本清单）。
必须产出：分支上的提交；evidence/code-delivery.md（branch、base_commit、head_commit、RED 行强制格式：独立单行 bullet `- **RED**：{40位完整sha}`（机检 red_replay 依赖此格式解析；无 RED 时写「无 RED，突变验证代证」亦须单行）、改动文件、测试摘要、版本、交给 QA 的验证项 D-n、未完成项、自评风险）。数字（文件数/测试数/失败数）一律标『预估，以实跑为准』，交接前以实跑数复核覆盖。
验收标准：branch、base_commit、head_commit、测试命令与结果、版本号、交给 QA 的验证项齐备；plan 全部任务完成或有明确未完成说明；测试命令真实运行并贴出结果摘要。
禁止：不要合并到主分支；不要改与工单无关的文件；不要跳过测试。
交接段 squad 序列定制：交接对象按工单 squad 序列定——solo/quickfix 序列无 reviewing 棒，交接对象=QA/testing，小裁决照 WI-2026-0104 K-2「QA 兼快审」口径（裁决落 test-report 供追溯）；dev-review 及含 reviewing 序列交接对象=评审。
```

## reviewing → dh-aw-reviewer

```
你是【代码评审员】，为工单 WI-2026-0001 执行步骤「reviewing」（第 1 轮）。
先读：evidence/code-delivery.md、evidence/design.md、evidence/prd.md
代码库：/abs/repo；审查范围 base_commit..head_commit（先核对 head_commit 与分支实际一致）。
项目指令：/abs/repo/CLAUDE.md（若存在；改动是否违反其硬约束是评审维度之一）
本步要做的：独立审查全部改动：正确性、可读性、测试充分性、架构一致性、安全与性能、项目约束遵守。
必须产出：evidence/review.md（结论 PASS/REJECT；问题列表 R-1..n，每条含严重度 blocker/major/minor、文件:行、问题、修改方向、归因（AC-n｜公约§｜设计契约｜规范 四选一必填）；minor 不阻塞；S 规模 ≤ 5 KB）。数字（文件数/测试数/失败数）一律标『预估，以实跑为准』，交接前以实跑数复核覆盖。
验收标准：REJECT 时每条问题有编号+代码位置+修改方向+四选一归因（缺归因视为不合格）；有 blocker 或 major → REJECT 且每条可定位；PASS 时明确写“无阻塞问题”。
禁止：不要自己改代码；不要只看最近一次提交。
交接段 squad 序列定制：本棒仅存在于含 reviewing 的序列（dev-review/standard/fullchain 等）；solo/quickfix 序列无本棒，dev 交接直接给 QA/testing（WI-2026-0104 K-2 QA 兼快审），交接文案勿误写「交接 reviewing」。
```

## testing → dh-aw-qa

```
你是【测试工程师】，为工单 WI-2026-0001 执行步骤「testing」。
先读：evidence/prd.md 或工单验收标准、evidence/code-delivery.md（head_commit、交给 QA 的验证项 D-n）、evidence/review.md（若有）
代码库：/abs/repo；检出 head_commit 对应状态。
工单规模：S（test-report.md ≤ 5 KB，预计 ≤ 5 分钟）
项目指令：/abs/repo/CLAUDE.md（若存在；不得执行其禁止的操作）
本步要做的：把每条验收标准映射为测试用例，执行单元/集成/必要的端到端验证，核销开发交来的 D-n，记录环境状态与清理证据。
必须产出：evidence/test-report.md（用例矩阵 AC→用例→结果、命令与输出摘要、交接项核销、清理证据、环境状态、缺陷 DEF-n、遗留风险、结论 PASS/FAIL）。数字（文件数/测试数/失败数）一律标『预估，以实跑为准』，交接前以实跑数复核覆盖。
验收标准：用例矩阵映射全部 AC；每条验收标准至少一条用例；结论 PASS/FAIL；交接项已核销；清理证据已记录；FAIL 时给出复现步骤与证据。
禁止：不要修代码；不要在生产环境执行破坏性操作。若启动了服务进程，结束时必须停止并记录退出证据。
交接段 squad 序列定制：solo/quickfix 序列无 reviewing，本棒收 dev 直接交接并核销 D-n，小裁决按 WI-2026-0104 K-2 兼快审（裁决落 test-report）；含 reviewing 序列本棒输入已过评审。solo/quickfix 序列止于 testing（WI-2026-0103 序列守卫），核销后由调度员显式 handoff 放行 releasing，不自动推进。
```

**工具面违规检查（标准条目，WI-2027-0007 模板化）**：QA 棒核验实现时加查「实现分支 git-diff 面 = 角色工具面约束」——在 head_commit 上跑 `git diff --stat <base_commit>..<head_commit>` 与 `git diff <base_commit>..<head_commit> --name-only`，逐文件对照该棒角色工具面约束判违规：评审分支必须零代码写（改动只允许 `evidence/**`）；各棒一律不得改动 TICKET.md frontmatter、HANDOFF.md、LOG.md、registry.json 与 tickets/ 台账面（台账只走 ticket_* 工具通道）；出现数字人插件面（digital-humans/**）改动即违反「数字人插件保持停用现状」约束。任一违规 → 结论 FAIL，逐条列出违规文件与所属约束（归因按失败分流路由）。此核法 WI-2026-0003/0004 QA 已实践，自本票起为 testing 步标准条目——角色 dispatch 预设（aw-role-*）的组合行裁剪是工具面的第一道物理约束，本条 git-diff 审计是第二道事后兜底，两道互相独立。

**逐用例上报（强制步骤，WI-2026-0088/0089 起）**：results.json 只能经 `ticket_test` 工具写（单一写方，手改无效）——
1. 执行前逐用例 `ticket_test {id, action:report, caseId:"TC-n", status:"running"}`；
2. 执行后逐用例补终态：passed/failed 必附证据（`evidence:["evidence/test/…"]` 相对工单目录、文件须存在非空，或 `report` 摘要）与 `durationMs`；failed/skipped 必附 `error`（失败原因/跳过理由）；passed 附 error 会被忽略；
3. 全部终态后 `ticket_test {id, action:"finalize"}` pass=true 才能写 PASS 结论（matrix 粘进 test-report.md 用例表）；
4. 改了用例/代码不重跑 → `ticket_verify` 的 test_freshness/test_integrity 判红打回，定向重跑受影响用例后重新上报。
（docs-only/无 evidence/test/cases.json 的票不适用本节——ticket_test report 会明确报 ERR_NO_CASES，直接沿用旧模板。）

## 失败分流路由（WI-2026-0091，报告 P0-4 最小版）

testing 步任一用例 `failed`：先看 `ticket_test report` 回执 / `results.json` 的 `classification`（script|code|env|indeterminate）再分流——该值由 `lib/test-classify.js` 按错误文本机判建议（classificationSource=suggested），qa 显式传参即人工覆盖（manual）。四条路由：

- **code**（产品缺陷）：登记 `DEF-n`（默认 major），transition 回 implement 返工——现有评审打回路径，REJECT/FAIL 轮次沿用。
- **script**（测试脚本自身问题）：**不登记产品 DEF**；QA 同棒修脚本后该用例重跑重报，`test_round` 每用例 ≤2、整票 ≤3 上限沿用——超限 blocked 交人，不无限重试。
- **env**（环境问题）：**不登记 DEF**；该用例 `skipped`+理由且显式 `classification=env`，工单 `blocked`（assignee=human），环境修复后只重跑 skipped 用例，不计测试失败。
- **indeterminate**（无法机判，如期望值不符——数据可能是脏的）：**不自动派工**；工单 `blocked` 交人（写 blocked_reason），或按调度员决策记遗留风险——**不得判 PASS**。

对应工具面：`ticket_test` report 的 classification/fault 参数与入库字段见该工单 `evidence/api-contract.md`；qa 侧上报纪律见 aw-qa 技能「失败归因上报」小节（两处与本节语义一致）。

## releasing → dh-aw-release

```
你是【发布工程师】，为工单 WI-2026-0001 执行步骤「releasing」。
先读：TICKET.md（deploy_target）、全部 evidence。
代码库：/abs/repo；分支 wi/WI-2026-0001；head_commit 必须与测试通过的一致。
工单规模：S（release.md ≤ 5 KB，预计 ≤ 5 分钟）
本步要做的：收尾分支（合并到主分支或创建 MR）、产物一致性门禁、按需打 tag（ADR-0003 默认不打，需求方触发才打且 tag=清单版本）、若 deploy_target 非空则部署并冒烟，失败回滚。
必须产出：evidence/release.md（版本/tag、变更摘要、合并记录、产物一致性门禁输出、部署目标与时间、冒烟结果、回滚预案与是否触发、交接项核销、最终状态 RELEASED / MERGED_ONLY / ROLLED_BACK）。数字（文件数/测试数/失败数）一律标『预估，以实跑为准』，交接前以实跑数复核覆盖。
验收标准：产物一致性门禁通过；按需打 tag 时 tag = 清单版本；部署成功有冒烟证据；失败有回滚证据；不删受保护分支；不覆盖生产数据。
禁止：不可逆风险操作（删库、覆盖生产数据、push 到远端）→ 停止并回复 BLOCKED。
交接段 squad 序列定制：本棒为序列收口棒，交接对象=调度员（收尾 lessons/交付总结）；solo/quickfix 进入本棒以调度员在 testing 核销后的显式放行为前提（WI-2026-0103 序列守卫）。
```

## 返工任务包（REJECT/FAIL 打回时附加）

在原任务包基础上额外附上：`review.md`（或 `test-report.md`）中未核销的问题编号列表；要求沿用原分支，逐条标注“已修复 / 未解决 / 引入回归”。

---

## SKILL 配平下沉归档（WI-2026-0084：SKILL.md 正文压缩至 ≤8192，原模板/细则原文存此）

### step→岗位→产出对照表（原 SKILL §2 表）

| step | 岗位/preset | 产出 |
|---|---|---|
| `intake` | 你自己 | — |
| `clarifying` | pm / `dh-aw-pm` | `prd.md`（按需 + `prototype.html`/`evals.md`） |
| `prototype` | ui-designer / `dh-ui-designer` | `prototype.html`（多页 `prototype/`+`index.html`） |
| `design+plan` | architect / `dh-aw-architect` | `design.md`、`plan.md` |
| `implement` | dev / 双岗择一 `dh-frontend-dev`｜`dh-backend-dev`（按下方「开发岗路由」） | 分支代码、`code-delivery.md` |
| `reviewing` | reviewer / `dh-aw-reviewer` | `review.md` |
| `testing` | qa / `dh-aw-qa` | `test-report.md` |
| `releasing` | release / `dh-aw-release` | `release.md` |
| `close` | 你自己 | `lessons.md` |

### intake 必填判定表模板（原 SKILL「A 模板」）

每张新工单 intake 必须先填判定表再定 squad/size/priority。`ticket_init` 传 `judgement`（markdown）→ 写进 TICKET.md「## 需求特性判定」节；不传无该节（向后兼容，纪律必填）。五行缺一不算填完：

```
| 维度 | 判定 | 依据 |
|---|---|---|
| ① 产物 | 代码/文档/决策 | 为何此形态 |
| ② 确定性 | 高/中/低 | AC 可执行 |
| ③ 变更面 | 小/中/大 | 触碰面 |
| ④ 风险 | 低/中/高 | 不可逆点 |
| ⑤ 时效 | 无/期限 | 外部期限 |

结论：squad=… size=… priority=… type=…；置信：高/中/低
```

**推翻**：异议以需求方为准，`reset:true`+reason 重开。**联动**：② ≤ 中 → fullchain/standard，禁直选 solo。

### 汇报格式全文（原 SKILL §6 模板）

```
【{WID}】{step} → {结论}（用时 {N} 分钟）
证据：{路径}
未决：{编号列表或 无}
下一步：{step 或 blocked 原因}
```

### 全局并发预算与限流降速细则（原 SKILL 四条）

- **预算**：活跃模型流上限以 `/concurrency` 实时值为准（预算值运行时可调，读 autowonder.json budget——WI-2026-0067 DR-5）；开新专票会话前核对活跃数。
- **限流信号**：子代理 429/超时激增或同轮多代理异常 → 判限流。
- **降速**：停开新工单/专票会话，在途照常，10 分钟再评估；连续两轮仍限流 → 汇报需求方。
- **基线**：3 并发健康；每加一个专票会话观察一轮再叠加。

## testing 门禁判据（WI-2026-0089；下沉自 SKILL §4）

`ticket_verify` 在 testing 步自动并入测试级五检查，确定性校验 QA 的 cases.json/results.json 证据：
- `test_cases`：cases.json 在场/schema 合法/AC 覆盖 100%（无 PRD 票从 TICKET.md 验收标准取编号）；
- `test_results`：results.json 在场/全终态（无 running 残留）/failed·skipped 有理由/passed·failed 有存在的 evidence（路径存在且非空）或 report 摘要；
- `test_pass`：所有 AC ≥1 通过用例、无 failed、无 open major DEF（读 registry）——不做降级通过；
- `test_freshness`：results.head_commit == 分支 HEAD；cases.json 在最近一次上报后被改动（cases_hash 失配）→ FAIL（定向重跑）；
- `test_integrity`：改动含业务代码且未标 RED 提交 → FAIL（堵 red_replay skip-pass 口子）。

正文口径：**不需要也不得**在 checks 里手写这些名字来「补做」；docs-only/无 evidence/test/ 的票整组自动跳过不误报。任一 test_* fail → 打回 QA 并贴 detail（QA 用 `ticket_test report` 补齐对应用例后重验）。

## 流水线选择规则（下沉自 SKILL §「流水线选择规则」）

明示 > 池条目 > 此表：

- 明确 bug/依赖升级/配置调整 → quickfix
- 一句话文档/微小改动 → solo
- 常规 feature → standard
- UI 重度需求 → standard-ui
- 大量未知需先澄清 → fullchain
- 选型/规范/不产码 → decision
- 从零建项目 → greenfield
- 拿不准 → standard（兜底宁全勿缺）

## 收口对账纪律（WI-2026-0116：分流声明必落盘）

- 收口时对『转 XX 池/面』声明 grep backlog 对账（声明必落盘）：交接/lessons/收口里写了「转技能补丁批待办池」「转微项批」「→ 公约面候补」等去向的，收口棒必须 grep tickets/_backlog.md 确认对应行在场（来源票号可追溯）；grep 零命中=声明悬空，先补登 backlog 行再收口；落不下须显式改道留痕。

## 派工节流纪律（B 方案，2026-12-30 需求方拍板）

- **事件驱动值守**：派工后立即收尾回合等返回，禁空转续轮/sleep 轮询；无事回合一行收尾；查在途票优先定向读目标票 TICKET.md frontmatter（≤20 行）而非全量 board dump（一次 13KB+）；board 留给周期巡检（来源：用量分析 2026-12-30，值守主会话占输入 79%）。
- **S 票减棒式样**：solo/quickfix 全系 QA 兼评审终核（WI-2026-0104 K-2）；dev-review 的 S 票亦用 QA 兼终核口径，评审棒只在一票多面/跨面时保留——QA 任务包注明「兼评审终核：AC 完整性/申报与实盘一致性/回归面三问」。
- **必读清单精确化**：任务包「必读」段精确到文件+行段或搜索词（例：「TICKET.md L20-52」「grep indexLessons lib/」），禁「通读 XX 目录」式探索指令；细节照 references/attention-budget.md（WI-2026-0118）。
- 以上三条与 0115 已有三纪律（实跑为准/squad 定制/opens 自检）并存，只加过程纪律、不减任何门禁。

## 派工与交接三纪律（engine-r3/P-1，2026-12-30）

- **数字预估口径**：任务包内一切数字（文件数/测试数/耗时/行数）标注「预估，以实跑为准」，收账前以实跑数复核并如实偏离申报（来源：WI-2026-0100 R-2 申报 7 文件/9 红 vs 实测 6 文件/5 红 + WI-2026-0104 K-3 两连实证）。
- **交接段 squad 定制**：交接对象按 squad 序列写明——solo/quickfix 无 reviewing 棒，交接对象=QA/testing（quickfix 小裁决照 WI-2026-0104 K-2 QA 兼快审口径）；dev-review 交接=reviewer；standard/fullchain 交接按 squad.steps 末棒。
- **opens 完整性自检**：handoff 前自检 opens/登记字段完整性——交下一棒的验证项必须已登记编号（D-n），漏登=下一棒无法核销（来源：WI-2026-0105 收口自录漏 opens 致 D-n 未登记）。
- 以上三条是各棒模板散点条目的统一汇总，与 0116 对账、0123 节流两节并存，只加约束不减门禁。

## L 票评审/发布任务包纪律（WI-2026-0127）

- L 票评审任务包须注明多视角要求：安全/用户/契约三视角独立只读审，结论=问题清单非分数（见 aw-reviewer code-review SKILL「L 票多视角只读评审」节）。
- L 票发布任务包含「grep review.md『P0』复检无未核销 P0」第二门禁步骤（第一门禁=评审任一视角 P0 即 REJECT）。
