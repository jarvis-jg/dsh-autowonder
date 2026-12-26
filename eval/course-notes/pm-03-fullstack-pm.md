# 《AGI 产品经理全栈进化指南》→ aw-pm 可融入经验

（子代理 read-pm-fullstack 读完 001–024 共 23 篇）

## 一、2026 的产品经理生存法则
- 三层演进：模型更聪明 → 工程更持久（Prompt→Context→Harness）→ 产品更自主（Chatbot→Agent）；护城河是记忆、知识使用、体验
- 新旧更迭：旧 = 需求→设计→开发串行、PRD 给下一棒、功能多者胜；新 = Vibe Working 三者同步、**demo 即 PRD**、PRD 为 Coding Agent 而写
- 生存四法：新赛道、自带流量（SEO→GEO）、场景化留存、AI 能力远超交付标准
- 对 aw-pm：写清「谁、何时、最短成功路径、看到什么」；需求正确率比交付速度重要

## 二、don't show PRD, show the demo → 我们怎么办
- **要 demo，但不人人做；PM 不当实现者。** demo 让讨论从「对规格的理解」变成「对产品的感受」；AI 20 分钟出原型，单文件 HTML 就够
- 分层：① 可感知 UI/交互、M/L、歧义 → `evidence/prototype.html`（3–5 屏、单文件、无新依赖/后端、合成数据）；② 接口/CLI/性能/S → PRD §10 放「输入→可观察输出」样例/会话记录；③ LLM 判定 → evals
- 边界：只进 evidence、不进仓库/不部署/不接真数据；可丢弃、不锁实现；与 AC 冲突以 AC 为准（原型暗示的新行为必须成 AC）。纯后端/S/无歧义不做

## 三、Harness / AI 能力下 PM 的工作方式
- Harness = Agent 的"车间"（文档、Skill、任务、续跑、独立评估）。缺口：PRD 还不是给 Coding Agent 的可执行 Spec
- ① **能实证先实证**（读代码、跑基线、做样例），不行才 A-n/Q-n；② **AC 是合同**：无上下文 Agent 只读 prd 应能写出首个失败测试；③ 执行与评估分开：自检问「功能没做这条会不会也过」；④ Skill 可进化，≤150 行；⑤ 多 Agent 耗 token 10–15 倍：只对真不清的 M/L feature 用 fullchain

## 四、从产品到上线
- 想法→demo→嵌成熟 SaaS 框架→部署→持续运维。PM 不抢 release 的活，但把上线写进验收边界
- PRD §6（仅 deploy_target 非空）：上线后能否从入口走通首个成功路径；登录/权限/外部 API/长任务/实时连接约束；不部署写「止于测试绿」；L 票补「上线后看什么指标、什么算失败」
- 开放用户 ≠ 部署成功；用 §10 evals 作上线前业务验收

## 五、对 requirement-clarification SKILL.md 的改动清单
- 改 frontmatter/首部：description 加「先立判据：样例/demo/evals」；退出条件加「§2.5 的 demo/evals 已落 evidence」
- 改 §1 读输入：加第 0 步：读 TICKET 的 current_state、size、deploy_target、仓库 CLAUDE.md，用现有测试/最小重现核现状（BUG 写实际观测）
- 改 §2 澄清：「能推理→写假设」改为「能查/能跑 5 分钟确认的先实证；确认不了才 A-n」；维度表加「首次成功时刻」「AI 质量口径」
- 删「不拍板」旧说法，统一「实证→假设→阻塞 Q」
- 新增 §2.5「可体验样张（按需）」：UI+M/L→prototype.html；非界面/S→§10 样例；LLM→evals.md
- 改 §3 模板：§1 加现状/基线与成功信号；§2 加首次成功路径；§4 每条 AC 配「输入→可观察结果」样例并标验证者；§6 加上线验收或「不部署」；§9 链 demo/evals/代码行；末尾加 §10「Demo 与 Eval」；S 版 5 行模板
- 改 §4 自检：加「功能没做这条 AC 会不会也过？」「无上下文 Agent 只读 PRD 能写出首个失败测试吗？」「demo 行为都有 AC 吗？」；「不许出现实现方案」改为「不锁技术选型/表结构/接口路径；原型只表达用户可见行为」
- 改 §5 汇报：给 demo/evals 路径和「30 秒怎么看」；给下一棒第一句「先验哪条 AC」
- 常见坑速查：加「Demo 是问题不是交付；不进 repo、不接真数据」「无 UI 不做 demo」「AI 输出用 eval 集+阈值+失败路径」
- 新产出物：① `evidence/prd.md`（主合同）；② `evidence/prototype.html`（UI 可感知 M/L）；③ `evidence/evals.md`（LLM 参与；M 5–10 / L 10–20 条）
- 联动必改：PM profile 职责/护栏；调度员 clarifying 行与校验接受 prototype/evals；团队公约 §2 文件名、§4 篇幅门禁（大 HTML 豁免）

## 六、最值得记住的 3 句原话
1. 03 讲：「Code is cheap. Show me the demo.」
2. 结束语：「传统 PRD 是为开发者写的，而 AI 的 PRD 应该是为 Coding Agent 写的。」
3. 结束语：「Vibe Coding 改变的只是开发产品的速度，而不改变需求发现的正确率。」
