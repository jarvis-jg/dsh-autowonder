# 《从 0 开始构建 Agent Harness》→ AutoWonder 可融入经验

（子代理 read-harness 读完 52 篇：26 精简 + 00-原文 26 原文）

## 一、Main Loop / Thinking → 调度员技能
- 03 讲：工具 Schema 在上下文里模型就"冲动"直接调用，"先想再做"的提示词无效；解法是架构剥离（Phase 1 纯推理 → Phase 2 执行）。13 讲：Plan Mode 是宏观导航，Thinking 是微观手术刀；只在宏观（目标变更）和微观（工具返回非预期）触发慢思考。
- 落到 dispatcher skill：每次推进拆两段——**第一段只读**（ticket_board / HANDOFF / registry），强制先输出"判定卡"（未核销编号、是否阻塞、下一步、派谁、任务包要点）；**第二段才放行 transition/handoff**。写入工具在判定卡落盘后才可见（agent_preset 工具集拆只读集/写入集）。
- 自适应触发：PASS 且编号全核销 → 快路径；REJECT/FAIL/BLOCKED、verify 任一 fail、新开 major → 强制慢思考。
- 02 讲"不设硬性最大步数"：轮数上限不靠 skill 写"最多 3 轮"，靠 registry 阻塞 + 提醒机制兜底。

## 二、Tool Registry / 最简工具集 → ticket_* 工具
- 5 个不算多，职责不重叠。问题在**调用顺序负担**：每步 transition→handoff→transition 三次且不能错。
- 建议：`ticket_handoff` 带 verdict=DONE/PASS 时**原子应用**对应 legalTransition（内部调用），一步一调；仅 REJECT/FAIL/BLOCKED 需显式 transition 到 blocked。
- YOLO 与岗位权限：**身份永远来自 Harness 不来自参数**。改进：把散落 if 改成**显式权限矩阵**（角色×工具×verdict→allow/ask/deny）作为数据。
- 05/14 讲：工具错误以 IsError 回喂模型自纠，但错误必须是**行动指南+领域错误码**。定义 ERR_ILLEGAL_TRANSITION / ERR_OPEN_BLOCKERS / ERR_ROLE_DENIED / ERR_STALE_HEAD，报错形如 "ERR_OPEN_BLOCKERS: R-1(major) 未核销，请先派 dev 或由 dispatcher 降级"。skill 与 lesson 索引按码分支。
- 缺的原语是"edit"：handoff 只能追加。加 `amend` 语义：引用记录 id，保留原文，追加更正行。

## 三、容错设计 → input 校验
- 07 讲：模型有格式幻觉，精确匹配失败→同参数重试→死循环；解法 L1 精确→L2 归一化→L3 别名→L4 宽松降级链，每级做**唯一性校验**（命中多处宁可不改），报错文案即指令。
- severity 解析：L1 精确；L2 trim/小写/全角转半角；L3 别名（blocker/critical/严重→major；low/提示→minor）；L4 不唯一→拒绝并列合法值。原则：**吸收格式噪声，绝不吸收语义歧义**。
- 唯一性原则落到编号/工单解析：D1→D-1、工单号补零；归一化后恰一个候选→接受并**回显**"已解析为 X"；多个候选→拒绝。
- 15 讲指纹：同一（工具，归一化参数）连续失败 3 次 → 第 3 次错误追加"你已连续 3 次尝试相同迁移，请先用 ticket_board 查看阻塞项"——工具层计数。

## 四、并行 → 流程规则
- 08 讲："只读并发、涉写串行"。17 讲：subagent 是注册表里的普通工具。
- 该保守的：写 HANDOFF/frontmatter/registry 必须串行且每工单同时只有一个写者（编号登记是共享可变状态）。保留。
- 过保守的：①同工单同步骤的只读探索（reviewer 读代码 与 verify 的 worktree 复放可并行）；②跨工单（不同 branch/worktree）"一次一个步骤"应限定为**每工单**；③reviewing 与 testing 的测试计划（只读）可并行；④群体审查 L 规模并行 2–3 reviewer，dispatcher 汇总写**一条**合并 handoff。
- 加并发上限：dispatcher skill 写明同时最多 3–4 个 subagent。

## 五、提示词组装 / 动态加载 → skill + 任务包
- 10 讲三层：极简内核（<1000 token 身份+红线）/ AGENTS.md（项目守则）/ Skills（SOP，frontmatter name+description）；渐进式暴露。
- 对照：公约=内核，TICKET.md=AGENTS.md，角色 skill=Skills。**任务包不该是手写长文** → **指针式任务包**：只含工单 id、步骤、未核销编号、验收标准、禁止项，其余 subagent 用 read 自取。
- lessonHints 串台根因：关键词（语义近似）匹配本应精确的维度。→ lesson 带 frontmatter：`name / description / tags: {step, role, error_code, tool}`；按 step+role 精确匹配，error_code 走关键词，正文按需 read。
- S 工单一行简报，L 工单才注入完整任务包。每个角色 skill 顶部加："必须用工具读证据，禁止凭空捏造"。

## 六、Session / Working Memory → evidence + HANDOFF
- 四层记忆：Working / State Memory（PLAN/TODO）/ Episodic / Hybrid Retrieval。evidence+HANDOFF+registry ≈ State Memory，对齐良好。
- 更好的三点：①**孤儿记录防线**：registry 条目必须引用 opens 位置（文件+行），closes 永远能回溯 opens；②Session 按工单隔离：调度员一会话推进多工单时注入只能是当前工单的 HANDOFF 切片；③**缺 Episodic 层**：lesson 在 close 自动静默提取，带结构化标签入库；命中 N 次的 lesson 晋升进公约/skill 正文，零命中归档。
- 子代理回传=摘要：角色 subagent 写完整 evidence，**回复调度员只给 ≤10 行摘要 + evidence 路径**。

## 七、上下文压缩 → evidence 裁剪
- 12 讲阶梯：System Prompt 永不动；远期历史**掩码** ToolResult（保留 ToolCall）；近期单条超长掐头去尾（>1000→前 500+后 500）；只压发给模型的副本，Session 存全量；绝不整条删除。
- 落到 evidence ≤5KB：**写时硬裁→读时分层**：evidence 全量落盘不裁；≤5KB 变成"文件头部摘要节"的上限；`ticket_verify` 输出完整日志写 `evidence/verify-<sha>.log`，回给模型前 30 行+后 30 行+路径；读 HANDOFF/evidence 分层（当前步骤全量；>8KB→头 2KB+尾 2KB+路径；更早步骤→只返回摘要行）。
- **永不可压**：registry 未核销项、当前步骤验收标准、最新 handoff 的 `next`。
- 水位线：任务包 >20k 字符（≈8–10k token）触发远期掩码。

## 八、最值得记住的 3 句原话
1. "把容错做在底层工具里，吸收大模型的误差。"——07 讲
2. "Plan Mode 是宏观导航……Thinking Phase 是微观手术刀"；"两类触发均未命中的确定性步骤直接执行，节省算力。"——13 讲
3. "丢弃冗余的数据（释放物理内存），但死死保住意图和逻辑链。"——12 讲
