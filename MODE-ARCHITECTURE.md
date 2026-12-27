# 模式化数字人架构：场景模式 × 能力池 × 智能调度

> 2026-12-27 · 回应需求方三问：①模式（IT 开发/护士主管）与智能调度怎么联动 ②数字人能否跨场景复用（PPT 专家） ③预编排小队 vs 自由池子哪种好
> 业界调研（2026-12）：实证基准与综述见文末引用。

## 一、先纠正一个事实：池子已经存在，小队是 IT 模式的实现

当前 DSH 的数字人**本来就是池子**：dental-nurse-supervisor 与 aw-* 六岗位是并列 preset，调度员按需点名。autowonder 的 squads 不是"数字人分组"，而是 **IT 交付模式的流程配置**（岗位排列组合）。所以问题不是"小队 vs 池子二选一"，而是**为不同场景定义不同的模式配置**。

## 二、业界对标（2026 实证）

| 产品/研究 | 编排哲学 | 对我们的启示 |
|---|---|---|
| MetaGPT | SOP 流水线（软件公司角色） | 与我们 squads 同构——预编排路线被验证 |
| CrewAI | 预编排 crew + hierarchical manager | 实证：分层协调任务指派 +34%，**但缺适应性**（IEEE 混合架构研究） |
| AutoGen | GroupChat/Swarm 自由对话 | 实证：计划适应性 +28%，**但 token 贵** |
| LangGraph | 显式状态图 | 与我们 legalTransition 状态机同构 |
| Agent-Oriented Planning（ICLR 2025） | Meta-Agent 动态拆解+重规划 | "池子+智能调度"的学术版；初始分解可推翻重来做中间产物 |
| 协作类型学综述（arXiv 2501.06322） | 五种组织形态 | **反银弹结论：灵活交互场景 Flat 池子优于层级小队** |
| 450 次运行基准（Zenodo 2026） | 5 框架 × 6 模型 | **任务成功率几乎全由模型决定**——框架/模式选择影响的是 token 成本与可维护性，不是成败 |

**综合结论**：没有普适形态。**流程清晰的质量关键路径用预编排（小队）；探索/轻量/跨场景用池子自由编排；由"模式"决定默认权重。**

## 三、三层架构（适配 DSH preset 机制，零新框架）

```
能力池（技能层）    全局技能：ppt-design-mastery / systematic-debugging / TDD / 判定表纪律…
                     ↑ 数字人 skills/ 引用（机制已存在，缺的是规范化复用）
角色层（数字人）    人设+技能组合：PPT专家=汇报叙事+ppt技能；开发=TDD+调试；护士=临床知识+随访
                     ↑ 组合
模式层（场景）      场景化调度配置 = 调度人格 + 可用角色池 + 流水线库(squads) + 产物载体
                     ├─ IT 交付模式：aw-* 岗位 + ticket 流水线 + ADR/代码载体   ← autowonder 现状
                     └─ 口腔科管理模式：调度员入口 + 老总业务 + 门诊运营主管执行 + 管理交付物载体(docx/xlsx/pptx) + 汇报PPT（工艺内建运营主管）
                     ↑ 场景路由
入口               你 → 调度员识别需求场景 → 路由到模式（同现有"流水线选择规则表"，升一维）
```

### 三个问题的答案

**① 模式与智能调度怎么联动**：模式 = 工单的 `mode` 字段 + 调度员配置（**单 workspace，2026-12-27 需求方拍板**，替代初版的多 workspace 物理隔离设计——入口唯一性优先，隐私用载体级脱敏纪律管理）。联动 = 路由两层：开票判定 mode（场景特征表）→ mode 内选流水线（既有表）。值守循环按 mode 字段派工。

**② 数字人复用**：✅ 机制已天然支持。复用的最小做法：**把"汇报 PPT"显式化为技能包**（全局技能目录已有 ppt-design-mastery），护士模式与开发模式的文档岗都引用它——同一个技能，两种人设语境（给医生的汇报 vs 给程序员的文档）。数字人=人设+技能组合，技能跨人设共享正是 preset 机制的设计。

**③ 小队 vs 池子**：分场景（业界反银弹共识 + 双实证）——**质量关键路径（交付/合规）走预编排小队**（状态机+审计+经验飞轮兜底）；**探索/轻量/一次性任务走池子自由点名**（调度员裁量）。两种 autowonder 都已支持（squad 流水线 + 调度员裁量派工），不需要二选一。

## 四、落地路线（渐进，每步独立有价值）

| 阶段 | 内容 | 量级 |
|---|---|---|
| **P1 模式约定** | preset 命名规范（mode-* 或沿用 dh-*）+ 模式清单文档 + dispatcher 技能加「场景路由」段（识别 IT/诊所/其他；非 IT 转介） | S 票 |
| **P2 护士模式试点** | dental-nurse-supervisor 扩调度能力 + **case file 载体**（0022 checklist 第二次应用）+ 复用 PPT 技能做「汇报 PPT」场景——验证复用与多载体 | M 票 |
| **P3 池子指引** | dispatcher 技能加「自由编排指引」（何时点名池子角色、上下限） | 随 P2 观察 |
| P4（远期） | 模式配置页面（若模式数量增长） | 观察 |

## 五、依赖与风险

- 依赖 DSH preset 机制现状（已支持一切所需：instructionFiles/delegationTargets/技能引用）——**不需要新框架**
- 风险 1：模式过多后路由判断错误率 → 判定表纪律（0025）同样适用于模式路由，飞轮同款进化
- 风险 2：护士场景的隐私红线（AGENTS.md 患者隐私条款）→ case 载体设计时把脱敏纪律写进载体本身
- 基准证明框架不决定成败 → **不引入 LangGraph/CrewAI 等外部框架**，坚持 DSH preset+文件即状态自建栈



## 六、编排隔离 vs 存储隔离（2026-12-27 正交化修正）

需求方追问「IT 工单绝不能走护士编排」暴露了初版的维度混淆——**编排隔离与存储隔离是两个正交维度**：

| 维度 | 问题 | 机制 |
|---|---|---|
| **编排隔离** | IT 工单怎么保证不走护士编排 | **mode → 可用编排白名单**：squad yaml 声明 `modes:[it]` 归属；ticket_init 按票的 mode 过滤可选集（越界 → ERR 拒绝）。隔离是**结构性白名单**（护士编排不在 IT 票的选项集里），不是"每次判断别选错" |
| **存储隔离** | 患者数据要不要物理分离 | workspace 单/多（与编排无关）：当前单 workspace + 载体级脱敏；硬隔离需求出现时演进多 workspace，mode 路由层不动 |

岗位隔离同理由 squad 内角色定义承载（nurse squad 的角色就是护士角色，IT 调度员的派工选项集到不了）。

**落地归属**：mode→squads 白名单 = WI-2026-0029（护士模式试点）的实现前提；0027 的 MODES.md 增补此节（follow-up）。

## 引用

- [IEEE：CrewAI/AutoGen/LangGraph 混合架构实证](https://ieeexplore.ieee.org/abstract/document/11481053#1)（分层 +34% 指派 vs 对话 +28% 适应的权衡）
- [Agent 协作类型学与反银弹结论](https://news.qq.com/rain/a/20260831A04C1G00?id=20260831A04C1G00&path=a&app=news)（arXiv 2501.06322 五形态；Agent-Oriented Planning ICLR 2025）
- [450 次运行基准：框架不决定成败](https://zenodo.org/records/21300360/files/An_Empirical_Comparison_of_Agentic_AI_Frameworks_Across_Six_Language_Models.pdf)
- [2026 企业 Agent 平台矩阵](https://raw.githubusercontent.com/kleon1024/agi-playground/refs/main/04-agentic-platform/control-plane-and-governance/the-enterprise-matrix/README.md#1)（五大厂商编排原语；MCP 已是标配）
