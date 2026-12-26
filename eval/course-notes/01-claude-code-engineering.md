# 《Claude Code 工程化实战》→ AutoWonder 可融入经验

（子代理 read-cc-engineering 读完目录下 35 篇 Markdown 全文的提炼；编号即讲号）

## 一、Skill 编写（7 条）
- **[S1] description 是触发器不是文档，公式=做什么+怎么做+什么时候用**（09讲）→ 7 个数字人 SKILL.md 的 description 删掉"XX 专家"类角色话，改为"审查 dev 的 code-delivery.md 并登记 R-n；工单处于 reviewing 时用"。所有 description 共享 15K 字符预算，超了会被截断。
- **[S2] 有副作用的 Skill 禁止模型自触发**（10讲 `disable-model-invocation`）→ DSH 无此字段，等价写法：skill 首行"仅当 dispatcher 派工/用户显式要求时执行"，写操作收口到 dispatcher。
- **[S3] SKILL.md ≤500 行只做路由器；引用辅助文件用"契约式引用"=触发条件+路径+内容预期**（11讲）→ 公约细则/evidence 模板/squad 序列拆到 reference/、templates/；禁写"详见 X.md"。
- **[S4] Skill 管 HOW，persona 管 WHO/WHAT**（12讲）→ 删 SKILL.md 里与 persona 重复的"你是/你的职责"。
- **[S5] 确定性逻辑下沉脚本**（13讲）→ ≤5KB/编号格式/tag 指向等已 in ticket_verify，正确；skill 里残留的"请检查 X≤Y"一律迁走。
- **[S6] 显式错误路径**（10讲）→ 每步补"若不满足→登记 DEF-n/BLOCKED 并停"。
- **[S7] 阶段按任务配模型**（12讲）→ qa/release 配快模型，reviewer/dispatcher 用强模型；reviewer≠dev 模型可形成异构互验（008讲）。

## 二、项目指令 / 公约（5 条）
- **[C1] "不写也大概率做对的就不要写"**（02讲）→ 审 CHARTER，删空话；每条按 WHY/WHAT(边界)/HOW 写。角色专属要求必须复制进该角色 skill——子代理不继承公约（20讲错误5）。
- **[C2] 指令规则是软约束，权限规则才是硬约束**（20讲）→ 公约每条"不得推进/必须核销"逐条核对有无 transition/verify 层硬拦截，没有就补代码。
- **[C3] >200 行考虑拆，>500 行必拆；3-5 个 rules 文件最佳**（20讲）→ CHARTER 拆成核心约定 + rules/{review,qa,release,handoff}.md。
- **[C4] CLAUDE.md 是记忆的索引不是载体**（热点005）→ HANDOFF.md 登记表就是索引：先落 evidence 成功再登记编号（现状如此，保持）。
- **[C5] Push vs Pull**（14讲）→ 流程骨架/派工规则常驻公约（Push）；evidence 格式、squad 细则放 skill 按需拉（Pull）。

## 三、工作流编排（7 条）
- **[W1] Handoffs 三要素：显式阶段状态、角色约束视角、显式退出条件**（04讲）→ 每个 skill 开头写进入/退出条件，与 transition 合法迁移对齐。
- **[W2] 交接契约字段化，让下一棒不重做上一棒**（07讲）→ handoff 的 `next` 扩为固定字段：已验证/未验证/已排除/下游要读什么。
- **[W3] Verifier 失败回退 Analyzer，不让 Fixer"再试一次"**（07讲）→ QA FAIL 把失败信息作"新证据"交回 dev 重析根因；上限：同阶段重试>2 次停、整链回退>1 次转 blocked。
- **[W4] 只在只读→读写跨越点设审批，且审批标准显式**（07/08讲）→ design+plan→implement 为关键门；testing→releasing 第二门；其余自动。
- **[W5] 主对话是唯一编排者，角色不能互调**（07讲）→ skill 禁止"完成后交给 reviewer"，只能"handoff 后停"。
- **[W6] 多 Agent 第一价值是隔离不是并行**（04讲）→ 每个角色问"去掉它会污染谁的上下文/越谁的权"。
- **[W7] 稳定编排从 prompt 搬进代码**（热点007四判据）→ 状态机已 in code（好）；再把 dispatcher skill 里固定决策迁为 transition 内置校验。

## 四、验证与质量（7 条）
- **[Q1] "检查通过了才算做完"**（16讲 Stop Hook）→ 禁止任何角色自宣 DONE；verdict=DONE 前必须 ticket_verify PASS。
- **[Q2] 对循环的验证必须来自循环外部**（热点008）→ dev 不自评、verify 代码重跑——现有设计正确。
- **[Q3] 虚假成功是 Agent 的讨好型人格**（热点008）→ 一切结论以 evidence 文件+verify 输出为准。
- **[Q4] verdict 用唯一 sentinel token**（19讲）→ 工具层已结构化（好）；evidence 内需机器读取的结论用 `<VERDICT>x</VERDICT>` 定界。
- **[Q5] 读子代理 transcript 判过程质量，不只看结果**（16讲）→ verify 增查 code-delivery.md 是否记录 RED sha 与突变验证结果。
- **[Q6] 能用 command 不用 prompt，能用 prompt 不用 agent**（15讲）→ 新增检查先问"能否脚本判定"。
- **[Q7] 输出三层+失败日记+Evaluation**（06讲/热点008）→ evidence 首行 verdict、再失败项 file:line、再建议；FAIL/REJECT 沉淀为 examples/bad_patterns.md；用 demo-api+note-helper 建回归工单集。

## 五、Harness / 工具设计（6 条）
- **[H1] 工具是原语不是能力**（18讲）→ ticket_* 五件套保持原语，不加 ticket_auto_review/fix 这类封装判断的工具。
- **[H2] 功能:安全代码≈1:3，工具自身做硬校验**（热点005）→ transition 应工具内校验状态机、拒绝非法迁移（已做 legalTransition）；ID/编号/sha 由工具生成，带 Provenance。
- **[H3] 大结果落盘（摘要+路径）+ 每次调用回显当前状态**（热点005）→ verify/board 只返 pass/fail+指针；transition/handoff 返回附 step/assignee/open 编号。
- **[H4] exit 2=有意阻止，其他非零=脚本错不阻止；stdout 只放 JSON**（15讲）→ 写 hook/脚本遵守。
- **[H5] 权限用工具白名单，不靠 prompt"请别改"**（20讲四道防线）→ reviewer/qa 的 preset 配只读+bash 测试命令；release 禁改 src。
- **[H6] 内部自检/外部注入/外部验收三层；Resume 靠文件不靠记忆**（16/07讲）→ skill 末尾自检清单；新 agent 只读 TICKET/HANDOFF/LOG 即可接棒。

## 六、我们可能在犯的反模式（10 条）
1. 公约含"高质量/最佳实践"类无决策价值句（02讲）。
2. "不得推进"只写在公约，无硬拦截（20讲错误1）。
3. skill 假设"大家都看过公约"（20讲错误5）。
4. 角色因"像真团队"而拆，非上下文/权限需要（04讲）。
5. skill 里出现"完成后交给 X"（07讲）。
6. handoff 的 next 是自由文本，缺字段约束（07讲）。
7. QA FAIL 后 dev 直接重试而非重析（07讲死循环）。
8. description 写角色而非触发条件（09讲）。
9. skill 残留可计算规则让模型判（13讲）。
10. 出错后靠"把指令写更狠"而非加自动检查（热点005）。

## 七、课里最值得记住的 3 句原话
1. "写代码的时代结束了，写规范的时代开始了。"（热点加餐 003）
2. "不要在循环过程中自己给自己打分，对循环本身的验证必须来自循环外部。"（热点加餐 008）
3. "如果你不写，Claude 也大概率会做对，那就不要写。"（第 02 讲）
