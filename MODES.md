# MODES.md —— 模式清单（模式化数字人架构 · P1 落地）

> 定位：本文件是三层架构（见 [MODE-ARCHITECTURE.md](MODE-ARCHITECTURE.md)）中**模式层**的清单真源——
> 每种模式由四个构成要素定义，需求进来先定 mode、mode 内再选流水线。
> 执行层路由表在调度员技能 `sdlc-pipeline` 的「场景路由」段（仓内快照与运行时的同步由调度员维护）。
> 来源：WI-2026-0027（P1 模式约定）。

## 1. 模式是什么

**模式 = 场景化的调度配置档**，不是新会话类型。**数字人只是数字人（角色），模式是模式（独立配置对象）**：数字人在任何模式里都是纯角色池成员，不承担模式入口语义；调度人格是模式的引用项（modes.json 的 `dispatcher` 字段）。同一个数字人可跨模式复用（如 PPT 技能既服务诊所汇报也服务技术文档）；squads 不是"数字人分组"，而是 IT 交付模式的流程配置。

**单 workspace 多模式**：所有模式的工单同住本工作区 `tickets/`，靠工单 frontmatter 的 **`mode` 字段**区分（取值 `it` / `nurse` / …，**缺省 `it`**）。工单载体骨架（TICKET / HANDOFF / evidence）**跨模式通用**——0022 spike 已证明，载体差异只是推进序列 + 产物约定，不需要新骨架。

**机器真源（WI-2026-0030；WI-2026-0057 语义收敛）**：工作区根 `modes.json`（数组）——所有模式同清单落盘；it 为缺省种子自定义模式（`builtin:false`，与自定义模式同待遇，可编辑删除）；`builtin: true` 旗标保留给 DSH 原生模式（当前无），带旗标条目只读、不可编辑删除，id 不参与内置判定；文件缺失 / 损坏 / 无 it 条目时由代码常量兜底补种缺省 it（「无配置 → 缺省 it」向后兼容）。看板「模式」页签读写该文件；`ticket_init` 开票即按所选模式的 `squads` 白名单校验，越界报错。

**两层路由，都要走**：

1. **mode 选择**（场景路由，调度员技能「场景路由」段）→ 决定调度人格（引用项：modes.json `dispatcher` 字段）/ 可用载体 / 推进序列；
2. **流水线选择**（既有规则表）→ mode 内决定 squad。

## 2. 模式清单

### 模式① IT 交付模式（现状 · mode=`it`）

| 构成要素 | 配置 |
|---|---|
| mode 字段 | `it`（缺省值——工单 frontmatter 不写 mode 即本模式） |
| 调度人格 | **入口=转发器 `aw-forwarder`（只分派，不执行流程；modes.json `it.dispatcher` 字段，存裸 id，WI-2027-0020）**；调度员角色由 `roleBindings.dispatcher` 指定 → `aw-dispatcher`（专票会话让位目标，模式预设 dh-mode-it 的 persona 即转发器） |
| 角色池 | `aw-*` 七岗（dispatcher / pm / architect / dev / reviewer / qa / release——architect 为治理角色，design+plan 棒归属，WI-2026-0037 落地）+ 前后端双角色（frontend-dev / backend-dev，WI-2026-0039 落地）+ ui-designer（prototype 棒视觉职责，WI-2026-0038 落地——由 dispatcher 按 squad roles 点名派工，未入 it.roles 机器池）+ 池子全员（并列 preset 均可裁量点名）——**纯角色池，不承担模式入口语义** |
| 流水线库 | squads 全部 8 条：standard / fullchain / solo / quickfix / dev-review / greenfield / decision / standard-ui（UI 重度需求线，WI-2026-0038：clarifying → prototype → design+plan → implement → reviewing → testing → releasing，prototype 棒 ui-designer 出高保真 HTML 原型） |
| roleBindings（说明） | design+plan → `aw-architect`：STEP_ROLE 已改绑，legalTransition 守卫对含设计棒的票强制 assignee=architect；IT 模式 roleBindings 数据模型待 WI-2026-0030 落地后进 modes 数据 |
| 产物载体 | ticket（TICKET / HANDOFF / LOG / evidence）+ ADR（decisions/） |
| 入口 | 看板或会话直呼入口——**入口=转发器 `aw-forwarder`（只分派），调度员角色由 `roleBindings.dispatcher` 指定（→ `aw-dispatcher`）**；每件事一个独立专票会话，入口只路由不执行 |
| 机器真源 | modes.json `it` 条目（缺省种子自定义模式，`builtin:false` 同待遇可改删；文件缺失 / 无 it 条目时由代码常量兜底补种） |

质量关键路径走预编排小队（状态机 + 审计 + 经验飞轮兜底）；探索 / 轻量 / 一次性任务走池子自由点名（调度员裁量）。

**开发角色三态（2026-12-27 判据①触发，WI-2026-0039 落地）**：

1. **aw-dev 全栈**：服务 S 票与单栈项目——原子变更、上下文连贯，仍是缺省选择；
2. **frontend-dev + backend-dev 双角色**：服务前后端分离项目的 M/L 票——契约先行（design+plan 产 API 契约文件）、backend/frontend 两票并行、integrate 票端到端联调收口（拆票规则见调度员技能「前后端分离项目拆票规则」段）；
3. **选用规则 = 拆分判据①**：部署单元前后端分离且需求可按仓库切开 → 双角色；否则全栈。判据②③④（QA 打回信号 / 单票需并行 / dev 上下文超载）任一触发同样切双角色。

### 模式② 口腔科管理模式（试点运行 · mode=`nurse`）

> **状态**：试点运行（落地票 **WI-2026-0029**——代码侧交付完成：`nurse-mgmt` 流水线 + 三数字人技能包 + 白名单双向校验。**生效前置条件（release 数据动作，未做前模式不可用）**：① 看板「模式」页签 POST /modes 登记 nurse 条目（`squads:['nurse-mgmt']`）；② 三 preset 同步 `~/.dsh` 运行时——操作步骤见工单 evidence/code-delivery.md「release 操作说明」，同步窗口提示同 0037 D-4 先例）。
> **沿革注记（ADR-0005 D4）**：`mode=nurse` 系历史沿革（0029 试点期定名），语义=口腔科管理模式——显示名已更名，id 与产物目录 `outputs/nurse/` 随 id 保留（工单 frontmatter / 历史票 / 预设 id 全部引用，内部稳定标识不动）。
> **主场景 = 管理运营助手**（需求方 v2 定义）：排班、培训文档、院感质控、耗材台账、运营数据分析与汇报 PPT；v1 的临床病例载体设想降级为未来扩展（V-G）。
> **两层迭代**（向上管理架构）：一句话需求 → 调度员接需求/开票 → 老总业务拆解 → 门诊运营主管产出初稿 → 老总消化（打回回初稿或通过，打回迭代缺省 ≤ 2 轮，超限升级人工，V-B）→ 老总签发产物到 `outputs/nurse/`。
> **入口人格（ADR-0005 A-10 / DR-8）**：原入口=口腔科管理-调度员（纯流程：接需求 / 开票 / 派工 / 催办，不做业务判断；WI-2027-0020 起现入口=转发器 `aw-forwarder`，见本段末「入口更新」）；业务判断归老总（拆解 / 评审 / 签发）；老总可经 `dh-dental-director` preset 直呼兜底。IT 调度员收到临床问题按转介话术移交（见技能「场景路由」段）。**入口更新（WI-2027-0020，2027-01-02）**：模式会话入口改为转发器 `aw-forwarder`（只分派，与 IT 模式共用同一人格文件）；口腔科管理-调度员改由 `roleBindings.dispatcher` 指定（专票会话让位目标），「入口不做业务判断」的边界不变。nurse 票不进值守自动派工（缺口见 §4 演进）。

| 构成要素 | 配置 |
|---|---|
| mode 字段 | `nurse`（非缺省——工单 frontmatter 显式 `mode: nurse`；缺省 `it` 不写键，0030 语义） |
| 调度人格 | **入口=转发器 `aw-forwarder`（只分派；modes.json `nurse.dispatcher` 字段，与 IT 模式共用同一人格文件——模式预设 dh-mode-nurse 的 persona）**；调度员角色由 `roleBindings.dispatcher` 指定 → `clinic-dispatcher`（口腔科管理-调度员，专票会话让位目标：纯流程接需求/开票/派工/催办/轮次台账，不做业务判断——A-10「入口不做业务判断」语义由此继承）；业务拆解/评审/签发归老总（DR-8，见上） |
| 角色池 | 3 角色：`clinic-dispatcher`（口腔科管理-调度员：纯流程入口）+ `dental-director`（口腔科管理-老总：业务拆解/评审/签发）+ `head-nurse`（口腔科管理-门诊运营主管：执行核心七技能——排班 / 培训六模块 / 院感质控 / 耗材台账 / 运营数据分析 / 营销合规挖掘 / 汇报 PPT 工艺自产）——**纯角色池，不承担模式入口语义**；ppt-expert 已停用（A-8 乙案，PPT 工艺内建运营主管，可逆不删档） |
| 流水线库 | `nurse-mgmt`（squads/nurse-mgmt.yaml：clarifying 老总拆解 → design+plan 门诊运营主管初稿 → reviewing 老总消化打回或通过 → releasing 老总签发；roles 用机器岗位键 pm/architect/reviewer/release；数字人绑定在 nurse 条目 roleBindings：pm→dental-director / architect→head-nurse / reviewer→dental-director / release→dental-director） |
| 产物载体 | **管理交付物**（载体类型 `management-deliverables`，中文标签见模式卡映射，ADR-0005 D1）：真实 docx/xlsx/pptx 文件落 `outputs/nurse/`（脱敏后，releasing 棒经 WPS/office 工具生成；产物目录不入 git） |
| 隐私红线 | **患者数据零出现（V-D）**：患者一律 visit-id，不写姓名 / 病历号 / 电话（AGENTS.md 患者隐私条款；红线写进三数字人 guardrails 与全部产物模板，看板展示同规则——纪律写进载体，不靠事后提醒）；员工排班 / 培训类内部信息按需允许并标注「内部使用」 |
| 营销合规 | **V-E**：营销点挖掘与文案不夸大疗效、不承诺治愈率、不使用未经授权的患者形象与证言；营销类产物页脚固定「供管理层决策参考，对外发布前需合规审查」（head-nurse `marketing-mining-compliance` 技能内置自查清单） |
| 迭代纪律 | reviewing 打回迭代缺省 ≤ 2 轮，超限升级需求方人工决策（V-B 程序性纪律，写进口腔科管理调度岗（clinic-dispatcher）技能文本与流水线注释，无机制字段） |
| 入口 | 诊所会话 / IM——**入口=转发器 `aw-forwarder`（只分派；模式预设 dh-mode-nurse shadow，随桥自动更新），调度员角色由 `roleBindings.dispatcher` 指定（→ 口腔科管理-调度员）**；老总直呼兜底（`dh-dental-director`）；路由见调度员技能「场景路由」段 |
| 机器真源 | modes.json `nurse` 条目（release 经看板「模式」页签 POST /modes 登记，`squads:['nurse-mgmt']`；白名单校验由 0030 `ticket_init` 机制执行：nurse 票传 it 流水线 → ERR，it 票传 nurse-mgmt → ERR，双向防串） |

### 模式③+（预留空位）

新模式按第 3 节四要素定义后在此登记（同一张四要素配置表格式，含 mode 字段取值）。当前没有第三个模式在规划中。

## 3. 新模式的构成四要素（加一种模式的最小清单）

模式的**判别符是工单 frontmatter 的 `mode` 字段**（单 workspace 多模式）；四要素定义该 mode 的内容：

| 要素 | 是什么 | 落位 |
|---|---|---|
| **调度人格** | 本模式的会话入口人格（模式里是引用项：modes.json `dispatcher` 字段）。**2027-01-02 起入口=转发器 `aw-forwarder`（只分派），调度员角色由 `roleBindings.dispatcher` 指定**——负责识别场景、派工与汇报的调度员可以是复用的 dispatcher，也可以是领域主管扩调度能力 | `digital-humans/profiles/<preset>/` + modes.json 条目 |
| **角色池** | 本模式下可被点名 / 派工的数字人集合（岗位 preset + 池子全员；技能跨人设共享正是 preset 机制的设计）——**纯角色池，不承担模式入口语义** | `digital-humans/profiles/` 并列条目 + modes.json `roles` 字段 |
| **流水线库** | 本模式可用的岗位排列组合定义（squad yaml）；轻量模式可先不设、走调度员裁量点名 | `squads/*.yaml` + 调度员技能 §1 序列说明 |
| **产物载体** | 本模式产出物的形态与约定（ticket 文件组 / 管理交付物 / PPT…），**含该载体的质量门禁与脱敏纪律**——纪律写进载体，不靠事后提醒 | 工作区根约定文档 + 对应 checklist |

**加一种模式的最小动作（4 步）**：

1. 看板「模式」页签新建条目（落盘工作区根 `modes.json`；it 为缺省种子自定义模式，可编辑删除——引用存在性由表单「校验」按钮把关），本文件 §2 同步加一张四要素配置表（状态标「规划」，注明落地票号占位，并登记 frontmatter `mode` 取值）；
2. 调度员技能「场景路由」规则表加一行（需求特征 → mode）；入口是转发器 `aw-forwarder`（只分派）时，附一句转介话术；
3. 备齐所需 preset（调度人格、角色）与载体约定（门禁 / 脱敏写进载体本身）；
4. 用一张 S 票试点跑通后，把本文件与路由表状态同步改「运行」。

## 4. 演进（已知缺口，不在本票实现）

1. **nurse 票值守自动派工**：0029 已落 `nurse-mgmt` 流水线（会话 / 专票会话推进）；值守循环仍为 IT 模式设计，nurse 票不进值守自动派工 / 重派——值守接入另票；
2. **ticket_init 的 repo / project 必填语义**需为 nurse 模式放宽（临床票没有代码仓库）——另票；
3. **mode 看板筛选**（按 mode 过滤工单列表）——另票。

## 5. 与其他文档的关系

- [MODE-ARCHITECTURE.md](MODE-ARCHITECTURE.md)：三层架构（能力池 / 角色 / 模式）与落地路线 P1→P4——本文件是 P1「模式约定」的产物；
- 调度员技能 `sdlc-pipeline`「场景路由」段：执行层路由（mode 选择 → squad 选择，两层都要走）；
- AGENTS.md：患者隐私条款——nurse 模式载体脱敏纪律的硬约束来源（工单内容与看板展示同规则）；
- `IT_TEAM_CHARTER.md` / `CONSTITUTION.md`：IT 模式内的效力顺序不变（宪法 > 公约 > 技能 > 单棒任务包）。


## 演进约定（2026-12-27 需求方拍板）

模式与专票会话机制**保持现状**，待实际场景案例积累后优化。触发案例来源：0029 试点运行（首个专票会话实战）、真实 M/L 票流动、口腔科管理模式真实使用反馈。优化候补（已在池/文档）：并发预算看板显示（0036）、mode 看板筛选、nurse 推进机制、repo 必填放宽。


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
