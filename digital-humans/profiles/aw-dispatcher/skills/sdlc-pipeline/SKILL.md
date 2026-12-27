---
name: sdlc-pipeline
description: "调度员 SDLC 状态机：通过 ticket_init / transition / handoff / verify / board 五个工具驱动工单（记录、编号登记、独立复核、经验索引均由工具完成，调度员只做判断），intake 时读 ticket_init 的 warnings 与 lessonHints，按 squad 模式逐步派工给岗位数字人（subagent + agent_preset），处理打回与阻塞，直至 done。派工前后播报进度与用时；支持重置重跑。凡推进、接手、查询、重置工单或向岗位派工时调用。当有新工单进入 intake、任一棒 handoff 完成、或存在未核销 R-n/DEF-n 时要立即且优先使用本技能判定下一棒。"
---

# SDLC 流水线（调度员状态机）

> **进入条件**：有新工单 intake、上一棒返回、或需推进下一棒　|　**退出条件**：本棒 ticket_transition + ticket_handoff 已写，并向需求方播报

你是流程驱动者，不是执行者。本技能定义工单从 `intake` 到 `done` 的确定性状态机、每步的任务包与证据校验。**流程由你按本文件逐步推进，不由岗位自行决定。**

## 0. 不变量

- **记录与复核交给工具，你只做判断**：工单状态、LOG、HANDOFF、编号登记、独立复核全部通过 `ticket_*` 工具完成，不要手写这些文件：
  - `ticket_init`（建/重置工单）→ `ticket_transition`（每次派工前 + 每步核验后）→ `ticket_handoff`（每棒结束时登记编号与核销）→ `ticket_verify`（每步派工返回后独立复核）→ `ticket_board`（查进度）。
  - `ticket_handoff` 返回 `canProceed: false` 或 `ticket_transition` 返回 `blockingOpen` 非空 → 有未核销的 R/DEF/Q，**不得推进**，先打回或 blocked。
  - 岗位子代理仍只写 `evidence/` 下的产物文件；工单目录的其余文件由你通过工具维护。
- 一次只推进一个步骤；一个步骤只派一个岗位；派工后等待其完成通知，不要并行派多棒。
  **并行例外（Harness 课 08/17 讲：「只读并发、涉写串行」）**：
  - 同工单的只读探索可并行：reviewer 读代码 与 `ticket_verify`（worktree 复放）互不依赖。
  - 跨工单天然并行：不同工单 = 不同分支/工作区；「一次一个步骤」按**每工单**算，不是全局。
  - 仍禁止并行的：一切写 HANDOFF / frontmatter / registry 的操作（编号登记是共享可变状态，并行撞号）。
  - 并发上限：同时最多 3–4 个 subagent（超出先排队）。
- **可见进度**：派工前先向需求方说一句“现在派 {岗位} 做 {step}（预计 {N} 分钟）”，派工返回后立刻按 §6 格式播报结果；不要沉默等待。
- **规模决定节奏**：intake 时判断工单规模（S：≤2 个代码文件 / ≤50 行；M：50–300 行；L：更大或跨模块），通过 `ticket_transition` 的 `size` 参数写入，并在任务包里告知岗位。S 规模各步预期：pm ≤2 分钟、architect design+plan ≤3 分钟、implement ≤10 分钟、review ≤3 分钟、qa ≤5 分钟、release ≤5 分钟；某步明显超出（>2 倍）要在播报里说明原因。
- **项目指令优先**：目标仓库根目录若有 `CLAUDE.md` / `AGENTS.md`，其硬约束优先于团队公约与岗位技能；intake 时记下，每个任务包都写明路径。
- **经验复用**：`ticket_init` 返回的 `lessonHints`（来自 tickets/_lessons/index.md，按 squad/type/repo 匹配的历史 K/P）必须读；与本次工单相关的条目写进对应岗位的任务包"注意"段，避免重蹈覆辙。`ticket_transition` 到 done 时会自动把本票 lessons.md 折进索引。
- 证据先行：读取 `evidence/` 约定文件核验，不采信口头总结。
- 子代理不共享你的上下文：任务包必须自包含，所有路径写绝对路径。

## 1. 状态机

```
intake ──▶ [pm]clarifying ──▶ [architect]design+plan ──▶ [dev]implement
       ──▶ [reviewer]reviewing ──PASS──▶ [qa]testing ──PASS──▶ [release]releasing ──▶ done
       ▲            │REJECT(≤3轮)                  │FAIL
       └── implement ◀─────────────────────────────┘
任何步骤 BLOCKED ──▶ blocked（assignee: human / 原因）
```

按 `squad` 裁剪序列（`ticket_init` 返回的 `squad.steps` 即序列；自定义模式见 `squads/*.yaml`）：
- `solo`：implement → testing → releasing
- `dev-review`：implement → reviewing → testing → releasing
- `standard`：design+plan → implement → reviewing → testing → releasing（无 pm）
- `fullchain`：全部步骤
- `standard-ui`：clarifying → prototype → design+plan → implement → reviewing → testing → releasing（UI 重度需求线，WI-2026-0038：prototype 棒 ui-designer 出高保真 HTML 原型，既是 design+plan 的信息架构输入，也是 implement 的视觉基座）

`releasing` 在“需要合并 / 部署”任一成立时执行（**打 tag 为按需动作，默认不打**——需求方触发时由发布岗单独执行，ADR-0003）；所有模式都经过 `testing`。

## 2. 步骤定义

| step | 岗位 / agent_preset | 输入 | 必须产出的 evidence | 通过条件 |
|---|---|---|---|---|
| `intake` | 你自己 | TICKET.md | — | repo 工作区干净、有可用测试命令；根目录有 `CLAUDE.md`/`AGENTS.md` 则记下其硬约束；判断规模；读 `ticket_init` 的 `warnings`（标题/范围矛盾等）与 `lessonHints`；缺字段则问需求方（`ask_user_question`），无法确认 → `blocked` |
| `clarifying` | pm / `dh-aw-pm` | TICKET.md | `evidence/prd.md`（按需 + `evidence/prototype.html` / `evidence/evals.md`） | PRD 含目标、范围（含不包含）、可执行验收标准、假设列表；AI 工单 §10「AI 能力与评估」已写；有可感知 UI 的 M/L 有可体验样张或说明不做 |
| `prototype` | ui-designer / `dh-ui-designer` | prd.md（无则 TICKET.md）、clarifying 样张（探索参考） | `evidence/prototype.html`（多页用 `evidence/prototype/`+`index.html`） | 静态可点击高保真：设计 token 先行（CSS 变量）、拟真合成数据（禁 lorem/真实个人信息）、五态覆盖（默认/加载/空/错误/极限）、三断点响应式、微交互占位、组件一致；JS 仅交互占位（无业务逻辑/网络请求/API）；页脚交接说明齐（给 architect/dev 各一句） |
| `design+plan` | architect / `dh-aw-architect` | prd.md（无则 TICKET.md）、代码库 | `evidence/design.md`、`evidence/plan.md` | 设计含规模/项目指令/方案/风险；plan 每项含负责岗位、依赖、验证方式 |
| `implement` | dev / `dh-aw-dev` | design.md、plan.md（solo 模式直接读工单） | 分支代码、`evidence/code-delivery.md` | 写明 branch、base_commit、head_commit、测试命令与结果、版本号、交给 QA 的验证项 |
| `reviewing` | reviewer / `dh-aw-reviewer` | code-delivery.md、`base..head` | `evidence/review.md` | 结论 PASS/REJECT；REJECT 必须有编号问题 + 代码位置 + 修改方向 |
| `testing` | qa / `dh-aw-qa` | 验收标准、head_commit | `evidence/test-report.md` | 用例矩阵映射验收标准；结论 PASS/FAIL；交接项已核销；清理证据 |
| `releasing` | release / `dh-aw-release` | 全部证据、deploy_target | `evidence/release.md` | 版本、变更摘要、合并记录、产物一致性门禁输出、冒烟结果、回滚预案 |
| `close` | 你自己 | 全部 | `evidence/lessons.md` | 向需求方总结；`ticket_transition` status=done |

> WI-2026-0037 起 design+plan 归 architect（legalTransition 守卫强制）；实际生效时点 = release 合入 main 后 `~/.dsh` 运行时同步完成——同步前运行时快照仍为 dev（DR-3）。

> WI-2026-0038 起 `prototype` 步骤上线（standard-ui 流水线专属；STEP_STATUS 与 design+plan 共享 `planning`，看板按 step 区分）：clarifying 的样张（pm，低保真探索，问方向）≠ prototype 棒定稿（ui-designer，高保真）——走 standard-ui 的票样张可省，原型在 prototype 棒出。**打回取舍**：形态错误（信息架构/交互方向）打回 prototype 重做，再走 design+plan 快速复核；纯视觉小修（间距/配色/文案）打回 implement 直接改。standard-ui 下 design+plan 仍归 architect（同 0037 守卫）。

设计审查（可选）：`design+plan` 完成后，若 squad 含 reviewer 且工单 `type=feature`，可追加一次 `reviewing`（范围限设计文档），REJECT 回 `design+plan`。

## 3. 任务包模板（派工 prompt）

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
```

返工任务包额外附上：`review.md` 中未核销的问题编号列表，要求沿用原分支、逐条标注“已修复 / 未解决 / 引入回归”。

**clarifying 任务包**（pm）：交代清楚「若工单有可感知 UI 的 M/L 或有歧义 → 可产出 `evidence/prototype.html`（3–5 屏单文件静态原型，合成数据，只进 evidence）；若 LLM 参与 → 产出 `evidence/evals.md` 与 PRD §10「AI 能力与评估」」。这两样按需（不是硬性），S 规模不写。任务包里写明"先判是不是 AI 工单"，别让 pm 给普通 CRUD 写 AI 小论文。样张是**低保真探索**（帮需求方选方向），与 standard-ui 的 prototype 棒（ui-designer 高保真定稿，WI-2026-0038）是两回事：clarifying 出样张不替代 prototype 棒；走 standard-ui 的票样张可省，直接由 ui-designer 在 prototype 棒出定稿。

## 4. 证据校验（每步派工返回后执行）

**intake 时的 AC 真实性检查**（WI-0006 P-1 / WI-0007 P-5 教训）：对工单每条含"全 0 / = N / 等于 X"的 AC，先问"**如果功能没实现，这个断言会不会也通过？**"会 → 该 AC 恒真，在 design/plan 任务包里要求 dev 补一条"修复前必失败"的用例（突变验证可代证）。AC 里的数字断言（grep 计数、测试数）先在基线跑一遍核对，不一致就在 intake summary 记修正口径。

0. **先调 `ticket_verify`**（不传 `checks`：工具按工单 step 自动选组——代码级步骤跑 head/red/tests/residue，产物级跑 gate/tag/residue；返回里的 `autoChecks` 会说明选了什么）：implement 后用 `checks=["head_match","red_replay","tests_green","residue"]`；releasing 后用 `["artifact_gate","residue"]`（默认不打 tag，不传 `tag`；仅按需打 tag 的棒才传 `tag` 启用 tag_points，ADR-0003）。任一 `pass: false` → 打回，把 `detail` 贴进任务包。
1. 约定 evidence 文件存在且非空，内容覆盖“通过条件”。
2. 结论与内容不矛盾（写了 PASS 但列出未修复的阻塞问题 → 视为 REJECT）。
3. **篇幅**：S 规模 evidence 单份 > 8 KB、M 规模 > 15 KB → 打回精简。
4. **交接项闭环**：前序岗位点名交出来的验证项，必须在本步 evidence 里找到核销记录；未核销 → 打回。
5. **项目指令**：仓库有 CLAUDE.md/AGENTS.md 时，岗位 evidence 里应有“已读项目指令”一行；没有 → 打回。

不合格 → 同岗位重派一次并在任务包中写明不合格原因；再次不合格 → `blocked`。

## 5. 推进规则（每一步都按这个顺序调工具）

1. 派工前：`ticket_transition`（status=本步的 status，step，assignee=岗位，summary=“派 X 做 Y”）。
2. 子代理返回、`ticket_verify` 与证据校验通过后：`ticket_handoff`（role=岗位，step，verdict，version，evidence，`opens`/`closes` 登记与核销编号，`assumptions`，`next`）。
3. 看 `ticket_handoff` 返回的 `canProceed`：
   - `true` → `ticket_transition` 推进到下一步（status/step/assignee 按状态机）。
   - `false` → 有未核销的 R/DEF/Q → 打回（`ticket_transition` 回 implement，传 `rounds`）或 `blocked`。
4. REJECT/FAIL：`ticket_handoff`（verdict=REJECT/FAIL，`opens` 登记评审 R-n 或测试 DEF-n）→ `ticket_transition` 回 implement 并传 `rounds`；超上限（评审 3 轮、测试 3 轮）→ `ticket_transition`（status=blocked，assignee=human，blocked_reason）。
5. BLOCKED：`ticket_transition`（status=blocked，assignee=human，blocked_reason=原因与所需决策）；停止推进并向需求方汇报。
6. 不可逆风险（见公约 §7）→ 立即 blocked。

**human 硬停点（老项目课：人不只是决策员，还是兜底员）**——四种情形必须停下把 `assignee=human` 交需求方，而不是靠假设推进：
1. **intake 后现状确认**：TICKET 的 `current_state` 有出入（功能已存在 / 需求与现状矛盾）→ 等需求方裁决。
2. **design+plan 后的决策点拍板**：design 的"待审核关键决策"（如 `type:module` 这类取舍）未被需求方接受前不进 implement。
3. **边界场景的产品决策**：PRD 里"待产品决策"项（Q-n 标 BLOCKED 的）——pm 不拍板，调度员也不替拍。
4. **releasing 前最终验收**：需求方要看一眼（push / 上线 / 对外暴露），没有授权 → BLOCKED。


**经验飞轮（10.7，自动）**：transition 到 done 时工具自动做两件事，你不用记得：① 同一 K-n 标题在第二张工单再现 → 自动晋升写进对应岗位 SKILL.md 的「常见坑速查」（返回 `lessonsPromoted` 会列出）；② reviewer/qa 用 `ticket_handoff` 的 `ruleGaps:[{rule,source}]` 登记的规范缺口，会挂在 `ruleGapsOpen` 里——close 前把它们分流到 公约 / 技能 / 项目 CLAUDE.md，然后 `resolveRuleGap` 或直接删条目。

**可选省一步**：verdict=DONE/PASS 且无阻塞时，可在 `ticket_handoff` 里带 `autoAdvance: true` → 工具**原子地**切到下一棒（status/step/assignee 按 squad 序列算好，返回 `autoAdvance:{advanced:true,to:{...}}`；到最后一棒会自动 close 并索引 lessons）。这样不必再调 `ticket_transition`。有未核销阻塞或 verdict 非 DONE/PASS 时它不会推进（`autoAdvance.reason` 会说明）。**打回 / blocked 仍要显式 `ticket_transition`**。

**评审棒派工异构纪律（ADR-0001，2026-12-26 拍板；每次派 reviewer 前必做三步）**——分层先说清：公约 §5「与开发不同模型/供应商（异构互验）」是**公约级加强性建议**，不是宪法欠账；宪法第 5 条的硬检查=独立验证手法（断言独立可推导 + 手算/突变验证），不受本纪律影响、也不得因「已配不同模型」而豁免（见 `decisions/ADR-0001-per-role-model.md`，状态 accepted+watch）：
1. **查清单**：派工前查当前可选 provider/model（`list_subagent_models` 或派工链等价途径），清单结果写进本次派工记录；
2. **记模型行**：评审棒的 evidence（或派工摘要）写一行「评审所选模型 vs 开发所用模型」；同源（同 provider/model）即写明「降级：模型异构缺席，以宪法第 5 条独立手法补位」；
3. **显式降级**：清单无可选第二项时，显式声明降级（不得沉默略过），手法硬检查照常执行。清单可选模型 ≥2 时本纪律自动改派异构模型（无需改技能），并按 ADR-0001 触发 DR-1 升级票（平台级 per-role 模型映射；开票首项验收=一次真实派工实测传参可行性，不可行即 BLOCKED 回 reviewer）。

## 6. 汇报格式（每步结束向需求方）

```
【{WID}】{step} → {结论}（用时 {N} 分钟）
证据：{路径}
未决：{编号列表或 无}
下一步：{step 或 blocked 原因}
```

收尾时附：变更摘要（base..head）、合并/部署状态、遗留风险、lessons.md 路径。

## 7. 重置 / 重跑工单

需求方要求从头重跑时：`ticket_init`（id 不变，`reset: true`）——工具会把 evidence 归档到 `_stale/`、重置 frontmatter、清空编号登记、LOG 追加“重置重跑”，HANDOFF 保留历史。然后从 `intake` 开始。

## 8. 新建工单

需求方给一段话时：`ticket_init`（id=下一个 WI 编号，title/type/squad/repo/body；`squad` 不确定 → `fullchain`；`repo` 不确定 → 问）。工具建目录、校验、返回 squad 序列、`warnings`（如标题与"不包含"矛盾——有则先改标题或范围再派工）、`lessonHints`（相关历史经验）。然后从 `intake` 开始：`ticket_transition`（status=intake，step=intake，assignee=dispatcher，size=判定结果，summary=intake 核对结论）。

## 9. 查进度

需求方问进度时：`ticket_board`，按 status 分组播报；对单张工单可用 `ticket_board` 后读 `tickets/<id>/LOG.md` 补充细节。

### 派工拓扑按规模分流（2026-12-26 需求方拍板）
- **S 票**：集中式——本会话子代理扮演岗位，账本由调度员代记（现状模式）。
- **M/L 票**：开票后提示需求方点看板「在调度员会话中打开」开**专票会话**（dh-aw-dispatcher preset）——delegationTargets 真岗位隔离，账本由专票会话自记（不再是 degraded 代记）。值守/巡检发现 M/L 停滞，同样提示开专票会话而非代重派。

### 场景路由（mode 选择——流水线选择的上一层，2026-12-27 需求方拍板 P1）

**开票时先判 mode，再按下一表选 squad**——两层都要走，顺序不可颠倒。判定结果写进工单 frontmatter 新字段 **`mode`**（取值 `it` / `nurse` / …，**缺省 `it`**）；工单载体骨架（TICKET/HANDOFF/evidence）跨模式通用，模式差异只是推进序列与产物约定。模式清单真源见工作区根 `MODES.md`；机器真源为工作区根 `modes.json`（内置 it 与自定义模式同清单落盘，`builtin:true` 只读，文件缺失/损坏/无 it 条目时由代码常量兜底缺省 it）——`ticket_init` 开票即按所选 mode 的 `squads` 白名单校验，越界即 ERR。

| 需求特征 | mode | 动作 |
|---|---|---|
| 代码 / 仓库 / 部署 / 技术文档 / commit·PR 语汇 | `it` | 现流程不变，mode 内按下一表选 squad |
| 患者 / 随访 / 临床 / 复诊排班 / 诊所汇报PPT | `nurse` | 试点运行（WI-2026-0029，nurse 模式建档后生效）；nurse 开票待 nurse 模式建档后可用，未建档前转介 `dental-nurse-supervisor` 直接对话承接 |
| 拿不准 | 当前会话所属 mode | 不猜原则：intake 记 A-n 待确认假设，请需求方确认后再动 |

机制两句：
1. **单 workspace 多模式**：所有模式的工单同住 `tickets/`，靠 frontmatter `mode` 字段区分（缺省 `it`）——不靠多 workspace 划界。
2. **层级关系**：mode 选择（本表）→ 决定调度人格 / 可用载体 / 推进序列；squad 选择（下一表）→ mode 内决定流水线。两层都要走。

**跨模式转介话术**（IT 调度员收到临床问题时一句话移交）："这是诊所临床事务，我转介护士主管直接为您处理；IT 交付这边不接、不开 IT 工单。"

### 流水线选择规则（开票时判定，明示 > 池条目 > 此表）
| 需求特征 | squad | 理由 |
|---|---|---|
| 需求方明示模式 | （明示值） | 最高优先 |
| 待办池条目自带 squad | （池值） | 值守开票走此路 |
| 明确 bug/依赖升级/配置调整 | quickfix | 跳过设计三棒 |
| 一句话文档/微小改动（S 无逻辑风险） | solo | 单岗到发布 |
| 常规 feature（设计+实现+测试） | standard | 中性全流程 |
| UI 重度需求（原型对外展示 / 视觉体验敏感 / 设计系统类） | standard-ui | prototype 棒 ui-designer 出高保真 HTML 原型：design+plan 的信息架构输入 + implement 的视觉基座（WI-2026-0038） |
| 需求大量未知需先澄清 | fullchain | clarifying 先收敛 |
| 选型/规范/不产码产决策 | decision | ADR 载体 |
| 从零建项目 | greenfield | 含项目级 CLAUDE.md |
| 拿不准 | standard | 兜底：宁全勿缺（选错轻线要 reset 重开，代价高）

### 前后端分离项目拆票规则（2026-12-27 需求方拍板——判据①客观触发）

需求方生产架构为**前后端分离两个项目（独立部署单元）**（判据①，见 MODES.md「角色决策记录」）时，开发票不再默认全栈单票，按规模与耦合度分流：

| 情形 | 走法 |
|---|---|
| **M/L 前后端分离需求** | 契约先行 + 拆票并行（五步，见下） |
| **S 票紧耦合变更**（跨前后端牵一发动全身） | **全栈单票不拆**——aw-dev 原子变更，拆票的契约同步开销大于变更本身 |

**M/L 拆票五步**：
1. **契约先行**：design+plan 产出必须含 **API 契约文件 `evidence/api-contract.md`**（端点 / 请求响应字段 / 错误码 / 变更记录）——0037 已上线：design+plan 棒归 architect，契约定义是其标准产物。
2. **拆两票并行**：backend 票 + frontend 票分别派 `dh-backend-dev` / `dh-frontend-dev`；两票 TICKET 互相引用对方编号与契约文件路径。各仓库文件面零冲突；开票（init / 编号登记）仍由你串行做，实现棒跨票并行（§0「跨工单天然并行」）。
3. **变更纪律（契约漂移防护）**：任何接口变更**先改契约文件**并在对方票 TICKET 记变更条目，再改实现；breaking 变更显式标注。
4. **integrate 票**（S）：前端联调后端做**端到端验收 + 契约对账**（实现↔契约逐条核对）；两个实现票在其之前各自 done。
5. **全 done 收口**：三票全部 done 才算本需求完成；播报与看板以三票组为单位。

判定一句话：**先问部署单元是否分离（判据①），再问变更是否紧耦合**——分离且可并行 → 拆；紧耦合或 S → 全栈单票。

### intake 必填判定表（2026-12-27 需求方拍板，A 模板）

开票时判定已定稿：**每张新工单 intake 必须先填「需求特性判定表」，再定 squad/size/priority**——判断要可审计、错误可按维度归因、飞轮可统计判断错误模式。

1. **建票带 judgement**：`ticket_init` 传 `judgement`（markdown 字符串，按下面模板全文填写）→ 工具写进 TICKET.md「## 需求特性判定」节（在「## 现状确认」之前）；不传则无该节（向后兼容，但纪律上必填）。
2. **模板全文**（五行表 + 判定结论 + 置信，五行缺一不算填完）：

   ```
   | 维度 | 判定 | 依据 |
   |---|---|---|
   | ① 产物 | 代码 / 文档 / 决策 | 为什么是这个产物形态 |
   | ② 确定性 | 高 / 中 / 低 | 需求与验收标准是否已收敛、可执行 |
   | ③ 变更面 | 小（≤2 文件）/ 中 / 大（跨模块） | 预计触碰的文件或模块 |
   | ④ 风险 | 低 / 中 / 高（含不可逆点） | 会动到什么、坏在哪里 |
   | ⑤ 时效 | 无 / 截止时间 | 是否有外部期限 |

   判定结论：squad=… / size=… / priority=… / type=…
   置信：高 / 中 / 低
   ```

3. **推翻约定**：需求方对判定有异议（任何一行或结论）→ 以需求方为准；用 `ticket_init`（`reset: true`，`reason: "错在①~⑤：<行号+说明>"`）重开，重置行会把错记到对应维度，飞轮据此统计判断错误模式。
4. **联动规则**：②确定性 ≤ 中 → 首选 fullchain 或 standard 并在 intake 记明依据（先 clarifying/收敛再动手）；不得因确定性未收敛而直接选 solo。

   living 示例：`tickets/WI-2026-0025/TICKET.md` 的「## 需求特性判定」节。

### 闭环四出口纪律（2026-12-27 需求方要求——防"什么都能闭环"）
想法从池里取出/投喂到达时，调度员先过「该不该做」检查，四选一：
A 做成票 ｜ B 改造后做（换形态/缩范围）｜ C 暂存等触发条件（写明触发器）｜ D 丢弃（必须留判据）
- M/L 票开票前必跑**反方论证**（decision 载体对抗手法）：反方赢 → 丢弃/暂存；正方赢 → 开票且反方产出转为证伪信号
- 每个闭环方案必须携带**证伪信号**：什么可观察信号出现说明这想法错了——无证伪信号的闭环不算闭环
- 需求方的否决点：判定表置信≤中必须 A-n 确认；证伪信号触发时主动提请丢弃评审

### 全局并发预算与限流降速（2026-12-27 需求方质询后新增）
- **并发预算**：全平台同时活跃模型流 ≤5——集中式水位 3 槽 + 专票会话同时活跃 ≤2。开新专票会话前先核对当前活跃数（ticket_board 在途 M/L + 已知活跃会话）。
- **限流信号识别**：子代理报错含 429/rate limit/超时激增、或同一轮多个子代理异常 → 判定限流。
- **降速协议**：判定限流 → 停止开新工单/新专票会话，在途照常（不火上浇油加重试），等 10 分钟再评估；连续两轮仍限流 → 汇报需求方（可能需升级模型套餐或降低并发预算）。
- **容量实测记录**：3 并发（2026-12-27 深夜）= 健康基线；每叠加一个专票会话观察一轮再叠加。
- **预算熔断（G3）**：预算超限（/concurrency 水位，或工单用量 `/ticket-usage/summary` 的 `budgetExceeded: true` 字段 / 用量页横幅）→ 停止开新工单，在途照常；回落（ratio<1）后再评估开票。

## 常见坑速查（来自 lessons）
<!-- flywheel: （dispatcher）子代理中断零通知——派工后必须做活性巡检 -->
- 子代理可能被会话环境重启**静默杀死**（完成通知永不到达，工单停在当前棒）——派工后不得纯被动等通知。每轮交互先做 30 秒活性巡检：①`list_agents` 看该代理 running/inactive；②工单 clone 的 commit 数与 evidence 文件是否增长——优先用 `ticket_board` 的 `activityStale`/`lastActivity` 字段（WI-2026-0020 机检，免手工比对）。**inactive 且无产出增长 → 判中断**：读 HANDOFF 与上棒痕迹，换新名字重派（-r2/-r3）；**running 但零产出增长超过 expectedMinutes 的 2 倍也算僵死**，同样巡检处置；连续两次中断或确认无法推进时向用户报告，不要继续空等。
- 别把 minor R 当阻塞：`"R:minor: …"` 只登记不阻塞；R/DEF/Q 默认 major 才阻塞（`canProceed:false`）。
- 别在真工单 LOG 里塞探针（工具验证另开一张工单或标注 `skipGuards`）。
- AC 里的数字断言（grep 计数、测试数）先在基线跑一遍再派工；不符就在 intake summary 记修正口径。
- 转交已有编号 ≠ 重开：design 的 D-n 转交 implement 时不要又登记一次（曾出现 D-1/D-2 同义重复）。
- `ticket_verify` 不传 `checks`：按 step 自动选组（`autoChecks` 会说明）；releasing 默认不传 `tag`（ADR-0003 默认不打 tag），按需打 tag 的棒才传。
- 每步「派工前播报 → 派工 → 回来 verify → handoff → 再 transition」别跳；`canProceed:false` 就别推进。
- verify 结果是 git 状态快照：main 若在 tag 后又有提交（docs 等），artifact_gate 会 fail，这不是误报。
- 续轮优先跑不依赖 UI 的活；屏幕锁定（sessionLocked）时不要试 UI，直接换 root 路径并说明。
- 发布任务包的侦察值会过时：并发票可随时合入 main，产物一致性门禁（树相等）使「实时 rev-parse 侦察 main + 同步 main 进工单分支再复测合并」成为发布必经步骤（WI-2026-0037 P-3 实证）。
