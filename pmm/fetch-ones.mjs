#!/usr/bin/env node
/**
 * pmm/fetch-ones.mjs — ONES 开放平台拉取脚本（PMM 打通层 0，spike / 方案 B）
 *
 * 用途：
 *   把 ONES 的需求（工作项）拉取为统一 IR（JSON）：
 *   { id, title, priority(P0-P3|null), descText, url, status }
 *
 * 本票性质（WI-2026-0023，spike）：ONES API 细节基于公开文档最佳理解，
 * 内网实测可能需要微调。所有已知的"待内网确认"点在代码内以 TODO(NET) 标注，
 * 汇总清单见 pmm/spike-retro.md。
 *
 * 依据的公开文档（2026-12-27 查证）：
 *   - Open API 概览 / 认证：https://docs.ones.com/developer/openapi/
 *     （Authorization: Bearer <ACCESS_TOKEN>，返回 JSON）
 *   - 需求列表：GET https://<host>/openapi/v2/project/issues
 *     （teamID 必填；limit ≤100 默认 50；cursor 分页；projectID/issueTypeID 过滤）
 *   - 单条详情：GET https://<host>/openapi/v2/project/issues/{issueID}?teamID=...
 *     （含 descriptionText 纯文本描述）
 *
 * 零依赖，Node >= 18（用内置 fetch）。token 只走环境变量 / 命令行，零入库。
 *
 * 用法示例：
 *   export ONES_TOKEN=... ONES_BASE_URL=https://ones.example.com ONES_TEAM_UUID=xxxx
 *   node pmm/fetch-ones.mjs --filter                    # 拉取需求列表 → JSON lines
 *   node pmm/fetch-ones.mjs --filter --text 登录        # 列表 + 标题包含"登录"
 *   node pmm/fetch-ones.mjs --get <issueID>             # 单条 → 单 JSON（含描述）
 *   node pmm/fetch-ones.mjs --help                      # 全部参数
 */

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SCHEMA = JSON.parse(
  readFileSync(new URL("./ir-schema.json", import.meta.url), "utf8"),
);

/* ---------------------------------------------------------------- 常量与映射 */

/**
 * 优先级归一化映射表（别名全按小写、去空格比对）。
 * TODO(NET): ONES 优先级是团队可配置枚举，公开文档不保证固定名称。
 * 内网实测后把实际出现的名称补进对应别名组即可，无需改代码逻辑。
 */
const PRIORITY_MAP = [
  ["P0", ["p0", "0", "紧急", "最高", "critical", "highest", "立即处理"]],
  ["P1", ["p1", "1", "高", "high", "重要"]],
  ["P2", ["p2", "2", "中", "medium", "normal", "默认"]],
  ["P3", ["p3", "3", "低", "low", "最低", "不急"]],
];

/**
 * 工作项 Web 链接模板。占位符：{base} {teamID} {projectID} {id} {number} {displayId}
 * TODO(NET): 该 hash 路由形状来自社区对 ONES 复制链接的解析样例
 * （http(s)://<host>/project/#/team/<teamID>/issue/<显示ID>，如 PRO-156328），
 * 不是官方 API 文档内容，内网实测第 5 步需人工点开验证。
 * displayId 需要"项目前缀"，用 ONES_ISSUE_PREFIX 提供；未提供时退化为 issue UUID。
 */
const DEFAULT_URL_TEMPLATE =
  "{base}/project/#/team/{teamID}/issue/{displayId}";

/** 列表接口路径与每页上限（公开文档：limit ≤100，超出截断为 100）。 */
const LIST_PATH = "/project/issues";
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 50;

/* ---------------------------------------------------------------- 错误类型 */

/** 带分类的 ONES 拉取错误，message 面向人类（中文、给内网执行人看）。 */
export class OnesError extends Error {
  /**
   * @param {string} kind auth|forbidden|notfound|server|api|network|timeout|shape|usage
   * @param {string} message 人类可读错误描述
   */
  constructor(kind, message) {
    super(message);
    this.name = "OnesError";
    this.kind = kind;
  }
}

/* ---------------------------------------------------------------- IR 校验 */

function jsonTypeOf(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  if (typeof v === "number") return Number.isFinite(v) ? "number" : "invalid";
  return typeof v;
}

/** 极简 JSON Schema 子集校验（自实现、零依赖）：type/enum/required/properties/additionalProperties/minLength。 */
function checkValue(value, schema, path, errors) {
  const label = path || "root";
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => jsonTypeOf(value) === t)) {
      errors.push(`${label}: 类型应为 ${types.join(" | ")}，实际为 ${jsonTypeOf(value)}`);
      return;
    }
  }
  if (schema.enum && !schema.enum.some((e) => e === value)) {
    errors.push(`${label}: 取值 ${JSON.stringify(value)} 不在允许范围 [${schema.enum.map((e) => JSON.stringify(e)).join(", ")}]`);
  }
  if (typeof value === "string" && typeof schema.minLength === "number" && value.length < schema.minLength) {
    errors.push(`${label}: 长度不足 minLength=${schema.minLength}`);
  }
  if (jsonTypeOf(value) === "object") {
    for (const req of schema.required ?? []) {
      if (!(req in value)) errors.push(`${label}: 缺少必填字段 "${req}"`);
    }
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      if (key in value) checkValue(value[key], sub, path ? `${path}.${key}` : key, errors);
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(schema.properties && key in schema.properties)) {
          errors.push(`${label}: 出现 schema 未定义的字段 "${key}"`);
        }
      }
    }
  }
}

/**
 * 校验一个对象是否符合 IR Schema。
 * @param {unknown} value
 * @param {object} [schema] 默认用本目录 ir-schema.json
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateIR(value, schema = SCHEMA) {
  const errors = [];
  checkValue(value, schema, "", errors);
  return { valid: errors.length === 0, errors };
}

/* ---------------------------------------------------------------- 字段映射 */

/**
 * ONES 优先级名 → P0-P3；无法识别返回 null（诚实降级，不猜）。
 * @param {unknown} name
 * @returns {"P0"|"P1"|"P2"|"P3"|null}
 */
export function normalizePriority(name) {
  if (name === null || name === undefined) return null;
  const s = String(name).trim().toLowerCase();
  if (!s) return null;
  for (const [level, aliases] of PRIORITY_MAP) {
    if (aliases.includes(s)) return level;
  }
  return null;
}

function stripTrailingSlash(s) {
  return String(s ?? "").replace(/\/+$/, "");
}

/**
 * 按 URL 模板拼接工作项 Web 链接；模板为空串或缺 baseUrl 时返回 null。
 * @param {{ id?: string, number?: number, project?: { id?: string } }} issue
 * @param {{ baseUrl?: string, teamID?: string, urlTemplate?: string, prefix?: string }} ctx
 */
export function buildIssueUrl(issue, ctx = {}) {
  const template = ctx.urlTemplate !== undefined ? ctx.urlTemplate : DEFAULT_URL_TEMPLATE;
  if (!template || !ctx.baseUrl) return null;
  const number = typeof issue.number === "number" && Number.isFinite(issue.number) ? issue.number : null;
  const displayId =
    ctx.prefix && number !== null ? `${ctx.prefix}-${number}` : String(issue.id ?? "");
  return template
    .replaceAll("{base}", stripTrailingSlash(ctx.baseUrl))
    .replaceAll("{teamID}", String(ctx.teamID ?? ""))
    .replaceAll("{projectID}", String(issue.project?.id ?? ""))
    .replaceAll("{id}", String(issue.id ?? ""))
    .replaceAll("{number}", number === null ? "" : String(number))
    .replaceAll("{displayId}", displayId);
}

/**
 * ONES 工作项响应 → IR；形状不符合预期返回 null（不抛错，由调用方计数告警）。
 * 依据公开文档列表 schema：id/title/number/priority{name}/status{name}/project{id}；
 * 详情接口额外含 descriptionText。
 */
export function toIR(issue, ctx = {}) {
  if (!issue || typeof issue !== "object" || Array.isArray(issue)) return null;
  const id = typeof issue.id === "string" && issue.id ? issue.id : null;
  const title = typeof issue.title === "string" ? issue.title : null;
  if (!id || title === null) return null;
  const ir = {
    id,
    title,
    priority: normalizePriority(issue.priority?.name),
    descText: typeof issue.descriptionText === "string" ? issue.descriptionText : "",
    url: buildIssueUrl(issue, ctx),
    status: typeof issue.status?.name === "string" && issue.status.name ? issue.status.name : null,
  };
  const { valid, errors } = validateIR(ir);
  if (!valid) return null;
  return ir;
}

/* ---------------------------------------------------------------- HTTP 层 */

function bodyOf(data) {
  // 公开文档示例中 data 偶尔呈现为数组包裹（文档样例自身不一致）——两种都兼容。
  if (Array.isArray(data)) return data[0] ?? null;
  return data ?? null;
}

/**
 * 调 ONES 开放平台接口。成功返回解析后的 JSON body。
 * 任何失败都抛 OnesError（kind + 人类可读中文 message）。
 */
export async function onesRequest(pathname, opts = {}) {
  const {
    baseUrl,
    apiBase,
    token,
    query = {},
    fetchImpl = globalThis.fetch,
    timeoutMs = 15000,
  } = opts;
  if (!baseUrl && !apiBase) throw new OnesError("usage", "缺少 ONES 地址：请设置 --base-url 或环境变量 ONES_BASE_URL。");
  if (!token) throw new OnesError("usage", "缺少访问令牌：请设置 --token 或环境变量 ONES_TOKEN（凭据在 ONES 开放平台凭据管理中创建）。");
  // TODO(NET): API 前缀取公开文档完整形态 https://<host>/openapi/v2/...；
  // 内网版本较旧或反代路径不同时，可用 ONES_API_BASE 整体覆盖（spike-retro #2）。
  const base = apiBase || `${stripTrailingSlash(baseUrl)}/openapi/v2`;
  let url;
  try {
    url = new URL(stripTrailingSlash(base) + pathname);
  } catch {
    throw new OnesError("usage", `ONES 地址格式不合法：${base}。请检查 ONES_BASE_URL（示例：https://ones.example.com）。`);
  }
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    // TODO(NET): 认证头形态依据开放平台文档 Bearer；内网若为旧版 project API
    //（Ones-User-Id + Ones-Auth-Token 双头），只需改此处（spike-retro #1）。
    res = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
  } catch (err) {
    if (err && err.name === "AbortError") {
      throw new OnesError("timeout", `请求超时（${timeoutMs}ms）：${pathname}。内网机器请确认 ONES 地址可达、VPN/内网已连接；网络慢可用 --timeout-ms 加大超时。`);
    }
    throw new OnesError("network", `网络请求失败：无法连接 ONES（${pathname}）。原因：${err?.message ?? err}。请确认在内网机器上执行、ONES_BASE_URL 地址是否正确。`);
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (res.status === 401) {
    const msg = body?.errorMsg ? `服务端说明：${body.errorMsg}` : "未返回细节";
    throw new OnesError("auth", `ONES 认证失败（401）：token 无效或已过期（${msg}）。请检查 ONES_TOKEN、凭据是否启用/授权、Scope 是否覆盖项目读取。`);
  }
  if (res.status === 403) {
    const msg = body?.errorMsg ? `服务端说明：${body.errorMsg}` : "未返回细节";
    throw new OnesError("forbidden", `ONES 权限不足（403）：token 有效但 Scope 或项目权限不够（${msg}）。请让管理员确认凭据 Scope 与成员项目权限。`);
  }
  if (res.status === 404) {
    throw new OnesError("notfound", `未找到（404）：接口路径或 id/teamID 可能不匹配内网版本。${body?.errorMsg ? `服务端说明：${body.errorMsg}` : ""}可尝试用 ONES_API_BASE 覆盖 API 前缀（见 VERIFY-CHECKLIST.md 常见问题）。`);
  }
  if (!res.ok) {
    const msg = body?.errorMsg ? `服务端说明：${body.errorMsg}` : `HTTP ${res.status}`;
    throw new OnesError("server", `ONES 服务端返回错误（HTTP ${res.status}）：${msg}。请稍后重试或联系 ONES 管理员。`);
  }
  if (body && typeof body === "object" && body.result && body.result !== "SUCCESS") {
    throw new OnesError("api", `ONES 返回业务失败：${body.errorCode ?? "未知错误码"}（${body.errorMsg ?? "无说明"}）。`);
  }
  if (body === null || typeof body !== "object") {
    throw new OnesError("shape", `ONES 返回了无法解析的响应（非 JSON）。可能网关/代理拦截，请人工检查 ${pathname} 的原始返回。`);
  }
  return body;
}

/* ---------------------------------------------------------------- 两个动作 */

/**
 * 拉取工作项列表并转 IR（自动跟随 cursor 翻页）。
 * @returns {Promise<{ items: object[], invalidCount: number, totalCount: number|null, warn: (msg: string) => void }>}
 */
export async function listIssues(opts = {}) {
  const {
    teamID,
    projectID,
    limit = DEFAULT_LIMIT,
    maxPages = 20,
    fetchImpl,
    timeoutMs,
    ctx = {},
    onWarn = () => {},
  } = opts;
  if (!teamID) throw new OnesError("usage", "缺少团队 ID：请设置 --team 或环境变量 ONES_TEAM_UUID（可从 ONES 项目 Web 链接 /team/<这段>/ 中获取）。");

  const items = [];
  let invalidCount = 0;
  let totalCount = null;
  let cursor;

  for (let page = 1; page <= maxPages; page++) {
    const body = await onesRequest(LIST_PATH, {
      ...opts,
      query: { teamID, projectID, limit, cursor },
    });
    const data = bodyOf(body.data);
    if (!data || !Array.isArray(data.list)) {
      // TODO(NET): 列表响应形状以公开文档 schema 为准；内网形状不同时改此处适配。
      throw new OnesError("shape", `列表响应形状与公开文档不符（缺 data.list）。已收到顶层字段：${Object.keys(body).join("、") || "（无）"}。请把实际返回贴给 dev 调整适配层。`);
    }
    for (const issue of data.list) {
      const ir = toIR(issue, ctx);
      if (ir) items.push(ir);
      else {
        invalidCount += 1;
        onWarn(`⚠ 一条工作项无法转为 IR（id=${issue?.id ?? "未知"}，可能缺 id/title），已跳过。`);
      }
    }
    const pageInfo = data.pageInfo ?? {};
    if (typeof pageInfo.totalCount === "number") totalCount = pageInfo.totalCount;
    if (!pageInfo.hasNextPage || !pageInfo.endCursor) break;
    cursor = pageInfo.endCursor;
  }

  return { items, invalidCount, totalCount, warn: onWarn };
}

/**
 * 拉取单条工作项详情并转 IR（含 descriptionText）。
 * @returns {Promise<object|null>} IR；形状坏则 null（记录告警由调用方决定）
 */
export async function getIssue(issueID, opts = {}) {
  const { teamID, fetchImpl, timeoutMs, ctx = {} } = opts;
  if (!teamID) throw new OnesError("usage", "缺少团队 ID：请设置 --team 或环境变量 ONES_TEAM_UUID。");
  if (!issueID) throw new OnesError("usage", "缺少工作项 id：--get 后面需要跟 id（从列表 IR 或 ONES 链接获取）。");
  const body = await onesRequest(`${LIST_PATH}/${encodeURIComponent(issueID)}`, {
    ...opts,
    query: { teamID },
  });
  const data = bodyOf(body.data);
  // TODO(NET): 详情响应顶层形状按公开文档为 issue 对象本身；内网不同时改此处。
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new OnesError("shape", `详情响应形状与公开文档不符（缺 data 对象）。请把实际返回贴给 dev 调整适配层。`);
  }
  const ir = toIR(data, ctx);
  if (!ir) {
    const got = Object.keys(data).slice(0, 10).join("、");
    throw new OnesError("shape", `详情转 IR 失败（缺 id/title 等关键字段）。顶层字段：${got || "（无）"}。`);
  }
  return ir;
}

/* ---------------------------------------------------------------- CLI */

const USAGE = `fetch-ones.mjs — 把 ONES 需求拉取为统一 IR（spike，方案 B）

用法：
  node pmm/fetch-ones.mjs --filter [选项]     拉取需求列表 → JSON lines（每行一条 IR）
  node pmm/fetch-ones.mjs --get <issueID>     拉取单条详情 → 单个 JSON（含描述）

选项（均可由环境变量提供默认值，命令行优先）：
  --token <v>        访问令牌            env ONES_TOKEN（推荐用 env，避免进 shell 历史）
  --base-url <v>     ONES 地址           env ONES_BASE_URL，如 https://ones.example.com
  --team <v>         团队 ID(teamID)     env ONES_TEAM_UUID，从项目链接 /team/<这段>/ 获取
  --project <v>      项目 ID(projectID)  env ONES_PROJECT_UUID，可选，缩小列表范围
  --text <v>         标题包含关键字（本地过滤，可省）
  --prefix <v>       项目前缀            env ONES_ISSUE_PREFIX，用于拼 Web 链接（如 PRO）
  --limit <n>        每页条数 1-100，默认 50（ONES 侧 >100 会被截断为 100）
  --max-pages <n>    最多翻页数，默认 20
  --format <v>       filter 输出格式：jsonl（默认）或 json（数组）
  --url-template <v> Web 链接模板        env ONES_ISSUE_URL_TEMPLATE
  --api-base <v>     覆盖 API 前缀       env ONES_API_BASE，默认 <base-url>/openapi/v2
  --timeout-ms <n>   单请求超时毫秒，默认 15000
  -h, --help         本帮助

输出约定：IR 只走 stdout（可重定向成文件）；进度/警告/汇总走 stderr；
token 任何情况下不打印。退出码：0 成功，1 用法/配置错误，2 网络/接口错误。
`;

export function parseArgs(argv, env = {}) {
  const cfg = {
    mode: null,
    get: null,
    token: env.ONES_TOKEN || "",
    baseUrl: env.ONES_BASE_URL || "",
    teamID: env.ONES_TEAM_UUID || "",
    projectID: env.ONES_PROJECT_UUID || "",
    prefix: env.ONES_ISSUE_PREFIX || "",
    apiBase: env.ONES_API_BASE || "",
    urlTemplate: env.ONES_ISSUE_URL_TEMPLATE || "",
    text: "",
    limit: DEFAULT_LIMIT,
    maxPages: 20,
    format: "",
    timeoutMs: 15000,
    help: false,
  };
  const errors = [];
  const needValue = (name, assign) => {
    const v = argv[++i];
    if (v === undefined || v === "") errors.push(`${name} 需要一个值`);
    else assign(v);
  };
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    switch (a) {
      case "-h":
      case "--help":
        cfg.help = true;
        break;
      case "--filter":
        cfg.mode = "filter";
        break;
      case "--get":
        cfg.mode = "get";
        needValue("--get", (v) => { cfg.get = v; });
        break;
      case "--token":
        needValue("--token", (v) => { cfg.token = v; });
        break;
      case "--base-url":
        needValue("--base-url", (v) => { cfg.baseUrl = v; });
        break;
      case "--team":
        needValue("--team", (v) => { cfg.teamID = v; });
        break;
      case "--project":
        needValue("--project", (v) => { cfg.projectID = v; });
        break;
      case "--text":
        needValue("--text", (v) => { cfg.text = v; });
        break;
      case "--prefix":
        needValue("--prefix", (v) => { cfg.prefix = v; });
        break;
      case "--format":
        needValue("--format", (v) => {
          if (v !== "jsonl" && v !== "json") errors.push(`--format 只支持 jsonl 或 json，收到 ${v}`);
          else cfg.format = v;
        });
        break;
      case "--url-template":
        needValue("--url-template", (v) => { cfg.urlTemplate = v; });
        break;
      case "--api-base":
        needValue("--api-base", (v) => { cfg.apiBase = v; });
        break;
      case "--limit": {
        const n = Number(argv[++i]);
        if (!Number.isInteger(n) || n < 1) errors.push("--limit 需要正整数");
        else cfg.limit = Math.min(n, MAX_LIMIT);
        break;
      }
      case "--max-pages": {
        const n = Number(argv[++i]);
        if (!Number.isInteger(n) || n < 1) errors.push("--max-pages 需要正整数");
        else cfg.maxPages = n;
        break;
      }
      case "--timeout-ms": {
        const n = Number(argv[++i]);
        if (!Number.isInteger(n) || n < 1) errors.push("--timeout-ms 需要正整数（毫秒）");
        else cfg.timeoutMs = n;
        break;
      }
      default:
        errors.push(`未知参数 ${a}（--help 查看用法）`);
    }
    i += 1;
  }
  if (cfg.format === "") cfg.format = cfg.mode === "get" ? "json" : "jsonl";
  return { cfg, errors };
}

function configProblems(cfg) {
  const problems = [];
  if (cfg.mode === null) problems.push("请指定动作：--filter（拉列表）或 --get <id>（拉单条）");
  if (!cfg.token) problems.push("缺少访问令牌：设置 --token 或环境变量 ONES_TOKEN");
  if (!cfg.baseUrl) problems.push("缺少 ONES 地址：设置 --base-url 或环境变量 ONES_BASE_URL");
  if (!cfg.teamID) problems.push("缺少团队 ID：设置 --team 或环境变量 ONES_TEAM_UUID");
  return problems;
}

/**
 * CLI 入口（依赖可注入，供测试离线驱动）。
 * @returns {Promise<{ code: number, ir?: object|null, items?: object[], error?: OnesError }>}
 */
export async function runCli(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const writeOut = deps.stdout ?? ((s) => process.stdout.write(s));
  const writeErr = deps.stderr ?? ((s) => process.stderr.write(s));
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;

  const { cfg, errors } = parseArgs(argv, env);
  if (cfg.help) {
    writeOut(USAGE);
    return { code: 0 };
  }
  const problems = [...errors, ...configProblems(cfg)];
  if (problems.length) {
    writeErr(`参数/配置问题：\n- ${problems.join("\n- ")}\n\n${USAGE}`);
    return { code: 1 };
  }

  const ctx = {
    baseUrl: cfg.baseUrl,
    teamID: cfg.teamID,
    prefix: cfg.prefix,
    urlTemplate: cfg.urlTemplate || undefined,
  };
  const common = {
    token: cfg.token,
    baseUrl: cfg.baseUrl,
    apiBase: cfg.apiBase,
    teamID: cfg.teamID,
    timeoutMs: cfg.timeoutMs,
    fetchImpl,
    ctx,
  };
  try {
    if (cfg.mode === "get") {
      const ir = await getIssue(cfg.get, common);
      writeOut(JSON.stringify(ir, null, 2) + "\n");
      writeErr(`✔ 已获取 1 条，IR 校验通过。\n`);
      return { code: 0, ir };
    }
    const warnings = [];
    const { items, invalidCount, totalCount } = await listIssues({
      ...common,
      projectID: cfg.projectID,
      limit: cfg.limit,
      maxPages: cfg.maxPages,
      onWarn: (m) => warnings.push(m),
    });
    const picked = cfg.text ? items.filter((ir) => ir.title.includes(cfg.text)) : items;
    if (cfg.format === "json") writeOut(JSON.stringify(picked, null, 2) + "\n");
    else for (const ir of picked) writeOut(JSON.stringify(ir) + "\n");
    for (const m of warnings) writeErr(m + "\n");
    writeErr(`✔ 服务端共 ${totalCount ?? "?"} 条，输出 ${picked.length} 条 IR，${invalidCount} 条形状异常被跳过。\n`);
    return { code: 0, items: picked };
  } catch (err) {
    if (err instanceof OnesError) {
      writeErr(`✖ [${err.kind}] ${err.message}\n`);
      return { code: 2, error: err };
    }
    writeErr(`✖ 未预期错误：${err?.stack ?? err}\n`);
    return { code: 2 };
  }
}

/* 直接执行时才跑 CLI；被测试 import 时不执行（两边都归一成真实路径再比）。 */
const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();
if (isMain) {
  runCli(process.argv.slice(2))
    .then((r) => { process.exitCode = r.code; })
    .catch((err) => {
      process.stderr.write(`✖ 未预期错误：${err?.stack ?? err}\n`);
      process.exitCode = 2;
    });
}
