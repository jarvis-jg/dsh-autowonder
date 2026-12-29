# 工单用量（Ticket Usage）

`@local/dsh-ticket-usage` 为 DeepSeek Harness 提供按工单归属的 token 用量面板。它折叠本机持久会话日志里模型实际报告的 `usage`，用子智能体标签里的工单号把每个岗位棒次归到对应工单，并在左侧栏「工单用量」里展示每工单、每岗位的用量、近 14 天趋势和调度员开销。

## 数据口径

- **只统计提供方报告的用量**：`assistant/message` 事件里的 `inputTokens` / `outputTokens`，不是本地估算。
- **归属规则**：子会话的 `subagent/descriptor.label` 含 `WI-YYYY-NNNN`（或短号 `WI-NNNN`，按 `tickets/` 目录补全）即归入该工单；岗位由 `agentPreset`（`dh-aw-pm/dev/reviewer/qa/release`）或标签推断，无岗位线索记为「直跑」。
- **单列不摊派**：调度员根会话、读书/实验/聊天/IM 会话同时服务多个工单或不属于任何工单，单独列出。
- **读取失败显示「—」**，不渲染成 0。

## 多工作区聚合（WI-2026-0101）

- **工作区清单来源（AC5）**：与工单看板 `/board-all` 同源——机会式读宿主根作用域的 `workspaceRegistry` 服务（DSH v3：`list()` + `environments.mainDirectory(defaultEnvironmentId)`，legacy `path/directory/cwd` 字段兜底，按 path 去重）。插件不 import autowonder-bundle 内部模块，对齐方式 = 同一注册表服务 + 同一解析式样（`lib/workspaces.js resolveWorkspaceList`）。
- **降级契约（AC2）**：注册表缺席 / 为空 / 抛异常 / 条目全无可用 path 时，退回单工作区 fallback（`workspacePath`，缺省 cwd）——0101 之前的单区行为；绝不因注册表不可用静默清零用量。
- **聚合语义（AC1）**：逐工作区独立 `foldAll` + `attribute`，按「工作区实例」扁平合并——每条工单带 `workspace`（展示标题）与 `workspacePath`；跨工作区同票号（如两区各有 `WI-2026-0001`）= 两条实例互不覆盖；棒次同样携带工作区维度；快照附 `workspaces[]` 逐区摘要，全量 `summary`/`days` 求和合并。
- **缓存**：fold-cache 键按工作区 slug 加前缀（`lib/workspaces.js namespacedCache`），跨区同名会话目录不串写；`cached` 口径仍为全部条目数。
- **性能**：扫描成本随工作区数线性（每区一次会话目录扫描 + 一份 roster 读取）；沿用快照 `REFRESH_MS=60s` 机制（命中快照零扫描），`buildMs`/`scanned` 记录总耗时与解析量，`workspaces[].scanned` 记录逐区解析量。
- **前端（AC3）**：多工作区时「工单明细」表出现「工作区」列、脚注显示工作区数；单工作区 UI 不变。`export.csv` 首列恒为 `workspace`（单工作区也在场）。

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `workspacePath` | 当前目录 | 单工作区 fallback（WI-2026-0101 起为降级语义）：仅当宿主 `workspaceRegistry` 缺席/为空/不可用时作为唯一工作区 |
| `stateDir` | `~/.dsh/ticket-usage` | 折叠缓存（按日志 mtime 复用，未变化的日志不重新解析） |

## 使用

1. 左侧栏点击「工单用量」。
2. 点工单行展开每一棒的明细（时间、岗位、会话标签、输入/输出、调用数）。
3. 「导出 CSV」下载工单级明细；「刷新」强制重算。

## 排序（WI-2026-0021）

「工单明细」右上角的选择器决定工单列表顺序，默认**按输入 token 倒序**（用量倒序）：

| 选项 | 含义 |
|---|---|
| 按总量排序 | `inputTokens + outputTokens` 倒序（WI-2026-0021 新增） |
| 按输入排序 | `inputTokens` 倒序（默认，与历史行为一致） |
| 按输出排序 | `outputTokens` 倒序 |
| 按棒次排序 | 会话棒次数倒序 |
| 按工单号 | 工单 id 升序 |

- 所有用量口径均为**倒序**（多的在前）；「按工单号」为升序。并列时保持服务端返回的原顺序（工单号升序），排序稳定、可复现。
- 排序纯函数的正本在 `lib/sort.js`（node:test 直测）；`client.js` 内联同一实现并经 `test/sort.test.js` 的防漂移用例与正本比对。
- 「隐藏无用量工单」勾选与排序相互独立：过滤先行，排序随后。

## 路由

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/ticket-usage/summary` | 完整快照；`?refresh=1` 强制重建 |
| GET | `/ticket-usage/export.csv` | 工单级 CSV（workspace 首列，防公式注入） |

两个路由都要求 Host owner 会话。
