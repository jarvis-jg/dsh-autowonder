#!/usr/bin/env node
// Fold DSH session logs and attribute provider-reported token usage to tickets.
// usage: ELECTRON_RUN_AS_NODE=1 <electron> attrib.js [sessionsDir] [ticketsDir]
const fs = require("fs"), zlib = require("zlib"), path = require("path");
const SDIR = process.argv[2] || path.join(process.env.HOME, ".dsh/sessions/--Volumes-samsung-9100-pro-developer-ai-dsh-workspace--");
const TDIR = process.argv[3] || "/Volumes/samsung-9100-pro/developer/ai/dsh-workspace/tickets";

function load(d) { return zlib.zstdDecompressSync(fs.readFileSync(path.join(SDIR, d, "session.v4.jsonl.zstd"))).toString("utf8").split("\n").filter(Boolean).map(l => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean); }
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "K" : String(n);

// tickets from disk
const tickets = {};
for (const d of fs.readdirSync(TDIR)) {
  const f = path.join(TDIR, d, "TICKET.md"); if (!fs.existsSync(f)) continue;
  const fm = fs.readFileSync(f, "utf8").split("\n");
  const get = k => { const m = fm.find(l => l.startsWith(k + ":")); return m ? m.slice(k.length + 1).trim() : ""; };
  tickets[d] = { id: d, title: get("title"), status: get("status"), size: get("size"), squad: get("squad") };
}

// sessions
const S = {};
for (const d of fs.readdirSync(SDIR)) {
  if (!fs.existsSync(path.join(SDIR, d, "session.v4.jsonl.zstd"))) continue;
  const ev = load(d); const s = ev.find(e => e.type === "session"); if (!s) continue;
  let inTok = 0, outTok = 0, calls = 0, first = Infinity, last = 0; const models = {};
  for (const e of ev) {
    if (e.type === "request/context" && e.data) models[e.data.provider + "/" + e.data.model] = 1;
    if (e.type === "assistant/message" && e.data && e.data.usage) { const u = e.data.usage; inTok += u.inputTokens || 0; outTok += u.outputTokens || 0; calls++; first = Math.min(first, e.time); last = Math.max(last, e.time); }
  }
  S[s.id] = { id: s.id, origin: s.origin || "root", parent: s.parentSession, preset: s.agentPreset || "-", label: (ev.find(e => e.type === "subagent/descriptor") || {}).data?.label || "", inTok, outTok, calls, first: first === Infinity ? s.createdAt : first, last: last || s.createdAt, models: Object.keys(models), title: (ev.find(e => e.type === "session/title") || {}).data?.title || "" };
}

// ticket id from a label: full "WI-2026-0001" or short "WI-0011" (=> WI-2026-0011). Require word boundary to avoid WI-0123 etc.
function ticketOf(s) {
  let m = s.label.match(/\bWI-2026-(\d{4})\b/); if (m) return "WI-2026-" + m[1];
  m = s.label.match(/\bWI-(\d{4})\b/); if (m) return "WI-2026-" + m[1];
  return null;
}
// role from preset or label
function roleOf(s) {
  const p = s.preset.replace(/^dh-aw-/, ""); if (/^(pm|dev|reviewer|qa|release|dispatcher)$/.test(p)) return p;
  const l = s.label.toLowerCase();
  if (/\bpm\b|prd|clarif/i.test(l)) return "pm";
  if (/review|评审/i.test(l)) return "reviewer";
  if (/\bqa\b|testing|验收|测试/i.test(l)) return "qa";
  if (/release|合并|tag/i.test(l)) return "release";
  if (/\bdev\b|implement|design|plan|rework|返工/i.test(l)) return "dev";
  return "?";
}

const T = {}, others = [];
for (const s of Object.values(S)) {
  if (s.origin === "root") continue;
  const t = ticketOf(s);
  if (!t) { others.push(s); continue; }
  const r = T[t] ||= { id: t, sessions: [], inTok: 0, outTok: 0, calls: 0, roles: {}, first: Infinity, last: 0 };
  r.sessions.push(s); r.inTok += s.inTok; r.outTok += s.outTok; r.calls += s.calls; r.first = Math.min(r.first, s.first); r.last = Math.max(r.last, s.last);
  const role = roleOf(s); r.roles[role] = r.roles[role] || { n: 0, inTok: 0, outTok: 0, calls: 0 }; r.roles[role].n++; r.roles[role].inTok += s.inTok; r.roles[role].outTok += s.outTok; r.roles[role].calls += s.calls;
}

// root sessions: dispatcher sessions (title contains 工单/tickets) vs others
const roots = Object.values(S).filter(s => s.origin === "root");
const dispatcherRoots = roots.filter(s => /工单|tickets\//.test(s.title) || s.preset === "dh-aw-dispatcher");
const otherRoots = roots.filter(s => !dispatcherRoots.includes(s));

console.log(`sessions: ${Object.keys(S).length} = root ${roots.length} + child ${Object.values(S).length - roots.length}`);
console.log(`child: attributed ${Object.values(T).reduce((a, r) => a + r.sessions.length, 0)} | non-ticket ${others.length}\n`);

// ---- per ticket table (include tickets with zero usage) ----
console.log("== 每工单用量（子智能体 = 各岗位执行棒次） ==");
console.log("工单          规模 状态      棒次   输入      输出    调用  岗位拆分(输入K)                                              时间窗");
let ti = 0, to = 0, tc = 0, ts = 0;
const rows = [];
for (const id of Object.keys(tickets).sort()) {
  const t = tickets[id], r = T[id];
  if (!r) { rows.push([id, t.size || "-", t.status || "-", "0", "0", "0", "0", "(无用量记录)", "-"]); continue; }
  ti += r.inTok; to += r.outTok; tc += r.calls; ts += r.sessions.length;
  const roles = Object.entries(r.roles).sort((a, b) => b[1].inTok - a[1].inTok).map(([k, v]) => `${k} ${fmt(v.inTok)}`).join(" · ");
  rows.push([id, t.size || "-", t.status || "-", String(r.sessions.length), fmt(r.inTok), fmt(r.outTok), String(r.calls), roles, new Date(r.first).toISOString().slice(5, 16).replace("T", " ") + " → " + new Date(r.last).toISOString().slice(11, 16)]);
}
const w = [12, 4, 9, 5, 9, 8, 6];
rows.forEach(r => console.log(r[0].padEnd(w[0]), r[1].padEnd(w[1]), r[2].padEnd(w[2]), r[3].padStart(w[3]), r[4].padStart(w[4]), r[5].padStart(w[5]), r[6].padStart(w[6]), "  " + r[7].padEnd(48), r[8]));
console.log("合计".padEnd(12), "".padEnd(4), "".padEnd(9), String(ts).padStart(5), fmt(ti).padStart(9), fmt(to).padStart(8), String(tc).padStart(6));

// ---- totals ----
const sum = a => a.reduce((x, s) => x + s.inTok, 0), sumO = a => a.reduce((x, s) => x + s.outTok, 0), sumC = a => a.reduce((x, s) => x + s.calls, 0);
console.log("\n== 全部用量分类 ==");
console.log("工单执行（子智能体）   ", String(ts).padStart(3), "会话  in", fmt(ti).padStart(8), " out", fmt(to).padStart(8), " calls", String(tc).padStart(5));
console.log("调度员会话（根）       ", String(dispatcherRoots.length).padStart(3), "会话  in", fmt(sum(dispatcherRoots)).padStart(8), " out", fmt(sumO(dispatcherRoots)).padStart(8), " calls", String(sumC(dispatcherRoots)).padStart(5));
console.log("非工单子会话（读书等） ", String(others.length).padStart(3), "会话  in", fmt(sum(others)).padStart(8), " out", fmt(sumO(others)).padStart(8), " calls", String(sumC(others)).padStart(5));
console.log("其他根会话（聊天/IM等） ", String(otherRoots.length).padStart(3), "会话  in", fmt(sum(otherRoots)).padStart(8), " out", fmt(sumO(otherRoots)).padStart(8), " calls", String(sumC(otherRoots)).padStart(5));
const all = Object.values(S); console.log("总计                   ", String(all.length).padStart(3), "会话  in", fmt(sum(all)).padStart(8), " out", fmt(sumO(all)).padStart(8), " calls", String(sumC(all)).padStart(5));

// ---- per-ticket detail ----
console.log("\n== 工单明细（每棒） ==");
for (const id of Object.keys(T).sort()) {
  const r = T[id]; console.log(`\n${id}  ${tickets[id]?.title || ""}`);
  r.sessions.sort((a, b) => a.first - b.first).forEach(s => console.log(`   ${new Date(s.first).toISOString().slice(5, 16).replace("T", " ")}  ${roleOf(s).padEnd(9)} in ${fmt(s.inTok).padStart(8)} out ${fmt(s.outTok).padStart(7)} calls ${String(s.calls).padStart(3)}  preset=${s.preset.padEnd(16)} "${s.label}"`));
}

// ---- unmapped check ----
console.log("\n== 非工单子会话（前 12，按输入排序） ==");
others.sort((a, b) => b.inTok - a.inTok).slice(0, 12).forEach(s => console.log(`   in ${fmt(s.inTok).padStart(8)}  "${s.label}"`));

// write JSON for later reuse
const out = { generatedAt: new Date().toISOString(), tickets: Object.fromEntries(Object.entries(T).map(([k, r]) => [k, { ...r, sessions: r.sessions.map(s => ({ id: s.id, role: roleOf(s), preset: s.preset, label: s.label, inTok: s.inTok, outTok: s.outTok, calls: s.calls, first: s.first, last: s.last })) }])), meta: { tickets } };
fs.writeFileSync(path.join(__dirname, "..", "attrib-out.json"), JSON.stringify(out, null, 1));
console.log("\nwrote ticket-usage/attrib-out.json");
