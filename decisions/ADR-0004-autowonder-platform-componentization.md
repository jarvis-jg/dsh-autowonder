# ADR 草案 — WI-2026-0064 平台组件化与菜单 IA

> 状态：Proposed（待需求方拍板）· 规模 M · 技能 tech-design-planning（设计阶段只读）
> 本文件零代码改动；编号：DR=设计风险，A=待需求方确认假设。篇幅超 M 基线：decision 载体六决策+两节新增治理设计，完整性优先。

## 现状（实证）

**行模型**：profile 组合序 = bundles（`~/.dsh/profiles/desktop/package.json` `dsh.profile.bundles` 12 项）→ `cordis.patch.yml` patch 层（cordis.yml:1-4 注明 patch 层为行的定制面）。每条 patch 条目即一个「行」：`list_plugins` 显示 `patchId` 与 patch 条目 id 一一对应；行带 `enabled / readOnlyReason`。必开锁行是官方行自带属性：`management-required`（plugin-manager/timer/hmr/typert/api-gateway/remote-access 六行），`@local` insert 行**无**此属性（实证：digital-humans/ticket-usage/autowonder 三行均无 readOnlyReason）。
**多 row bundle 先例**：dsh-ppt-studio 4 行（design-skill/beautifier/visuals/classroom，classroom 经 patch `disabled: true` 关闭，cordis.patch.yml:58-59 ↔ rows enabled:false）；dsh-plugin-wallpaper-engine 一 bundle insert 10 行，注释明示「关一行只移除它自己的路由」（其 cordis.patch.yml 头注 + mascot-avatar/media-bridge 行注）。
**三个 @local 插件**：autowonder v3.4.2 单行（index.js：6 工具 255-416、/autowonder 前缀路由+SSE 425-460、双事件总线 243-249、self-reload 252；client.js：sidebar order 21@1240，看板页 5 tab 工单/项目/模式/待办池/经验 1178-1182）；ticket-usage v0.2.1 单行（index.js 161 行只读：GET /summary+/export.csv、60s 快照、缓存落 `~/.dsh/ticket-usage`；client.js：order 21@411 + footer glance order 10@428）；digital-humans v1.1.0 单行（index.js：preset 注册/注销+0057 桥消费 MODE_CHANGED 375-391、恢复扫描 355-369；client.js order 20@2476）。
**数字人名册**：`manage_digital_humans list` 实证 14 个（aw-* 六岗、aw-architect、ui-designer、dental-nurse-supervisor、护士模式三岗 dental-director/head-nurse/ppt-expert、frontend-dev/backend-dev）。frontend-dev/backend-dev 为 0039（2026-12-26）引入的前后端分离双角色，其后各票零实际派工（本工作区「前端」=DSH 插件原生 h() 渲染，归 aw-dev）。**需求方决议（2026-12-27，已执行）**：dental-nurse-supervisor 停用（可逆）；frontend/backend 转正为开发双岗；aw-dev 待退役（见开发岗拆分节）。
**并发度**：`CONCURRENCY_BUDGET = 5` 常量（lib/routes.js:110），估算=在途票数+常驻 1，注释明示**上界近似**（100-108）；GET /concurrency 跨工作区聚合（520-529）；消费点=看板页头徽章（client.js 1123-1129/1188-1189）与 KPI（1205-1210）。调度器侧预算规则是 SKILL 文字约定，非代码强制。
**落盘先例**：projects.json、modes.json 均在 workspace 根，withLock+atomicWrite（project-store.js:1-15、mode-store.js:1-15）；排序偏好现为浏览器 localStorage（client.js 1194-1197）。
**近期约束**：0057（de-builtin）~0063（toast 对比度）零回归；0060 拍板「不告警、不停工」——熔断语义已删；0062（standard-ui，step=prototype）正在重设计看板+用量两页，不做清单含「新功能业务逻辑」。

## D1 组件清单与开关矩阵

**方案**：autowonder-bundle 改造为「一 bundle 多 row」（wallpaper-engine 语义 A：主 patch 是行集合唯一真源）。开关载体一律 **cordis.patch.yml row**（插件管理页原生开关+HMR），**不做**运行时 config 开关——两套开关机制=两套状态与 UI，违背「对齐主题插件模型」目标。

| 组件（row） | 内容 | 开关 | 载体 |
|---|---|---|---|
| autowonder（主行） | 工单核心：ticket-store/verifier、6 工具、看板路由+SSE、看板页（工单/待办池/经验 tab） | **必开=结构必开**（不拆行即不可关） | bundle 主 row |
| autowonder-projects | 项目配置（project-store+面板） | 可选，默认开 | insert row |
| autowonder-modes | 模式管理+桥 emit 侧 | 可选，默认开（关则桥静默，恢复扫描兜底） | insert row |
| autowonder-backlog | 待办池+值守联动 | 可选，默认开 | insert row |
| autowonder-settings | 配置页+并发度估算（见 D3） | 可选，默认开 | insert row |
| digital-humans（平台必开组件） | 全流水线 preset 注册（IT 岗+开发双岗+ui-designer+护士三岗）、桥消费、恢复扫描（见 D5） | **必开=纪律必开**（独立 bundle 零改动） | 独立 bundle 单行（不并入） |

**对抗**：反方①「insert 行也可关主行，必开是伪命题」——驳：主行关=整个 AutoWonder 平台卸载语义（工具+看板全消失），与「必开组件锁定」业务意图一致；反方②「不做运行时开关太保守，配置页里加开关更灵活」——驳：配置页开关只能停前端面板，停不掉已注册的工具与路由（row 级才是真卸载），形成「看起来关了其实还在」的假开关；反方③「拆 5 行管理成本高」——驳：先例（wallpaper-engine 10 行）证明行数不构成负担，patch 单文件即真源；反方④「digital-humans 既然专属就该并入 bundle」——驳：见 D5，名分不改变功能与成本结构。
**裁决**：按上表 6 组件。必开锁的 UI 语义受限于 DSH：`management-required` 仅官方行可标（实证）——主行用「结构必开」（不拆行即不可关），digital-humans 用「纪律必开」（AGENTS.md 禁用前逐名确认+宪法第 6 条不可逆授权）。若需求方要求 row 级锁图标，需官方能力，交 **A-1**。

## D2 用量插件并入 vs 保持独立

**正方并入**：插件管理页统一开关、版本单点、看板↔用量数据契约（排序用 usage 数据，client.js:54 `sort.unavailable` 降级已存在）同 repo 同测。
**反方驳「并入」**：① ticket-usage 读的是**会话日志**（~/.dsh sessions+fold 缓存，index.js:20-30），是横切能力而非工单域独占，workspacePath 可配、天然多工作区——并入把它焊死在 AutoWonder；② 0060 刚以「范围恰 ticket-usage/**」的 quickfix 独立收尾，并入后此类票必须连 autowonder 一起回归（违背零回归红线的成本模型）；③ 0062 正在跑两页，并入改变实现载体=范围重开。
**正方独立**：松耦合、演进独立。
**反方驳「独立」**：① 跨插件 HTTP 契约（/summary 字段被看板排序消费）无同步保障，漂移只能靠运行时报错发现；② 菜单与开关体验割裂：用量独立成行，与看板/配置不同组，「平台内统一管理」落空；③「未来第三个消费方」出现时再并入，迁移成本更高。
**裁决**：**保持独立插件，升级契约治理**（名义并入平台 IA，物理独立）：看板↔用量消费字段做双向锁定测试（0057 字面量+双测先例，DR-2）；菜单/命名/order 按 D4 统一为 AutoWonder 域。**升级触发器（A-2）**：出现第三个消费 usage 数据的插件时，按 wallpaper-engine 子包模型并入。理由权重：变更面控制（硬约束③）> 统一开关收益的边际价值。

## D3 配置页信息架构（新组件 autowonder-settings）

**分区**：
1. **项目配置**：ProjectsPanel 整体迁入（同一组件复用，projects.json 落盘不变）；看板页 tab 由 5 收敛为 3（工单/待办池/经验）——交 **A-4**。
2. **并发度**：上限 N（默认 5）落盘 workspace 根 `autowonder.json`（与 projects.json/modes.json 同目录同模式：withLock+atomicWrite、损坏拒绝覆盖、缺失回落默认 5）。读侧：routes.js 常量改「每次请求读配置」，GET /concurrency 的 budget 即配置值——**徽章自动联动**（同一路由，client.js 1123 不用改）；**调度器联动**=调度员 SKILL 改为「预算以 GET /concurrency 返回为准」（文字约定，列入 0068 文档票）。**明确不做熔断/自动停工**（0060 拍板）：上限只影响徽章颜色与提示文案。
3. **排序偏好**：默认维度/方向迁入配置文件（跨设备一致）；localStorage 降级为兜底。
4. **扩展位**：仅 IA 分区+说明文案，不实现功能（不做清单纪律）。
**生效路径**：配置文件不在 bundle 目录内，不触发 self-reload/HMR；读侧现读 ⇒ **保存即时生效**，零重启。插件 row 开关才走 profile HMR。
**对抗**：反方①「配置文件放 workspace 会被 git 跟踪/污染」——驳：workspace 根已有 modes.json/projects.json 同位先例，且值属工作区语义（不同工作区不同预算）；反方②「并发度该做成硬限流（超限拒绝开票）」——驳：0060 需求方原话「不要超预算的就不工作了，调度都停了」；且估算是上界近似（routes.js:100-108），拿估算做硬闸是伪精度——UI 文案必须标「估算值」（**DR-1**）；反方③「项目配置迁走后看板用户迷路」——驳：单用户场景 tab 收敛降低复杂度，迁移当次在配置页头部放看板跳转链接兜底。

## D4 菜单 IA

**归属总表**（现状撞号实证：autowonder 与 ticket-usage 均 order 21）：

| 菜单项 | 来源组件 | order | 默认钉选 |
|---|---|---|---|
| 工单看板 | autowonder 主行 | 20 | 默认钉 |
| 工单用量 | ticket-usage（独立插件） | 21 | 默认钉 |
| 工单配置 | autowonder-settings | 22 | 默认钉（需求方点名入口） |
| 数字人工作台 | digital-humans（现 20，让位改 23） | 23 | 默认钉 |
| 插件 / 自动化任务 | DSH 官方页 | 官方 | 不动 |

**命名规范**：工单域页面统一「工单×」开头（工单看板/工单用量/工单配置），非工单域不加前缀；中文 4-6 字；label 与 tab 文案同源（locale 键唯一真源）。
**用户自钉策略**：无新增自钉项；侧栏底部「今日 tokens」glance（ticket-usage client.js:428-433）保持为唯一快捷位。
**对抗**：反方①「order 全局让位会改变用户已习惯的顺序」——驳：撞号本是不可预期顺序（DR-3），一次收敛换长期确定性；反方②「工单配置该收进看板页 tab」——驳：需求方原话②点名「独立配置菜单」，且配置是低频全局动作，混在工单 tab 违背高频/低频分离；反方③「数字人工作台改 23 动了平台组件」——驳：改的只是展示 order（一行常量），不改 bundle 归属、数据域与依赖。

## D5 数字人边界（前提已变更：AutoWonder 专属）

**前提变更记录**：需求方 2026-12-27 拍板「数字人工作台就是 AutoWonder 专属」，推翻 TICKET 硬约束中「服务所有模式（it+nurse），不是 AutoWonder 专属」的前提（推翻约定：需求方异议以需求方为准）。影响：D5 论证基础由「跨平台共享件」改为「平台组件」；D2 结论不受影响（ticket-usage 的独立理由=读会话日志的横切能力，与数字人无关）。
**裁决：纳入 D1 矩阵为必开组件，物理保持独立 bundle 零改动**。理由：① 功能面=全平台岗位供给：IT 岗+开发双岗+ui-designer+护士三岗的全部 agent preset 都由它注册（index.js preset 注册/注销+恢复扫描），关掉=两条流水线同时失能，无「可选」资格；② 数据域与演进独立：`~/.dsh/digital-humans` 档案库、delegationTargets 生态、UI 工作台（client.js 2490 行）体量远超工单核心，并入是大手术；③ 必开的实现=纪律必开（AGENTS.md 禁用前逐名确认+宪法第 6 条不可逆授权），是现行有效约束，不依赖 DSH 硬锁。
**对抗**：反方①「既然专属就该物理并入 bundle（packages/ 子包模型），名实合一」——驳：并入动 manifest/patch 全局结构，违背零回归红线的成本模型；收益仅插件管理页同组展示（纯视觉）；桥契约（MODE_CHANGED）现为跨行显式契约（字面量+两端双向锁定测试），并入会把显式契约弱化为包内隐式依赖；未来若并入可平滑迁移，不必现在做；反方②「必开组件就该标 readOnly 硬锁」——驳：@local 行无硬锁能力（A-1 实证），纪律必开+需求方唯一授权已是更强的业务锁；反方③「拆成『工作台页』与『preset 服务』两行更细」——驳：preset 服务无独立用户价值（单独关=数字人全部失联），违背「拆出的都是可选且有独立价值」判据。
**桥接归属**：维持双向职责——emit 侧在 autowonder（数据所有者，mode-store.js:27），消费侧在 digital-humans（preset 所有者，index.js:375-391）；契约=事件名字面量+两端测试双向锁定（mode-presets.test.js:52），不设第三个桥组件。模式管理拆可选 row（D1）后边界自洽：关 modes row ⇒ 无事件，已注册 preset 不受影响，重载由恢复扫描重建（index.js:355-369）。

## 数字人名册治理（决议终态，已执行）

| 组 | 数字人 | 终态 | 依据 |
|---|---|---|---|
| 流水线骨干（8） | aw-dispatcher/pm/reviewer/qa/release、aw-architect、ui-designer、aw-dev* | 保留（*aw-dev 退役时序见开发岗拆分节） | IT 流水线每票在用 |
| 开发双岗（2） | frontend-dev、backend-dev | **转正**（由移除候选改为开发主力，0039 能力启用） | 需求方拍板：aw-dev 退役，双岗替代 |
| 护士模式骨干（3） | dental-director、head-nurse、ppt-expert | 保留 | 模式调度人格+执行核心+汇报产物，delegationTargets 已绑定 |
| 已停用（1） | dental-nurse-supervisor | **已停用（可逆）** | 需求方拍板；能力被护士三岗覆盖，早期单岗助手冗余 |

**执行机制（已按决议执行停用）**：停用=`manage_digital_humans toggle enabled:false`——工作台隐藏、preset 不再注册，档案与技能文件完整保留，恢复=toggle 翻回，零风险。物理删除（本次未执行、不计划）=删仓内 `digital-humans/profiles/<id>/` + 清运行时 `~/.dsh/digital-humans/` 记录，动 ~/.dsh 前须逐名向需求方确认（AGENTS.md 红线）。**联动注意**：AGENTS.md「口腔诊所事务找 dental-nurse-supervisor」入口指引需随停用更新（指到护士模式入口），列入 0068 文档票。
**对抗**：反方①「停用不如直接删除干净」——驳：删除不可逆（运行时记录无 git 兜底），停用保留回滚通道，符合宪法第 6 条不可逆授权纪律；反方②「护士模式也可能不用，一并停」——驳：三岗是模式骨干且 delegationTargets 绑定，停用即护士模式失能，与单岗冗余性质不同；反方③「名册变动该等组件化一起做」——驳：名册治理是 preset 数据操作，与 bundle 多 row 改造零依赖，延期只延长入口指引失真期。

## 开发岗拆分（需求方拍板：aw-dev 退役，frontend-dev + backend-dev 替代）

**1. 派工路由规则（implement 棒）**。文件面定义（单仓插件栈）：
- **前端面**：两插件 client.js、locale/*.json、CSS 字符串、页面交互与视觉；
- **后端面**：两插件 index.js、lib/*（ticket-store/project-store/mode-store/routes.js 等）、cordis.patch.yml、package.json、服务端 test/*。

| 规则 | 票型 | 派工 | 机制 |
|---|---|---|---|
| R1 单面票 | 改动恰一面 | 前端面→frontend-dev；后端面→backend-dev | 现行流程不变 |
| R2 跨面票（**我们常态**：client.js+lib 同票） | S/M 且两面改动 | **主区域择一**：验收主战场所在面定主岗；另一面由主岗同票承担 | 任务包**显式跨面声明**（「本票跨面，主岗 X，兼改 Y 面」）；design+plan 产出轻量契约文件 `evidence/api-contract.md`（路由 path/字段/错误码增量），跨面改动按契约对齐（防漂移） |
| R3 拆票并行 | L 规模 / 跨插件双 client / 两面均重（>150 行） | backend 票+frontend 票并行+integrate 收口 | 沿用 0039 契约先行拆票规则，域从「两仓库」改「两文件面」 |

**推荐：缺省 R2**，R3 仅判据命中。理由：流水线常态是单仓 M 以下票，双岗接力的流程成本高于实现成本；契约文件只在跨面票强制。
**对抗**：反方①「所有票两岗接力（后端先行前端消费）」——驳：每票多两轮派工+交接，S 票流程>实现；反方②「所有跨面票都拆两票」——驳：拆票/核验/合并的固定开销×票量，吞吐下降；反方③「不设契约文件，主岗口头对齐即可」——驳：跨面漂移只能运行时发现（0039 教训正是为此立契约纪律），轻量契约文件是必要保险（DR-4）。

**2. 岗位边界适配（单仓插件栈重划，实现票执行）**：frontend-dev persona 把「前端项目（独立部署单元）的构建/组件/状态管理」改为「插件前端文件面：原生 h() 渲染+CSS 字符串、无构建步、locale 与页面交互」；backend-dev persona 把「后端项目（独立部署单元）的业务/数据/API」改为「插件服务端文件面：index.js+lib/*（stores/routes/verifier）+patch manifest+服务端测试」。两条纪律保留并降域：契约漂移防护（跨面票按 api-contract.md）、越面改动须任务包声明。调度员路由按 R1/R2/R3 执行。

**3. aw-dev 退役时序（硬序）**：① **接线票先行**：调度员 SKILL 派工映射（R1/R2/R3 路由段）、modes.json roleBindings（dev 槽位→按路由取双岗）、squads/*.yaml roles、QA/评审规则文本——**接线落地前 aw-dev 不得停用**（否则 implement 棒无岗可派）；② 在途票按原任务包走完（不中途换岗）；③ **退役票**：AGENTS.md/IT_TEAM_CHARTER §5/AUTOWONDER_DSH_GUIDE 岗位表联动+`manage_digital_humans toggle aw-dev` 停用（可逆）+观察期；④ 物理删除不执行（同名册纪律）。
**对抗**：反方①「接线与退役合一票省一轮」——驳：退役是 preset 数据操作，接线是 SKILL/modes/squads 文件改动；合一则打回时岗位路由已断（流程不可用）；反方②「在途票强制切换双岗」——驳：中途换岗=任务包作废重写，违背交接规范「沿用原任务包」纪律。

**4. QA/评审感知**：评审（aw-reviewer）**零 persona 改动**——审 diff 与 head_commit，与岗无关；拆票并行时沿用 0039 契约对账审查。QA 补一条（写入接线票的 SKILL 修订）：跨面票（R2）的 D-n 验证项必须**覆盖两面的 AC**（前端交互+服务端行为），不得只验主岗面；R3 并行票由 integrate 收口做端到端合并验证。

## D6 实现拆票表

| 票 | 内容 | squad | size | 依赖 |
|---|---|---|---|---|
| WI-2026-0065 | autowonder-bundle 多 row 组件化（D1 表 5 行 patch+自测；含 order 让位常量） | dev-review | M | 无，先行 |
| WI-2026-0066 | autowonder-settings：配置页四分区+autowonder.json 落盘+并发度读侧联动+徽章/KPI 联动测试 | standard | M | 0065 |
| WI-2026-0067 | 菜单 IA 收敛（order 全量、命名规范、看板 tab 5→3 迁移、项目 tab 迁移） | dev-review | S-M | 0066 |
| WI-2026-0068 | 文档票：契约锁定测试（看板↔用量字段）+调度员 SKILL「预算以 /concurrency 为准」+AGENTS.md 数字人入口指引更新 | quickfix | S | 0066 |
| WI-2026-0070 | 开发岗拆分接线：双岗 persona 单仓适配+调度员 SKILL 派工映射（R1/R2/R3）+modes.json roleBindings+squads roles+QA 跨面验证规则 | dev-review | M | 无，可与 0065 并行 |
| WI-2026-0071 | aw-dev 退役：文档联动（AGENTS.md/CHARTER §5/GUIDE）+toggle 停用+观察期 | quickfix | S | 0070 + 在途票清空 |

**与 0062 衔接**：0062 不改载体、继续两页重设计（不做清单排除新页面）；0066 配置页**不并入** 0062 设计轮（范围纪律），视觉基座（0062 产出的设计 token/原型）直接复用，两票并行时 0066 排 0062 实现票之后。是否让 ui-designer 为配置页补一版原型 → **A-3**。0065/0066/0067 的 implement 棒按 R2 主区域择一派岗（接线落地后自动生效）。
**对抗**：反方①「组件化与配置页合一票」——驳：多 row 改造动 manifest/patch 结构（全局性），配置页动功能（局部性），合票打回粒度变粗；反方②「先配置页后组件化」——驳：配置页本身是新 row，依赖 D1 行结构存在，顺序不可倒置；反方③「菜单 IA 不值得单独一票」——驳：含 tab 迁移（用户可见变化）与撞号修复（行为变化），需独立验收面；反方④「0070 接线并入 0065（都是结构改动）」——驳：0070 动的是数字人档案与调度规则（跨插件+流程），0065 动的是 bundle manifest（单插件），验收面与打回对象完全不同。

## 待需求方拍板（分叉清单）

- **A-1** 必开锁用「结构必开/纪律必开」替代锁图标，是否接受？（锁图标需 DSH 官方能力）
- **A-2** D2 采独立案；同意「第三个消费方出现时升级并入（子包模型）」触发器吗？
- **A-3** 配置页原型：复用 0062 设计基座直接实现，还是并入 0062 设计轮出一版？
- **A-4** 项目配置从看板页迁入配置页（看板 tab 5→3），接受吗？
- **A-5** 并发度上限默认 5 不变（仅改为可配置），需要改缺省值吗？
- **A-6** 开发岗路由缺省 R2（跨面票主区域择一+轻量契约文件），接受吗？（R3 拆票判据不变）
- **A-7** aw-dev 退役时序（接线→在途票走完→停用观察→物理删除另票确认），接受吗？

## 设计风险

- **DR-1** 并发度是上界估算，配置上限≠真实并发控制；配置页与徽章文案必须标「估算」。
- **DR-2** 看板↔用量跨插件 HTTP 契约无同步保障，靠 0068 锁定测试补齐。
- **DR-3** order 让位与撞号修复会改变现有菜单顺序（需求方可见）。
- **DR-4** R2 跨面票若契约文件缺失或过时，两面改动漂移；靠「跨面票必须出 api-contract.md」+QA 覆盖两面 AC 兜底。

## 验证记录（只读）

- `list_plugins`（269 行）：readOnlyReason/patchId/多 row 先例与三 @local 单行实证；`manage_digital_humans list`：14 数字人名册实证。
- `~/.dsh/profiles/desktop/{package.json,cordis.patch.yml,cordis.yml}` 与 wallpaper-engine patch：bundle→row 结构实证。
- 读 autowonder-bundle/{index.js,client.js,lib/routes.js,lib/{project,mode}-store.js}、ticket-usage/plugin/{index.js,client.js}、digital-humans/{index.js,client.js,lib/mode-presets.js}、WI-2026-{0039,0060,0062} TICKET/HANDOFF/evidence。

> 拆票表编号校正（2026-12-27）：实际开票按顺序分配——0065 组件化｜0066 开发岗接线（原表 0070）｜0067 配置页（原 0066）｜0068 菜单 IA（原 0067）｜0069 文档票（原 0068）｜0070 aw-dev 退役（原 0071）。

