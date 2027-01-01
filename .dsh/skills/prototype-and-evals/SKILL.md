---
name: prototype-and-evals
description: "可体验样张与 AI 评估：clarifying 按需产出 evidence/prototype.html（有可感知 UI 的 M/L 工单：3–5 屏单文件静态原型，合成数据）或 evidence/evals.md（LLM 参与的工单：评估集 + 期望 + 判法 + 阈值）。Demo 只进 evidence，不是交付、不进仓库。当 clarifying 需要 demo / 原型 / 评估集 / AI 能力评估时调用；dispatcher 派 clarifying 且工单有 UI 或 LLM 参与时用。"
---

# 可体验样张与 AI 评估（Prototype & Evals）

> **进入条件**：工单 step=clarifying 且（有可感知 UI 的 M/L ｜ LLM 参与）　|　**退出条件**：`evidence/prototype.html` 或 `evidence/evals.md` 写完，并已链进 `evidence/prd.md` §10

"Code is cheap. Show me the demo." —— 一门课这么讲（03 讲）。样张让讨论从「对规格的理解」变成「对产品的感受」。
**但它不是交付物**：它是 clarifying 阶段的证据，用来把需求说清楚。

## 1. 什么时候做（按情形选，不要硬做）

| 情形 | 产出 |
|---|---|
| 有可感知 UI 的 M/L、或有歧义 —— | `evidence/prototype.html` |
| 接口 / CLI / 性能 / S | **不用 HTML** → PRD §10 放「输入 → 可观察输出」样例（1–3 条） |
| LLM 参与（生成/判别/抽取） | `evidence/evals.md` |
| 纯后端 / S / 无歧义 | 不做 demo |

## 2. `evidence/prototype.html` 的写法

- **单文件**：内联 `<style>` + 少量 `<script>`；不引外部 CSS/JS/CDN、不装依赖、不跑后端。
- **3–5 屏**：主流程 → 关键状态（空态 / 加载 / 成功）→ 至少 1 个异常态。
- **合成数据**：假名字/假 URL/假数字，不接真数据。
- **10 分钟内**能写完即可，不追求精美；它要回答的是"长什么样、走一遍顺不顺"。
- **不锁实现**：用静态 HTML 表达用户可见行为，不预设路由/表结构/框架。

模板骨架：

```html
<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>原型 — WI-xxxx</title>
<style>body{font:14px/1.5 system-ui;margin:24px;max-width:880px} .screen{border:1px solid #ccc;border-radius:8px;padding:16px;margin:12px 0} .muted{color:#888}</style>
</head><body>
<h1>原型 — {WID} {title}</h1>
<p class="muted">仅证据：不进仓库、不部署、不接真数据。与 AC 冲突以 AC 为准。</p>
<section class="screen" id="s1"><h2>① 首次成功路径</h2> …</section>
<section class="screen" id="s2"><h2>② 空态</h2> …</section>
<section class="screen" id="s3"><h2>③ 异常态</h2> …</section>
</body></html>
```

自检：
- [ ] 3–5 屏，首屏 = 用户第一次成功那一刻
- [ ] 每屏的交互都能对应到 PRD 的 AC（没有 AC 的行为 → 补 AC 或删掉）
- [ ] 没有外部依赖、没有真数据
- [ ] **没有写进仓库**（只在 `evidence/`）

## 3. `evidence/evals.md` 的写法

只在 **LLM 参与** 的工单产出。它不是测试脚本，是**评估口径**（由 QA 落成测试）。

```markdown
# Evals — {WID} {title}

## 指标与阈值
| 指标 | 定义 | 阈值 | 判法 |
|---|---|---|---|
| 任务成功率 | 判定通过的样本 / 总样本 | ≥ 80% | rubric 断言 / LLM-as-judge / 人工抽检 |

## 评估集（M: 5–10 条；L: 10–20 条；必须含反例）
| ID | 输入 | 期望输出 | 判法 | 备注 |
|---|---|---|---|---|
| E-1 | … | … | 断言 / rubric | 正例 |
| E-2 | … | … | … | **反例**（该拒答/该降级） |

## 失败与降级（必写）
- 无答案 / 低置信 / 幻觉 / 工具报错 / 超时 → 拒答 / 重试上限 / 转人工 / 降级
- 每种失败对应的可观察信号与阈值

## 成本与时延
- 单次 token / 调用次数 / p95 / 预算

## 判定边界
- 哪些是确定性 AC（Given/When/Then），哪些是统计性 E-n 条款
- 谁来判（QA 执行；**PM 不代 QA 宣布达标**）
```

自检：
- [ ] 有条反例（"有答案答不出"也该算失败）
- [ ] 每个阈值有**基线**或标了 `A-n`（未验证的能力不当承诺）
- [ ] 没有用 "准确""好用" 这类无法验证的词
- [ ] 评估集**不是**从 prompt 或实现里抄的样例（用真实用户语料）

## 4. 护栏（三条硬线）

1. **只进 `evidence/`**：不进仓库（不是 `src/`、不 commit）、不部署、不接真数据。
2. **与 AC 冲突以 AC 为准**；样张暗示的新行为必须写成 AC，否则不认。
3. **PM 不越过实现**：原型只表达用户可见行为；选型 / 表结构 / 接口路径是 dev 的事。

## 常见坑速查

- Demo 是问题不是交付：只用来澄清，不要把它当"做完了"。
- 无 UI 别做 demo → 样例放 PRD §10。
- LLM 输出不要写等值断言（要写 eval 集 + 阈值 + 失败路径）。
- 评估集必须含反例；全正例的 eval 没有判别力。
- "准确率"在类别不平衡时是陷阱（要用 P/R/F1 或金标通过率）。
- 阈值没有基线 → 标 A-n 或 Q-n，别当承诺。
- 原型不到 10 分钟就写完的是对的——它是一个 5 页的 HTML，不是产品。
