# 《Claude Code 企业级老项目改造实战》→ AutoWonder 可融入经验

（子代理 read-legacy 读完 00-原文/ 37 篇原稿全文的提炼；讲号按课程标题）

## 一、接手老项目（→ design+plan checklist）
- 课程骨架：01 讲九步链路（"70% 的时间花在了解上"）；06 讲八步心法；08–09 讲五份资产（架构图/模块图/依赖图/接口清单/数据模型）；18 讲七步拆方案。
- **前置 evidence 固定为五份资产**（Chrome 扩展版：manifest 权限与消息链路图、模块依赖、外部依赖、消息/存储接口清单、storage schema）。缺哪份先生成；必须让 AI 读真实文件。
- **接口清单 ↔ 数据模型互相校对**列为 reviewer 必查（09 讲）。
- **七步拆方案产出两份文件**：`impact.md`（链路含前端节点、改造点 P01…、影响范围高/中/低、步骤）+ `solution.md`，其中**第 7 节"待审核的关键决策点"单独抽出**（18讲"灵魂"）。
- ticket_init 加字段：`out_of_scope[]`（17讲）、`decisions[]`。
- **现状确认设为第零步**（20讲翻车：功能本来就有）：`current_state: exists|absent|partial` + `confirmed_by: human`。

## 二、项目指令 / 公约
- 老项目 CLAUDE.md 定位是**索引 + 常识，≤300 行**；放项目定位/核心架构/关键模块/关键约定/怎么跑/**禁区**/**历史包袱**（10讲）。"通用规范"是 IT_TEAM_CHARTER.md 的角色。
- **禁区和历史包袱 AI 填不出，必须人手写**（10讲）→ dev/reviewer SKILL 加：开工前读项目 CLAUDE.md 这两节，为空或全是泛化语句 → BLOCKED 转 human。
- 03 讲区分**静态约束**（CLAUDE.md/SKILL）与**动态约束**（每次任务即时指令）。工单约束段 = 动态约束，每张必带四条硬话（19讲）：只改列出的文件、不重构现有方法只调用、断言凭实际不凭应该、连续 3 次同错停下。建议 `constraints[]` 为 ticket_init 必填。
- **踩坑 → 规则闭环**（20/23讲）：close 阶段加一步"本工单新发现的项目级约束 → 写入项目 CLAUDE.md"；`ticket_handoff` 加 `claude_md_updates[]`。
- skill 固化用 11 讲三特征（可复制/可参数化/可自动化）+ "5 个以内" + 三测试。

## 三、理解-约束-验证 → DR/R/D 映射
| 课程层 | AutoWonder | 具体改法 |
|---|---|---|
| 理解（让 AI 看见） | **DR-n** | DR 来源必须是五份资产/禁区/影响表高中项，描述**强制带出处**；design+plan 无 DR 登记 → 不进 implement |
| 约束（让 AI 听话） | **R-n** | reviewer 四查：git diff 超范围一律撤销；禁区是否被碰；solution 第 7 节有无"待审核"残留；换视角审一遍 |
| 验证（让 AI 可信） | **D-n** | qa 独立复跑 Characterization Test 改造前后一致；核"总测试数 = 改造前 + 新增"；**抽查断言来源** |

- 缺口：verify 只核销不产出，缺"验证反补理解"。建议 qa handoff 允许 `opens: DR-n`。
- 03 讲："验证不是事后补票，是动手前就建好的安全网"——implement 前就要有锁住现有行为的测试。

## 四、零测试项目的渐进改造
- 课程打法（14–15讲）：**先摸再补**——摸核心链路（≤8 条）→ 摸现有测试 → 跑一遍看真实状态 → 缺口清单（≤20，P0 ≤10）。优先级：**改造路径上的 Characterization > 核心链路集成 > 复杂逻辑单元 > 简单 CRUD**。每批 1–3 个（最好 1 个）；接 CI 否则白补。
- 对 note-helper：选 filename.js 做第一批没问题（建基础设施），但它是课程优先级第四级。课程选切入口的标准是"**下一张真实工单要改的路径**"。建议第一张工单 evidence 补 `critical-paths.md` 和 `test-gaps.md`（P0 ≤10）。
- 15 个用例一批超出"每批 1–3"；bootstrap 可接受，但 qa 必须做**断言来源抽查**，evidence 标 `assertion_provenance: actual-run | inferred`。
- 下一批优先级：background↔content↔storage 的**集成测试** > 复杂逻辑单元 > 简单函数。
- release 加 `ci_green` 为 releasing 硬门槛。
- "点产品"对扩展 = 加载扩展跑真实场景。

## 五、人的角色 vs 岗位分工
- 课程里"人"承担：哪些代码不能动、对接方是谁、最终验收、上线风险；三个判断（业务目标方向、边界场景产品决策、不在范围里的事）；Step 7 决策拍板；现状确认。
- **Gap：七个岗位全是 AI，这四类"人"的动作没有承载者**。建议：
  - 把 `human` 明确为第八角色（transition 已支持 assignee: human），设四个**硬停点**：①intake 后现状确认 + 业务目标方向；②design+plan 后决策点拍板 + 禁区/历史包袱补全；③边界场景"待产品决策"项；④releasing 前最终验收。
  - pm SKILL：六维只能出 70 分草稿，"待产品决策"项**禁止自行拍板**。
  - dispatcher SKILL 加"自主原则"三条：关键决策点停下等人、连续 3 次同错才停、超预估 1.5 倍停下报告（32讲）。

## 六、反模式
| 课程坑 | AutoWonder 对策 |
|---|---|
| 跳过前六步直接改 | intake 前置：五份资产 + 禁区存在性 |
| 把 80% 当 100% | 第三档动作显式交给 human |
| AI 顺手重构老代码 | reviewer git diff 范围检查 |
| 断言凭"应该" | qa 断言来源抽查 |
| 清单大而全 | dev SKILL：清单类产出写上限 |
| 一口气补测试 | 批次 1–3 |
| 跳过决策审核/现状确认 | 四个 human 硬停点 |
| CLAUDE.md 几千行掉进 Dumb Zone | CHARTER 通用、项目 CLAUDE.md ≤300 行 |
| 工具/SKILL 堆太多 | skill ≤5 |
| 第二次翻译不反问"路径选对了吗" | design+plan 加"复用现有/开源 vs 自研"对照 |
| 测试不接 CI | release 加 ci_green |
| 留 #[allow]/泛化兜底绕过 warning | reviewer 加"无绕过"检查 |

## 七、最值得记住的 3 句原话
1. "20% 的盲区，经常就是 100% 的事故。"——02 讲
2. "老项目改造的护栏，不是测试覆盖率指标，是改造路径上的关键节点都有兜底。摸清比补全重要十倍。"——14 讲
3. "老项目改造，AI 是加速，不是兜底。"＋"工作量下来 ≠ 思考量下来。"——22 讲
