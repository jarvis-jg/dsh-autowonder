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
| GET | `/ticket-usage/summary` | 完整快照（含 `budget` / `exceeded` 预算字段）；`?refresh=1` 强制重建 |
| GET | `/ticket-usage/export.csv` | 工单级 CSV（防公式注入） |

两个路由都要求 Host owner 会话。

## 预算与值守熔断联动（WI-2026-0032）

本插件自身**不阻断**任何请求——熔断决策在值守侧。它只把「当日用量 vs 日预算」的对比写进 `/summary`，供值守循环读取汇报。

### 配置方法

| 项 | 值 |
|---|---|
| 环境变量 | `DAILY_BUDGET_TOKENS` |
| 缺省 | `2000000`（200 万 tokens/日） |
| 合法值 | 正整数；其余（非数字、0、负数、小数）一律忽略并回退缺省，同时打一条 warn 日志 |
| 生效时机 | 每次 summary 重建时读取（面板刷新或 `?refresh=1` 即重建）——改环境变量后无需重启，下一次重建生效 |

### `/summary` 新增字段

```json
{
  "budget": { "budget": 2000000, "usedToday": 650000, "ratio": 0.325 },
  "exceeded": false
}
```

- `budget.budget`：当日预算（tokens）
- `budget.usedToday`：今日（本地时间）各会话 tokens 合计——工单棒次 + 调度员 + 非工单/直跑，与「近 14 天趋势」同一口径
- `budget.ratio`：`usedToday / budget`
- 顶层 `exceeded`：`ratio >= 1` 时为 `true`（恰好触线也算超限）

### 值守侧消费说明

值守循环（改动不在本票范围）轮询 `GET /ticket-usage/summary`：读到 `exceeded: true` 即按值守侧口径汇报/熔断（例如停止派发新工单、通知需求方）。超预算时本插件照常服务——面板、CSV、summary 均不受影响，只是多带预算字段。

## 预算横幅与调度员熔断信号（WI-2026-0047）

- **口径说明**：本插件的计费数据是模型实际报告的 tokens（输入/输出），没有人民币换算，因此日预算阈值的单位是 **tokens/日**（缺省 2,000,000，可用环境变量 `DAILY_BUDGET_TOKENS` 覆盖）。
- **警告横幅**：工单用量页在 `budget.ratio >= 1`（与 `exceeded` 同判据）时，于页首渲染一条显著的 warn 色横幅（`.tu-banner--budget`，令牌对照 autowonder-bundle 0045 `aw-warn`），文案直接写明「调度员停止开新工单，在途工单照常」。阈值内不渲染。
- **熔断字段**：`/summary` 顶层新增 `budgetExceeded`（布尔，与 `exceeded` 等值、同一 `ratio >= 1` 边界），供调度员 SKILL / 值守循环以明确字段名读取「预算已超，停止开新工单」信号。
