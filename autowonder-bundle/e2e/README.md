/**
 * WI-2026-0106 — E2E 测试基建：bundle 看板浏览器冒烟。
 *
 * 组成（都从源码实读提取，不猜锚点）：
 * - fixture.js  tmp 最小工作区（几张票 + lessons + backlog + projects + squads）
 * - harness.js  node:http 仿真宿主 webServer（lib/routes.js defaultDeps 真链路）+ 静态 harness 页
 * - react/      DSH app.asar 内置 @deepseek-ai/dsh-client-ui-react 构建原样拷贝（React 19，MIT）——
 *               bundle 客户端与 GUI 同源，不往 package.json 加任何新运行时依赖
 * - page.html / boot.js  宿主 ModuleLoader/slots/locale 仿真 + React 渲染 autowonder 两面板
 * - run.js      Playwright（devDependency）逐页签断言 + 截图 + 退出清理
 *
 * 浏览器策略（契约）：优先系统 Chrome（channel:'chrome'，不下载二进制）；无系统 Chrome 时
 * 才回退 npx playwright install chromium（见 README「E2E」节的网络回退说明）。
 *
 * 运行：npm run e2e   （或 node e2e/run.js --out <目录>；突变代证：AW_E2E_MUTATE=1）
 */
