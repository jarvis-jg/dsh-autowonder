# ADR-0003 — 发布默认不打 tag，tag 转按需动作

> **归档元信息**
> - **ADR**：ADR-0003
> - **日期**：2026-12-27
> - **决议人**：需求方（对话原话：「发布需要调整一下，合并到 main 分支，不自动打 tag。保留打 tag 的技能，后面一句话，需要打 tag 就可以调用发布数字人去打 tag 就行」）
> - **状态**：accepted

## 决策问题（一句化）
发布链此前"合并即打 tag"（0037/0030 先例）；tag 是否该成为默认动作？

## 决议
- **合并照旧**：发布岗 merge --no-ff 进 main + 推送（push 常规授权 ADR-0002）不变。
- **默认不打 tag**：常规发布最终状态 `MERGED_ONLY`，版本清单（package.json）照常随 implement 递增。
- **打 tag 保留为按需技能**：release-finish 技能全量保留（门禁前置、tag=清单版本、打在 merge commit、核对口径）；需求方一句话触发，发布岗单独执行。

## 落点
IT_TEAM_CHARTER §3/§7、aw-dispatcher sdlc-pipeline SKILL（releasing 触发定义 + ticket_verify 传参）、aw-release release-finish SKILL（默认 MERGED_ONLY + 按需节）、OPERATIONS-MANUAL 发布约定节。verifier.js 无需改动（tag_points 本就是"命名 tag 才验"）。
