# AutoWonder 宪法（CONSTITUTION）

> 一页、不可协商。每条 1:1 映射一个硬检查——不是口号，改文案也绕不过。
> 效力顺序：**宪法 > 公约（IT_TEAM_CHARTER.md） > 技能 > 单棒任务包**；项目 CLAUDE.md 的硬约束优先于本宪法之外的一切。
> 改宪法需要需求方（人）同意；公约与技能可随工具演进修改。

以下 6 条每条都有工具级的硬检查（不是口号，改文案也绕不过）：

| # | 条款 | 硬检查 |
|---|---|---|
| 1 | 测试未绿不得推进 | `ticket_verify` 的 `tests_green` |
| 2 | 有未核销的 major/blocker R / DEF / Q 不得推进 | `ticket_transition` 的 `blockingOpen` / `canProceed:false` |
| 3 | verify 任一 fail 必须打回，不得解释成"可以接受" | `ticket_verify` 的 `pass:false` |
| 4 | 结论以 evidence 文件为准，对话里的"已完成"不算 | 每步必须写 evidence |
| 5 | 测试断言必须独立可推导（不照抄实现） | reviewer 手算 + 突变验证 |
| 6 | 不可逆操作（push / 改历史 / 删数据）需需求方明确授权 | 无授权即 BLOCKED |

治理：**宪法 > 公约 > 技能 > 单棒任务包**。项目 `CLAUDE.md` 的硬约束优先于本公约（§4）。
改宪法需要需求方同意；公约 / 技能可随工具演进修改。

| 7 | 四个人工硬停点（现状确认出入 / design 决策拍板 / 边界场景产品决策 / releasing 前最终验收）必须 `assignee=human` 停下等需求方，不得用假设推进 | 调度员 skill 的 hard stops + `ticket_transition` blocked |
