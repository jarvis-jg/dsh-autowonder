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
| 角色池 | `aw-*` 六岗（dispatcher / pm / dev / reviewer / qa / release）+ 池子全员（并列 preset 均可裁量点名）——**纯角色池，不承担模式入口语义** |
| 流水线库 | squads 全部 7 条：standard / fullchain / solo / quickfix / dev-review / greenfield / decision |
| 产物载体 | ticket（TICKET / HANDOFF / LOG / evidence）+ ADR（decisions/） |
| 入口 | 看板或会话直呼调度员 |
| 机器真源 | modes.json `it` 条目（`builtin:true` 只读；文件缺失 / 无 it 条目时由代码常量兜底） |

质量关键路径走预编排小队（状态机 + 审计 + 经验飞轮兜底）；探索 / 轻量 / 一次性任务走池子自由点名（调度员裁量）。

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
