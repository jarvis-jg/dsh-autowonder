# 架构评估——AutoWonder 插件族 vs《DeepSeek Harness 前沿工程实践》

> 2026-12-26 · lead · 基于 15 讲精读（见 eval/course-notes/06b-*）+ 代码事实核查（inject/import 全量 grep）

## 一、当前依赖全景（三层，实测）

### 第 1 层：Cordis 服务依赖（inject，跨插件唯一合法通道）

| 插件 | inject | 说明 |
|---|---|---|
| `@local/dsh-autowonder`（autowonder-bundle） | `['tools','webServer']` | 可选依赖 `workingDirectory`/`workspaceRegistry` 走 `ctx.get` 探测（讲02 正确姿势） |
| `@local/dsh-ticket-usage` | `['webServer']` | 另靠 config 传 `workspacePath`（讲04：可调参数进 config ✓） |
| `@local/dsh-digital-humans` | `['agentPresets','webServer','tools']` | 用 agentPresets 服务注册数字人 preset（讲14 正确姿势） |
| wps-mcp | 独立 MCP 插件 | 与平台无耦合 |

### 第 2 层：bundle 内模块引用（全部箭头指向 ticket-store——god module）

```
index.js ─┬→ lib/ticket-store.js   （925 行：工单状态/账本/lessons/编号/锁）
          ├→ lib/project-store.js  （~450 行：项目注册表/prepare/预览生命周期）
          ├→ lib/verifier.js       （独立复核）
          ├→ lib/routes.js         （纯函数路由）
          └→ lib/self-reload.js
lib/project-store.js → ticket-store  （withLock/atomicWrite/readTicket/serializeFrontmatter/FM_ORDER）
lib/routes.js        → ticket-store + project-store
lib/verifier.js      → project-store  （previewStart/Stop/probeHealthUntil ← 检查层反向依赖运行层）
lib/verifier.js      内部自带 readTicketLite（与 store 的 readTicket 重复的解析逻辑）
```

### 第 3 层：文件契约（跨插件集成——零代码 import）

- ticket-usage **直接读** `tickets/<id>/TICKET.md` frontmatter + HANDOFF/LOG（fold.js），不 import 任何 autowonder 代码 → 「文件即状态」的松耦合
- 数字人档案（~/.dsh/digital-humans/aw-*）通过 SKILL.md 文字引用工具名 → 接口约定
- 看板/技能引用 CONSTITUTION.md、TICKET.md 路径 → 工作区路径约定

## 二、架构体现是否正确——逐条对照

**正确的（课程原话可直接对上）**：
| 课程守则 | 我们的体现 |
|---|---|
| 唯一入口 `apply(ctx)`、插件=可装卸单元（讲01） | 四个插件各自 apply，热插拔正常 |
| 硬依赖 inject / 可选依赖 ctx.get（讲02） | ws() 探测式取 cwd ✓ |
| 可调参数进 config + schema（讲04） | ticket-usage workspacePath 走 config ✓ |
| 稳定 id 是 HMR 前提（讲04） | cordis.patch.yml 每条带 id；self-reload 走「改配置 fiber.restart」链路 ✓ |
| 模型只见三字段；description 纪律（讲05） | 6 工具 description 带触发词+边界 ✓ |
| output/additionalProperties/execute-render 分离（讲05） | defineTool shim 强制 ✓ |
| preset mount 在 setup、按名字可取（讲14） | digital-humans ✓ |
| 「能改+能看」自进化双原料（开篇词） | effect 可撤销 + 全部动作进 LOG/evidence ✓ |

**欠账的（按课程标准是债，不是错）**：
1. **讲05 seam 三角色没做**：ticket-store 是 god module（状态+锁+账本+lessons+编号规则全在一起），没有 Definition（抽象 Service）→ Provider 拆分。后果：换存储/多机（DR-8）没有现成缝；ticket-usage 只好自己实现第二套 frontmatter 解析（fold.js 与 store 的 readTicket 语义重复——格式漂移时两处要同步改，且没有共享测试锁）。
2. **讲03 事件总线未用**：`onTicketChanged` 是 bundle 内私有监听器数组，不是 `ctx.emit('autowonder/ticket-changed')`。SSE 推送工作正常（等价实现），但其他插件想订阅就得走文件轮询——ticket-usage 正是这么干的。
3. **讲06 流水线关卡是软的**：岗位隔离靠 `callerCapability` 读 header + `delegationHint` 提示，不是 `tools/pre-execute` 硬 deny。
4. **检查层反向依赖运行层**：verifier → project-store 的 previewStart/Stop（preview_gate 要起停预览，功能上必要但层次上倒置；干净做法是 verifier 收 deps 注入——已留 deps 第三参，方向对）。
5. **重复解析**：verifier 自带 readTicketLite 与 store 的 parseFrontmatter 并存。

## 三、为什么代码都在一个插件里（历史 + 机制原因）

1. **历史**：从 5 个工具长起来，Phase 4–12 连续加功能，拆分从未成为瓶颈（单人 owner、单机部署）。
2. **机制事实**：Cordis 的「插件」是**运行时组合单位，不是代码仓库单位**——拆插件意味着把共享状态从 apply 闭包改成 Service（ctx.plugin 服务 + inject），而不是挪目录。当前 store 的 `changeListeners`/锁注册表是闭包私有，拆分前必须先服务化。
3. **client.js 约束**：每个 bundle 一份 client.js 模块加载——看板多页签天然同属一个前端 bundle，跨 bundle 拆前端没有收益。
4. **self-reload 依赖单 bundle 目录**：热重载监听 `lib/` 变更 bump patch；多 bundle 会变成多套 reload 管理（可控但复杂度上升）。

## 四、拆分方案（三选项）

**A. 维持单 bundle，先修内伤（推荐立即做，半天量级）**
1. verifier 去掉对 project-store 的直接 import：previewStart/Stop 经 verify 的 deps 注入（缝合已经留好，纯搬运）。
2. readTicketLite 删除，改用 store 导出的解析（消灭重复语义）。
3. ticket-usage 与 store 的 frontmatter 契约：抽一个共享 `lib/frontmatter.js`（或最小做法：给 store 的序列化加「逐字节回归锁」测试并在 ticket-usage 侧加同格式读测试）——格式漂移会被测试拦住而不是运行时炸。
4. `onTicketChanged` 换成 `ctx.emit` 事件总线（讲03），SSE 与 ticket-usage 都改订阅——这一步把「文件轮询」的第二个消费者解掉。

**B. 单仓多插件（monorepo `packages/`，中期，出现多机/换存储需求时做）**
按课程 seam 正确姿势拆成 Cordis 服务边界：
- `@local/aw-store`：把 TicketStore/ProjectStore 注册为 **Service**（Definition=抽象 Service 类，讲05：interface 注册不了服务），文件状态仍在本机；
- `@local/aw-tools`：6 个工具 + webServer 路由，`inject:['aw-store']`；
- `@local/aw-board`：看板 client；
- `ticket-usage`：改 `inject:['aw-store']`（或保留文件契约作为松耦合参照）。
**B 与 A 的关系：A 是 B 的第 0 期，不是二选一。**
| A 子项 | 在 B 中的归宿 |
|---|---|
| ① verifier 去 project-store 直依赖（deps 注入） | ① 的 deps 参数就是 seam 的雏形——B 里直接升格为 `inject:['aw-store']`，工作 100% 保留 |
| ② 删 readTicketLite 重复解析 | B 要求解析只存在于一处（store 服务内），② 是前置 |
| ③ frontmatter 契约共享锁 | B 里升级为 ticket-usage 改 `inject:['aw-store']` 服务复用；③ 的格式锁定测试在过渡期保护 |
| ④ 事件上 ctx.emit 总线 | B 的跨插件集成就是事件总线（ticket-usage 弃文件轮询改 ctx.on），④ 直接是 B 的一段 |

跳过 A 直上 B = 把这四件事塞进拆包现场一起做，所有依赖同时动—— review 面积最大化，纯亏。先 A 后 B：到做 B 时只剩「搬文件 + 注册 Service + 改 inject 列表」的机械动作。

repo 不动（仍 dsh-autowonder 一个仓），目录分层。收益：服务级替换（换存储=换 Provider 一行配置）、ticket-usage 不再抄格式、多机时 store 换 Provider。

**C. 一插件一仓库（现在不做）**
触发条件（三个同时满足才值得）：出现第二个独立部署环境、外部贡献者需要部分权限、发布节奏分化。当前是单人单机零 CI，拆仓库只增加版本对账成本；monorepo + cordis.yml 版本字段已覆盖全部现实收益。课程也佐证：插件的边界是 **seam（能力契约）**，不是 repo——「换实现只换 Provider 一行配置」，仓库边界课程从未要求。

## 五、结论

- **架构方向正确**：inject/config/id/effect/schema/description/preset 七项全部符合课程守则；文件契约式跨插件集成是「文件即状态」的有意设计，不是事故。
- **最大的一笔债**：store 没有 seam 化（讲05），连带 ticket-usage 重复解析与 DR-8 多机受限——这正是方案 B 要还的。
- **路线**：现在做 A（修反向依赖+重复解析+事件总线），把 B 的触发条件写进 ROADMAP 观察项；C 暂缓并记录判据。

## 六、终态判定：不是「一插件一仓库」，而是「seam 定边界，仓库跟随所有权」

**仓库形态不是架构属性，是治理属性。** 架构的终态是 §四B 的 seam 边界（每个能力一个 Service 契约）；仓库只是源码托管方式，由三个轴决定：

| 判定轴 | 走 monorepo | 走一插件一仓 |
|---|---|---|
| **所有权** | 单 owner / 同一团队 | 外部贡献者需要分仓分权限 |
| **发布节奏** | 随平台一起发（profile install 就是发布） | 插件有自己的市场/版本线，独立被第三方安装 |
| **耦合度** | 插件间靠 Service 契约 + 工作区文件契约，强平台语境 | 插件自身是独立产品（脱离平台仍有价值） |

**我们平台插件的现实**：DSH 插件的分发物是 bundle 目录 / profile install，不是 git 仓库——仓库不承担分发职责，所以「一插件一仓」在这套体系里**几乎没有分发收益**，只有治理收益（上面三轴的右列）。Cordis 系生态（如 koishi）流行一插件一仓，是因为它们的分发走 npm 市场按插件安装——分发模式决定仓库形态，反过来不成立。

**我们的实际终态预测**：
- `aw-store` / `aw-tools` / `aw-board` / `ticket-usage` / `digital-humans` → **同仓 packages/**（平台语境强、profile 分发、单 owner）；
- 已经独立成仓的 `note-helper` / `demo-api` 不是插件而是**产品**——它们脱离平台仍有价值，独立仓库早就发生了，这才是正确的判据在起作用；
- 未来若把插件发布到公开市场给第三方装 → 届时按市场条目拆仓（版本线独立），那是治理事件，不是架构事件。

**一句话原则：先把 seam 切对（B 方案），仓库形态到时候只是搬目录的事——seam 错了，拆多少个仓都救不回来。**


## 七、多机与 Windows（用户需求 2026-12-26：Mac + Windows 两台机器安装并迭代）

**安装机制实测**：四个插件以 symlink 挂在 `~/.dsh/profiles/desktop/node_modules/@local/` → 指向仓库目录（linked 安装，非拷贝）。所以 **git clone 本仓库 ≈ 安装**：`git pull` 即升级，self-reload 自动生效。

**方案判定：B（monorepo），不做 C。** 两台机器的分发 = 各自 clone 仓库 + 建 symlink；一插件一仓会让 N 台机器 × M 个插件的 clone/版本对账翻倍，纯亏。数字人档案快照（`digital-humans/profiles/`）正好充当第二台机器的安装物。

**关键路径（P0 不是 B，是 Windows 兼容）**——审计出的 POSIX 假设：
| # | 位置 | Windows 问题 | 修法 |
|---|---|---|---|
| W1 | previewStart `spawn('sh',['-c',cmd])` | 无 sh | 平台抽象：win32 → `cmd /c` 或要求预览命令本身跨平台（node 脚本） |
| W2 | 杀进程组 `process.kill(-pid)` | POSIX-only | DR-1 收口：win32 → `taskkill /PID x /T /F` |
| W3 | m3 `ps -p x -o lstart=` | 无 ps | win32 → PowerShell `Get-Process` 或降级跳过+warn（stale-pid 检测失败关闭语义要保住） |
| W4 | verifier `run('sh',...)` 跑测试 / residue 的 `pgrep` | 无 sh/pgrep | 同 W1 平台抽象；pgrep → `tasklist` 降级 |
| W5 | 文档/示例的 `/tmp`、Unix 命令 | 误导 | GUIDE 加 Windows 专节 |

**执行顺序**：A（半天，铺 deps seam）→ **Windows 兼容票**（M；W1–W4 集中在 project-store/verifier——正好复用 A 的注入缝；验收需要你在 Windows 机器实测）→ B（拆包搬文件）→ 部署文档（GUIDE §安装：clone→symlink→数字人档案恢复→projects.json 每机配置→SSH key）。
**跨机协作模式**：两台机器各自 clone 仓库做 workspace，各自跑各自工单（tickets/ 天然 gitignored 不跨机），分支 push 到 GitHub 对账——现有 aw/ 工作流直接复用，无需新增同步机制。