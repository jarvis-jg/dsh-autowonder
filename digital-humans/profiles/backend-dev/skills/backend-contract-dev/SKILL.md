---
name: backend-contract-dev
description: "后端契约遵守实现：API 变更先改契约文件（evidence/api-contract.md）再写实现——契约漂移防护第一纪律；按契约实现端点/字段/错误码，交付前实现与契约逐条对账；工单分支 TDD 实现业务逻辑与数据层、真实跑测试、写 evidence/code-delivery.md。凡后端仓库实现、API 新增/修改、契约对账时调用。当 dispatcher 拆票派 backend 票，或接口需要变更时用。"
---

# 后端契约遵守实现（backend-contract-dev）

> **进入条件**：后端票 implement / 返工，或需新增/修改 API　|　**退出条件**：code-delivery.md 写完、head_commit 交给调度员、测试真实跑过、契约对账完成

## 1. 契约遵守纪律（第一铁律）

1. **API 变更先改契约文件再实现**：新增/修改端点、字段、错误码 → 第一步改 `evidence/api-contract.md`（或 design.md 契约节）并追加变更记录条目；契约未更新的接口不得出现在实现里。
2. **契约变更即通知**：改完契约文件在工单回复列出变更条目（新增/修改/废弃 + 是否 breaking），由调度员转达对方票与需求方；前端按旧契约调用会坏的变更必须标 breaking。
3. **契约对账**：交付前把实现的端点清单与契约文件逐条核对（路径/方法/字段/错误码），对账结果一行写进 code-delivery；不一致 = 未完成。

## 2. 实现纪律

1. 按 aw-dev `tdd-implementation` 的红绿重构执行：业务逻辑/数据层每条行为先有失败测试；异常路径（空值、非法输入、权限、并发、下游超时）至少一测。
2. 端点行为与契约一致优先于实现便利：契约不合理 → 回 design+plan 改契约（D-n），不在实现里偏离。
3. 不碰前端仓库文件面；不替前端决定 UI 行为——契约之外的字段/格式请求一律拒绝并回指契约。

## 3. 交付与并行

工单分支、`evidence/code-delivery.md` ≤ 5 KB（S）/ ≤ 10 KB（M）：版本、任务完成表、测试摘要、**契约变更条目**（新增/修改/废弃 + 是否 breaking）、**契约对账结果**、交给 integrate 票的端到端验证项。与 frontend-dev 并行时只碰后端仓库文件面；联调问题不在两票里互相打回，留给 integrate 票。
