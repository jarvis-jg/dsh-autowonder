window.__ModuleLoader__.load({
  id: '@local/dsh-ticket-usage',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useMemo, useRef, useCallback } = React
    const h = React.createElement

    const PANEL_ID = 'ticket-usage'
    const API_BASE = 'ticket-usage'
    const REFRESH_MS = 60_000

    const ROLE_ORDER = ['pm', 'dev', 'reviewer', 'qa', 'release', 'direct']
    const ROLE_LABEL = { pm: '需求', dev: '开发', reviewer: '评审', qa: '测试', release: '发布', direct: '直跑' }
    const ROLE_COLOR = {
      pm: '#3B7DDD',
      dev: '#2F9E66',
      reviewer: '#C97A2B',
      qa: '#8E6BD6',
      release: '#D9534F',
      direct: '#6B7A8F',
    }

    const STYLES = `
.tu-page {
  height: 100%;
  overflow-y: auto;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  padding: calc(24px + var(--dsh-frame-top-clearance, 0px)) 28px 40px;
  box-sizing: border-box;
  font-family: inherit;
}
.tu-container { max-width: 1120px; margin: 0 auto; }
.tu-header {
  display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between;
  gap: 16px; margin-bottom: 18px;
}
.tu-title { margin: 0; font-size: 22px; font-weight: 600; line-height: 1.3; color: var(--dsw-alias-label-primary); }
.tu-subtitle { margin: 6px 0 0; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-secondary); max-width: 680px; }
.tu-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.tu-btn {
  height: 32px; padding: 0 12px; border-radius: 8px; font-size: 13px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform); color: var(--dsw-alias-label-primary);
}
.tu-btn:hover { background: var(--dsw-alias-interactive-bg-hover); }
.tu-btn:disabled { opacity: .6; cursor: default; }
.tu-btn:focus-visible, .tu-row:focus-visible, .tu-expand:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px; }
.tu-meta { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tu-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 18px; }
.tu-kpi {
  padding: 14px 16px; border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
}
.tu-kpi-label { font-size: 12px; color: var(--dsw-alias-label-secondary); margin-bottom: 6px; }
.tu-kpi-value { font-size: 24px; font-weight: 600; line-height: 1.2; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.tu-kpi-sub { font-size: 12px; color: var(--dsw-alias-label-secondary); margin-top: 4px; }
.tu-section-title { font-size: 14px; font-weight: 600; margin: 0 0 10px; color: var(--dsw-alias-label-primary); display: flex; align-items: center; gap: 8px; }
.tu-section-title .tu-count { font-weight: 400; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tu-card {
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 12px;
  background: var(--dsw-alias-bg-module-platform); overflow: hidden; margin-bottom: 18px;
}
.tu-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.tu-table th {
  text-align: left; font-weight: 500; font-size: 12px; color: var(--dsw-alias-label-secondary);
  padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2); white-space: nowrap;
}
.tu-table td { padding: 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2); vertical-align: middle; }
.tu-table tr:last-child td { border-bottom: none; }
.tu-row { cursor: pointer; }
.tu-row:hover td { background: var(--dsw-alias-interactive-bg-hover); }
.tu-row--open td { background: var(--dsw-alias-interactive-bg-hover); }
.tu-id { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; color: var(--dsw-alias-label-primary); white-space: nowrap; }
.tu-title-cell { color: var(--dsw-alias-label-primary); max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tu-badge {
  display: inline-block; padding: 1px 7px; border-radius: 999px; font-size: 11px; line-height: 18px;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); white-space: nowrap;
}
.tu-badge--done { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.tu-badge--active { color: var(--dsw-alias-state-business-primary); border-color: var(--dsw-alias-state-business-primary); }
.tu-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.tu-bar {
  position: relative; width: 160px; height: 10px; border-radius: 5px; overflow: hidden;
  background: var(--dsw-alias-border-l2); display: flex;
}
.tu-bar > span { display: block; height: 100%; }
.tu-legend { display: inline-flex; flex-wrap: wrap; gap: 10px; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.tu-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
.tu-detail { background: var(--dsw-alias-bg-base); }
.tu-detail td { padding: 0 !important; }
.tu-detail-inner { padding: 10px 16px 12px 44px; }
.tu-run {
  display: grid; grid-template-columns: 64px 52px 1fr 90px 80px 60px; gap: 10px; align-items: center;
  padding: 6px 8px; border-radius: 6px; font-size: 12px; color: var(--dsw-alias-label-secondary);
}
.tu-run:hover { background: var(--dsw-alias-interactive-bg-hover); }
.tu-run-head { color: var(--dsw-alias-label-secondary); font-size: 11px; padding: 4px 8px; }
.tu-run-label { color: var(--dsw-alias-label-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tu-run .tu-num { text-align: right; font-variant-numeric: tabular-nums; }
.tu-role { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.tu-role i { width: 8px; height: 8px; border-radius: 2px; display: inline-block; }
.tu-split { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-bottom: 18px; }
.tu-mini-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 14px; font-size: 13px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
.tu-mini-row:last-child { border-bottom: none; }
.tu-mini-row .tu-num { font-variant-numeric: tabular-nums; }
.tu-chart { display: flex; align-items: flex-end; gap: 8px; height: 120px; padding: 12px 14px 28px; position: relative; }
.tu-col { flex: 1; display: flex; flex-direction: column; justify-content: flex-end; align-items: stretch; height: 100%; position: relative; border-radius: 4px 4px 0 0; }
.tu-col:hover { background: var(--dsw-alias-interactive-bg-hover); }
.tu-seg { width: 100%; }
.tu-col-label { position: absolute; bottom: -22px; left: 0; right: 0; text-align: center; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.tu-col-value { position: absolute; top: -18px; left: 0; right: 0; text-align: center; font-size: 11px; color: var(--dsw-alias-label-secondary); opacity: 0; }
.tu-col:hover .tu-col-value { opacity: 1; }
.tu-empty { padding: 32px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.tu-banner {
  padding: 10px 14px; border-radius: 8px; font-size: 13px; margin-bottom: 14px;
  border: 1px solid var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-bg-module-platform);
}
.tu-banner--budget {
  /* WI-2026-0047: over-budget warning — token styles follow the 0045 aw-warn
     precedent (state-warn-primary + color-mix), class names stay tu-*. */
  border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-state-warn-primary);
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);
  font-weight: 600;
}
.tu-foot {
  font-size: 12px; color: var(--dsw-alias-label-secondary); margin-top: 8px;
  display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between;
}
@media (max-width: 760px) {
  .tu-page { padding: calc(16px + var(--dsh-frame-top-clearance, 0px)) 16px 32px; }
  .tu-split { grid-template-columns: 1fr; }
  .tu-run { grid-template-columns: 56px 44px 1fr 70px 64px; }
  .tu-run .tu-num:last-child { display: none; }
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
    function statusKind(status) {
      const s = String(status || '').toLowerCase()
      if (s === 'done') return 'done'
      if (['intake', 'clarifying', 'planning', 'implementing', 'reviewing', 'testing', 'releasing', 'blocked'].includes(s)) return 'active'
      return ''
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

    /* ───────── WI-2026-0047 — budget banner copy (inline, drift-checked) ─────────
     * Same V-f pattern as the sort copy: lib/budget.js budgetBanner is the
     * single source of truth; this browser copy must stay in sync
     * (test/budget-banner.test.js asserts identical behaviour). */
    function budgetBanner(view) {
      const ratio = Number(view && view.ratio)
      if (!Number.isFinite(ratio) || ratio < 1) return null
      const usedToday = Number(view.usedToday) || 0
      const budget = Number(view.budget) || 0
      const pct = budget > 0 ? Math.round(ratio * 100) : '∞'
      const fmt = (n) => Number(n).toLocaleString('en-US')
      return {
        exceeded: true,
        ratio,
        usedToday,
        budget,
        pct,
        message: `⚠️ 日预算已超：今日累计 ${fmt(usedToday)} tokens，达阈值 ${fmt(budget)} 的 ${pct}%。已触发熔断（budgetExceeded）——调度员停止开新工单，在途工单照常。`,
      }
    }

    async function apiGet(path) {
      const res = await fetch(`${API_BASE}${path}`, { credentials: 'same-origin' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      return data
    }

    function RoleBar({ roles, total }) {
      const segs = ROLE_ORDER
        .map((r) => [r, roles?.[r]?.inputTokens || 0])
        .filter(([, v]) => v > 0)
      return h('div', { className: 'tu-bar', title: segs.map(([r, v]) => `${ROLE_LABEL[r]} ${fmtTokens(v)}`).join(' · ') },
        segs.map(([r, v]) => h('span', { key: r, style: { width: `${(v / total) * 100}%`, background: ROLE_COLOR[r] } })))
    }

    function RoleLegend({ roles }) {
      return h('span', { className: 'tu-legend' },
        ROLE_ORDER.filter((r) => roles?.[r]).map((r) =>
          h('span', { key: r }, h('i', { style: { background: ROLE_COLOR[r] } }), `${ROLE_LABEL[r]} ${fmtTokens(roles[r].inputTokens)}`)))
    }

    function TrendChart({ days }) {
      const visible = days.slice(-14)
      const max = Math.max(1, ...visible.map((d) => d.ticketTokens || 0))
      if (!visible.length) return h('div', { className: 'tu-empty' }, '暂无按日数据')
      return h('div', { className: 'tu-chart' },
        visible.map((d) => {
          const pct = ((d.ticketTokens || 0) / max) * 100
          return h('div', { key: d.date, className: 'tu-col', title: `${d.date}  工单 ${fmtTokens(d.ticketTokens)} · 调度 ${fmtTokens(d.dispatcherTokens)} · 其他 ${fmtTokens(d.otherTokens)}` },
            h('div', { className: 'tu-col-value' }, fmtTokens(d.ticketTokens)),
            h('div', { className: 'tu-seg', style: { height: `${Math.max(pct, 2)}%`, background: 'var(--dsw-alias-state-business-primary)', borderRadius: 3 } }),
            h('div', { className: 'tu-col-label' }, d.date.slice(5)))
        }))
    }

    function RunList({ runs }) {
      const sorted = [...runs].sort((a, b) => (a.first || 0) - (b.first || 0))
      return h('div', { className: 'tu-detail-inner' },
        h('div', { className: 'tu-run tu-run-head' }, '时间', '岗位', '会话标签', h('span', { className: 'tu-num' }, '输入'), h('span', { className: 'tu-num' }, '输出'), h('span', { className: 'tu-num' }, '调用')),
        sorted.map((r) =>
          h('div', { key: r.id, className: 'tu-run', title: r.id },
            h('span', null, fmtTime(r.first)),
            h('span', { className: 'tu-role' }, h('i', { style: { background: ROLE_COLOR[r.role] || ROLE_COLOR.direct } }), ROLE_LABEL[r.role] || r.role),
            h('span', { className: 'tu-run-label', title: r.label }, r.label || r.id),
            h('span', { className: 'tu-num' }, fmtTokens(r.inputTokens)),
            h('span', { className: 'tu-num' }, fmtTokens(r.outputTokens)),
            h('span', { className: 'tu-num' }, String(r.calls)))))
    }

    function TicketUsagePage() {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [openId, setOpenId] = useState(null)
      const [sortKey, setSortKey] = useState('input')
      const [hideZero, setHideZero] = useState(true)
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

      const rows = useMemo(() => {
        const list = data?.tickets || []
        const filtered = hideZero ? list.filter((t) => t.runs.length > 0) : list
        return sortTicketRows(filtered, sortKey) // WI-2026-0021 V-f: canonical pure sorter (lib/sort.js copy)
      }, [data, sortKey, hideZero])

      if (loading) return h('div', { className: 'tu-page' }, h('div', { className: 'tu-container' }, h('div', { className: 'tu-empty' }, '正在加载工单用量…')))
      if (error && !data) return h('div', { className: 'tu-page' }, h('div', { className: 'tu-container' }, h('div', { className: 'tu-banner' }, `读取失败：${error}`)))

      const s = data?.summary || {}
      const today = new Date()
      const pad = (x) => String(x).padStart(2, '0')
      const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
      const todayRow = (data?.days || []).find((d) => d.date === todayKey)
      const totalTicketTokens = (s.ticketInputTokens || 0) + (s.ticketOutputTokens || 0)
      const ticketCount = (data?.tickets || []).filter((t) => t.runs.length > 0).length
      const budgetAlert = budgetBanner(data?.budget) // WI-2026-0047: null inside budget → no banner

      return h('div', { className: 'tu-page' },
        h('style', null, STYLES),
        h('div', { className: 'tu-container' },
          h('div', { className: 'tu-header' },
            h('div', null,
              h('h1', { className: 'tu-title' }, '工单用量'),
              h('p', { className: 'tu-subtitle' }, '按工单归属每个岗位棒次的 token 用量（数据来自会话日志里模型实际报告的用量）。调度员与非工单会话单列，不摊入工单。')),
            h('div', { className: 'tu-actions' },
              h('a', { className: 'tu-btn', href: `${API_BASE}/export.csv`, style: { textDecoration: 'none', lineHeight: '30px', display: 'inline-block' } }, '导出 CSV'),
              h('button', { type: 'button', className: 'tu-btn', onClick: () => load(true) }, '刷新'))),

          error && h('div', { className: 'tu-banner' }, `刷新失败：${error}`),

          budgetAlert && h('div', { className: 'tu-banner tu-banner--budget' }, budgetAlert.message),

          h('div', { className: 'tu-kpis' },
            h('div', { className: 'tu-kpi' },
              h('div', { className: 'tu-kpi-label' }, '工单总 token'),
              h('div', { className: 'tu-kpi-value' }, fmtTokens(totalTicketTokens)),
              h('div', { className: 'tu-kpi-sub' }, `${ticketCount} 个工单 · ${s.ticketSessions ?? '—'} 个棒次`)),
            h('div', { className: 'tu-kpi' },
              h('div', { className: 'tu-kpi-label' }, '今日工单 token'),
              h('div', { className: 'tu-kpi-value' }, todayRow ? fmtTokens(todayRow.ticketTokens) : '—'),
              h('div', { className: 'tu-kpi-sub' }, todayRow ? `${todayRow.ticketCalls} 次调用` : '今日暂无')),
            h('div', { className: 'tu-kpi' },
              h('div', { className: 'tu-kpi-label' }, '输入 / 输出'),
              h('div', { className: 'tu-kpi-value', style: { fontSize: 20 } }, `${fmtTokens(s.ticketInputTokens)} / ${fmtTokens(s.ticketOutputTokens)}`),
              h('div', { className: 'tu-kpi-sub' }, `${s.ticketCalls ?? '—'} 次模型调用`)),
            h('div', { className: 'tu-kpi' },
              h('div', { className: 'tu-kpi-label' }, '调度员开销'),
              h('div', { className: 'tu-kpi-value' }, fmtTokens(s.dispatcherTokens)),
              h('div', { className: 'tu-kpi-sub' }, totalTicketTokens ? `占工单用量 ${Math.round(((s.dispatcherTokens || 0) / totalTicketTokens) * 100)}%` : '—'))),

          h('div', { className: 'tu-card' },
            h('div', { style: { padding: '14px 14px 4px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 } },
              h('div', { className: 'tu-section-title', style: { margin: 0 } }, '工单明细', h('span', { className: 'tu-count' }, `${rows.length} 个`)),
              h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } },
                h('label', { className: 'tu-legend', style: { cursor: 'pointer' } },
                  h('input', { type: 'checkbox', checked: hideZero, onChange: (e) => setHideZero(e.target.checked) }), '隐藏无用量工单'),
                h('select', { className: 'tu-btn', style: { height: 30 }, value: sortKey, onChange: (e) => setSortKey(e.target.value) },
                  h('option', { value: 'total' }, '按总量排序'),
                  h('option', { value: 'input' }, '按输入排序'),
                  h('option', { value: 'output' }, '按输出排序'),
                  h('option', { value: 'runs' }, '按棒次排序'),
                  h('option', { value: 'id' }, '按工单号')))),
            rows.length === 0
              ? h('div', { className: 'tu-empty' }, '暂无工单用量记录')
              : h('table', { className: 'tu-table' },
                  h('thead', null, h('tr', null,
                    h('th', null, '工单'),
                    h('th', null, '规模'),
                    h('th', null, '状态'),
                    h('th', { className: 'tu-num' }, '棒次'),
                    h('th', { className: 'tu-num' }, '输入'),
                    h('th', { className: 'tu-num' }, '输出'),
                    h('th', null, '岗位分布'),
                    h('th', { className: 'tu-num' }, '调用'))),
                  h('tbody', null, rows.flatMap((t) => {
                    const open = openId === t.id
                    const kind = statusKind(t.meta.status)
                    const total = t.inputTokens + t.outputTokens
                    const row = h('tr', {
                      key: t.id,
                      className: `tu-row${open ? ' tu-row--open' : ''}`,
                      tabIndex: 0,
                      onClick: () => setOpenId(open ? null : t.id),
                      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpenId(open ? null : t.id) } },
                    },
                      h('td', null, h('span', { className: 'tu-id' }, t.id), h('div', { className: 'tu-title-cell', title: t.meta.title }, t.meta.title)),
                      h('td', null, t.meta.size || '—'),
                      h('td', null, h('span', { className: `tu-badge${kind ? ` tu-badge--${kind}` : ''}` }, t.meta.status || '—')),
                      h('td', { className: 'tu-num' }, String(t.runs.length)),
                      h('td', { className: 'tu-num', title: fmtFull(t.inputTokens) }, fmtTokens(t.inputTokens)),
                      h('td', { className: 'tu-num', title: fmtFull(t.outputTokens) }, fmtTokens(t.outputTokens)),
                      h('td', null, h(RoleBar, { roles: t.roles, total: total || 1 })),
                      h('td', { className: 'tu-num' }, String(t.calls)))
                    if (!open) return [row]
                    return [row, h('tr', { key: `${t.id}-detail`, className: 'tu-detail' },
                      h('td', { colSpan: 8 }, h('div', null,
                        h('div', { style: { padding: '8px 16px 2px 44px' } }, h(RoleLegend, { roles: t.roles })),
                        h(RunList, { runs: t.runs }))))]
                  }))),

          h('div', { className: 'tu-split' },
            h('div', { className: 'tu-card', style: { marginBottom: 0 } },
              h('div', { style: { padding: '14px 14px 6px' } }, h('div', { className: 'tu-section-title', style: { margin: 0 } }, '非工单用量')),
              h('div', { className: 'tu-mini-row' }, h('span', null, '调度员会话', h('span', { className: 'tu-meta', style: { marginLeft: 8 } }, `${s.dispatcherSessions ?? '—'} 个`)), h('span', { className: 'tu-num' }, fmtTokens(s.dispatcherTokens))),
              h('div', { className: 'tu-mini-row' }, h('span', null, '非工单会话', h('span', { className: 'tu-meta', style: { marginLeft: 8 } }, `读书、实验、聊天、IM · ${s.nonTicketSessions ?? '—'} 个`)), h('span', { className: 'tu-num' }, fmtTokens(s.nonTicketTokens))),
              h('div', { style: { padding: '8px 14px 12px', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, '这些会话同时服务多个工单或不属于任何工单，无法精确归属，因此单独列出。')),
            h('div', { className: 'tu-card', style: { marginBottom: 0 } },
              h('div', { style: { padding: '14px 14px 0' } }, h('div', { className: 'tu-section-title', style: { margin: 0 } }, '近 14 天工单 token')),
              h(TrendChart, { days: data?.days || [] }))),

          h('div', { className: 'tu-foot' },
            h('span', null, `数据源：${data?.sessionsDir || ''}`),
            h('span', null, `最近构建 ${data?.generatedAt ? new Date(data.generatedAt).toLocaleTimeString('zh-CN', { hour12: false }) : '—'} · 耗时 ${data?.buildMs ?? '—'} ms · 本轮解析 ${data?.scanned ?? '—'} 个日志 · 缓存 ${data?.cached ?? '—'} 条`)))))
    }

    /** Compact glance for the sidebar foot (beside Settings). Click opens the panel. */
    function TicketUsageFootCard() {
      const [data, setData] = useState(null)
      useEffect(() => {
        let alive = true
        const tick = () => apiGet('/summary').then((d) => { if (alive) setData(d) }).catch(() => {})
        tick()
        const t = setInterval(() => { if (document.visibilityState === 'visible') tick() }, REFRESH_MS)
        return () => { alive = false; clearInterval(t) }
      }, [])
      const today = new Date()
      const pad = (x) => String(x).padStart(2, '0')
      const key = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
      const row = (data?.days || []).find((d) => d.date === key)
      const value = row ? fmtTokens(row.ticketTokens) : '—'
      const open = useCallback(() => ctx.layout?.selectPanel?.(PANEL_ID), [])
      return h('button', {
        type: 'button',
        onClick: open,
        title: '打开工单用量',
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
        h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, '工单 · 今日'))
    }

    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 21,
          label: () => '工单用量',
        }, function NavIcon({ size }) {
          const s = size || 18
          return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
            h('path', { d: 'M4 20V10' }), h('path', { d: 'M10 20V4' }), h('path', { d: 'M16 20v-7' }), h('path', { d: 'M22 20H2' }))
        }))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, TicketUsagePage))

        // Sidebar foot: a compact "today's ticket tokens" glance beside Settings.
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'ticket-usage-foot',
          order: 10,
          label: () => '工单用量',
        }, TicketUsageFootCard))
      },
      // Test surface for node --test (no React runtime needed): the inline copies of
      // lib/sort.js primitives (sort.test.js) and lib/budget.js budgetBanner
      // (budget-banner.test.js), drift-checked against the lib originals.
      __pure: { SORT_KEYS, DEFAULT_SORT_KEY, normalizeSortKey, usageTotal, compareTicketUsage, sortTicketRows, budgetBanner },
    }
  },
})
