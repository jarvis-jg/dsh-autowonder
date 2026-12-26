# 《DeepSeek Harness 前沿工程实践》→ AutoWonder 可融入经验

> 子代理 read-dsh 读完 30 篇（00-原文 15 讲 + 顶层 15 篇笔记）。课程基于 dsh 0.1.0-rc.7 / cordis 4.0.1。

## 一、Context / Effect / inject → 插件骨架
- **`ctx.effect` 包裹范围要收窄**：`ctx.tools.register`、`ctx.webServer.register`、`ctx.on` 本身已是 effect；只有 Cordis 不管理的资源（`fs.watch`、timer）才写 `ctx.effect`。
- **有依赖的清理写进同一个 disposer**：多 disposer 逆序*启动*但异步*并发完成*。self-reload 的"停 watcher → 清 timer → dispose 旧 fiber"必须在一个 disposer 里顺序 await。
- **`ctx.get('workspaceRegistry')?.y?.()` 方向正确**（讲02："缺失也能运行的依赖是可选依赖，不声明 inject，用 ctx.get 探测"）。但 `ctx.get` 返回 undefined 即缺失，二级链多余 → `const reg = ctx.get(...); if (reg) reg.y()`。
- `inject: ['tools','webServer']` 完整必须。`workspaceRegistry` 要么进 inject 要么留 ctx.get（二选一）。`workingDirectory` 若是 header 属性 → 优先 `exec.agent.session.header.cwd`。
- **隐性约束**：依赖变化 → 重新 apply = 闭包状态全丢。apply 内的内存缓存必须可从磁盘重建。

## 二、事件系统 → self-reload / 看板推送
- **看板 5s 轮询改推送**：lib 写盘后 `ctx.emit('autowonder/ticket-changed', {id, step, status})`；`/autowonder/events` SSE；client 用 EventSource 替 setInterval；`ctx.on` 随插件卸载自动移除。
- 桥接 DSH 原生事件 `agent/status` 推"数字人忙/闲"。
- self-reload 不走事件总线（HMR 本身就是文件监听）。

## 三、HMR / isolate → 热重载正规化
- HMR 两条链路：改配置 → fiber.restart()；改代码 → 清缓存重 import。本质都是 unload→re-apply。bump profile patch 走"配置路径"正当；前提是 bundle entry 稳定 id、apply 可重入。
- 官方：改了 preset 文件，运行中 Agent 不受影响，只送达后来创建的 Agent。
- isolate：`agent.ctx` 是 isolate 落点，注册其中的工具只对该 agent 生效；scope 父链 agent → preset → global。我们 5 个工具在 host ctx = global。

## 四、Tools / Capability Seam → defineTool 正规化 / 岗位权限
- **shim 对齐三条硬规则**（讲05）：`output` 必填；**每个 object 节点必须声明 `additionalProperties: true|false`**（缺则 JsonSchemaError）；`execute` 返回规范 JSON 值，`render(args, value)`。→ 检查 5 个 defineTool 的 output schema。
- **description 是模型唯一依据**：说清干什么也说不干什么——`ticket_verify` 注明"只复核证据不改文件"。
- **岗位权限放流水线，不放 execute**（讲06）：`ctx.on('tools/pre-execute', …)` waterfall：读 `exec.agent.session.header.agentPreset` + `exec.name`，岗位不符 → deny/ask；`ctx.tools.guard(exec => …)` 单调只拒；`ctx.on('tools/result', …)` 审计行。
- seam 化：lib/ticket-store 抽 TicketStore 契约 + Provider（后续换存储）。

## 五、沙箱 → 岗位级权限
- 讲07：**文件效果围栏**——只拦写；三模式 read-only / workspace-write / danger-full-access；每次调用各算各的；fail closed。
- 沙箱只包子进程 argv（bash 工具），**不管我们自己工具的 Node fs 写入** → ticket_* 权限必须在四的流水线做。
- bash 按岗位可监听 `agent/created` 向该 session 追加 `sandbox/mode`（事件载荷格式课里未给）。

## 六、Session → agent_preset 取证 API
- 讲09：`agentPreset`/`delegationDepth`/`cwd`/`parentSession` 是 **SessionHeader 正式字段**。我们从 `exec.agent.session.header` 读是权威路径。
- **跨会话列表用 `ctx.sessionQuery`**（讲11）：`listSessions()` / `filterSessions([{kind:'cwd'...}])` / `traceSession(id)` → `{ancestors, descendants, complete}` 委派树。
- 投影单元 `ctx.sessionProjections`（讲08）：从事件流确定性派生岗位。

## 七、Compaction → evidence / lessons
- **evidence 该 spill 不该裁**（讲12）：整份存文件，上下文只留头尾预览 + locator + retrievalHint，可取回。handoff/verify 的 render 返回"头 1KB + `[... N bytes spilled ...]` + 尾 0.5KB + 路径"。
- **头重脚轻**（讲10）：命令、路径、报错都在开头。
- **HANDOFF 本棒记录用 checkpoint 格式**：固定前言 + `<compacted-summary>`。
- **锁与陈旧锁**：start/end 成对；reset 边界之前的未闭合标记即死。
- **lessons 索引 = 投影**：从 LOG/HANDOFF 确定性派生；格式变就 bump stateVersion 重算。"压的是 surface 清单，不是账本"——evidence 原文永不删。

## 八、最值得记住的 3 句原话
1. 讲06：「一次调用是一串职责固定的关卡，每关权限由结构定死，与调用者无关。」
2. 讲02：「缺失也能运行的依赖是可选依赖，不声明 inject，用 ctx.get 探测。」
3. 讲12：「入口处，大块内容只进线索、不进全文，需要时再取回。」

## 落地顺序
①立刻（不改架构）：检查 defineTool `additionalProperties`；去掉 `?.y?.()`；evidence render 改预览+路径。
②本迭代：index.js 加 pre-execute/guard/tools-result 三件套；看板 SSE。
③结构性：TicketStore seam 化；sessionQuery 替代 projcache；投影单元。
