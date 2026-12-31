# lessons 健康体检 + 采纳台账（WI-2026-0120）

> 知识维护闭环：《优化方向.md》表 #1。经验飞轮有自动折入/晋升（`indexLessons` / `promoteRecurringLessons`）与注入面（`ticket_init` → `lessonHints`），本票补两块：**只读体检**（发现问题）与**采纳台账**（记录 hint 被采纳）。不做自动修复——修复另票。

## 1. 健康体检：`ticket_lessons_health`（工具）/ `lessonsHealth(ws)`（lib）

**只读保证**：1 次 `readFile` 索引 + 1 次 `readdir tickets/`（死链查目录集合）+ 限额 `stat`（过期路径，上限 500 次达上限出 `caps` 提示）；查询预算：**文件读 ≤3**；零写回——测试以全树快照（size+mtime+文件集合）字节级断言。

分级口径（`counts` / findings 数组 `duplicates`/`deadLinks`/`stale` + 归档清单 `archived`）：

| 级 | 判据 | 连坐规则 |
|---|---|---|
| 重复 `duplicates` | ① 跨票同题：`normalizedTitle`（小写、去 `（role）` 标记）相同的条目出现在 ≥2 个不同索引块（单票组不算——同票同编号同题由②接住，①②不双计；R-3 0120 评审轮 1 口径对齐）；② 同票同编号多次折入：同一索引块内同一 K/P 编号出现 ≥2 次（以后折入条目的规范化标题命名该发现） | 该组全部条目不计健康 |
| 死链 `deadLinks` | 正文/头部引用的完整票号（`WI-YYYY-NNN+`，与 `WID_RE` 同口径）在 `tickets/` 无目录；残缺票号（`WI-2099-12`）与非票编号（`D-1`/`P-3`）不判。**索引块源票目录已消失**也判（`where:'header'`） | 源票消失 → 整块条目连坐（出处不可考）；单条引用失效只连坐归属条目 |
| 过期 `stale` | ① 头部 `repo=<路径>` 失效（`where:'header-repo'`，`repo=?` 旧格式跳过；**相对 repo= 以工作区根为基准解析，与宿主进程 cwd 无关**（R-1 0120 评审轮 1；绝对路径原值核验），双 cwd 测试锁）；② 工作区可核验路径失效：相对路径**首段必须是工作区真实条目**（`tickets/…`、`squads/…` 等，`where:'body-path'`）；绝对路径**必须位于工作区内**（`where:'abs-path'`）。`/tmp/...`、外来相对路径（`src/server.js` 类属别的仓库）一律不核 | `header-repo` 为块级发现，**不连坐**条目（项目没了，教训仍在）；带条目归属的路径失效连坐归属条目 |
| 健康 `healthy` | 无任何病灶连坐的 bullet 数（按 bullet 计：同票同编号重复折入的每条 bullet 共享同一 item 键，均计入病灶） | — |
| 归档 `archived` | **归档段带**：`## 归档（死链块…）` 段标题行起、至其后第一个常规工单块（`WI-*` begin 标记）之前的连续块带（无段标题时判据不生效）单列计数（`counts.archived`）与块源清单（`archived` 数组），**不参与**上述四类体检——死链已归档处置=「按设计死亡」不是病灶（0122 评审 P-1，WI-2026-0128 落地）。段带终点取常规块：indexLessons 折入块恒追加文末，真实索引里常规工单块在归档段之后恢复，照常体检（工作区实跑 archived=5，修复前按纯偏移口径误判 14） | 归档条目不计 healthy（既非健康也非病灶）；`totalTickets`/`totalItems` 保持全集口径（含归档段）如实申报 |

`adoption` 字段：`tickets/_lessons/adoption.md` 在场时回传 `{ file, tickets, records }` 统计面；缺席时字段缺省。条目归属：扫描逐行进行，最近一条 K/P bullet 行即归属条目（`item` 字段）；头部行（`##` / `squad=`）归 `header`、无 `item`。

## 2. 采纳台账：hint 注入 → 采纳 的最小闭环

链路（每环一行，缺一环台账不落行）：

1. **注入面**：`ticket_init` 返回 `lessonHints`（`relevantLessons`：按 squad/type/repo/tags 加权，去重、过滤已 resolved）。
2. **任务包**：调度员把命中的 hint 写进对应岗位任务包「注意」段。
3. **收口标注**：岗位在 `evidence/lessons.md` 被采纳经验对应条目下写**独立属性行**：

   ```markdown
   - **K-9 先测后写**：收口经验正文
     <!-- tags: dev -->
     <!-- adopted: K-3@WI-2026-0003, P-5@WI-2026-0002 -->
   ```

   契约要点：`adopted:` 值为逗号分隔的 `K/P-编号@来源票`（`^[KP]-\d+@WI-\d{4}-\d{3,}$`，与 WID_RE 同口径）；坏格式条目忽略不炸；**行内写法**（跟在正文同一行）不计采纳——行内写会被 `extractLessons` 当正文折入，独立属性行才能被机器识别（防炸契约有测试锁）。
4. **折入落账**：`indexLessons`（`transition`→`done` 与 `handoff autoAdvance`→`done` 的既有折入路径）自动调用 `recordAdoption`：同票重折整块覆盖（幂等），内容未变**不写盘**；无采纳行不建台账文件；返回值增 `adopted` 条数。台账失败不阻断折入（采纳计数回 0，主流程零影响）。

台账文件：`tickets/_lessons/adoption.md`（首版由本票落档；表格式，`<!-- <票号>:begin/end -->` 分块，与经验索引同款幂等机制）。查询面：`readAdoption(ws)` 与 `ticket_lessons_health` 的 `adoption` 字段。

## 3. 测试与版本

- `test/lessons-health.test.js`：10 测——分级口径（重复×2/死链×2/过期×3/健康）、全树快照零写回、缺索引降级、死链口径、过期口径边界、adoption 统计面、`extractAdopted` 契约、`recordAdoption` 幂等、`indexLessons` 接线、行内标记防炸。
- `test/output-schema.test.js`：`ticket_lessons_health` 返回对注册 schema 逐字段校验（0049 先例）；注册表守卫更新为 8 工具（plugin-lifecycle 同步）。
- 版本 3.19.0 → **3.20.0**（minor：新工具 + 新台账面）三锚点：`package.json` / `test/rows.test.js` / `cordis.patch.yml`。**新工具需宿主重启加载**（后端面注册，非浏览器端改动）。
