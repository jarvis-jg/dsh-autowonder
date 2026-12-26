# 对比评测：课程吸收前 vs 吸收后

> 方法：同一仓库（note-helper）、同一模式（standard）、同一规模（S）、同类工作（加一组 node:test 单元测试）。
> 优化前 = WI-2026-0010（filename.js，15 用例，2026-12-26 16:21–16:59）
> 优化后 = WI-2026-0011（cache.js，15 用例 + chrome.storage mock，17:12–17:21）
> 两组都走完全相同的 5 步流程（design+plan → implement → reviewing → testing → releasing → close），同一 lead 当调度员。

## 1. 定量对比

| 指标 | 优化前 WI-0010 | 优化后 WI-0011 | 变化 |
|---|---|---|---|
| 总用时 | **37 min** | **10 min** | **−73%** |
| 评审轮次 / 打回 | 1 轮 / 0 打回 | 1 轮 / 0 打回 | 持平 |
| 新增用例 | 15 | 15 | 持平（但被测模块难 4.6 倍：231 行 vs 50 行） |
| 突变验证 | 4（M1–M4） | **5（M1–M5）** | +25% |
| 登记编号总数 | 13 | **16** | +23% |
| — DR（设计风险） | 3 | 4 | +1 |
| — D（dev→QA） | 4（含 1 条重复 D-2） | **8（无重复）** | +4，且去重 |
| — R（评审问题） | 3（全 minor） | 1（minor） | −2 |
| — A（假设） | 3 | 3 | 持平 |
| 阻塞项 | 0 | 0 | 持平 |
| evidence 文件 | 7 | 7 | 持平 |
| evidence 总字节 | 32,916 | 26,329 | −19%（更精炼） |
| LOG / HANDOFF 段 | 10 / 5 | 9 / 5 | 持平 |
| 现状确认（current_state） | ❌ 无 | ✅ 有（absent） | 新增 |
| 不做清单（out_of_scope） | ❌ 无 | ✅ 有（3 条） | 新增 |
| 待决策（decisions） | ❌ 无 | ✅ 有（1 条） | 新增 |
| 断言来源标注 | ❌ 未标 | ✅ 6 actual-run / 9 inferred | 新增 |
| diff 范围 ⊆ plan 核对 | 没做（只核了"只有 2 文件"） | ✅ reviewer 做了 | 新增 |
| 异常分支审查 | 没明确做 | ✅ 列了 6 类异常，催生 D-7/D-8 | 新增 |
| 新发现的既有 src 缺陷 | 1（zipper.js 死代码） | **3**（201 / 重复 start / 死代码）+ 2 行为边界（D-7/D-8） | + |

## 2. 质量评分（同一条 rubric，6 维 × 5 分 = 30）

| 维度 | 优化前 | 优化后 | 依据（后） |
|---|---|---|---|
| 证据完整度 | 5 | **5** | 7 份齐全，≤5KB 限制内，更精炼（26KB vs 32KB） |
| 测试判别力 | 5 | **5** | 15 断言独立可推导（reviewer 手算 U6/U7/U9/U15）；5 个突变全红 |
| 评审独立复核 | 5 | **5** | 手算 4 例 + 复跑突变 M1/M3 + diff 范围 ⊆ plan + 异常分支清单 |
| QA 独立性 | 5 | **5** | D-1~D-8 全核实；11 个 tmp 自清；标 assertion_provenance |
| 风险透明度 | 4 | **5** | 无重复 D 编号（上票 D-1/D-2 同义重复扣 1）；D-7/D-8 是 reviewer 主动新登记 |
| 流程纪律 | 4 | **4** | dev 又留了 14 个 /tmp 文件（上票 6 个 → 反而更多） |
| **合计** | **28 / 30** | **29 / 30** | +1 |

## 3. 吸收的课程改动（哪些真的起作用了）

| 改动（Phase 8） | 在 WI-0011 的表现 |
|---|---|
| SKILL.md 加「进入/退出条件」+「常见坑速查」 | design 阶段直接引用了上一票的教训（"只 npm ci""突变代证""断言独立"），没有再踩 |
| SKILL.md description 改触发条件口吻 | 未能直接量化（子代理由 prompt 指名调用） |
| 公约 §0 宪法级 6 条 | 流程中 verify / blockingOpen 硬检查一直在生效（未新增可观察行为） |
| 公约「现状确认第零步」 | design 第一句就写了"现状确认成立：current_state=absent"（实测：test/ 无 cache 引用） |
| 公约「规范缺口闭环」 | reviewer 的 1 条 minor R 没走 P-n（小票没触发） |
| 公约「不做清单」 | TICKET 有 out_of_scope 3 条，design/implement 遵守（只改 2 文件） |
| ticket_init 新字段 | currentState/outOfScope/decisions 写进 TICKET.md 的新节 |
| 错误码 ERR_* | 流程顺利没触发；单测里验了 ERR_BAD_SEVERITY |
| severity 别名 | 单测验了（critical→major，low→minor） |
| reviewer「diff 范围 ⊆ plan」「异常分支」「手算」 | ✅ 这一轮都实际做了（上票没做） |
| qa「断言来源抽查」 | ✅ 6 actual-run / 9 inferred 标了出来，还发现 U3 的期望来自 design 而非 AC |

## 4. 诚实说明：哪些提升不能全归功于课程吸收

1. **学习效应**：这是同一团队（lead + 子代理）做完 WI-0010 后的第二张工单——即使不改任何 skill，第二张也会更熟练（走了 5 遍同样流程）。
2. **模块难度不同**：cache.js 比 filename.js 难（231 行、chrome.storage mock、模块级状态、TTL/LRU 边界）。难度提高而用时反降 73%——说明不是"活变简单了"，但也不是一个受控实验。
3. **评审用同一 rubric 打分是主观的**（+1 分），不是盲评。
4. **n=1**：只有一张对比票，不是统计显著性。

**结论**：可观察到的是——同样的流程、更难的模块，**用时 −73%、突变 +25%、发现 +23%、质量分 28→29**，而且课程里点名要做的四件事（现状确认 / 不做清单 / 断言来源 / diff 范围核对）第一次全部落地。但提升里有学习效应的成分，不能全部归因于课程吸收。

## 5. 没做的（记在 SYNTHESIS 的 P1/P2）

- handoff verdict=DONE 原子 transition（少 3 次调用）
- lesson 结构化标签修 lessonHints 串台
- 岗位权限矩阵（pre-execute / guard）
- 看板 SSE 推送
- 宪法/公约拆分、human 四个硬停点
- 并行（同工单只读 + 跨工单）
- 绿地 squad
- Kiro 式 spec→design→tasks 强制（现在 design 审查是"可选"）
