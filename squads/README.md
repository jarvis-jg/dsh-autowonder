# 小队模式（Squads）——声明式

每个模式 = 一个岗位序列。调度员按工单 `squad` 字段选择序列。

## 声明方式

内置四种模式（代码默认）：`solo` / `dev-review` / `standard` / `fullchain`。
本目录另有声明式模式：`quickfix.yaml`（bug fix 直进 implement）、`greenfield.yaml`（从零项目：无测试无 CLAUDE.md；design+plan 兼职产出项目级 CLAUDE.md，qa 第一条用例=健康检查）、`nurse-mgmt.yaml`（口腔科管理模式流水线，modes:[nurse]，四棒序列，roleBindings 见 yaml）。
要自定义或覆盖，在本目录放 `<name>.yaml`（或 `.json`），`ticket_init` 会自动读取：

```yaml
# squads/quick.yaml —— 示例：自定义一个快速修复模式
steps:            # 有序步骤名，第一项是入口
  - implement
  - testing
  - releasing
roles:            # 序列涉及的岗位（用于任务包校验）
  - dev
  - qa
  - release
```

步骤名与调度员状态机一致：`clarifying` / `design+plan` / `implement` / `reviewing` / `testing` / `releasing`。

## 内置模式

| 模式 | 岗位序列 | 适用 |
|---|---|---|
| `solo` | dev → qa → release | 范围明确的小改动、脚本、文档、版本号修正；无独立评审 |
| `dev-review` | dev → reviewer → qa → release | 初次搭建、需要独立审查的改动 |
| `standard` | dev(design+plan) → dev(implement) → reviewer → qa → release | 常规研发交付主线（无 PM） |
| `fullchain` | pm → dev(design+plan) → dev(implement) → reviewer → qa → release | 需求不清、需要设计、需要部署的完整交付 |

规则：
- `release` 在"需要合并到主分支 / 打 tag / 部署"任一成立时执行。
- 所有模式都经过 `qa`——没有测试的改动不进主分支。
- 只有 `solo` 跳过 `design+plan`。

## 新增岗位

1. 数字人工作台新建 `aw-<role>`（关闭委派）
2. 加入调度员 `aw-dispatcher` 的「可派工的团队成员」
3. 在你的 squad yaml 的 `roles` 里引用它
4. 调度员技能 `sdlc-pipeline` 的步骤表加一行（步骤名 → 岗位 / agent_preset）
