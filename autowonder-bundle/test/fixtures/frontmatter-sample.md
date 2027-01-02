---
id: WI-2026-0042
title: "契约锁样例: WI-2026-0042 frontmatter 中文"
type: task
squad: standard
mode: it
scopes:
  - autowonder-bundle/lib/
  - .agents/roles/
size: M
status: implementing
assignee: dev
step: implement
priority: P1
repo: /tmp/demo-api
branch: aw/WI-2026-0042
project: demo-api
code_root: /tmp/wi-2042/code
base_commit: b4e2d56717b5903969fee8130ab8e568a0cb2f10
head_commit: e2531f4a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e
review_round: "1"
test_round: "2"
deploy_target: local
blocked_reason: ""
blocked_from: ""
created: 2026-12-26T21:06:09+08:00
updated: 2026-12-26T21:30:00+08:00
---

## 背景

这是一份 frontmatter 解析契约测试的样例工单。autowonder-bundle（ticket-store
parseFrontmatter / serializeFrontmatter）与 ticket-usage（fold.js readTicketRoster）
两侧都读本文件：同一样例输入，解析结果必须等价（③ 契约锁）。

## 验收标准

- 引号值（title / blocked_reason）、中文、空字符串、ISO 时间戳按同一语义解析。
- 两侧任一侧解析语义漂移，对应测试必须先红。
