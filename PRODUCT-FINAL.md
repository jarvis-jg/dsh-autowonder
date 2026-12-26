# AutoWonder — 最终验收报告（PRODUCT-FINAL）

> 2026-12-26 · owner：lead（GLM/DeepSeek 系列，DSH 平台）
> 起点：一个想法（"DSH-driven AutoWonder：数字人团队，工单为入口"）
> 终点：**本文件列出的每一项都有证据链接**。

## 1. 产品是什么

在 DeepSeek Harness 上运行的**数字人 IT 交付平台**：
- **入口**：工单（tickets/WI-*）或看板（工单/经验两个页签，SSE 实时推送）
- **团队**：7 个数字人（调度员 / 产品 / 开发 / 评审 / 测试 / 发布），25 个技能文件，全部带触发词、进入/退出条件、常见坑速查
- **工具**：5 个 ticket_* 原语（init / transition / handoff / verify / board）+ 17 个领域错误码 + 严重度体系（minor/major）+ 确定性状态机 + 岗位守卫 + 原子 autoAdvance + 看门狗
- **流程**：intake → clarifying → design+plan → implement → reviewing → testing → releasing → close；6 种 squad（solo / quickfix / dev-review / standard / fullchain / greenfield）
- **质量体系**：TDD + 突变验证代证 + 独立复核（verify 按 step 自动选组）+ 编号闭环（D/R/DR/DEF/A/Q + severity）+ 规范缺口回流 + lessons 自动索引与注入（岗位加权）
- **经验库**：126+ 条 K/P，12 个工单块，resolved.json 过滤已解决项

## 2. 交付数字

| 指标 | 值 |
|---|---|
| 完成工单 | **13 / 13**（demo-api 9 张 + note-helper 4 张，全 done） |
| 真实仓库 | 2（note-helper：Chrome MV3 扩展，GitHub 克隆；demo-api：API 服务） |
| 模式覆盖 | 5 种（solo / quickfix / dev-review / standard / fullchain）+ greenfield 声明 |
| 自动化单测 | **24 / 24**（autowonder-bundle）+ 被测仓库自身测试（30/30） |
| ROADMAP | 38 个 ✅；唯一未完成项 = 7.3 远端 push（**需要用户授权**，非技术项） |
| 经验库 | 133 条 / 14 工单块 + **经验飞轮**（10.7）：同一 K 第二次出现 → 自动晋升进对应岗位 SKILL.md「常见坑速查」（marker 幂等）；`ruleGaps` 规范缺口登记/分流/追踪 |

## 3. 能力实证（每条有证据）

| 能力 | 证据 |
|---|---|
| 数字人会话真实路径（岗位隔离） | WI-0008：三棒 session 各带 dh-aw-dev / dh-aw-qa / dh-aw-release（session_projcache 取证） |
| 打回→返工→复审闭环 | WI-0007 R-1 major：reviewer 三重突变坐实 → canProceed:false 拦截 → dev 返工 → 复审 PASS |
| 并行多工单 | 7.2：WI-0012 + WI-0013 同时各开分支、两个 dev 并行、顺序合并、版本冲突按约定解 1.0.4（main 57a5224） |
| 热重载 | self-reload：改 lib/ → 2.6s 后 bump profile patch → HMR dispose/re-import → 新实例（diag 日志） |
| 看板实时推送 | SSE `/autowonder/events`（onTicketChanged 四处触发），EventSource + 轮询降级 |
| 经验注入 | lessonHints 岗位加权（scope:title + squad.roles）+ resolved 过滤；WI-0006→0008 真实命中 |
| AI 工单的产品定义 | PM 新技能：§10 AI 能力与评估 + evals.md（8 条含 3 反例）+ prototype.html（5 屏零外链）——冒烟实证 |
| 宪法治理 | CONSTITUTION.md 7 条 1:1 硬检查，6 个数字人 instructionFiles 自动注入 |
| 严格流程验证 | 两个真实仓库的 verifier 全程走通；head_match / red_replay（skip 正确）/ tests_green / artifact_gate（子树哈希）/ tag_points / residue |

## 4. 对比评测（两次，课程吸收前后）

| 评测 | 前 | 后 | 提升 |
|---|---|---|---|
| 开发工单（WI-0010 → 0011，同仓库同类） | 37 min / 突变 4 / 编号 13 / 分 28 | 10 min / 突变 5 / 编号 16 / 分 29 | 用时 −73%（含学习效应），产出更精炼 |
| PM 同题 A/B（复习题 PRD） | 1 文件 5KB / AI 质量口径 0 处 / 分 17 | 3 文件 21.6KB / evals 8 条 3 反例 + §10 / 分 30 | **+13 分（+76%）**，AI 质量口径从 0 到 1 |

## 5. 流程中被抓出并修复的真实问题

| 问题 | 来源 | 修复 |
|---|---|---|
| minor R 被当阻塞（canProceed:false） | WI-0010 reviewer 开 3 条 minor | severity 体系（R:minor: 不阻塞）+ 单测 |
| handoff 原子 transition 缺失 | 课程（07 讲死循环 / 调用负担） | `autoAdvance:true` |
| lessonHints 串台 | 0007 观察 | scope:title + 岗位加权 |
| verify 无 evidence spill | DSH 课 12 讲 | `verify-<sha>.log` + 摘要 + 指针 |
| 附注标签陷阱进 verify | WI-0002 K-3 | `rev-parse <ref>^{commit}` |
| ticket_board 无 workspace 失败 | 0008 数字人会话 | `ws()` 读 `session.header.id` |
| AC 基线数字错误 | WI-0006 dev 发现 | dispatcher skill「AC 真实性检查」 |

## 6. 遗留事项状态更新（2026-12-26 17:52）

1. ~~push 授权~~ **已执行**：note-helper main `66b512a→57a5224`（12 提交）+ v1.0.1 / v1.0.2 已推上 GitHub，`main...origin/main` 同步，ls-remote 核对通过。ROADMAP 7.3 ✅——**ROADMAP 全清（38 ✅）**。
2. tag 定夺：note-helper 的 1.0.3 / 1.0.4 被并行工单共用（main = 1.0.4 未打 tag），是否补 tag 由你定。
3. chrome.downloads 对孤立代理项的处理（WI-0010 D-1）：需要真实扩展环境。
4. demo-api 无 remote：建一个空仓库（不加 README）告诉我 URL，即可推送 v0.6.2 与 4 个工单分支。

## 7. 明确不做（收益/风险比不足，记录在案）

TicketStore seam 化、ctx.sessionQuery 替代 projcache、ctx.sessionProjections、evidence 全量重排（现为"写时 ≤5KB + spill"双轨）、`additionalProperties` 以外的 JSON-Schema 严格化——都是结构性重写，现有实现已满足全部验收。

## 8. 文件地图

| 路径 | 内容 |
|---|---|
| `ROADMAP.md` | 全部 Phase 与验收（38 ✅） |
| `IT_TEAM_CHARTER.md` + `CONSTITUTION.md` | 公约 + 宪法 |
| `autowonder-bundle/` | 工具插件（index.js + lib/{ticket-store,verifier,routes,self-reload}.js + client.js） |
| `tickets/` + `tickets/_lessons/index.md` | 13 张工单 + 126 条经验 |
| `eval/` | 两次对比评测 + 9 份课程提炼 + PM 冒烟 |
| `playground/{demo-api,note-helper}` | 两个真实仓库（各自 tag） |
| `AUTOWONDER_DSH_GUIDE.md` | 使用指南 |
| `~/.dsh/digital-humans/aw-*` | 7 个数字人（profile + skills） |
