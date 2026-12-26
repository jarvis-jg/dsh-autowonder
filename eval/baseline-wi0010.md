# 对比评测 — 优化前基线（WI-2026-0010）

> 基准工单：WI-2026-0010 note-helper 引入第一组单元测试：filename.js（node:test）
> 时间：2026-12-26 16:21 → 16:59（37 min）；模式 standard；规模 S

## 定量指标

| 指标 | 值 |
|---|---|
| 总用时 | 37 min（intake 2 / design 9 / implement 6 / reviewing 6 / testing 9 / releasing 3） |
| 评审轮次 | 1（0 次 REJECT，0 次返工） |
| 检查项 编号总数 | 13（DR-1~3, D-1~4, R-1~3, A-1~3） |
| — DR（设计风险） | 3 |
| — D（dev 交 QA） | 4（其中 D-2 与 D-1 同义 = 重复登记 1 条） |
| — R（评审问题） | 3，全部 minor |
| — A（假设） | 3 |
| 阻塞项 | 0 |
| 测试用例 | 15（filename.js 两函数） |
| 突变验证 | 4（M1–M4，全部被独立复跑） |
| evidence 文件 | 7（design, plan, code-delivery, review, test-report, release, lessons） |
| LOG 条数 | 10 |
| HANDOFF 段 | 5 |
| design 阶段改变前提的发现 | 2（构建产物被跟踪；type:module 会改 dist） |
| 过程中暴露的流程 bug | 1（minor R 被当阻塞 → 已修） |

## 质量评分（rubric，6 维 × 5 分 = 30）

| 维度 | 分 | 依据 |
|---|---|---|
| 证据完整度 | 5 | 7 份 evidence 齐全，≤5KB，含命令原文 |
| 测试判别力 | 5 | 15 断言独立可推导（reviewer 手算）；4 个突变全红 |
| 评审独立复核 | 5 | 独立复跑 M1–M4 + 手算 4 个用例；发现 3 minor + 1 死代码观察 |
| QA 独立性 | 5 | 22 条独立核验；分流捕获 stdout 纠正 code-delivery 事实错误 |
| 风险透明度 | 4 | DR/A 全登记，但 D-2 与 D-1 重复登记（扣 1） |
| 流程纪律 | 4 | 工作区干净、清理三重证据，但 dev 遗留 6 个 /tmp 文件（扣 1） |
| **合计** | **28 / 30** | |

## 课里指出、WI-0010 确实欠缺的点（优化后要验的）

1. 无 `critical-paths.md` / `test-gaps.md`：选 filename.js 做切入口是"好测"，不是"改造路径上的关键"（老项目改造课 14 讲）
2. 无现状确认（current_state）第零步
3. 无 human 硬停点（现状确认/决策点/边界场景/最终验收 都无承载者）
4. SKILL.md description 是角色口吻不是触发条件（工程化实战 09 讲）
5. handoff 的 `next` 是自由文本，无字段约束（07 讲）
6. 断言来源未标 `assertion_provenance: actual-run | inferred`
7. ticket 无 `out_of_scope[]` / `decisions[]` 字段
8. 无 `claude_md_updates` 闭环（本票新发现的约定未回写项目 CLAUDE.md）
