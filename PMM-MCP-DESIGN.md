# PMM-MCP 需求打通：MCP 可插拔架构（方案 A）——漏洞审视与闭环

> 2026-12-26 · 用户想法：通过 MCP 打通项目管理系统（ONES 起步），不同系统差异由不同实现（MCP server）处理，最终输出统一=建一张 AutoWonder 工单；0 点定时拉取 + 随时一句话建票。

## 一、漏洞清单（V1–V10，每条带对策）

| # | 漏洞 | 对策 |
|---|---|---|
| V1 | **MCP 方向错位**：MCP 工具要被调用需要 Agent 会话在环，而"0 点定时"没有会话 | 定时任务唤醒**调度员会话**（this_session），会话内模型调 MCP 工具拉取——会话是 cron 的执行体，MCP 是工具面。DSH 的 MCP 集成现成（wps MCP 先例） |
| V2 | **可插拔边界缺失**：ONES/Jira 字段/状态/枚举完全不同，若各 server 输出原始字段，平台侧每个系统一套适配=可插拔失败 | 定义**统一中间表示（IR）**：每个 PMM-MCP server 必须暴露统一工具 `fetch_requests(filter)`/`get_request(id)`，返回统一形状 `{id, title, priority(P0-P3), descText, url, status}`——映射责任在 server 实现，平台只认 IR |
| V3 | **PMM-MCP server 本身是工程**：ONES 未必有现成 MCP | 自写最小 stdio MCP server（Node，与平台同栈），第一版只有两个只读工具；ONES REST 对接细节封装在 server 内 |
| V4 | 凭据安全（老 V3 保留） | token 进 MCP server 配置（~/.dsh 下 gitignored），永不进 git |
| V5 | 幂等去重（老 V2 保留） | `source:ones:<id>` 写进 backlog 条目与工单 body；拉取前查已存在 |
| V6 | **只读安全边界**（方案 A 的 V4 保留并强化） | server 只暴露读工具，**不做写工具**——回写属方案 B，且是授权类操作 |
| V7 | 成本：定时唤醒会话跑 MCP 比纯脚本贵 | 每日一次小会话；server 内部确定性代码，模型仅转发；限额照旧（每轮 1 张） |
| V8 | "随时一句话建票" | 不需要定时：对话里报单号 → 调度员调 `get_request(id)` → 建票。天然支持 |
| V9 | 多系统并存 | 配置文件 per-system：{enabled, filter, limit, priorityMap}；server 每系统一个 |
| V10 | 失效模式：ONES 挂/token 过期 → 静默 | 拉取失败必须在巡检/digest 汇报（不许静默跳过）；server 报错信息人类可读 |

## 二、闭环架构（三层）

```
层 0（前置 spike）：PMM-MCP server 最小实现（ONES 只读两工具）+ 连通性验证
   需求方提供：实例地址 + API token + 测试需求单号（无此连 spike 都跑不了）
层 1（方案 A-MCP）：0 点定时唤醒调度员会话 → MCP 拉取 → IR 归一 → 幂等进 tickets/_backlog.md
   → 沿用既有 S2 引擎统一排队开票（ONES 需求与自有待办同队列竞争，架构零改动）
   → done 后晨会列「需人工回写 ONES」清单（回写=层 2）
层 2（未来方案 B）：写工具（状态回写/评论）+ 更多系统 server（Jira/飞书项目）
   ——升级判据：方案 A 跑 2-3 周，拉取质量与开票质量均稳
```

## 五、传输层选型规则（2026-12-26 二次修正：当前场景不上 MCP）

**第 0 条（新增，最高优先）**：单一系统 + 单向拉取 + 定时场景 → **纯拉取脚本**（Node 确定性代码，cron 直接跑，零模型在环）输出统一 IR 写待办池。**MCP 是升级路径而非起点**——升级触发条件（客观可查，满足任一再升）：
  a) 接入第二个 PM 系统（IR 契约成本开始摊薄）
  b) 出现对话内实时查询 PM 系统的需求（工具面价值）
  c) 做层 2 回写（写操作需模型在环确认）
届时把脚本内核原样升格为 MCP server（IR 不变），迁移成本近零——**契约先行，传输从简**。

## 五-1、认证层规则

CLI 与 MCP 不在对立层：契约层（IR）=可插拔关键；传输层（REST/CLI）是 server 内脏选型；认证层（token/OAuth/cookie）决定是否需要浏览器。

1. 有开放 API + token 认证 → **拉取脚本 REST 内核**（零浏览器）；升 MCP 后为 server REST 内核——ONES 属此类
2. 只有官方 CLI 无开放 API → MCP server 内部**包装 CLI**（token 型认证优先；OAuth 型配 PAT 或首次 device flow 一次授权，token 缓存后免登）
3. 两者都没有 → 不打通；session cookie 抓取类明确不做（脆弱+合规差）
4. 无人值守硬要求：认证必须无人工——token 型最优；browser-session 型禁用

## 六、工单拆解

| 票 | 内容 | 依赖 |
|---|---|---|
| WI-0023（spike，S） | ONES MCP server 最小实现（stdio，Node）+ 连通性验证 + IR 形状实测 | **需求方凭据（blocked 等待）** |
| WI-0024（S/M） | 拉取集成：调度员会话 0 点指令（MCP 调用→IR→backlog 幂等写入）+ S2 引擎对接 + 失效汇报 | 0023 |
| （层 2 另立项） | 写工具回写 + 状态映射配置化 | 0024 稳定 2-3 周 |

## 七、MCP 可插拔判断（回应"可插拔"要求的诚实结论）

- ✅ 可插拔点选对了：**server 是适配层**（系统差异全隔离在 server 内），平台侧只依赖 IR——新系统=新 server，平台零改动。
- ⚠️ 但"插"的是**会话的工具面**，不是直接插进看板/流水线——PM 需求流经 backlog 队列（统一排队），不旁路。这是有意的：需求优先级要与自有待办统一竞争（V7 老洞）。
- ⚠️ IR 契约目前是**约定**（文档），没有 schema 锁——建议 0023 交付时把 IR 写成 JSON Schema 放进 server 仓库并加测试锁，第二个 server（Jira）接入时契约即受保护。
