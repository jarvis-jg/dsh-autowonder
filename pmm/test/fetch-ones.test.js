/**
 * pmm/test/fetch-ones.test.js — fetch-ones.mjs 离线测试（node:test，零真实网络）
 *
 * mock 的 ONES 响应形状均取自 ONES 开放平台公开文档样例（2026-12-27 查证）：
 *   - 列表：GET /openapi/v2/project/issues → { result:"SUCCESS", data:{ list:[...], pageInfo:{...} } }
 *   - 详情：GET /openapi/v2/project/issues/{id} → { result:"SUCCESS", data:{ ...issue, descriptionText } }
 *   - 401：{ result:"FAIL", errorCode:"Unauthorized", errorMsg:"Access token is invalid" }
 *
 * 运行：cd pmm && npm test   （或 node --test test/）
 */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normalizePriority,
  validateIR,
  toIR,
  buildIssueUrl,
  onesRequest,
  listIssues,
  getIssue,
  parseArgs,
  runCli,
  OnesError,
} from "../fetch-ones.mjs";

const SCHEMA = JSON.parse(
  readFileSync(new URL("../ir-schema.json", import.meta.url), "utf8"),
);

/* ------------------------------------------------ mock 工具 */

/** 按公开文档样例形状构造一条工作项。 */
function docIssue(overrides = {}) {
  return {
    id: "5f1b8a1b",
    title: "测试需求：登录",
    number: 1,
    assignee: { id: "5f1b8a1b", name: "test" },
    createTime: 1595555555,
    issueType: { id: "9c6d4c01", name: "需求" },
    creator: { id: "5f1b8a1b", name: "test" },
    priority: { id: "9c6d4c01", name: "高" },
    project: { id: "5f1b8a1b", name: "demo" },
    status: { id: "5f1b8a1b", name: "进行中", category: "in_progress" },
    ...overrides,
  };
}

function jsonRes(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

/** 可编程 mock fetch：按 match(url) 命中路由；记录每次调用。 */
function mockFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), headers: opts.headers ?? {} });
    const hit = routes.find((r) => r.match(String(url)));
    if (!hit) return jsonRes(404, { result: "FAIL", errorCode: "NotFound", errorMsg: "Not Found" });
    if (hit.throw) throw hit.throw;
    return jsonRes(hit.status ?? 200, hit.body);
  };
  fn.calls = calls;
  return fn;
}

const ENV = { ONES_TOKEN: "t-token", ONES_BASE_URL: "https://ones.example.com", ONES_TEAM_UUID: "team123" };

/* ------------------------------------------------ 优先级归一化 */

test("normalizePriority：常见 ONES 优先级名映射到 P0-P3", () => {
  assert.equal(normalizePriority("P0"), "P0");
  assert.equal(normalizePriority("p1"), "P1");
  assert.equal(normalizePriority("紧急"), "P0");
  assert.equal(normalizePriority("最高"), "P0");
  assert.equal(normalizePriority("高"), "P1");
  assert.equal(normalizePriority("High"), "P1");
  assert.equal(normalizePriority("中"), "P2");
  assert.equal(normalizePriority("Medium"), "P2");
  assert.equal(normalizePriority("低"), "P3");
  assert.equal(normalizePriority("  低  "), "P3");
});

test("normalizePriority：未知/缺失优先级诚实返回 null", () => {
  assert.equal(normalizePriority("神秘值"), null);
  assert.equal(normalizePriority("P9"), null);
  assert.equal(normalizePriority(""), null);
  assert.equal(normalizePriority(null), null);
  assert.equal(normalizePriority(undefined), null);
});

/* ------------------------------------------------ IR Schema 校验 */

test("validateIR：合法 IR 通过", () => {
  const ir = { id: "5f1b8a1b", title: "t", priority: "P1", descText: "", url: "https://x/y", status: "进行中" };
  assert.deepEqual(validateIR(ir), { valid: true, errors: [] });
});

test("validateIR：缺字段/多余字段/坏优先级/空 id 均被拒绝", () => {
  assert.equal(validateIR({ id: "x", priority: "P1", descText: "", url: null, status: null }).valid, false); // 缺 title
  const extra = { id: "x", title: "t", priority: "P1", descText: "", url: null, status: null, extra: 1 };
  const r1 = validateIR(extra);
  assert.equal(r1.valid, false);
  assert.ok(r1.errors.some((e) => e.includes("extra")));
  assert.equal(validateIR({ id: "x", title: "t", priority: "P9", descText: "", url: null, status: null }).valid, false);
  assert.equal(validateIR({ id: "", title: "t", priority: "P1", descText: "", url: null, status: null }).valid, false);
});

test("validateIR：null 允许出现在 priority/url/status（诚实降级）", () => {
  const ir = { id: "x", title: "t", priority: null, descText: "", url: null, status: null };
  assert.equal(validateIR(ir).valid, true);
  assert.equal(validateIR({ ...ir, descText: null }).valid, false); // descText 必须是字符串
});

/* ------------------------------------------------ toIR 字段映射 */

test("toIR：公开文档样例形状 → 合法 IR（六字段齐全且过 schema）", () => {
  const ctx = { baseUrl: "https://ones.example.com", teamID: "team123", prefix: "PRO" };
  const ir = toIR(docIssue(), ctx);
  assert.ok(ir, "形状良好时必须产出 IR");
  assert.deepEqual(ir, {
    id: "5f1b8a1b",
    title: "测试需求：登录",
    priority: "P1",
    descText: "", // 列表接口无描述字段 → 空串
    url: "https://ones.example.com/project/#/team/team123/issue/PRO-1",
    status: "进行中",
  });
  assert.equal(validateIR(ir).valid, true);
});

test("toIR：详情形状（含 descriptionText）→ descText 带出", () => {
  const detail = docIssue({ descriptionText: "作为用户，我希望能登录系统" });
  const ir = toIR(detail, { baseUrl: "https://ones.example.com", teamID: "t" });
  assert.equal(ir.descText, "作为用户，我希望能登录系统");
});

test("toIR：坏形状（缺 id / 缺 title / 非对象）→ IR null（不抛错）", () => {
  const ctx = { baseUrl: "https://x", teamID: "t" };
  assert.equal(toIR(null, ctx), null);
  assert.equal(toIR("str", ctx), null);
  assert.equal(toIR({ title: "没 id" }, ctx), null);
  assert.equal(toIR({ id: "x", priority: 1 }, ctx), null); // title 缺失
});

test("toIR：未知优先级 → priority=null，IR 仍合法", () => {
  const ir = toIR(docIssue({ priority: { id: "zz", name: "神秘等级" } }), { baseUrl: "https://x", teamID: "t" });
  assert.ok(ir);
  assert.equal(ir.priority, null);
  assert.equal(validateIR(ir).valid, true);
});

test("buildIssueUrl：缺 baseUrl 或模板为空串 → null", () => {
  assert.equal(buildIssueUrl(docIssue(), { teamID: "t" }), null);
  assert.equal(buildIssueUrl(docIssue(), { baseUrl: "https://x", teamID: "t", urlTemplate: "" }), null);
  assert.equal(buildIssueUrl(docIssue({ number: 7 }), { baseUrl: "https://x/", teamID: "t" }), "https://x/project/#/team/t/issue/5f1b8a1b");
});

/* ------------------------------------------------ HTTP 层（mock fetch） */

test("onesRequest：带 Bearer 头、query 拼接正确", async () => {
  const f = mockFetch([{ match: (u) => u.includes("/project/issues"), body: { result: "SUCCESS", data: { list: [], pageInfo: {} } } }]);
  await onesRequest("/project/issues", { baseUrl: "https://ones.example.com", token: "tk", query: { teamID: "team123", cursor: "" }, fetchImpl: f });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].headers.Authorization, "Bearer tk");
  assert.ok(f.calls[0].url.includes("https://ones.example.com/openapi/v2/project/issues"));
  assert.ok(f.calls[0].url.includes("teamID=team123"));
  assert.ok(!f.calls[0].url.includes("cursor="), "空 query 值不拼接");
});

test("onesRequest：401 → OnesError(kind=auth) 且信息面向人", async () => {
  const f = mockFetch([{
    match: () => true,
    status: 401,
    body: { result: "FAIL", errorCode: "Unauthorized", errorMsg: "Access token is invalid" },
  }]);
  await assert.rejects(
    () => onesRequest("/project/issues", { baseUrl: "https://x", token: "bad", fetchImpl: f }),
    (err) => err instanceof OnesError && err.kind === "auth" && err.message.includes("认证失败") && err.message.includes("401"),
  );
});

test("onesRequest：403/404/500 → 对应 kind 与人类可读提示", async () => {
  const mk = (status, kind, hint) => mockFetch([{ match: () => true, status, body: { result: "FAIL", errorMsg: "boom" } }]);
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", token: "t", fetchImpl: mk(403) }),
    (e) => e instanceof OnesError && e.kind === "forbidden",
  );
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", token: "t", fetchImpl: mk(404) }),
    (e) => e instanceof OnesError && e.kind === "notfound",
  );
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", token: "t", fetchImpl: mk(500) }),
    (e) => e instanceof OnesError && e.kind === "server",
  );
});

test("onesRequest：网络失败 → kind=network；超时 → kind=timeout", async () => {
  const net = mockFetch([{ match: () => true, throw: new TypeError("fetch failed") }]);
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", token: "t", fetchImpl: net }),
    (e) => e instanceof OnesError && e.kind === "network" && e.message.includes("网络请求失败"),
  );
  const abort = mockFetch([{ match: () => true, throw: Object.assign(new Error("aborted"), { name: "AbortError" }) }]);
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", token: "t", fetchImpl: abort }),
    (e) => e instanceof OnesError && e.kind === "timeout" && e.message.includes("超时"),
  );
});

test("onesRequest：HTTP 200 但 result=FAIL → kind=api；非 JSON → kind=shape", async () => {
  const f1 = mockFetch([{ match: () => true, status: 200, body: { result: "FAIL", errorCode: "X", errorMsg: "内部校验失败" } }]);
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", token: "t", fetchImpl: f1 }),
    (e) => e instanceof OnesError && e.kind === "api" && e.message.includes("内部校验失败"),
  );
  const f3 = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("not json"); }, text: async () => "<html>" });
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", token: "t", fetchImpl: f3 }),
    (e) => e instanceof OnesError && e.kind === "shape",
  );
});

test("onesRequest：缺 token / 缺 base-url → kind=usage（不发起请求）", async () => {
  await assert.rejects(
    () => onesRequest("/x", { baseUrl: "https://x", fetchImpl: mockFetch([]) }),
    (e) => e instanceof OnesError && e.kind === "usage",
  );
  await assert.rejects(
    () => onesRequest("/x", { token: "t", fetchImpl: mockFetch([]) }),
    (e) => e instanceof OnesError && e.kind === "usage",
  );
});

/* ------------------------------------------------ 列表翻页（cursor 分页） */

test("listIssues：跟随 cursor 翻页、汇总 IR、统计异常条数", async () => {
  const page1 = {
    result: "SUCCESS",
    data: {
      list: [docIssue({ id: "aaa", title: "需求A", number: 1 })],
      pageInfo: { count: 1, endCursor: "c1", hasNextPage: true, startCursor: "c0", totalCount: 2 },
    },
  };
  const page2 = {
    result: "SUCCESS",
    data: {
      list: [
        docIssue({ id: "bbb", title: "需求B", number: 2, priority: { id: "p", name: "紧急" } }),
        { noId: true }, // 坏形状 → 计数跳过
      ],
      pageInfo: { count: 2, endCursor: "c2", hasNextPage: false, totalCount: 2 },
    },
  };
  const f = mockFetch([
    { match: (u) => !u.includes("cursor="), body: page1 },
    { match: (u) => u.includes("cursor=c1"), body: page2 },
  ]);
  const warnings = [];
  const out = await listIssues({
    baseUrl: "https://ones.example.com",
    token: "tk",
    teamID: "team123",
    fetchImpl: f,
    onWarn: (m) => warnings.push(m),
  });
  assert.equal(f.calls.length, 2, "应恰好翻两页");
  assert.ok(f.calls[1].url.includes("cursor=c1"));
  assert.equal(out.items.length, 2);
  assert.equal(out.items[0].title, "需求A");
  assert.equal(out.items[1].priority, "P0");
  assert.equal(out.invalidCount, 1);
  assert.equal(out.totalCount, 2);
  for (const ir of out.items) assert.equal(validateIR(ir).valid, true);
  assert.ok(warnings.some((m) => m.includes("无法转为 IR")));
});

test("listIssues：响应缺 data.list → kind=shape 且提示贴回实际返回", async () => {
  const f = mockFetch([{ match: () => true, body: { result: "SUCCESS", data: { unexpected: true } } }]);
  await assert.rejects(
    () => listIssues({ baseUrl: "https://x", token: "t", teamID: "team", fetchImpl: f }),
    (e) => e instanceof OnesError && e.kind === "shape" && e.message.includes("data.list"),
  );
});

test("listIssues：缺 teamID → kind=usage", async () => {
  await assert.rejects(
    () => listIssues({ baseUrl: "https://x", token: "t", fetchImpl: mockFetch([]) }),
    (e) => e instanceof OnesError && e.kind === "usage",
  );
});

/* ------------------------------------------------ 单条详情 */

test("getIssue：详情含 descriptionText → descText 带出，IR 合法", async () => {
  const detail = { result: "SUCCESS", data: docIssue({ descriptionText: "支持手机号登录" }) };
  const f = mockFetch([{ match: (u) => u.includes("/project/issues/5f1b8a1b"), body: detail }]);
  const ir = await getIssue("5f1b8a1b", { baseUrl: "https://ones.example.com", token: "tk", teamID: "team123", fetchImpl: f });
  assert.equal(ir.descText, "支持手机号登录");
  assert.equal(ir.id, "5f1b8a1b");
  assert.ok(f.calls[0].url.includes("teamID=team123"));
  assert.equal(validateIR(ir).valid, true);
});

test("getIssue：data 被数组包裹（文档样例 quirk）也能兼容", async () => {
  const detail = { result: "SUCCESS", data: [docIssue({ descriptionText: "x" })] };
  const f = mockFetch([{ match: () => true, body: detail }]);
  const ir = await getIssue("5f1b8a1b", { baseUrl: "https://x", token: "t", teamID: "team", fetchImpl: f });
  assert.equal(ir.descText, "x");
});

test("getIssue：详情形状坏 → kind=shape", async () => {
  const f = mockFetch([{ match: () => true, body: { result: "SUCCESS", data: { foo: 1 } } }]);
  await assert.rejects(
    () => getIssue("id", { baseUrl: "https://x", token: "t", teamID: "team", fetchImpl: f }),
    (e) => e instanceof OnesError && e.kind === "shape",
  );
});

/* ------------------------------------------------ CLI 参数与端到端（注入 mock fetch） */

test("parseArgs：flag 覆盖 env；--limit 封顶 100；未知参数报错", () => {
  const { cfg, errors } = parseArgs(
    ["--filter", "--token", "cli-token", "--limit", "500"],
    { ONES_TOKEN: "env-token", ONES_LIMIT_DUMMY: "x" },
  );
  assert.equal(errors.length, 0);
  assert.equal(cfg.token, "cli-token");
  assert.equal(cfg.limit, 100);
  assert.equal(cfg.mode, "filter");
  assert.equal(cfg.format, "jsonl");
  const bad = parseArgs(["--nonsense"], {});
  assert.ok(bad.errors.some((e) => e.includes("--nonsense")));
});

test("parseArgs：--get 需要值", () => {
  const { errors } = parseArgs(["--get"], {});
  assert.ok(errors.some((e) => e.includes("--get")));
});

test("runCli：--filter 端到端（mock fetch）→ stdout 输出合法 JSONL，token 不出现在输出", async () => {
  const body = {
    result: "SUCCESS",
    data: {
      list: [docIssue({ id: "aaa", title: "需求A", number: 1 }), docIssue({ id: "bbb", title: "登录改造", number: 2, priority: { id: "p", name: "紧急" } })],
      pageInfo: { hasNextPage: false, totalCount: 2 },
    },
  };
  const f = mockFetch([{ match: () => true, body }]);
  let out = "", err = "";
  const r = await runCli(["--filter"], {
    env: ENV,
    fetchImpl: f,
    stdout: (s) => { out += s; },
    stderr: (s) => { err += s; },
  });
  assert.equal(r.code, 0);
  const lines = out.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  for (const ir of lines) assert.equal(validateIR(ir).valid, true);
  assert.ok(!out.includes("t-token") && !err.includes("t-token"), "token 绝不输出");
  assert.ok(err.includes("输出 2 条 IR"));
});

test("runCli：--text 关键字本地过滤", async () => {
  const body = {
    result: "SUCCESS",
    data: { list: [docIssue({ title: "需求A" }), docIssue({ title: "登录改造" })], pageInfo: { hasNextPage: false } },
  };
  let out = "";
  const r = await runCli(["--filter", "--text", "登录"], {
    env: ENV, fetchImpl: mockFetch([{ match: () => true, body }]),
    stdout: (s) => { out += s; }, stderr: () => {},
  });
  assert.equal(r.code, 0);
  const lines = out.trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].title, "登录改造");
});

test("runCli：--get 端到端 → 单 JSON 含描述", async () => {
  const f = mockFetch([{ match: () => true, body: { result: "SUCCESS", data: docIssue({ descriptionText: "详情描述" }) } }]);
  let out = "";
  const r = await runCli(["--get", "5f1b8a1b"], {
    env: ENV, fetchImpl: f,
    stdout: (s) => { out += s; }, stderr: () => {},
  });
  assert.equal(r.code, 0);
  const ir = JSON.parse(out);
  assert.equal(ir.descText, "详情描述");
  assert.equal(validateIR(ir).valid, true);
});

test("runCli：401 → 退出码 2，stderr 人类可读认证提示", async () => {
  const f = mockFetch([{ match: () => true, status: 401, body: { result: "FAIL", errorCode: "Unauthorized", errorMsg: "Access token is invalid" } }]);
  let err = "";
  const r = await runCli(["--filter"], {
    env: ENV, fetchImpl: f,
    stdout: () => {}, stderr: (s) => { err += s; },
  });
  assert.equal(r.code, 2);
  assert.ok(err.includes("认证失败"));
  assert.ok(err.includes("ONES_TOKEN"));
});

test("runCli：配置缺失 → 退出码 1 并列出缺什么", async () => {
  let err = "";
  const r = await runCli(["--filter"], {
    env: {}, fetchImpl: mockFetch([]),
    stdout: () => {}, stderr: (s) => { err += s; },
  });
  assert.equal(r.code, 1);
  assert.ok(err.includes("ONES_TOKEN") && err.includes("ONES_BASE_URL") && err.includes("ONES_TEAM_UUID"));
});

test("runCli：--help → 退出码 0，不发请求", async () => {
  let out = "";
  const f = mockFetch([{ match: () => { throw new Error("不应发起网络请求"); } }]);
  const r = await runCli(["--help"], { env: {}, fetchImpl: f, stdout: (s) => { out += s; }, stderr: () => {} });
  assert.equal(r.code, 0);
  assert.ok(out.includes("--filter"));
  assert.equal(f.calls.length, 0);
});
