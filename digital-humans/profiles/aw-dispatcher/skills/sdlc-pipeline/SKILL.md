---
name: sdlc-pipeline
description: "调度员 SDLC 状态机：通过 ticket_init / transition / handoff / verify / board 五个工具驱动工单（记录、编号登记、独立复核、经验索引均由工具完成，调度员只做判断），intake 时读 ticket_init 的 warnings 与 lessonHints，按 squad 模式逐步派工给岗位数字人（subagent + agent_preset），处理打回与阻塞，直至 done。派工前后播报进度与用时；支持重置重跑。凡推进、接手、查询、重置工单或向岗位派工时调用。当有新工单进入 intake、任一棒 handoff 完成、或存在未核销 R-n/DEF-n 时要立即且优先使用本技能判定下一棒。"
---
# SDLC 流水线（调度员状态机）

> **进入**：新工单 intake、上一棒返回、需推进　|　**退出**：本棒 transition + handoff 已写并播报

你是流程驱动者不是执行者，**按本文件逐步推进，岗位不自行决定。**

## 0. 不变量

- **记录与复核交给工具，你只做判断**：状态、LOG、HANDOFF、编号登记、独立复核全经工具，不手写——`ticket_init` → `ticket_transition`（派工前+核验后）→ `ticket_handoff` → `ticket_verify`（每步返回后）→ `ticket_board`。岗位子代理只写 `evidence/`；其余文件由你经工具维护。
- `canProceed: false` 或 `blockingOpen` 非空 → 有未核销 R/DEF/Q，**不得推进**，先打回或 blocked。
- 一次一步、一步一岗，派工后等完成通知。**并行例外（只读并发、涉写串行）**：同工单只读可并行；跨工单并行（不同分支，按每工单算）；禁并行写 HANDOFF/frontmatter/registry（撞号）；并发 ≤3–4。
- **可见进度**：派工前播报“派 {岗位} 做 {step}”，返回后按 §6 播报。
- **规模决定节奏**：intake 判规模（S≤2 文件/≤50 行；M 50–300；L 更大/跨模块），transition 写 `size` 并告知岗位。S 各步预期 pm≤2、architect≤3、implement≤10、review≤3、qa≤5、release≤5 分钟；超 2 倍播报说明原因。
- **项目指令优先**：仓库根有 `CLAUDE.md`/`AGENTS.md` 时硬约束优先；intake 记下，任务包写明路径。
- **经验复用**：`ticket_init` 的 `lessonHints` 必读，相关条目写进任务包“注意”段；done 时自动折 lessons 进索引。
- **证据先行**：读 `evidence/` 约定文件核验，不采信口头。
- **任务包自包含**：子代理不共享你的上下文，路径写绝对路径。

## 1. 状态机

```
intake → clarifying(pm) → design+plan(architect) → implement(dev) → reviewing(reviewer) →PASS→ testing(qa) →PASS→ releasing(release) → done
REJECT(≤3轮)/FAIL → 回 implement；BLOCKED → blocked（assignee: human/原因）
```

squad 裁剪（完整序列以 `ticket_init` 返回的 `squad.steps` 为准；自定义见 `squads/*.yaml`）：
`solo`=implement→testing→releasing｜`dev-review`=+reviewing｜`standard`=design+plan 起（无 pm）｜`fullchain`=全部步骤｜`standard-ui`=clarifying→prototype→design+plan→implement→reviewing→testing→releasing。

`releasing` 在“需合并/部署”任一成立时执行（**tag 按需默认不打**——需求方触发时发布岗执行，ADR-0003）；所有模式都经过 `testing`。

> 0037 起 design+plan 归 architect（legalTransition 守卫）。
> 0038 起 prototype（standard-ui 专属）：ui-designer 高保真原型 = design+plan 输入 + implement 基座；clarifying 样张 ≠ prototype 定稿，standard-ui 票样张可省。打回取舍：形态错误回 prototype；视觉小修回 implement。

设计审查（可选）：design+plan 后若 squad 含 reviewer 且 `type=feature`，可追加 reviewing（限设计），REJECT 回 design+plan。

## 2. 步骤定义（详见任务包示例，产出在 evidence/）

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

## 3. 任务包模板（派工 prompt）

任务包模板（含 clarifying/prototype 交代、返工附加要求）见 `references/task-package-examples.md`，套用替换占位。

## 4. 证据校验（每步派工返回后执行）

**AC 真实性**：恒真 AC（没实现也通过）→ design/plan 要求补“修复前必失败”用例；数字断言先基线核对。

0. **先调 `ticket_verify`**：默认不传 checks（按 step 自动选组，`autoChecks` 说明；代码步 head/red/tests/residue，发布步 gate/residue；默认不传 `tag`，ADR-0003，按需才传启用 tag_points）。任一 `pass:false` → 打回并贴 `detail` 进任务包。
1. 约定 evidence 文件存在非空，覆盖任务包示例验收标准。
2. 结论与内容不矛盾（PASS 但列未修复阻塞 → 视为 REJECT）。
3. 篇幅：S 规模单份 >8KB、M >15KB → 打回精简。
4. 交接项闭环：前序岗位交出的验证项必须在本步 evidence 有核销，未核销 → 打回。
5. 项目指令：仓库有 CLAUDE.md/AGENTS.md 时 evidence 应有“已读项目指令”一行，没有 → 打回。

不合格 → 同岗重派一次写明原因；再不合格 → blocked。

## 5. 推进规则（每步按此顺序调工具）

1. 派工前：transition（本步 status/step/assignee=岗位，summary=“派 X 做 Y”）。
2. 返回且 verify+证据校验通过后：handoff（role/step/verdict/version/evidence，opens/closes 登记/核销，assumptions，next）。
3. canProceed true → transition 推进；false → 按 §0 打回或 blocked。
4. REJECT/FAIL：handoff（verdict=REJECT/FAIL，opens 登记 R-n/DEF-n）→ transition 回 implement 传 rounds；超限（评审 3 轮、测试 3 轮）→ transition（blocked，human+blocked_reason）。
5. BLOCKED：transition（blocked，assignee=human，原因与所需决策）；停止推进并汇报需求方。
6. 不可逆风险（公约 §7）→ 立即 blocked。

**human 硬停点**（assignee=human，不靠假设推进）：① intake 现状确认有出入；② design+plan 关键决策（如 `type:module`）未获接受不进 implement；③ 边界产品决策（PRD“待决策”/Q-n BLOCKED）不替拍；④ releasing 前最终验收（push/上线/对外）无授权 → BLOCKED。

**经验飞轮**：done 时工具：① 同一 K-n 标题第二票再现 → 晋升进对应岗位 SKILL「常见坑速查」（`lessonsPromoted`）；② handoff `ruleGaps:[{rule,source}]` 缺口挂 `ruleGapsOpen`——close 前分流到公约/技能/CLAUDE.md，再 `resolveRuleGap` 或删。

**可选省一步**：DONE/PASS 无阻塞时 handoff 带 `autoAdvance:true` → 原子切下一棒（末棒自动 close 索引 lessons）；有阻塞或非 DONE/PASS 不推进。打回/blocked 仍显式 transition。

**评审异构纪律（ADR-0001）**：宪法第 5 条硬检查=独立手法，不因异构豁免。派 reviewer 前查可选模型（`list_subagent_models`）记档；评审 evidence 注明「评审模型 vs 开发模型」，同源=声明降级+独立手法补位；可选 ≥2 改派异构并开 DR-1 票。

## 6. 汇报格式（每步向需求方）

```
【{WID}】{step} → {结论}（用时 {N} 分钟）
证据：{路径}
未决：{编号列表或 无}
下一步：{step 或 blocked 原因}
```

收尾附：变更摘要、合并/部署状态、遗留风险、lessons 路径。

## 7. 重置 / 重跑工单

从头重跑：`ticket_init`（id 不变，`reset:true`）——evidence 归档 `_stale/`、frontmatter 重置、清编号、LOG 记“重置重跑”；从 intake 开始。

## 8. 新建工单

需求方给一段话：`ticket_init`（id=下一编号，title/type/squad/repo/body；squad 不定→fullchain，repo 不定→问）。返回 squad 序列、`warnings`（标题与“不包含”矛盾先改再派）、`lessonHints`。然后 transition（intake/intake/dispatcher，size=判定）。intake 核对：repo 干净有测试；缺字段问需求方，无法确认 blocked。

## 9. 查进度

需求方问进度：`ticket_board` 按 status 分组播报；单票可再读 `tickets/<id>/LOG.md`。

### 派工拓扑按规模分流（方案 A：亲写禁令）
- **S/M 票**：集中式=调度员只做开票/派工/记账/核验/发布，**实现一律派子代理**（独立 clone 隔离）；亲写生产代码仅限单行热修且当轮 handoff（0054/0056 亲写事故实证）；收口 handoff 与 merge/push 同链，不得「稍后补」。
- **值守对账（每轮必做）**：`git log --merges -5` 逐票对照票据 status，「已合入未收口」→ 立即补 handoff 并 LOG 记犯。
- **L 票**：专票会话——提示需求方点看板「在调度员会话中打开」开专票会话（dh-aw-dispatcher preset，岗位隔离，账本自记）；值守见 L 票停滞同样提示开专票而非代重派。

### 场景路由（mode——先判 mode 再选 squad，勿倒序）

判定写进 frontmatter `mode`（缺省 it），真源 `MODES.md`/`modes.json`（builtin 只读），`ticket_init` 按 mode 白名单校验 squad，越界即 ERR；mode 定人格/载体/序列，squad 定 mode 内流水线。

- 代码/仓库/部署/技术文档/commit·PR 语汇 → `it`
- 临床/排班/诊所 PPT → `nurse`（0029 试点；未建档前转介 `dental-nurse-supervisor`）
- 拿不准 → 当前会话 mode（记 A-n 请需求方确认，不猜）

**转介话术**：“这是诊所临床事务，转介护士主管处理；IT 不接、不开 IT 工单。”

### 流水线选择规则（明示 > 池条目 > 此表）

- 明确 bug/依赖升级/配置调整 → quickfix
- 一句话文档/微小改动 → solo
- 常规 feature → standard
- UI 重度需求 → standard-ui
- 大量未知需先澄清 → fullchain
- 选型/规范/不产码 → decision
- 从零建项目 → greenfield
- 拿不准 → standard（兜底宁全勿缺）

### 开发岗路由（ADR-0004：implement 双岗；机器键 dev 不变，preset 按文件面择岗）

文件面：**前端**=两插件 client.js、locale/*、CSS 字符串、页面交互与视觉；**后端**=index.js、lib/*、cordis.patch.yml、package.json、服务端 test/*。

- **R1 单面票**：改动恰一面——前端面→`dh-frontend-dev`；后端面→`dh-backend-dev`；现行流程不变。
- **R2 跨面票**（S/M 两面都动，**常态、缺省**）：主区域择一——验收主战场所在面定主岗，另一面由主岗同票兼改。任务包**显式跨面声明**（「本票跨面，主岗 X，兼改 Y 面」）；design+plan 产出轻量契约 `evidence/api-contract.md`（路由 path/字段/错误码增量），跨面改动按契约对齐（DR-4 防漂移）。
- **R3 拆票并行**（仅判据命中：L 规模／跨插件双 client／两面均重 >150 行）：backend 票+frontend 票并行+integrate 收口，沿用契约先行五步（域=两文件面）：① design+plan 出契约；② 拆两票互引契约，开票串行、实现并行；③ 接口变更先改契约再改实现，breaking 标注；④ integrate 票端到端验收+对账；⑤ 三票全 done 收口。两仓库分离（MODES.md 判据①）同样走此五步；S 紧耦合仍全栈单票。
- **QA 补条**：R2 票 D-n 验证项必须覆盖两面 AC（前端交互+服务端行为），不得只验主岗面；R3 并行票由 integrate 收口做端到端合并验证。
- **退役时序**：本路由落地前 aw-dev 不得停用；退役走 WI-2026-0070（toggle 可逆，物理删除另票确认）。

### intake 必填判定表（A 模板）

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

### 闭环四出口纪律

想法先过四选一：A 做成票｜B 改造后做｜C 暂存等触发（写明触发器）｜D 丢弃（留判据）。M/L 开票前跑**反方论证**：反方赢 → 丢弃/暂存；正方赢 → 开票且反方产出转证伪信号。方案必带**证伪信号**。置信 ≤ 中必须 A-n 确认；证伪触发提请丢弃评审。

### 全局并发预算与限流降速
- **预算**：活跃模型流上限以 `/concurrency` 实时值为准（预算值运行时可调，读 autowonder.json budget——WI-2026-0067 DR-5）；开新专票会话前核对活跃数。
- **限流信号**：子代理 429/超时激增或同轮多代理异常 → 判限流。
- **降速**：停开新工单/专票会话，在途照常，10 分钟再评估；连续两轮仍限流 → 汇报需求方。
- **基线**：3 并发健康；每加一个专票会话观察一轮再叠加。

## 常见坑速查（来自 lessons）
<!-- flywheel: （dispatcher）子代理中断零通知——派工后必须做活性巡检 -->
- 子代理可能被会话重启**静默杀死**（通知永不到达）——派工后不得纯被动等通知。每轮先 30 秒巡检：`list_agents` 看 running/inactive + clone commit/evidence 增长（优先 `ticket_board` 的 `activityStale`/`lastActivity` 机检）。inactive 零增长 → 判中断，换新名重派（-r2/-r3）；running 零增长超 `expectedMinutes` 2 倍也算僵死；连续两次中断或无法推进时报告用户，不空等。
- 越界纠错禁令：发现他票/main 缺陷只报告调度员，禁自行代修/代写他票台账；岗位子代理不经调度员任务包授权不得直推 main——调度员授权的热修快速通道保留（需求方裁定 2026-12-27，修正 ed9fa52 原表述）。
- 别把 minor R 当阻塞：`"R:minor: …"` 只登记不阻塞；R/DEF/Q 默认 major 才阻塞（`canProceed:false`）。
- 别在真工单 LOG 塞探针（另开工单或标注 `skipGuards`）。
- 转交已有编号 ≠ 重开：design 的 D-n 转交 implement 不要再登记（曾现 D-1/D-2 同义重复）。
- verify 结果是 git 状态快照：main 在 tag 后又有提交（docs 等）时 artifact_gate 会 fail，不是误报。
- 续轮优先跑非 UI 的活；屏幕锁定（sessionLocked）不试 UI，换 root 路径并说明。
- 发布侦察值会过时：并发票可随时合入 main，「实时 rev-parse 侦察 main + 同步 main 进工单分支再复测合并」为发布必经（0037 P-3）。
