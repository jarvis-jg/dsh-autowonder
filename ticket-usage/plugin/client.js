window.__ModuleLoader__.load({
  id: '@local/dsh-ticket-usage',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useMemo, useRef, useCallback } = React
    const h = React.createElement

    const PANEL_ID = 'ticket-usage'
    const LOCALE_NS = 'ticket-usage'
    const API_BASE = 'ticket-usage'
    const REFRESH_MS = 60_000
    const TREND_WINDOW = 14

    /* WI-2026-0072（0062-B）— DR-2 数据面适配：岗位图例=真实 ROLE_ORDER 六岗位（不是原型演示的 7 岗位）；
     * 配色=令牌透明度阶梯 tu-d1..d6（color-mix business-primary 100/85/72/60/48/36%），
     * 原 ROLE_COLOR 六枚硬编码 hex 移除（AC-12）。fold.js 的第 7 值 'other'（调度员会话）
     * 无阶梯槽位，仅在棒次行做文案兜底（role.other）。 */
    const ROLE_ORDER = ['pm', 'dev', 'reviewer', 'qa', 'release', 'direct']

    const DICT_ZH = {
      'page.title': '工单用量',
      'page.subtitle': '按工单归属每个岗位棒次的 token 用量（全局聚合全部注册工作区，数据来自会话日志里模型实际报告的用量）。调度员与非工单会话单列，不摊入工单。',
      'page.export': '导出 CSV',
      'page.exporting': '导出中…',
      'page.exportDisabled': '数据源重建中，暂不可导出',
      'page.refresh': '刷新',
      'page.retry': '重试',
      'badge.builtAt': '最近构建 · {t}',
      'badge.sourceOk': '数据源正常',
      'badge.sourceStale': '数据源重建中 · 显示上次构建',
      'badge.refreshFailed': '刷新失败 · 显示上次构建',
      'sort.label': '排序维度',
      'sort.total': '按总量',
      'sort.input': '按输入',
      'sort.output': '按输出',
      'sort.runs': '按棒次',
      'sort.id': '按工单号',
      'filter.hideZero': '隐藏无用量工单',
      'kpi.totalToken': '工单总 token',
      'kpi.totalSub': '{n} 个工单 · {r} 个棒次',
      'kpi.today': '今日',
      'kpi.todaySub': '{n} 次调用',
      'kpi.todayNone': '今日暂无',
      'kpi.io': '输入 / 输出',
      'kpi.ioSub': '{n} 次模型调用',
      'kpi.dispatcher': '调度员开销',
      'kpi.dispatcherSub': '占工单用量 {p}%',
      'trend.title': '近 14 天趋势',
      'trend.hint': '悬停查看当日明细',
      'trend.empty': '暂无按日数据',
      'trend.note': '趋势数据暂不可用（数据源重建中）· 页面其余区块正常显示',
      'trend.day': '{d} · 工单 {tk} · 调度 {dp} · 其他 {ot}',
      'detail.title': '工单明细',
      'detail.count': '{n} 张',
      'detail.hint': '点行或按 Enter/空格 展开岗位图例与棒次',
      'detail.legend': '岗位图例',
      'detail.empty': '暂无工单用量记录',
      'detail.th.ticket': '工单',
      'detail.th.size': '规模',
      'detail.th.status': '状态',
      'detail.th.runs': '棒次',
      'detail.th.input': '输入',
      'detail.th.output': '输出',
      'detail.th.roles': '岗位分布',
      'detail.th.calls': '调用',
      'detail.th.workspace': '工作区',
      'runs.head.time': '时间',
      'runs.head.role': '岗位',
      'runs.head.label': '会话标签',
      'runs.head.input': '输入',
      'runs.head.output': '输出',
      'runs.head.calls': '调用',
      'role.pm': '需求',
      'role.dev': '开发',
      'role.reviewer': '评审',
      'role.qa': '测试',
      'role.release': '发布',
      'role.direct': '直跑',
      'role.other': '其他',
      'nonticket.title': '非工单用量',
      'nonticket.dispatcher': '调度员会话',
      'nonticket.other': '非工单会话',
      'nonticket.otherSub': '读书、实验、聊天、IM',
      'nonticket.count': '{n} 个',
      'nonticket.note': '这些会话同时服务多个工单或不属于任何工单，无法精确归属，因此单独列出。',
      'foot.source': '数据源：{dir}',
      'foot.workspaces': '数据源：{n} 个工作区（全局聚合）',
      'foot.built': '最近构建 {t} · 耗时 {ms} ms · 本轮解析 {n} 个日志 · 缓存 {c} 条',
      'state.loading': '正在加载工单用量…',
      'state.error': '读取失败：{m}',
      'state.errorHint': '数据源暂时不可用，可稍后重试。',
      'state.empty': '暂无用量数据',
      'state.emptySub': '完成第一张工单后，这里会显示聚合用量与近 14 天趋势。',
      'glance.title': '工单用量',
      'glance.open': '打开工单用量',
      'glance.today': '工单 · 今日',
      'pathology.banner.title': '病理会话告警 · {n} 个（调用多、产出趋零——值守空转嫌疑）',
      'pathology.banner.sub': '仅告警不熔断 · 阈值：调用 ≥ {calls} 且每调用产出 < {out} token · 悬停看会话明细',
    }
    const DICT_EN = {
      'page.title': 'Ticket usage',
      'page.subtitle': 'Per-ticket token usage aggregated across all registered workspaces, as reported by model sessions; dispatcher and non-ticket sessions are listed separately.',
      'page.export': 'Export CSV',
      'page.exporting': 'Exporting…',
      'page.exportDisabled': 'Source rebuilding — export unavailable',
      'page.refresh': 'Refresh',
      'page.retry': 'Retry',
      'badge.builtAt': 'Built · {t}',
      'badge.sourceOk': 'Source OK',
      'badge.sourceStale': 'Source rebuilding · showing last build',
      'badge.refreshFailed': 'Refresh failed · showing last build',
      'sort.label': 'Sort dimension',
      'sort.total': 'By total',
      'sort.input': 'By input',
      'sort.output': 'By output',
      'sort.runs': 'By runs',
      'sort.id': 'By ticket ID',
      'filter.hideZero': 'Hide zero-usage tickets',
      'kpi.totalToken': 'Ticket tokens',
      'kpi.totalSub': '{n} tickets · {r} runs',
      'kpi.today': 'Today',
      'kpi.todaySub': '{n} calls',
      'kpi.todayNone': 'No data today',
      'kpi.io': 'Input / Output',
      'kpi.ioSub': '{n} model calls',
      'kpi.dispatcher': 'Dispatcher overhead',
      'kpi.dispatcherSub': '{p}% of ticket usage',
      'trend.title': '14-day trend',
      'trend.hint': 'Hover a day for details',
      'trend.empty': 'No daily data yet',
      'trend.note': 'Trend temporarily unavailable (source rebuilding) · other sections unaffected',
      'trend.day': '{d} · tickets {tk} · dispatcher {dp} · other {ot}',
      'detail.title': 'Ticket details',
      'detail.count': '{n} tickets',
      'detail.hint': 'Click a row or press Enter/Space to expand roles & runs',
      'detail.legend': 'Role legend',
      'detail.empty': 'No ticket usage yet',
      'detail.th.ticket': 'Ticket',
      'detail.th.size': 'Size',
      'detail.th.status': 'Status',
      'detail.th.runs': 'Runs',
      'detail.th.input': 'Input',
      'detail.th.output': 'Output',
      'detail.th.roles': 'Role mix',
      'detail.th.calls': 'Calls',
      'detail.th.workspace': 'Workspace',
      'runs.head.time': 'Time',
      'runs.head.role': 'Role',
      'runs.head.label': 'Session',
      'runs.head.input': 'Input',
      'runs.head.output': 'Output',
      'runs.head.calls': 'Calls',
      'role.pm': 'pm',
      'role.dev': 'dev',
      'role.reviewer': 'reviewer',
      'role.qa': 'qa',
      'role.release': 'release',
      'role.direct': 'direct',
      'role.other': 'other',
      'nonticket.title': 'Non-ticket usage',
      'nonticket.dispatcher': 'Dispatcher sessions',
      'nonticket.other': 'Non-ticket sessions',
      'nonticket.otherSub': 'reading, experiments, chat, IM',
      'nonticket.count': '{n}',
      'nonticket.note': 'These sessions serve multiple tickets or none at all and cannot be attributed; they are listed separately.',
      'foot.source': 'Source: {dir}',
      'foot.workspaces': 'Source: {n} workspaces (global)',
      'foot.built': 'Built {t} · {ms} ms · {n} logs scanned · {c} cached',
      'state.loading': 'Loading ticket usage…',
      'state.error': 'Failed to read: {m}',
      'state.errorHint': 'The data source is temporarily unavailable; try again shortly.',
      'state.empty': 'No usage data yet',
      'state.emptySub': 'Aggregated usage and the 14-day trend appear here once the first ticket has runs.',
      'glance.title': 'Ticket usage',
      'glance.open': 'Open ticket usage',
      'glance.today': 'tickets · today',
      'pathology.banner.title': 'Pathological sessions · {n} (many calls, near-zero output — duty-loop suspicion)',
      'pathology.banner.sub': 'Warning only, no enforcement · threshold: calls >= {calls} and output/call < {out} tokens · hover for session details',
    }

    /* 契约（design-base-contract.md §1–§5）：row1 恒 nowrap（页题 18px/600 + 副标题 13px），
     * row2 可换行；按钮 32/下拉 30/圆角 8、卡圆角 12；字号阶梯 24/18/14/13/12；
     * 仅 16 枚 --dsw-alias-* 令牌 + color-mix 派生；断点 1279/767（现状 760 收敛）。 */
    const STYLES = `
.tu-page {
  height: 100%; overflow-y: auto;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  padding: calc(20px + var(--dsh-frame-top-clearance, 0px)) 24px 40px;
  box-sizing: border-box; font-family: inherit;
}
.tu-container { max-width: 1240px; margin: 0 auto; }
.tu-row1 { display: flex; flex-wrap: nowrap; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; }
.tu-titleblock { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex: 0 1 auto; }
.tu-title { margin: 0; font-size: 18px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.tu-sub { margin: 0; font-size: 13px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; flex-shrink: 2; }
.tu-actions { display: inline-flex; gap: 8px; flex: none; }
.tu-row2 { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 10px; }
.tu-badges { display: flex; gap: 8px; flex-wrap: wrap; min-width: 0; }
.tu-controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-left: auto; }
.tu-btn {
  height: 32px; padding: 0 13px; border-radius: 8px; font-size: 13px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary); white-space: nowrap; display: inline-flex; align-items: center; gap: 6px;
}
.tu-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.tu-btn:focus-visible, .tu-row:focus-visible, .tu-tcol:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.tu-btn:disabled { opacity: .45; cursor: not-allowed; background: var(--dsw-alias-bg-layer-1); }
.tu-select {
  height: 30px; border-radius: 8px; font-size: 12px; padding: 0 8px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
}
.tu-select:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
.tu-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); cursor: pointer; user-select: none; white-space: nowrap; }
.tu-check input { accent-color: var(--dsw-alias-state-business-primary); }
.tu-pill {
  display: inline-flex; align-items: center; gap: 5px; font-size: 12px; padding: 2px 9px; border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-layer-1); white-space: nowrap;
}
.tu-pill i { width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-state-idle-primary); }
.tu-pill--ok i { background: var(--dsw-alias-state-success-primary); }
.tu-pill--quiet { background: var(--dsw-alias-bg-layer-2); }
.tu-kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-top: 14px; }
.tu-kpi { padding: 9px 14px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.tu-kpi-label { font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tu-kpi-value { font-size: 24px; font-weight: 600; line-height: 1.2; margin-top: 3px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tu-kpi-sub { font-size: 12px; color: var(--dsw-alias-label-tertiary); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tu-sec { margin-top: 16px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.tu-sec-head { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex-wrap: wrap; }
.tu-sec-title { font-size: 14px; font-weight: 600; }
.tu-sec-count { font-size: 12px; color: var(--dsw-alias-label-secondary); font-weight: 400; }
.tu-sec-body { padding: 12px 14px; }
.tu-trend-wrap { position: relative; padding: 6px 2px 0; }
.tu-trend { display: flex; align-items: stretch; gap: 6px; height: 190px; }
.tu-tcol { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; cursor: default; }
.tu-tcol:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, transparent); }
.tu-seg { display: block; background: var(--dsw-alias-state-business-primary); border-radius: 3px 3px 0 0; }
.tu-tcol:hover .tu-seg, .tu-tcol:focus-visible .tu-seg { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 82%, var(--dsw-alias-bg-base)); }
.tu-tlabels { display: flex; gap: 6px; margin-top: 6px; }
.tu-tlabel { flex: 1; text-align: center; font-size: 12px; color: var(--dsw-alias-label-caption); white-space: nowrap; overflow: hidden; }
.tu-tip {
  position: absolute; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px; padding: 6px 10px; font-size: 12px; color: var(--dsw-alias-label-primary);
  pointer-events: none; transform: translate(-50%, -100%); white-space: nowrap; z-index: 5;
  box-shadow: 0 4px 14px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent);
}
.tu-trend-note { border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; padding: 34px 16px; text-align: center; font-size: 13px; color: var(--dsw-alias-label-tertiary); }
.tu-table-scroll { overflow-x: auto; }
.tu-table { width: 100%; border-collapse: collapse; font-size: 13px; min-width: 820px; }
.tu-table th {
  text-align: left; font-weight: 500; font-size: 12px; color: var(--dsw-alias-label-secondary);
  padding: 9px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2); white-space: nowrap;
}
.tu-table td { padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2); vertical-align: middle; }
.tu-table tr:last-child td { border-bottom: none; }
.tu-row { cursor: pointer; }
.tu-row:hover td, .tu-row--open td { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, transparent); }
.tu-row:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }
.tu-id { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--dsw-alias-label-primary); white-space: nowrap; }
.tu-title-cell { font-size: 12px; color: var(--dsw-alias-label-tertiary); max-width: 230px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tu-ws { display: block; font-size: 12px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 180px; }
.tu-badge {
  display: inline-block; font-size: 12px; line-height: 18px; padding: 0 8px; border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); white-space: nowrap;
}
.tu-badge--active {
  color: var(--dsw-alias-state-business-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent);
}
.tu-badge--blocked {
  color: var(--dsw-alias-state-error-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent);
}
.tu-badge--done {
  color: var(--dsw-alias-state-success-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent);
}
.tu-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tu-dist { display: flex; height: 10px; border-radius: 5px; overflow: hidden; background: var(--dsw-alias-bg-layer-2); width: 140px; min-width: 110px; }
.tu-dist i, .tu-dist span { height: 100%; display: block; }
.tu-d1 { background: var(--dsw-alias-state-business-primary); }
.tu-d2 { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 85%, transparent); }
.tu-d3 { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 72%, transparent); }
.tu-d4 { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 60%, transparent); }
.tu-d5 { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 48%, transparent); }
.tu-d6 { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 36%, transparent); }
.tu-detail td { padding: 0 !important; background: color-mix(in srgb, var(--dsw-alias-bg-base) 55%, var(--dsw-alias-bg-layer-1)); }
.tu-detail-inner { display: flex; flex-direction: column; gap: 10px; padding: 10px 14px 12px 12px; }
.tu-dsec-label { font-size: 12px; color: var(--dsw-alias-label-secondary); text-transform: uppercase; letter-spacing: .04em; margin-bottom: 6px; }
.tu-legend { display: inline-flex; flex-wrap: wrap; gap: 12px; }
.tu-legend-item { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tu-legend-item i { width: 10px; height: 10px; border-radius: 3px; }
.tu-run {
  display: grid; grid-template-columns: 64px 52px 1fr 90px 80px 60px; gap: 10px; align-items: center;
  padding: 6px 8px; border-radius: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary);
}
.tu-run:hover { background: color-mix(in srgb, var(--dsw-alias-bg-layer-2) 55%, transparent); }
.tu-run-head { color: var(--dsw-alias-label-secondary); font-size: 11px; padding: 4px 8px; }
.tu-run-label { color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tu-role { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.tu-role i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; background: var(--dsw-alias-label-tertiary); }
.tu-mini-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 14px; font-size: 13px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex-wrap: wrap; }
.tu-mini-row .lab { display: inline-flex; gap: 8px; align-items: center; min-width: 0; }
.tu-mini-dot { width: 10px; height: 10px; border-radius: 3px; display: inline-block; flex: none; }
.tu-mini-dot--solid { background: var(--dsw-alias-state-business-primary); }
.tu-mini-dot--soft { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 45%, transparent); }
.tu-note { padding: 10px 14px 12px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-tertiary); }
.tu-meta { font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.tu-meta-foot { margin-top: 14px; font-size: 12px; color: var(--dsw-alias-label-caption); display: flex; flex-wrap: wrap; gap: 4px 16px; }
.tu-empty { padding: 32px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.tu-sk { height: 64px; border-radius: 12px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); animation: tu-pulse 1.2s ease-in-out infinite; }
.tu-sk--tall { height: 210px; }
.tu-sk--short { height: 52px; }
@keyframes tu-pulse { 0%, 100% { opacity: .5; } 50% { opacity: .95; } }
.tu-state-empty { text-align: center; padding: 56px 20px; color: var(--dsw-alias-label-secondary); }
.tu-state-empty .ring { width: 44px; height: 44px; border-radius: 50%; border: 2px dashed var(--dsw-alias-border-l2); margin: 0 auto 14px; }
.tu-state-empty .t { font-size: 13px; }
.tu-state-empty .s { font-size: 12px; color: var(--dsw-alias-label-tertiary); margin-top: 6px; }
.tu-state-error {
  margin-top: 16px; border-radius: 12px; padding: 26px 20px; text-align: center;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent);
}
.tu-state-error .t { font-size: 13px; color: var(--dsw-alias-label-primary); }
.tu-state-error .s { font-size: 12px; color: var(--dsw-alias-label-tertiary); margin-top: 6px; }
.tu-state-error .tu-btn { margin-top: 14px; }
/* WI-2026-0138 — 病理会话横幅（0045 aw-warn 令牌式样：warn 色 + 8% color-mix，对照 0047 tu-banner 先例）。 */
.tu-banner--pathology {
  margin-top: 14px; border-radius: 12px; padding: 10px 14px; font-size: 13px; line-height: 1.5;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);
  color: var(--dsw-alias-label-primary);
}
.tu-banner--pathology .t { font-weight: 600; color: var(--dsw-alias-state-warn-primary); }
.tu-banner--pathology .s { font-size: 12px; color: var(--dsw-alias-label-tertiary); margin-top: 2px; }
@media (max-width: 1279px) { .tu-kpis { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 767px) {
  .tu-page { padding: calc(16px + var(--dsh-frame-top-clearance, 0px)) 16px 32px; }
  .tu-run { grid-template-columns: 56px 44px 1fr 70px 64px; }
  .tu-run .tu-num:last-child { display: none; }
  .tu-tlabels .tu-tlabel:nth-child(odd) { visibility: hidden; }
  .tu-table { min-width: 640px; }
}
`

    function fmtTokens(n) {
      const v = Number(n) || 0
      if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B'
      if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M'
      if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K'
      return String(v)
    }
    function fmtFull(n) {
      return (Number(n) || 0).toLocaleString('en-US')
    }
    function fmtTime(ms) {
      if (!ms) return '—'
      const d = new Date(ms)
      const pad = (x) => String(x).padStart(2, '0')
      return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    }

    /* ───────── WI-2026-0072 — 渲染逻辑纯函数（本票新增，node --test 覆盖）─────────
     * 五态机 / CSV 三态 / 趋势单系列 / 岗位阶梯 / 隐藏零用量 / 状态徽章 / KPI 数值。
     * 排序原语见下一节（0021 起的 __pure，本票零改动）。 */
    function uiState({ loading, error, data } = {}) {
      if (loading) return 'loading'
      if (error) return data ? 'degraded' : 'error'
      const tickets = Array.isArray(data?.tickets) ? data.tickets : null
      if (!tickets || tickets.length === 0) return 'empty'
      return 'ok'
    }
    function csvState({ data, busy, error } = {}) {
      const tickets = Array.isArray(data?.tickets) ? data.tickets : null
      if (error || !tickets || tickets.length === 0) return 'disabled'
      return busy ? 'busy' : 'idle'
    }
    function trendBars(days, window = TREND_WINDOW) {
      const list = Array.isArray(days) ? days : []
      const visible = list.slice(-window)
      const max = Math.max(1, ...visible.map((d) => Number(d?.ticketTokens) || 0))
      const bars = visible.map((d) => {
        const tokens = Number(d?.ticketTokens) || 0
        return {
          date: String(d?.date || ''),
          tokens,
          dispatcherTokens: Number(d?.dispatcherTokens) || 0,
          otherTokens: Number(d?.otherTokens) || 0,
          ticketCalls: Number(d?.ticketCalls) || 0,
          pct: Math.max((tokens / max) * 100, 2),
        }
      })
      return { bars, max }
    }
    function roleLadder(roles) {
      const items = ROLE_ORDER
        .filter((r) => roles?.[r])
        .map((r) => ({ role: r, tokens: Number(roles[r]?.inputTokens) || 0 }))
      const sum = items.reduce((a, i) => a + i.tokens, 0)
      for (const i of items) i.pct = sum ? Math.round((i.tokens / sum) * 100) : 0
      const barSegs = items.filter((i) => i.tokens > 0).map((i) => [i.role, i.tokens])
      return { items, barSegs }
    }
    function roleLadderClass(role) {
      const i = ROLE_ORDER.indexOf(role)
      return i >= 0 ? `tu-d${i + 1}` : ''
    }
    function visibleTickets(list, hideZero) {
      const src = Array.isArray(list) ? list : []
      return hideZero ? src.filter((t) => Array.isArray(t?.runs) && t.runs.length > 0) : [...src]
    }
    function statusKind(status) {
      const s = String(status || '').toLowerCase()
      if (s === 'done') return 'done'
      if (s === 'blocked') return 'blocked'
      if (['intake', 'clarifying', 'planning', 'implementing', 'reviewing', 'testing', 'releasing'].includes(s)) return 'active'
      return ''
    }
    function kpiFacts(data, now = new Date()) {
      const s = data?.summary || {}
      const tickets = Array.isArray(data?.tickets) ? data.tickets : []
      const days = Array.isArray(data?.days) ? data.days : []
      const pad = (x) => String(x).padStart(2, '0')
      const todayKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
      const totalTicketTokens = (Number(s.ticketInputTokens) || 0) + (Number(s.ticketOutputTokens) || 0)
      const ticketCount = tickets.filter((t) => Array.isArray(t?.runs) && t.runs.length > 0).length
      const todayRow = days.find((d) => d?.date === todayKey)
      const dispatcherPct = totalTicketTokens ? Math.round(((Number(s.dispatcherTokens) || 0) / totalTicketTokens) * 100) : null
      return { summary: s, totalTicketTokens, ticketCount, todayRow, dispatcherPct }
    }

    /* ───────── WI-2026-0101 — 工作区维度（node --test 覆盖）─────────
     * 多工作区聚合（workspaces.length > 1）时明细表加「工作区」列、脚注显工作区数；
     * 单工作区/旧快照（无 workspaces 字段）UI 完全不变（AC2 兼容）。 */
    function workspaceDim(data) {
      return Array.isArray(data?.workspaces) && data.workspaces.length > 1
    }
    function workspaceCell(t) {
      const v = t?.workspace
      return v == null ? '' : String(v)
    }

    /* ───────── WI-2026-0138 — 病理会话横幅（node --test 覆盖 + lib/pathology.js drift 锁）─────────
     * 单一事实源在 lib/pathology.js 的 pathologyConfig/pathologyBannerView；DSH web 模块加载器
     * 无相对 require，client 无法 import lib——此处为内联副本，test/pathology.test.js 的 drift
     * 用例在夹具上锁行为一致。横幅=仅告警（warning 档默认），强制熔断属宿主层不在插件面。 */
    const PATHOLOGY_DEFAULTS_COPY = { minCalls: 30, maxOutputPerCall: 50, mode: 'warning' }
    function pathologyConfigCopy(raw) {
      const src = raw && typeof raw === 'object' ? raw : {}
      const minCalls = Number(src.minCalls)
      const out = Number(src.maxOutputPerCall)
      return {
        minCalls: Number.isInteger(minCalls) && minCalls >= 1 ? minCalls : PATHOLOGY_DEFAULTS_COPY.minCalls,
        maxOutputPerCall: Number.isFinite(out) && out >= 1 ? out : PATHOLOGY_DEFAULTS_COPY.maxOutputPerCall,
        mode: (src.mode === 'off' || src.mode === 'warning') ? src.mode : PATHOLOGY_DEFAULTS_COPY.mode,
      }
    }
    function pathologyBannerView(pathology) {
      if (!pathology || typeof pathology !== 'object') return null
      if (pathology.mode === 'off') return null
      const sessions = Array.isArray(pathology.sessions) ? pathology.sessions : []
      if (sessions.length === 0) return null
      return {
        count: sessions.length,
        mode: pathology.mode || 'warning',
        config: pathologyConfigCopy(pathology.config),
        sessions,
      }
    }
    function pathologyTip(view) {
      return (Array.isArray(view?.sessions) ? view.sessions : [])
        .map((s) => `${String(s?.id || '').slice(0, 8)} · ${s?.label || s?.preset || s?.workspace || ''} · calls=${s?.calls} · out=${s?.outputTokens} (~${s?.outputPerCall}/call)`)
        .join('\n')
    }

    /* ───────── WI-2026-0021 V-f — ticket-list sort primitives (client copy) ─────────
     * The DSH web module loader has no relative `require`, so client.js cannot import
     * lib/sort.js (the node-tested single source of truth). Below are its inline copies,
     * exposed as `__pure` on the plugin definition; test/sort.test.js drift-checks lib vs
     * client on a fixed fixture — keep the two in sync. */
    const SORT_KEYS = ['total', 'input', 'output', 'runs', 'id']
    const DEFAULT_SORT_KEY = 'input'
    function usageTotal(t) {
      return (Number(t && t.inputTokens) || 0) + (Number(t && t.outputTokens) || 0)
    }
    function normalizeSortKey(v, fallback = DEFAULT_SORT_KEY) {
      return SORT_KEYS.includes(v) ? v : fallback
    }
    function compareTicketUsage(a, b, sortKey) {
      if (sortKey === 'id') return String(a && a.id).localeCompare(String(b && b.id))
      if (sortKey === 'output') return (Number(b && b.outputTokens) || 0) - (Number(a && a.outputTokens) || 0)
      if (sortKey === 'runs') {
        const ra = Array.isArray(a && a.runs) ? a.runs.length : 0
        const rb = Array.isArray(b && b.runs) ? b.runs.length : 0
        return rb - ra
      }
      if (sortKey === 'total') return usageTotal(b) - usageTotal(a)
      return (Number(b && b.inputTokens) || 0) - (Number(a && a.inputTokens) || 0)
    }
    function sortTicketRows(list, sortKey) {
      const src = Array.isArray(list) ? list : []
      return [...src].sort((x, y) => compareTicketUsage(x, y, sortKey))
    }

    async function apiGet(path) {
      const res = await fetch(`${API_BASE}${path}`, { credentials: 'same-origin' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      return data
    }

    function RoleBar({ roles, total, tr }) {
      const { barSegs } = roleLadder(roles)
      return h('div', { className: 'tu-dist', title: barSegs.map(([r, v]) => `${tr('role.' + r)} ${fmtTokens(v)}`).join(' · ') },
        barSegs.map(([r, v]) => h('span', { key: r, className: roleLadderClass(r), style: { width: `${(v / (total || 1)) * 100}%` } })))
    }

    function RoleLegend({ roles, tr }) {
      const { items } = roleLadder(roles)
      return h('span', { className: 'tu-legend', title: items.map((i) => `${tr('role.' + i.role)} ${fmtTokens(i.tokens)}`).join(' · ') },
        items.map((i) => h('span', { key: i.role, className: 'tu-legend-item' },
          h('i', { className: roleLadderClass(i.role) }),
          `${tr('role.' + i.role)} ${i.pct}%`)))
    }

    /* DR-2：趋势=单系列（工单 token/日），悬停/聚焦显当日明细（调度/其他来自 days[] 现有字段）。 */
    function TrendChart({ days, tr }) {
      const { bars } = useMemo(() => trendBars(days), [days])
      const [tip, setTip] = useState(null)
      const wrapRef = useRef(null)
      if (!bars.length) return h('div', { className: 'tu-empty' }, tr('trend.empty'))
      const tipText = (b) => tr('trend.day')
        .replace('{d}', b.date)
        .replace('{tk}', fmtTokens(b.tokens))
        .replace('{dp}', fmtTokens(b.dispatcherTokens))
        .replace('{ot}', fmtTokens(b.otherTokens))
      const show = (b, el) => {
        const wr = wrapRef.current ? wrapRef.current.getBoundingClientRect() : null
        const cr = el.getBoundingClientRect()
        const x = wr ? Math.max(70, Math.min(cr.left - wr.left + cr.width / 2, wr.width - 70)) : 0
        const y = wr ? cr.top - wr.top - 8 : 0
        setTip({ text: tipText(b), x, y })
      }
      const hide = () => setTip(null)
      return h('div', { className: 'tu-trend-wrap', ref: wrapRef },
        h('div', { className: 'tu-trend' },
          bars.map((b) => h('div', {
            key: b.date,
            className: 'tu-tcol',
            tabIndex: 0,
            'aria-label': tipText(b),
            onMouseEnter: (e) => show(b, e.currentTarget),
            onMouseLeave: hide,
            onFocus: (e) => show(b, e.currentTarget),
            onBlur: hide,
          }, h('span', { className: 'tu-seg', style: { height: `${b.pct}%` } })))),
        h('div', { className: 'tu-tlabels' }, bars.map((b) => h('span', { key: b.date, className: 'tu-tlabel' }, b.date.slice(5)))),
        tip ? h('div', { className: 'tu-tip', style: { left: tip.x, top: tip.y } }, tip.text) : null)
    }

    function RunList({ runs, tr }) {
      const sorted = [...(Array.isArray(runs) ? runs : [])].sort((a, b) => (a.first || 0) - (b.first || 0))
      return h('div', { className: 'tu-runs' },
        h('div', { className: 'tu-run tu-run-head' },
          tr('runs.head.time'), tr('runs.head.role'), tr('runs.head.label'),
          h('span', { className: 'tu-num' }, tr('runs.head.input')),
          h('span', { className: 'tu-num' }, tr('runs.head.output')),
          h('span', { className: 'tu-num' }, tr('runs.head.calls'))),
        sorted.map((r) =>
          h('div', { key: r.id, className: 'tu-run', title: r.id },
            h('span', null, fmtTime(r.first)),
            h('span', { className: 'tu-role' }, h('i', { className: roleLadderClass(r.role) }), tr('role.' + r.role) || r.role),
            h('span', { className: 'tu-run-label', title: r.label }, r.label || r.id),
            h('span', { className: 'tu-num' }, fmtTokens(r.inputTokens)),
            h('span', { className: 'tu-num' }, fmtTokens(r.outputTokens)),
            h('span', { className: 'tu-num' }, String(r.calls)))))
    }

    function LoadingSkeleton() {
      return [
        h('div', { className: 'tu-kpis', key: 'k' },
          h('div', { className: 'tu-sk' }), h('div', { className: 'tu-sk' }), h('div', { className: 'tu-sk' }), h('div', { className: 'tu-sk' })),
        h('div', { className: 'tu-sec', key: 't' }, h('div', { className: 'tu-sec-body' }, h('div', { className: 'tu-sk tu-sk--tall' }))),
        h('div', { className: 'tu-sec', key: 'd' }, h('div', { className: 'tu-sec-body' },
          h('div', { className: 'tu-sk tu-sk--short' }), h('div', { style: { height: 10 } }),
          h('div', { className: 'tu-sk tu-sk--short' }), h('div', { style: { height: 10 } }),
          h('div', { className: 'tu-sk tu-sk--short' }))),
      ]
    }

    /* AC-8 区块顺序固定：KPI → 近 14 天趋势 → 工单明细表 → 非工单用量 → 元信息脚注。 */
    function TicketUsagePage({ tr }) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [openId, setOpenId] = useState(null)
      const [sortKey, setSortKey] = useState('input')
      const [hideZero, setHideZero] = useState(true)
      const [csvBusy, setCsvBusy] = useState(false)
      const visibleRef = useRef(true)

      const load = useCallback(async (force) => {
        try {
          const d = await apiGet(`/summary${force ? '?refresh=1' : ''}`)
          setData(d)
          setError(null)
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e))
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => {
        load(false)
        const onVis = () => { visibleRef.current = document.visibilityState === 'visible' }
        document.addEventListener('visibilitychange', onVis)
        const timer = setInterval(() => { if (visibleRef.current) load(false) }, REFRESH_MS)
        return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(timer) }
      }, [load])

      const ui = uiState({ loading, error, data })
      const rows = useMemo(() => sortTicketRows(visibleTickets(data?.tickets, hideZero), sortKey), [data, sortKey, hideZero]) // WI-2026-0021 V-f: canonical pure sorter
      const facts = useMemo(() => kpiFacts(data), [data])
      const s = facts.summary
      const csv = csvState({ data, busy: csvBusy, error })
      const wsDim = workspaceDim(data)
      // WI-2026-0138：病理会话横幅视图（warning 档命中才有数据；off/无命中 → null 不渲染）。
      const pathologyView = useMemo(() => pathologyBannerView(data?.pathology), [data])

      const exportCsv = useCallback(() => {
        if (csvState({ data, busy: csvBusy, error }) !== 'idle') return
        setCsvBusy(true)
        try {
          const a = document.createElement('a')
          a.href = `${API_BASE}/export.csv`
          document.body.appendChild(a)
          a.click()
          a.remove()
        } finally {
          setTimeout(() => setCsvBusy(false), 900)
        }
      }, [data, csvBusy, error])

      const titleBlock = h('div', { className: 'tu-titleblock' },
        h('h1', { className: 'tu-title' }, tr('page.title')),
        h('p', { className: 'tu-sub' }, tr('page.subtitle')))
      const pageActions = h('div', { className: 'tu-actions' },
        h('button', {
          type: 'button', className: 'tu-btn',
          disabled: csv !== 'idle',
          title: csv === 'disabled' ? tr('page.exportDisabled') : undefined,
          onClick: exportCsv,
        }, csv === 'busy' ? tr('page.exporting') : tr('page.export')),
        h('button', { type: 'button', className: 'tu-btn', onClick: () => load(true) }, tr('page.refresh')))
      const sourcePill = ui === 'degraded'
        ? h('span', { className: 'tu-pill tu-pill--quiet', title: error || undefined }, h('i', null), tr('badge.sourceStale'))
        : ui === 'error'
          ? h('span', { className: 'tu-pill tu-pill--quiet', title: error || undefined }, h('i', null), tr('badge.refreshFailed'))
          : h('span', { className: 'tu-pill tu-pill--ok' }, h('i', null), tr('badge.sourceOk'))
      const badges = h('div', { className: 'tu-badges' },
        h('span', { className: 'tu-pill' }, h('i', null), tr('badge.builtAt').replace('{t}', fmtTime(data?.generatedAt))),
        sourcePill)
      const controls = h('div', { className: 'tu-controls' },
        h('label', { className: 'tu-check' },
          h('input', { type: 'checkbox', checked: hideZero, onChange: (e) => setHideZero(e.target.checked) }),
          tr('filter.hideZero')),
        h('select', { className: 'tu-select', value: sortKey, onChange: (e) => setSortKey(e.target.value), 'aria-label': tr('sort.label') },
          h('option', { value: 'total' }, tr('sort.total')),
          h('option', { value: 'input' }, tr('sort.input')),
          h('option', { value: 'output' }, tr('sort.output')),
          h('option', { value: 'runs' }, tr('sort.runs')),
          h('option', { value: 'id' }, tr('sort.id'))))

      const kpis = h('div', { className: 'tu-kpis' },
        h('div', { className: 'tu-kpi' },
          h('div', { className: 'tu-kpi-label' }, tr('kpi.totalToken')),
          h('div', { className: 'tu-kpi-value' }, fmtTokens(facts.totalTicketTokens)),
          h('div', { className: 'tu-kpi-sub' }, tr('kpi.totalSub').replace('{n}', facts.ticketCount).replace('{r}', s.ticketSessions ?? '—'))),
        h('div', { className: 'tu-kpi' },
          h('div', { className: 'tu-kpi-label' }, tr('kpi.today')),
          h('div', { className: 'tu-kpi-value' }, facts.todayRow ? fmtTokens(facts.todayRow.ticketTokens) : '—'),
          h('div', { className: 'tu-kpi-sub' }, facts.todayRow ? tr('kpi.todaySub').replace('{n}', facts.todayRow.ticketCalls) : tr('kpi.todayNone'))),
        h('div', { className: 'tu-kpi' },
          h('div', { className: 'tu-kpi-label' }, tr('kpi.io')),
          h('div', { className: 'tu-kpi-value' }, `${fmtTokens(s.ticketInputTokens)} / ${fmtTokens(s.ticketOutputTokens)}`),
          h('div', { className: 'tu-kpi-sub' }, tr('kpi.ioSub').replace('{n}', s.ticketCalls ?? '—'))),
        h('div', { className: 'tu-kpi' },
          h('div', { className: 'tu-kpi-label' }, tr('kpi.dispatcher')),
          h('div', { className: 'tu-kpi-value' }, fmtTokens(s.dispatcherTokens)),
          h('div', { className: 'tu-kpi-sub' }, facts.dispatcherPct != null ? tr('kpi.dispatcherSub').replace('{p}', facts.dispatcherPct) : '—')))

      const trendSec = h('div', { className: 'tu-sec' },
        h('div', { className: 'tu-sec-head' },
          h('span', { className: 'tu-sec-title' }, tr('trend.title')),
          h('span', { className: 'tu-sec-count' }, tr('trend.hint'))),
        h('div', { className: 'tu-sec-body' },
          ui === 'degraded'
            ? h('div', { className: 'tu-trend-note' }, tr('trend.note'))
            : h(TrendChart, { days: data?.days || [], tr })))

      const thead = h('thead', null, h('tr', null,
        h('th', null, tr('detail.th.ticket')),
        wsDim ? h('th', null, tr('detail.th.workspace')) : null,
        h('th', null, tr('detail.th.size')),
        h('th', null, tr('detail.th.status')),
        h('th', { className: 'tu-num' }, tr('detail.th.runs')),
        h('th', { className: 'tu-num' }, tr('detail.th.input')),
        h('th', { className: 'tu-num' }, tr('detail.th.output')),
        h('th', null, tr('detail.th.roles')),
        h('th', { className: 'tu-num' }, tr('detail.th.calls'))))
      const tbody = h('tbody', null, rows.flatMap((t) => {
        const open = openId === t.id
        const kind = statusKind(t.meta?.status)
        const total = (Number(t.inputTokens) || 0) + (Number(t.outputTokens) || 0)
        const row = h('tr', {
          key: t.id,
          className: `tu-row${open ? ' tu-row--open' : ''}`,
          tabIndex: 0,
          'aria-expanded': String(open),
          onClick: () => setOpenId(open ? null : t.id),
          onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenId(open ? null : t.id) } },
        },
          h('td', null, h('span', { className: 'tu-id' }, t.id), h('div', { className: 'tu-title-cell', title: t.meta?.title }, t.meta?.title || '—')),
          wsDim ? h('td', null, h('span', { className: 'tu-ws', title: t.workspacePath || undefined }, workspaceCell(t) || '—')) : null,
          h('td', null, t.meta?.size || '—'),
          h('td', null, h('span', { className: `tu-badge${kind ? ` tu-badge--${kind}` : ''}` }, t.meta?.status || '—')),
          h('td', { className: 'tu-num' }, String(Array.isArray(t.runs) ? t.runs.length : 0)),
          h('td', { className: 'tu-num', title: fmtFull(t.inputTokens) }, fmtTokens(t.inputTokens)),
          h('td', { className: 'tu-num', title: fmtFull(t.outputTokens) }, fmtTokens(t.outputTokens)),
          h('td', null, h(RoleBar, { roles: t.roles, total: total || 1, tr })),
          h('td', { className: 'tu-num' }, String(t.calls)))
        if (!open) return [row]
        return [row, h('tr', { key: `${t.id}-detail`, className: 'tu-detail' },
          h('td', { colSpan: wsDim ? 9 : 8 }, h('div', { className: 'tu-detail-inner' },
            h('div', null,
              h('div', { className: 'tu-dsec-label' }, tr('detail.legend')),
              h(RoleLegend, { roles: t.roles, tr })),
            h(RunList, { runs: t.runs, tr }))))]
      }))
      const detailSec = h('div', { className: 'tu-sec' },
        h('div', { className: 'tu-sec-head' },
          h('span', { className: 'tu-sec-title' }, tr('detail.title')),
          h('span', { className: 'tu-sec-count' }, `${tr('detail.count').replace('{n}', rows.length)} · ${tr('detail.hint')}`)),
        rows.length === 0
          ? h('div', { className: 'tu-empty' }, tr('detail.empty'))
          : h('div', { className: 'tu-table-scroll' }, h('table', { className: 'tu-table' }, thead, tbody)))

      const nonticketSec = h('div', { className: 'tu-sec' },
        h('div', { className: 'tu-sec-head' }, h('span', { className: 'tu-sec-title' }, tr('nonticket.title'))),
        h('div', { className: 'tu-mini-row' },
          h('span', { className: 'lab' },
            h('i', { className: 'tu-mini-dot tu-mini-dot--solid' }),
            h('b', null, tr('nonticket.dispatcher')),
            h('span', { className: 'tu-meta' }, tr('nonticket.count').replace('{n}', s.dispatcherSessions ?? '—'))),
          h('span', { className: 'tu-num' }, fmtTokens(s.dispatcherTokens))),
        h('div', { className: 'tu-mini-row' },
          h('span', { className: 'lab' },
            h('i', { className: 'tu-mini-dot tu-mini-dot--soft' }),
            h('b', null, tr('nonticket.other')),
            h('span', { className: 'tu-meta' }, `${tr('nonticket.otherSub')} · ${tr('nonticket.count').replace('{n}', s.nonTicketSessions ?? '—')}`)),
          h('span', { className: 'tu-num' }, fmtTokens(s.nonTicketTokens))),
        h('div', { className: 'tu-note' }, tr('nonticket.note')))

      const footnote = h('div', { className: 'tu-meta-foot' },
        wsDim
          ? h('span', null, tr('foot.workspaces').replace('{n}', String(data.workspaces.length)))
          : h('span', null, tr('foot.source').replace('{dir}', data?.sessionsDir || '')),
        h('span', null, tr('foot.built')
          .replace('{t}', data?.generatedAt ? new Date(data.generatedAt).toLocaleTimeString(undefined, { hour12: false }) : '—')
          .replace('{ms}', String(data?.buildMs ?? '—'))
          .replace('{n}', String(data?.scanned ?? '—'))
          .replace('{c}', String(data?.cached ?? '—'))))

      return h('div', { className: 'tu-page' },
        h('style', null, STYLES),
        h('div', { className: 'tu-container' },
          h('div', { className: 'tu-row1' }, titleBlock, pageActions),
          h('div', { className: 'tu-row2' }, badges, controls),
          ui === 'loading' ? h(LoadingSkeleton, { key: 'loading' }) : null,
          ui === 'empty' ? h('div', { className: 'tu-state-empty', key: 'empty' },
            h('div', { className: 'ring', 'aria-hidden': true }),
            h('div', { className: 't' }, tr('state.empty')),
            h('div', { className: 's' }, tr('state.emptySub'))) : null,
          ui === 'error' ? h('div', { className: 'tu-state-error', key: 'error' },
            h('div', { className: 't' }, tr('state.error').replace('{m}', error)),
            h('div', { className: 's' }, tr('state.errorHint')),
            h('button', { type: 'button', className: 'tu-btn', onClick: () => load(true) }, tr('page.retry'))) : null,
          (ui === 'ok' || ui === 'degraded') ? [
            pathologyView ? h('div', { className: 'tu-banner--pathology', role: 'status', key: 'pathology', title: pathologyTip(pathologyView) },
              h('div', { className: 't' }, tr('pathology.banner.title').replace('{n}', String(pathologyView.count))),
              h('div', { className: 's' }, tr('pathology.banner.sub')
                .replace('{calls}', String(pathologyView.config.minCalls))
                .replace('{out}', String(pathologyView.config.maxOutputPerCall)))) : null,
            kpis,
            trendSec,
            detailSec,
            nonticketSec,
            footnote,
          ] : null))
    }

    /** Compact glance for the sidebar foot (beside Settings). Click opens the panel. */
    function TicketUsageFootCard({ tr, layout }) {
      const [data, setData] = useState(null)
      useEffect(() => {
        let alive = true
        const tick = () => apiGet('/summary').then((d) => { if (alive) setData(d) }).catch(() => {})
        tick()
        const t = setInterval(() => { if (document.visibilityState === 'visible') tick() }, REFRESH_MS)
        return () => { alive = false; clearInterval(t) }
      }, [])
      const facts = kpiFacts(data)
      const value = facts.todayRow ? fmtTokens(facts.todayRow.ticketTokens) : '—'
      // WI-2026-0072 顺手修复（现状潜伏缺陷）：原实现引用了不在作用域的 `ctx`，点击必抛 ReferenceError；改为经 prop 注入 layout。
      const open = useCallback(() => layout?.selectPanel?.(PANEL_ID), [layout])
      return h('button', {
        type: 'button',
        onClick: open,
        title: tr('glance.open'),
        style: {
          display: 'flex', alignItems: 'center', gap: 6, height: 28, padding: '0 10px', borderRadius: 8,
          border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent',
          color: 'var(--dsw-alias-label-secondary)', fontSize: 12, cursor: 'pointer',
          fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
        },
      },
        h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('path', { d: 'M4 20V10' }), h('path', { d: 'M10 20V4' }), h('path', { d: 'M16 20v-7' }), h('path', { d: 'M22 20H2' })),
        h('span', { style: { color: 'var(--dsw-alias-label-primary)', fontWeight: 600 } }, value),
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, tr('glance.today')))
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        // T-B0（DR-5 兜底）：locale 服务不可用时降级为 zh 直显，不阻塞面板渲染。
        ctx.effect(() => ctx.locale?.register?.(LOCALE_NS, { zh: DICT_ZH, en: DICT_EN }), 'ticket-usage: locale')
        const t = ctx.locale?.bind ? ctx.locale.bind(LOCALE_NS) : ((k) => DICT_ZH[k] || k)

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 21,
          label: () => t('glance.title'),
        }, function NavIcon({ size }) {
          const s = size || 18
          return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M4 20V10' }), h('path', { d: 'M10 20V4' }), h('path', { d: 'M16 20v-7' }), h('path', { d: 'M22 20H2' }))
        }))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, () => h(TicketUsagePage, { tr: t })))

        // Sidebar foot: a compact "today's ticket tokens" glance beside Settings.
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'ticket-usage-foot',
          order: 10,
          label: () => t('glance.title'),
        }, () => h(TicketUsageFootCard, { tr: t, layout: ctx.layout })))
      },
      // Test surface for node --test (no React runtime needed):
      // - 0021 V-f inline copies of lib/sort.js primitives (sort.test.js drift guard)
      // - 0072 render-state primitives + locale dicts (render.test.js)
      __pure: {
        SORT_KEYS, DEFAULT_SORT_KEY, normalizeSortKey, usageTotal, compareTicketUsage, sortTicketRows,
        uiState, csvState, trendBars, roleLadder, roleLadderClass, visibleTickets, statusKind, kpiFacts,
        workspaceDim, workspaceCell,
        pathologyBannerView,
        ROLE_ORDER, TREND_WINDOW, DICT_ZH, DICT_EN,
      },
    }
  },
})
