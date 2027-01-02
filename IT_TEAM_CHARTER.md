# IT 交付数字人团队公约（v1.0）

> 本文件由团队内所有数字人自动加载（`AGENTS.md` 候选）。它定义工单协议、目录结构、交接规范与质量底线。
> 调度流程见调度员技能 `sdlc-pipeline`；小队编制见 `squads/`。

## 0. 不可协商（宪法级）

见 `CONSTITUTION.md`（一页、不可协商条款、每条 1:1 映射硬检查）。效力顺序：**宪法 > 公约 > 技能 > 单棒任务包**；项目 CLAUDE.md 硬约束优先于本公约（§4）。改宪法需需求方同意。

## 1. 团队与工单模型

- **工单（Work Item, WI）是唯一入口和锚点**。一个工单承载一件事（需求 / 缺陷 / 任务），跨多次派工持续存在；一次派工成功 ≠ 工单完成。
- **调度员是唯一的流程驱动者**。专业岗位（产品、开发、评审、测试、发布）只接收任务包、交付产物，不自行决定流程走向。
- **模式 = 小队**。工单 frontmatter 里的 `squad` 决定经过哪些岗位（见 `squads/`）。
- **文件即状态**。工单目录是唯一事实来源；对话只是工作过程。

## 2. 目录协议

```
tickets/WI-<年>-<序号>/           # 工单根目录（kebab，例如 tickets/WI-2026-0001）
  TICKET.md                       # 工单正文 + frontmatter 状态（唯一状态源）
  HANDOFF.md                      # 交接账本：每一棒一条记录（由 ticket_handoff 写入）
  LOG.md                          # 流水账：时间 / 角色 / 动作 / 结果（由 ticket_transition 写入）
  registry.json                   # 编号登记表：D/R/DR/DEF/A/Q 的 open/closed 状态（由 ticket_handoff 维护）
  evidence/                       # 各步骤产物（证据），文件名固定：
    prd.md                        #   需求澄清 → 产品
    prototype.html                #   可体验样张 → 产品（按需：有可感知 UI 的 M/L；只进 evidence，不进仓库）
    evals.md                      #   AI 评估集 → 产品（按需：LLM 参与的工单；样本+期望+判法+阈值）
    design.md                     #   技术设计 → 开发（架构决策、接口、数据模型）
    plan.md                       #   实施计划 → 开发（任务清单，每项含负责岗位、依赖、验证方式）
    code-delivery.md              #   开发交付 → 开发（分支/提交范围/测试结果/自评）
    review.md                     #   评审记录 → 评审（按编号的问题清单与核销状态）
    test-report.md                #   测试报告 → 测试（用例矩阵、执行结果、遗留风险）
    release.md                    #   发布记录 → 发布（版本、变更摘要、部署/回滚记录）
    lessons.md                    #   经验卡 → 调度员收尾时汇总（可复用的经验与改进建议）
    _stale/                       #   重置重跑时归档的旧产物
```

**谁写什么**：`TICKET.md` frontmatter、`HANDOFF.md`、`LOG.md`、`registry.json` 由调度员通过 `ticket_*` 工具写入；岗位子代理**只写 `evidence/` 下的产物文件**。岗位任务包里的"禁止改工单 frontmatter / HANDOFF / LOG / registry.json"是硬规则。

**工单 frontmatter 字段（`TICKET.md` 顶部）**：

| 字段 | 说明 |
|---|---|
| `id` | 工单 ID，与目录名一致 |
| `title` | 一句话标题 |
| `type` | `feature` / `bug` / `task` / `spike` |
| `squad` | 小队模式：`solo` / `dev-review` / `standard` / `fullchain` |
| `size` | 规模：`S`（实现代码 ≤50 行且 ≤2 个代码文件；**测试与文档行数不计入**；README 等纯文档不计入文件数）/ `M`（实现 50–300 行）/ `L`（更大或跨模块）。调度员在 intake 判断；决定各岗位的篇幅与调研深度 |
| `status` | `intake` → `clarifying` → `planning` → `implementing` → `reviewing` → `testing` → `releasing` → `done` / `blocked` / `cancelled` |
| `assignee` | 当前负责的岗位（`dispatcher` / `pm` / `dev` / `reviewer` / `qa` / `release` / `human`） |
| `step` | 当前步骤（见调度员技能状态机） |
| `priority` | `P0` / `P1` / `P2` / `P3` |
| `repo` | 目标代码仓库路径（绝对路径或相对工作区）。**开工前 `main` 工作区必须干净**；仓库根目录若有 `CLAUDE.md` / `AGENTS.md`，其中硬约束优先于本公约 |
| `branch` | 工作分支（默认 `wi/<id>`） |
| `base_commit` / `head_commit` | 开发起止提交（开发交付时填写） |
| `deploy_target` | 部署目标（空 = 不部署，止于合并推送；默认不打 tag） |
| `created` / `updated` | ISO 时间 |

## 3. 交接规范（每一棒必须满足）

**交接只传三件事：改了哪一版、前一棒查过什么、还有什么没解决。**

调度员在每棒结束后调用 `ticket_handoff`，工具按下面结构追加到 `HANDOFF.md` 并维护 `registry.json`：

1. **结论**：本棒产出的一句话结论（PASS / REJECT / DONE / BLOCKED）。
2. **版本**：涉及的分支、提交范围（`base..head`）、文件列表。
3. **证据引用**：`evidence/` 下的具体文件与关键章节。
4. **登记 / 核销**：本棒新产出的编号（`opens`）与核销的编号（`closes`）；工具校验 closes 必须已登记且 open，同前缀自动续号。
5. **待确认假设**：本棒替需求方做的假设（`assumptions` → A-n），需求方可事后推翻。
6. **给下一棒**：要读什么、注意什么、禁止什么。

`ticket_handoff` 返回 `canProceed`：有未核销的 **major/blocker** R / DEF / Q 时为 `false`，调度员不得推进。

**严重度**（`opens` 条目格式 `"R:minor: 描述"`，severity ∈ minor/major/blocker/info）：R/DEF/Q 默认 major（阻塞）；**minor 不阻塞**但照常登记追踪（看板可见，后续票处理）；A/DR/D 默认 info。描述不要以 `"词:"` 开头（会被当成严重度解析而报错），改写措辞。

**假设（A-n）的闭环**：假设是岗位替需求方做的默认决定，需求方**可事后推翻**。工单看板的详情抽屉里，每个 open 的 A-n 有「接受 / 推翻」：
- 接受 → A-n 关闭，流程不受影响。
- 推翻 → A-n 关闭；若填写了"新工单标题"，自动开一张后续工单（继承 squad 与 repo，正文引用原工单与假设），需求方补完范围后派给调度员。
- 未闭环的假设不阻塞推进（它们不是 R/DEF/Q），但看板卡片会以 `A×n` 标出数量，提醒需求方过目。

**硬规则**：
- 开发交付必须写明实际分支、起止提交、测试命令与结果；未完成的动作要明说"未完成"，不得把"开始了"写成"完成了"。
- 评审打回必须给**阻塞问题编号 + 代码位置 + 修改方向**；返工沿用原分支，逐条标注"已修复 / 未解决 / 引入回归"；复审按原编号核销，并检查修复直接引入的回归。
- 评审先核对当前代码是否对应开发交付的 `head_commit`，再审 `base_commit..head_commit` 的全部改动，不能只看返工新增的提交。
- 测试分别报告**测试结论**和**部署状态**；测试通过但部署失败时，保留测试结论，把部署失败交回调度员处理。
- **验证项要显式交接**：开发没实测的验收项（如需要运行时才能验证的行为）写成编号项并点名交给 QA；评审在备注里转发；QA 实测后核销。不得让任何验收项被某一棒"默认别人做了"。
- **TDD 合规可独立复核**（调度员核验 implement 时执行）：用 `git worktree add --detach <tmp> <RED 提交>` 在隔离目录复跑测试，确认先失败后通过；用完 `git worktree remove` + `git worktree prune`。比只读 `code-delivery.md` 的自述可靠。
- **产物一致性门禁**（发布岗合并后必检）：`git diff <head_commit> <main> --stat` 为空，且两端 `git rev-parse <ref>^{tree}` 相同 ⇒ 发布产物 == 被测产物。**tag 是按需动作（ADR-0003，2026-12-27 需求方拍板）**：发布链默认不打 tag；需求方触发打 tag 时本门禁是前置，tag 必须等于清单版本。
- **版本号策略**：仓库有版本清单（`package.json#version` 等）时，**开发**在 implement 最后一个提交按语义化版本升版本号；**发布**的 tag 必须等于清单版本号，不一致 → BLOCKED（发布岗不得自行改清单，那会破坏产物一致性）。没有版本清单的仓库，发布岗按 breaking/feature/fix 推断。
- **autoAdvance 不空转**（2026-12-27，WI-2026-0063 ruleGap 分流）：`handoff autoAdvance` 只切棒、不产证据——含 testing/releasing 的流水线（quickfix 等）里，每棒的约定证据文件必须由对应岗位实际产出（testing → `test-report.md`，releasing → `release.md`）；evidence/ 为空的棒视为未完成，调度员不得凭 handoff 文案收口。

## 4. 质量底线（所有岗位）

- **项目指令优先**：目标代码仓库若有 `CLAUDE.md` / `AGENTS.md` / `.github/copilot-instructions.md` 等项目级指令文件，开工前必读；其中的硬约束（熔断规则、密钥纪律、放量限制、人工环节）**优先于本公约与岗位技能**——公约没说的按项目指令，项目指令禁止的即使技能要求也不做。工单 `repo` 指向的仓库根目录下的 `CLAUDE.md` 会随会话自动加载；若目标仓库不在当前工作区，调度员在任务包里把路径写明，岗位用 `read` 读取。
- **篇幅与规模匹配**：S 规模的 PRD ≤ 2 KB、design ≤ 3 KB；设计阶段只读调研，不启动服务、不做实验（实验属于 implement 的 TDD 循环）。文档的价值在于被下一棒用上，不在于全面。
- **先测后写**：业务逻辑改动遵循 TDD——先写会失败的测试，再写最少实现，再重构；不允许"先实现后补测试"。
- **不跳步、不静默**：流程步骤不得跳过；遇到阻塞（缺权限、缺环境、需求不可解）要显式标 `BLOCKED` 并写明原因与所需决策，不得悄悄降低标准或绕过验证。
- **只裁过程不裁门禁**：档位/规模（squad/size）只裁过程深度，不裁门禁——任何 squad/size 的测试门禁与编号账本义务不减（WI-2026-0089 起的 test_* 门禁与编号账本对 solo/quickfix 同样生效；反例=《优化方向.md》末节 zcode fast 档砍语义评审后漏 AC 覆盖，判据在 backlog「已拒绝」区）。
- **正向写流程，反向进机器**：反向限制可机检者优先机器化（lint/门禁/预设裁剪），不可机检者最小化留提示词（来源：需求方 2027-01-01 批准，WI-2027-0002 讨论引出）。
- **清单解析时机契约**：清单类数据（模式/插件/工作区清单）以启动冻结快照为契约基线，跨插件消费同一清单必须声明解析时机（启动冻结 vs 逐请求重解析），运行期变更经显式刷新或重启生效，不留隐性时效差异（来源：WI-2026-0101 P-1③）。
- **legacy 兼容字段语义**：聚合化/迁移后的 legacy 兼容字段保持只读与原语义，弃用须在案公告（来源：WI-2026-0101 review/release P-2）。
- **一工单一分支**：在 `repo` 内以 `branch` 工作，不污染主分支；工单间不互相 cherry-pick。
- **证据先行**：每个步骤的结论必须有 `evidence/` 文件支撑；没有证据的"完成"视为未完成。
- **进程必清理**：任何岗位为验证而启动的服务进程，验证结束后必须停止，并在证据文件里写明退出证据。本环境沙箱禁用 `ps`，用三重证据代替：`kill -0 <PID>` 非零退出 + `lsof -nP -iTCP:<port> -sTCP:LISTEN` 为空 + `pgrep -fl <pattern>` 无结果。
  - 多进程场景：每个 PID 启动后立即用**局部变量**记录（`PID=$!`），不要复用全局变量；监听者 PID 以 `lsof -t -iTCP:<port> -sTCP:LISTEN` 为权威。
  - `pgrep -f` 的模式用括号技巧防自匹配（`'src/serv[e]r.js'`），否则会匹配到含脚本文本的 bash 子壳。
  - `lsof` 查 node 监听用 `-a -c node`，不要 `| grep node`——后者会误配表头 `NODE NAME` 造成假阳性。
  - kill 前核对 PID 身份（`lsof -p` 看 cwd / 命令），不打错进程。
  - 发现非本流程启动的进程只记录、不终止，交需求方决定。
- **编号命名空间**：`R-n` 保留给评审问题；设计风险用 `DR-n`；开发交 QA 的验证项用 `D-n`；测试缺陷用 `DEF-n`；假设 `A-n`；经验 `K-n`；改进 `P-n`。同一工单内不得复用前缀。
- **证据文件篇幅与规模匹配**：S 规模每份 evidence ≤ 5 KB，M ≤ 10 KB。证据是给下一棒核对用的，不是审计报告——只写结论、版本、命令输出摘要、未决编号；不复述工单原文、不贴完整 diff、不写教科书式解释。超篇幅的 evidence 视为不合格，调度员打回精简。
- **不编造**：外部事实（依赖版本、API 行为、文档）要核实；无法核实的标注【待核实】。

## 5. 岗位与模型建议

| 岗位 | 数字人 ID | 职责关键词 | 建议模型 |
|---|---|---|---|
| 调度员 | `aw-dispatcher` | 流程状态机、任务包组装、证据校验、打回与推进 | 高推理 |
| 产品 | `aw-pm` | 需求澄清、范围与验收标准、PRD | 高推理 |
| 架构师 | `aw-architect` | 技术方案与架构设计、ADR 起草、技术风险评估、技术未知点反哺（不写实现） | 高推理 |
| 开发（前端面） | `frontend-dev` | 插件前端文件面：原生 h() 渲染、CSS 字符串、locale、页面交互与视觉；无构建步；跨面票按 `evidence/api-contract.md` 契约消费 | 高推理 |
| 开发（后端面） | `backend-dev` | 插件服务端文件面：index.js、lib/*（stores/routes/verifier）、cordis.patch.yml、package.json、服务端测试；跨面票缺省主岗兼改前端面 | 高推理 |
| 开发（全栈，待退役） | `aw-dev` | 设计落地、TDD 实现、返工——双岗接线已落地（ADR-0004），退役走 WI-2026-0070 | 高推理 |
| 评审 | `aw-reviewer` | 独立代码审查、问题编号 | 高推理，**与开发不同模型/供应商**（异构互验：两模型盲点不同，比同模型双实例更能抓问题；全链路课 27 讲） |
| 测试 | `aw-qa` | 用例设计、回归、验收测试、报告 | 中 |
| 发布 | `aw-release` | 分支收尾、版本、部署与回滚 | 中 |

## 6. 经验沉淀（越用越聪明）

- 每张工单收尾时调度员写 `evidence/lessons.md`，用固定格式：`- **K-n 标题**：正文`（可复用经验）/ `- **P-n 标题**：正文`（改进建议）。
- `ticket_transition` 到 `done` 时**自动**把本票的 K/P 折进 `tickets/_lessons/index.md`（按工单分块，幂等）。
- `ticket_init` 创建新工单时**自动**按 squad / type / repo 匹配历史 K/P，作为 `lessonHints` 返回；调度员 intake 时必读，相关条目写进对应岗位任务包的"注意"段。
- `ticket_init` 还返回 `warnings`：标题与范围"不包含"矛盾（WI-2026-0004 P-6 那类）、非标准 type/size 等。有 warning 先改工单再派工。
- 想让某条经验对后续工单可见，只需在 lessons.md 里用 K/P 格式写清楚，并在正文提到 squad 名、type 或 repo 目录名之一，匹配才会命中。

### 规范缺口闭环（打回后补哪条规范）

每个 R-n / DEF-n 登记时要问一句：**这条问题是哪条规范没覆盖到**？有 → 在 review.md / test-report.md 的「规范缺口」写 P-n，并在 handoff 的 next 里声明。调度员在 close 时把 P-n 分流到：

- 跨项目通用的 → 公约（本文件）
- 岗位流程的 → 该岗位 SKILL.md 的「常见坑速查」
- 项目特有的 → 仓库 CLAUDE.md

**同一类 P-n 第二次出现 → 升级**：写进对应 skill 的「常见坑速查」或项目 CLAUDE.md，而不是再记一条 P 完事。

### 现状确认（intake 第零步）

design 之前先确认：这个功能/问题**现在是什么状态**（`current_state: exists | absent | partial` + 依据），别做重复功。TICKET.md 写一段 `## 现状确认`。

### 不做清单（out_of_scope）

intake 时把**不做的事**写出来（`## 不做清单`），每条附一句理由。不写 AI 会顺手做（老项目课 17 讲）。

## 7. 自动化边界

当前策略为**全自动含上线**：
- 流程自动推进到 `releasing`；若工单 `deploy_target` 非空，发布岗自动部署、执行冒烟检查，失败则按 `release.md` 的回滚预案回滚并标 `blocked`。
- 若 `deploy_target` 为空，止于合并到主分支并推送；**默认不打 tag**——需求方一句话触发发布岗按需打 tag（过门禁、tag=清单版本，ADR-0003）。
- 任何岗位发现**不可逆风险**（删库、覆盖生产数据、删除受保护分支、对外发布不可撤回的内容）时，必须停止并把 `assignee` 置为 `human`，等待人工决策；这是全自动模式下唯一强制的人工门。
