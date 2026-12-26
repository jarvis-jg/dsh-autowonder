# 《DeepSeek Harness 前沿工程实践》后半部（讲 07–14）通用 DSH 开发经验

> 依据 00-原文 008-07～015-14 全文精读（课程基于 dsh 0.1.0-rc.7 / cordis 4.0.1）。面向通用 DSH 开发，不绑定具体插件项目；引用均标注讲号。

## 讲 07｜跨平台进程沙箱

**核心机制**
1. 定位：官方概括是"把同世界的子进程 argv（也就是要跑的那条命令）包进一层文件效果策略"（讲07）——比 Docker 还弱一档，共享内核与文件系统；它是"文件效果围栏，不是一个通用沙箱"：只管广义的写（创建/删除/重命名/改属性），不管网络、不管进程可见性、不管读。
2. 用法与实现：`ctx.sandbox.confine(argv, policy)`——命令一个字不改，只是前面被包上 runner（macOS sandbox-exec / Linux bwrap 主用退 Landlock / Windows ACL 受限令牌）；"把'拦住写入'这件事交给内核去做"。read-only 的全部语义是"默认允许，只拒绝写，且只放行 /dev/null 这一个字面路径"。
3. 策略无状态：`ctx.sandboxPolicy.resolve()` 每次调用各算各的，优先级＝显式批准的模式覆盖 > 会话最近一条 `sandbox/mode` 事件 > 部署默认；根目录必须先解软链接再消 `..`（`/tmp` 实为 `/private/tmp`），"否则白名单写了一堆，实际一个也没匹配上"。
4. 诚实边界：enforcement 字段报 full/partial——"让'管到什么程度'由提供方报上来，而不是由调用方一厢情愿地假定"；无可用提供方直接抛异常，"silent unconfined passthrough is never legal"（失败关闭）。

**开发守则**
- 照做：按 enforcement 决定信任程度；提权＝"用更宽的策略发起一次新调用"，可追溯，不是放宽提供方状态。
- 照做：参数必须是 argv 数组（shell 传 `['bash','-c',command]`），policy 每次现算、不缓存。
- 别做：别指望它拦网络外发或保护宿主密钥（只拦写、不拦读）；别传 shell 字符串——"一旦传字符串，谁来解释、边界在哪儿就全乱了"；别做"沙箱不可用就裸跑"的兜底路径。
- 别做：工具自身在 Node 里的 fs 写入不经沙箱；需要权限控制必须在工具流水线（pre-execute/guard）另做。

**最值得记的一句话**
「把隔离交给操作系统，自己只问"这次调用的文件效果，我能承诺管住多少"，管不住的部分绝不假装管住了。」（讲07）

## 讲 08｜会话日志：AppendOnly Log 与 Projection

**核心机制**
1. 会话＝只追加的事件日志，是"agent 完整交互历史的唯一真源"（讲08）；事件信封必有 `type/seq/time/data`，"seq 连号不是装饰，是契约"——缺号即知日志不完整。
2. 三条硬约束：非无损 JSON（BigInt/Date/Map/Set/循环引用等）"在 append 这一行就炸"——`append resolves only after durability`；进日志即深冻结（赋值直接 TypeError）；读不懂的事件默认拒绝重建——`ignorable` 只能写 `true` 没有 `false` 档，"一个是读不了，一个是读了个假的，后者危险得多"。
3. surface 是名单（`nodes` 存 seq），消息历史是照名单 fold 算出的投影：只有 user/message、assistant/message、tool/result 三种进 surface；改历史＝"在后面再追加一条替换指令"，`surfaceOp: {op:'replace',start,end}` + `replaceGeneration`，账本一字不动。
4. 投影单元通用化：key+schema+`init/apply/view` 三个纯函数 + `stateVersion`；框架驱动"事件一到就被推着算"，apply 与己无关必须"原样返回同一个引用"（Object.is 去重，通知几乎零代价）；便利贴缓存随时可扔，`ver` 不符整份重算。

**开发守则**
- 照做：插件自定义事件类型默认不标 ignorable；只有纯信息记录才显式 `ignorable: true`。
- 照做：投影 key 声明合并进 `SessionProjectionMap` 并写 `as const`；要广播必须用 `ctx.sessions.create()` 造活跃会话（`Session.create()` 游离会话"是座孤岛"）。
- 别做：别把存不下的值塞进事件 data；别直接改 events 或投影（冻结）；别把 `return {...state}` 当作"没变"（会刷爆变更通知）。
- 别做：别为消息历史另建存储副本——"投影不是真相，它只是真相算出来的结果"。

**最值得记的一句话**
「投影不是真相，它只是真相算出来的结果。」（讲08）

## 讲 09｜会话续接：Fork、Resume 与崩溃修复

**核心机制**
1. `SessionHeader`（version/cwd/parentSession/seedLength/origin/delegationDepth/agentPreset）"跟事件流分开存，永远不进 `deriveMessages()`"；打不开分两种：`SessionFormatUnsupportedError`（读不懂）与 `SessionPersistenceCorruptionError`（数据坏了），"官方不做迁移，也绝不瞎猜"。
2. 持久化是能力 seam：`SessionPersistence` 六动作（建/写/读/看/续/起）；"append resolves only after durability"；写盘批处理（默认 200ms 窗口），`session/flush` 是持久化检查点——"少了它，最后那一批还压在窗口里，进程一死就什么都没留下"。
3. Fork 只从稳定点分：boundary 含端、落在开放轮次内直接拒绝（`ends inside open turn`），"绝不静默截断"；种子深克隆；多出一条 `session/end-seed` 标继承边界——边界前的未闭合标记属上一代生命周期，"当它是死的"。
4. 崩溃修复只配平不截断：补 `step/end`、`turn/end {reason:'interrupted'}`；没结果的调用补 `TOOL_OUTCOME_UNKNOWN`（可能有副作用，"不要盲目重试"）或 `TOOL_NOT_STARTED`（"需要的话重试即可"）；只修冷会话，`inspect` 不写盘、`load` 才写回。

**开发守则**
- 照做：长任务关键点主动 `session/flush`；"想看看这份日志现在什么样用 inspect，真的要恢复才用 load"；resume 走 `ctx.sessionPersistence.prepare(id)`（`ctx.agents.resume` 内部即此）。
- 照做：恢复会话必须装回 `header.agentPreset` 记的同一套组装，否则"等于给模型重放一段它已经没法据以行动的历史"；统计投影用 `seedLength` 划界，别把继承步骤算进去。
- 别做：别对轮次还开着的活会话调 load（会拒绝）；别把写失败记成会话事件（"那等于在账上写假话"）。
- 别做：别依赖 core 替你闭合插件自定义括号——"修复只闭合它认识的括号"，插件开闭对要自己用 `session/end-seed` 判断。

**最值得记的一句话**
「遇到不完整的状态，先想能不能配平，实在不行就拒绝——绝不静默截断，也绝不假装没发生过。」（讲09）

## 讲 10｜上下文压缩：Compaction 与裁剪

**核心机制**
1. 装不下分两种：压力（提前计量判，`thresholdRatio` 默认 0.8，且"不只是 surface 上那段对话，还包括系统提示、工具定义这些固定开销"）与溢出（`CONTEXT_WINDOW_EXCEEDED` 请求被拒后确认）；压缩/裁剪是"可选能力，不在 Agent Loop 的主干上"，不装则"上下文一满就报错停下"。
2. 裁剪是自动压缩的前置纯规则步骤："可安全回放、不依赖模型的剪枝服务"——tool/result 超 `thresholdChars`（默认 8192）裁成"头(4096)+标记+尾(1024)"，幂等、严格变小；头留得比尾多四倍，"要逐字看的东西（命令、路径、报错）多半就落在开头那几行"。
3. 压缩最后兜底：`compaction/start`（锁）→ summary → 追加一条 checkpoint `user/message` 带 replace → `end`；日志只加不清（清单 8→2，事件 25→29），摘要"必须真的更小，否则直接报错、这次不压"。
4. 陈旧锁判定借 `session/end-seed`：比最新一条更早的未配对 compaction/start 是上一代遗留，忽略；"当代"未配对锁让所有压缩入口报 `busy`；三入口 `compactIfNeeded`（自动）/`compactNow`（手动，/compact）/`compactRegion`（指定范围，工具调用与其结果必须同进同出）。

**开发守则**
- 照做：先裁后压（裁不花模型调用）；checkpoint 格式＝固定英文前言 + `<compacted-summary>` 正文，让模型"当既定背景往下接"。
- 照做：替换用 `surfaceOp` + `sourceEventSeqs` 留"谁替换了谁"的凭据；压缩标记必须落在开着的轮次里。
- 别做：别以为被裁掉的内容还能取回——prune 是"取不回——不浮到 surface 上，也没有取回的入口"；别拿 compaction/start-end 这对"时间点"当排他锁用。
- 别做：别在 surface 被替换后仍按旧内容做假设——消息历史是从日志现算的投影。

**最值得记的一句话**
「压的从来不是记在账上的事实，而是模型当下要看的那份 surface 清单。」（讲10）

## 讲 11｜跨会话查询：读取、搜索与谱系追踪

**核心机制**
1. 逻辑语料库＝内存(live)+磁盘(persisted) 合并，"内存优先"且不是缓存——"写操作先落内存，再 flush 到磁盘"；两处 header 不一致直接 `SESSION_QUERY_SOURCE_CONFLICT`；"读出来的都是副本"。
2. 四读方法各管一问：listSessions（唯一跨会话，只看 header）/readSession（整份日志）/listEvents（每条带 `current/shadowed/log-only` 归属）/readSurface（现算的当前表层）。
3. 搜两条腿：FTS（FTS5，"匹配的是 token，不是任意子串"——中文整句连写是一个 token，"落盘"搜不到）+ `text` 子句逐条扫描字面子串兜底（元字符被转义，"在你手里永远是字面量"）；组合规则："数组内是 AND，values 内是 OR"。
4. 谱系靠 header 单向 `parentSession`：往上成链、往下扫库成树；断链报 `unresolvedParentId` 不装没有父级，成环直接 `SESSION_QUERY_INVALID_LINEAGE`；模型工具五件套过工作区关——"要查别人，两边的 `cwd` 必须一模一样"，否则 `SESSION_QUERY_TOOL_UNAUTHORIZED`。

**开发守则**
- 照做：跨会话读/搜/追一律走 `ctx.sessionQuery`，别自己翻磁盘文件；中文子串/半截词用 filterEvents 的 `text` 子句。
- 照做：搜索默认连 shadowed（被压缩掉的历史）都搜，只想搜当前上下文就加 `surface:['current']`；分页用 `nextCursor`。
- 别做：别用 FTS 搜结构事件（turn/start 等"不产生搜索文档"）；别把跨工作区会话当可查对象。
- 别做：别改查询返回值——改你手里的副本，原件一个字节不动。

**最值得记的一句话**
「查法可以很多，历史只有一份：同一份日志，谁都能按自己的问题反复去查，而它本身从不变动。」（讲11）

## 讲 12｜上下文边界：工具输出与图片附件的外部持久化

**核心机制**
1. 溢出存储（spill）管纯文本：超 `maxInlineBytes`（部署决策、"没有内置默认值"，不配则什么都不发生）→ `saveText` 整份存文件（权限 600），日志里换"头尾预览 + `locator` + `retrievalHint`"，`bytes` 只对账；判据还要求"有一个块不是文本就整条不外置"。
2. 与讲10 的分工：spill 在写日志前当场分流、中间部分在文件里"能取回——按 locator"；prune/compaction 是事后在 surface 上动手、prune"取不回"。
3. 图片一律外置（不分大小）：blob: URL/宿主临时路径/提供方 URL/base64 四类禁入日志；"先落盘，后追加事件"，日志只留 `ImageBlock` 引用；attachmentId 是 sha256 内容寻址"天然去重"；发请求时适配器 `readImage()` 解析——"模型没法 grep 一张图"，所以与文本"正好相反"。
4. 准入只在写入时生效：maxImageBytes/Pixels/张数/总字节/mediaTypes；类型按字节识别不采信声明（`IMAGE_TYPE_MISMATCH`）；一批"先全量校验、再按序提交"，坏一张一张都不落；收紧限制不影响旧历史。

**开发守则**
- 照做：大结果工具按"存文件+返回预览/locator/retrievalHint"设计，提示教模型"用 read 分段读，或用 grep 在这个路径里搜"。
- 照做：落盘成功之后才写引用它的事件；附件 `name` 会被剥成最后一段（路径不可信）；spill 文件"很可能随会话清理一起失效"，跨会话复用要用全局附件。
- 别做：别把 base64 图片塞进 user/message data（"塞进日志会膨胀、还删不掉"）；别解析 locator（"消费方不解析它、只当黑盒"）。

**最值得记的一句话**
「入口处，大块内容（工具大段输出、图片）只进线索、不进全文，需要时再取回。」（讲12）

## 讲 13｜装配与驱动：Agent 与 Agent Loop

**核心机制**
1. Agent 是装配出来的：六包各挂一个 `ctx.*` 服务（llm/sessions/system-prompt/tools/agents/agent-loop），依赖靠 inject 声明、"服务没就绪时插件会先挂起"，装配顺序不强制；`dsh-agent` 只含接口+注册表+事件词汇，"dsh-agent-loop 是 dsh 里唯一含循环逻辑的包"，单向依赖。
2. Agent 五样：id（与会话共用同一 SessionId，不一致直接报错）、session、status、inbox、ctx（"isolate 就落在这里"）；诞生时刻＝`announce(agent)` 发出 `agent/created`——`enter` 只是登记，"外界还不知情"。
3. 两条队：next-turn（`followup()` 唤醒）、next-step（`steer()` 只在闲着时唤醒、`inject()` 不唤醒）；轮次边界取"一条排队的提示词 + 全部 next-step"，步骤间只取 next-step——"inject 进去的内容不会自己触发运行"。
4. 停与等：循环不设上限，真停只有 `agent.cancel(cause)`（注意"方法名是 cancel，不是 abort"）；判断跑完"要用 `whenIdle()`，不能靠猜"；三个等待点＝模型流、工具分发（默认并行上限 10）、四类扩展点（pre-step/request/request-error/turn-stopping，三个 waterfall+一个 serial）。

**开发守则**
- 照做：驱动用 followup/steer/inject/send+whenIdle 组合；补上下文（文件变更、技能内容、定时通知）用 inject，别误用 followup 把 agent 叫醒。
- 照做：想让它会停，自己挂 `agent/turn-stopping` 或在工具处抛错——"没有内置轮次预算"。
- 别做：别轮询 sleep 判断 agent 闲；别在插件里自己写模型调用循环；别把工具结果直接编给模型——结果要先进日志成为持久事实。

**最值得记的一句话**
「turn/start 开账 → 每个 step 都是"组装请求 → 流式响应 → 记进日志 → 要不要工具" → 既没有工具、也没有新的 steering 才 turn/end。」（讲13）

## 讲 14｜工具与人设：Agent Preset 预组装

**核心机制**
1. preset＝根目录（挂载时 `roots` + `trust: system|user` 配出）下按 id（`[a-z0-9][a-z0-9-]*`）命名的子目录：`agent.cordis.yml`（插件行数组，"一行一个插件"）+ 可选 `preset.yml`（name/description）；"preset 的能力等于它命名的那些插件"。
2. id 不只是点名："模型看到的东西必须能从日志重建，会话恢复、分叉时，靠这个 id 就能还原出当时那一套"——与讲09 `header.agentPreset` 呼应。
3. 挂载 `ctx.agentPresets.mount(agentCtx, id)` 只能放在 `setup(agentCtx)` 钩子里：此刻"Agent 还没发布"，"挂载失败，整次创建就回滚，不会留下一个装到一半的 Agent"。
4. 隔离+共享：每份 preset 独立 scope（`{agentPreset:'coder'}`），agent 认父一份只见一份，父链"agent → preset → global"；同一 preset 的多个 Agent 共享一份常驻实例（"插件只实例化一次"），状态各归各 scope；改 preset 文件"改动只送达后来创建的 Agent"。

**开发守则**
- 照做：新角色优先 `copy(from, id, name?)`——"只传名字，不传内容"，副本能力不会超过来源；落在第一个 `trust:'user'` 根目录。
- 照做：preset 行不只工具/人设，"提示词段落、投影单元、监听器"装法一样；宿主不挂 preset 就一个工具都看不到。
- 别做：别绕过 setup 事后 mount；别期望运行中 Agent 感知 preset 文件变更（已挂上的"留在改动前那一代"）。
- 别做：别把岗位权限散在代码里——差异必须是"一份按名字可取的目录"。

**最值得记的一句话**
「每个 Agent 不再共用一套工具与人设，而是各挂一份可命名、可复制的预组装。」（讲14）

# 后半部总守则速查

1. 沙箱只是文件效果围栏：只拦子进程的写，不拦网络/读/进程可见；信 enforcement 报告，不可用即抛错（fail closed），绝不写"裸跑"兜底。（讲07）
2. `confine` 的 argv 是数组不是 shell 字符串；策略每次调用各算各的，根目录先解软链接再进白名单，否则白名单全落空。（讲07）
3. 会话日志是唯一真源：只追加、进日志即冻结、坏数据在 append 入口被拒、读不懂的事件默认拒绝重建；`ignorable` 只能显式 true 且只给纯信息记录。（讲08）
4. 消息历史是投影不是存储：改历史只能追加 replace 指令；投影交纯函数 init/apply/view，与己无关必须返回同一引用，规则变了 bump stateVersion，活跃会话必须 `ctx.sessions.create()`。（讲08）
5. 元数据进 header 不进事件流；恢复必须装回 `header.agentPreset` 同一套组装；fork/resume 的统计用 `seedLength` 划界。（讲09）
6. 关键点调 `session/flush`；崩溃只配平不截断：`TOOL_OUTCOME_UNKNOWN` 别盲目重试、`TOOL_NOT_STARTED` 可重试；看用 inspect、恢复才 load，活会话不许 load。（讲09）
7. fork 只能落在闭合轮次边界（`ends inside open turn` 即拒）；`session/end-seed` 是继承边界，边界前的未闭合标记按上一代处理。（讲09）
8. "装不下"的顺序：入口 spill（可取回）→ 压力时先 prune 后 compact → 溢出后救火重试；压的只是 surface 清单，账本一页不撕。（讲10/12）
9. 压缩/裁剪是可选能力，不装 Loop 照跑只是报 `CONTEXT_WINDOW_EXCEEDED`；工具调用与结果同进同出，压缩标记必须落在开着的轮次里；checkpoint＝固定前言+`<compacted-summary>`。（讲10）
10. 跨会话读/搜/追一律走 `ctx.sessionQuery`：FTS 只认完整 token，中文子串用 `text` 过滤兜底；查询结果全是副本，索引随时可扔。（讲11）
11. 模型查询工具的跨会话授权只认 cwd 相等；谱系断链报 `unresolvedParentId`、成环直接报错，宁可喊停不编链。（讲11）
12. 大文本超阈值外置成文件+locator+retrievalHint；图片先落盘后写引用，日志永远不进字节与 base64；locator 是黑盒不可解析。（讲12）
13. Agent 是装配出来的：六包 `ctx.*` 服务+inject 依赖；"dsh-agent-loop 是唯一含循环逻辑的包"，别在插件里重写循环。（讲13）
14. followup 排下轮、steer 插下一步、inject 只补上下文不唤醒；判断跑完用 whenIdle，真停只有 agent.cancel；轮次预算自己挂 agent/turn-stopping（"没有内置轮次预算"）。（讲13）
15. preset＝目录+`agent.cordis.yml`，mount 只能在 setup 里（失败整次回滚）；每份 preset 独立 scope，改文件只送达后来创建的 Agent；造新角色优先 copy()。（讲14）
