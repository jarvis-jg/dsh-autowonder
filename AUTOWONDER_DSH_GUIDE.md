# DSH 版 AutoWonder — 使用指南（Phase 3）

> 一句话：**工单为入口，数字人小队按确定性流水线交付**。你只需要提交工单；调度员驱动产品 → 开发 → 评审 → 测试 → 发布，每步凭证据推进，全自动到上线（有部署目标就部署，没有就止于合并打 tag）。

> 已验证：`fullchain`（WI-2026-0001，S，≈20 min）、`solo`（WI-2026-0002，S，≈15 min）、`standard`（WI-2026-0003，M，≈41 min）三种模式各跑通一次，全部零返工。

## 1. 你有什么

### 团队（数字人工作台可见，均可单独对话）

| 数字人 | 预设 ID | 职责 | 专属技能 |
|---|---|---|---|
| IT-交付调度员 | `dh-aw-dispatcher` | **唯一入口**；状态机、派工、证据校验、打回/阻塞 | `sdlc-pipeline` |
| IT-产品经理 | `dh-aw-pm` | 需求澄清、PRD、验收标准；AI 工单加 §10「AI 能力与评估」；按需 `evidence/prototype.html`（可体验样张）/ `evidence/evals.md` | `requirement-clarification`、`prototype-and-evals` |
| IT-技术架构师 | `dh-aw-architect` | 技术方案与架构设计、ADR 起草（design+plan 棒归属，治理角色不写实现） | `tech-design-planning` |
| IT-前端工程师 | `dh-frontend-dev` | 插件前端文件面：原生 h() 渲染、CSS 字符串、locale、页面交互与视觉；跨面票按契约消费 | `frontend-contract-dev` |
| IT-后端工程师 | `dh-backend-dev` | 插件服务端文件面：index.js、lib/*、patch manifest、package.json、服务端测试；跨面票缺省主岗兼改前端面 | `backend-contract-dev` |
| 开发工程师（全栈，已退役 WI-2026-0070，仅档案留存） | `dh-aw-dev` | 技术设计、计划、TDD 实现、返工 | `tech-design-planning` / `tdd-implementation` / `systematic-debugging` |
| IT-代码评审员 | `dh-aw-reviewer` | 独立审查、问题分级编号、复审核销 | `code-review` |
| IT-测试工程师 | `dh-aw-qa` | 用例矩阵、验收测试、回归 | `acceptance-testing` |
| IT-发布工程师 | `dh-aw-release` | 分支收尾、tag、部署/冒烟/回滚 | `release-finish` |
| IT-UI设计师 | `dh-ui-designer` | prototype 棒高保真 HTML 原型（standard-ui 线） | `prototype-design` |

调度员的 `subagent` 工具已开放 `agent_preset`（允许列表 = 上面岗位，由模式 roles 池映射 `dh-<id>`；开发双岗接线后含 `dh-frontend-dev` / `dh-backend-dev`），派工时子代理以对应岗位的人设与技能工作。

**口腔科管理模式阵容（ADR-0005，与 IT 交付并行）**：`口腔科管理-调度员`（`dh-clinic-dispatcher`）= 模式会话**入口人格**（纯流程：接需求/开票/派工/催办，不做业务判断）；`口腔科管理-老总`（`dh-dental-director`）= 业务判断（拆解/评审/签发），可直呼兜底；`口腔科管理-门诊运营主管`（`dh-head-nurse`）= 执行初稿（排班/培训/院感/台账/分析/营销/汇报 PPT）。直接对话：模式需求找「口腔科管理-调度员」发起；找老总直呼走 `dh-dental-director`（DR-8 入口说明，ADR-0005 T4）。

### 协议文件（工作区根目录，所有数字人自动加载）

- `IT_TEAM_CHARTER.md` — 团队公约：工单模型、目录协议、交接规范、质量底线、版本策略、自动化边界
- `squads/README.md` — 小队模式与岗位序列
- `tickets/_template/` — 工单模板（TICKET / HANDOFF / LOG）
- `tickets/WI-2026-0001/`、`WI-2026-0002/`、`WI-2026-0003/` — 三张已完成的示例工单，evidence 可作参考
- `playground/demo-api/` — 示例仓库（main @ v0.3.0，带 `CLAUDE.md` 项目硬约束）

### 插件改动（`digital-humans/`）

新增 `delegationTargets` 字段：数字人编辑页「可派工的团队成员 ID」→ 映射为 `subagent` 的 `allowedAgentPresets`。

## 2. 怎么用

### 提交一张工单

**必须从「IT-交付调度员」数字人会话发起。** 在数字人工作台点「IT-交付调度员」→ 发起对话，输入：

```
新建工单：<把需求说清楚，一两段即可>，模式 standard，仓库 /abs/path/to/repo
```

或者对它说 `处理工单 tickets/WI-xxxx`。

**为什么必须**：DSH 的 delegation depth 从会话根算起。数字人会话是 depth 0，调度员派岗位是 depth 1，岗位各司其职。如果从普通会话 / root 派一个"调度员"子代理，它就是 depth 1，**无法再派岗位子代理**，只能"代执行"——职责分离被削弱，岗位技能形同虚设（WI-2026-0004 就是这样跑的，lessons P-1 记录了这一点）。普通会话也没有 `agent_preset`，子代理不会以岗位人设工作。

**新开会话**才会看到最新的工具与技能（工具注册和技能改动在会话创建时快照）。

### 工单 frontmatter 里你需要决定的

| 字段 | 说明 |
|---|---|
| `squad` | `solo` / `dev-review` / `standard` / `fullchain` / `quickfix`（yaml）/ `greenfield`（yaml，从零项目）；自定义放 `squads/<name>.yaml` |
| `size` | 调度员判断。S：≤2 个代码文件且 ≤50 行；M：50–300 行；L：更大或跨模块 |
| `repo` | 目标代码仓库绝对路径（必须是 git 仓库，工作区干净） |
| `deploy_target` | **留空 = 不部署**，止于合并到主分支 + 打 tag |
| `branch` | 默认 `wi/<id>`，一工单一分支 |

> **Windows 第二台机器**：Mac 之外再装一台 Windows 机器的安装步骤、与 Mac 的已知差异、两机协作方式，见 **§10**（WI-2026-0019 起平台代码已做 Windows 兼容）。

### 项目化工作空间（WI-2026-0014）

对同一个代码仓库反复开票时，先用「项目」把仓库与预览命令登记一次，之后每张工单获得**独立工作副本**，互不踩踏：

1. **注册项目**：看板「项目」页签 → 新建项目：仓库路径（本地绝对路径或远程 URL）、生产分支（默认 `main`）、预览四件套命令（install / build / test / start / health，空 = 跳过）。点「校验」只验证不落盘。`start` 从环境变量 `AW_PORT` / `PORT` 读端口（0 = 自动分配空闲端口）；`health` 填 `http://127.0.0.1:{port}/health` 这样的 URL 或任意 exit 0 即就绪的命令。
   - **端口栏严格校验（n2）**：留空 = 自动（按 0 提交）；其余必须是 0–65535 的整数字符串——非法输入红字提示且「校验 / 创建」按钮禁用，前端不静默纠正（与后端 `ERR_BAD_PREVIEW_CONFIG` 的严格语义一致）。
   - **四件套示例（Node 项目）**：`install` = `npm ci` · `build` = `npm run build` · `test` = `node --test` · `start` = `node server.js`。`test` 写裸 `node --test`（默认测试发现）；**不要在其后跟目录/路径参数**——node v24 会把该路径按文件入口解析而启动失败（qa-report n4 附注）。
2. **开票选项目**：新建工单时从项目下拉选择，repo 自动带出（仍可手改）；frontmatter 记 `project`，分支默认 `aw/<id>`。
3. **prepare**：对调度员说（或工具直调）`ticket_workspace`（action=prepare）→ 幂等 clone 到 `tickets/<id>/code/`，分支 `aw/<id>` 基于生产分支 HEAD，frontmatter 记 `project` / `base_commit` / `code_root`。重复 prepare 返回 `reused:true` 且不碰未提交改动；无效的 code/ 需 `force:true` 才重建（防误删）。本地 clone 遇源/目标不同卷（EXDEV，硬链接失败）时自动回退普通 clone 重试一次，结果带 `crossVolumeFallback:true` 并有日志。
   - **产出活性字段（WI-2026-0020）**：看板每行的 `lastActivity`（Unix 秒）= `evidence/` 最新文件 mtime 与本票 `code/` HEAD 提交时间取 max（无 `code/` 只看 evidence，两处都读不到为 `null`）；`activityStale` = 进行中步骤的产出距今超过 expectedMinutes 的 2 倍，与墙钟 `stale` 并列、互不替代——巡检与派工前先看这两个字段判「产出停滞」，再决定是否重派。
4. **实现与验证**：岗位改动一律发生在 `tickets/<id>/code/` 内（V15 纪律）。verify 在 `releasing` 步自动跑 `base_fresh`（基点落后生产分支 → warning）与 `preview_gate`（四件套逐项全绿才过）。**stop 前置条件 `!reused`**：verify 自己 start 的预览无论成败 finally 必停；实例已在运行（用户/看板先起的，`reused:true`）时 gate 独立探测健康（URL fetch 2xx / 命令 exit 0，不依赖 start 返回的 `healthy` 字段）且**不 stop**——预览是用户资产。**探测 deadline 语义（WI-2026-0014 方案 b 后）**：`readyTimeout` 缺省或 0 → gate 按缺省 30s 独立探测（不再理解为「0 = 跳过探测」）；显式 >0 → 以 `min(值, 180s)` 为上界钳制。证据落 `evidence/preview-gate.json`（`stop` 字段记录该语义）与 `preview-*.log`。
5. **发布边界**：平台不自动 merge 生产分支、不打 tag；releasing 棒的语义 = 预览验证 + 交付报告（分支、base..head、预览 URL、日志指针），合并由你接管。
6. **远程仓库（2026-12-26 起）**：平台仓库 remote `origin` = `git@github.com:jarvis-jg/dsh-autowonder.git`（标准 SHA-1 格式——GitHub 的 SHA-256 仓库与本平台不兼容，push 会报 `the receiving end does not support this repository's hash algorithm`）。release 棒在交付报告产出后**把 `aw/<id>` 分支 push 到 origin**（每张工单的代码最终都进远程仓库）。**顺序注意**：工单分支只存在于工单副本（`tickets/<id>/code`），先 `git fetch tickets/<id>/code aw/<id>:aw/<id>` 取回主仓再 push——直接 push 会报 `src refspec ... does not match any`（WI-2026-0017 实测）；`main` 的 merge 与 push 由 lead 按用户授权执行。

无 `project` 字段的旧工单一切行为不变（回归测试锁定序列化逐字节一致）。

### 工单目录谁写什么

| 文件 | 谁写 | 通过什么 |
|---|---|---|
| `TICKET.md` frontmatter / `LOG.md` | 调度员 | `ticket_transition` |
| `HANDOFF.md` / `registry.json` | 调度员 | `ticket_handoff` |
| `evidence/*.md` | 岗位 | 岗位自己写 |

岗位任务包里明令禁止改前两类文件。

### 看进度与操作（左侧导航「工单看板」）

- 看板聚合所有 workspace 的工单，5 秒自动刷新；可按状态筛选。
- **「在调度员会话中打开」**（卡片抽屉右上角）：以「IT-交付调度员」预设新开会话并自动填入 `处理工单 tickets/WI-xxx`——这是保证岗位隔离的正确入口（depth 0 → 岗位 depth 1）。
- **「新建工单」**（右上角）：表单填标题 / 模式 / 规模 / 仓库 / 正文 → 创建。返回 `warnings`（如标题与"不包含"矛盾）和 `lessonHints`（相关历史经验），有 warning 先改工单再派。
- **假设闭环**：抽屉里每个 open 的 A-n 有「接受 / 推翻」；推翻时填"新工单标题"会自动开一张后续工单（继承 squad / repo，正文引用原假设）。
- 也可对调度员说 `查看 tickets/ 下所有工单的状态`（走 `ticket_board`）。

## 3. 流程

```
intake → [pm] clarifying → [dev] design+plan → [dev] implement
       → [reviewer] reviewing ──PASS──▶ [qa] testing ──PASS──▶ [release] releasing → done
              │ REJECT（≤3 轮）                    │ FAIL
              ▼                                   ▼
           implement（返工，按 R-n 编号核销）  ◀───┘
任何步骤 BLOCKED → status: blocked, assignee: human
```

每步的产物是工单目录下的固定文件。调度员**只认文件**，并且会独立复核：head_commit 一致性、RED 提交用 worktree 复跑、tag 用 `^{commit}` 核对、交接项编号闭环、evidence 篇幅上限。

## 4. 自动化边界

- 自动推进到 `releasing`；`deploy_target` 非空则部署 + 冒烟，失败回滚并标 `blocked`。
- **强制人工门**：不可逆风险（删库、覆盖生产数据、删受保护分支、**push 到远端**、对外不可撤回发布）→ 立即停止，`assignee: human`。
- 返工上限：评审 3 轮、测试 3 轮，超过 → `blocked`。
- 想加"合并前确认"：改 `IT_TEAM_CHARTER.md` §6 + `sdlc-pipeline` 的 `releasing` 通过条件。

## 5. 定制

| 想做什么 | 怎么做 |
|---|---|
| 换岗位人设/口径 | 数字人工作台编辑 persona / guardrails |
| 改某步做法 | 编辑该岗位的技能 |
| 增减流程步骤 | 改 `sdlc-pipeline` 步骤表 + `squads/README.md` |
| 新增岗位 | 新建 `aw-<role>`（关闭委派）→ 加入调度员「可派工的团队成员」→ 在小队文件登记 |
| 换模型 | 派工时 `subagent` 支持 `provider/model/reasoning_effort` |
| 多仓库 | 每张工单的 `repo` 独立，无需改配置 |
| 多工单并行同一仓库 | 注册项目后开票选项目，每票独立 `tickets/<id>/code/` 工作副本 + `aw/<id>` 分支 |

## 6. 已知限制

1. **流程靠调度员按技能执行**，不是平台级状态机。但记录、编号登记、独立复核（`ticket_*`）已是确定性代码，调度员只做判断。
2. **delegation depth 是硬限制**：岗位之间不能直接对话，全部经调度员中转；调度员必须从数字人会话发起（见 §2）。
3. **权限是会话级**：所有数字人共享同一沙箱；生产凭据不要放在数字人可读处。
4. **目标仓库需有可运行的测试命令**；没有测试的仓库 QA 会把所有 AC 走手工验证。
5. ~~改了 lib/ 要手动触发 HMR~~ **已修（Phase 3 B，已实测）**：bundle 自监听 `lib/` 与 `index.js`，变化 2.6s 后在 **profile 的** `cordis.patch.yml` 追加 `# autowonder self-reload <时间戳>` → HMR 重组 → 旧实例 dispose → 新实例 import 新代码（实测全程 ≈5s）。注意两个坑：(a) 必须是 profile patch 而非 bundle 自己的 patch——HMR 只监听前者；(b) Host 进程没有 `DSH_PROFILE_DIR` 环境变量（只有 shell 调用有），要从 `ctx.get('profileContext').dir` 取。诊断日志在 `$TMPDIR/autowonder-selfreload.log`；关掉设 `AUTOWONDER_NO_SELF_RELOAD=1`。**注意只监听 Host 侧**（`lib/`、`index.js`）；改 `client.js`（浏览器端）需要 ⌘R 刷新页面。
6. **`plugin_manager install_bundle` 可能报 `HMR transactions cannot be nested`**（DSH 并发 bug）：pnpm 安装会完成，但 `bundles` 列表可能没写入 profile 的 `package.json`，需手动补一行再触发重组。

## 7. 上真实仓库的建议

1. 先挑 **`standard` 模式、S 或 M 规模**的需求试水；不要一上来就 L。
2. 目标仓库 `main` 工作区先提交干净，有版本清单（`package.json` 等）最好——dev 会自动升版本，release 的 tag 跟随清单。
3. 仓库若有自己的 `CLAUDE.md` / `AGENTS.md`（项目级约束），岗位会通过 `instructionFiles` 自动加载；若项目有硬约束（如 geek-scripts 的"熔断即停"），在工单正文里再强调一遍。
4. 第一张工单跑完看 `lessons.md`——岗位会自己发现协议漏洞并提出改进，这是这个系统最值钱的产出。

## 8. 经验沉淀

每张工单收尾写 `evidence/lessons.md`（`- **K-n …**` / `- **P-n …**`），`ticket_transition` 到 done 时自动折进 `tickets/_lessons/index.md`；新建工单时 `ticket_init` 按 squad / type / repo 匹配历史 K/P 作为 `lessonHints` 返回，调度员 intake 时注入任务包。目前索引里已有 5 张工单 49 条经验。

## 9. 参考与致谢

- AutoWonder（阿里云开源）：工单/小队/SDLC/门禁/交接的设计蓝本 — [github.com/aliyun/alibabacloud-autowonder](https://github.com/aliyun/alibabacloud-autowonder)
- superpowers（obra）：brainstorming / writing-plans / TDD / code-review / debugging / finishing-a-branch 被拆解吸收到各岗位技能 — [github.com/obra/superpowers](https://github.com/obra/superpowers)

## 10. Windows 第二台机器：安装、已知差异、两机协作（WI-2026-0019）

Mac 是第一台机器；Windows 照本节从零装到可用。平台代码已把「起预览、杀进程树、查进程启动时间、残留检查」这类平台差异集中到一处抽象（`lib/platform.js`）：在 Windows 上自动走 Windows 分支，Mac（posix）行为一字不变。

### 10.1 安装（从零到可用）

1. **装基础**：Node LTS（建议 22+，本仓实测 v24）、Git for Windows；SSH key（`ssh-keygen -t ed25519` → 公钥加到 GitHub → `ssh -T git@github.com` 通了才算），否则 fetch/push 远程用不了。
2. **clone 仓库 ≈ 安装**：`git clone git@github.com:jarvis-jg/dsh-autowonder.git` 到本地目录（下称 `<repo>`），之后 `git pull` 即升级。
3. **插件挂载用目录 junction（不要用 symlink）**：Windows 建 symlink 需要管理员权限或开发者模式；目录 junction `mklink /J` 普通权限就能建。在普通 cmd 里（目录不存在先 `mkdir`）：
   ```bat
   mklink /J "%USERPROFILE%\.dsh\profiles\desktop\node_modules\@local\dsh-autowonder" "<repo>\autowonder-bundle"
   mklink /J "%USERPROFILE%\.dsh\profiles\desktop\node_modules\@local\dsh-digital-humans" "<repo>\digital-humans"
   ```
   （profile 目录名以你实际安装的 DSH profile 为准；WPS MCP、IM 助理等外部插件按各自说明装。）
4. **数字人档案恢复**：岗位档案快照就在仓库里（`digital-humans/profiles/aw-*/`，人设 + 技能全套）——clone 即得；在数字人工作台里核对/恢复五个 `aw-*` 岗位预设（名称、人设、技能引用与本仓一致即可开工）。
5. **projects.json 每机配置**：项目登记（`projects.json`）已被 gitignore——repo 路径是各机本地路径，不能跨机共享。Windows 机器要在看板「项目」页**重新注册**项目：仓库路径填本机路径，预览四件套命令按 10.2 的写法填。

### 10.2 与 Mac 的已知差异

- **命令由谁执行**：预览 install/build/test/start/health 与 verify 跑测试，Mac 由 `sh -c` 执行，Windows 由 `cmd /c` 执行。**预览命令优先写成 node 脚本**（`node server.js` 两边通吃）；shell 专属语法（`VAR=x cmd`、`&` 后台、`||` 兜底链）在 cmd 里语义不同，不要依赖。
- **杀预览进程树**：Mac 先 SIGTERM 再组杀、最后 SIGKILL（约 2 秒宽限）；Windows 直接 `taskkill /PID <pid> /T /F` 整树强杀，无宽限——这是两平台行为差异最大的点。
- **陈旧 PID 检测（m3）**：Mac 用 `ps lstart`；Windows 用 PowerShell `Get-Process .StartTime`。若 PowerShell 不可用，平台会**弃权**：不做比对，并在返回的 detail 写明「检测不可用」——弃权 ≠ 检测通过，不会假装查过。看到该提示时，stop 前建议人工 `tasklist /FI "PID eq <pid>"` 核对一下再动手。
- **残留（residue）检查**：进程检查用的 `pgrep` 是 Mac/Linux 命令，Windows 上**暂缺**——该项降级为警告（不挡 verify），detail 写明 skip；worktree 与临时目录检查照常生效。
- **写盘**：Windows 上目标文件偶尔被杀毒扫描/编辑器短暂占用，rename 会报 EPERM/EACCES；写盘函数已加自动重试（3 次 × 50ms），仍失败改走复制兜底——对上层无感。

### 10.3 两机协作

- 各机各自 clone（`tickets/`、`projects.json` 都不入库），各自开票；**同一张工单只在其中一台机器上做**，避免对账纠纷。
- 工单分支 `aw/<id>` 只存在于工单副本 `tickets/<id>/code`；push 前先 `git fetch tickets/<id>/code aw/<id>:aw/<id>` 取回主仓再 push（与 §2 的项目化工作空间同款顺序，直接 push 会报 `src refspec ... does not match any`）。
- 对账方式 = 工单分支 push 到 origin + 工单看板；另一台机器 `git pull` 主仓即能看到全部工单分支。
