# 《AI 原生开发工作流实战》→ AutoWonder 可融入经验

（子代理 read-ai-workflow-2 通读 28 篇正文 + 00-原文 两篇加餐的提炼）

## 一、Agent Teams → 我们的 7 数字人缺什么
1. **队员间直接通信**（mailbox + 共享任务列表）→ 我们一切交接经 dispatcher 中转。改：reviewer REJECT 允许 handoff 直指 dev，dispatcher 管跨岗分派与阻塞仲裁。
2. **显式阻塞依赖**：任务表标注"谁被谁阻塞并自动等待"。改：TICKET frontmatter 加 `depends_on`，board 提示"不得开始"。
3. **Delegate Mode 防 Lead 抢活**：dispatcher SKILL 明写"禁止自己 implement/verify"。
4. 收尾清理（Clean up the team）已由 verify residue 对齐。反方向警告：线性任务单 Agent 更快、Token 随队员数线性增长 → solo/standard/fullchain 分档正确，坚持"默认最小 squad"。

## 二、Skill 编写心法 → 具体到每个 SKILL.md 的改进
1. **渐进式披露**：主 SKILL.md ≤500 行，非高频内容拆 references/ 按需读。→ 7 个 SKILL.md 体检：正文只留"本棒流程+输出契约+门禁清单"。
2. **description 要"带攻击性"**（对抗 undertrigger）：dispatcher description 写触发信号："当新工单进入 intake、任一棒 handoff 完成、或存在未核销 R-n/DEF-n 时，立即且优先使用本技能判定下一棒"。
3. **解释 Why 而非 MUST/NEVER 恐吓**：dev 的"先写 RED 测试"附原因（防自洽幻觉）；reviewer 的"必须跑 ticket_verify"附原因（LLM 自报 PASS 不可信）。
4. **确定性逻辑剥离给脚本**：SKILL.md 明写"编号登记、HEAD 比对、重放测试一律调用 ticket_verify/handoff，禁止用 bash 自由复刻流程"。
5. **评测驱动**：每个 skill 附测试 Prompt+客观断言；为 7 个数字人各写 3-5 条 eval，skill 改动后回归。
6. **单一职责+版本化**：拒万能 skill；metadata 记版本与变更原因。

## 三、constitution.md → 公约改革
- 课里分工：CLAUDE.md=操作手册（如何做、常更新）；constitution.md=根本大法（应该/绝不能、NON-NEGOTIABLE、高度稳定）。
- spec-kit 把宪法变成 plan.md 的 Constitution Check 门禁清单；宪法末尾有治理条款（效力高于 CLAUDE.md 或单次会话指令）。
- 改：CHARTER 拆两层——**宪法（约一页）**：只放不可协商条款（"测试未绿不得推进 reviewing""R/DEF 未核销不得推进""verify 任一 fail 必须打回""数据变更必须人工兜底"），每条 1:1 映射 verify check；**公约（瘦身）**：角色、交接格式、模板。宪法 > 公约 > 单棒 prompt。

## 四、上下文注入 → 任务包瘦身
- 三原则：分层加载、按需动态发现；"一个任务，一个会话"（长会话=有损压缩+污染+成本指数上涨）；subagent 不继承主上下文，prompt 必须给结构化输出契约与范例。
- 任务包只放四样：工单 ID、本棒步骤与验收断言、要读的文件清单（上一棒 handoff 给指针不贴全文）、输出格式。编号状态、board 全景让 subagent 用 ticket_board 现查。
- 宪法/公约不整篇贴入 prompt，改"读 IT_TEAM_CHARTER 第 X 节"。
- 一棒一会话写进公约：同一 session 不连做多个工单，交接即退出。

## 五、权限 → 岗位权限映射
- "默认不信任、逐步授权、全程监督"，最小权限到每个 subagent 的工具集。
- 改：岗位白名单——dispatcher/pm：ticket_* 只读无文件写；dev：写 src/tests；reviewer：纯只读+跑测试不 Edit；qa：只读+测试+只写报告；release：git tag/push 走 ask，artifact_gate 通过才放行；全岗位 deny：rm、force push、读密钥。
- 若 agent_preset 暂无工具级权限：先在 SKILL.md 写硬约束+residue 检查兜底。

## 六、反模式
1. 恐吓型 Prompt（MUST/NEVER 轰炸）
2. 让 AI 同时写代码和测试 → "自洽幻觉"（RED 先行流程在防它）
3. 用 LLM 做确定性计算
4. 巨型万能 skill/agent
5. 把所有知识塞进一个上下文文件
6. "永远一个会话"
7. 教条流程：小修小补也强制全流程
8. 临时 prompt 替代固化指令
9. 假安全感：Bash 前缀规则可被参数变体绕过 → 破坏性命令必须 deny
10. 为用而用多 Agent、Lead 抢活

## 七、最值得记住的 3 句原话
1. 第 09 讲："对 AI 的信任必须建立在'即便它犯错，也无法造成破坏'的客观技术保障之上，而非'它很聪明不会犯错'的主观期待。"
2. 第 19 讲："坚持 TDD，是为了防止 AI 的'自洽幻觉'……测试全绿，你以为一切正常，但功能完全是错的。"
3. 前沿技术速递："LLM 负责控制流与意图理解，脚本负责数据流与确定性执行。"
