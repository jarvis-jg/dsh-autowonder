# DSH 开发经验总结 —— 《DeepSeek Harness 前沿工程实践》15 讲 × AutoWonder 实践对照

> 2026-12-26 · 课程原文全 15 讲（283KB）由两个子代理分别精读，笔记见
> [06b-dsh-dev-exp-part1.md](<./06b-dsh-dev-exp-part1.md>)（开篇词–讲06）与
> [06b-dsh-dev-exp-part2.md](<./06b-dsh-dev-exp-part2.md>)（讲07–14）；
> 早期应用视角蒸馏见 [06-dsh-engineering.md](<./06-dsh-engineering.md>)。
> 本文件 = 合并提炼（十条总经验）+ 与 WI-0001~0017 实际开发的逐条印证。课程版本 dsh 0.1.0-rc.7 / cordis 4.0.1。

## 一、课程一句话地图

Agent = MODEL + HARNESS。dsh 是 Cordos 微内核上的全插件 Agent 运行框架：**时间**做成可撤销 effect（讲01），**空间**做成响应式依赖注入（讲02），**模型可见性**收进三个字段（讲05），**权限**做成结构固定的流水线关卡（讲06），**事实**做成 append-only 日志（讲08），**装不下**做成 spill→prune→compact 三段式（讲10/12），**人设**做成按名字可取的 preset 目录（讲14）。

## 二、十条总经验（每条：课程守则 → 我们的印证）

1. **一切皆插件，唯一入口 `apply(ctx)`；effect 必须可撤销。**
   内置注册 API 本身就是 effect（讲01）。→ 印证：10.6 我们把 `ctx.effect` 收窄到只包 self-reload 的 fs.watch（stopReload disposer），原生 register 不再包裹——正是讲01 守则。
2. **依赖即编排：硬依赖 `inject`，可选依赖 `ctx.get` 探测；`apply` 会带新依赖重跑，闭包状态清零。**
   （讲02）→ 印证：index.js 的 `ws()` 用 `ctx.get('workingDirectory')` 探测式取 cwd（可选依赖正确姿势）；self-reload 每次重载后 profile patch 自动 bump——「重建而非恢复」。
3. **模型只看得见 `name/description/parameters`；description 是模型判断的唯一依据。**
   （讲05）→ 印证：6 个 ticket 工具的 description 全部带触发词与边界说明（"只复核证据不改文件"）；25 个数字人技能文件带触发词 description——模型选对工具率明显提升。
4. **Schema 硬约束：`output` 必填、每个 object 节点 `additionalProperties`、`execute` 返规范 JSON / `render` 管排版。**
   （讲05）→ 印证：10.6 落实 `defineTool` 的 `additionalProperties:false`——一次注册期就能抓错的防御，比运行时排错便宜。
5. **权限是结构不是代码：流水线八站插槽（pre-execute 能 allow / 守卫只拒且单调 / post-execute 能改 / tools/result 只观察），审批 fail closed。**
   （讲06）→ **未落实**：我们的岗位隔离靠 `callerCapability`（读 `session.header` 的 agentPreset/delegationDepth）+ `delegationHint` 提示，是软守卫；课程方案（pre-execute waterfall 岗位不符 → deny）列在待办第一位。
6. **沙箱只是文件效果围栏：只拦子进程写，不拦网络/读；工具自身的 Node fs 写入不经沙箱——权限必须放流水线。**
   （讲07）→ 印证：我们没依赖沙箱做岗位隔离（正确）；风险同样成立——若做权限必须走讲06 插槽，不能指望沙箱。
7. **会话 = append-only 日志唯一真源；消息历史是投影不是存储；`ignorable` 默认 false。**
   （讲08）→ 印证：AutoWonder 的 HANDOFF/LOG/registry 就是同构设计——账本只追加、编号表是从交接记录派生的投影、TICKET frontmatter 是 header 层（不进正文流）。
8. **装不下的顺序：入口 spill（可取回）→ 压力先 prune 后 compact；压的只是 surface 清单，账本一页不撕。**
   （讲10/12）→ 印证：10.6 evidence spill（`verify-<sha>.log` 全量落盘 + 返回摘要 + 指针）与 handoff 的「evidence 引用 ≤300 字」就是「只进线索不进全文」；本轮会话自身也是受益者（checkpoint 摘要续跑）。
9. **preset = 按名字可取的目录；mount 只能在 setup；改 preset 文件只送达后来创建的 Agent。**
   （讲14）→ 印证：数字人 = preset 实践；我们改 SKILL.md 后「新会话生效、老会话不受影响」的实际行为与课程完全一致（飞轮写入常见坑后，下一次派工才受益）。
10. **「能改 + 能看」是自进化闭环的两块原料**（开篇词）：改动走可撤销 effect，行为走日志/只观察事件。
    → 印证：经验飞轮（transition(done) 自动提升 K 进 SKILL.md + ruleGaps 挂账分流）就是这个闭环在交付流程层的落地。

## 三、应用清单

**已应用（Phase 4–12）**：effect 收窄①、additionalProperties④、可选依赖探测②、description 纪律③、evidence spill⑧、账本/投影同构⑦、preset 纪律⑨、事件推送（10.4 SSE，用插件内回调等价实现 ctx.emit 方案）、Code-Mode 式批量派发（subagent/workflow 替代逐个点名）。

**待应用（按价值排序）**：
1. 讲06 三件套：`ctx.on('tools/pre-execute')` 岗位守卫（读 header.agentPreset + 工具名，岗位不符 deny）+ `ctx.tools.guard` 单调拒 + `tools/result` 审计行——把现在的软提示升级成硬关卡（讲06：「一次调用是一串职责固定的关卡，每关权限由结构定死，与调用者无关」）。
2. TicketStore seam 化（讲05 三角色：Definition 抽象 Service + Provider + Consumer）——为换存储/多机留缝（DR-8 相关）。
3. `ctx.sessionQuery` 跨会话谱系（讲11）：调度员查派工树不再靠 projcache；注意 FTS 中文子串陷阱，用 `text` 子句兜底。
4. 沙箱接入（讲07）：bash 类子进程按岗位 confine（workspace-write 起步），enforcement=partial 时如实上报。
5. `session/flush` 心跳（讲09）：长工单关键节点主动 flush，崩溃恢复零丢失。

**实践反过来给课程的补充**（课程没讲、我们踩出来的）：
- 插件工具只注册在宿主会话——**子代理会话拿不到 ticket_* 工具**（本轮实测），岗位记账必须由调度员代记；若要岗位自治需走 preset isolate scope 注册（讲04/14 的 isolate 落点 `agent.ctx`）。
- 每工单独立 `git clone --local` 比 worktree 隔离更彻底（objects hardlink 近零成本）；GitHub 远程仓库必须用标准 SHA-1 格式（SHA-256 仓库 push 会报 hash algorithm 错）。
- 测试套件必须对新 clone 自包含（不能依赖 gitignored 外部 fixture）——分布假设的漏洞只有真分布式后才暴露。

## 四、最硬的十句（原文）

1. 「一个能改、一个能看，自进化才有了最基本的原料。」（开篇词）
2. 「不是真的逆转时间，而是让每一次副作用都携带一条可靠的『倒带』路径。」（讲01）
3. 「依赖关系本身就是编排——你不写顺序，只写依赖。」（讲02）
4. 「用一份声明，让框架把整棵插件树给你长出来。」（讲04）
5. 「你对模型认知边界的控制权，就藏在这三个字段里。」（讲05）
6. 「一次调用是一串职责固定的关卡，每关权限由结构定死，与调用者无关。」（讲06）
7. 「投影不是真相，它只是真相算出来的结果。」（讲08）
8. 「遇到不完整的状态，先想能不能配平，实在不行就拒绝——绝不静默截断。」（讲09）
9. 「压的从来不是记在账上的事实，而是模型当下要看的那份 surface 清单。」（讲10）
10. 「入口处，大块内容只进线索、不进全文，需要时再取回。」（讲12）
