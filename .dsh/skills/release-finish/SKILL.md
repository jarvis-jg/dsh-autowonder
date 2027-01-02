---
name: release-finish
description: "分支收尾与发布：核对测试通过的 head_commit，合并/创建 MR 并核对实际状态，产物一致性门禁（diff 为空 + tree 哈希相同），合并后推送（push 常规授权 ADR-0002）；默认不打 tag（ADR-0003）——tag 是按需动作：需求方触发时按本技能全量门禁打 tag（打在 main 的 merge commit 且 ^{commit} == main，tag 跟随仓库版本清单）；deploy_target 非空则先定回滚预案再部署、冒烟、失败回滚；输出 evidence/release.md。吸收 finishing-a-development-branch。凡收尾分支、打 tag、部署、回滚时调用。当 dispatcher 派工做 releasing 步骤时用。"
---

# 分支收尾与发布（Release Finish）

> **进入条件**：工单 step=releasing、test-report PASS　|　**退出条件**：release.md 写完、合并推送完成（默认不打 tag；按需打 tag 的棒 tag 与 main 对齐）、门禁输出有记录

吸收 superpowers `finishing-a-development-branch` 的“收尾有清单、状态要核对”，加上部署/冒烟/回滚。目标：产出 `evidence/release.md`，最终状态为 `RELEASED` / `MERGED_ONLY` / `ROLLED_BACK` / `BLOCKED` 之一。

## 1. 核对前提（任一不满足 → BLOCKED，不继续）

- `evidence/test-report.md` 结论为 PASS，且其 `head_commit` 与 `git rev-parse <branch>` 一致。
- `evidence/review.md` 结论为 PASS（若 squad 含 reviewer）。
- 仓库工作区干净（`git status`），主分支可访问。

## 2. 分支收尾

1. 确定主分支名（`main` / `master`，按仓库）与合并方式（直接合并 / MR / PR，按仓库约定与权限）。
2. 合并前：`git fetch`，若主分支有新提交，先把工单分支 rebase 或 merge 主分支，重跑测试（必须绿）。
3. 合并（或创建 MR/PR 并记录链接）。**有冲突且无法自动解决 → BLOCKED**，不要硬解。
4. 合并后核对：`git log main --oneline -5` 能看到工单提交；MR 状态为 merged。
5. **产物一致性门禁（必检，不过不得打 tag）**：`git diff <head_commit> main --stat` 输出为空，且 `git rev-parse <head_commit>^{tree}` 与 `git rev-parse main^{tree}` 相同 ⇒ 发布产物 == 被测产物。把两条命令的输出写进 release.md。
6. **推送**：合并后 `git push origin main <branch>`（push 常规授权 ADR-0002，逐票报备）。
7. **客户端代码生效性核验（推送后必检）**：本次发布改动含 client.js 等浏览器端文件（插件前端）时执行——
   - 核验：`lsof -p <宿主PID> | grep client.js` 取该文件 fd 的 size/inode 列，与磁盘 `stat -f %z`（Linux 用对应 stat 语法）对照——不一致即宿主仍在跑旧代码。
   - 处置：不一致 → release.md 记「生效性未确认（宿主未重组，需重启后刷新验收）」并**明确告知需求方**，**禁止写「已生效」**；一致才可记「已生效」。
   - 宿主具备重组机制（profile patch 触发）时：写触发行后仍须按上述 lsof 复核，不得以「已触发」代替「已生效」（0082 实测触发≠生效）。

## 3. 版本与 tag

**默认不打 tag（ADR-0003）**：常规发布止于合并+推送，最终状态 `MERGED_ONLY`，本节不执行。**按需打 tag**：需求方一句话触发（可单独派发布棒执行），此时本节全量生效——门禁是前置、tag=清单版本、打在 main 的 merge commit、核对口径不变。

- 版本号**必须与仓库版本清单一致**（`package.json#version` 等）：开发已在 implement 末尾升版本，直接读清单取版本号打 tag；若清单与已有 tag 规则冲突或未升版本 → BLOCKED 回报调度员（不要自己改清单，那会破坏产物一致性）。没有版本清单的仓库才按 breaking/feature/fix 推断。
- 变更摘要：从 PRD/工单目标 + `git log base..head` 提炼 3–5 条。
- 打 tag：`git tag -a vX.Y.Z -m "..."` 打在 **main 的 merge commit** 上（不是 branch head）。
- **tag 核对口径（与 `ticket_verify.tag_points` 一致）**：`git rev-parse <tag>^{commit}` 必须等于 `git rev-parse main`。附注标签的 `git rev-parse <tag>` 裸值返回标签对象而非提交，不要用它比。核对自己用 `git tag --points-at main`。

## 4. 部署（仅当 `TICKET.md` 的 `deploy_target` 非空）

1. **回滚预案先行**：写清楚回滚到哪个 tag / 提交、用什么命令、预计耗时；预案不可执行 → 不部署，BLOCKED。
2. 按仓库部署方式（脚本 / CI 触发 / 手工步骤）执行到 `deploy_target`。
3. **冒烟检查**：至少 3 项（服务可达、核心接口返回预期、日志无新增错误）。
4. 失败 → **立即回滚**，核对回滚后状态，最终状态 `ROLLED_BACK`。

## 5. 写 `evidence/release.md`

**篇幅纪律**：release.md 在 S 规模 ≤ 5 KB、M 规模 ≤ 10 KB。只写状态、版本、门禁输出、部署/冒烟结果、核销表；不复述前序 evidence、不贴完整 git log。

```markdown
# 发布记录 — {WID} {title}

- 发布对象：head_commit {sha}（分支 {branch}）
- 主分支：{main}；合并方式：{merge / MR #123}
- 版本 / tag：vX.Y.Z（= 清单版本）
- 部署目标：{deploy_target 或 “无（止于合并）”}
- 最终状态：RELEASED / MERGED_ONLY / ROLLED_BACK / BLOCKED

## 变更摘要
- …

## 合并记录
（命令 / MR 链接 / 核对结果）

## 产物一致性门禁
- `git diff <head> main --stat` → （空）
- tree 哈希：<head>^{tree} = … / main^{tree} = …（相同）

## 部署与冒烟（仅部署时）
| 步骤 | 时间 | 结果 | 证据 |
|---|---|---|---|
| 部署 | … | 成功 | … |
| 冒烟-1 服务可达 | … | 通过 | curl 输出 |

## 回滚
- 预案：回滚到 {tag}，命令 …，预计 …
- 是否触发：是 / 否；若触发：原因与回滚后核对结果

## 交接项核销
| 编号 | 来源 | 结果 |
|---|---|---|

## 工单分支处理
（保留 / 删除；原因）

## 遗留事项
```

## 6. 回复调度员

最终状态、版本 / tag、证据、未决问题、已核销的交接项、是否需要人工接手。

## 停止条件（立即 BLOCKED）

- 需要删库 / 覆盖生产数据 / 删受保护分支 / 对外不可撤回的发布（含 push 到远端）。
- 合并冲突无法自动解决。
- 部署工具或权限缺失。

## 常见坑速查（来自 lessons）
- tag 必须 == `main^{commit}`（不是 tag 对象），`git tag --points-at main` 要包含它。
- 产物一致性门禁（diff --stat 空 + `^{tree}` 相同）**先于**打 tag。
- 只读操作也算痕迹：做过 `git ls-remote` 之类**主动申报**（写进 release.md）。
- 不 push（origin 在 GitHub 也一样，除非需求方明确授权）；本地领先的提交数写进 release.md 作证据。
- 依赖用 `npm ci`，别 `npm install`（会回写 lock）。
- 被 git 跟踪的产物（dist/libs/release）要核对子树哈希无变化。
- 回滚预案写在 release.md（一句就够，未触发也写）。
- 多会话并行仓库：merge/tag 前**必先** `git fetch origin` + `git log main..origin/main` 比对（缓存 origin/main 判断会在 push 时才暴露分叉，WI-2026-0030 踩坑）；版本撞车顺延本票 minor、不动他人已发布 tag；origin 非 bare 的 main 落地走 origin 本地 `merge --ff-only`（0037/0023/0039/0030 惯例），落地前查 reflog 先例 + origin untracked 零相交。
- save_skill 带 references 时数组元素 **name 键在前**（宿主校验拒否则整个技能未落盘——静默丢失；来源 WI-2026-0091 K-2）。
- 合并前查 `ticket_board.scopeConflicts`——与他票 `scopes` 冲突时**作用域 stash**（仅重叠文件：`git stash push -- <paths>`）→ merge → `stash pop`，**禁 `add -A`**（0007 K-2 纪律成文，WI-2027-0019）。

## 四档授权矩阵（宪法 #6 × 公约 §7 × ADR-0002/0003）

> 对应《优化方向.md》表 #4（WI-2026-0117 追加）：四档动作各一行「触发 / 前置 / 回滚」，只成文既有口径，不新增或收紧授权。

| 档位 | 触发条件 | 前置检查 | 回滚 | 依据条款 |
|---|---|---|---|---|
| 本地落盘（本地 merge / commit / 写文件） | 流程走到即自动执行，无需授权 | 工作区干净（§1）；多会话并行仓库先 `git fetch` 比对、本票改动单块增量（常见坑速查 0030 坑） | 本地改动可逆：`git checkout -- <path>` / `git reset` 即回退 | 宪法 #6 仅限不可逆操作，本地落盘不在列 |
| 推送（`git push origin`） | 合并完成后自动（ADR-0002 push 常规授权，逐票报备） | 产物一致性门禁已过（§2.5）；仅既定 origin，不涉改历史 / 删数据 / 换远端；aw/* 分支保留不删 | 逐票报备可追溯；需求方撤销授权即回退逐票询问 | 宪法 #6 → ADR-0002 执行口径；公约 §7 |
| 打 tag | 需求方一句话触发，默认不打（ADR-0003） | 门禁前置：diff 空 + tree 相同（§2.5）；tag = 清单版本且打在 main 的 merge commit（§3） | 删本地 / 远端 tag 可逆，删除后报备调度员 | ADR-0003；公约 §7「默认不打 tag——需求方一句话触发」 |
| 部署 | `TICKET.md` 的 `deploy_target` 非空才自动；为空止于合并推送（§2.6） | 回滚预案先行（§4.1），预案不可执行 → BLOCKED；冒烟 ≥ 3 项（§4.3） | 失败立即按预案回滚 → `ROLLED_BACK` 并标 blocked（§4.4） | 公约 §7 自动化边界；ADR-0002 边界：运行时同步等上线动作仍按宪法 #7 硬停点走 |
