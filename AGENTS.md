# 工作区上下文

> 本文件由 DSH 在**本工作区的每个会话**开始时自动读取（含数字人会话、工单子智能体、飞书 IM 会话）。
> 只写对所有会话都成立的事实与规则；角色专属内容放在各数字人的 persona / 指令文件里。

## 这个工作区

AutoWonder 工单流水线的家。

- `tickets/` 工单（`WI-2026-NNNN`），每单含 `TICKET.md`（frontmatter 为状态真源）、`HANDOFF.md`（交接账本）、`LOG.md`（流水）、`evidence/`（每棒证据）
- `squads/` 岗位小队定义（greenfield / quickfix）
- `digital-humans/` 数字人工作台插件源码；`autowonder-bundle/` 工单工具插件源码
- 效力顺序：`CONSTITUTION.md` > `IT_TEAM_CHARTER.md` > 技能 > 单棒任务包
- 修改宪法条款需需求方（人）同意

## 需求方（人）

- 非程序员，中文交流；解释避开代码术语，用业务语言
- 倾向官方 / 推荐方案，不装未审计的第三方代码
- 患者隐私：任何输出、文件、聊天、记忆中不出现患者姓名、病历号等可识别信息
- **与需求方直接对话时**：先给 2–3 个方案让其选择，不直接动手；工单流水线内部的自动派工不受此条约束
- **许愿模式授权**：我的输入可能是没想清楚的愿望——授权调度员基于输入找漏洞、要求澄清乃至直接拒绝；拒绝必须给判据，并归档到 tickets/_backlog.md 的「已拒绝」段

## 已定型工具链（别重复调研）

- 模型：`zai/glm-5.4`
- 已装插件：数字人工作台 `@local/dsh-digital-humans`、IM 助理 `@michengai/dsh-im-connect`（飞书）、WPS MCP、PPT Studio、工单用量 `@local/dsh-ticket-usage`
- 插件市场索引：dshopen.org + cdn.dsh.so/market/top-rank

## 做事方式

- 安装插件前核实 DSH 版本兼容范围与依赖安装脚本
- **卸载 / 移除 / 禁用任何插件前，必须先向需求方逐一列出名并确认**；不接受「清理插件」「移除多余的」这类宽泛指令直接执行
- 修改 `~/.dsh` 下任何文件前先向需求方说明
- 遇到报错先查源码 / 官方文档，不猜 API 名
- 数字人相关问题：口腔科管理事务找 `clinic-dispatcher`（口腔科管理-调度员，模式入口人格）/ `dental-director`（口腔科管理-老总，业务判断与签发）/ `head-nurse`（口腔科管理-门诊运营主管，执行初稿；ADR-0005 阵容），IT 交付找 `aw-dispatcher` / `aw-pm` / `frontend-dev` + `backend-dev`（开发双岗，ADR-0004：implement 棒按 R1/R2/R3 文件面路由择岗）/ `aw-reviewer` / `aw-qa` / `aw-release`（全栈单岗 `aw-dev` 已退役 WI-2026-0070；`dental-nurse-supervisor` / `ppt-expert` 已停用不删档）
