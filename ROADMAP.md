# AutoWonder on DSH — 产品路线图

> 状态：Phase 0–3 已完成并验证（7 张工单，5 种模式，零未闭环编号）。
> 本文件是产品 owner 视角的待办清单，按优先级排序；每项完成后在此标记。

## 已完成

| Phase | 内容 | 验证 |
|---|---|---|
| 0 | digital-humans 插件 `delegationTargets` → `allowedAgentPresets` | 7 数字人注册 |
| 1 | 工单协议 + 调度员 + 5 岗位 + superpowers 吸收技能 | WI-0001~0003 |
| 2a | `ticket_*` 工具集（记录/编号/复核交给代码） | WI-0004~0006 |
| 2b | squads 声明化 | quickfix 实战 |
| 2c | 看板 UI | 截图验证 |
| 3A | 看板「在调度员会话中打开」+「新建工单」 | WI-0007 UI 建单 |
| 3B | bundle 自监听 lib/ 热重载 | 实测自动重组 |
| 3C | 假设 A-n 接受/推翻 | 17 个闭环 |
| 3D | 标题/范围矛盾 warning | 捕获 WI-0004 式 |
| 3F | lessons 自动索引 + intake 注入 | 66 条 / 7 工单 |
| 3G | 筛选/排序/选中持久化/Markdown 渲染 | 截图验证 |

## Phase 4 — 可靠性（P0：补测试缺口，防止已修的 bug 回归）

| # | 项 | 来源 | 验收 |
|---|---|---|---|
| ✅ 4.1 | `test/routes.test.js`：lib/routes.js 纯函数 + 4 组单测：POST /ticket（含自动编号、缺 workspace 报错）、POST /assumption、GET /board-all、GET /ticket | WI-0007 P-1 | 路由处理函数抽出为纯函数，单测覆盖 4 条路径 |
| ✅ 4.2 | client.js 提交前校验：`node --check` 进 self-reload watcher（watch `client.js` 但只做语法检查不 bump） | WI-0007 P-1 | 改坏 client.js 语法时 self-reload 日志报错 |
| ✅ 4.3 | `relevantLessons` 过滤 resolved + 去重 + type 加权：同 title 的 K/P 只保留最新；注入时按 `type` 匹配优先 | 0007 观察 | 同一工单 init 两次返回一致；hints 无重复 title |
| ✅ 4.4 | 多 workspace：新建工单表单加 workspace 选择（从 board-all 的 groups 取），默认当前选中卡片所在 workspace | 0007 观察 | 两个 workspace 时表单可选 |
| ✅ 4.5 | `/stats` 轮询陷阱写进 README（main 63802b5）+ 公约补 `lsof -a -c node` | 0006 P-3、0007 P-4 | README/公约更新 |

| ✅ 4.6 | `lessonHints` 岗位加权（Phase 10.1 实现）：`（dev）` 岗位标记按 squad.roles 加权（scope:title）；type 关键词只在 title 匹配 | 单测 + `quickfix/bug` 实测不再出「看板 UI 建单」 |

## Phase 5 — 真实用户路径（P1）— ✅ 全部完成

> 两次真实路径：WI-0008（21 min，三棒 agent_preset 派发）、WI-0009（reject 自动 follow-up，调度员读懂上下文并自主修正 type/版本）。P-1（ticket_board 不传 workspace 在数字人会话失败）已修：`ws()` 读 `session.header.id`，0009 会话 0 次 workspace 错误。

| # | 项 | 验收 |
|---|---|---|
| ✅ 5.1 | WI-0008 从看板→「在调度员会话中打开」→发送→调度员数字人跑完 intake→close（21 min）。**三棒全部 `agent_preset` 派发**：session 存储显示三个独立 session 各带 dh-aw-dev / dh-aw-qa / dh-aw-release；evidence 无代执行声明；v0.6.1 | session_projcache 取证 + HANDOFF + lessons K-5 自述一致 |
| ✅ 5.2 | `ticket_transition` 读 `exec.agent.session.header.{agentPreset,delegationDepth}`：非 `dh-aw-dispatcher`/depth>0 的调用者派岗位时返回 `delegationHint` | root 会话实测返回 hint（preset=cordis, depth=0） |
| ✅ 5.3 | 调度员技能 §4 加"AC 真实性检查"：含数字断言的 AC 先问"功能没实现时会不会也通过"，数字先在基线核对 | WI-0006 P-1、0007 P-5 |

## Phase 6 — 平台化（P2：从"靠技能"到"靠代码"）— ✅ 全部完成（UI 已截图：工单/经验页签、本步用时、stale 字段）

| # | 项 | 验收 |
|---|---|---|
| ✅ 6.1 | 确定性状态机：`legalTransition(fm, to, squad)` 校验前进一步 / 打回 / close / blocked 往返；blocked 记录 `blocked_from`；`skipGuards` 可绕过（保留给人工修复） | 15 用例 + live：intake→testing 被拦 `非法迁移：intake 后必须先做 implement` |
| ✅ 6.2 | `pickChecks(step, {hasTag})`：代码级步骤 → head/red/tests/residue；产物级 → gate/tag/residue；返回 `autoChecks` 说明选择 | 16 单测 + live：WI-0007 自动选 artifact 组并**暴露真实漂移**（main 63802b5 超前 v0.6.0，源于 4.5 的 owner docs 提交；WI-0008 release 打 v0.6.1 后自愈） |
| ✅ 6.3 | 看门狗：board 行加 `stepMinutes`/`expectedMinutes`（S 基准 ×M 2 / L 4），超 2× 标 `stale`；看板卡片琥珀色 + 「超时 45m」标签 + 本步用时 | probe：implement 停 45 min（预期 10）→ `stale:true` |
| ✅ 6.4 | `GET /lessons`（q / kind 过滤）+ 看板「经验」页签：工单卡片（K×/P×）→ 点进看条目；搜索框；K/P 筛选；页签状态持久化 | 18 单测；UI 待解锁后截图 |

## Phase 7 — 真实仓库（P3：上生产项目）

| # | 项 | 验收 |
|---|---|---|
| ✅ 7.1 | **note-helper**（Chrome MV3 扩展，GitHub 克隆，7 Phase 完成但零测试）：WI-0010 引入 node:test + filename.js 15 用例。35 min 零打回；design 阶段实测发现两个改变前提的事实；verifier 首次在外部仓库全程走通；暴露并修复 minor R 阻塞 bug | main 595d4e1，tag v1.0.1（**本地，origin 未 push**） |
| ✅ 7.2 | **并行实战**：note-helper 上 WI-0012（README pack）与 WI-0013（providers ctx 注释）同时各开 solo 分支、两个 dev 子代理并行执行（0012 用 git worktree 避开主副本），顺序合并；package.json 版本冲突按工单约定解为 1.0.4；合并后 30/30；两单均 done。**真实发现**：旧工单在新 main 上 artifact_gate 过期（并行合并的必然）——记 lessons | main 57a5224（tag v1.0.2 保持；v1.0.3/1.0.4 版本号被两票共用，tag 由需求方定夺） |
| ✅ 7.3 | **远端 push 已执行**（用户授权 2026-12-26）：note-helper `main 66b512a→57a5224`（12 提交）+ `v1.0.1 / v1.0.2` 推上 GitHub，`main...origin/main` 同步，ls-remote 核对 tag^{} 命中。demo-api 无 remote——已向需求方索取仓库 URL（建空仓库不加 README） | 一次 RELEASED 等价完成 |


## Phase 8 — 课程吸收（6 门课 → 产品优化）

| # | 项 | 状态 |
|---|---|---|
| ✅ 8.1 | 读 6 门课（geek-scripts/output）：工程化实战 / 老项目改造 / 全链路开发 / AI 原生工作流 / Agent Harness / DSH 前沿工程实践 → `eval/course-notes/01–06` | 6 子代理并行，6/6 |
| ✅ 8.2 | 汇总 `eval/SYNTHESIS.md`（P0/P1/P2 优先级） | |
| ✅ 8.3 | 实施 P0：<br>— **8 个 SKILL.md**：description 加触发词、进入/退出条件、常见坑速查<br>— **公约**：§0 宪法级 6 条（每条 1:1 硬检查）、规范缺口闭环、现状确认第零步、不做清单<br>— **工具**：错误码（ERR_ILLEGAL_TRANSITION 等 17 处）、severity 别名（critical→major / low→minor）、`ticket_init` 新字段 `currentState`/`outOfScope`/`decisions` | 20/20 单测 |
| ✅ 8.4 | 对比评测 **eval/COMPARISON.md**：WI-0010（优化前）vs WI-0011（优化后）同仓库同模式同规模。用时 **37→10 min（−73%）**、突变 4→5、编号 13→16、质量分 28→29、现状确认/不做清单/断言来源/diff 范围 4 项首次全部落地。含诚实说明（学习效应、n=1、主观 rubric） | main 63458b9 v1.0.2 |


## Phase 9 — PM 数字人升级（三门产品经理课）

| # | 项 | 状态 |
|---|---|---|
| ✅ 9.1 | 读 3 门课：成为 AGI 产品经理 / 成为 AI 产品经理 / AGI 产品经理全栈进化指南 → `eval/course-notes/pm-01~03` | 3 子代理并行 |
| ✅ 9.2 | 重写 `requirement-clarification` SKILL.md（190 行）：<br>— §0 先判三件事（是不是 AI 工单 / 现状能不能实证 / 规模）<br>— 先实证再假设（5 分钟能确认的别写假设）<br>— §2.5 可体验样张（prototype.html / evals.md / §10 样例）<br>— §10「AI 能力与评估」（AI 质量口径 E-n；失败降级；成本时延）<br>— AC 即合同（只读 PRD 能写出首个失败测试；「功能没做这条会不会也过？」）<br>— S 规模 5 行模板；上线验收；首次成功时刻 | |
| ✅ 9.3 | 新技能 `prototype-and-evals`（102 行）：3–5 屏单文件 prototype.html 模板；evals.md 评估集（含反例、阈值、判法）；三条硬护栏 | |
| ✅ 9.4 | 更新 `aw-pm/profile.json`：职责 6 条、护栏 5 条、5 个 starterPrompts、extraInstructions（两个 skill）；**没开 planning**（plan mode 会禁写文件，和 PM 写 prd 冲突） | |
| ✅ 9.5 | 联动：公约 §2 加 prototype.html / evals.md 两行；sdlc-pipeline clarifying 行 + 任务包提示 | |
| ✅ 9.6 | 冒烟：scratch fullchain AI 工单（"note-helper 复习题"）→ PM 实跑 clarifying → prd.md 8.1KB（含 §10）+ evals.md 4.9KB（8 例含 3 反例）+ prototype.html 8.6KB（5 屏，零外链）→ 留档 `eval/pm-smoke/` | |
| ✅ 9.7 | **对比评测** `eval/PM-COMPARISON.md`（同题 A/B：同一张复习题 TICKET，旧技能 vs 新技能）：质量分 **17→30（+76%）**；产出 1 文件→3 文件（+evals 8 条含 3 反例、+5 屏 prototype.html）；AI 质量口径 0 处→§10+阈值+降级+时延；代价字节 ×4.3、用时 ×2 | |


## Phase 10 — P1 backlog（课程吸收的后续项）

| # | 项 | 状态 |
|---|---|---|
| ✅ 10.1 | 4.6 `lessonHints` 岗位加权：`squad.roles` → title 里的 `（dev）` 标记加权（scope:title）+ **type 关键词只在 title 匹配**（不再因正文"修了两个 bug"串进 UI 经验） | 21 单测（`quickfix/bug` 不再出「看板 UI 建单」） |
| ✅ 10.2 | `ticket_handoff` 支持 `autoAdvance:true`：verdict=DONE/PASS 且无阻塞时原子切下一棒（status/step/assignee 按 squad 序列算），最后一棒自动 close + lessonsIndexed；不满足条件返回 `autoAdvance.reason`；打回/blocked 仍显式 transition | 2 单测；sdlc-pipeline §5 已记（可选） |
| ✅ 10.3 | 岗位守卫：`legalTransition` 校验 assignee == 该 step 岗位（或 dispatcher/human）——之前注释写了但代码没实现；`handoff` 校验 role 与 step 岗位（dispatcher 例外）→ `ERR_ROLE_MISMATCH` | 1 单测 + 3 个旧测试的错配被守卫抓出并修正 |
| ✅ 10.4 | 看板 SSE 推送替 5s 轮询：store 加 `onTicketChanged` 回调（init/transition/handoff/assumption 四处写盘后触发）；`/autowonder/events` SSE 端点（15s ping 保活）；client 用 `EventSource`，onerror 自动降级回 5s 轮询 | 24 单测 + self-reload 后 client 语法 OK |
| ✅ 10.5a | 宪法/公约拆分：`CONSTITUTION.md`（一页，7 条含 human 硬停点）；公约 §0 改为指针；6 个数字人 `instructionFiles` 首位注入 CONSTITUTION.md（preset-builder 验证 instructionFileCandidates 生效） | 文件 19 行 |
| ✅ 10.5b | human 四个硬停点写进 dispatcher skill（现状确认出入 / design 决策拍板 / 边界场景产品决策 / releasing 前最终验收 → `assignee=human`）+ 宪法第 7 条 | |
| ✅ 10.5c | 并行规则（课程 08/17 讲）写进 dispatcher skill：只读并发、涉写串行；跨工单并行；并发上限 3–4 subagent | |
| ✅ 10.5d | `squads/greenfield.yaml`（从零项目：design+plan 兼职产出项目级 CLAUDE.md；qa 第一条用例=健康检查）；`loadSquads` 实测加载 | |
| ✅ 10.5e | 评审异构互验：公约 §5 评审改为"与开发不同模型/供应商"；reviewer skill 常见坑加一条 | |
| ✅ 10.6（部分） | P2 落地：verify evidence spill（`evidence/verify-<sha>.log` 全量落盘+摘要+指针）；defineTool `additionalProperties:false`；`ctx.effect` 收窄（register 是原生 effect）；`ws()` 二级可选链清理。**明确不做**（收益/风险比不足）：TicketStore seam、ctx.sessionQuery、ctx.sessionProjections、evidence 全量重排 | spill live 验证 |


## Phase 11 — 经验飞轮（10.7）：自动进化数字人与流程

| # | 项 | 状态 |
|---|---|---|
| ✅ 11.1 | **进化数字人**：`promoteRecurringLessons(ws, id)`——transition(done) 自动扫描全部 lessons，同一**归一化标题**在第二张工单再现 → 按 title 的 `（role）` 标记写入对应数字人 SKILL.md 的「常见坑速查」（marker `<!-- flywheel: 标题 -->` 幂等去重）。取 SKILL.md 路径要 walk `skills/<name>/SKILL.md` 子目录（WI-0010 教训） | 2 单测（假 HOME 沙箱）：首现不提升 / 再现提升进 aw-qa / marker 幂等 |
| ✅ 11.2 | **改进流程**：`ticket_handoff` 新参数 `ruleGaps:[{rule,source}]`（reviewer/QA 声明"哪个 R/DEF 暴露了哪条规范空白"）→ `tickets/_lessons/rule-gaps.json`；未分流的 gaps 在每次 handoff 返回的 `ruleGapsOpen` 里赖着不走；`resolveRuleGap(ws, ticket)` 分流后清掉 | 2 单测 |
| ✅ 11.3 | close 路径联动：done 时 indexLessons → promoteRecurringLessons → `ruleGapsOpen` 计数随 transition/handoff 返回 | |
| ⬜ 11.4 | ruleGaps 的看板 UI（罗列未分流缺口）——后端已就绪，纯前端 | |
| ⬜ 11.5 | lesson 结构化标签（frontmatter tags）替代 title 岗位标记——更稳但需迁移 133 条 | |

## Phase 12 — 项目化工作空间（用户需求立项 2026-12-26）

用户原始想法 + 16 条漏洞审视（V1–V16）+ 方案：`PROJECT-WORKSPACE-DESIGN.md`。承载工单 **WI-2026-0014**（standard / L）。
基建：dsh-workspace 完成 git init，基线 commit `580abb0`（.gitignore 排除 tickets/、playground/、outputs/、digital-humans/、node_modules、wps-mcp-bundle/.venv）。

| # | 项 | 状态 |
|---|---|---|
| ✅ 12.0 | 设计审视：16 条漏洞（并行共享 checkout、凭据、幂等、端口冲突、硬编码 main、越权自动化边界…）+ 方案文档 | PROJECT-WORKSPACE-DESIGN.md |
| ✅ 12.1 | 基建：dsh-workspace git init + .gitignore + 基线 commit | 580abb0 |
| ✅ 12.2 | 项目注册表 projects.json（repo/prodBranch/预览四件套）CRUD + 校验 | WI-0014（a96fcf0） |
| ✅ 12.3 | 每工单独立 clone：prepare 幂等 → `tickets/<id>/code/`，分支 `aw/<id>` 基于生产分支 HEAD；EXDEV 跨卷自动降级普通 clone | WI-0014（40a46c7 + 82e6a35） |
| ✅ 12.4 | 预览环境生命周期：start/stop/status（detached 进程组 + kill(-pid) 杀树、PID/日志落 evidence/、AW_PORT+PORT 双注入、health URL/命令双形态、stop 幂等、组探活防双起） | WI-0014（3f8bf4c + 82e6a35） |
| ✅ 12.5 | verify 扩展：preview_gate（四件套全绿；复用实例独立探测、health 与 start 返回解耦）+ base_fresh；prodBranch 替代硬编码 main；stop 前置条件 `!reused`（复用预览=用户资产不杀） | WI-0014（f166658 + 82e6a35；QA 抓出 DEF-1 major 后返工） |
| ✅ 12.6 | releasing 新语义：预览验证 + 交付报告（evidence/release-report.md 含接管命令）；artifact_gate/tag_points 显式 skip——平台不自动 merge 生产分支、不打 tag（V10 用户接管边界） | WI-0014 done |
| ✅ 12.7 | 看板「项目」页签（增删改查+校验按钮）+ 新建工单项目下拉自动带出 repo/prodBranch + 卡片/详情 project/分支/预览字段 | WI-0014（ce9fd91） |
| ✅ 12.8 | 工具 ticket_workspace（prepare/start/stop/status）+ HTTP 路由（/projects /preview /workspace 六分支 + 8 注入点） | WI-0014（e39d7e2 + f2ad3d0） |
| ✅ 12.9 | E2E：fixture 仓库 → 注册项目 → 开票 → prepare → preview_gate 全绿 → 零残留；字面顺序（start→verify）复测 29/29 | WI-0014（d4172bc + qa-report-r2） |
| ✅ 12.10 | 流程记录：QA 打回 DEF-1 major → 返工 → 复核（突变三发三抓出）→ 复测 PASS——流水线两轮闭环首例 | 82e6a35，11 commits |
| ✅ 12.11 | 飞轮沉淀：6 条 K 入库（经验库 133→139）；2 条 ruleGaps 挂账（异构互验无 per-role 模型配置 / 配置上界应收敛 validateProject）待分流 | lessons.md |

**遗留（更新 12.26 深夜）**：spike 工具侧候选——resolveRuleGap 支持 routed_to 记录、规模校验按载体选口径（字节 vs 行数）、squad yaml 加 stepHints 补步骤语义缝；
preview.test.js m2 用例 flake（进程组 id 复用 EPERM≠ESRCH）已三次现身（0018 QA/0019 dev/0021 merge 冒烟）——小票：stale-pid 检测对 EPERM 容忍或测试重试语义；
P-n 新增——`ticket_board` 行加 `lastActivity`（工单 clone 最近 commit + evidence 最新 mtime），让 stale 判定从纯墙钟升级为"产出活动"判据（调度员活性巡检的机检底座，WI-0018 合并后做避免同文件冲突）；
~~R-1/R-2/R-3/R-4/R-5~~ 已由 WI-2026-0015/0016 落实并在 0014 账本核销；剩 DR-1（Windows taskkill TODO）、DR-4（端口 TOCTOU，info）、DR-8（跨进程互斥，架构边界）；D-1 看板真机渲染点检待用户 merge 后 ⌘R。
| ✅ 12.12 | 收尾 S 票 WI-2026-0015（R-1/R-3/m3/m4/n5/n7，83/83+5 突变，QA PASS）与 WI-2026-0016（n2/n4/n6，QA PASS 5/5）→ 均已 merge main | 5fe3a58 / 0042cb2 |
| ✅ 12.13 | dogfooding 缺口：测试依赖 gitignored fixture → WI-2026-0017（fixture 自建，17 用例解除外部依赖） | 进行中 |
| ✅ 12.14 | 经验库 139→146（0015/0016 各 4/3 条 K）；飞轮 promote 首现未触发（符合预期，再现才晋升） | lessons.md |

## Phase 13 — 可观测与多机（2026-12-26 立项）

| # | 项 | 状态 |
|---|---|---|
| ✅ 13.0 | 触发：WI-0017 首派被环境重启静默杀死、调度员傻等（用户点名才发现）——唤醒源缺口 | 经验已吸收 |
| ✅ 13.1 | 纪律层：aw-dispatcher SKILL 活性巡检（marker 幂等）+ 快照同步 | f4c917b |
| ✅ 13.2 | 机检层：ticket_board 加 lastActivity/activityStale（产出停滞判据） | WI-2026-0020（049ce3a） |
| ✅ 13.3 | 通用巡检：独立会话每 15 分钟（报告模式，schedule-73aaf189） | 双眼冗余 |
| ✅ 13.7 | **档位 1 值守开启（需求方授权）**：调度员会话值守循环 schedule-0abb1ee4（每 45 分钟：停滞处置 S 票自动重派/无在途从 _backlog 自动开 1 张/熔断护栏）+ Windows 验收提醒 schedule-869b7d03（12-29） | 23:45 起 |
| ✅ 13.4 | Windows 兼容（W1–W6 + GUIDE Windows 专节，DR-1 收口）；真机验收移交用户 | WI-2026-0019（06886ff） |
| ✅ 13.5 | 部署文档：GUIDE §10（0019 交付）+ 环境清单（node≥18/git≥2.28/Python 仅 WPS MCP 需要） | 06886ff |
| ✅ 13.6 | **决策载体 spike（WI-0022）**：decision squad 零代码全流程走通，ADR-0001 归档+rule-gap 分流+技能纪律落地；多载体路线=postmortem→case file，下载体试点先补 squad stepHints | 0022 |

## 原则


- **owner 直接操作仅限 docs**（README / 公约 / ROADMAP），且**不打 tag**——tag 只能由 release 岗经工单流程打。Phase 4.5 曾误打 v0.6.1，已删。

- 每个 Phase 的项完成 → 在此表标 ✅ → 对应 lessons 自动入库
- 发现的新 P-n 优先归入当前 Phase，不另开
- 不向用户确认；用户随时询问时汇报本表状态
