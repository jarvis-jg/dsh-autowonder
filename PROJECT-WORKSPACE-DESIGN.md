# 项目化工作空间：设计审视与方案（用户想法 → 漏洞清单 → 工单）

> 2026-12-26 · lead 审视 · 供 WI-2026-0014 使用

## 1. 用户原始想法（照录）

1. 规划一套流程的目录：**每个工单一个工作空间**，git clone 拉取代码，各数字人产出的文件都放在工单文件夹下 → 可并行开发多个任务。
2. **页面配置项目仓库地址 + 生产分支**。
3. 开发基于**生产分支拉出工单开发分支**。
4. 整个流程需要**在一个环境完成整体验证**才能完成；用户自己操作发布真实测试环境（给测试验证）及最终发布生产。AI 只需完成 **dev / 专门预览环境**的闭环。

## 2. 漏洞清单（审视结果，每条：漏洞 → 后果 → 对策）

### V1 并行工单共享一个 checkout（现状最大坑）
- **现状**：`repo` 是一个绝对路径，多张票在同一份工作副本上切分支。
- **后果**：并行开发时 HEAD 互踩；两票的 `npm test` 在同一目录并发跑互相污染；一张票未提交的脏文件会混进另一张票的提交。
- **对策**：**每工单独立 clone**，落在 `tickets/<id>/code/`。工单之间物理隔离，天然支持并行。

### V2 代码与工单产出混放 → 会被 git 误提交
- **后果**：若工单产出（TICKET/HANDOFF/evidence）写进代码仓库目录，会被 dev 误 commit/push。
- **对策**：目录分层——产出在 `tickets/<id>/`，代码在 `tickets/<id>/code/`；`code/` 内只允许岗位代码改动，evidence/ 日志一律写外面。

### V3 "git clone" 私有仓库的凭据问题
- **后果**：配置页存 token = 明文凭据落盘的安全洞；数字人跑 git 命令时凭据还会进命令行日志。
- **对策**：本期**不实现凭据存储**。支持两类源：本地路径（`git clone --local`，hardlink 秒级）与远程 URL（依赖用户本机已配好的 SSH/凭证助手）。配置页校验时给出明确提示。存 token 留给后续工单（需先讨论加密方案）。

### V4 幂等性没定义：重复 prepare / 半途失败 / 分支已存在
- **后果**：clone 到一半断掉留脏目录；同名分支上票残留导致基点错误。
- **对策**：prepare 幂等——`code/` 已存在且是有效 clone 则复用（校验 origin、分支、干净度）；半途失败自动清理重来；分支名确定化为 `aw/<ticket-id>`（工单 ID 全局唯一 → 不冲突），基点 = 生产分支当前 HEAD，记录进 frontmatter `base_commit`。

### V5 生产分支硬编码 main
- **现状**：verifier `artifact_gate`/`tag_points` 写死 `main`。
- **对策**：项目配置 `prodBranch`；verifier 与 release 流程一律从项目配置读，缺省仍为 main（旧票兼容）。

### V6 并行合并顺序 → base 过期（已踩过：parallel 工单合并后旧票 artifact_gate 过期）
- **对策**：verify 新增 `base_fresh` 检查——工单分支的 base_commit 是否仍是生产分支 HEAD；落后则报 warning（fail 不阻塞，但交付报告必须写明"需 rebase"）。

### V7 预览环境端口冲突与僵尸进程
- **后果**：两票同时起 server 抢端口；verify 结束没人停进程 → 残留（residue 检查会一直红）。
- **对策**：端口 per-project 配置（缺省自动选空闲端口）；start 写 `evidence/preview-server.log` + PID 文件；stop 杀进程树；verify 失败路径也要 stop；预览状态工具可查。

### V8 "整体验证通过"必须可机检，否则闭环是口号
- **对策**：项目配置四件套命令 `install / build / test / start / health`（全部可选）。
  **preview_gate = install ✓ + build ✓ + test ✓ + start ✓（端口起得来）+ health ✓（HTTP 200 或命令 exit 0）**，全程证据落盘 `evidence/preview-*.log`（大块内容只进线索）。done 语义 = 预览验证通过。

### V9 非 node / 无 server 项目怎么办
- **对策**：四件套逐项可选，缺省跳过并标 `skipped`（不 fail）。纯文档项目只有 build/test 甚至全部 skipped——也能走完流程。

### V10 平台与用户发布的边界（越权自动化风险）
- **用户已划界**：AI 完成 dev/预览闭环；测试与生产发布用户自己操作。
- **对策**：新模式下 releasing 棒 = 预览验证 + **交付报告**（分支、base..head、改动清单、预览 URL、健康证据、用户接管步骤）。**平台不自动 merge 到生产分支、不打 tag**；旧"合并+打 tag"模式保留为可选（需要用户在工单里显式要求）。

### V11 旧工单/旧数据兼容
- **对策**：frontmatter `project` 字段可选；无 project 的票行为完全不变（repo 直填、branch `wi/<id>`）。不迁移历史票。

### V12 projects.json 的写入口安全
- **对策**：HTTP 一律 owner-only（现有 `/autowonder` 前缀已校验）；保存时校验——仓库路径必须存在且是 git 仓库、生产分支必须存在；非法值 400。

### V13 verifier `tests_green` 依赖"HEAD 在分支上"（共享 checkout 时代的产物）
- **对策**：有 `code/` 的票，测试在 `tickets/<id>/code/` 里跑（独立 checkout 天然在分支上）；无 `code/` 的旧票走原路径。

### V14 大仓库 clone 慢 / 超时
- **对策**：本地源用 `--local`（hardlink）；远程 clone 给 180s 超时与明确报错（含 stderr 尾部）。

### V15 dev 岗写代码的目标路径变化
- **对策**：工单 body 与 handoff 里明确 `code_root`；技能补一条常见坑（别把代码写进 repo 原路径，写进本票 `code/`）。

### V16 预览日志证据落盘位置
- **对策**：`evidence/preview-server.log`、`evidence/preview-gate.json`（与 verify-<sha>.log 同目录，看板详情可列）。

## 3. 最终方案

### 3.1 目录布局（流程目录规划）

```
<workspace>/                          # 例：/Volumes/.../dsh-workspace
  projects.json                       # 项目注册表（新增）
  tickets/
    WI-2026-0014/
      TICKET.md  HANDOFF.md  LOG.md   # 数字人产出（不变）
      evidence/                       # 证据（新增 preview-*.log / preview-gate.json）
      code/                           # ★ 本票专属 git clone（新增）
```

### 3.2 projects.json（项目注册表）

```json
[{
  "id": "autowonder",
  "name": "AutoWonder 平台",
  "repo": "/Volumes/.../dsh-workspace",     // 本地路径或 https/ssh URL
  "prodBranch": "main",
  "preview": {
    "port": 0,          // 0 = 自动选空闲
    "install": "", "build": "", "test": "npm test",
    "start": "", "health": ""   // health 为 URL 或 shell 命令
  }
}]
```

### 3.3 后端

- `lib/project-store.js`（新）：listProjects/saveProject/deleteProject/validateProject/readProject；
  `prepareWorkspace(ws, id, {project})`：幂等 clone → `aw/<id>` 分支（基点=prodBranch HEAD）→ 返回 `{codeRoot, branch, baseCommit}`；
  `previewStart/previewStop/previewStatus`：端口分配、PID 文件、日志、健康轮询（readyTimeout 缺省 30s）。
- `lib/verifier.js`：新检查 `preview_gate`（读项目 preview 配置执行四件套）与 `base_fresh`；`main` → 项目 prodBranch。
- `lib/ticket-store.js`：initTicket 支持 `project` 字段与 `aw/<id>` 分支缺省；transition/handoff 不变。
- 工具 `ticket_workspace`：`actions = prepare | start | stop | status`（数字人闭环用）。
- HTTP（owner-only，沿用 /autowonder 前缀）：
  `GET/POST/DELETE /autowonder/projects[/id]`、`POST /autowonder/preview`（start/stop）、`GET /autowonder/preview`、`POST /autowonder/workspace`（prepare）。

### 3.4 前端（看板）

- 第三个页签「项目」：项目列表 + 新建/编辑表单（名称、仓库、生产分支、预览四件套）+ 「校验」按钮。
- 新建工单：`仓库绝对路径` 输入框升级为「项目下拉（自动带出 repo/prodBranch）+ 手动路径仍可用」。
- 卡片/详情：显示 project、`aw/<id>` 分支、预览状态与 URL、preview_gate 结果。

### 3.5 验证闭环（AI 的终点线）

```
开票（选项目）→ prepare（clone + aw/<id> 分支）
  → dev 在 code/ 实现 + commit → reviewer → qa（在 code/ 复跑测试）
  → release：preview start → install/build/test/health 全绿 → preview_gate
  → 交付报告（分支、base..head、改动、预览 URL、接管步骤）→ done
用户接管：看预览 → 合并/发布测试 → 测试验证 → 发布生产（平台不越界）
```

## 4. 工单拆解（WI-2026-0014，standard / L）

验收标准（进入 TICKET.md，逐条可核）：
1. `projects.json` CRUD + 校验（假仓库/假分支返回 400）。
2. prepare：本地 repo 幂等 clone 到 `tickets/<id>/code/`，分支 `aw/<id>` 基于 prodBranch HEAD；frontmatter 记录 project/base_commit；重复 prepare 复用不重建。
3. preview start/stop/status：起停真实进程（fixture：node -e http server），健康检查通过，stop 后无残留进程；日志与 PID 落 evidence/。
4. verify 新增 preview_gate / base_fresh；无 project 旧票全部检查行为不变（回归 26 个既有测试）。
5. 看板「项目」页签可增删改查并校验；新建工单可选项目；卡片/详情显示 project/分支/预览。
6. E2E：临时建一个含 http server 的 fixture 仓库 → 注册项目 → 开票 → prepare → 伪造提交 → preview_gate 通过 → 交付报告生成。
7. `npm test` 全绿（含新增单测）。

不做清单：凭据/token 存储（V3）；自动 merge 生产分支与打 tag（V10）；多机部署；工单模板迁移。

## 5. 基建（工单前置）

dsh-workspace 本身不是 git 仓库 → `git init` + `.gitignore`（tickets/、playground/、outputs/、node_modules、*.log 等）+ 首个 commit。平台自身注册为第一个项目（dogfooding），WI-2026-0014 自己就跑在新流程上。
