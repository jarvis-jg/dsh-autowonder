# MODES.md —— 模式清单（模式化数字人架构 · P1 落地）

> 定位：本文件是三层架构（见 [MODE-ARCHITECTURE.md](MODE-ARCHITECTURE.md)）中**模式层**的清单真源——
> 每种模式由四个构成要素定义，需求进来先定 mode、mode 内再选流水线。
> 执行层路由表在调度员技能 `sdlc-pipeline` 的「场景路由」段（仓内快照与运行时的同步由调度员维护）。
> 来源：WI-2026-0027（P1 模式约定）。

## 1. 模式是什么

**模式 = 场景化的调度配置档**，不是新会话类型。**数字人只是数字人（角色），模式是模式（独立配置对象）**：数字人在任何模式里都是纯角色池成员，不承担模式入口语义；调度人格是模式的引用项（modes.json 的 `dispatcher` 字段）。同一个数字人可跨模式复用（如 PPT 技能既服务诊所汇报也服务技术文档）；squads 不是"数字人分组"，而是 IT 交付模式的流程配置。

**单 workspace 多模式**：所有模式的工单同住本工作区 `tickets/`，靠工单 frontmatter 的 **`mode` 字段**区分（取值 `it` / `nurse` / …，**缺省 `it`**）。工单载体骨架（TICKET / HANDOFF / evidence）**跨模式通用**——0022 spike 已证明，载体差异只是推进序列 + 产物约定，不需要新骨架。

**机器真源（WI-2026-0030）**：工作区根 `modes.json`（数组）——内置 it 与自定义模式同清单落盘，条目 `builtin: true` 只读、不可编辑删除；文件缺失 / 损坏 / 无 it 条目时由代码常量兜底缺省 it（「无配置 → 缺省 it」向后兼容）。看板「模式」页签读写该文件；`ticket_init` 开票即按所选模式的 `squads` 白名单校验，越界报错。

**两层路由，都要走**：

1. **mode 选择**（场景路由，调度员技能「场景路由」段）→ 决定调度人格（引用项：modes.json `dispatcher` 字段）/ 可用载体 / 推进序列；
2. **流水线选择**（既有规则表）→ mode 内决定 squad。

## 2. 模式清单

### 模式① IT 交付模式（现状 · mode=`it`）

| 构成要素 | 配置 |
|---|---|
| mode 字段 | `it`（缺省值——工单 frontmatter 不写 mode 即本模式） |
| 调度人格 | `dh-aw-dispatcher`（引用项——modes.json `it.dispatcher` 字段，存裸 id `aw-dispatcher`） |
| 角色池 | `aw-*` 七岗（dispatcher / pm / architect / dev / reviewer / qa / release——architect 为治理角色，design+plan 棒归属，WI-2026-0037 落地）+ 前后端双角色（frontend-dev / backend-dev，WI-2026-0039 落地）+ ui-designer（prototype 棒视觉职责，WI-2026-0038 落地——由 dispatcher 按 squad roles 点名派工，未入 it.roles 机器池）+ 池子全员（并列 preset 均可裁量点名）——**纯角色池，不承担模式入口语义** |
| 流水线库 | squads 全部 8 条：standard / fullchain / solo / quickfix / dev-review / greenfield / decision / standard-ui（UI 重度需求线，WI-2026-0038：clarifying → prototype → design+plan → implement → reviewing → testing → releasing，prototype 棒 ui-designer 出高保真 HTML 原型） |
| roleBindings（说明） | design+plan → `aw-architect`：STEP_ROLE 已改绑，legalTransition 守卫对含设计棒的票强制 assignee=architect；IT 模式 roleBindings 数据模型待 WI-2026-0030 落地后进 modes 数据 |
| 产物载体 | ticket（TICKET / HANDOFF / LOG / evidence）+ ADR（decisions/） |
| 入口 | 看板或会话直呼调度员 |
| 机器真源 | modes.json `it` 条目（`builtin:true` 只读；文件缺失 / 无 it 条目时由代码常量兜底） |

质量关键路径走预编排小队（状态机 + 审计 + 经验飞轮兜底）；探索 / 轻量 / 一次性任务走池子自由点名（调度员裁量）。

**开发角色三态（2026-12-27 判据①触发，WI-2026-0039 落地）**：

1. **aw-dev 全栈**：服务 S 票与单栈项目——原子变更、上下文连贯，仍是缺省选择；
2. **frontend-dev + backend-dev 双角色**：服务前后端分离项目的 M/L 票——契约先行（design+plan 产 API 契约文件）、backend/frontend 两票并行、integrate 票端到端联调收口（拆票规则见调度员技能「前后端分离项目拆票规则」段）；
3. **选用规则 = 拆分判据①**：部署单元前后端分离且需求可按仓库切开 → 双角色；否则全栈。判据②③④（QA 打回信号 / 单票需并行 / dev 上下文超载）任一触发同样切双角色。

### 模式② 护士主管模式（规划 · mode=`nurse`）

> **状态**：规划中，对应落地路线 P2（见 [MODE-ARCHITECTURE.md](MODE-ARCHITECTURE.md) §四）。落地票 **WI-2026-0029（占位，尚未开票）**——开票时把本节扩成正式配置、路由表状态同步改「运行」。
> **过渡期做法**：临床类需求暂由 `dental-nurse-supervisor` 直接对话承接，不开 nurse 工单、不走模式化派工；IT 调度员收到临床问题按转介话术移交（见技能「场景路由」段）。nurse 工单的推进机制缺口见 §4 演进。

| 构成要素 | 配置（规划） |
|---|---|
| mode 字段 | `nurse` |
| 调度人格 | `dental-nurse-supervisor`（P2 扩调度能力） |
| 角色池 | 护士主管 + PPT 专家（复用全局技能 `ppt-design-mastery`——同一技能，两种人设语境：给医生的汇报 vs 给程序员的文档） |
| 流水线库 | P2 试点期暂不设 squad 流水线，走调度员裁量自由点名（轻量场景，池子优先）；后续按需补 |
| 产物载体 | case file（就诊档案，WI-2026-0022 checklist 第二次应用）+ 汇报 PPT（复用 `ppt-design-mastery`） |
| 隐私红线 | **nurse 工单内容一律脱敏标识**：患者用 visit-id，不写姓名 / 病历号（AGENTS.md 患者隐私条款）——脱敏纪律写进载体本身，看板展示同规则；不靠事后提醒 |
| 入口 | 诊所会话 / IM；路由见调度员技能「场景路由」段 |
| 机器真源 | modes.json `nurse` 条目（0029 落地时经看板「模式」页签登记） |

### 模式③+（预留空位）

新模式按第 3 节四要素定义后在此登记（同一张四要素配置表格式，含 mode 字段取值）。当前没有第三个模式在规划中。

## 3. 新模式的构成四要素（加一种模式的最小清单）

模式的**判别符是工单 frontmatter 的 `mode` 字段**（单 workspace 多模式）；四要素定义该 mode 的内容：

| 要素 | 是什么 | 落位 |
|---|---|---|
| **调度人格** | 本模式下负责识别场景、派工与汇报的数字人 preset——可以是复用的 dispatcher，也可以是领域主管扩调度能力（模式里是引用项：modes.json `dispatcher` 字段） | `digital-humans/profiles/<preset>/` + modes.json 条目 |
| **角色池** | 本模式下可被点名 / 派工的数字人集合（岗位 preset + 池子全员；技能跨人设共享正是 preset 机制的设计）——**纯角色池，不承担模式入口语义** | `digital-humans/profiles/` 并列条目 + modes.json `roles` 字段 |
| **流水线库** | 本模式可用的岗位排列组合定义（squad yaml）；轻量模式可先不设、走调度员裁量点名 | `squads/*.yaml` + 调度员技能 §1 序列说明 |
| **产物载体** | 本模式产出物的形态与约定（ticket 文件组 / case file / PPT…），**含该载体的质量门禁与脱敏纪律**——纪律写进载体，不靠事后提醒 | 工作区根约定文档 + 对应 checklist |

**加一种模式的最小动作（4 步）**：

1. 看板「模式」页签新建条目（落盘工作区根 `modes.json`，内置 it 只读不可改删；引用存在性由表单「校验」按钮把关），本文件 §2 同步加一张四要素配置表（状态标「规划」，注明落地票号占位，并登记 frontmatter `mode` 取值）；
2. 调度员技能「场景路由」规则表加一行（需求特征 → mode）；入口仍是 IT 调度员时，附一句转介话术；
3. 备齐所需 preset（调度人格、角色）与载体约定（门禁 / 脱敏写进载体本身）；
4. 用一张 S 票试点跑通后，把本文件与路由表状态同步改「运行」。

## 4. 演进（已知缺口，不在本票实现）

1. **nurse 工单推进机制**：值守循环为 IT 模式设计，nurse 票先标记「待护士主管会话处理」、不进值守自动派工——推进机制另票落地；
2. **ticket_init 的 repo / project 必填语义**需为 nurse 模式放宽（临床票没有代码仓库）——另票；
3. **mode 看板筛选**（按 mode 过滤工单列表）——另票。

## 5. 与其他文档的关系

- [MODE-ARCHITECTURE.md](MODE-ARCHITECTURE.md)：三层架构（能力池 / 角色 / 模式）与落地路线 P1→P4——本文件是 P1「模式约定」的产物；
- 调度员技能 `sdlc-pipeline`「场景路由」段：执行层路由（mode 选择 → squad 选择，两层都要走）；
- AGENTS.md：患者隐私条款——nurse 模式载体脱敏纪律的硬约束来源（工单内容与看板展示同规则）；
- `IT_TEAM_CHARTER.md` / `CONSTITUTION.md`：IT 模式内的效力顺序不变（宪法 > 公约 > 技能 > 单棒任务包）。


## 演进约定（2026-12-27 需求方拍板）

模式与专票会话机制**保持现状**，待实际场景案例积累后优化。触发案例来源：0029 试点运行（首个专票会话实战）、真实 M/L 票流动、护士模式真实使用反馈。优化候补（已在池/文档）：并发预算看板显示（0036）、mode 看板筛选、nurse 推进机制、repo 必填放宽。


## 角色拆分判据总表（2026-12-27 系统化落档）

**核心原则：拆分由可观察信号触发，不由"感觉分工细就好"触发。**

### 六类触发场景
| 类型 | 触发信号 | 拆什么 | 先例 |
|---|---|---|---|
| ①知识域割裂 | 交付物技术栈/领域正交 | 独立角色 | frontend-dev/backend-dev（0039） |
| ②质量信号 | QA 打回模式化且修复不属于现有角色技能域 | 专业角色 | ui-designer（WI-2026-0038 落地——引入判据①「原型对外展示」触发，需求方拍板启动 UI 需求线） |
| ③职责分离（制度性） | 宪法/合规要求设计者不实现自己的设计 | 治理角色 | architect（0037 已落地）——不受负载约束 |
| ④上下文超载 | compression 频繁/打回率随复杂度上升 | 先拆票，再拆角色 | M/L 拆 backend/frontend 两票先例 |
| ⑤权限边界 | 能力集/权限冲突 | 权限角色 | 调度员 vs 岗位已分 |
| ⑥语言/生态 | 多语言项目并存+语言级质量信号 | 技能包→语言角色 | 两层方案（已定，暂存） |

### 反信号清单（坚决不拆）
①感觉分工细就好（无数据）②单栈小项目 ③负载低 ④拆分后需频繁互相求助（Flat 反例）⑤模型天然多能力且无质量信号

### 执行机制
飞轮捕捉打回模式 → 早会例行检查触发信号 → 拆分决策走 decision 载体（对抗论证，0022 先例）→ 裁决进 ADR。反面教材：双派事故中"拆新角色接手"是错误解法（正确=等待/续做）——拆分不是万能锤子。

## 角色决策记录（2026-12-27 需求方质询后定）

**aw-dev = 全栈角色**（保留，继续服务 S 票 / 单栈项目）：单栈代码库（autowonder-bundle 无前后端构建割裂）、今晚 8+ 票 QA 零前端弱信号、上下文连贯性价值。

**拆分触发判据**（任一触发 → 拆 frontend-dev/backend-dev，roleBindings 一行改配置）：
①代码库前后端分离成两个部署单元 ②前端交付物反复 QA 打回（视觉/交互质量信号） ③单票需前后端并行开发 ④dev 单票上下文超载。

**已拆出的视觉职责**：prototype 步骤 + ui-designer（0038）——dev 保留"按原型实现"，视觉专业归 ui-designer。

**ui-designer 引入判据入档（0038，原则 06 同款）**：①原型对外展示 ②设计系统维护 ③视觉反复打回——任一触发即启用 ui-designer / prototype 步骤；本次（0038）即响应①（需求方拍板启动 UI 需求线，2026-12-27）。

**状态更新（2026-12-27 晚，WI-2026-0039）**：判据①客观触发（需求方生产架构 = 前后端分离两个项目）→ frontend-dev / backend-dev 已落地；选用走模式①「开发角色三态」，拆票走调度员技能「前后端分离项目拆票规则」段。
