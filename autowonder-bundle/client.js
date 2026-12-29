window.__ModuleLoader__.load({
  id: '@local/dsh-autowonder',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useMemo, useCallback, useRef } = React
    const h = React.createElement

    const PANEL_ID = 'autowonder'
    const SETTINGS_PANEL_ID = 'autowonder-settings' // WI-2026-0067：工单配置页（order 22，D4 菜单 IA 表）
    const LOCALE_NS = 'autowonder'
    const DISPATCHER_PRESET = 'dh-aw-dispatcher'
    const SQUADS = ['solo', 'quickfix', 'dev-review', 'standard', 'fullchain']
    const SIZES = ['S', 'M', 'L']
    // WI-2026-0071: lane-card status badge tint classes (prototype board.html STATUS_CLS;
    // pre-work statuses keep their real status text on a neutral badge — design.md DR-1).
    const STATUS_CLS = { intake: 'st-muted', clarifying: 'st-muted', planning: 'st-muted', implementing: 'st-active', reviewing: 'st-active', testing: 'st-active', releasing: 'st-active', blocked: 'st-blocked', done: 'st-done', cancelled: 'st-muted' }
    // WI-2026-0071 (0062-A): tab strip is data-driven (design.md §2.1) — replaces the five
    // hardcoded buttons so any future tab set keeps row 1 nowrap. 升级点：0065 组件化合入后
    // 此数组接入其实际页签数据源（row 关→页签消失），T-A9 收尾，见 code-delivery。
    // WI-2026-0067 (T-12，ADR-0004 D3/A-④)：页签收敛 5→3——projects/modes 面板整体迁入工单
    // 配置页分区①（组件零改动）；normalizeTab 白名单自动缩窄，localStorage `aw.tab` 残留
    // 旧值由既有守卫回退 tickets（零迁移代码）。
    const TABS = [
      { id: 'tickets', label: 'tab.tickets' },
      { id: 'backlog', label: 'tab.backlog', row: 'autowonder-backlog' },
      { id: 'lessons', label: 'tab.lessons' },
    ]
    const TAB_IDS = TABS.map((x) => x.id)
    function normalizeTab(v, fallback = 'tickets') { return TAB_IDS.includes(v) ? v : fallback }

    /* WI-2026-0100 — 全插件面板统一加载编排（0099 board-all 修法推广到全部面板，消行为漂移）。
       三语义单点真源：
       1) 成功清 err + 写 data —— 错误条不粘滞（0040/0061/0099 同族式样收敛）；
       2) 失败仅 setErr 一次，重试由 useLoadRetry（err 值驱动 2s 单次定时）驱动——同一错误串
          不改变 deps → effect 不重跑 → 不级联不风暴；覆盖插件热重载/宿主重组窗口（该窗口
          首拍必失败，重试拍即成功）；
       3) 失败绝不清已有 data —— 有数据降级继续渲染（0099 staleBanner 式样），全错误态仅在
          尚无任何数据时（err && !data）。
       渲染语义（AC5）：面板错误态=降级细条不遮数据或等待态，逐面板枚举锁定见
       test/panel-orchestration.test.js。静默降级类（gaps/conc/rows 徽章）契约另行保留。 */
    const loadWithRecovery = (fetcher, { setErr, setData }) => Promise.resolve()
      .then(fetcher)
      .then((d) => { setErr(null); setData(d) })
      .catch((e) => setErr(String(e.message || e))) // 成功清 err+写 data；失败仅 setErr（不清 data=降级不遮）
    // WI-2026-0100：失败单次延迟重试（约 2s）——0099 board-all 的值驱动 effect 全场共享版。
    const useLoadRetry = (err, load) => useEffect(() => { if (!err) return; const id = setTimeout(load, 2000); return () => clearTimeout(id) }, [err, load])
    // WI-2026-0100 (AC1)：panel-loader 注册表——每个面板级 loader 挂载注册/卸载注销；
    // refreshAll（挂载拍/SSE onmessage/onopen/5s 轮询兜底）单拍跑全集，任何面板不再
    // 「挂载拉一次就失联」。loader 全为幂等 GET；空 workspace 守卫与静默降级契约在各自
    // loader 内部保留，跨面板同拍互不遮蔽；单 loader 同步异常不拖垮同拍其余面板。
    const panelLoaders = new Set()
    const registerPanelLoader = (load) => { panelLoaders.add(load); return () => { panelLoaders.delete(load) } }
    const runPanelLoaders = () => { for (const load of panelLoaders) { try { load() } catch { /* 同步异常单 loader 不拖垮同拍 */ } } }

    const DICT_ZH = {
      'nav.title': '工单看板', 'tab.tickets': '工单', 'tab.lessons': '经验',
      'lessons.summary': '共 {n} 条经验',
      'lessons.title': '经验库', 'lessons.subtitle': '{t} 张工单沉淀 {n} 条经验：K 可复用，P 改进建议（已解决的不再注入新工单）', 'lessons.search': '搜标题 / 正文 / 工单', 'lessons.kind': '类型', 'lessons.all': 'K + P', 'lessons.keep': '可复用', 'lessons.problem': '改进建议', 'lessons.clearFilter': '显示全部工单', 'lessons.none': '没有匹配的经验', 'page.title': 'IT 交付工单看板',
      'page.subtitle': 'AutoWonder on DSH · 工单为入口，数字人小队按流水线交付。',
      'page.refresh': '刷新', 'page.loading': '正在加载工单…',
      'page.empty': '还没有工单。点右上角「新建工单」，或在「交付调度员」会话里说：新建工单：<需求>，模式 standard，仓库 <路径>',
      'page.error': '加载失败', 'page.auto': '自动刷新', 'page.new': '新建工单',
      'page.active': '{a} 进行中 / 共 {b}', 'page.filterAll': '全部状态', 'kpi.active': '进行中', 'kpi.total': '工单总数', 'kpi.conc': '在途负载', 'kpi.gaps': '规范缺口', 'kpi.budgetOk': '预算内', 'kpi.budgetOver': '超预算',
      'col.id': '工单', 'col.status': '状态', 'col.step': '步骤', 'col.assignee': '负责', 'col.time': '用时', 'col.blocking': '未核销',
      'status.intake': '待处理', 'status.clarifying': '需求澄清', 'status.planning': '设计中', 'status.implementing': '开发中',
      'status.reviewing': '评审中', 'status.testing': '测试中', 'status.releasing': '发布中', 'status.done': '完成',
      'status.blocked': '阻塞', 'status.cancelled': '已取消',
      'detail.title': '工单详情', 'detail.close': '关闭', 'detail.openItems': '未核销编号', 'detail.noOpen': '全部已核销',
      'detail.log': '流水账', 'detail.handoff': '交接账本', 'detail.evidence': '证据文件', 'detail.body': '工单正文', 'detail.blocked': '阻塞原因',
      'detail.open': '在调度员会话中打开', 'detail.openHint': '以「交付调度员」预设新开会话并处理此工单（岗位隔离需要从数字人会话发起）',
      'detail.assumptions': '待确认假设（A-n）', 'detail.noAssumptions': '没有待确认的假设',
      'detail.accept': '接受', 'detail.reject': '推翻', 'detail.rejectPrompt': '推翻理由（可选）；填写「新工单标题」会自动开一张后续工单',
      'detail.rejectNote': '理由', 'detail.rejectTitle': '新工单标题', 'detail.confirmReject': '确认推翻', 'detail.cancel': '取消',
      'detail.assumptionAccepted': '已接受 A-{n}', 'detail.assumptionRejected': '已推翻 A-{n}{follow}',
      // WI-2026-0030 解耦：squad 不再叫「模式」（让位给真正的 mode 下拉），改叫流水线。
      'new.title': '新建工单', 'new.workspace': '工作区', 'new.id': '工单 ID', 'new.idHint': '留空自动编号', 'new.name': '标题', 'new.squad': '流水线（squad）', 'new.size': '规模',
      'new.repo': '仓库绝对路径', 'new.body': '正文（背景 / 目标 / 范围 / 验收标准 / 约束）', 'new.create': '创建', 'new.creating': '创建中…',
      'new.created': '已创建 {id}，含 {n} 条经验提示', 'new.warnings': '校验提醒',
      'role.dispatcher': '调度员', 'role.pm': '产品', 'role.dev': '开发', 'role.reviewer': '评审', 'role.qa': '测试', 'role.release': '发布', 'role.human': '人工',
      // WI-2026-0020: activityStale entries. Also fixed the pre-existing duplicate keys — the
      // English 'card.stale'/'card.staleHint' had been pasted into DICT_ZH and were overwriting
      // the Chinese values (later object-literal keys win), so zh cards showed "stale Xm".
      'card.stale': '超时', 'card.staleHint': '当前步骤用时超过预期的 2 倍',
      'card.activityStale': '产出停滞', 'card.activityStaleHint': '最近产出（evidence / 提交）距今超过预期的 2 倍',
      // WI-2026-0059: 排序=维度×方向两个独立下拉；创建时间维度退役（批量开票共用 createdAt，排序失真）。
      'sort.dim': '排序维度', 'sort.dim.id': '工单号', 'sort.dim.usage': '工单用量',
      'sort.dir': '排序方向', 'sort.dir.desc': '降序', 'sort.dir.asc': '升序',
      'sort.unavailable': '用量数据不可用，已按工单号排序',
      'card.usage': '用量',
      // WI-2026-0024: rule gaps — drawer section + header badge.
      'detail.ruleGaps': '规范缺口', 'detail.noRuleGaps': '无未分流缺口', 'badge.ruleGaps': '未分流规范缺口',
      // WI-2026-0036: global concurrency budget badge (估算口径见 lib/routes.js activeModelStreamsOf).
      'badge.concurrency': '并发 {n}/{b}',
      // WI-2026-0067（DR-5）：预算改 {b} 占位（值源=GET /concurrency budget，配置页可调）；顺带
      // 修正常驻数失实——口径 = 在途×1 + 常驻 1（巡检并入，routes.js activeModelStreamsOf 注释）。
      'badge.concurrencyHint': '活跃模型流估算（上界）：在途工单每票 1 + 常驻值守 1（巡检已并入）；预算 {b}，超预算转黄提示降速',
      'squad.solo': 'solo', 'squad.quickfix': 'quickfix', 'squad.dev-review': 'dev-review', 'squad.standard': 'standard', 'squad.fullchain': 'fullchain', 'squad.greenfield': 'greenfield', 'squad.decision': 'decision', 'squad.standard-ui': 'standard-ui',
      'msg.presetUnavailable': '无法发起会话：uiWorkspace 不可用', 'msg.saved': '已保存',
      'proj.summary': '共 {n} 个项目 · {c} 个命令配齐',
      'proj.title': '项目', 'proj.subtitle': '共 {n} 个项目：仓库、生产分支与预览四件套。命令经 sh -c 执行；start 从 AW_PORT/PORT 读端口；health 支持 http(s):// URL（{port} 占位）或命令。',
      'proj.new': '新建项目', 'proj.edit': '编辑', 'proj.delete': '删除',
      'proj.confirmDelete': '确定删除项目 {id} ？已引用它的工单会悬空（不影响工单文件本身）',
      'proj.id': '项目 ID', 'proj.name': '显示名', 'proj.repo': '仓库（本地绝对路径 / http(s):// / ssh:// / git@）', 'proj.branch': '生产分支',
      'proj.port': '预览端口（0=自动）', 'proj.install': 'install 命令', 'proj.build': 'build 命令', 'proj.test': 'test 命令', 'proj.start': 'start 命令', 'proj.health': 'health（URL 或命令）',
      'proj.portInvalid': '端口须为 0–65535 的整数，留空 = 自动', 'proj.validate': '校验', 'proj.validated': '校验通过', 'proj.empty': '还没有项目。点「新建项目」注册仓库：路径、生产分支与预览四件套。', 'proj.remoteUnverified': '远程仓库：注册不校验，prepare 时验证',
      // WI-2026-0110 — 项目按模式绑定（分组显示；组序=modes.json 数组序 DR③）
      'settings.ungrouped': '未分组', 'proj.ungroupedWarn': '绑定的模式缺失或已停用（数据保留）', 'proj.modeTag': '模式',
      // WI-2026-0040: friendly waiting state while the workspace cannot be determined yet
      // (board data not loaded / every workspace has zero tickets). Not an error.
      'proj.waiting': '看板数据尚未就绪：项目配置按工作区存放，需要看板先加载出工单才能确定工作区；就绪后会自动加载',
      'new.project': '项目', 'new.projectManual': '手动填仓库（不用项目）',
      'detail.project': '项目', 'detail.codeRoot': '工作副本', 'detail.preview': '预览',
      'detail.previewRunning': '运行中 :{port}', 'detail.previewStopped': '未运行', 'detail.previewUrl': '预览地址',
      // WI-2026-0030: 「模式」第四页签（内置只读 + 自定义 CRUD）+ 新建工单表单 mode 下拉。
      'mode.summary': '共 {n} 个模式：内置 {b} + 自定义 {c}',
      'mode.title': '模式', 'mode.subtitle': '共 {n} 个模式：内置只读、自定义可管。调度人格 / 角色池引用数字人 id（裸 id 存盘），流水线库引用 squads；开票时按 mode.squads 校验。',
      'mode.new': '新建模式', 'mode.edit': '编辑', 'mode.delete': '删除',
      'mode.builtin': '内置', 'mode.readonly': '只读',
      'mode.id': '模式 ID', 'mode.name': '显示名', 'mode.dispatcher': '调度人格（数字人 id，可填 dh- 前缀）', 'mode.roles': '角色池（逗号分隔数字人 id）', 'mode.bindings': '选角表（每行 绑定键=数字人id，如 dev=aw-dev）', 'mode.squads': '流水线库（逗号分隔 squad id）', 'mode.carrier': '载体类型', 'mode.redaction': '脱敏标识', 'mode.entry': '入口话术（可选）',
      'mode.empty': '还没有自定义模式。内置 IT 交付模式只读展示；点「新建模式」注册自定义模式。', 'mode.invalid': '校验未通过', 'mode.validated': '校验通过', 'mode.confirmDelete': '确定删除模式 {id} ？引用它的工单不再按此模式校验',
      // WI-2026-0076 (ADR-0005 D1): 载体类型中文标签三映射（模式卡载体标签用；未知 type 原样回显，中文只进展示不进配置）。
      'mode.carrierType.ticket': '工单载体', 'mode.carrierType.decision': '决策载体', 'mode.carrierType.management-deliverables': '管理交付物',
      // WI-2026-0061: friendly waiting state while the workspace cannot be determined yet
      // (same wording pattern as proj.waiting / backlog.waiting from WI-2026-0040).
      'mode.waiting': '看板数据尚未就绪：模式配置按工作区存放，需要看板先加载出工单才能确定工作区；就绪后会自动加载',
      'new.mode': '模式',
      // WI-2026-0031: 「待办池」第五页签（backlog CRUD + 立即开票，值守 S2 联动）。
      'tab.backlog': '待办池',
      'backlog.title': '待办池', 'backlog.subtitle': '共 {n} 条：S 条目由值守按优先级自动开票，M 条目待专票会话；暂存条件票与归档只在文件里。开票=单次单条（值守 S2 同款），P0/授权类不自动开。',
      'backlog.waiting': '看板数据尚未就绪：待办池按工作区存放（tickets/_backlog.md），需要看板先加载出工单才能确定工作区；就绪后会自动加载',
      'backlog.count.inflight': '在途 {n} 张', 'backlog.count.pending': '待消化 {n} 条',
      'backlog.sectionS': '待消化（S 条目，值守按序自动开票）', 'backlog.sectionM': '待专票会话（M 条目，看板按钮开启）',
      'backlog.add': '加条目', 'backlog.desc': '一句话描述', 'backlog.priority': '优先级', 'backlog.source': '来源（可选）',
      'backlog.empty': '待办池是空的。点「加条目」把下一个需求放进池子；值守会在无在途工单时按优先级自动开票。',
      'backlog.confirmDelete': '确定删除条目 {id} ？仅从池子里移除，不影响已开的工单',
      'backlog.open': '立即开票', 'backlog.openHint': '单次单条：ticket_init + 首棒 transition（值守 S2 同款开票路径）；P0/授权类不自动开',
      'backlog.openDone': '已开票 {id}（首棒已记录）',
      'backlog.statusPending': '待开票', 'backlog.statusOpened': '已开票', 'backlog.viewTicket': '查看工单',
      // WI-2026-0071 (0062-A): kanban redesign — design.md §10-A key list (zh). 列头/折叠组题复用既有 status.*。
      'lanes.fold.title': '已完成 / 已关闭', 'lanes.empty': '无匹配工单',
      'badge.sseDown': '实时连接断开 · 5 秒轮询', 'card.usageUnavailable': '用量不可用',
      'kpi.activeSub': '含阻塞 {n} 张', 'kpi.totalSub': '完成 {d} · 取消 {c}', 'kpi.concSub': '并发估算 · 上限 {b}',
      // WI-2026-0067: 工单配置页（nav + 四分区；proj.*/mode.* 键保留给迁入的面板）。
      'nav.settings': '工单配置',
      'settings.title': '工单配置',
      'settings.subtitle': '项目与模式已从工单看板页签迁入本页；并发预算与默认排序在此调整，保存即时生效。看板见侧栏「工单看板」。',
      'settings.fileMissing': '尚未保存过配置',
      // WI-2026-0110 — 工单配置全局单源（升级范围）：页头 pill + 保存目标显示 + 旧文件 stale 警示
      'settings.globalConfig': '全局配置', 'settings.saveTarget': '写入目标：全局配置（对所有工作区生效）',
      'settings.staleOld': '检测到旧版 per-工作区配置在迁移后被外部改动（{n} 个）——插件只读全局单源，旧文件不会被使用',
      'settings.rowOff': '组件已关闭——在插件管理页开启对应行后显示',
      'settings.projects.title': '项目配置', 'settings.projects.sub': '从工单看板「项目」页签迁入：仓库、生产分支与预览四件套。',
      'settings.modes.title': '模式管理', 'settings.modes.sub': '从工单看板「模式」页签迁入：内置只读、自定义可管。',
      'settings.conc.title': '并发度上限', 'settings.conc.sub': '调度预算估算值（整数 1–99）。',
      'settings.conc.bad': '并发上限须为 1–99 的整数', 'settings.conc.save': '保存',
      'settings.sort.title': '默认排序偏好', 'settings.sort.sub': '跨设备一致：本配置优先于浏览器本地偏好。',
      'settings.ext.title': '扩展位', 'settings.ext.sub': '预留分区（未排期）。',
      'settings.ext.body': '预留：通知、外部集成等。本分区仅信息架构占位，不实现功能。',
      'page.retry': '重试',
    }
    const DICT_EN = {
      'nav.title': 'Tickets', 'page.title': 'IT delivery ticket board',
      'lessons.summary': '{n} lessons in total',
      'page.subtitle': 'AutoWonder on DSH · tickets in, squads deliver.',
      'tab.tickets': 'Tickets', 'tab.lessons': 'Lessons', 'lessons.title': 'Lessons', 'lessons.subtitle': '{n} lessons from {t} tickets: K = reusable, P = improvement notes (resolved ones are no longer injected)', 'lessons.search': 'Search title / body / ticket', 'lessons.kind': 'Kind', 'lessons.all': 'K + P', 'lessons.keep': 'Keep', 'lessons.problem': 'Problem', 'lessons.clearFilter': 'Show all tickets', 'lessons.none': 'No matching lessons', 'page.refresh': 'Refresh', 'page.loading': 'Loading tickets…',
      'page.empty': 'No tickets yet. Use "New ticket", or tell the dispatcher: 新建工单：<requirement>，模式 standard，仓库 <path>',
      'page.error': 'Failed to load', 'page.auto': 'Auto refresh', 'page.new': 'New ticket',
      'page.active': '{a} active / {b}', 'page.filterAll': 'All statuses', 'kpi.active': 'Active', 'kpi.total': 'Total tickets', 'kpi.conc': 'In-flight load', 'kpi.gaps': 'Rule gaps', 'kpi.budgetOk': 'within budget', 'kpi.budgetOver': 'over budget',
      'col.id': 'Ticket', 'col.status': 'Status', 'col.step': 'Step', 'col.assignee': 'Owner', 'col.time': 'Time', 'col.blocking': 'Open blockers',
      'status.intake': 'Intake', 'status.clarifying': 'Clarifying', 'status.planning': 'Planning', 'status.implementing': 'Implementing',
      'status.reviewing': 'Reviewing', 'status.testing': 'Testing', 'status.releasing': 'Releasing', 'status.done': 'Done',
      'status.blocked': 'Blocked', 'status.cancelled': 'Cancelled',
      'detail.title': 'Ticket', 'detail.close': 'Close', 'detail.openItems': 'Open items', 'detail.noOpen': 'All closed',
      'detail.log': 'Log', 'detail.handoff': 'Handoff ledger', 'detail.evidence': 'Evidence', 'detail.body': 'Body', 'detail.blocked': 'Blocked reason',
      'detail.open': 'Open in dispatcher session', 'detail.openHint': 'Starts a new session with the dispatcher preset (role isolation needs a digital-human session)',
      'detail.assumptions': 'Open assumptions (A-n)', 'detail.noAssumptions': 'No open assumptions',
      'detail.accept': 'Accept', 'detail.reject': 'Reject', 'detail.rejectPrompt': 'Reason (optional); a "new ticket title" opens a follow-up ticket',
      'detail.rejectNote': 'Reason', 'detail.rejectTitle': 'New ticket title', 'detail.confirmReject': 'Confirm reject', 'detail.cancel': 'Cancel',
      'detail.assumptionAccepted': 'Accepted A-{n}', 'detail.assumptionRejected': 'Rejected A-{n}{follow}',
      'new.title': 'New ticket', 'new.workspace': 'Workspace', 'new.id': 'Ticket ID', 'new.idHint': 'blank = auto', 'new.name': 'Title', 'new.squad': 'Squad', 'new.size': 'Size',
      'new.repo': 'Repo (absolute path)', 'new.body': 'Body (background / goal / scope / acceptance / constraints)', 'new.create': 'Create', 'new.creating': 'Creating…',
      'new.created': 'Created {id} with {n} lesson hints', 'new.warnings': 'Validation notes',
      'role.dispatcher': 'dispatcher', 'role.pm': 'pm', 'role.dev': 'dev', 'role.reviewer': 'reviewer', 'role.qa': 'qa', 'role.release': 'release', 'role.human': 'human',
      'card.stale': 'stale', 'card.staleHint': 'this step has taken more than 2× the expected time',
      'card.activityStale': 'stalled', 'card.activityStaleHint': 'no output (evidence / commits) for more than 2× the expected time',
      // WI-2026-0059: sort = dimension × direction (two independent dropdowns); the created-time dimension is retired (batch-created tickets share one createdAt — the sort was distorted).
      'sort.dim': 'Sort dimension', 'sort.dim.id': 'Ticket ID', 'sort.dim.usage': 'Ticket usage',
      'sort.dir': 'Sort direction', 'sort.dir.desc': 'Descending', 'sort.dir.asc': 'Ascending',
      'sort.unavailable': 'Usage data unavailable — sorted by ticket ID',
      'card.usage': 'usage',
      // WI-2026-0024: rule gaps — drawer section + header badge.
      'detail.ruleGaps': 'Rule gaps', 'detail.noRuleGaps': 'No unrouted gaps', 'badge.ruleGaps': 'Unrouted rule gaps',
      // WI-2026-0036: global concurrency budget badge (estimation seam: lib/routes.js activeModelStreamsOf).
      'badge.concurrency': 'Concurrency {n}/{b}',
      // WI-2026-0067 (DR-5): budget → {b} placeholder; fixed the resident count (口径 = in-flight ×1 + resident 1).
      'badge.concurrencyHint': 'Active model streams estimate (upper bound): 1 per in-flight ticket + 1 resident duty session (patrol merged in); budget {b} — amber means over, throttle new sessions',
      'squad.solo': 'solo', 'squad.quickfix': 'quickfix', 'squad.dev-review': 'dev-review', 'squad.standard': 'standard', 'squad.fullchain': 'fullchain', 'squad.greenfield': 'greenfield', 'squad.decision': 'decision', 'squad.standard-ui': 'standard-ui',
      'msg.presetUnavailable': 'Cannot start session: uiWorkspace unavailable', 'msg.saved': 'Saved',
      'proj.summary': '{n} projects · {c} fully configured',
      'proj.title': 'Projects', 'proj.subtitle': '{n} projects: repo, production branch and preview commands. Commands run via sh -c; start reads AW_PORT/PORT; health accepts an http(s):// URL ({port} placeholder) or a command.',
      'proj.new': 'New project', 'proj.edit': 'Edit', 'proj.delete': 'Delete',
      'proj.confirmDelete': 'Delete project {id}? Tickets referencing it will dangle (ticket files unaffected)',
      'proj.id': 'Project ID', 'proj.name': 'Name', 'proj.repo': 'Repo (absolute path / http(s):// / ssh:// / git@)', 'proj.branch': 'Production branch',
      'proj.port': 'Preview port (0 = auto)', 'proj.install': 'install command', 'proj.build': 'build command', 'proj.test': 'test command', 'proj.start': 'start command', 'proj.health': 'health (URL or command)',
      'proj.portInvalid': 'Port must be an integer 0–65535; blank = auto', 'proj.validate': 'Validate', 'proj.validated': 'Validation passed', 'proj.empty': 'No projects yet. Use "New project" to register a repo: path, production branch and preview commands.', 'proj.remoteUnverified': 'Remote repo is validated at prepare time',
      'settings.ungrouped': 'Ungrouped', 'proj.ungroupedWarn': 'Bound mode missing or disabled (data kept)', 'proj.modeTag': 'Mode',
      // WI-2026-0040: friendly waiting state while the workspace cannot be determined yet.
      'proj.waiting': 'Board data is not ready yet: projects are stored per workspace, which is determined once tickets load — it will load automatically.',
      'new.project': 'Project', 'new.projectManual': 'Manual repo (no project)',
      'detail.project': 'Project', 'detail.codeRoot': 'Working copy', 'detail.preview': 'Preview',
      'detail.previewRunning': 'running :{port}', 'detail.previewStopped': 'not running', 'detail.previewUrl': 'Preview URL',
      // WI-2026-0030: fourth "Modes" tab (built-in read-only + custom CRUD) + form mode dropdown.
      'mode.summary': '{n} modes: {b} built-in + {c} custom',
      'mode.title': 'Modes', 'mode.subtitle': '{n} modes: built-in read-only, custom editable. Dispatcher/roles reference bare digital-human ids; ticket_init validates squad against mode.squads.',
      'mode.new': 'New mode', 'mode.edit': 'Edit', 'mode.delete': 'Delete',
      'mode.builtin': 'built-in', 'mode.readonly': 'read-only',
      'mode.id': 'Mode ID', 'mode.name': 'Name', 'mode.dispatcher': 'Dispatcher (digital-human id, dh- prefix accepted)', 'mode.roles': 'Role pool (comma-separated ids)', 'mode.bindings': 'Bindings (one per line: key=digital-human id, e.g. dev=aw-dev)', 'mode.squads': 'Pipeline pool (comma-separated squad ids)', 'mode.carrier': 'Carrier type', 'mode.redaction': 'Redaction marker', 'mode.entry': 'Entry note (optional)',
      'mode.empty': 'No custom modes yet. The built-in IT mode is read-only; use "New mode" to register one.', 'mode.invalid': 'Validation failed', 'mode.validated': 'Validation passed', 'mode.confirmDelete': 'Delete mode {id}? Tickets created with it will no longer validate against it',
      // WI-2026-0076 (ADR-0005 D1): carrier.type labels (three known values; unknown types echo raw on the mode card).
      'mode.carrierType.ticket': 'Ticket carrier', 'mode.carrierType.decision': 'Decision carrier', 'mode.carrierType.management-deliverables': 'Management deliverables',
      // WI-2026-0061: friendly waiting state while the workspace cannot be determined yet
      // (same wording pattern as proj.waiting / backlog.waiting from WI-2026-0040).
      'mode.waiting': 'Board data is not ready yet: modes are stored per workspace, which is determined once tickets load — it will load automatically.',
      'new.mode': 'Mode',
      // WI-2026-0031: fifth "Backlog" tab (backlog CRUD + open-now, duty S2 linkage).
      'tab.backlog': 'Backlog',
      'backlog.title': 'Backlog', 'backlog.subtitle': '{n} items: S entries are auto-opened by the duty loop by priority, M entries wait for a dedicated session; staged conditional tickets and the archive stay file-only. Open = one item per click (same path as duty S2); P0/authorization items never auto-open.',
      'backlog.waiting': 'Board data is not ready yet: the backlog is stored per workspace (tickets/_backlog.md), which is determined once tickets load — it will load automatically.',
      'backlog.count.inflight': '{n} in flight', 'backlog.count.pending': '{n} pending',
      'backlog.sectionS': 'To digest (S entries, duty auto-opens in order)', 'backlog.sectionM': 'Dedicated session (M entries, opened from the board)',
      'backlog.add': 'Add item', 'backlog.desc': 'One-line description', 'backlog.priority': 'Priority', 'backlog.source': 'Source (optional)',
      'backlog.empty': 'The backlog is empty. Use "Add item" to drop the next need into the pool; the duty loop auto-opens by priority when nothing is in flight.',
      'backlog.confirmDelete': 'Delete item {id}? Only removes it from the pool — tickets already opened are unaffected',
      'backlog.open': 'Open now', 'backlog.openHint': 'One item per click: ticket_init + first transition (same path as duty S2); P0/authorization items never auto-open',
      'backlog.openDone': 'Opened {id} (first transition recorded)',
      'backlog.statusPending': 'pending', 'backlog.statusOpened': 'opened', 'backlog.viewTicket': 'View ticket',
      // WI-2026-0071 (0062-A): kanban redesign — design.md §10-A key list (en, kept short per DR-6).
      'lanes.fold.title': 'Done & closed', 'lanes.empty': 'No matching tickets',
      'badge.sseDown': 'Live connection lost · 5 s polling', 'card.usageUnavailable': 'Usage unavailable',
      'kpi.activeSub': '{n} blocked', 'kpi.totalSub': '{d} done · {c} cancelled', 'kpi.concSub': 'estimate · cap {b}',
      // WI-2026-0067: ticket settings page (nav + four partitions).
      'nav.settings': 'Ticket settings',
      'settings.title': 'Ticket settings',
      'settings.subtitle': 'Projects and modes moved here from the board tabs; adjust the concurrency budget and default sort — changes apply immediately. The board stays one sidebar entry away.',
      'settings.fileMissing': 'Not saved yet',
      'settings.globalConfig': 'Global config', 'settings.saveTarget': 'Write target: global config (applies to all workspaces)',
      'settings.staleOld': 'Legacy per-workspace config changed externally after migration ({n}) — the plugin reads the global source only; legacy files are not used',
      'settings.rowOff': 'Component disabled — enable its row on the plugins page',
      'settings.projects.title': 'Projects', 'settings.projects.sub': 'Moved from the board "Projects" tab: repos, production branches, preview commands.',
      'settings.modes.title': 'Modes', 'settings.modes.sub': 'Moved from the board "Modes" tab: built-in read-only, custom editable.',
      'settings.conc.title': 'Concurrency budget', 'settings.conc.sub': 'Estimated dispatch budget (integer 1–99).',
      'settings.conc.bad': 'Budget must be an integer 1–99', 'settings.conc.save': 'Save',
      'settings.sort.title': 'Default sort', 'settings.sort.sub': 'Consistent across devices: this config wins over the browser-local preference.',
      'settings.ext.title': 'Extensions', 'settings.ext.sub': 'Reserved section (unscheduled).',
      'settings.ext.body': 'Reserved for notifications, external integrations, etc. IA placeholder only — no functionality by scope discipline.',
      'page.retry': 'Retry',
    }

    const STYLES = `
/* WI-2026-0045 — theme tokens from Theme.listTokens (16 verified); tint via color-mix.
   Class names unchanged (JS references untouched). */
.aw-page{height:100%;overflow:auto;padding:calc(24px + var(--dsh-frame-top-clearance, 0px)) 28px 40px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;box-sizing:border-box}
/* WI-2026-0058: deterministic two-row header skeleton. Row 1 (.aw-header) is nowrap so the
   tab strip stays on the title row at any sane width; row 2 (.aw-header-row) holds badges +
   current-tab controls and may wrap internally without ever moving the tab strip. */
.aw-header{display:flex;flex-wrap:nowrap;align-items:center;justify-content:space-between;gap:14px;min-width:0;min-height:44px}
/* contract §1: title block = page title (18px/600) + subtitle (13px) on one baseline row;
   narrow widths shrink the subtitle first (flex-shrink:2), then ellipsis the title. */
.aw-header-title{display:flex;flex-wrap:nowrap;align-items:baseline;gap:10px;flex:0 1 auto;min-width:0}
.aw-header-title .aw-title,.aw-header-title .aw-sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aw-header-title .aw-title{min-width:0}
.aw-header-title .aw-sub{flex-shrink:2;min-width:0}
.aw-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px}
.aw-toolbar .aw-title-sm{font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary);margin-right:4px}
.aw-title{font-size:18px;font-weight:600;line-height:1.3;margin:0}
.aw-sub{color:var(--dsw-alias-label-secondary);margin:0;font-size:13px;line-height:1.5}
.aw-header-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;margin-bottom:16px}
.aw-header-left{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.aw-header-right{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;min-width:0}
.aw-btn{height:32px;padding:0 13px;border-radius:8px;font-size:13px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.aw-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.aw-btn:disabled{opacity:.55;cursor:default}
.aw-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}
/* WI-2026-0073 (AC4): primary buttons rendered as an invisible white-on-light pill — the old
   pair put a BACKGROUND token (bg-base) in the text slot, the same inverted-pair defect 0063
   fixed for .aw-toast (5fcba08). Standard pairing now: neutral layer-1 base + business-primary
   text/border — the exact combination already validated live by the 0071 lane status badge. */
.aw-btn.primary{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 40%,transparent);font-weight:600}
.aw-btn.primary:hover{background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 18%,var(--dsw-alias-bg-layer-1))}
.aw-btn.danger{color:var(--dsw-alias-state-error-primary)}
.aw-btn.sm{height:26px;padding:0 8px;font-size:12px}
/* AC-4: compressed KPI row — ≥1280 one row ≤96px total, <1280 turns 2×2 (breakpoint below). */
.aw-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:16px}
.aw-kpi{padding:9px 14px 10px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);min-width:0}
.aw-kpi-label{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-kpi-value{font-size:24px;font-weight:600;line-height:1.2;margin-top:3px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-kpi-sub{font-size:12px;color:var(--dsw-alias-label-tertiary);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-kpi-sub.over{color:var(--dsw-alias-state-error-primary)}
.aw-tabs{display:inline-flex;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);flex:none}
.aw-tab{border:0;background:transparent;color:var(--dsw-alias-label-secondary);padding:6px 14px;font-size:13px;cursor:pointer}
.aw-tab.on{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600}
.aw-check{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none}
.aw-select{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:8px;height:30px;padding:0 8px;font-size:12px;cursor:pointer}
.aw-group{margin:16px 0 8px;font-size:12px;color:var(--dsw-alias-label-secondary);display:flex;align-items:center;gap:8px}
.aw-group code{font-size:11px;background:var(--dsw-alias-bg-layer-2);padding:2px 7px;border-radius:5px;color:var(--dsw-alias-label-secondary)}
.aw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:12px}
.aw-card{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:12px 14px;background:var(--dsw-alias-bg-layer-1);cursor:pointer;display:flex;flex-direction:column;gap:8px;transition:border-color .15s, box-shadow .15s}
.aw-card:hover,.aw-card:focus{border-color:var(--dsw-alias-state-business-primary);outline:none}
.aw-card-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
.aw-id{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-secondary)}
.aw-title-line{font-weight:600;font-size:13px;line-height:1.35;margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.aw-tags{display:flex;flex-wrap:wrap;gap:4px}
.aw-tag{font-size:10.5px;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2)}
.aw-pill{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:2px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.aw-pill i{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.aw-pill.running i{background:var(--dsw-alias-state-business-primary)}
.aw-badge{position:fixed;right:0;top:0;bottom:0;width:min(760px,94vw);background:var(--dsw-alias-bg-layer-1);border-left:1px solid var(--dsw-alias-border-l2);box-shadow:-8px 0 32px color-mix(in srgb, var(--dsw-alias-state-idle-primary) 22%, transparent);z-index:50;display:flex;flex-direction:column}
.aw-backdrop{position:fixed;inset:0;background:color-mix(in srgb, var(--dsw-alias-label-primary) 26%, transparent);z-index:49}
.aw-badge-head{display:flex;justify-content:space-between;align-items:center;padding:14px 18px;border-bottom:1px solid var(--dsw-alias-border-l1);gap:10px}
/* WI-2026-0082: min-height:0 lets the flex column child shrink to the drawer height (default auto
   grows with content so overflow:auto never engages); overflow-wrap:anywhere wraps long tokens. */
.aw-badge-body{flex:1;min-height:0;overflow:auto;overflow-wrap:anywhere;padding:16px 18px 32px;display:flex;flex-direction:column;gap:18px}
.aw-sec h4{margin:0 0 8px;font-size:12px;color:var(--dsw-alias-label-secondary);text-transform:uppercase;letter-spacing:.04em}
.aw-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:12px;margin:0}
.aw-kv dt{color:var(--dsw-alias-label-secondary)}.aw-kv dd{margin:0;font-family:ui-monospace,Menlo,monospace;font-size:11.5px;word-break:break-all}
.aw-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
.aw-list li{font-size:12px;padding:6px 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:7px;display:flex;gap:8px;align-items:baseline}
.aw-list li .id{font-family:ui-monospace,Menlo,monospace;font-size:11px;color:var(--dsw-alias-label-secondary);flex:none}
.aw-list li.b .id{color:var(--dsw-alias-state-error-primary);font-weight:600}
.aw-list li.assumption{align-items:flex-start;flex-wrap:wrap}
.aw-list li.assumption .desc{flex:1;min-width:200px}
.aw-list li.assumption .acts{display:flex;gap:6px;margin-left:auto}
.aw-reject{width:100%;display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:4px}
.aw-input,.aw-textarea{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);border-radius:8px;padding:5px 9px;font-size:12px}
.aw-input{height:30px}.aw-textarea{min-height:120px;width:100%;resize:vertical;font-family:inherit;line-height:1.5}
.aw-pre{white-space:pre-wrap;font-family:ui-monospace,Menlo,monospace;font-size:11px;line-height:1.55;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px 12px;max-height:320px;overflow:auto;margin:0}
.aw-md{font-size:12.5px;line-height:1.6}.aw-md h1,.aw-md h2{font-size:13px;margin:12px 0 6px}.aw-md p{margin:6px 0}.aw-md code{font-size:11px;background:var(--dsw-alias-bg-layer-2);padding:1px 4px;border-radius:3px}
.aw-md strong{font-weight:600}
.aw-md ul,.aw-md ol{padding-left:18px;margin:4px 0}.aw-md li{margin:2px 0}
.aw-md blockquote{margin:6px 0;padding:4px 10px;border-left:3px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.aw-md hr{border:0;border-top:1px solid var(--dsw-alias-border-l1);margin:10px 0}
.aw-table{border-collapse:collapse;font-size:11.5px;margin:6px 0;width:100%}
.aw-table th,.aw-table td{border:1px solid var(--dsw-alias-border-l1);padding:3px 8px;text-align:left;vertical-align:top}
.aw-table th{background:var(--dsw-alias-bg-layer-2);font-weight:600}
.aw-table td code{word-break:break-all}
.aw-ev{display:flex;flex-wrap:wrap;gap:6px}.aw-ev span{font-size:11.5px;font-family:ui-monospace,Menlo,monospace;color:var(--dsw-alias-state-business-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:5px;padding:2px 7px}
.aw-empty{color:var(--dsw-alias-label-secondary);padding:40px;text-align:center;line-height:1.8}
/* WI-2026-0073 (AC2): lightweight summary line for the non-ticket tabs — fills the gap between
   the page header and the content without a full KPI row (0062 feedback #2). */
.aw-sumline{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px;font-size:12px;color:var(--dsw-alias-label-secondary)}
/* projects/modes/lessons/backlog panels reuse these shared classes */
.aw-sec{border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.aw-sec .aw-group{margin:0;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}
/* WI-2026-0110 — 项目面板按模式分组（组头 + 组内网格；未分组区同构） */
.aw-pgroup{margin:0 0 14px}.aw-pgroup-head{display:flex;align-items:center;gap:8px;margin:2px 0 8px}
.aw-pgroup-head::after{content:'';flex:1;height:1px;background:var(--dsw-alias-border-l1)}
.aw-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);padding:8px 14px;border-radius:8px;font-size:12px;z-index:60;box-shadow:0 4px 16px color-mix(in srgb, var(--dsw-alias-state-idle-primary) 24%, transparent)}
.aw-modal{position:fixed;inset:0;background:color-mix(in srgb, var(--dsw-alias-label-primary) 26%, transparent);z-index:55;display:flex;align-items:center;justify-content:center;padding:20px}
.aw-modal-box{width:min(640px,100%);max-height:90vh;overflow:auto;background:var(--dsw-alias-bg-layer-1);border-radius:12px;padding:18px 20px;display:flex;flex-direction:column;gap:12px;border:1px solid var(--dsw-alias-border-l1)}
.aw-modal-box h3{margin:0;font-size:15px}
.aw-field{display:flex;flex-direction:column;gap:4px;font-size:12px}.aw-field label{color:var(--dsw-alias-label-secondary)}
.aw-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
.aw-hint{font-size:11px;color:var(--dsw-alias-label-secondary)}
.aw-err{font-size:11px;color:var(--dsw-alias-state-error-primary)}
.aw-danger-text{color:var(--dsw-alias-state-error-primary)}
.aw-warn{font-size:12px;color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);border:1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 32%, transparent);border-radius:7px;padding:6px 10px}
.aw-gapbadge{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);color:var(--dsw-alias-state-warn-primary);font-weight:600}
.aw-conbadge{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-weight:600}
.aw-conbadge.over{border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 40%, transparent);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent);color:var(--dsw-alias-state-warn-primary)}
/* WI-2026-0071 (0062-A): kanban swimlanes (AC-2) + right-hand fold (46px vertical on desktop,
   default collapsed) — done/cancelled are NOT a seventh lane. Derived colors are color-mix only. */
.aw-lanes{display:flex;gap:10px;align-items:stretch}
.aw-lane{flex:1 1 0;min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;overflow:hidden}
.aw-lane-head{display:flex;align-items:center;gap:7px;padding:9px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);min-height:38px;flex:none}
.aw-lane-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary);flex:none}
.aw-lane-dot.brand{background:var(--dsw-alias-state-business-primary)}
.aw-lane-dot.err{background:var(--dsw-alias-state-error-primary)}
.aw-lane-name{font-size:13px;font-weight:600;white-space:nowrap}
.aw-lane-count{font-size:12px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border-radius:999px;padding:0 8px;line-height:20px;flex:none}
.aw-lane-fold{margin-left:auto;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-size:12px;line-height:1;padding:4px;border-radius:6px;flex:none}
.aw-lane-fold:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.aw-lane-fold:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.aw-lane-body{padding:8px;display:flex;flex-direction:column;gap:8px;overflow-y:auto;max-height:520px;min-height:76px}
.aw-lane-empty{font-size:12px;color:var(--dsw-alias-label-caption);text-align:center;padding:14px 0}
.aw-lane-card{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 40%,var(--dsw-alias-bg-layer-1));padding:9px 11px;display:flex;flex-direction:column;gap:6px;cursor:pointer;min-width:0}
.aw-lane-card:hover{border-color:var(--dsw-alias-state-business-primary);outline:none}
.aw-lane-card:focus-visible{border-color:var(--dsw-alias-state-business-primary);outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}
.aw-lane-card.is-blocked{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 55%,transparent)}
.aw-lane-card.is-done{opacity:.78}
.aw-lane-card.is-selected{box-shadow:0 0 0 2px var(--dsw-alias-state-business-primary)}
.aw-lane-card-top{display:flex;align-items:center;gap:8px}
.aw-lane-card-top .aw-stbadge{margin-left:auto}
.aw-lane-card-title{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-lane-card-badges{display:flex;gap:4px;flex-wrap:wrap;min-height:20px;align-items:flex-start}
.aw-lane-card-usage{display:flex;justify-content:space-between;gap:8px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.aw-lane-card-usage .u-left{display:flex;gap:6px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aw-stbadge{font-size:12px;line-height:18px;padding:0 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:transparent;white-space:nowrap}
.aw-stbadge.st-active{color:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 10%,transparent)}
.aw-stbadge.st-blocked{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)}
.aw-stbadge.st-done{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent)}
.aw-stbadge.st-muted{color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-bg-layer-2)}
.aw-fold{flex:none;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;overflow:hidden;min-width:0}
.aw-fold-head{display:flex;align-items:center;gap:8px;width:100%;padding:9px 12px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-size:13px;font-weight:600;cursor:pointer;justify-content:flex-start;text-align:left;white-space:nowrap}
.aw-fold-head:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:-2px}
.aw-fold-arrow{display:inline-block;transition:transform .15s}
.aw-fold.open .aw-fold-arrow{transform:rotate(90deg)}
.aw-fold-body{display:none;padding:8px;gap:6px;flex-direction:column;overflow-y:auto;max-height:520px}
.aw-fold.open .aw-fold-body{display:flex}
.aw-fold-group-title{font-size:12px;color:var(--dsw-alias-label-tertiary);margin:4px 2px 2px}
/* AC-10 state styles (loading skeleton / empty / error+retry / quiet degrade badge — wired in T-A6). */
.aw-skl{border-radius:12px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);animation:aw-pulse 1.2s ease-in-out infinite}
.aw-skl.kpi{height:64px}
.aw-skl.short{height:52px}
.aw-skl-lane{flex:1 1 0;min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:8px;display:flex;flex-direction:column;gap:8px;background:var(--dsw-alias-bg-layer-1)}
.aw-skl-head{height:24px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);animation:aw-pulse 1.2s ease-in-out infinite}
@keyframes aw-pulse{0%,100%{opacity:.5}50%{opacity:.95}}
.aw-state-empty{text-align:center;padding:56px 20px;color:var(--dsw-alias-label-secondary)}
.aw-state-empty .ring{width:44px;height:44px;border-radius:50%;border:2px dashed var(--dsw-alias-border-l2);margin:0 auto 14px}
.aw-state-empty .s{font-size:12px;color:var(--dsw-alias-label-tertiary);line-height:1.7}
.aw-state-empty .aw-btn{margin-top:16px}
.aw-state-error{margin-top:16px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent);border-radius:12px;padding:26px 20px;text-align:center}
/* WI-2026-0099 (AC3): thin stale-error banner — shows alongside live board data, never hides it. */
.aw-state-banner{margin:0 0 12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 7%,transparent);color:var(--dsw-alias-label-primary);border-radius:8px;padding:6px 12px;font-size:12px;text-align:left}
.aw-state-error .t{font-size:13px;color:var(--dsw-alias-label-primary)}
.aw-state-error .s{font-size:12px;color:var(--dsw-alias-label-tertiary);margin-top:6px;word-break:break-all}
.aw-state-error .aw-btn{margin-top:14px}
.aw-quietbadge{display:inline-flex;align-items:center;gap:4px;font-size:12px;padding:2px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
.aw-quietbadge i{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
/* AC-11: three breakpoints unified at 1280/767 (board's legacy 860 retired; contract §3). */
@media (min-width:1280px){
  .aw-fold{flex:0 0 46px}
  .aw-fold.open{flex:1 1 0}
  .aw-fold:not(.open) .aw-fold-head{writing-mode:vertical-rl;justify-content:flex-start;gap:10px;padding:12px 0;height:100%}
  .aw-fold:not(.open) .aw-fold-arrow{display:none}
  .aw-lane.is-collapsed{flex:0 0 46px}
  .aw-lane.is-collapsed .aw-lane-head{writing-mode:vertical-rl;height:100%;border-bottom:0;padding:12px 0;gap:10px}
  .aw-lane.is-collapsed .aw-lane-fold{margin-top:auto;margin-left:0}
  .aw-lane.is-collapsed .aw-lane-body{display:none}
}
@media (max-width:1279px){
  .aw-lanes{display:grid;grid-template-columns:repeat(3,1fr)}
  .aw-lane-fold{display:none}
  .aw-fold{grid-column:1/-1}
  .aw-kpis{grid-template-columns:repeat(2,1fr)}
  .aw-lane.is-collapsed .aw-lane-body{display:none}
}
@media (max-width:767px){
  .aw-lanes{grid-template-columns:1fr}
  .aw-kpis{grid-template-columns:repeat(2,1fr)}
  .aw-tab{padding:6px 9px}
  .aw-page{padding:calc(16px + var(--dsh-frame-top-clearance, 0px)) 16px 32px}
  .aw-badge{width:100vw}
}
/* WI-2026-0067 — settings page four partitions（0062 基座契约：仅 alias 令牌 + color-mix 派生，
   无 hex/rgb 直写；字号阶梯 14/13/12/11 沿用）。 */
.aw-sec-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:10px;padding:10px 14px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2)}
.aw-sec-head h3{margin:0;font-size:14px;font-weight:600;color:var(--dsw-alias-label-primary)}
.aw-sec-head .aw-hint{margin:0}
.aw-setbody{padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.aw-setrow{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.aw-setrow .aw-input{width:110px}
/* 分区① 面板整体迁入（组件零改动）：中和面板自带的 .aw-page 页面级外观（高度/滚动/内边距/
   底色）——只在本页分区体内生效，面板 head/body/弹窗结构与交互原样保留。 */
.aw-setbody .aw-page{height:auto;min-height:0;overflow:visible;padding:0;background:transparent}
`


    function fmtMinutes(m) { if (m == null) return '—'; if (m < 60) return `${m} min`; return `${Math.floor(m / 60)}h ${m % 60}m` }

    /* ───────── WI-2026-0021 — board sort primitives (client copy) ─────────
     * The DSH web module loader has no relative `require`, so client.js cannot import
     * lib/board-sort.js (the node-tested single source of truth). Below are its inline
     * copies, exposed as `__pure` on the plugin definition; test/board-sort.test.js
     * drift-checks lib vs client on a fixed fixture — keep the two in sync. */
    const SORT_MODES = ['created-desc', 'created-asc', 'usage-desc', 'usage-asc']
    const DEFAULT_SORT_MODE = 'created-desc'
    function normalizeSortMode(v, fallback = DEFAULT_SORT_MODE) { return SORT_MODES.includes(v) ? v : fallback }
    function usageEntryOf(usageMap, id) { return usageMap && typeof usageMap.get === 'function' ? usageMap.get(id) : undefined }
    function compareTickets(a, b, mode, usageMap) {
      if (mode === 'usage-desc' || mode === 'usage-asc') {
        const ua = usageEntryOf(usageMap, a.id)
        const ub = usageEntryOf(usageMap, b.id)
        if (!ua && ub) return 1 // V-d: no-data tickets sink to the bottom in BOTH directions
        if (ua && !ub) return -1
        if (ua && ub) {
          const d = ua.tokens - ub.tokens
          if (d !== 0) return mode === 'usage-desc' ? -d : d
        }
        return 0
      }
      // V-g: createdAt is already Date.parse ms (or null) — numeric compare, never string.
      const ta = Number.isFinite(a && a.createdAt) ? a.createdAt : null
      const tb = Number.isFinite(b && b.createdAt) ? b.createdAt : null
      if (ta === null && tb === null) return 0
      if (ta === null) return 1
      if (tb === null) return -1
      return mode === 'created-asc' ? ta - tb : tb - ta
    }
    function sortGroupedTickets(grouped, mode, usageMap) {
      const entries = grouped instanceof Map ? [...grouped.entries()] : Array.isArray(grouped) ? grouped : []
      return entries.map(([ws, list]) => [ws, [...(Array.isArray(list) ? list : [])].sort((x, y) => compareTickets(x, y, mode, usageMap))])
    }
    function buildUsageMap(summary) {
      if (!summary || typeof summary !== 'object' || !Array.isArray(summary.tickets)) return null // V-c: never throw
      const map = new Map()
      for (const t of summary.tickets) {
        if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !t.id) continue
        const runs = Array.isArray(t.runs) ? t.runs.length : 0
        if (runs <= 0) continue
        map.set(t.id, { tokens: (Number(t.inputTokens) || 0) + (Number(t.outputTokens) || 0), calls: Number(t.calls) || 0, runs })
      }
      return map
    }
    function trim1(x) { const s = x.toFixed(1); return s.endsWith('.0') ? s.slice(0, -2) : s }
    function abbrevTokens(n) {
      const v = Number(n)
      if (!Number.isFinite(v)) return '—'
      const abs = Math.abs(v)
      if (abs >= 1e6) return trim1(v / 1e6) + 'M'
      if (abs >= 1e3) return trim1(v / 1e3) + 'k'
      return String(Math.round(v))
    }

    /* ───────── WI-2026-0059 — board sort dim×dir（UI 实际走的排序路径）─────────
     * 维度=工单号：WI-2026-NNNN 按**数字后缀**比较（无数字后缀/一方无 → 回退整串字符串比较）；
     * 创建时间维度退役（需求方实证：批量开票共用同一 createdAt，排序失真），0021 的 created
     * 分支不再被 UI 触达。方向独立成轴：desc=新票在前（默认）。工单用量保留为第二维度（0021
     * 引入，本票未撤），无数据票据沿用 V-d 语义：两个方向都沉底、不随方向翻转。
     * 注意：上方 lib/board-sort.js 镜像**原样保留**——test/board-sort.test.js 以「client==lib
     * 四模式逐一一致」做漂移断言，而 lib 与该测试均不在本票范围（恰 client.js+package.json）；
     * created 比较代码仅存在于该漂移镜像中，active 路径与 UI/键集已无 created。 */
    const SORT_DIMS = ['id', 'usage']
    const SORT_DIRS = ['desc', 'asc']
    const DEFAULT_SORT_DIM = 'id'
    const DEFAULT_SORT_DIR = 'desc'
    const DEFAULT_SORT_PREF = `${DEFAULT_SORT_DIM}-${DEFAULT_SORT_DIR}` // 'id-desc' 新票在前
    const SORT_PREFS = SORT_DIMS.flatMap((d) => SORT_DIRS.map((r) => `${d}-${r}`))
    function normalizeSortPref(v, fallback = DEFAULT_SORT_PREF) { return SORT_PREFS.includes(v) ? v : fallback }
    // 'WI-2026-0059' → 59（数字后缀）；无结尾数字 → null（调用方回退整串比较）。
    function ticketIdSuffix(id) { const m = /(\d+)$/.exec(String(id == null ? '' : id)); return m ? Number(m[1]) : null }
    function compareTicketIds(a, b) {
      const sa = String(a == null ? '' : a)
      const sb = String(b == null ? '' : b)
      const na = ticketIdSuffix(sa)
      const nb = ticketIdSuffix(sb)
      if (na !== null && nb !== null) return na === nb ? 0 : (na < nb ? -1 : 1)
      return sa === sb ? 0 : (sa < sb ? -1 : 1) // 非数字（或一方非数字）→ 字符串回退
    }
    function compareTicketsByDim(a, b, dim, dir, usageMap) {
      if (dim === 'usage') {
        const ua = usageEntryOf(usageMap, a.id)
        const ub = usageEntryOf(usageMap, b.id)
        if (!ua && ub) return 1 // V-d：无数据沉底，两个方向都不翻
        if (ua && !ub) return -1
        if (ua && ub) {
          const d = ub.tokens - ua.tokens
          if (d !== 0) return dir === 'desc' ? d : -d
        }
        return 0
      }
      const c = compareTicketIds(a && a.id, b && b.id)
      return dir === 'asc' ? c : -c
    }
    function sortGroupedTicketsDimDir(grouped, dim, dir, usageMap) {
      const entries = grouped instanceof Map ? [...grouped.entries()] : Array.isArray(grouped) ? grouped : []
      return entries.map(([ws, list]) => [ws, [...(Array.isArray(list) ? list : [])].sort((x, y) => compareTicketsByDim(x, y, dim, dir, usageMap))])
    }

    /* ───────── WI-2026-0067 — settings-page sort resolution (pure) ─────────
     * 排序读侧优先级（DR-6 单真源）：config 命中（dim+dir 双合法）→ 覆盖本地 → localStorage
     * `aw.sortMode` 兜底 → 默认 id-desc。sortPrefFromConfig 把服务端 {dim,dir} 对象归一成合并
     * 值（残缺/垃圾 → null = 不覆盖本地）；resolveSortPref 是 BoardPage 初始化与配置页回显共
     * 用的判定原语。SORT_DIMS/SORT_DIRS 与 lib/autowonder-config.js 常量的同步由
     * test/autowonder-config.test.js 漂移守卫锁定（api-contract §6 枚举落点表）。 */
    function sortPrefFromConfig(sort) {
      if (!sort || typeof sort !== 'object') return null
      if (!SORT_DIMS.includes(sort.dim) || !SORT_DIRS.includes(sort.dir)) return null
      return `${sort.dim}-${sort.dir}`
    }
    function resolveSortPref(configSort, stored, fallback = DEFAULT_SORT_PREF) {
      const fromConfig = sortPrefFromConfig(configSort)
      if (fromConfig) return fromConfig
      return normalizeSortPref(stored, fallback)
    }

    /* ───────── WI-2026-0071 (0062-A) — kanban lane builder (pure) ─────────
     * Prototype board.html / design.md §2.1: the main view is a status swimlane board —
     * exactly SIX active lanes; done/cancelled live in the right-hand fold (NOT a seventh
     * lane); intake+clarifying+planning merge into the pending lane (DR-1, card badges keep
     * the real status). dim×dir sorts INSIDE each lane (V-e) reusing the 0059 primitives;
     * usage no-data sinks last in BOTH directions (V-d). The status filter is card-level:
     * lane structure is constant, only membership/counts change. Unknown statuses are
     * ignored. Consumes board-all's flat tickets (groups[].tickets[] already carries every
     * needed field — zero route changes, design.md §1/§3). */
    const LANE_DEFS = [
      { key: 'pending', dot: 'idle', statuses: ['intake', 'clarifying', 'planning'] },
      { key: 'implementing', dot: 'brand', statuses: ['implementing'] },
      { key: 'reviewing', dot: 'brand', statuses: ['reviewing'] },
      { key: 'testing', dot: 'brand', statuses: ['testing'] },
      { key: 'releasing', dot: 'brand', statuses: ['releasing'] },
      { key: 'blocked', dot: 'err', statuses: ['blocked'] },
    ]
    // localStorage aw.filter read guard: 'all' or a pipeline status; junk → 'all'.
    // UI dropdown shows the prototype's 8 options (all + 7 statuses); the guard whitelist
    // accepts all 10 statuses so hand-edited-but-valid values are never falsely reset.
    const FILTER_ALL = 'all'
    const FILTER_ENUMS = ['intake', 'clarifying', 'planning', 'implementing', 'reviewing', 'testing', 'releasing', 'blocked', 'done', 'cancelled']
    function normalizeFilter(v, fallback = FILTER_ALL) { return v === FILTER_ALL || FILTER_ENUMS.includes(v) ? v : fallback }
    function groupedLanesOf(tickets, dim, dir, usageMap, filter = FILTER_ALL) {
      const list = Array.isArray(tickets) ? tickets : []
      const f = filter === FILTER_ALL ? null : filter
      const inScope = (x) => !f || (x && x.status === f)
      const byDim = (a, b) => compareTicketsByDim(a, b, dim, dir, usageMap)
      const pick = (pred) => list.filter((x) => x && pred(x) && inScope(x)).sort(byDim)
      return {
        lanes: LANE_DEFS.map((def) => ({ key: def.key, dot: def.dot, tickets: pick((x) => def.statuses.includes(x.status)) })),
        fold: { done: pick((x) => x.status === 'done'), cancelled: pick((x) => x.status === 'cancelled') },
      }
    }

    /* ───────── WI-2026-0073 — non-ticket tab summary + badge gating (pure) ─────────
     * 0062 验收反馈 #2/#3：项目/模式页汇总行的计数口径 + 全局徽章页签守卫。待办池与经验页
     * 的汇总数直接消费服务端预聚合计数（backlog counts.digest / lessons total），前端不重算
     * ——防止双端口径漂移。project complete = 五命令全配，与项目卡片 cmds x/5 标签同口径；
     * mode builtin 判定沿用 0057 的 builtin===true 旗标语义。 */
    function projectSummaryOf(projects) {
      const list = Array.isArray(projects) ? projects.filter((p) => p && typeof p === 'object') : []
      const complete = list.filter((p) => ['install', 'build', 'test', 'start', 'health'].every((k) => Boolean(p.preview && p.preview[k]))).length
      return { total: list.length, complete }
    }
    /**
     * WI-2026-0110 — 项目按模式分组（配置页项目面板显示面；数据模型 modeIds 见 lib/project-store.js）。
     * 纯函数（__pure 测试面，test/project-groups.test.js）。规则（需求方拍板语义）：
     * - 组序 = modes.json 数组序（DR③）；只渲染有项目的组；
     * - 项目多绑 → 在每个绑定且「存在且启用」的模式组重复出现；
     * - 引用了不存在/停用模式：仍有有效组 → 只在有效组出现并带 dangling 警示（不丢数据）；
     *   全部失效或空 modeIds → 落「未分组」区；仅「有绑定但全失效」才带警示（空绑定=用户没绑，无警示）。
     */
    function projectGroupsOf(projects, modes) {
      const list = Array.isArray(projects) ? projects.filter((p) => p && typeof p === 'object' && p.id) : []
      const modeList = Array.isArray(modes) ? modes.filter((m) => m && typeof m === 'object' && m.id) : []
      const byId = new Map(modeList.map((m) => [m.id, m]))
      const indexOf = new Map(modeList.map((m, i) => [m.id, i]))
      const groups = new Map(modeList.map((m) => [m.id, []]))
      const ungrouped = []
      for (const p of list) {
        const ids = Array.isArray(p.modeIds) ? p.modeIds.filter((x) => typeof x === 'string') : []
        const valid = [...new Set(ids)].filter((id) => byId.has(id) && byId.get(id).enabled !== false)
        const dangling = [...new Set(ids)].filter((id) => !valid.includes(id))
        if (valid.length) for (const id of valid) groups.get(id).push({ project: p, dangling })
        else ungrouped.push({ project: p, warn: ids.length > 0, dangling })
      }
      return {
        groups: modeList.filter((m) => groups.get(m.id).length > 0).map((m) => ({ id: m.id, name: m.name || m.id, enabled: m.enabled !== false, items: groups.get(m.id) })),
        ungrouped,
      }
    }
    function modesSummaryOf(modes) {
      const list = Array.isArray(modes) ? modes.filter((m) => m && typeof m === 'object') : []
      const builtin = list.filter((m) => m.builtin === true).length
      return { total: list.length, builtin, custom: list.length - builtin }
    }
    // AC3 徽章收编：全局并发徽章 + 规范缺口徽章仅工单页签渲染。quiet 连接态徽章不在本判定内
    // （0062 契约：quiet ⇔ SSE 断开，属于全页签连接状态，不是工单专属指标）。
    function ticketOnlyBadges(tab) { return tab === 'tickets' }

    /* ───────── WI-2026-0024 — rule gaps (client copy) ─────────
     * Canonical implementation: lib/routes.js openGapTotalOf — same loader constraint as the sort
     * primitives above (no relative require), so the browser copy is inline. Counts open gaps
     * from a /rule-gaps response (aggregate {groups:[…]} or single-workspace {gaps}); an unusable
     * shape → null so the header badge degrades silently. test/rule-gaps.test.js drift-checks
     * lib vs client on fixtures — keep the two in sync. */
    function openGapTotalOf(payload) {
      if (!payload || typeof payload !== 'object') return null
      if (Array.isArray(payload.groups)) {
        return payload.groups.reduce((n, g) => n + (g && Array.isArray(g.gaps) ? g.gaps.length : 0), 0)
      }
      if (Array.isArray(payload.gaps)) return payload.gaps.length
      return null
    }

    /** n2 (WI-2026-0016): strict port input — blank = auto (0); otherwise an integer string 0–65535 only.
     *  No silent coercion (the old `Number(v) || 0` swallowed garbage as 0), mirroring the server's
     *  strict ERR_BAD_PREVIEW_CONFIG semantics (A-7). */
    function parsePortInput(v) {
      const s = String(v ?? '').trim()
      if (s === '') return { ok: true, port: 0 }
      if (!/^\d+$/.test(s)) return { ok: false }
      const n = Number(s)
      return n >= 0 && n <= 65535 ? { ok: true, port: n } : { ok: false }
    }

    /** Minimal Markdown → React for ticket bodies and ledgers: headings, bold, inline code, lists, tables, hr, links-as-text. */
    function renderMarkdown(src) {
      const inline = (s) => {
        const parts = []
        const re = /(\*\*[^*]+\*\*|`[^`]+`)/g
        let last = 0, m, k = 0
        while ((m = re.exec(s))) {
          if (m.index > last) parts.push(s.slice(last, m.index))
          const tok = m[0]
          if (tok.startsWith('**')) parts.push(h('strong', { key: 'b' + (k++) }, tok.slice(2, -2)))
          else parts.push(h('code', { key: 'c' + (k++) }, tok.slice(1, -1)))
          last = m.index + tok.length
        }
        if (last < s.length) parts.push(s.slice(last))
        return parts
      }
      const lines = String(src || '').replace(/\r\n/g, '\n').split('\n')
      const out = []
      let list = null, table = null, para = []
      const key = () => 'k' + out.length + '-' + Math.random().toString(36).slice(2, 6)
      const flushPara = () => { if (para.length) { out.push(h('p', { key: key() }, inline(para.join(' ')))); para = [] } }
      const flushList = () => { if (list) { out.push(h(list.ordered ? 'ol' : 'ul', { key: key() }, list.items)); list = null } }
      const flushTable = () => {
        if (!table) return
        const [head, ...rows] = table
        out.push(h('table', { key: key(), className: 'aw-table' },
          h('thead', null, h('tr', null, head.map((c, i) => h('th', { key: i }, inline(c))))),
          h('tbody', null, rows.map((r, i) => h('tr', { key: i }, r.map((c, j) => h('td', { key: j }, inline(c))))))))
        table = null
      }
      for (const raw of lines) {
        const line = raw.replace(/\s+$/, '')
        if (/^\s*$/.test(line)) { flushPara(); flushList(); flushTable(); continue }
        const cells = line.trim().startsWith('|') ? line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()) : null
        if (cells && !cells.every((c) => /^:?-{2,}:?$/.test(c))) { flushPara(); flushList(); (table ||= []).push(cells); continue }
        if (cells) continue // separator row
        flushTable()
        const hm = line.match(/^(#{1,6})\s+(.*)$/)
        if (hm) { flushPara(); flushList(); out.push(h('h' + Math.min(hm[1].length + 1, 6), { key: key() }, inline(hm[2]))); continue }
        if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flushPara(); flushList(); out.push(h('hr', { key: key() })); continue }
        const lm = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/)
        if (lm) { flushPara(); flushTable(); (list ||= { ordered: /\d/.test(lm[1]), items: [] }).items.push(h('li', { key: key() }, inline(lm[2]))); continue }
        if (/^>\s?/.test(line)) { flushPara(); flushList(); out.push(h('blockquote', { key: key() }, inline(line.replace(/^>\s?/, '')))); continue }
        flushList(); para.push(line)
      }
      flushPara(); flushList(); flushTable()
      return out
    }
    function NavIcon({ size }) {
      const s = size || 18
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('rect', { x: 3.5, y: 4.5, width: 17, height: 15, rx: 2 }), h('path', { d: 'M3.5 9.5h17' }), h('path', { d: 'M8 4.5v-2M16 4.5v-2' }), h('path', { d: 'M7.5 13h4M7.5 16h7' }))
    }
    async function api(path, opts) {
      const res = await fetch(path.startsWith('/autowonder') ? path : `autowonder${path}`, { credentials: 'same-origin', ...opts, headers: { ...(opts?.body ? { 'content-type': 'application/json' } : {}), ...(opts?.headers || {}) } })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      return data
    }
    const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) })
    const patch = (path, body) => api(path, { method: 'PATCH', body: JSON.stringify(body) }) // WI-2026-0031: backlog 改优先级/标题

    /* ───────── detail drawer ───────── */
    /* WI-2026-0071: kanban lane card (AC-3 minimal info set): id + title (ellipsis) + size +
       squad + REAL status badge + usage summary (or quiet placeholder when /ticket-usage/summary
       is unavailable) + spent time. Card hover title keeps the workspace full path (design.md:
       lanes aggregate across workspaces, zero info loss). Keyboard: Enter/space opens the drawer. */
    function LaneCard({ tk, tr, usage, usageAvailable, selected, onOpen }) {
      return h('div', { className: 'aw-lane-card' + (tk.status === 'blocked' ? ' is-blocked' : '') + (tk.status === 'done' ? ' is-done' : '') + (selected ? ' is-selected' : ''),
        onClick: () => onOpen(tk), role: 'button', tabIndex: 0, 'aria-pressed': selected, title: `${tk.workspace}/${tk.id}`,
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(tk) } } },
        h('div', { className: 'aw-lane-card-top' },
          h('span', { className: 'aw-id' }, tk.id),
          tk.size ? h('span', { className: 'aw-stbadge' }, tk.size) : null),
        h('div', { className: 'aw-lane-card-title', title: tk.title }, tk.title || '(untitled)'),
        h('div', { className: 'aw-lane-card-badges' },
          h('span', { className: 'aw-tag' }, tr('squad.' + tk.squad) || tk.squad),
          h('span', { className: 'aw-stbadge ' + (STATUS_CLS[tk.status] || 'st-muted') }, tr('status.' + tk.status) || tk.status)),
        h('div', { className: 'aw-lane-card-usage' },
          h('span', { className: 'u-left' },
            usageAvailable
              ? (usage && Number.isFinite(usage.tokens)
                ? h('span', { title: `${usage.tokens.toLocaleString('en-US')} tokens · ${usage.runs} runs` }, `${tr('card.usage')} ${abbrevTokens(usage.tokens)}`)
                : h('span', null, '—'))
              : h('span', { className: 'u-ph' }, tr('card.usageUnavailable'))),
          h('span', null, `${tr('col.time')} ${fmtMinutes(tk.minutes)}`)))
    }

    function AssumptionRow({ r, tr, busy, onDecide }) {
      const [rejecting, setRejecting] = useState(false)
      const [note, setNote] = useState('')
      const [title, setTitle] = useState('')
      const li = h('li', { className: 'assumption' },
        h('span', { className: 'id' }, r.id), h('span', { className: 'desc' }, r.desc),
        h('span', { className: 'acts' },
          h('button', { type: 'button', className: 'aw-btn sm', disabled: busy, onClick: () => onDecide(r, 'accept') }, tr('detail.accept')),
          h('button', { type: 'button', className: 'aw-btn sm danger', disabled: busy, onClick: () => setRejecting((v) => !v) }, tr('detail.reject'))),
        rejecting && h('div', { className: 'aw-reject' },
          h('input', { className: 'aw-input', style: { flex: 1 }, placeholder: tr('detail.rejectNote'), value: note, onChange: (e) => setNote(e.target.value) }),
          h('input', { className: 'aw-input', style: { flex: 1 }, placeholder: tr('detail.rejectTitle'), value: title, onChange: (e) => setTitle(e.target.value) }),
          h('button', { type: 'button', className: 'aw-btn sm danger', disabled: busy, onClick: () => { setRejecting(false); onDecide(r, 'reject', { note, newTitle: title }) } }, tr('detail.confirmReject')),
          h('button', { type: 'button', className: 'aw-btn sm', onClick: () => setRejecting(false) }, tr('detail.cancel')),
          h('div', { className: 'aw-hint', style: { width: '100%' } }, tr('detail.rejectPrompt'))))
      return li
    }

    function Detail({ workspace, id, tr, ctx, onClose, onChanged, toast }) {
      const [d, setD] = useState(null)
      const [err, setErr] = useState(null)
      const [busy, setBusy] = useState(false)
      // WI-2026-0100：详情抽屉语义对齐统一编排（helper 三语义+单次重试）——修复前 .then(setD)
      // 成功不清 err，是粘滞错误条家族的第四处。按参数 keying（workspace/id），选票变化即重拉；
      // 按工单目标 2 显式豁免全局轮询（不进 panel-loaders 注册表）：跨面板刷新拍不重拉用户
      // 正在阅读的抽屉，瞬断自愈由本组件自身的 useLoadRetry 兜底。
      const load = useCallback(() => loadWithRecovery(() => api(`/autowonder/ticket?workspace=${encodeURIComponent(workspace)}&id=${encodeURIComponent(id)}`), { setErr, setData: setD }), [workspace, id])
      useLoadRetry(err, load)
      useEffect(() => { setD(null); setErr(null); load() }, [load])
      // WI-2026-0014: live preview status pill (best-effort; no project → gray state stays)
      const [pv, setPv] = useState(null)
      useEffect(() => {
        let live = true
        api(`/autowonder/preview?workspace=${encodeURIComponent(workspace)}&id=${encodeURIComponent(id)}`).then((x) => { if (live) setPv(x) }).catch(() => {})
        return () => { live = false }
      }, [workspace, id])
      // WI-2026-0024: open rule gaps for this workspace (read-only, best-effort). A failed fetch
      // keeps the '—' placeholder instead of falsely claiming "no unrouted gaps".
      const [gaps, setGaps] = useState(null)
      useEffect(() => {
        let live = true
        api(`/autowonder/rule-gaps?workspace=${encodeURIComponent(workspace)}&status=open`)
          .then((d) => { if (live) setGaps(Array.isArray(d?.gaps) ? d.gaps : []) })
          .catch(() => { if (live) setGaps(null) })
        return () => { live = false }
      }, [workspace])
      useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [onClose])
      useEffect(() => { document.querySelector('.aw-badge-head .aw-btn')?.focus() }, [])
      // WI-2026-0082 (AC2): open or switch ticket (workspace/id identity change) → drawer scroll back to top.
      const bodyRef = useRef(null)
      useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0 }, [workspace, id])

      const openInDispatcher = () => {
        const uiWorkspace = ctx.get('uiWorkspace')
        if (!uiWorkspace) { toast(tr('msg.presetUnavailable')); return }
        uiWorkspace.startSession(undefined, { clearPreviousDraft: false, agentPreset: DISPATCHER_PRESET, prompt: `处理工单 tickets/${id}`, whenDraftExists: 'replace' })
      }
      const decide = async (r, decision, extra) => {
        setBusy(true)
        try {
          const res = await post('/autowonder/assumption', { workspace, id, n: r.n, decision, note: extra?.note, newTitle: extra?.newTitle || undefined })
          toast(decision === 'accept' ? tr('detail.assumptionAccepted').replace('{n}', r.n) : tr('detail.assumptionRejected').replace('{n}', r.n).replace('{follow}', res.followUp ? ` → 已开 ${res.followUp.id}` : ''))
          await load(); onChanged?.()
        } catch (e) { toast(String(e.message || e)) } finally { setBusy(false) }
      }

      let body
      // WI-2026-0100 (AC5)：正文在场时错误降级为细提示条不遮数据（0099 board 式样推广）——
      // 全错误态仅在尚无任何数据时（err && !d），staleBanner 插在抽屉正文顶部。
      if (err && !d) body = h('div', { className: 'aw-empty' }, `${tr('page.error')}: ${err}`)
      else if (!d) body = h('div', { className: 'aw-empty' }, tr('page.loading'))
      else {
        const fm = d.fm
        const kv = [
          h('dt', { key: 's' }, tr('col.status')), h('dd', { key: 's2' }, `${tr('status.' + fm.status) || fm.status} · ${fm.step}`),
          h('dt', { key: 'a' }, tr('col.assignee')), h('dd', { key: 'a2' }, tr('role.' + fm.assignee) || fm.assignee),
          h('dt', { key: 'q' }, 'squad / size'), h('dd', { key: 'q2' }, `${fm.squad} / ${fm.size || '—'}`),
          h('dt', { key: 'r' }, 'repo'), h('dd', { key: 'r2' }, fm.repo),
          h('dt', { key: 'b' }, 'branch'), h('dd', { key: 'b2' }, fm.branch),
          ...(fm.project ? [h('dt', { key: 'pj' }, tr('detail.project')), h('dd', { key: 'pj2' }, fm.project)] : []),
          ...(fm.code_root ? [h('dt', { key: 'cr' }, tr('detail.codeRoot')), h('dd', { key: 'cr2' }, fm.code_root)] : []),
        ]
        if (fm.base_commit) kv.push(h('dt', { key: 'c' }, 'base..head'), h('dd', { key: 'c2' }, `${fm.base_commit.slice(0, 12)}..${(fm.head_commit || '').slice(0, 12)}`))
        if (fm.review_round || fm.test_round) kv.push(h('dt', { key: 'n' }, 'rounds'), h('dd', { key: 'n2' }, `review ${fm.review_round || 0} / test ${fm.test_round || 0}`))
        const sec = (title, ...kids) => h('div', { className: 'aw-sec' }, h('h4', null, title), ...kids)
        const openActions = d.openItems.filter((r) => r.prefix !== 'A')
        const openAssumptions = d.openItems.filter((r) => r.prefix === 'A')
        const openLis = openActions.map((r) => h('li', { key: r.id, className: ['R', 'DEF', 'Q'].includes(r.prefix) ? 'b' : '' },
          h('span', { className: 'id' }, r.id), h('span', null, r.desc), h('span', { className: 'id' }, `${r.by}·${r.step}`)))
        body = h(React.Fragment, null,
          fm.blocked_reason && sec(tr('detail.blocked'), h('div', { className: 'aw-md aw-danger-text' }, fm.blocked_reason)),
          sec(tr('detail.openItems'), openActions.length === 0 ? h('div', { className: 'aw-hint' }, tr('detail.noOpen')) : h('ul', { className: 'aw-list' }, openLis)),
          sec(tr('detail.assumptions'), openAssumptions.length === 0 ? h('div', { className: 'aw-hint' }, tr('detail.noAssumptions'))
            : h('ul', { className: 'aw-list' }, openAssumptions.map((r) => h(AssumptionRow, { key: r.id, r, tr, busy, onDecide: decide })))),
          sec(tr('detail.evidence'), d.evidence.length === 0 ? h('div', { className: 'aw-hint' }, '—') : h('div', { className: 'aw-ev' }, d.evidence.map((f) => h('span', { key: f, title: `${d.dir}/evidence/${f}` }, f)))),
          // WI-2026-0024: workspace-wide open rule gaps (ticket + rule + date), right after the
          // evidence section; routing them is a dispatcher action (TICKET goal 3 — deliberately
          // no resolve entry point on the board yet).
          sec(tr('detail.ruleGaps'), gaps == null ? h('div', { className: 'aw-hint' }, '—')
            : gaps.length === 0 ? h('div', { className: 'aw-hint' }, tr('detail.noRuleGaps'))
            : h('ul', { className: 'aw-list' }, gaps.map((g) => h('li', { key: `${g.ticket || ''}|${g.rule || ''}`, className: 'gap' },
              h('span', { className: 'id' }, g.ticket || '—'),
              h('span', { style: { flex: 1, minWidth: 200 } }, g.rule || '—'),
              h('span', { className: 'id' }, String(g.at || '').slice(0, 10)))))),
          fm.project && sec(tr('detail.preview'), pv == null ? h('div', { className: 'aw-hint' }, '—')
            : pv.running ? h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
                h('span', { className: 'aw-pill running' }, h('i'), tr('detail.previewRunning').replace('{port}', String(pv.port ?? ''))),
                pv.url ? h('span', { className: 'aw-hint' }, `${tr('detail.previewUrl')}: ${pv.url}`) : null)
              : h('span', { className: 'aw-pill' }, h('i'), tr('detail.previewStopped'))),
          sec(tr('detail.body'), h('div', { className: 'aw-md' }, renderMarkdown(d.body))),
          sec(tr('detail.log'), h('div', { className: 'aw-md' }, renderMarkdown(d.log))),
          d.handoff && sec(tr('detail.handoff'), h('div', { className: 'aw-md' }, renderMarkdown(d.handoff))))
      }
      // WI-2026-0100 (AC5)：正文在场时错误降级为细提示条，工单内容继续用最后成功载荷渲染。
      const staleBanner = err && d ? h('div', { className: 'aw-state-banner', role: 'status' }, `${tr('page.error')}: ${err}`) : null
      return h(React.Fragment, null,
        h('div', { className: 'aw-backdrop', onClick: onClose }),
        h('div', { className: 'aw-badge', role: 'dialog', 'aria-modal': true, 'aria-label': tr('detail.title') },
          h('div', { className: 'aw-badge-head' },
            h('div', { style: { minWidth: 0 } }, h('div', { className: 'aw-id' }, id), h('div', { style: { fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }, title: d?.fm?.title || '' }, d?.fm?.title || '')),
            h('div', { style: { display: 'flex', gap: 8, flex: 'none' } },
              h('button', { type: 'button', className: 'aw-btn primary', onClick: openInDispatcher, title: tr('detail.openHint') }, tr('detail.open')),
              h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, tr('detail.close')))),
          h('div', { className: 'aw-badge-body', ref: bodyRef }, staleBanner, body)))
    }

    /* ───────── new ticket modal ───────── */
    function NewTicketModal({ workspaces, initialWorkspace, tr, ctx, onClose, onCreated, toast }) {
      const wsOptions = workspaces.length ? workspaces : [{ path: initialWorkspace, title: initialWorkspace }]
      const [form, setForm] = useState({ workspace: initialWorkspace || wsOptions[0]?.path || '', id: '', title: '', mode: 'it', squad: 'standard', size: 'S', repo: '', project: '', body: '' })
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState(null)
      // WI-2026-0014: project dropdown auto-fills the repo (still editable — manual path stays, AC-6)
      const [projects, setProjects] = useState([])
      useEffect(() => {
        const wsx = initialWorkspace || wsOptions[0]?.path
        if (!wsx) return
        api(`/autowonder/projects?workspace=${encodeURIComponent(wsx)}`).then((d) => setProjects(d.projects || [])).catch(() => {})
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [initialWorkspace])
      // WI-2026-0030: modes registry feeds the mode dropdown and filters squad options (DEC-2/3).
      // Silent degrade: a failed fetch keeps modes empty → no dropdown, squad list falls back to
      // the current SQUADS constant (pre-0030 behavior), create still works with the default it.
      const [modes, setModes] = useState([])
      useEffect(() => {
        const wsx = initialWorkspace || wsOptions[0]?.path
        if (!wsx) return
        api(`/autowonder/modes?workspace=${encodeURIComponent(wsx)}`).then((d) => setModes(Array.isArray(d?.modes) ? d.modes : [])).catch(() => {})
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [initialWorkspace])
      // D-2（QA 交接）：mode 下拉切换后 squad 选项随之过滤；清单不可用时回退现状 SQUADS 常量。
      const modeEntry = modes.find((m) => m && m.id === form.mode)
      const squadOptions = Array.isArray(modeEntry?.squads) && modeEntry.squads.length ? modeEntry.squads : SQUADS
      const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
      const openInDispatcher = (id) => {
        const uiWorkspace = ctx?.get?.('uiWorkspace')
        if (!uiWorkspace) { toast(tr('msg.presetUnavailable')); return }
        uiWorkspace.startSession(undefined, { clearPreviousDraft: false, agentPreset: DISPATCHER_PRESET, prompt: `处理工单 tickets/${id}`, whenDraftExists: 'replace' })
        onClose()
      }
      const submit = async () => {
        setBusy(true)
        try {
          const r = await post('/autowonder/ticket', { ...form, workspace: form.workspace || initialWorkspace, id: form.id?.trim() || undefined, type: 'feature', mode: form.mode || 'it', project: form.project || undefined })
          setResult(r); onCreated?.(); toast(tr('new.created').replace('{id}', r.id).replace('{n}', (r.lessonHints || []).length))
        } catch (e) { toast(String(e.message || e)) } finally { setBusy(false) }
      }
      const field = (label, control) => h('div', { className: 'aw-field' }, h('label', null, label), control)
      let content
      if (result) {
        const warns = result.warnings || []
        const hints = result.lessonHints || []
        content = [
          h('div', null, h('div', { className: 'aw-id' }, result.id), h('div', { style: { fontWeight: 600 } }, result.fm.title)),
          warns.length > 0 && h('div', { className: 'aw-warn' }, `${tr('new.warnings')}: ${warns.join('；')}`),
          hints.length > 0 && h('div', { className: 'aw-sec' }, h('h4', null, 'lessonHints'), h('ul', { className: 'aw-list' }, hints.map((x) => h('li', { key: x.id + x.title }, h('span', { className: 'id' }, x.id), h('span', null, x.title))))),
          h('div', { className: 'aw-row', style: { gridTemplateColumns: 'auto auto 1fr' } },
            h('button', { type: 'button', className: 'aw-btn primary', onClick: () => openInDispatcher(result.id) }, tr('detail.open')),
            h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, tr('detail.close'))),
        ].filter(Boolean)
      } else {
        content = [
          wsOptions.length > 1 && h('div', { className: 'aw-field' }, h('label', null, tr('new.workspace')),
            h('select', { className: 'aw-select', value: form.workspace, onChange: set('workspace') },
              wsOptions.map((w) => h('option', { key: w.path, value: w.path }, w.title || w.path)))),
          h('div', { className: 'aw-row' },
            field(tr('new.id'), h('input', { className: 'aw-input', placeholder: tr('new.idHint'), value: form.id, onChange: set('id') })),
            modes.length > 0 && field(tr('new.mode'), h('select', { className: 'aw-select', value: form.mode, onChange: (e) => {
              const mid = e.target.value
              const entry = modes.find((m) => m && m.id === mid)
              const opts = Array.isArray(entry?.squads) && entry.squads.length ? entry.squads : SQUADS
              setForm((f) => ({ ...f, mode: mid, squad: opts.includes(f.squad) ? f.squad : opts[0] }))
            } },
              modes.map((m) => h('option', { key: m.id, value: m.id }, `${m.name || m.id} (${m.id})${m.builtin ? ' · ' + tr('mode.readonly') : ''}`)))),
            field(tr('new.squad'), h('select', { className: 'aw-select', value: form.squad, onChange: set('squad') }, squadOptions.map((s) => h('option', { key: s, value: s }, tr('squad.' + s) || s)))),
            field(tr('new.size'), h('select', { className: 'aw-select', value: form.size, onChange: set('size') }, SIZES.map((s) => h('option', { key: s, value: s }, s))))),
          field(tr('new.name'), h('input', { className: 'aw-input', value: form.title, onChange: set('title') })),
          projects.length > 0 && field(tr('new.project'), h('select', { className: 'aw-select', value: form.project, onChange: (e) => {
            const pid = e.target.value
            const p = projects.find((x) => x.id === pid)
            setForm((f) => ({ ...f, project: pid, repo: p ? p.repo : f.repo }))
          } },
            h('option', { value: '' }, tr('new.projectManual')),
            projects.map((p) => h('option', { key: p.id, value: p.id }, `${p.name} (${p.id})`)))),
          field(tr('new.repo'), h('input', { className: 'aw-input', placeholder: '/abs/path/to/repo', value: form.repo, onChange: set('repo') })),
          field(tr('new.body'), h('textarea', { className: 'aw-textarea', value: form.body, onChange: set('body') })),
          h('div', { className: 'aw-row', style: { gridTemplateColumns: 'auto auto 1fr' } },
            h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, tr('detail.cancel')),
            h('button', { type: 'button', className: 'aw-btn primary', disabled: busy || !form.title || !form.repo, onClick: submit }, busy ? tr('new.creating') : tr('new.create'))),
        ]
      }
      return h('div', { className: 'aw-modal', onClick: (e) => { if (e.target === e.currentTarget) onClose() } },
        h('div', { className: 'aw-modal-box', role: 'dialog', 'aria-modal': true }, h('h3', null, tr('new.title')), ...content))
    }

    /* ───────── lessons tab ───────── */
    function LessonsPanel({ workspace, tr, toast }) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [q, setQ] = useState('')
      const [kind, setKind] = useState('')
      const [only, setOnly] = useState('')
      const load = useCallback(() => {
        // WI-2026-0040: empty-workspace guard — no request until the workspace is known;
        // clears stale err/data so the panel shows the loading state and self-heals once
        // the workspace arrives (load is keyed on workspace/q/kind).
        if (!workspace) { setErr(null); setData(null); return Promise.resolve() }
        const usp = new URLSearchParams({ workspace })
        if (q) usp.set('q', q); if (kind) usp.set('kind', kind)
        // WI-2026-0100：三语义收敛进共享 helper（成功清 err+写 data；失败仅 setErr 不清 data）；
        // 失败后 useLoadRetry 2s 单次重试（不级联），并注册进共享编排（SSE/轮询拍全量刷新）。
        return loadWithRecovery(() => api(`/autowonder/lessons?${usp}`), { setErr, setData })
      }, [workspace, q, kind])
      useLoadRetry(err, load)
      useEffect(() => registerPanelLoader(load), [load])
      useEffect(() => { const id = setTimeout(load, q ? 250 : 0); return () => clearTimeout(id) }, [load])

      const tickets = data?.tickets || []
      const items = (data?.items || []).filter((x) => !only || x.from === only)
      const sec = only ? tickets.find((t) => t.id === only) : null
      const head = h('div', { className: 'aw-toolbar' },
        h('span', { className: 'aw-title-sm' }, tr('lessons.title')),
        h('input', { className: 'aw-input', style: { width: 220 }, placeholder: tr('lessons.search'), value: q, onChange: (e) => setQ(e.target.value) }),
        h('select', { className: 'aw-select', value: kind, onChange: (e) => setKind(e.target.value), 'aria-label': tr('lessons.kind') },
          h('option', { value: '' }, tr('lessons.all')), h('option', { value: 'K' }, 'K · ' + tr('lessons.keep')), h('option', { value: 'P' }, 'P · ' + tr('lessons.problem'))),
        only && h('button', { type: 'button', className: 'aw-btn', onClick: () => setOnly('') }, tr('lessons.clearFilter')),
        h('button', { type: 'button', className: 'aw-btn', onClick: load }, tr('page.refresh')))

      let body
      // WI-2026-0100 (AC5)：data 在场时错误降级为细提示条不遮数据（0099 board 式样推广）——
      // 全错误态仅在尚无任何数据时（err && !data），staleBanner 插在工具栏之后、内容之前。
      const staleBanner = err && data ? h('div', { className: 'aw-state-banner', role: 'status' }, `${tr('page.error')}: ${err}`) : null
      if (err && !data) body = h('div', { className: 'aw-empty' }, `${tr('page.error')}: ${err}`)
      else if (!data) body = h('div', { className: 'aw-empty' }, tr('page.loading'))
      else if (!only && !q && !kind) {
        body = h('div', { className: 'aw-grid' }, tickets.map((t) => h('div', { key: t.id, className: 'aw-card', role: 'button', tabIndex: 0, onClick: () => setOnly(t.id), onKeyDown: (e) => { if (e.key === 'Enter') setOnly(t.id) } },
          h('div', { className: 'aw-card-top' }, h('span', { className: 'aw-id' }, t.id), h('span', { className: 'aw-tag' }, `${t.count}`)),
          h('p', { className: 'aw-title-line' }, t.title || t.id),
          h('div', { className: 'aw-tags' }, h('span', { className: 'aw-tag' }, `K ×${t.k}`), h('span', { className: 'aw-tag' }, `P ×${t.p}`), t.header && h('span', { className: 'aw-tag', title: t.header }, t.header.replace(/squad=([^ ]+).*/, '$1'))))))
      } else {
        body = items.length === 0
          ? h('div', { className: 'aw-empty' }, tr('lessons.none'))
          : h('div', { className: 'aw-sec' },
              sec && h('div', { className: 'aw-group' }, h('code', null, sec.id), h('span', null, sec.title)),
              h('ul', { className: 'aw-list' }, items.map((x) => h('li', { key: x.id + x.from + x.title, className: x.kind === 'P' ? 'b' : '' },
                h('span', { className: 'id' }, `${x.id} · ${x.from}`),
                h('div', { style: { flex: 1, minWidth: 240 } }, h('div', { style: { fontWeight: 600 } }, x.title), h('div', { className: 'aw-hint', style: { marginTop: 2 } }, x.body))))))
      }
      // WI-2026-0073 (AC1): panels no longer nest a second .aw-page — the nested page padding
      // double-indented non-ticket tab content 28px right of the page title. Fragment keeps
      // toolbar/content on the BoardPage container: content left edge = title left edge.
      // WI-2026-0073 (AC2): lessons summary line — server-side total is the unfiltered count
      // (fallback: sum of per-ticket counts); hidden while searching/filtering.
      const total = data && Number.isFinite(data.total) ? data.total : tickets.reduce((n, t) => n + (t && Number(t.count) || 0), 0)
      const sumline = data && !q && !kind && !only ? h('div', { className: 'aw-sumline', role: 'status' }, h('span', null, tr('lessons.summary').replace('{n}', String(total)))) : null
      return h(React.Fragment, null, head, staleBanner, sumline, body)
    }

    /* ───────── projects tab (WI-2026-0014) ───────── */
    function ProjectsPanel({ workspace, tr, toast }) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [form, setForm] = useState(null) // null = list mode, object = edit mode
      const [busy, setBusy] = useState(false)
      const load = useCallback(() => {
        // WI-2026-0040: empty-workspace guard — never send `workspace=` to the backend (it
        // answers 400 "workspace required"); show the friendly waiting state instead and
        // self-heal automatically once the workspace becomes known (load is keyed on it).
        if (!workspace) { setErr(null); setData(null); return Promise.resolve() }
        // WI-2026-0100：三语义收敛进共享 helper（成功清 err+写 data；失败仅 setErr 不清 data）；
        // 失败后 useLoadRetry 2s 单次重试，并注册进共享编排（SSE/轮询拍全量刷新）。
        return loadWithRecovery(() => api(`/autowonder/projects?workspace=${encodeURIComponent(workspace)}`), { setErr, setData })
      }, [workspace])
      useLoadRetry(err, load)
      useEffect(() => registerPanelLoader(load), [load])
      useEffect(() => { setForm(null); load() }, [load])
      const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
      const emptyProject = () => ({ id: '', name: '', repo: '', prodBranch: 'main', modeIds: [], preview: { port: 0, install: '', build: '', test: '', start: '', health: '' } })
      // n2: form-state validation — an invalid port shows the red hint and disables both buttons; the submit guard keeps the request path clean (no silent coercion).
      const portCheck = parsePortInput(form?.preview?.port)
      const submit = async (dryRun) => {
        if (!portCheck.ok) return
        setBusy(true)
        try {
          // WI-2026-0110：modeIds 透传（编辑不丢绑定；本票不提供绑定编辑器——分组显示面为主）
          const project = { id: form.id?.trim(), name: form.name?.trim(), repo: form.repo?.trim(), prodBranch: form.prodBranch?.trim() || 'main', modeIds: Array.isArray(form.modeIds) ? form.modeIds : [], preview: { port: portCheck.port, install: form.preview?.install || '', build: form.preview?.build || '', test: form.preview?.test || '', start: form.preview?.start || '', health: form.preview?.health || '' } }
          if (dryRun) {
            const r = await post('/autowonder/projects', { workspace, project, dryRun: true })
            toast(`${tr('proj.validated')}${(r.warnings || []).length ? ` · ${r.warnings.join('；')}` : ''}`)
          } else {
            await post('/autowonder/projects', { workspace, project })
            toast(tr('msg.saved'))
            setForm(null)
          }
          await load()
        } catch (e) { toast(String(e.message || e)) } finally { setBusy(false) }
      }
      const del = async (id) => {
        if (!window.confirm(tr('proj.confirmDelete').replace('{id}', id))) return
        try {
          const res = await fetch(`autowonder/projects?workspace=${encodeURIComponent(workspace)}&id=${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' })
          const out = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
          toast(tr('msg.saved')); await load()
        } catch (e) { toast(String(e.message || e)) }
      }
      const field = (label, control) => h('div', { className: 'aw-field' }, h('label', null, label), control)
      const head = h('div', { className: 'aw-toolbar' },
        h('span', { className: 'aw-title-sm' }, tr('proj.title')),
        !form && h(React.Fragment, null,
          h('button', { type: 'button', className: 'aw-btn', onClick: load }, tr('page.refresh')),
          h('button', { type: 'button', className: 'aw-btn primary', onClick: () => setForm(emptyProject()) }, tr('proj.new'))))
      let body
      // WI-2026-0100 (AC5)：data 在场时错误降级为细提示条不遮数据（0099 board 式样推广）——
      // 全错误态仅在尚无任何数据时（err && !data）；空 workspace 等待态语义保留。
      const staleBanner = err && data ? h('div', { className: 'aw-state-banner', role: 'status' }, `${tr('page.error')}: ${err}`) : null
      if (!workspace && !err) body = h('div', { className: 'aw-empty' }, tr('proj.waiting'))
      else if (err && !data) body = h('div', { className: 'aw-empty' }, `${tr('page.error')}: ${err}`)
      else if (!data) body = h('div', { className: 'aw-empty' }, tr('page.loading'))
      else if (form) {
        body = h('div', { className: 'aw-modal' }, h('div', { className: 'aw-modal-box', role: 'dialog', 'aria-modal': true },
          h('h3', null, form.id ? tr('proj.edit') : tr('proj.new')),
          h('div', { className: 'aw-row' },
            field(tr('proj.id'), h('input', { className: 'aw-input', value: form.id, onChange: set('id'), placeholder: 'lowercase-id', disabled: !!form._existing })),
            field(tr('proj.name'), h('input', { className: 'aw-input', value: form.name, onChange: set('name') })),
            field(tr('proj.branch'), h('input', { className: 'aw-input', value: form.prodBranch, onChange: set('prodBranch') }))),
          field(tr('proj.repo'), h('input', { className: 'aw-input', value: form.repo, onChange: set('repo'), placeholder: '/abs/path/to/repo' })),
          h('div', { className: 'aw-row' },
            field(tr('proj.port'), h(React.Fragment, null,
              h('input', { className: 'aw-input', value: form.preview.port, onChange: (e) => setForm((f) => ({ ...f, preview: { ...f.preview, port: e.target.value } })) }),
              !portCheck.ok && h('div', { className: 'aw-err' }, tr('proj.portInvalid')))),
            field(tr('proj.install'), h('input', { className: 'aw-input', value: form.preview.install, onChange: (e) => setForm((f) => ({ ...f, preview: { ...f.preview, install: e.target.value } })) })),
            field(tr('proj.build'), h('input', { className: 'aw-input', value: form.preview.build, onChange: (e) => setForm((f) => ({ ...f, preview: { ...f.preview, build: e.target.value } })) })),
            field(tr('proj.test'), h('input', { className: 'aw-input', value: form.preview.test, onChange: (e) => setForm((f) => ({ ...f, preview: { ...f.preview, test: e.target.value } })) })),
            field(tr('proj.start'), h('input', { className: 'aw-input', value: form.preview.start, onChange: (e) => setForm((f) => ({ ...f, preview: { ...f.preview, start: e.target.value } })) })),
            field(tr('proj.health'), h('input', { className: 'aw-input', value: form.preview.health, onChange: (e) => setForm((f) => ({ ...f, preview: { ...f.preview, health: e.target.value } })) }))),
          h('div', { className: 'aw-hint' }, /^https?:\/\/|git@/.test(form.repo || '') ? tr('proj.remoteUnverified') : ''),
          h('div', { className: 'aw-row', style: { gridTemplateColumns: 'auto auto auto 1fr' } },
            h('button', { type: 'button', className: 'aw-btn', onClick: () => setForm(null) }, tr('detail.cancel')),
            h('button', { type: 'button', className: 'aw-btn', disabled: busy || !portCheck.ok, onClick: () => submit(true) }, tr('proj.validate')),
            h('button', { type: 'button', className: 'aw-btn primary', disabled: busy || !portCheck.ok || !form.id || !form.name || !form.repo, onClick: () => submit(false) }, tr('new.create')))))
      } else {
        const projects = data.projects || []
        // WI-2026-0110 — 按模式分组显示（组头=模式名，组序=modes.json 数组序 DR③；未分组区带警示）
        const card = (p, dangling) => {
          const cmds = ['install', 'build', 'test', 'start', 'health'].filter((k) => p.preview?.[k])
          return h('div', { key: p.id, className: 'aw-card' },
            h('div', { className: 'aw-card-top' }, h('span', { className: 'aw-id' }, p.id), h('span', { className: 'aw-tag' }, p.prodBranch)),
            h('p', { className: 'aw-title-line', title: p.name }, p.name),
            h('div', { className: 'aw-hint', title: p.repo }, String(p.repo).slice(0, 80)),
            h('div', { className: 'aw-tags' },
              h('span', { className: 'aw-tag' }, p.preview?.port ? `:${p.preview.port}` : ':auto'),
              h('span', { className: 'aw-tag' }, `${cmds.length}/5`),
              /^https?:\/\/|git@/.test(p.repo) && h('span', { className: 'aw-tag' }, 'remote'),
              Array.isArray(dangling) && dangling.length > 0 && h('span', { className: 'aw-gapbadge', title: dangling.join('、') }, tr('proj.ungroupedWarn'))),
            h('div', { style: { display: 'flex', gap: 6 } },
              h('button', { type: 'button', className: 'aw-btn sm', onClick: () => setForm({ ...p, preview: { port: p.preview?.port ?? 0, install: p.preview?.install || '', build: p.preview?.build || '', test: p.preview?.test || '', start: p.preview?.start || '', health: p.preview?.health || '' }, _existing: true }) }, tr('proj.edit')),
              h('button', { type: 'button', className: 'aw-btn sm danger', onClick: () => del(p.id) }, tr('proj.delete'))))
        }
        if (projects.length === 0) body = h('div', { className: 'aw-empty' }, tr('proj.empty'))
        else {
          const { groups: pgroups, ungrouped } = projectGroupsOf(projects, data.modes)
          body = h('div', null,
            pgroups.map((g) => h('div', { key: `mode:${g.id}`, className: 'aw-pgroup' },
              h('div', { className: 'aw-pgroup-head' }, h('span', { className: 'aw-title-sm' }, g.name)),
              h('div', { className: 'aw-grid' }, g.items.map((it) => card(it.project, it.dangling))))),
            ungrouped.length > 0 && h('div', { className: 'aw-pgroup' },
              h('div', { className: 'aw-pgroup-head' }, h('span', { className: 'aw-title-sm' }, tr('settings.ungrouped'))),
              h('div', { className: 'aw-grid' }, ungrouped.map((it) => card(it.project, it.warn ? it.dangling : null)))))
        }
      }
      // WI-2026-0073 (AC1/AC2): fragment root + lightweight summary line (list state only;
      // counts via projectSummaryOf — complete = all five preview commands configured).
      const psum = data && !form && Array.isArray(data.projects) ? projectSummaryOf(data.projects) : null
      const sumline = psum && psum.total > 0 ? h('div', { className: 'aw-sumline', role: 'status' }, h('span', null, tr('proj.summary').replace('{n}', String(psum.total)).replace('{c}', String(psum.complete)))) : null
      return h(React.Fragment, null, head, staleBanner, sumline, body)
    }

    /* ───────── modes tab (WI-2026-0030): built-in read-only + custom CRUD ───────── */
    function ModesPanel({ workspace, tr, toast }) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [form, setForm] = useState(null) // null = list mode, object = edit mode
      const [formErr, setFormErr] = useState(null)
      const [busy, setBusy] = useState(false)
      const load = useCallback(() => {
        // WI-2026-0061: same empty-workspace guard as projects/backlog (WI-2026-0040) — never
        // send `workspace=` to the backend (it answers 400 "workspace required"); show the
        // friendly waiting state instead and self-heal once the workspace becomes known
        // (load is keyed on it, so the refresh button and the effect recover automatically).
        if (!workspace) { setErr(null); setData(null); return Promise.resolve() }
        // WI-2026-0100：三语义收敛进共享 helper（同 projects/lessons）；失败 2s 单次重试，
        // 注册进共享编排（SSE/轮询拍全量刷新）。
        return loadWithRecovery(() => api(`/autowonder/modes?workspace=${encodeURIComponent(workspace)}`), { setErr, setData })
      }, [workspace])
      useLoadRetry(err, load)
      useEffect(() => registerPanelLoader(load), [load])
      useEffect(() => { setForm(null); setFormErr(null); load() }, [load])
      const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
      const bindingsText = (b) => Object.entries(b || {}).map(([k, v]) => `${k}=${v}`).join('\n')
      const parseBindings = (text) => {
        const out = {}
        for (const line of String(text || '').split('\n')) {
          const m = line.match(/^\s*([\w-]+)\s*[=:：]\s*(.+)$/)
          if (m) out[m[1]] = m[2].trim()
        }
        return out
      }
      const openEdit = (m) => setForm({
        id: m.id, name: m.name, dispatcher: m.dispatcher, entry: m.entry || '',
        rolesText: (m.roles || []).join(', '), squadsText: (m.squads || []).join(', '),
        bindings: bindingsText(m.roleBindings),
        carrierType: m.carrier?.type || '', redaction: m.carrier?.redaction || '', _existing: true,
      })
      const submit = async (dryRun) => {
        setBusy(true); setFormErr(null)
        try {
          const carrierType = form.carrierType?.trim()
          const redaction = form.redaction?.trim()
          const carrier = carrierType || redaction ? { ...(carrierType ? { type: carrierType } : {}), ...(redaction ? { redaction } : {}) } : undefined
          const mode = {
            id: form.id?.trim(), name: form.name?.trim(), dispatcher: form.dispatcher?.trim(),
            roles: String(form.rolesText || '').split(/[\n,，]/).map((s) => s.trim()).filter(Boolean),
            roleBindings: parseBindings(form.bindings),
            squads: String(form.squadsText || '').split(/[\n,，]/).map((s) => s.trim()).filter(Boolean),
            ...(carrier ? { carrier } : {}), ...(form.entry?.trim() ? { entry: form.entry.trim() } : {}),
          }
          if (dryRun) {
            const r = await post('/autowonder/modes', { workspace, mode, dryRun: true })
            toast(`${tr('mode.validated')}${(r.warnings || []).length ? ` · ${r.warnings.join('；')}` : ''}`)
          } else {
            await post('/autowonder/modes', { workspace, mode })
            toast(tr('msg.saved'))
            setForm(null)
          }
          await load()
        } catch (e) { setFormErr(String(e.message || e)) } finally { setBusy(false) }
      }
      const del = async (id) => {
        if (!window.confirm(tr('mode.confirmDelete').replace('{id}', id))) return
        try {
          await api(`/autowonder/modes?workspace=${encodeURIComponent(workspace)}&id=${encodeURIComponent(id)}`, { method: 'DELETE' })
          toast(tr('msg.saved')); await load()
        } catch (e) { toast(String(e.message || e)) }
      }
      const field = (label, control) => h('div', { className: 'aw-field' }, h('label', null, label), control)
      const head = h('div', { className: 'aw-toolbar' },
        h('span', { className: 'aw-title-sm' }, tr('mode.title')),
        !form && h(React.Fragment, null,
          h('button', { type: 'button', className: 'aw-btn', onClick: load }, tr('page.refresh')),
          h('button', { type: 'button', className: 'aw-btn primary', onClick: () => setForm({ id: '', name: '', dispatcher: '', rolesText: '', squadsText: '', bindings: '', carrierType: '', redaction: '', entry: '' }) }, tr('mode.new'))))
      let body
      // WI-2026-0100 (AC5)：data 在场时错误降级为细提示条不遮数据（0099 board 式样推广）——
      // 全错误态仅在尚无任何数据时（err && !data）；空 workspace 等待态语义保留。
      const staleBanner = err && data ? h('div', { className: 'aw-state-banner', role: 'status' }, `${tr('page.error')}: ${err}`) : null
      if (!workspace && !err) body = h('div', { className: 'aw-empty' }, tr('mode.waiting'))
      else if (err && !data) body = h('div', { className: 'aw-empty' }, `${tr('page.error')}: ${err}`)
      else if (!data) body = h('div', { className: 'aw-empty' }, tr('page.loading'))
      else if (form) {
        body = h('div', { className: 'aw-modal' }, h('div', { className: 'aw-modal-box', role: 'dialog', 'aria-modal': true },
          h('h3', null, form._existing ? tr('mode.edit') : tr('mode.new')),
          h('div', { className: 'aw-row' },
            field(tr('mode.id'), h('input', { className: 'aw-input', value: form.id, onChange: set('id'), placeholder: 'lowercase-id', disabled: !!form._existing })),
            field(tr('mode.name'), h('input', { className: 'aw-input', value: form.name, onChange: set('name') })),
            field(tr('mode.dispatcher'), h('input', { className: 'aw-input', value: form.dispatcher, onChange: set('dispatcher'), placeholder: 'aw-dispatcher' }))),
          h('div', { className: 'aw-row', style: { gridTemplateColumns: '1fr 1fr' } },
            field(tr('mode.roles'), h('input', { className: 'aw-input', value: form.rolesText, onChange: set('rolesText'), placeholder: 'a, b, c' })),
            field(tr('mode.squads'), h('input', { className: 'aw-input', value: form.squadsText, onChange: set('squadsText'), placeholder: 'standard, quickfix' }))),
          field(tr('mode.bindings'), h('textarea', { className: 'aw-textarea', style: { minHeight: 72 }, value: form.bindings, onChange: set('bindings'), placeholder: 'dev=aw-dev\nreviewer=aw-reviewer' })),
          h('div', { className: 'aw-row', style: { gridTemplateColumns: '1fr 1fr 1fr' } },
            field(tr('mode.carrier'), h('input', { className: 'aw-input', value: form.carrierType, onChange: set('carrierType'), placeholder: 'management-deliverables' })),
            field(tr('mode.redaction'), h('input', { className: 'aw-input', value: form.redaction, onChange: set('redaction'), placeholder: 'visit-id' })),
            field(tr('mode.entry'), h('input', { className: 'aw-input', value: form.entry, onChange: set('entry') }))),
          formErr && h('div', { className: 'aw-err' }, `${tr('mode.invalid')}：${formErr}`),
          h('div', { className: 'aw-row', style: { gridTemplateColumns: 'auto auto auto 1fr' } },
            h('button', { type: 'button', className: 'aw-btn', onClick: () => setForm(null) }, tr('detail.cancel')),
            h('button', { type: 'button', className: 'aw-btn', disabled: busy, onClick: () => submit(true) }, tr('proj.validate')),
            h('button', { type: 'button', className: 'aw-btn primary', disabled: busy || !form.id || !form.name || !form.dispatcher, onClick: () => submit(false) }, tr('new.create')))))
      } else {
        const modesList = data.modes || []
        body = modesList.length === 0 ? h('div', { className: 'aw-empty' }, tr('mode.empty'))
          : h('div', { className: 'aw-grid' }, modesList.map((m) => h('div', { key: m.id, className: 'aw-card' },
            h('div', { className: 'aw-card-top' }, h('span', { className: 'aw-id' }, m.id), m.builtin ? h('span', { className: 'aw-tag' }, tr('mode.builtin') + ' · ' + tr('mode.readonly')) : null),
            h('p', { className: 'aw-title-line', title: m.name }, m.name || m.id),
            h('div', { className: 'aw-hint', title: (m.roles || []).join(', ') }, `${tr('mode.dispatcher')}: ${m.dispatcher || '—'}`),
            h('div', { className: 'aw-tags' },
              (m.squads || []).map((s) => h('span', { key: s, className: 'aw-tag' }, tr('squad.' + s) || s)),
              // WI-2026-0076 (ADR-0005 D1): 载体标签——已知 type 走中文映射，未知 type 原样回显（纯展示层，中文不进配置）。
              m.carrier?.type ? h('span', { key: 'carrier:' + m.carrier.type, className: 'aw-tag', title: m.carrier.type }, tr('mode.carrierType.' + m.carrier.type) || m.carrier.type) : null,
              m.enabled === false ? h('span', { className: 'aw-tag' }, 'disabled') : null),
            m.builtin ? null : h('div', { style: { display: 'flex', gap: 6 } },
              h('button', { type: 'button', className: 'aw-btn sm', onClick: () => openEdit(m) }, tr('mode.edit')),
              h('button', { type: 'button', className: 'aw-btn sm danger', onClick: () => del(m.id) }, tr('mode.delete'))))))
      }
      // WI-2026-0073 (AC1/AC2): fragment root + lightweight summary line (list state only;
      // counts via modesSummaryOf — builtin by the 0057 builtin===true flag semantics).
      const msum = data && !form && Array.isArray(data.modes) ? modesSummaryOf(data.modes) : null
      const sumline = msum && msum.total > 0 ? h('div', { className: 'aw-sumline', role: 'status' }, h('span', null, tr('mode.summary').replace('{n}', String(msum.total)).replace('{b}', String(msum.builtin)).replace('{c}', String(msum.custom)))) : null
      return h(React.Fragment, null, head, staleBanner, sumline, body)
    }

    /* ───────── backlog tab (WI-2026-0031): 待办池 CRUD + 立即开票（值守 S2 联动） ───────── */
    /* 第六次面板复用（projects/rule-gaps/concurrency/modes 先例）。列表 P 排序（服务端）+ 加条目
     * 表单（一句话描述+优先级+squad 下拉）+ 删/改优先级 + 「立即开票」（POST /backlog/open，
     * 单次单条、值守 S2 同款开票路径）+ 值守联动展示（在途 N 张 / 待消化 M 条）。 */
    function BacklogPanel({ workspace, active, tr, toast, onOpenTicket }) {
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [busy, setBusy] = useState(false)
      const [form, setForm] = useState(null) // null = 列表模式；{title, priority, squad, source} = 加条目表单
      const load = useCallback(() => {
        // WI-2026-0040 同款守卫：workspace 未定不发请求（后端会答 400），就绪后自动自愈。
        if (!workspace) { setErr(null); setData(null); return Promise.resolve() }
        // WI-2026-0100：三语义收敛进共享 helper（同 projects/lessons/modes）；失败 2s 单次
        // 重试，注册进共享编排（SSE/轮询拍全量刷新——值守联动展示随拍自愈）。
        return loadWithRecovery(() => api(`/autowonder/backlog?workspace=${encodeURIComponent(workspace)}`), { setErr, setData })
      }, [workspace])
      useLoadRetry(err, load)
      useEffect(() => registerPanelLoader(load), [load])
      useEffect(() => { setForm(null); load() }, [load])
      const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
      const add = async () => {
        setBusy(true)
        try {
          await post('/autowonder/backlog', { workspace, title: form.title?.trim(), priority: form.priority, squad: form.squad, source: form.source?.trim() || undefined })
          toast(tr('msg.saved')); setForm(null); await load()
        } catch (e) { toast(String(e.message || e)) } finally { setBusy(false) }
      }
      const patchPrio = async (id, priority) => {
        setBusy(true)
        try { await patch('/autowonder/backlog', { workspace, id, priority }); toast(tr('msg.saved')); await load() }
        catch (e) { toast(String(e.message || e)) } finally { setBusy(false) }
      }
      const del = async (id) => {
        if (!window.confirm(tr('backlog.confirmDelete').replace('{id}', id))) return
        try {
          await api(`/autowonder/backlog?workspace=${encodeURIComponent(workspace)}&id=${encodeURIComponent(id)}`, { method: 'DELETE' })
          toast(tr('msg.saved')); await load()
        } catch (e) { toast(String(e.message || e)) }
      }
      const openNow = async (entry) => {
        setBusy(true)
        try {
          const res = await post('/autowonder/backlog/open', { workspace, id: entry.id })
          toast(tr('backlog.openDone').replace('{id}', res.ticket?.id || ''))
          await load()
        } catch (e) { toast(String(e.message || e)) } finally { setBusy(false) }
      }
      // 票体约束的客户端护栏（服务端同款硬校验兜底）：P0/授权类与已开票条目禁用「立即开票」。
      const authBlocked = (e) => e.priority === 'P0' || /授权/.test(`${e.title} ${e.source || ''} ${e.note || ''}`)
      const field = (label, control) => h('div', { className: 'aw-field' }, h('label', null, label), control)
      const head = h('div', { className: 'aw-toolbar' },
        h('span', { className: 'aw-title-sm' }, tr('backlog.title')),
        // WI-2026-0073 (AC3): the in-flight / pending badges move into the tab summary line
        // below (same counts) — pill badges on non-ticket tabs are retired wholesale.
        !form && h(React.Fragment, null,
          h('button', { type: 'button', className: 'aw-btn', onClick: load }, tr('page.refresh')),
          h('button', { type: 'button', className: 'aw-btn primary', onClick: () => setForm({ title: '', priority: 'P2', squad: 'solo', source: '' }) }, tr('backlog.add'))))
      const formBox = form && h('div', { className: 'aw-card', style: { marginBottom: 12, cursor: 'default' } },
        h('div', { className: 'aw-row' },
          field(tr('backlog.desc'), h('input', { className: 'aw-input', value: form.title, onChange: set('title') })),
          field(tr('backlog.priority'), h('select', { className: 'aw-select', value: form.priority, onChange: set('priority') }, ['P0', 'P1', 'P2', 'P3'].map((p) => h('option', { key: p, value: p }, p)))),
          field(tr('new.squad'), h('select', { className: 'aw-select', value: form.squad, onChange: set('squad') }, SQUADS.map((s) => h('option', { key: s, value: s }, tr('squad.' + s) || s))))),
        h('div', { className: 'aw-row', style: { gridTemplateColumns: '1fr auto auto' } },
          field(tr('backlog.source'), h('input', { className: 'aw-input', value: form.source, onChange: set('source') })),
          h('button', { type: 'button', className: 'aw-btn', onClick: () => setForm(null) }, tr('detail.cancel')),
          h('button', { type: 'button', className: 'aw-btn primary', disabled: busy || !form.title?.trim(), onClick: add }, tr('new.create'))))
      const row = (e) => h('li', { key: e.id, className: 'assumption' },
        h('span', { className: 'id' }, e.id),
        h('span', { className: 'aw-tags' },
          e.priority ? h('span', { className: 'aw-tag' }, e.priority) : null,
          e.size ? h('span', { className: 'aw-tag' }, e.size) : null,
          e.section === 'S' && e.squad ? h('span', { className: 'aw-tag' }, tr('squad.' + e.squad) || e.squad) : null,
          e.status === 'opened'
            ? h('span', { className: 'aw-tag' }, `${tr('backlog.statusOpened')}${e.ticketId ? ` · ${e.ticketId}` : ''}`)
            : h('span', { className: 'aw-tag' }, tr('backlog.statusPending'))),
        h('div', { className: 'desc', style: { flex: 1, minWidth: 220 } },
          h('div', { style: { fontWeight: 600 } }, e.title),
          (e.source || e.note) && h('div', { className: 'aw-hint', style: { marginTop: 2 } }, e.source || e.note)),
        h('span', { className: 'acts' },
          h('select', { className: 'aw-select', value: e.priority, disabled: busy, 'aria-label': tr('backlog.priority'), onChange: (ev) => patchPrio(e.id, ev.target.value) },
            ['P0', 'P1', 'P2', 'P3'].map((p) => h('option', { key: p, value: p }, p))),
          e.status !== 'opened' && h('button', { type: 'button', className: 'aw-btn sm primary', disabled: busy || authBlocked(e), title: tr('backlog.openHint'), onClick: () => openNow(e) }, tr('backlog.open')),
          e.status === 'opened' && e.ticketId && h('button', { type: 'button', className: 'aw-btn sm', onClick: () => onOpenTicket?.(data.workspace, e.ticketId) }, tr('backlog.viewTicket')),
          h('button', { type: 'button', className: 'aw-btn sm danger', disabled: busy, onClick: () => del(e.id) }, tr('proj.delete'))))
      let body
      // WI-2026-0100 (AC5)：data 在场时错误降级为细提示条不遮数据（0099 board 式样推广）——
      // 全错误态仅在尚无任何数据时（err && !data）；空 workspace 等待态语义保留。
      const staleBanner = err && data ? h('div', { className: 'aw-state-banner', role: 'status' }, `${tr('page.error')}: ${err}`) : null
      if (!workspace && !err) body = h('div', { className: 'aw-empty' }, tr('backlog.waiting'))
      else if (err && !data) body = h('div', { className: 'aw-empty' }, `${tr('page.error')}: ${err}`)
      else if (!data) body = h('div', { className: 'aw-empty' }, tr('page.loading'))
      else {
        const entries = data.entries || []
        const groups = [['S', tr('backlog.sectionS')], ['M', tr('backlog.sectionM')]]
        body = h(React.Fragment, null,
          formBox,
          entries.length === 0 ? h('div', { className: 'aw-empty' }, tr('backlog.empty')) : null,
          groups.map(([sec, label]) => {
            const list = entries.filter((e) => e.section === sec)
            if (!list.length) return null
            return h(React.Fragment, { key: sec },
              h('div', { className: 'aw-group' }, h('code', null, label), h('span', null, `${list.length}`)),
              h('ul', { className: 'aw-list' }, list.map(row)))
          }))
      }
      // WI-2026-0073 (AC1/AC3): fragment root; in-flight/pending moved from the toolbar badges
      // into this summary line (same counts: BoardPage active + server counts.digest).
      const sumline = data ? h('div', { className: 'aw-sumline', role: 'status', title: tr('backlog.subtitle') },
        h('span', null, `${tr('backlog.count.inflight').replace('{n}', String(active ?? 0))} · ${tr('backlog.count.pending').replace('{n}', String(data.counts?.digest ?? 0))}`)) : null
      return h(React.Fragment, null, head, staleBanner, sumline, body)
    }

    /* ───────── settings page (WI-2026-0067，ADR-0004 D3)：四分区配置页 ─────────
     * 独立侧栏页面（order 22，apply 内 bundle 级注册）。行感知（GET /rows）：本行（autowonder-
     * settings）关 → 整页空态；分区① 的项目/模式块分别随 autowonder-projects/autowonder-modes
     * 行。四分区：①项目与模式（ProjectsPanel/ModesPanel 整体迁入，组件零改动——workspace 改由
     * GET /config 回显的主工作区提供，面板自带 workspace 未定守卫自愈）；②并发度上限（估算上界
     * 语义 DR-1，输入 1..99 + POST /config）；③排序偏好（config 真源回显 + 双写：localStorage
     * 即时 + POST 静默）；④扩展位（仅 IA 文案，不做清单纪律）。头部副标题放看板指引文案（D3
     * 反方③兜底：宿主无页面切换 API，文案代替跳转链接）。 */
    function SettingsIcon({ size }) {
      const s = size || 18
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('path', { d: 'M4 7h8M17.5 7H20M4 17h3M11.5 17H20' }),
        h('circle', { cx: 15, cy: 7, r: 2.2 }), h('circle', { cx: 9, cy: 17, r: 2.2 }))
    }
    function SettingsPage({ tr, ctx }) {
      const t = tr
      const [cfg, setCfg] = useState(null) // GET /config 结果（null = 加载中）
      const [cfgErr, setCfgErr] = useState(null)
      const [rows, setRows] = useState(null) // WI-2026-0065 行感知（同 BoardPage：数据缺失默认全开）
      // WI-2026-0074 — workspace 显式来源与看板面板同源：board-all groups[0].workspace（BacklogPanel/
      // LessonsPanel 的 all[0]?.workspace 同款）。修复前唯一来源是 GET /config 回显，而裸调 /config 落进
      // 服务端默认解析——运行服务器语境下解析错工作区（根因见 lib/routes.js defaultWorkspace 注释）→
      // 回显错 → 分区①项目/模式两面板同空显 + POST 把配置落错目录。ref 供 loadConfig 读取（不因按钮
      // onClick 的 event 实参误判），state 驱动 UI。
      const wsRef = useRef('')
      const [wsSrc, setWsSrc] = useState('')
      const [concInput, setConcInput] = useState(null) // 分区②输入草稿（null = 跟随配置回显）
      const [savingConc, setSavingConc] = useState(false)
      const [toastMsg, setToastMsg] = useState(null)
      const toast = useCallback((m) => { setToastMsg(m); setTimeout(() => setToastMsg(null), 3200) }, [])
      // WI-2026-0100：配置拉取三语义收敛进共享 helper（成功清 err+写 cfg；失败仅 setCfgErr
      // 不清 cfg=降级不遮，回显保持最后成功载荷），useLoadRetry 2s 单次重试，注册进共享编排。
      const loadConfig = useCallback(() => loadWithRecovery(
        () => api(wsRef.current ? `/autowonder/config?workspace=${encodeURIComponent(wsRef.current)}` : '/autowonder/config'),
        { setErr: setCfgErr, setData: setCfg }), [])
      useLoadRetry(cfgErr, loadConfig)
      // WI-2026-0100：rows 徽章（分区①页签开关）静默降级契约保留（失败→null 不渲染，不设
      // err）——与 BoardPage.loadRows 同职责双组件态，各自持有 state，均注册进共享编排。
      const loadRows = useCallback(() => api('/autowonder/rows')
        .then((d) => setRows(d && d.available && Array.isArray(d.rows) ? d.rows : null))
        .catch(() => setRows(null)), [])
      // WI-2026-0104 — 同源 workspace 源（board-all groups[0].workspace，0074 口径不变）从裸 api()
      // effect 升级为共享编排（0099/0100 式样）：病灶=裸调 .catch(() => {}) 无重试无恢复——热重载/
      // 瞬断窗口该拍失败 → wsRef 恒空 → 配置页工作区失源（分区①项目/模式面板空显）。三语义：成功清
      // boardErr+写 boardAll+ws 提取；失败仅 setBoardErr 不清 boardAll=降级不遮（cfg 回显兜底继续渲染）。
      // ws 提取经 wsRef 去重：仅变化拍显式带参重拉 config（0074 首拉宽容降级+到位重拉自愈语义不变；
      // 空 groups 维持首拉结果=原宽容降级注释），重试/轮询拍不冗余请求。
      const [boardErr, setBoardErr] = useState(null)
      const [boardAll, setBoardAll] = useState(null)
      const applyBoard = useCallback((d) => {
        setBoardAll(d)
        const ws = d?.groups?.[0]?.workspace || ''
        if (ws && wsRef.current !== ws) { wsRef.current = ws; setWsSrc(ws); loadConfig() }
      }, [loadConfig])
      const loadBoard = useCallback(() => loadWithRecovery(() => api('/autowonder/board-all'), { setErr: setBoardErr, setData: applyBoard }), [applyBoard])
      useLoadRetry(boardErr, loadBoard)
      useEffect(() => registerPanelLoader(loadConfig), [loadConfig])
      useEffect(() => registerPanelLoader(loadRows), [loadRows])
      useEffect(() => registerPanelLoader(loadBoard), [loadBoard])
      useEffect(() => { loadConfig(); loadRows(); loadBoard() }, [loadConfig, loadRows, loadBoard])
      const rowOn = useCallback((id) => !(rows && rows.some((rw) => rw && rw.id === id && rw.enabled === false)), [rows])
      const settingsOn = rowOn('autowonder-settings')
      // 分区① workspace：同源优先（WI-2026-0074 board-all groups[0]），config 回显兜底（同一路径两个观察者，一致时等值）
      const workspace = wsSrc || cfg?.workspace || ''
      // 分区③ 当前排序值：config 命中 → 覆盖；无 → localStorage 兜底（resolveSortPref，DR-6）
      const sortPref = useMemo(() => resolveSortPref(
        cfg?.config?.sort,
        (() => { try { return localStorage.getItem('aw.sortMode') || undefined } catch { return undefined } })(),
      ), [cfg])
      const [sortDim, sortDir] = sortPref.split('-')
      // 分区②：客户端预检 1..99（DR-7），非法禁用保存；服务端 400 兜底最终防线
      const concValue = concInput ?? String(cfg?.config?.concurrency ?? '')
      const concParsed = Number(String(concValue).trim())
      const concValid = Number.isInteger(concParsed) && concParsed >= 1 && concParsed <= 99
      const saveConc = async () => {
        if (!concValid || savingConc || !workspace) return
        setSavingConc(true)
        try {
          await post('/autowonder/config', { workspace, concurrency: concParsed })
          toast(t('msg.saved')); setConcInput(null); await loadConfig()
        } catch (e) { toast(String(e.message || e)) } finally { setSavingConc(false) }
      }
      // 分区③ 改值双写（design §2.1 ③）：localStorage 即时 + POST /config 异步静默失败不阻断
      const setSort = (dim, dir) => {
        const pref = `${dim}-${dir}`
        try { localStorage.setItem('aw.sortMode', pref) } catch { /* 隐私模式等：config 侧仍生效 */ }
        if (!workspace) return // workspace 未定：只落本地，配置保存待回显后自愈
        post('/autowonder/config', { workspace, sort: { dim, dir } }).then(() => loadConfig()).catch(() => {})
      }

      const sec = (title, sub, ...kids) => h('div', { className: 'aw-sec' },
        h('div', { className: 'aw-sec-head' }, h('h3', null, title), h('p', { className: 'aw-hint' }, sub)),
        h('div', { className: 'aw-setbody' }, ...kids))
      const rowOff = h('div', { className: 'aw-empty' }, t('settings.rowOff'))

      // WI-2026-0100 (AC5)：cfg 在场时错误降级为顶部细提示条不遮数据（0099 board 式样推广）——
      // 全错误态仅在尚无任何配置数据时（cfgErr && !cfg）；staleBanner 插在头部行之后、body 之前
      //（头部 cfgErr 徽章保留，与细条互不替代）。
      const staleBanner = cfgErr && cfg ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${cfgErr}`) : null
      // WI-2026-0104 (AC3)：board 同源源失败降级细条——页面已有数据（boardAll 或 cfg）时顶部细提示
      // 条不遮数据（0099 staleBanner 同款 aw-state-banner CSS，零新增）；全错误态仍仅 cfgErr && !cfg
      //（0100 锁定式样），其重试按钮与工具栏刷新一并触发两 loader。
      const boardBanner = boardErr && (boardAll || cfg) ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${boardErr}`) : null
      let body
      if (!settingsOn) body = h('div', { className: 'aw-state-empty' },
        h('div', { className: 'ring', 'aria-hidden': true }),
        h('div', { className: 's' }, t('settings.rowOff')))
      else if (cfgErr && !cfg) body = h('div', { className: 'aw-state-error' },
        h('div', { className: 't' }, t('page.error')),
        h('div', { className: 's' }, cfgErr),
        h('button', { type: 'button', className: 'aw-btn', onClick: () => { loadConfig(); loadBoard() } }, t('page.retry')))
      else {
        body = h(React.Fragment, null,
          // 分区① 项目与模式（两面板整体迁入；分别随行——关行显示静默占位，不白屏）
          sec(t('settings.projects.title'), t('settings.projects.sub'),
            rowOn('autowonder-projects') ? h(ProjectsPanel, { workspace, tr: t, toast }) : rowOff),
          sec(t('settings.modes.title'), t('settings.modes.sub'),
            rowOn('autowonder-modes') ? h(ModesPanel, { workspace, tr: t, toast }) : rowOff),
          // 分区② 并发度上限（文案必须标「估算上界，非硬限流」——DR-1，badge.concurrencyHint 含该语义）
          sec(t('settings.conc.title'), t('settings.conc.sub'),
            h('div', { className: 'aw-setrow' },
              h('input', { className: 'aw-input', type: 'number', min: 1, max: 99, step: 1, value: concValue, 'aria-label': t('settings.conc.title'), onChange: (e) => setConcInput(e.target.value) }),
              h('button', { type: 'button', className: 'aw-btn primary', disabled: !concValid || savingConc || !workspace, onClick: saveConc }, savingConc ? '…' : t('settings.conc.save'))),
            !concValid && h('div', { className: 'aw-err' }, t('settings.conc.bad')),
            h('div', { className: 'aw-hint' }, t('badge.concurrencyHint').replace('{b}', String(cfg?.config?.concurrency ?? 5))),
            // WI-2026-0110 — 保存目标显示（升级范围：全局单源，防误以为写当前工作区）
            h('div', { className: 'aw-hint' }, t('settings.saveTarget'))),
          // 分区③ 排序偏好（回显同看板键集 SORT_DIMS×SORT_DIRS；改值双写）
          sec(t('settings.sort.title'), t('settings.sort.sub'),
            h('div', { className: 'aw-setrow' },
              h('span', { className: 'aw-hint' }, t('sort.dim')),
              h('select', { className: 'aw-select', value: sortDim, 'aria-label': t('sort.dim'), onChange: (e) => setSort(e.target.value, sortDir) },
                h('option', { value: 'id' }, t('sort.dim.id')),
                h('option', { value: 'usage' }, t('sort.dim.usage'))),
              h('span', { className: 'aw-hint' }, t('sort.dir')),
              h('select', { className: 'aw-select', value: sortDir, 'aria-label': t('sort.dir'), onChange: (e) => setSort(sortDim, e.target.value) },
                h('option', { value: 'desc' }, t('sort.dir.desc')),
                h('option', { value: 'asc' }, t('sort.dir.asc')))),
            h('div', { className: 'aw-hint' }, t('settings.saveTarget'))),
          // 分区④ 扩展位（仅 IA + 文案，未排期不实现）
          sec(t('settings.ext.title'), t('settings.ext.sub'),
            h('div', { className: 'aw-hint' }, t('settings.ext.body'))))
      }

      // 0062 契约 §1：两行同构头部——第 1 行 nowrap（标题块左 + 页级操作右），第 2 行可换行
      //（上下文徽章左 + 页级控件右，本页右侧留空）。
      return h('div', { className: 'aw-page' },
        h('style', null, STYLES),
        h('div', { className: 'aw-header' },
          h('div', { className: 'aw-header-title' },
            h('h1', { className: 'aw-title' }, t('settings.title')),
            h('p', { className: 'aw-sub' }, t('settings.subtitle'))),
          h('div', { className: 'aw-toolbar', style: { margin: 0 } },
            h('button', { type: 'button', className: 'aw-btn', onClick: () => { loadConfig(); loadBoard() } }, t('page.refresh')))),
        h('div', { className: 'aw-header-row' },
          h('div', { className: 'aw-header-left' },
            // WI-2026-0110 — 全局单源：pill 显示「全局配置」（不再显示 per-工作区文件名/归属）
            cfg && h('span', { className: 'aw-pill', title: cfg.file || '' }, h('i'), cfg.fileMissing ? t('settings.fileMissing') : t('settings.globalConfig')),
            cfgErr && h('span', { className: 'aw-gapbadge', title: cfgErr }, t('page.error'))),
          h('div', { className: 'aw-header-right' })),
        staleBanner,
        boardBanner,
        // WI-2026-0110 DR① — 旧 per-工作区配置迁移后被外部改动 → 警示条（不吞不阻塞，读全局）
        Array.isArray(cfg?.stale) && cfg.stale.length > 0 && h('div', { className: 'aw-state-banner', role: 'status', title: cfg.stale.join('\n') },
          t('settings.staleOld').replace('{n}', String(cfg.stale.length))),
        body,
        toastMsg && h('div', { className: 'aw-toast', role: 'status' }, toastMsg))
    }

    function BoardPage({ tr, ctx }) {
      const t = tr
      const [data, setData] = useState(null)
      const [err, setErr] = useState(null)
      const [auto, setAuto] = useState(true)
      // WI-2026-0071 (T-A7): filter persists in aw.filter — read guard: 'all' or a pipeline
      // status, junk → 'all' (design.md §10-C; PRD: 筛选刷新后保持). The dropdown itself keeps
      // the prototype's 8 options; the guard whitelist accepts all 10 statuses.
      const [filter, setFilter] = useState(() => { try { return normalizeFilter(localStorage.getItem('aw.filter') || undefined) } catch { return FILTER_ALL } })
      useEffect(() => { try { localStorage.setItem('aw.filter', normalizeFilter(filter)) } catch {} }, [filter])
      // WI-2026-0059 — sort = { dim, dir }：维度与方向两个独立下拉；默认 id-desc（工单号降序，
      // 新票在前）。持久化沿用现状：同一 localStorage 键 aw.sortMode 存合并值 'dim-dir'；
      // 旧值（created-desc 等）不在新键集 → 按垃圾值回默认，不新增持久化行为。
      const [sortPref, setSortPref] = useState(() => { try { return normalizeSortPref(localStorage.getItem('aw.sortMode') || undefined) } catch { return DEFAULT_SORT_PREF } })
      useEffect(() => { try { localStorage.setItem('aw.sortMode', sortPref) } catch {} }, [sortPref])
      const [sortDim, sortDir] = sortPref.split('-') // 两个受控下拉各取一半
      // WI-2026-0021 V-c — per-ticket usage from /ticket-usage/summary (cross-plugin data,
      // pure front-end composition; the ticket-usage HTTP routes are untouched). Tri-state:
      // undefined = loading, null = unavailable (2s AbortController timeout / HTTP error /
      // unexpected shape) → usage 维度选项禁用 + 偏好回退工单号降序（id-desc）。
      // Silent degrade: the board must NEVER fail to load because usage data is broken.
      const [usageMap, setUsageMap] = useState(undefined)
      useEffect(() => {
        let alive = true
        const ac = typeof AbortController !== 'undefined' ? new AbortController() : null
        const timer = setTimeout(() => { if (ac) ac.abort() }, 2000)
        fetch('ticket-usage/summary', { credentials: 'same-origin', signal: ac ? ac.signal : undefined })
          .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json() })
          .then((d) => { if (alive) setUsageMap(buildUsageMap(d)) })
          .catch(() => { if (alive) setUsageMap(null) })
          .finally(() => clearTimeout(timer))
        return () => { alive = false; clearTimeout(timer); if (ac) ac.abort() }
      }, [])
      const usageAvailable = usageMap instanceof Map
      useEffect(() => { if (usageMap === null && sortDim === 'usage') setSortPref(DEFAULT_SORT_PREF) }, [usageMap, sortDim])
      const [selected, setSelected] = useState(() => { try { return JSON.parse(localStorage.getItem('aw.selected') || 'null') } catch { return null } })
      const [showNew, setShowNew] = useState(false)
      // WI-2026-0071: per-lane collapse + fold-group toggle. Session-only by design (design.md
      // §2.1: 折叠不持久化) — defaults are all-expanded lanes with the fold collapsed.
      const [collapsedLanes, setCollapsedLanes] = useState({})
      const [foldOpen, setFoldOpen] = useState(false)
      // WI-2026-0071 (T-A6): SSE down detection for the quiet degrade badge (AC-10). auto=false
      // keeps the badge hidden (no SSE, no polling — nothing is down from the user's viewpoint).
      const [sseDown, setSseDown] = useState(false)
      // WI-2026-0071 (T-A7): aw.tab read guard — a stored value outside the current TABS set
      // falls back to 'tickets', so a tab removed by 0065 can never blank the page.
      const [tab, setTab] = useState(() => { try { return normalizeTab(localStorage.getItem('aw.tab') || undefined) } catch { return 'tickets' } })
      useEffect(() => { try { localStorage.setItem('aw.tab', tab) } catch {} }, [tab])
      const [toastMsg, setToastMsg] = useState(null)
      const toast = useCallback((m) => { setToastMsg(m); setTimeout(() => setToastMsg(null), 3200) }, [])
      // WI-2026-0099: was the last panel whose load did not clear err on success — one
      // transient failure (plugin hot-reload / host-reassembly window) left the error
      // banner stuck over every later successful refresh (refreshAll kept restoring data,
      // but the `err ? banner : data` branch hid it). Success now clears err, matching the
      // WI-2026-0040/0061 precedent style (projects/modes/backlog/lessons).
      // WI-2026-0099 → WI-2026-0100：board load 从面板内实现升级为共享 helper 的参照实现——
      // 三语义单点真源（成功清 err+写 data；失败仅 setErr 不清 data=降级不遮）。失败单次重试
      // 由共享 useLoadRetry 驱动（同错误串不重触发=单次，不级联不风暴），SSE/5s 轮询兜底并存。
      const load = useCallback(() => loadWithRecovery(() => api('/autowonder/board-all'), { setErr, setData }), [])
      useLoadRetry(err, load)
      // WI-2026-0100 (AC1)：看板自身 loader 注册进共享编排（注册 effect 先于下方 SSE 拍——
      // 同组件 effect 按声明序执行，挂载拍 runPanelLoaders() 即覆盖自身全集）。
      useEffect(() => registerPanelLoader(load), [load])
      // WI-2026-0024: global unrouted-gap counter for the header badge. One aggregate fetch,
      // fired alongside every board load (mount / SSE / polling fallback). Silent degrade: on
      // failure or an unusable payload gapTotal becomes null and the badge simply does not
      // render — this data never blocks the board.
      const [gapTotal, setGapTotal] = useState(null)
      const loadGaps = useCallback(() => api('/autowonder/rule-gaps?status=open')
        .then((d) => setGapTotal(openGapTotalOf(d)))
        .catch(() => setGapTotal(null)), [])
      useEffect(() => registerPanelLoader(loadGaps), [loadGaps]) // WI-2026-0100：静默降级契约保留，注册进共享编排
      // WI-2026-0036: global concurrency estimate badge. One fetch fired alongside every board
      // load (mount / SSE / polling fallback), same silent-degrade contract as loadGaps: on
      // failure or an unusable payload `conc` becomes null and the badge simply does not
      // render — this data never blocks the board.
      const [conc, setConc] = useState(null)
      const loadConc = useCallback(() => api('/autowonder/concurrency')
        .then((d) => setConc(d && Number.isFinite(d.activeModelStreams) && Number.isFinite(d.budget) ? d : null))
        .catch(() => setConc(null)), [])
      useEffect(() => registerPanelLoader(loadConc), [loadConc]) // WI-2026-0100：静默降级契约保留，注册进共享编排
      // WI-2026-0065 — row 感知（ADR-0004 D1 / AC3）：projects/modes/backlog 页签跟随对应
      // insert 行的开关。一次拉取（挂载 + SSE 唤醒），数据缺失（主行异常、旧快照）时默认全开
      // ——向后兼容降级，宁可多显示页签（点了会 404 提示）也不藏真在跑的行。
      const [rows, setRows] = useState(null)
      const loadRows = useCallback(() => api('/autowonder/rows')
        .then((d) => setRows(d && d.available && Array.isArray(d.rows) ? d.rows : null))
        .catch(() => setRows(null)), [])
      useEffect(() => registerPanelLoader(loadRows), [loadRows]) // WI-2026-0100：静默降级契约保留，注册进共享编排（旧：仅挂载拍直调，refreshAll 漏接）
      const rowOn = useCallback((id) => !(rows && rows.some((rw) => rw && rw.id === id && rw.enabled === false)), [rows])
      // WI-2026-0067（T-12）：排序读侧优先级（DR-6 单真源）——挂载即拉 GET /config，config 命中
      // （dim+dir 双合法）覆盖本地；无值/拉取失败 → 现状 localStorage 兜底，看板永不被配置面打断。
      // 覆盖后的值由既有 sortPref effect 镜像写回 localStorage（配置页下次回显一致）。
      // WI-2026-0074：挂载首拉不带参（宽容降级，后端锚定注册表）；data 到位后再按 board-all
      // groups[0].workspace 同源显式带参拉一次（ref 防重复），两面任一成立排序读侧即正确。
      const cfgWsRef = useRef('')
      useEffect(() => {
        let live = true
        api('/autowonder/config')
          .then((d) => { if (live && d) setSortPref((cur) => resolveSortPref(d.config?.sort, cur)) })
          .catch(() => {})
        return () => { live = false }
      }, [])
      useEffect(() => {
        const ws = data?.groups?.[0]?.workspace || ''
        if (!ws || cfgWsRef.current === ws) return
        cfgWsRef.current = ws
        let live = true
        api(`/autowonder/config?workspace=${encodeURIComponent(ws)}`)
          .then((d) => { if (live && d) setSortPref((cur) => resolveSortPref(d.config?.sort, cur)) })
          .catch(() => {})
        return () => { live = false }
      }, [data])
      // ROADMAP 10.4 — server-sent events replace polling; fall back to 5 s polling if SSE dies.
      // WI-2026-0071 (T-A6) fixes the pre-existing defect: the poller survived a successful
      // reconnect (onerror started it, nothing ever stopped it → double refreshes forever).
      // onopen now resets sseDown AND stops the poller; onerror sets sseDown AND starts it.
      // WI-2026-0100 (AC1)：挂载拍/refreshAll 全量接线——SSE onmessage、onerror 轮询兜底、
      // onopen 恢复与挂载拍统一走注册表全集（旧病灶：refreshAll 仅 board-all/gaps/conc 三个，
      // 其余面板挂载拉一次后即失联）。防风暴：loader 全为幂等 GET，每条 SSE 消息一拍；SSE 断
      // 时 5s 轮询兜底跑同一全集（0071 修复保留：onopen 停轮询）；失败由 useLoadRetry 每错误
      // 值单次重试（同错误串不级联）。loader 身份变化由上方注册 effect 处理，本 effect 不再
      // 依赖它们（SSE 连接保持稳定）。
      useEffect(() => {
        setSseDown(false)
        runPanelLoaders()
        if (!auto) return
        let iv = null
        let es = null
        const refreshAll = () => runPanelLoaders()
        try {
          es = new EventSource('autowonder/events')
          es.onmessage = refreshAll
          es.onopen = () => { setSseDown(false); if (iv) { clearInterval(iv); iv = null } }
          es.onerror = () => { setSseDown(true); if (!iv) iv = setInterval(refreshAll, 5000) }
        } catch { setSseDown(true); iv = setInterval(refreshAll, 5000) }
        return () => { if (es) es.close(); if (iv) clearInterval(iv) }
      }, [auto])
      useEffect(() => { try { localStorage.setItem('aw.selected', JSON.stringify(selected)) } catch {} }, [selected])
      useEffect(() => { if (!toastMsg) return; const id = setTimeout(() => setToastMsg(null), 3200); return () => clearTimeout(id) }, [toastMsg])

      const all = useMemo(() => (data?.groups || []).flatMap((g) => g.tickets.map((x) => ({ ...x, workspace: g.workspace }))), [data])
      // WI-2026-0071 (0062-A): the main view is the status swimlane board. groupedLanesOf owns
      // card-level filtering (lane STRUCTURE constant — the old pre-lane empty-state branch that
      // misused page.filterAll is gone), lane mapping (DR-1: intake+clarifying+planning → pending)
      // and dim×dir sorting INSIDE each lane (V-e, 0059 semantics unchanged). Lanes aggregate
      // across workspaces; LaneCard hover title keeps the workspace full path (zero info loss).
      const lanesView = useMemo(() => groupedLanesOf(all, sortDim, sortDir, usageMap, filter), [all, sortDim, sortDir, usageMap, filter])
      const active = all.filter((x) => !['done', 'cancelled'].includes(x.status)).length
      const blockedCount = all.filter((x) => x.status === 'blocked').length
      const doneCount = all.filter((x) => x.status === 'done').length
      const cancelledCount = all.filter((x) => x.status === 'cancelled').length
      const openInDispatcher = (id) => {
        const uiWorkspace = ctx.get('uiWorkspace')
        if (!uiWorkspace) { toast(t('msg.presetUnavailable')); return }
        uiWorkspace.startSession(undefined, { clearPreviousDraft: false, agentPreset: DISPATCHER_PRESET, prompt: `处理工单 tickets/${id}`, whenDraftExists: 'replace' })
      }
      // WI-2026-0031: 待办池「查看工单」——切回工单页签并打开该票详情抽屉；先刷新看板，
      // 新票可能还没进 board-all 缓存（刷新后 selectedTicket 命中，抽屉才挂载）。
      const openBacklogTicket = (wsx, id) => { setSelected({ workspace: wsx, id }); setTab('tickets'); load() }
      const selectedTicket = selected && all.find((x) => x.id === selected.id && x.workspace === selected.workspace)

      // WI-2026-0058: deterministic two-row header skeleton shared by all five tabs —
      // no per-tab structural branches. Row 1: title (left) + tab strip (right), nowrap.
      // Row 2: tab-agnostic badges (left) + current-tab controls (right), wrappable.
      // WI-2026-0071 (T-A9) × 0065 AC3 融合：tabOk 从 TABS.row 派生（单一真源）；activeTab
      // 双守卫——TAB_IDS 白名单拦垃圾值（T-A7 normalizeTab 语义）+ rowOn 拦 0065 已关行
      // （0065 activeTab 回退语义），存值失效一律回 tickets，不白屏。
      const tabOk = Object.fromEntries(TABS.filter((x) => x.row).map((x) => [x.id, rowOn(x.row)]))
      const activeTab = TAB_IDS.includes(tab) && tabOk[tab] !== false ? tab : 'tickets'
      const header = h(React.Fragment, null,
        h('div', { className: 'aw-header' },
          h('div', { className: 'aw-header-title' },
            h('h1', { className: 'aw-title' }, t('page.title')),
            h('p', { className: 'aw-sub' }, `${t('page.subtitle')} · ${t('page.active').replace('{a}', active).replace('{b}', all.length)}`)),
          h('div', { className: 'aw-tabs', role: 'tablist', 'aria-label': t('page.title') },
            // WI-2026-0071 (T-A9)：TABS 数据驱动条（design.md §2.1）× 0065 row 数据源（AC3）——
            // 可选行关闭 → 对应页签消失；tickets/lessons 无 row 字段恒显示。
            TABS.filter((x) => !x.row || rowOn(x.row)).map((x) => h('button', { key: x.id, type: 'button', role: 'tab', 'aria-selected': activeTab === x.id, className: 'aw-tab' + (activeTab === x.id ? ' on' : ''), onClick: () => setTab(x.id) }, tr(x.label))))),
        h('div', { className: 'aw-header-row' },
          h('div', { className: 'aw-header-left' },
            // WI-2026-0036: concurrency estimate badge (normal color within budget, amber over) —
            // rendered only when /concurrency delivered a usable payload, mirroring the ruleGaps
            // badge degrade contract.
            // WI-2026-0073 (AC3): global concurrency / rule-gap badges render on the tickets
            // tab only (ticketOnlyBadges guard) — they are ticket-board metrics, not tab-shared.
            // WI-2026-0067: hint text carries the configurable budget via {b} placeholder.
            ticketOnlyBadges(activeTab) && conc && h('span', { className: 'aw-conbadge' + (conc.withinBudget ? '' : ' over'), title: t('badge.concurrencyHint').replace('{b}', String(conc.budget)) },
              t('badge.concurrency').replace('{n}', conc.activeModelStreams).replace('{b}', conc.budget)),
            ticketOnlyBadges(activeTab) && gapTotal > 0 && h('span', { className: 'aw-gapbadge', title: t('badge.ruleGaps') }, `${gapTotal} ${t('detail.ruleGaps')}`),
            // WI-2026-0071 (AC-10): quiet degrade badge — neutral pill, no error banner. Hidden
            // while auto refresh is off (design.md §2.1 降级态组装 flag 1).
            auto && sseDown && h('span', { className: 'aw-quietbadge', role: 'status', title: t('badge.sseDown') }, h('i'), t('badge.sseDown'))),
          h('div', { className: 'aw-header-right' },
            activeTab === 'tickets' && h('select', { className: 'aw-select', value: filter, onChange: (e) => setFilter(e.target.value), 'aria-label': t('page.filterAll') },
            h('option', { value: 'all' }, t('page.filterAll')), ...['intake', 'implementing', 'reviewing', 'testing', 'releasing', 'blocked', 'done'].map((s) => h('option', { key: s, value: s }, t('status.' + s)))),
            activeTab === 'tickets' && h('select', { className: 'aw-select', value: sortDim, onChange: (e) => setSortPref(`${e.target.value}-${sortDir}`), 'aria-label': t('sort.dim'), title: usageAvailable ? undefined : t('sort.unavailable') },
            h('option', { value: 'id' }, t('sort.dim.id')),
            h('option', { value: 'usage', disabled: !usageAvailable }, t('sort.dim.usage'))),
            activeTab === 'tickets' && h('select', { className: 'aw-select', value: sortDir, onChange: (e) => setSortPref(`${sortDim}-${e.target.value}`), 'aria-label': t('sort.dir') },
            h('option', { value: 'desc' }, t('sort.dir.desc')),
            h('option', { value: 'asc' }, t('sort.dir.asc'))),
            activeTab === 'tickets' && h(React.Fragment, null,
            h('label', { className: 'aw-check' }, h('input', { type: 'checkbox', checked: auto, onChange: (e) => setAuto(e.target.checked) }), t('page.auto')),
            h('button', { type: 'button', className: 'aw-btn', onClick: load }, t('page.refresh')),
            h('button', { type: 'button', className: 'aw-btn primary', onClick: () => setShowNew(true) }, t('page.new'))))))

      const kpis = activeTab === 'tickets' && data ? (() => {
        const concOver = conc && Number.isFinite(conc.budget) ? conc.activeModelStreams > conc.budget : null
        const cards = [
          // WI-2026-0071 (T-A4): compressed KPI cards with the design.md §10-A sub captions.
          // Over-budget keeps the existing amber warning text (budgetOver) + red sub tint.
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('kpi.active')), h('div', { className: 'aw-kpi-value' }, String(active)), h('div', { className: 'aw-kpi-sub' }, t('kpi.activeSub').replace('{n}', blockedCount))),
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('kpi.total')), h('div', { className: 'aw-kpi-value' }, String(all.length)), h('div', { className: 'aw-kpi-sub' }, t('kpi.totalSub').replace('{d}', doneCount).replace('{c}', cancelledCount))),
          conc ? h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('kpi.conc')), h('div', { className: 'aw-kpi-value' }, `${conc.activeModelStreams}/${conc.budget}`), h('div', { className: 'aw-kpi-sub' + (concOver ? ' over' : '') }, concOver ? t('kpi.budgetOver') : t('kpi.concSub').replace('{b}', conc.budget))) : null,
          gapTotal != null ? h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('kpi.gaps')), h('div', { className: 'aw-kpi-value' }, String(gapTotal))) : null,
        ].filter(Boolean)
        return cards.length ? h('div', { className: 'aw-kpis' }, cards) : null
      })() : null
      // WI-2026-0067：projects/modes 分发移除（面板迁配置页分区①）；backlog/lessons 页签不变。
      const body = activeTab === 'backlog' ? h(BacklogPanel, { workspace: selectedTicket?.workspace || all[0]?.workspace || '', active, tr: t, toast, onOpenTicket: openBacklogTicket })
        : activeTab === 'lessons' ? h(LessonsPanel, { workspace: all[0]?.workspace || '', tr: t, toast })
        // WI-2026-0071 (AC-10 five states): error → panel + retry (page.retry); loading → KPI +
        // six-lane skeleton pulse with the control row kept; empty → ring + primary new-ticket CTA.
        // WI-2026-0099 (AC3): the full error state stays only when nothing has loaded yet
        // (err && !data). Once data is on screen a fresh error degrades to the thin
        // staleBanner (see return) instead of hiding the board — the lanes/KPIs keep
        // rendering from the last good payload while AC1/AC2 self-heal on the next beat.
        : err && !data ? h('div', { className: 'aw-state-error' },
            h('div', { className: 't' }, t('page.error')),
            h('div', { className: 's' }, err),
            h('button', { type: 'button', className: 'aw-btn', onClick: load }, t('page.retry')))
        : !data ? h(React.Fragment, null,
            h('div', { className: 'aw-kpis' }, [0, 1, 2, 3].map((i) => h('div', { key: i, className: 'aw-skl kpi' }))),
            h('div', { className: 'aw-lanes' }, [0, 1, 2, 3, 4, 5].map((i) => h('div', { key: i, className: 'aw-skl-lane' },
              h('div', { className: 'aw-skl-head' }), h('div', { className: 'aw-skl short' }), h('div', { className: 'aw-skl short' })))))
        : all.length === 0 ? h('div', { className: 'aw-state-empty' },
            h('div', { className: 'ring', 'aria-hidden': true }),
            h('div', { className: 's' }, t('page.empty')),
            h('button', { type: 'button', className: 'aw-btn primary', onClick: () => setShowNew(true) }, t('page.new')))
        : h('div', { className: 'aw-lanes' },
            lanesView.lanes.map((lane) => {
              const collapsed = !!collapsedLanes[lane.key]
              const laneName = lane.key === 'pending' ? t('status.intake') : t('status.' + lane.key)
              return h('div', { key: lane.key, className: 'aw-lane' + (collapsed ? ' is-collapsed' : '') },
                h('div', { className: 'aw-lane-head' },
                  h('span', { className: 'aw-lane-dot ' + lane.dot }),
                  h('span', { className: 'aw-lane-name' }, laneName),
                  h('span', { className: 'aw-lane-count' }, String(lane.tickets.length)),
                  h('button', { type: 'button', className: 'aw-lane-fold', 'aria-expanded': String(!collapsed), 'aria-label': laneName, onClick: () => setCollapsedLanes((m) => ({ ...m, [lane.key]: !m[lane.key] })) }, collapsed ? '▸' : '▾')),
                h('div', { className: 'aw-lane-body' },
                  lane.tickets.length === 0
                    ? h('div', { className: 'aw-lane-empty' }, t('lanes.empty'))
                    : lane.tickets.map((tk) => h(LaneCard, { key: `${tk.workspace}/${tk.id}`, tk, tr: t, usage: usageMap ? usageMap.get(tk.id) : undefined, usageAvailable, selected: selected?.id === tk.id && selected?.workspace === tk.workspace, onOpen: (x) => setSelected({ workspace: x.workspace, id: x.id }) }))))
            }),
            (() => {
              const foldCount = lanesView.fold.done.length + lanesView.fold.cancelled.length
              const foldCard = (tk) => h(LaneCard, { key: `${tk.workspace}/${tk.id}`, tk, tr: t, usage: usageMap ? usageMap.get(tk.id) : undefined, usageAvailable, selected: selected?.id === tk.id && selected?.workspace === tk.workspace, onOpen: (x) => setSelected({ workspace: x.workspace, id: x.id }) })
              return h('div', { className: 'aw-fold' + (foldOpen ? ' open' : '') },
                h('button', { type: 'button', className: 'aw-fold-head', 'aria-expanded': String(foldOpen), onClick: () => setFoldOpen((v) => !v) },
                  h('span', null, t('lanes.fold.title')),
                  h('span', { className: 'aw-lane-count' }, String(foldCount)),
                  h('span', { className: 'aw-fold-arrow', 'aria-hidden': true }, '▸')),
                h('div', { className: 'aw-fold-body' },
                  foldCount === 0 ? h('div', { className: 'aw-lane-empty' }, t('lanes.empty')) : null,
                  lanesView.fold.done.length > 0 && h('div', { className: 'aw-fold-group-title' }, `${t('status.done')} · ${lanesView.fold.done.length}`),
                  lanesView.fold.done.map(foldCard),
                  lanesView.fold.cancelled.length > 0 && h('div', { className: 'aw-fold-group-title' }, `${t('status.cancelled')} · ${lanesView.fold.cancelled.length}`),
                  lanesView.fold.cancelled.map(foldCard)))
            })())

      // WI-2026-0099 (AC3): stale-error banner — thin top notice when data is already on
      // screen; the board body keeps rendering from the last good payload (degrade, never
      // block) while AC1/AC2 self-heal on the next beat.
      const staleBanner = err && data ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${err}`) : null

      return h('div', { className: 'aw-page' },
        h('style', null, STYLES), header, kpis, staleBanner, body,
        selectedTicket && h(Detail, { workspace: selectedTicket.workspace, id: selectedTicket.id, tr: t, ctx, onClose: () => setSelected(null), onChanged: load, toast }),
        showNew && h(NewTicketModal, { workspaces: (data?.groups || []).map((g) => ({ path: g.workspace, title: g.title })), initialWorkspace: selectedTicket?.workspace || all[0]?.workspace || '', tr: t, ctx, onClose: () => setShowNew(false), onCreated: load, toast }),
        toastMsg && h('div', { className: 'aw-toast', role: 'status' }, toastMsg))
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh: DICT_ZH, en: DICT_EN }), 'autowonder: locale')
        const t = ctx.locale.bind(LOCALE_NS)
        const Page = () => h(BoardPage, { tr: t, ctx })
        // WI-2026-0065（ADR-0004 D6）：order 让位常量 21→20——工单看板按菜单 IA 总表占 20，
        // 为工单用量（21）/工单配置（22）/数字人工作台让位改 23（其 order 属 0068 票）腾位。
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: () => t('nav.title') }, NavIcon))
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, Page))
        // WI-2026-0067（ADR-0004 D4）：「工单配置」独立侧栏入口 order 22（主行 20 不动；order 全量
        // 收敛/命名规范归 0068 票）。行感知粒度受 A-2 记录在案：bundle 级注册不随行卸载——关
        // settings 行后入口仍显、点入空态（SettingsPage 内 GET /rows 判定，见 settings.rowOff）。
        const SettingsRoute = () => h(SettingsPage, { tr: t, ctx })
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: SETTINGS_PANEL_ID, order: 22, label: () => t('nav.settings') }, SettingsIcon))
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: SETTINGS_PANEL_ID }, SettingsRoute))
      },
      // Test surface for node --test (no React runtime needed): the inline copies of
      // lib/board-sort.js primitives, drift-checked by test/board-sort.test.js.
      // Test surface for node --test (no React runtime needed): inline copies of lib primitives,
      // drift-checked by test/board-sort.test.js (0021) and test/rule-gaps.test.js (0024).
      // 0059：__pure 双面——lib 镜像原语（仅供 test/board-sort.test.js 漂移守卫）+ 新的
      // dim×dir 排序原语（UI active 路径），沿用 0021 起的 __pure 测试面模式。
      // WI-2026-0067：追加 TABS/TAB_IDS/normalizeTab（页签收敛守卫面）与 sortPrefFromConfig/
      // resolveSortPref（排序读侧优先级，DR-6）——test/board-tabs.test.js 消费。
      // WI-2026-0073：追加 projectSummaryOf/modesSummaryOf/ticketOnlyBadges（汇总行+徽章收编）。
        __pure: { SORT_MODES, DEFAULT_SORT_MODE, normalizeSortMode, compareTickets, sortGroupedTickets, buildUsageMap, abbrevTokens, openGapTotalOf, SORT_DIMS, SORT_DIRS, DEFAULT_SORT_DIM, DEFAULT_SORT_DIR, DEFAULT_SORT_PREF, normalizeSortPref, ticketIdSuffix, compareTicketIds, compareTicketsByDim, sortGroupedTicketsDimDir, LANE_DEFS, FILTER_ALL, FILTER_ENUMS, normalizeFilter, groupedLanesOf, projectSummaryOf, projectGroupsOf, modesSummaryOf, ticketOnlyBadges, TABS, TAB_IDS, normalizeTab, sortPrefFromConfig, resolveSortPref },
    }
  },
})
