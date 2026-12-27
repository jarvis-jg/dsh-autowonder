# Spike 复盘：ONES 公开文档 vs 实现假设的差异与不确定清单

> WI-2026-0023（方案 B，可带走验证包）。本文诚实列出"哪些地方是基于公开文档
> 的最佳理解、内网实测可能要改"。每条标注：影响面、在代码里的位置、内网实测
> 怎么判、怎么改。**这些不是缺陷，是 spike 的产出物。**

## 查证来源（2026-12-27）

| 事实 | 来源 |
| --- | --- |
| 认证方式 `Authorization: Bearer <ACCESS_TOKEN>`、返回 JSON、受 Scope 控制 | ONES 开放平台《Open API 概览》 docs.ones.com/developer/openapi/ |
| 凭据类型（个人/组织）与创建入口（配置中心→凭据管理） | 《认证授权》 developer.ones.cn/docs/openapi/authorization/ |
| 需求列表接口：`GET https://<host>/openapi/v2/project/issues`，teamID 必填，limit≤100 默认 50，cursor 分页（pageInfo.hasNextPage/endCursor），列表项含 id/title/number/priority{name}/status{name,category}/project{id} | 《Get a list of issues》 docs.ones.com/developer/openapi/api/01-get-a-list-of-issues/ |
| 单条详情接口：`GET /openapi/v2/project/issues/{issueID}?teamID=`，含 `descriptionText`（纯文本）与 `description`（富文本） | 《Get a issue details》 docs.ones.com/developer/openapi/api/03-get-a-issue-details/ |
| 错误响应形状：HTTP 401/403/404/500 + body `{result:"FAIL", errorCode, errorMsg}` | 同上两篇的错误响应章节 |
| 工作项 Web 链接形状 `/project/#/team/<teamID>/issue/<显示ID>`（如 PRO-156328） | 社区对 ONES 复制链接的解析样例（非官方文档），例如 github.com 开源 ones 工具链 README |

## 差异与不确定（按风险排序）

### #1 认证头形态：Bearer vs 旧版双头 ⚠ 最高风险
- **文档**：开放平台 v2 用 `Authorization: Bearer <token>`；但 ONES 还存在一套
  **旧版 project API**（`/project/api/project/...`），认证是 `Ones-User-Id` +
  `Ones-Auth-Token` + `Referer` 三个头（docs.ones.cn/project/open-api-doc/auth）。
- **实现假设**：走 Bearer（面向"开放平台凭据"这一推荐路径）。
- **内网判据**：401 → 令牌问题或贵司 ONES 版本较旧只支持旧版 API。
- **改法**：只改 `fetch-ones.mjs` 里 `onesRequest()` 的 headers（代码内 TODO(NET)
  已标注）；若需登录换 token 的旧流程，属于微调范围，请把内网文档/版本回填给 dev。

### #2 API 路径前缀：`/openapi/v2/...` vs 相对 `/project/issues` ⚠ 高
- **文档自相矛盾处**：列表页正文写相对路径 `/project/issues`，同页另一处示例
  写完整 `https://your-domain/openapi/v2/project/issues`；ONESQL 页引用
  `/openapi/v2/project/issues/{issueID}`。实现取**完整形态**。
- **内网判据**：404 且报错来自网关（不是业务 JSON）。
- **改法**：`--api-base` / 环境变量 `ONES_API_BASE` 已可整体覆盖前缀，无需改码；
  实测后把正确前缀回填，dev 固化默认值。

### #3 接口可用性版本线 ⚠ 中
- 列表/详情接口 **v3.14.117 / v3.15.26 才加入**；descriptionText 等详情字段
  v6.30.0/v6.18.14 加入。内网版本过旧则这两个接口不存在。
- **内网判据**：所有接口 404 且 #2 调整无效；配置中心能看版本号的请一并回填。
- **改法**：若版本过旧，退化方案是旧版接口按 teamUUID 拉任务列表（另一套字段名），
  需要新 spike，不在本包内。

### #4 优先级名称是团队可配置枚举 ⚠ 中（影响 IR 质量，不影响连通性）
- **文档**：列表项 priority 只给 `{id, name}`，**没有保证名称集合**。
- **实现假设**：常见叫法映射（P0-P3/0-3/紧急/最高/高/中/低/Highest…），映射表
  `PRIORITY_MAP` 在脚本头部；识别不了 → `priority: null`（诚实降级，不猜）。
- **内网动作**：VERIFY-CHECKLIST 步骤 6 已要求回填实际出现过的优先级叫法，
  补进 `PRIORITY_MAP` 别名组即可，一行一别名。

### #5 Web 链接模板是社区样例，非官方文档 ⚠ 中（影响 url 字段正确性）
- 实现 `{base}/project/#/team/{teamID}/issue/{displayId}`；displayId 需要
  **项目前缀**（环境变量 `ONES_ISSUE_PREFIX`），没配则退化为 issue UUID。
- **内网动作**：CHECKLIST 步骤 5 人工点开抽查；真实形状回填后固化默认模板。
- **改法**：`--url-template` 已支持任意模板（占位符 {base}/{teamID}/{projectID}/
  {id}/{number}/{displayId}）。

### #6 列表接口不带描述；descText 只有详情接口有 ⚠ 低（设计取舍，已知）
- 列表 schema 无 descriptionText/description → 列表模式 IR 的 `descText` 为空串；
  `--get` 单条才有描述。若业务要"列表即带描述"，需逐条 --get（慢）或改用
  ONESQL（`POST /openapi/v3alpha/onesql/query`，文档确认存在但字段/语法更复杂，
  留给下一层）。**当前设计：列表轻、单条全。**

### #7 文档响应样例自身不一致（data 数组包裹 quirk） ⚠ 低
- 列表接口文档的"Example (from schema)"把整个对象放进了一个数组（疑似文档
  生成 bug）。实现已做兼容：`data` 为数组时取首元素（`bodyOf()`），两种形状都能吃。

### #8 状态（status）不做归一化 ⚠ 低（有意为之）
- ONES 状态名/工作流全部署自定义，文档无固定集合 → IR.status 原样保留 name，
  不映射枚举。下游若需统一，等内网回填实际状态集合后再加映射表（同 #4 模式）。

## 内网实测后需要 dev 做的固化清单（回填触发）

1. `PRIORITY_MAP` 补真实优先级叫法（#4）
2. URL 默认模板固化真实形状 + `ONES_ISSUE_PREFIX` 是否必填（#5）
3. 若认证/前缀有出入：改 headers 或默认 `ONES_API_BASE`（#1 #2）
4. 若版本过旧：另开 spike 走旧版接口（#3）

——以上全部为方案 B 已知边界，如实记录，不掩盖。
