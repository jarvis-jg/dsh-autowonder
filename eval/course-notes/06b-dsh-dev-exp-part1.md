# DSH 开发经验（前半部）：开篇词–讲06 通用守则

> 来源：《DeepSeek Harness 前沿工程实践》00-原文 001–007（开篇词 + 讲01–06）。课程版本 dsh 0.1.0-rc.7 / @deepseek-ai/cordis 4.0.1。本文面向原文的通用 DSH 开发经验，引用均标注讲次。

## 开篇词｜dsh 定位与自进化的工程条件

**核心机制**
- 定位公式 Agent = MODEL + HARNESS：dsh 是 Agent 运行框架——产品层开箱即用，架构层「一切皆插件」，底层自带会话、沙箱、存储、任务调度、全链路日志；所有插件运行时身份对等、没有特权内核，整体构建在 Cordis 微内核之上（Cordis 只管生命周期与动态重组，不介入业务逻辑）。（开篇词）
- 设计一「极致的全插件化」：模型适配器、工具、会话存储、权限策略、连 Agent Loop 本身都是可替换插件；撑住它的是 Cordis 把「时间（插件生命周期与副作用）」与「空间（服务与依赖的注入）」都做成可撤销、可组合的机制。（开篇词）
- 设计二「Append-Only 会话日志」：铁律「模型所见等效于日志记录（Model-visible means logged）」，任何进入模型请求的内容都必须能从日志完整重建，一次完整运行是可回放、可追溯的轨迹。（开篇词）
- 四种用法门槛递进：当 Agent 工具用（现成 preset）→ 当插件平台用（cordis.yml/bundle）→ 当二次开发平台用 → 当自进化基础框架用。（开篇词）

**开发守则**
- 照做：动手前先选用法层次，一般插件开发属第二层「插件平台」，交付物 = 插件 + cordis.yml/bundle，不改 dsh 源码。
- 照做：每个新扩展点同时保证「能改 + 能看」——注册可撤销（effect 语义），行为进日志/事件，缺一边自进化闭环就断。

**最值得记的一句**
> 「一个能改、一个能看，自进化才有了最基本的原料。」（开篇词）

## 讲01｜时之可逆：Context、插件与可撤销 Effect

**核心机制**
- 插件 = 可独立装卸的功能单元，唯一入口 `apply(ctx)`；Context 是「共享环境」的化身，装/取东西全走它。三种形态：函数、对象、Service 类。（讲01）
- 可撤销 Effect：`ctx.effect(() => { 建立; return () => 清理 })`——「你写『定时器』（setInterval），同时写『清理定时器』（clearInterval），框架保证『清理定时器』一定会在卸载时被执行」。（讲01）
- 内置注册 API 本身已是 effect：原文引言「Registrations made through Cordis APIs are effects, and are undone when their owning plugin unloads.」`ctx.on`/`ctx.plugin`/服务注册均随插件卸载自动撤销。（讲01）
- 卸载链路 `fiber.dispose → _unload → _disposables.clear（逆序取出）→ Promise.all 并发启动`；单个 disposer 内部也逆序执行。异步 disposer「虽然会逆序启动，但并发完成的顺序不能确定」。（讲01）

**开发守则**
- 照做：`ctx.on`、`ctx.plugin`、服务注册、`ctx.tools.register` 直接调用，不要再包一层 `ctx.effect`。
- 照做：只有 Cordis 不管理的资源（原生 timer、文件句柄、外部连接）才写 `ctx.effect` 并返回 disposer。
- 别做：effect 只做「前进」不返回清理函数——资源无人回收。
- 照做：有先后依赖的多个拆除步骤（如先停轮询再关连接）写进同一个 disposer 里依次 `await`，靠 disposer 内部排队保证顺序。

**最值得记的一句**
> 「不是真的逆转时间，而是让每一次副作用都携带一条可靠的『倒带』路径，使环境能够被干净地回收。」（讲01）

## 讲02｜空之协同：Service、inject 与响应式依赖

**核心机制**
- Service = 「具名能力」：`super(ctx, 'greeter')` 是运行时真正生效的注册（本身是 effect，卸载自动移除）；`declare module` 声明合并只补类型，「不产生任何运行时代码——删掉它，服务在运行时照样工作，但消费方会失去类型安全」。（讲02）
- `inject = ['greeter']` 是依赖规格：只声明「我需要哪些服务」，「当 `apply` 被调用时，`inject` 里列出的服务一定已经就绪」，未就绪则停在 PENDING 一行代码都不执行；且「`inject` is not a one-shot boot check——它不是启动时检查一次就完事，而是持续跟踪」。（讲02）
- 响应式实现链 `notify → _checkImpl → _refresh（依赖指纹 epoch）→ _setEpoch`：指纹从无到有 `_reload`（起）、从有到无 `_unload`（停）、没变则不动——对应论文 activating / deactivating / neutral。（讲02）
- 关键语义：「『起』的本质不是唤醒一个沉睡的插件，而是重新执行一遍它的 apply」「『起』是带着新依赖重新跑一遍初始化逻辑，不是恢复旧状态」。（讲02）

**开发守则**
- 照做：硬依赖写 `inject`；可选依赖「不声明 inject，用 `ctx.get` 探测」判空后再用。
- 照做：写 `declare module` 声明合并，保住 `ctx.<服务名>` 的类型检查。
- 别做：不手写启动顺序/就绪轮询/重试逻辑——「你不写顺序，只写依赖」。
- 别做：不假设 `apply` 只跑一次——依赖变化会带着新依赖重跑，闭包内缓存全丢；跨重载状态必须可从外部重建。
- 记住：服务名全局唯一，同名只能注册一次；要多实例走 isolate（讲04）。

**最值得记的一句**
> 「依赖关系本身就是编排——你不写顺序，只写依赖。」（讲02）

## 讲03｜事件系统：五种分发模式

**核心机制**
- 统一原理：「五种模式共享同一个监听器列表，区别只是怎么遍历这个列表」——emit=同步 map、parallel=Promise.allSettled、serial/bail=for+isBailed 短路、waterfall=shift 递归洋葱。（讲03）
- 语义分工：emit 同步广播「说完就走」不等待；parallel 并发等待，任一监听器抛错汇总成 AggregateError；serial 异步逐个问、返回非 null/false/undefined 即短路接单；bail 是 serial 的同步版。（讲03）
- waterfall 监听器「像洋葱一样层层包裹，可以加工下游的返回值，也可以短路」：调 `next()` 拿下游结果再加工，不调 `next()` 直接返回即短路。「serial/bail 的短路和 waterfall 的短路是两种完全不同的机制」（前者靠返回值，后者靠是否调用 next）。（讲03）
- 辅件：事件名 `namespace/action` 扁平命名空间 + `interface Events` 声明合并得编译期检查；`ctx.once` 触发一次自动注销；`ctx.on(..., { prepend: true })` 插队首。（讲03）

**开发守则**
- 照做：按决策树选模式——不拿返回值：不等用 emit、要等用 parallel；拿返回值：竞争接单用 serial/bail、环绕加工/拦截用 waterfall。
- 照做：waterfall 里只观察/记录的监听器必须调用 `next()`，否则「无意中短路，吞掉所有下游行为」。
- 别做：serial/bail 里不要用非 null/false/undefined 的值表示「不处理」——会被当成接单。
- 克制：`prepend` 只在必须抢跑时用，「依赖注册顺序本身，比用 prepend 硬插队更清晰」。

**最值得记的一句**
> 「你不再用一个 emit 打天下，而是根据场景选对模式。」（讲03）

## 讲04｜插件树：声明式配置、isolate 与 HMR

**核心机制**
- 声明式配置：配置树（cordis.yml 图纸）→ Loader → Entry → Fiber（插件树实物），`fiber.entry` 让「图纸和实物永远对得上账」；「你只需要描述『树应该长成什么样』，框架负责把它变成实物」。（讲04）
- config 过 schema 安检：校验类型 + 补默认值，「apply 收到的永远是一份完整、验证过的配置」；非法配置加载时抛 ValidationError，fiber 进 FAILED。「配置错误要响亮」，不要静默出错。（讲04）
- 条目字段：`id` 是稳定身份（组内全名带祖先前缀）；`disabled` 留枝不挂载且「连坐」子条目；`!!js` 惰性求值「只在 config 块和条目的 disabled 字段内生效」；`group: true` 的组「不是语法糖，它本身就是一个真实插件」。（讲04）
- isolate 与 intercept 分工：「isolate 换实例，intercept 换配置」——isolate 给服务名换 symbol 键（标同 label 共享一份，各住一间）；intercept「不动服务实例，只往服务解析出的配置上合并几个字段」。HMR 两条链路：改配置按 `id` 对账 `fiber.restart()` 单条重挂，改代码清模块缓存重 import 按模块换装，「旧实例干净卸载、新实例按依赖重新就绪」。（讲04）

**开发守则**
- 照做：「可调参数不硬编码」——随部署环境变化的值放 cordis.yml 的 config 块；判断标准是「调整这些值时，只需修改 YAML，无需改动代码、重新构建或发布」。
- 照做：严格约束用 schema 表达，「让非法配置在加载时就失败」。
- 照做：每个条目写稳定 `id`——「写 id 是热更新能精确到单个插件的前提」，没 id 会被当成删旧加新、整棵子树重挂。
- 照做：HMR 必挂 `timer` 插件（防抖依赖），否则「HMR 就会一直卡在 PENDING，而且一声不响」；启动钉住 Node 版本并带 `--expose-internals`。
- 别做：不要在 `name`/`id`/`inject` 等元数据上写 `!!js`——不求值，只会被当成普通真值。

**最值得记的一句**
> 「用一份声明，让框架把整棵插件树给你长出来。」（讲04）

## 讲05｜能力接入：Capability Seam 与 Tools

**核心机制**
- 模型可见性：工具清单里「只有三个字段：`name`、`description`、`parameters`。这就是模型能看到的全部」，`output`/`execute` 等被注册表显式白名单挡住；「你对模型认知边界的控制权，就藏在这三个字段里」。`register` 只登记，真正让模型「看见」靠系统提示词组装。（讲05）
- 返回值拆两份：「程序要的是结构化字段（value），模型要的是一段排版好的文本（content）」——`schema` 声明前者、`render` 产出后者；`output` 必填（缺则 TypeError）；「每个显式 object 节点都必须声明 `additionalProperties: true | false`，缺了注册时就抛 JsonSchemaError」；「`execute` 返回的是规范 JSON 值，不是内容块」。（讲05）
- seam 三角色：Definition（契约，`super(ctx, name)` 的抽象 Service）+ Provider（可替换实现）+ Consumer（`inject` 契约名，只认契约）。换实现只换 Provider 一行配置，「框架先把失去依赖的 Consumer 自动暂停，等新的 Provider 就位再自动重启」。（讲05）
- 装配顺序：`ToolRuntime.inject = ['systemPrompt']`——「不先挂 SystemPrompt，工具注册表压根不会启动，`ctx.tools` 直接是 undefined」；注册是 effect，「插件卸载后工具自动消失」；`tools.execute` 的 `callId` 与 `signal` 必填。（讲05）

**开发守则**
- 照做：`description` 是「模型判断『该不该用、什么时候用』的唯一依据」——说清干什么也说清不干什么，参数描述写全，不写实现细节。
- 照做：每个显式 object schema 节点写 `additionalProperties`，否则注册即失败。
- 照做：能力需可替换时拆 seam 三角色；Definition 用抽象 Service 类，「不能是 interface，因为 interface 没有 super，注册不了服务」。
- 别做：`execute` 不要自己拼排版文本——「把它翻成模型能看的文本，是 render 的活」。
- 别做：同一服务名不要同时挂两个 Provider；正确做法是先卸旧、再挂新。
- 照做：rc 阶段装依赖带 `--legacy-peer-deps`（peer caret 区间漂移会导致 ERESOLVE）。

**最值得记的一句**
> 「用 Tool 把能力递到模型手里，用 seam 把可替换的实现藏在契约后面。」（讲05）

## 讲06｜工具流水线：Code Mode、守卫与执行边界

**核心机制**
- 八站流水线结构固定：「这套结构是固定的，不因你注不注册监听器或守卫而变」；①pre-execute（allow/deny/ask，能放行）→②守卫（deny/弃权，不能主动放行）→③tools/execute（只换 exec.signal）→④工具 execute→⑤render→⑥post-execute（accept 改呈现/改值、block）→⑦finalizeContent→⑧tools/result（只观察）。口诀「①②⑥ 能改结果，③ 只能换信号，⑧ 只观察」。（讲06）
- 插槽归属：「插槽是流水线的、不属于某个工具：换工具，规则照常生效；增删规则，不用改工具源码」。`ask` 失败关闭（fail closed）：「没有审批服务或没人应答，`ask` 一律降级为拒绝」。（讲06）
- 守卫单调性：「任何一道守卫都能拒绝；但没有任何一道守卫能主动放行——它最多只能弃权，保持原决定」；返回值只有「字符串 = 拒绝；undefined = 弃权」，「守卫越挂越多，结果只会越严」，「最保守的守卫说了算，与顺序无关」。（讲06）
- Code Mode：「换的不是流水线，是模型用工具的方式」——native 逐个点名，code 只给 `run_code`，「框架用 schema 现场生成 TypeScript SDK 塞进提示词」，程序在 worker 线程跑，子调用「每次调用都桥接回注册表、走完整流水线」；入口越界报 `UNKNOWN_TOOL`（「对模型而言它根本不存在」），子调用被拒「变成可捕获的异常」（ToolCallError）。（讲06）

**开发守则**
- 照做：权限放流水线插槽不放工具内部——策略用 pre-execute（唯一能 allow），安全约束用守卫（只拒），结果改写用 post-execute，审计埋点用 tools/result。
- 别做：守卫里不要试图「允许」——没有这个返回值，「弃权不等于允许」。
- 照做：审批按 fail closed 设计，`ask` 的 reason 会成为降级拒绝的错误信息，务必写清楚。
- 照做：超时用环绕③换 `exec.signal` 实现——「通知管『怎么停』、管不了『跑出什么』」，框架不能强杀代码。
- 照做：工具多、调用往返贵时切 `mode: 'code'`；SDK 由 schema 忠实翻译，schema 漏写 `required` 模型看到的字段就带 `?`。

**最值得记的一句**
> 「一次调用是一串职责固定的关卡，每关权限由结构定死，与调用者无关。」（讲06）

# 前半部总守则速查

1. 内置注册 API（`ctx.on`/`ctx.plugin`/服务注册/`ctx.tools.register`）本身就是 effect，不要再包 `ctx.effect`；只有 Cordis 不管理的资源才写 `ctx.effect` 并返回 disposer。（讲01）
2. 有先后依赖的清理步骤写进同一个 disposer 依次 `await`；多个 disposer 只保证逆序启动，异步完成顺序不定。（讲01）
3. 硬依赖写 `inject`，可选依赖用 `ctx.get` 判空；启动顺序交给框架，不手写编排。（讲02）
4. `apply` 会在依赖变化时带新依赖重跑（`_reload`），不是恢复旧状态——闭包内状态清零，跨重载状态必须可从外部重建。（讲02）
5. 事件按语义选模式：广播不等用 emit、并发等全用 parallel、竞争接单用 serial/bail（短路=返回非 null/false/undefined）、环绕加工/拦截用 waterfall（短路=不调 next）；waterfall 只观察必须调 `next()`。（讲03）
6. 可调参数进 cordis.yml 的 config 块并配 schema：校验 + 默认值，配置错误加载时响亮失败，不静默。（讲04）
7. 每个配置条目写稳定 `id`——HMR 按 id 对账单条重挂，缺 id 整棵子树重挂。（讲04）
8. HMR 必挂 `timer` 插件（否则静默卡 PENDING），钉住 Node 版本并带 `--expose-internals`。（讲04）
9. isolate 换实例（symbol 键各住一间），intercept 只合并配置视图不改实例——分工不混用；服务名全局唯一，多实例必须 isolate。（讲04）
10. 模型只看得见 `name`/`description`/`parameters`：description 写清「干什么 + 不干什么 + 参数含义」，实现细节一字不给。（讲05）
11. `defineTool` 的 `output` 必填；每个显式 object schema 节点必须声明 `additionalProperties`；`execute` 返回规范 JSON 值，排版成文本是 `render` 的活。（讲05）
12. 可替换能力拆 seam 三角色：Definition 是抽象 Service 类（不能是 interface），换实现只换 Provider 一行配置，同一服务名别同时挂两个 Provider。（讲05）
13. 权限与改写放流水线插槽不放工具内部：pre-execute 能 allow/deny/ask，守卫只能拒（字符串）或弃权（undefined）且单调、与挂载顺序无关，post-execute 能拦能改，tools/result 只观察。（讲06）
14. 审批失败关闭（fail closed）：没有审批服务或无人应答，`ask` 一律降级为拒绝；reason 会原样成为拒绝理由。（讲06）
15. 设计任何扩展保持「能改 + 能看」：改动走可撤销 effect，行为走日志/只观察事件——这是自进化闭环的两块原料。（开篇词）
