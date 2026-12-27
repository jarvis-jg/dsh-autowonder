# WI-2026-0023 内网执行清单（ONES 拉取脚本连通性验证）

> 这份清单是"可带走验证包"的执行说明：在公司内网机器上逐步执行，把每步的
> 实际结果写进右边的【回填】栏。全部走完即可判断：脚本能不能直接用、还是
> 需要按 `spike-retro.md` 的差异清单微调后再用。
>
> 本脚本为**只读**操作（只查询，不修改 ONES 里的任何数据）。令牌只在当前
> 终端/本机文件里使用，不会被写进代码仓库。

- 执行机器要求：能访问公司 ONES 的内网机器；已安装 Node.js **18 或更新**版本
- 执行目录：本仓库根目录（`pmm/` 的上一级）
- 遇到任何一步报错：对照文末「常见问题速查」，把报错原文记入回填栏即可，不必排查到底

| 步骤 | 状态 | 【回填】实际输出 / 问题记录 |
| --- | --- | --- |
| 0. 环境确认 | ☐ | |
| 1. 配置令牌 | ☐ | |
| 2. 冒烟：拉单条 | ☐ | |
| 3. 拉取列表 | ☐ | |
| 4. IR 校验 | ☐ | |
| 5. Web 链接抽查 | ☐ | |
| 6. 结论回填 | ☐ | |

---

## 步骤 0：环境确认（1 分钟）

```bash
node --version        # 需要 v18 以上；脚本零依赖，无需 npm install
```

【回填】Node 版本：＿＿＿＿＿＿（低于 18 请先升级 Node，或把版本号回填给 dev）

---

## 步骤 1：配置令牌与地址（5 分钟）

**1a. 拿三样东西**（都在浏览器里操作，不需要 dev 权限）：

| 需要什么 | 从哪里拿 |
| --- | --- |
| 访问令牌 | ONES 里「配置中心 → 团队配置 → 凭据管理」（多团队组织在「组织配置 → 组织管理 → 凭据管理」）创建/查看凭据；若贵司用的是**个人 API 密钥**页面，同样可以，取其 token |
| ONES 地址 | 浏览器打开 ONES 时地址栏 `https://` 到第一个 `/` 的部分，如 `https://ones.公司域名.com` |
| 团队 ID（teamID） | 随便打开一个项目页，地址栏里 `/team/` 后面那段字母数字 |

**1b. 写入本机环境**（令牌只进本机，不进仓库）：

```bash
# 方式一（推荐）：写入 pmm/.env 并加载
cp pmm/.env.example pmm/.env
#   用文本编辑器打开 pmm/.env，填好 ONES_BASE_URL / ONES_TOKEN / ONES_TEAM_UUID
set -a; source pmm/.env; set +a

# 方式二：直接逐条 export（关掉终端会失效）
export ONES_BASE_URL="https://ones.公司域名.com"
export ONES_TOKEN="粘贴令牌"
export ONES_TEAM_UUID="团队ID"
```

验证配置生效（**不会**把令牌打印出来）：

```bash
node -e 'console.log("base-url 已设:", !!process.env.ONES_BASE_URL, "| token 已设:", !!process.env.ONES_TOKEN, "| teamID 已设:", !!process.env.ONES_TEAM_UUID)'
```

预期输出：`base-url 已设: true | token 已设: true | teamID 已设: true`

【回填】三项是否都为 true：＿＿＿＿＿＿；若创建凭据时页面和上表对不上，记下页面路径：＿＿＿＿＿＿

---

## 步骤 2：冒烟——拉一条已知需求（3 分钟）

**2a.** 在 ONES 浏览器里随便打开一条需求，从地址栏找出它的 **id**：
链接形如 `.../project/#/team/<teamID>/issue/<显示ID>`（如 `PRO-156328`）。
*注意：脚本 --get 参数吃的是接口里的 UUID（8/16 位字母数字）。先试显示 ID，
报 404 就说明这个部署要用 UUID——去步骤 3 拉列表拿真正的 id，再回来重试本步。*

**2b.** 执行（显示 ID 先试，如 `PRO-156328`）：

```bash
node pmm/fetch-ones.mjs --get PRO-156328
```

预期：输出一个 JSON（含 `id / title / priority / descText / url / status` 六个字段），底部一行 `✔ 已获取 1 条…`。

【回填】
- 结果：☐ 成功 ☐ 报错（把 stderr 那行 `✖ [...]` 原文贴上）：＿＿＿＿＿＿
- 若报 404/NotFound，改用步骤 3 拿到的 UUID 后重试：☐ 成功 ☐ 仍失败
- 该条 priority 显示值：＿＿＿＿（如 P1 / null）；ONES 里这条需求实际优先级叫什么：＿＿＿＿

---

## 步骤 3：拉取列表（3 分钟）

```bash
# 拉当前团队全部需求（每行一条 JSON），存成文件再抽查
node pmm/fetch-ones.mjs --filter --limit 50 > /tmp/ones-ir.jsonl

# 想只拉某个项目：把项目 ID 填进 .env 的 ONES_PROJECT_UUID，或加参数
#   node pmm/fetch-ones.mjs --filter --project <项目ID>
# 想按标题筛：--text 关键字
```

预期：stdout 写出 JSON lines 文件；stderr 最后一行类似 `✔ 服务端共 N 条，输出 M 条 IR，K 条形状异常被跳过`。

【回填】
- stderr 汇总行原文：＿＿＿＿＿＿
- 前 3 行贴样（id 可打码）：
  1. ＿＿＿＿＿＿
  2. ＿＿＿＿＿＿
  3. ＿＿＿＿＿＿
- K（形状异常条数）是否为 0：☐ 是 ☐ 否（不为 0 时把 ⚠ 警告行贴上）

---

## 步骤 4：IR 校验（2 分钟）

脚本输出前已在内部按 `pmm/ir-schema.json` 校验过（不合规的不会出现在输出里）。
本步用独立命令对**文件里的每一行**再验一遍（防手改/传输问题）：

```bash
node -e '
import("./pmm/fetch-ones.mjs").then(async (m) => {
  const fs = await import("node:fs");
  const lines = fs.readFileSync(process.argv[1], "utf8").split("\n").filter(Boolean);
  let bad = 0;
  for (const [i, l] of lines.entries()) {
    const r = m.validateIR(JSON.parse(l));
    if (!r.valid) { bad++; console.log(`第 ${i + 1} 行不合规：`, r.errors.join("；")); }
  }
  console.log(`共 ${lines.length} 行，不合规 ${bad} 行`);
  process.exit(bad ? 1 : 0);
})' /tmp/ones-ir.jsonl
```

预期：`共 N 行，不合规 0 行`。

【回填】输出原文：＿＿＿＿＿＿

---

## 步骤 5：Web 链接抽查（2 分钟）⚠ 本包最需要人眼确认的一步

脚本拼的工作项链接用的是**社区样例**里的形状，不是官方文档保证的，请人工抽查：

1. 打开 `/tmp/ones-ir.jsonl`，任取一条的 `url` 字段；
2. 在内网浏览器里粘贴打开，看是否直达那条需求。

**如果打不开**：在 ONES 浏览器里手动打开同一条需求，把地址栏真实形状记下来，
两种修复方式任选：
- 快：导出时加模板参数，例如真实链接是 `https://ones.xxx.com/project/#/team/T123/issue/PRO-99`，则运行时加 `--url-template '{base}/project/#/team/{teamID}/issue/{displayId}'`（按真实形状替换段名）；
- 稳：把真实形状回填给 dev，固化进默认模板。

【回填】
- url 是否能打开：☐ 能 ☐ 不能
- ONES 里同一条需求的真实地址栏链接（打码）：＿＿＿＿＿＿
- 你的部署里显示 ID 的项目前缀（如 PRO）：＿＿＿＿（没有前缀 / 用的是 UUID 也请写明）

---

## 步骤 6：结论回填（给 dev / 调度员）

| 问题 | 回填 |
| --- | --- |
| 总体结论 | ☐ 全绿，脚本可直接用 ☐ 可用但需微调（哪几步）：＿＿＿＿ ☐ 不可用（原因）：＿＿＿＿ |
| 步骤 1 凭据页面与本文档描述是否一致 | ☐ 一致 ☐ 不一致（说明）：＿＿＿＿ |
| 优先级：列表里出现过的所有优先级叫法 | ＿＿＿＿＿＿（如：紧急/高/中/低 或 P0-P3） |
| 内网 ONES 版本号（配置中心→关于/版本，能看到的话） | ＿＿＿＿＿＿ |
| 其他发现 | ＿＿＿＿＿＿ |

---

## 常见问题速查

| 报错样子 | 含义 | 先试什么 |
| --- | --- | --- |
| `✖ [auth] …认证失败（401）` | 令牌无效/过期，或凭据未授权 | 核对 ONES_TOKEN 是否复制完整；凭据是否启用；个人 API 密钥与开放平台凭据是否用混了 |
| `✖ [forbidden] …权限不足（403）` | 令牌有效但范围/权限不够 | 凭据 Scope 需覆盖项目读取；你的账号需有目标项目权限 |
| `✖ [notfound] …（404）` | 路径或 id/teamID 不匹配 | 先拉列表（步骤 3）拿真实 id；仍 404 → 记录给 dev（可能 API 前缀不同，试 `--api-base`，见 spike-retro #2） |
| `✖ [network] …网络请求失败` | 连不上 ONES | 确认在内网/VPN；确认 ONES_BASE_URL 没多写路径（只要 `https://主机`） |
| `✖ [timeout] …请求超时` | 网络慢 | 加大超时：`--timeout-ms 30000` |
| `✖ [shape] …形状与公开文档不符` | 内网版本响应和文档不同 | **这正是 spike 要收集的信息**：把 stderr 里的"顶层字段"原文贴给 dev |

（完——全部回填后，本清单连同 `/tmp/ones-ir.jsonl` 样例（可打码）一起交回）
