# 工单用量（Ticket Usage）

`@local/dsh-ticket-usage` 为 DeepSeek Harness 提供按工单归属的 token 用量面板。它折叠本机持久会话日志里模型实际报告的 `usage`，用子智能体标签里的工单号把每个岗位棒次归到对应工单，并在左侧栏「工单用量」里展示每工单、每岗位的用量、近 14 天趋势和调度员开销。

## 数据口径

- **只统计提供方报告的用量**：`assistant/message` 事件里的 `inputTokens` / `outputTokens`，不是本地估算。
- **归属规则**：子会话的 `subagent/descriptor.label` 含 `WI-YYYY-NNNN`（或短号 `WI-NNNN`，按 `tickets/` 目录补全）即归入该工单；岗位由 `agentPreset`（`dh-aw-pm/dev/reviewer/qa/release`）或标签推断，无岗位线索记为「直跑」。
- **单列不摊派**：调度员根会话、读书/实验/聊天/IM 会话同时服务多个工单或不属于任何工单，单独列出。
- **读取失败显示「—」**，不渲染成 0。

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `workspacePath` | 当前目录 | 工作区根目录，其下应有 `tickets/`；会话日志目录按该路径推导 |
| `stateDir` | `~/.dsh/ticket-usage` | 折叠缓存（按日志 mtime 复用，未变化的日志不重新解析） |

## 使用

1. 左侧栏点击「工单用量」。
2. 点工单行展开每一棒的明细（时间、岗位、会话标签、输入/输出、调用数）。
3. 「导出 CSV」下载工单级明细；「刷新」强制重算。

## 路由

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/ticket-usage/summary` | 完整快照；`?refresh=1` 强制重建 |
| GET | `/ticket-usage/export.csv` | 工单级 CSV（防公式注入） |

两个路由都要求 Host owner 会话。
