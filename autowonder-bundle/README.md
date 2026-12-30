# @local/dsh-autowonder

AutoWonder 工单流水线 bundle（DSH 插件）：工单工具 + 看板 + 四个可选行（projects / modes / backlog / settings）。安装、配置与日常使用见工作区文档（`AUTOWONDER_DSH_GUIDE.md` 等），本 README 只落 **E2E 测试基建**（WI-2026-0106）。

## E2E：`npm run e2e`（看板六页签浏览器冒烟）

单命令自起本地服务 → 真浏览器打开看板 → 逐页签断言关键 UI 锚点在场 → 每页签截图 → 退出即清理（进程 / 端口 / 临时目录零残留）。

### 覆盖面（六页签）

| # | 页签 | 断言锚点（均从 `client.js` 源码实读提取） |
|---|------|------------------------------------------|
| 1 | 工单 | 页头标题 / tablist / KPI 卡 / 泳道 / fixture 三张工单卡 |
| 2 | 经验 | 经验库标题 / 汇总行「共 2 条经验」/ K ×1 · P ×1 计数 |
| 3 | 待办池 | 待办池标题 / S 表条目 S-1 / fixture 2 条 |
| 4 | 项目 | 配置页分区①「项目配置」标题 / fixture 项目卡 `e2e-fixture` |
| 5 | 模式 | 分区①「模式管理」标题 / fixture 模式卡 `e2e-mode` |
| 6 | 配置 | 页头「工单配置」/ `autowonder.json` 回显 / 分区②并发度=7 / 分区③排序=id desc |

说明：0067 起项目/模式页签整体迁入「工单配置」页分区①，故页签 4/5/6 在配置页内断言。

### 前置条件

- Node ≥ 21（bundle engines 同款）。
- `npm install`（装 playwright devDependency，**不下载浏览器二进制**）。
- 浏览器策略（契约）：**优先系统 Chrome**（Playwright `channel: 'chrome'`，零下载）；系统无 Chrome 时脚本自动回退 Playwright 自带 chromium——此时需一次性 `npx playwright install chromium`（见下方「网络失败回退」）。

### 运行

```bash
cd autowonder-bundle
npm run e2e          # 等价 node e2e/run.js；--out <dir> 自定义截图输出目录
```

绿 = 全部断言过 + 截图 6 张 + 退出清理自检通过（服务已关 / 端口已释放 / fixture 已删，逐项打印）。

### 产物位置

- 截图与运行摘要：`e2e/.output/`（`tab-1-tickets.png` … `tab-6-settings.png` + `summary.json`；已 gitignore）。
- 每次运行重建该目录（幂等，不残留旧截图）。

### 原理（为什么不需要真实 DSH 宿主）

`e2e/harness.js` 用 `node:http` 仿真宿主 `webServer` 语义（最长前缀路由 + owner 鉴权透传），挂**真的** `lib/routes.js` 与四个可选行模块；workspace 经 v3 注册表桩锚定到脚本自建的 **tmp 最小 fixture 工作区**（3 张票 + lessons + backlog + 项目/模式/配置各 1 条，绝不触碰真实工作区数据）。浏览器侧 `e2e/boot.js` 仿真 `ModuleLoader/slots/locale` 宿主面，渲染**真的** `client.js`（React 取自 `e2e/react/` 内 DSH 自带 `@deepseek-ai/dsh-client-ui-react` 构建原样拷贝——与 GUI 同源，零新增运行时依赖）。

### 常见失败排查

| 症状 | 处置 |
|------|------|
| `system Chrome 不可用` 后又报 chromium 未安装（`Executable doesn't exist`） | 一次性 `npx playwright install chromium`（下载 ~150MB）；或装系统 Chrome 后直接重跑 |
| `npx playwright install` 网络失败 | 回退路径：配置 npm 镜像（`npm config set registry` / `PLAYWRIGHT_DOWNLOAD_HOST`）后重试；或改用系统 Chrome 路径（脚本默认即优先系统 Chrome，无需下载） |
| 断言超时（锚点不在场） | 先看 `e2e/.output/` 截图定位渲染态；锚点改动必须回 `client.js` 源码核对类名/文案 |
| 端口占用 | 脚本用随机端口（0），一般不会撞；若复现请检查残留 node 进程 |
| `ERR_PROJECTS_CORRUPT` / 面板空 | fixture 由脚本自建自删；如手动改过 `e2e/fixture.js`，按 `lib/project-store.js`/`lib/mode-store.js` 的落盘契约核对格式（projects.json 顶层=数组；modes roles=数组） |

### 突变代证（AC2 自检手法）

```bash
AW_E2E_MUTATE=1 npm run e2e   # 故意改坏一个断言锚点 → e2e 必须红（exit 1）
```

普通运行勿设该变量。

### 分离性契约

- `npm test`（node --test 全量）**不含**任何 e2e 用例；`npm run e2e` 不改动单测行为。
- e2e 不接 ticket_verify 自动门禁（TICKET 不做清单；QA 棒手工跑，视两票效果再评估自动化）。

## lessons 健康体检 + 采纳台账（WI-2026-0120）

- 工具 `ticket_lessons_health`：只读扫 `tickets/_lessons/index.md` 出分级报告（重复/死链/过期/健康）+ 采纳台账统计面；零写回，文件读 ≤3。用法：传工作区绝对路径，或调度员在工单收口/定期巡检时调用。
- 采纳台账：`ticket_init` 返回 `lessonHints`（注入）→ 任务包注明 → 收口 `lessons.md` 对应条目下写 `<!-- adopted: K-3@WI-2026-0003 -->` 属性行 → 折入时自动落 `tickets/_lessons/adoption.md`（幂等）。
- 完整口径（判据/连坐规则/契约/防炸）见 [docs/lessons-health.md](docs/lessons-health.md)。需宿主重启加载（3.20.0）。
