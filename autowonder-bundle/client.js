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
      // WI-2027-0004 — 管理面三页（挂载回落 PRD A-2：并入工单配置页签条；合成数据层见 ADMIN_DATA_MODE）
      'tab.settings': '工单配置', 'admin.tabsLabel': 'AutoWonder 管理页签',
      'admin.tab.agents': 'Agent 管理', 'admin.tab.squads': '流水线配置', 'admin.tab.ws': '工作空间配置',
      'admin.waiting': '看板数据尚未就绪：管理面按工作区读取，需要看板先加载出工单才能确定工作区；就绪后会自动加载',
      'admin.banner.effect': '生效节奏如实呈现：角色 / 流水线变更需重启 DSH 后对新会话生效（注册器确定性注册）；技能注入 = 动态扫描，变更零重启即时生效。',
      'admin.agents.title': '角色与技能', 'admin.agents.search': '搜索角色 id / 名称 / 职责关键词…', 'admin.agents.groupAll': '全部团队',
      'admin.group.it': 'IT 交付团队', 'admin.group.dental': '口腔科团队', 'admin.group.common': '公共与退役',
      'admin.groupSub.it': 'it 模式 · {n} 岗', 'admin.groupSub.dental': 'nurse 模式 · {n} 岗', 'admin.groupSub.common': '流水线引用 / 退役 / 停用',
      'admin.groupCount': '{a} / {b}', 'admin.count': '{a} / {b}',
      'admin.kpi.active': '在役角色', 'admin.kpi.activeSub': '.agents/roles/ 共 {n} 个角色文件',
      'admin.kpi.off': '停用 / 退役', 'admin.kpi.offSub': '{n}',
      'admin.kpi.skills': '技能包', 'admin.kpi.skillsSub': '.dsh/skills/ · +{n} 资源目录',
      'admin.kpi.modes': '引用模式', 'admin.kpi.modesSub': '{n}（角色卡有对应模式标签）',
      'admin.status.active': '在役', 'admin.status.retired': '退役', 'admin.status.disabled': '停用',
      'admin.tag.squadRefs': '流水线引用', 'admin.tag.overLimit': '⚠ 超 5KB 上限',
      'admin.skills.title': '技能包（全局生命周期管理）', 'admin.skills.sub': '.dsh/skills/ · {n} 包 + {m} 资源目录', 'admin.skills.add': '＋ 新增技能',
      'admin.skills.threelayer': '三层模型（需求方已确认）：宿主注入层——rank100 扫描根 <skill>/SKILL.md 自动注入全体会话（全局，不分角色）｜角色指路 = 软引用（在角色详情维护）｜派工指路 = 按票生效。技能页管全局生命周期，不做「给角色勾选技能」的绑定交互。',
      'admin.cat.sdlc': 'SDLC 工艺', 'admin.cat.clinic': '口腔科运营', 'admin.cat.resource': '资源目录',
      'admin.catSub.sdlc': '{n} 包', 'admin.catSub.clinic': '{n} 包', 'admin.catSub.resource': '{n} · 非技能包',
      'admin.chip.refsTitle': '软引用 {n} 个角色 · 点击看详情', 'admin.chip.switchLabel': '启停 {n}', 'admin.chip.resourceTitle': '共享引用资源目录，无 SKILL.md，不参与启停',
      'admin.skill.switchPending': '文件级停用机制待后端（Q-2）——开关为交互占位，未落盘', 'admin.skill.addGuide': '新增 = <skill>/SKILL.md 目录即注入；一期不做直加表单，建议走工单门禁（分级表）',
      'admin.skill.viewToast': 'SKILL.md 一期只读展示 description——原文查看属高危写面，走工单门禁', 'admin.skill.editToast': '编辑 SKILL.md 影响全体会话 + 指路角色——面板不做直编辑表单，建议走工单（分级表）',
      'admin.skills.note': '胶囊数字 = 被角色文件软引用统计 · 开关 = 全局启停占位（须二次确认，确认不落盘回弹）· 编辑 / 新增入口见分级引导。',
      'admin.empty.agents.big': '未找到角色文件', 'admin.empty.agents.sub': '目录 .agents/roles/ 不存在或为空——请确认当前工作区已完成角色文件化迁移', 'admin.empty.rescan': '重新扫描',
      'admin.empty.skills': '技能目录为空或不可读',
      'admin.agent.drawerLabel': '角色详情', 'admin.agent.fm.path': '路径', 'admin.agent.fm.size': '大小', 'admin.agent.fm.sizeVal': '{n}（上限 5KB）', 'admin.agent.fm.mtime': '更新',
      'admin.agent.sections': '五段正文（锚点）', 'admin.agent.skillRefs': '技能指路（软引用 · 非绑定）', 'admin.agent.delegation': 'delegationTargets', 'admin.agent.modes': '被引用模式',
      'admin.none': '（无）', 'admin.agent.skillRefsNote': '软引用 = 该角色开工前必读清单；编辑指路 = 改角色文件（归分级表，二期）。',
      'admin.agent.viewSource': '查看原文（只读）', 'admin.agent.viewSourceToast': '原文已在抽屉内只读渲染（E2 body 全文）', 'admin.agent.editLater': '编辑（二期）',
      'admin.editLaterHint': '二期写面 = 备份原子写 + diff 预览 + 重启生效提示（契约 §3.1）', 'admin.agent.loading': '正在加载角色详情…',
      'admin.squads.title': '流水线（squads）', 'admin.squads.srcAll': '全部来源（{n}）', 'admin.squads.srcBuiltin': '内置（{n}）', 'admin.squads.srcFile': '文件定义（{n}）',
      'admin.kpi.builtin': '内置流水线', 'admin.kpi.builtinSub': '真源 lib/ticket-store.js · 永久只读', 'admin.kpi.file': '文件定义', 'admin.kpi.fileSub': 'squads/*.yaml · 二期可编辑',
      'admin.kpi.longest': '最长序列', 'admin.kpi.longestSub': '{n} 步 · 最长流水线', 'admin.kpi.refModes': '被模式引用', 'admin.kpi.refModesSub': '{n}',
      'admin.squad.src.builtin': '内置 · 只读', 'admin.squad.src.file': '文件 · {n}',
      'admin.squad.inUse': '● 本工单在用', 'admin.squad.curStep': '当前步 {n}', 'admin.squad.nodes': '节点 {n}', 'admin.squad.refBy': '被引用 {n}',
      'admin.squads.note': 'implement 步高亮 = 双岗择岗（ADR-0004 按文件面 R1/R2/R3 路由）· 在用高亮 = board-all 在途票 squad+step 推导 · 内置真源只读。',
      'admin.empty.squads.big': '没有匹配的流水线', 'admin.empty.squads.sub': '当前筛选条件下无流水线；文件定义来自 squads/*.yaml，内置序列随插件内置', 'admin.empty.clearFilter': '清除筛选',
      'admin.squad.drawerLabel': '流水线详情', 'admin.squad.steps': '步骤序列（{n} 步 · 与真源一致）', 'admin.squad.roles': '角色（{n}）', 'admin.squad.modes': '被引用模式', 'admin.squad.stepHints': 'stepHints',
      'admin.squad.src.builtinFull': '内置 · 只读（真源 lib/ticket-store.js）', 'admin.squad.src.fileFull': '文件 squads/{n}',
      'admin.squad.restartBanner': '编辑此流水线需重启 DSH 后生效；文件定义二期开放编辑（yaml 校验 + 失败回滚，契约 §3.2）。',
      'admin.squad.viewYaml': '查看 yaml（只读）', 'admin.squad.viewYamlToast': '一期无 yaml 正文端点——二期 PUT /squad 附 diff 预览（契约 §3.2）', 'admin.squad.editLater': '编辑（二期 · 文件定义）',
      'admin.squad.builtinHint': '内置流水线永久只读', 'admin.squad.fileHint': '二期开放编辑：备份原子写 + yaml 校验失败回滚（契约 §3.2）',
      'admin.ws.title': '工作空间配置', 'admin.ws.newProject': '＋ 新建项目', 'admin.ws.newProjectToast': '一期平移收口在 integrate 票：新建项目请用工单配置页分区①',
      'admin.kpi.globalConc': '全局并发默认', 'admin.kpi.globalConcSub': '全局配置 · 即时生效（校验 1–99）', 'admin.kpi.wsCount': '工作区', 'admin.kpi.wsCountSub': '来自工作区注册表',
      'admin.kpi.overrides': '已设覆盖', 'admin.kpi.overridesSub': '{n}', 'admin.kpi.projects': '注册项目', 'admin.kpi.projectsSub': 'projects 清单（既有端点）',
      'admin.ws.layers': '并发上限分层', 'admin.ws.layersSub': '全局默认 → 工作空间覆盖 → 生效值',
      'admin.ws.globalCard': '全局默认', 'admin.ws.globalTag': '对所有工作区生效', 'admin.ws.globalVal': '{n} 个并行工单 · 1–99', 'admin.ws.editGlobal': '编辑全局值', 'admin.ws.globalHint': '排序偏好平移保留（工单配置页分区③）',
      'admin.ws.overrideCard': '工作空间覆盖', 'admin.ws.overrideTag': '一期只读 · 待后端', 'admin.ws.inherit': '继承全局', 'admin.ws.inheritVal': '{n}（继承值）',
      'admin.ws.overrideBadge': '覆盖', 'admin.ws.setOverride': '设为覆盖', 'admin.ws.editOverride': '编辑',
      'admin.ws.overrideHint': '二期开放：待后端 workspace-config 读写（契约 §3.3）', 'admin.ws.currentTag': '本工作区',
      'admin.ws.resolved': '本工作区生效并发', 'admin.ws.resolvedInherit': '= 继承全局默认', 'admin.ws.resolvedOverride': '= 工作空间覆盖',
      'admin.ws.projects': '项目清单', 'admin.ws.projectsSub': '消费既有 /projects 数据 · CRUD 在工单配置页分区①',
      'admin.ws.proj.repo': '仓库', 'admin.ws.proj.branch': '生产分支', 'admin.ws.proj.test': '测试命令', 'admin.ws.proj.port': '预览端口', 'admin.ws.proj.portAuto': '0（自动）',
      'admin.ws.proj.bind': '绑定 {n}', 'admin.ws.proj.guideToast': '一期平移收口在 integrate 票：项目编辑请用工单配置页分区①',
      'admin.empty.projects.big': '尚无注册项目', 'admin.empty.projects.sub': '注册项目后可在工单里使用预览四件套——请到工单配置页分区①新建',
      'admin.ws.note': '并发分层：覆盖写入待后端 workspace-config（一期只读展示分层与生效值，契约 §3.3）· 项目 CRUD 平移收口在 integrate 票（AC-11 平移口径见 code-delivery D-n）。',
      'admin.modal.title': '全局影响确认 · 停用技能',
      'admin.modal.body': '停用 {n} 将使本工作区全体会话不再注入该技能（rank100 全局，不分角色）；{m} 个角色的技能指路将指向未注入技能（软引用悬空）。恢复 = 即时重新注入（动态扫描，零重启）。',
      'admin.modal.pending': '文件级停用机制【需后端核实 Q-2】（候选：移出扫描根目录 / 宿主停用标记）——本开关为交互占位。',
      'admin.modal.confirm': '确认停用',
      'admin.skill.drawerLabel': '技能详情（全局生命周期）', 'admin.skill.avatarChar': '技',
      'admin.skill.inject': '注入机制（宿主层）', 'admin.skill.injectBody': 'rank100 扫描根自动注入全体会话（全局，不分角色）；动态扫描，变更零重启生效——≠角色文件需重启。',
      'admin.skill.toggle': '启停（全局生命周期）', 'admin.skill.state': '当前状态', 'admin.skill.stateOn': '注入中 · 全体会话',
      'admin.ws.globalValUnit': '个并行工单 · 1–99',
      'admin.squad.noHints': '本流水线无 stepHints（真源未配）——时间线提示显示「—」。',
      // WI-2027-0011 — 二期写面三处接真（契约 §3.1–3.4；确认流/编辑表单/覆盖行激活）
      'admin.write.saved': '已保存', 'admin.write.backup': '备份', 'admin.write.effectiveRestart': '重启 DSH 后对新会话生效', 'admin.write.effectiveNow': '即时生效',
      'admin.write.syntheticNote': '合成演示未落盘——backend 写面合入后走真实写',
      'admin.toggle.title': '启停（角色生命周期）', 'admin.toggle.hint': '停用 = 新会话不再加载该角色档案（档案保留，可随时启用）；退役（retired）为档案语义，不由开关改写。',
      'admin.toggle.retiredHint': '退役为档案语义，不由启停开关改写',
      'admin.modal.agentOff': '全局影响确认 · 停用角色', 'admin.modal.agentOn': '全局影响确认 · 启用角色',
      'admin.modal.agentOffBody': '停用 {n} 将使本工作区新会话不再加载该角色档案：引用它的模式 roleBindings / 流水线 roles 将指向停用角色（引用悬空）。恢复 = 重新启用。',
      'admin.modal.agentOnBody': '启用 {n} 将恢复其在模式 / 流水线中的可派工身份。',
      'admin.modal.writeHint': '保存 = 备份原子写（.bak 先行）· 写入即时落盘，重启 DSH 后对新会话生效（契约 §3.1）',
      'admin.agent.edit': '编辑（写面）', 'admin.agent.editHint': '五段表单编辑 + diff 预览 + 备份原子写（契约 §3.1）',
      'admin.edit.title': '编辑角色 · {n}', 'admin.edit.fm': 'frontmatter 字段', 'admin.edit.sections': '五段正文（逐段编辑）', 'admin.edit.preserved': '其余段落原样保留（skills / delegationTargets——重组零丢失）',
      'admin.edit.diff': 'diff 预览', 'admin.edit.diffHide': '收起 diff', 'admin.edit.save': '确认保存（备份原子写）', 'admin.edit.saveShort': '确认保存',
      'admin.edit.errSize': '超 5KB 上限——服务端将拒写（ERR_AGENT_BAD_BODY）', 'admin.edit.errFm': 'frontmatter 缺键：{n}', 'admin.edit.errSec': '五段标题缺失：{n}', 'admin.edit.bytes': '{n} / 5KB',
      'admin.edit.changedLabel': '有改动', 'admin.edit.unchangedLabel': '无改动',
      'admin.squad.edit': '编辑 yaml（写面）', 'admin.squad.editTitle': '编辑流水线 yaml · {n}',
      'admin.squad.yamlDraftNote': '重构草稿：契约暂无 yaml 读端点（D-n）——以 E4 steps/roles 重建，可能缺未透出键；保存 = 整文件覆盖，请核对全文。',
      'admin.squad.yamlBad': 'yaml 预检失败：{n}', 'admin.squad.confirmTitle': '全局影响确认 · 保存流水线 yaml',
      'admin.squad.confirmBody': '保存 {n} 将整文件覆盖 squads/{n}.yaml（备份 .bak 先行）；以它派工的新工单即刻使用新序列，需重启 DSH 对注册器生效（契约 §3.2）。',
      'admin.ws.overrideActive': '覆盖写面开放（契约 §3.3 · 1..99）', 'admin.ws.badConc': '并发须为 1..99 整数',
      'admin.ws.resolvedLive': '（resolved 端点回显）', 'admin.ws.resolvedLocal': '（前端预览 override??global）',
      'admin.ws.rowSavedErr': '覆盖保存失败',
      'admin.err.ERR_SKELETON_INVALID': '角色骨架校验拒写：frontmatter 键不齐 / id 不一致 / 五段结构不齐', 'admin.err.ERR_BACKUP_FAIL': '备份失败即停——原文件未被改动，请重试或检查目录权限',
      'admin.err.ERR_YAML_INVALID': 'yaml 校验拒写：解析失败或 steps/roles 结构不合规（未落盘，零副作用）', 'admin.err.ERR_SQUAD_BAD_ID': '流水线 id 不合法（应为小写字母开头的短横线 id）', 'admin.err.ERR_SQUAD_BAD_TARGET': '同名 .json 流水线在场——PUT 只写 yaml 目标，请先人工迁移',
      'admin.err.ERR_SQUAD_BUILTIN_READONLY': '内置流水线真源只读，不可编辑', 'admin.err.ERR_AGENT_BAD_BODY': '角色内容拒写：内容缺失或超 5KB 红线', 'admin.err.ERR_CONFIG_BAD_CONCURRENCY': '并发覆盖值须为 1..99 整数', 'admin.err.ERR_CONFIG_CORRUPT': '既有配置文件损坏——为防清空已拒写，请先人工修复',
      'admin.err.ERR_AGENT_NOT_FOUND': '角色不存在（可能已被移出 .agents/roles）', 'admin.err.ERR_AGENT_BAD_ID': '角色 id 不合法', 'admin.err.ERR_WORKSPACE_MISSING': '工作区不存在或不可解析',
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
      // WI-2027-0004 — admin pages (A-2 fallback: merged into the ticket-settings tab strip).
      'tab.settings': 'Ticket settings', 'admin.tabsLabel': 'AutoWonder admin tabs',
      'admin.tab.agents': 'Agents', 'admin.tab.squads': 'Pipelines', 'admin.tab.ws': 'Workspaces',
      'admin.waiting': 'Board data is not ready yet: the admin pages read per workspace, which is determined once tickets load — it will load automatically.',
      'admin.banner.effect': 'Effective rhythm, stated honestly: role / pipeline changes need a DSH restart to affect new sessions; skill injection = dynamic scan, changes apply with zero restart.',
      'admin.agents.title': 'Roles & skills', 'admin.agents.search': 'Search role id / name / duty…', 'admin.agents.groupAll': 'All teams',
      'admin.group.it': 'IT delivery', 'admin.group.dental': 'Dental clinic', 'admin.group.common': 'Common & retired',
      'admin.groupSub.it': 'it mode · {n} roles', 'admin.groupSub.dental': 'nurse mode · {n} roles', 'admin.groupSub.common': 'pipeline refs / retired / disabled',
      'admin.groupCount': '{a} / {b}', 'admin.count': '{a} / {b}',
      'admin.kpi.active': 'Active roles', 'admin.kpi.activeSub': '.agents/roles/ · {n} role files',
      'admin.kpi.off': 'Off / retired', 'admin.kpi.offSub': '{n}',
      'admin.kpi.skills': 'Skill packs', 'admin.kpi.skillsSub': '.dsh/skills/ · +{n} resource dirs',
      'admin.kpi.modes': 'Referencing modes', 'admin.kpi.modesSub': '{n} (see role-card mode tags)',
      'admin.status.active': 'active', 'admin.status.retired': 'retired', 'admin.status.disabled': 'disabled',
      'admin.tag.squadRefs': 'pipeline ref', 'admin.tag.overLimit': '⚠ over 5KB limit',
      'admin.skills.title': 'Skill packs (global lifecycle)', 'admin.skills.sub': '.dsh/skills/ · {n} packs + {m} resource dirs', 'admin.skills.add': '＋ New skill',
      'admin.skills.threelayer': 'Three layers (confirmed): host injection — rank100 scan root <skill>/SKILL.md injects into ALL sessions (global, not per role)｜role pointers = soft references (kept in role details)｜dispatch pointers = per ticket. This page manages global lifecycle; no per-role binding checkboxes.',
      'admin.cat.sdlc': 'SDLC craft', 'admin.cat.clinic': 'Dental operations', 'admin.cat.resource': 'Resource dirs',
      'admin.catSub.sdlc': '{n} packs', 'admin.catSub.clinic': '{n} packs', 'admin.catSub.resource': '{n} · not a skill pack',
      'admin.chip.refsTitle': 'soft-referenced by {n} roles · click for details', 'admin.chip.switchLabel': 'Toggle {n}', 'admin.chip.resourceTitle': 'Shared reference dir, no SKILL.md, not toggleable',
      'admin.skill.switchPending': 'File-level disable mechanism awaits the backend (Q-2) — the switch is a UI placeholder, nothing persisted', 'admin.skill.addGuide': 'New skill = drop <skill>/SKILL.md into the scan root; no inline form in phase 1 — go through a ticket (grading table)',
      'admin.skill.viewToast': 'SKILL.md is read-only in phase 1 (description shown) — full-file access is a high-risk path, use a ticket', 'admin.skill.editToast': 'Editing SKILL.md affects all sessions + referencing roles — no inline editor here, use a ticket (grading table)',
      'admin.skills.note': 'Chip number = soft-reference count across role files · switch = global toggle placeholder (double-confirm; confirm bounces back, nothing persisted) · edit/new entries show graded guidance.',
      'admin.empty.agents.big': 'No role files found', 'admin.empty.agents.sub': 'Directory .agents/roles/ missing or empty — confirm this workspace finished the role-file migration', 'admin.empty.rescan': 'Rescan',
      'admin.empty.skills': 'Skill dir empty or unreadable',
      'admin.agent.drawerLabel': 'Role details', 'admin.agent.fm.path': 'Path', 'admin.agent.fm.size': 'Size', 'admin.agent.fm.sizeVal': '{n} (limit 5KB)', 'admin.agent.fm.mtime': 'Updated',
      'admin.agent.sections': 'Body sections (anchors)', 'admin.agent.skillRefs': 'Skill pointers (soft refs · not bindings)', 'admin.agent.delegation': 'delegationTargets', 'admin.agent.modes': 'Referencing modes',
      'admin.none': '（none）', 'admin.agent.skillRefsNote': 'Soft refs = must-read list before this role works; editing pointers = editing the role file (grading table, phase 2).',
      'admin.agent.viewSource': 'View source (read-only)', 'admin.agent.viewSourceToast': 'Source is already rendered read-only in this drawer (E2 body)', 'admin.agent.editLater': 'Edit (phase 2)',
      'admin.editLaterHint': 'Phase-2 write path = atomic backup write + diff preview + restart notice (contract §3.1)', 'admin.agent.loading': 'Loading role details…',
      'admin.squads.title': 'Pipelines (squads)', 'admin.squads.srcAll': 'All sources（{n}）', 'admin.squads.srcBuiltin': 'Built-in（{n}）', 'admin.squads.srcFile': 'File-defined（{n}）',
      'admin.kpi.builtin': 'Built-in pipelines', 'admin.kpi.builtinSub': 'source lib/ticket-store.js · read-only forever', 'admin.kpi.file': 'File-defined', 'admin.kpi.fileSub': 'squads/*.yaml · editable in phase 2',
      'admin.kpi.longest': 'Longest sequence', 'admin.kpi.longestSub': '{n} steps · longest pipeline', 'admin.kpi.refModes': 'Referenced by modes', 'admin.kpi.refModesSub': '{n}',
      'admin.squad.src.builtin': 'built-in · read-only', 'admin.squad.src.file': 'file · {n}',
      'admin.squad.inUse': '● in use by this ticket', 'admin.squad.curStep': 'current step {n}', 'admin.squad.nodes': 'nodes {n}', 'admin.squad.refBy': 'referenced {n}',
      'admin.squads.note': 'implement step highlighted = dual-track dev pick (ADR-0004 file-surface routing) · in-use highlight = derived from board-all in-flight tickets (squad+step) · built-in source is read-only.',
      'admin.empty.squads.big': 'No matching pipelines', 'admin.empty.squads.sub': 'No pipelines under the current filter; file definitions come from squads/*.yaml, built-in sequences ship with the plugin', 'admin.empty.clearFilter': 'Clear filter',
      'admin.squad.drawerLabel': 'Pipeline details', 'admin.squad.steps': 'Step sequence（{n} steps · matches source）', 'admin.squad.roles': 'Roles（{n}）', 'admin.squad.modes': 'Referencing modes', 'admin.squad.stepHints': 'stepHints',
      'admin.squad.src.builtinFull': 'built-in · read-only (source lib/ticket-store.js)', 'admin.squad.src.fileFull': 'file squads/{n}',
      'admin.squad.restartBanner': 'Editing this pipeline needs a DSH restart to apply; file-defined pipelines become editable in phase 2 (yaml validation + rollback, contract §3.2).',
      'admin.squad.viewYaml': 'View yaml (read-only)', 'admin.squad.viewYamlToast': 'No yaml-body endpoint in phase 1 — phase-2 PUT /squad ships a diff preview (contract §3.2)', 'admin.squad.editLater': 'Edit (phase 2 · file-defined)',
      'admin.squad.builtinHint': 'Built-in pipelines are read-only forever', 'admin.squad.fileHint': 'Phase-2 editing: atomic backup write + yaml validation with rollback (contract §3.2)',
      'admin.ws.title': 'Workspace config', 'admin.ws.newProject': '＋ New project', 'admin.ws.newProjectToast': 'Phase-1 migration lands in the integrate ticket: create projects in ticket-settings section ①',
      'admin.kpi.globalConc': 'Global concurrency', 'admin.kpi.globalConcSub': 'global config · applies immediately (validated 1–99)', 'admin.kpi.wsCount': 'Workspaces', 'admin.kpi.wsCountSub': 'from the workspace registry',
      'admin.kpi.overrides': 'Overrides set', 'admin.kpi.overridesSub': '{n}', 'admin.kpi.projects': 'Projects', 'admin.kpi.projectsSub': 'projects list (existing endpoint)',
      'admin.ws.layers': 'Concurrency layers', 'admin.ws.layersSub': 'global default → workspace override → effective',
      'admin.ws.globalCard': 'Global default', 'admin.ws.globalTag': 'applies to all workspaces', 'admin.ws.globalVal': '{n} parallel tickets · 1–99', 'admin.ws.editGlobal': 'Edit global value', 'admin.ws.globalHint': 'Sort preference stays in ticket-settings section ③',
      'admin.ws.overrideCard': 'Workspace overrides', 'admin.ws.overrideTag': 'read-only in phase 1 · awaits backend', 'admin.ws.inherit': 'inherit global', 'admin.ws.inheritVal': '{n}（inherited）',
      'admin.ws.overrideBadge': 'override', 'admin.ws.setOverride': 'Set override', 'admin.ws.editOverride': 'Edit',
      'admin.ws.overrideHint': 'Phase 2: awaits backend workspace-config read/write (contract §3.3)', 'admin.ws.currentTag': 'this workspace',
      'admin.ws.resolved': 'Effective concurrency for this workspace', 'admin.ws.resolvedInherit': '= inherited global default', 'admin.ws.resolvedOverride': '= workspace override',
      'admin.ws.projects': 'Projects', 'admin.ws.projectsSub': 'consumes the existing /projects data · CRUD lives in ticket-settings section ①',
      'admin.ws.proj.repo': 'Repo', 'admin.ws.proj.branch': 'Branch', 'admin.ws.proj.test': 'Test cmd', 'admin.ws.proj.port': 'Preview port', 'admin.ws.proj.portAuto': '0（auto）',
      'admin.ws.proj.bind': 'bound {n}', 'admin.ws.proj.guideToast': 'Phase-1 migration lands in the integrate ticket: edit projects in ticket-settings section ①',
      'admin.empty.projects.big': 'No registered projects', 'admin.empty.projects.sub': 'Register a project to use the preview quartet in tickets — create one in ticket-settings section ①',
      'admin.ws.note': 'Concurrency layers: override writes await the backend workspace-config (phase 1 renders layers + effective value only, contract §3.3) · project CRUD migration lands in the integrate ticket (AC-11, see code-delivery D-n).',
      'admin.modal.title': 'Global impact confirm · disable skill',
      'admin.modal.body': 'Disabling {n} stops injecting it into EVERY session in this workspace (rank100 global, not per role); {m} roles\u2019 skill pointers will dangle. Re-enable = instant re-injection (dynamic scan, zero restart).',
      'admin.modal.pending': 'File-level disable mechanism awaits backend confirmation (Q-2) (candidates: move out of scan root / host disable mark) — this switch is a UI placeholder.',
      'admin.modal.confirm': 'Confirm disable',
      'admin.skill.drawerLabel': 'Skill details (global lifecycle)', 'admin.skill.avatarChar': 'S',
      'admin.skill.inject': 'Injection mechanism (host layer)', 'admin.skill.injectBody': 'rank100 scan root injects into ALL sessions (global, not per role); dynamic scan — changes apply with zero restart, unlike role files which need a restart.',
      'admin.skill.toggle': 'Toggle (global lifecycle)', 'admin.skill.state': 'Current state', 'admin.skill.stateOn': 'injecting · all sessions',
      'admin.ws.globalValUnit': 'parallel tickets · 1–99',
      'admin.squad.noHints': 'This pipeline has no stepHints (not configured at source) — timeline hints show "—".',
      // WI-2027-0011 — phase-2 write surface (contract §3.1–3.4; confirm flow / edit form / override row activation)
      'admin.write.saved': 'Saved', 'admin.write.backup': 'backup', 'admin.write.effectiveRestart': 'restart DSH to apply to new sessions', 'admin.write.effectiveNow': 'effective immediately',
      'admin.write.syntheticNote': 'synthetic demo, not persisted — live writes land once the backend ticket merges',
      'admin.toggle.title': 'Enable / disable (role lifecycle)', 'admin.toggle.hint': 'Disable = new sessions stop loading this role profile (profile kept, re-enable anytime); retired is an archive state, not writable by this switch.',
      'admin.toggle.retiredHint': 'retired is an archive state — not writable by the enable/disable switch',
      'admin.modal.agentOff': 'Global impact confirm · disable role', 'admin.modal.agentOn': 'Global impact confirm · enable role',
      'admin.modal.agentOffBody': 'Disabling {n} stops new sessions in this workspace from loading the role profile: mode roleBindings / squad roles referencing it will dangle. Re-enable to recover.',
      'admin.modal.agentOnBody': 'Enabling {n} restores its dispatchable identity across modes / squads.',
      'admin.modal.writeHint': 'Save = atomic write with .bak backup · persisted immediately, restart DSH to apply to new sessions (contract §3.1)',
      'admin.agent.edit': 'Edit (write)', 'admin.agent.editHint': 'Five-section form + diff preview + atomic backup write (contract §3.1)',
      'admin.edit.title': 'Edit role · {n}', 'admin.edit.fm': 'frontmatter fields', 'admin.edit.sections': 'Five sections (edit per section)', 'admin.edit.preserved': 'Other sections kept verbatim (skills / delegationTargets — lossless rejoin)',
      'admin.edit.diff': 'Diff preview', 'admin.edit.diffHide': 'Hide diff', 'admin.edit.save': 'Confirm save (atomic backup write)', 'admin.edit.saveShort': 'Confirm save',
      'admin.edit.errSize': 'Over the 5KB limit — the server will reject (ERR_AGENT_BAD_BODY)', 'admin.edit.errFm': 'frontmatter missing keys: {n}', 'admin.edit.errSec': 'Missing section headings: {n}', 'admin.edit.bytes': '{n} / 5KB',
      'admin.edit.changedLabel': 'changed', 'admin.edit.unchangedLabel': 'unchanged',
      'admin.squad.edit': 'Edit yaml (write)', 'admin.squad.editTitle': 'Edit pipeline yaml · {n}',
      'admin.squad.yamlDraftNote': 'Rebuilt draft: no yaml read endpoint in the contract (D-n) — reconstructed from E4 steps/roles, may miss unexposed keys; saving overwrites the whole file, please review.',
      'admin.squad.yamlBad': 'yaml preflight failed: {n}', 'admin.squad.confirmTitle': 'Global impact confirm · save pipeline yaml',
      'admin.squad.confirmBody': 'Saving {n} overwrites squads/{n}.yaml whole-file (.bak backup first); new tickets dispatching with it use the new sequence immediately, restart DSH for the registrar (contract §3.2).',
      'admin.ws.overrideActive': 'Override writes open (contract §3.3 · 1–99)', 'admin.ws.badConc': 'Concurrency must be an integer 1–99',
      'admin.ws.resolvedLive': '(resolved endpoint)', 'admin.ws.resolvedLocal': '(local preview override??global)',
      'admin.ws.rowSavedErr': 'Override save failed',
      'admin.err.ERR_SKELETON_INVALID': 'Role skeleton rejected: frontmatter keys incomplete / id mismatch / five sections incomplete', 'admin.err.ERR_BACKUP_FAIL': 'Backup failed — write stopped, original untouched; retry or check directory permissions',
      'admin.err.ERR_YAML_INVALID': 'yaml rejected: parse failure or invalid steps/roles structure (nothing written)', 'admin.err.ERR_SQUAD_BAD_ID': 'Invalid pipeline id (lowercase-id expected)', 'admin.err.ERR_SQUAD_BAD_TARGET': 'A same-name .json pipeline exists — PUT only writes the yaml target, migrate manually first',
      'admin.err.ERR_SQUAD_BUILTIN_READONLY': 'Built-in pipeline is read-only at source', 'admin.err.ERR_AGENT_BAD_BODY': 'Role content rejected: missing content or over the 5KB limit', 'admin.err.ERR_CONFIG_BAD_CONCURRENCY': 'Override concurrency must be an integer 1–99', 'admin.err.ERR_CONFIG_CORRUPT': 'Existing config file is corrupt — write refused to avoid wiping it; repair manually first',
      'admin.err.ERR_AGENT_NOT_FOUND': 'Role not found (possibly removed from .agents/roles)', 'admin.err.ERR_AGENT_BAD_ID': 'Invalid role id', 'admin.err.ERR_WORKSPACE_MISSING': 'Workspace missing or unresolvable',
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
/* WI-2027-0016: 抽屉壳（看板详情 + admin 三抽屉共用）三处 alias 令牌改双通道带回退——裸引用在宿主令牌缺席
   （独立预览/主题未覆盖面板域）时 background/border-left 整条失效→透明；box-shadow 内 color-mix 的 var() 无回退
   →整条 invalid→none。回退色与 .aw-admin 令牌定义同式样同色（--bg-l1 #1a1c21 / --border-l2 #3a3e47 / --idle #6b7280）。 */
.aw-badge{position:fixed;right:0;top:0;bottom:0;width:min(760px,94vw);background:var(--dsw-alias-bg-layer-1,#1a1c21);border-left:1px solid var(--dsw-alias-border-l2,#3a3e47);box-shadow:-8px 0 32px color-mix(in srgb, var(--dsw-alias-state-idle-primary,#6b7280) 22%, transparent);z-index:50;display:flex;flex-direction:column}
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

/* ═══════════ WI-2027-0004 — admin 三页样式（prototype-hifi 49 token 双通道） ═══════════
   token 双通道：var(--dsw-alias-*, 回退值)——嵌入宿主与既有看板同源换肤，独立预览用暗色回退；
   49 token = 8 中性 + 5 语义 + 13 color-mix 派生 + 2 字体 + 6 字阶 + 6 间距 + 4 圆角 + 3 阴影 + 2 动效。
   全部新类名 .aw-* 前缀；对既有类（aw-card/aw-tag/aw-pill/aw-empty/aw-btn…）的覆盖一律收在
   .aw-admin 作用域内——既有六页签/配置页零回归（AC3）。 */
const ADMIN_STYLES = `
.aw-admin{--bg-base:var(--dsw-alias-bg-base,#131418);--bg-l1:var(--dsw-alias-bg-layer-1,#1a1c21);--bg-l2:var(--dsw-alias-bg-layer-2,#22252b);--border-l1:var(--dsw-alias-border-l1,#2b2e35);--border-l2:var(--dsw-alias-border-l2,#3a3e47);--lb-p:var(--dsw-alias-label-primary,#e9ebee);--lb-s:var(--dsw-alias-label-secondary,#9aa2ad);--lb-t:var(--dsw-alias-label-tertiary,#6b7280);--accent:var(--dsw-alias-state-business-primary,#4c8dff);--ok:var(--dsw-alias-state-success-primary,#3fb96f);--warn:var(--dsw-alias-state-warn-primary,#d99a2b);--err:var(--dsw-alias-state-error-primary,#f0564f);--idle:var(--dsw-alias-state-idle-primary,#6b7280);--accent-8:color-mix(in srgb,var(--accent) 8%,transparent);--accent-12:color-mix(in srgb,var(--accent) 12%,transparent);--accent-18:color-mix(in srgb,var(--accent) 18%,transparent);--accent-32:color-mix(in srgb,var(--accent) 32%,transparent);--accent-45:color-mix(in srgb,var(--accent) 45%,transparent);--ok-10:color-mix(in srgb,var(--ok) 10%,transparent);--ok-35:color-mix(in srgb,var(--ok) 35%,transparent);--warn-10:color-mix(in srgb,var(--warn) 10%,transparent);--warn-35:color-mix(in srgb,var(--warn) 35%,transparent);--err-8:color-mix(in srgb,var(--err) 8%,transparent);--err-12:color-mix(in srgb,var(--err) 12%,transparent);--err-35:color-mix(in srgb,var(--err) 35%,transparent);--err-45:color-mix(in srgb,var(--err) 45%,transparent);--font-sans:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei","Segoe UI",system-ui,sans-serif;--font-mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--fs-1:11px;--fs-2:12px;--fs-3:13px;--fs-4:14px;--fs-5:18px;--fs-6:24px;--sp-1:4px;--sp-2:8px;--sp-3:12px;--sp-4:16px;--sp-5:24px;--sp-6:32px;--r-sm:6px;--r-md:8px;--r-lg:12px;--r-full:999px;--sh-1:0 4px 16px rgba(0,0,0,.28);--sh:0 12px 32px rgba(0,0,0,.42);--sh-2:0 24px 64px rgba(0,0,0,.55);--dur:.18s;--dur-slow:.26s;position:relative;background:var(--bg-base);color:var(--lb-p)}
/* 回退面自洽：宿主 token 缺席时（e2e harness 等），alias 引用的既有类底色退化为透明——admin 面
   用本作用域回退值补齐底/字/描边，双通道语义不变（宿主 token 在场时与宿主值等价，零漂移）。 */
.aw-admin .aw-kpi{background:linear-gradient(180deg,var(--bg-l1),color-mix(in srgb,var(--bg-l2) 42%,var(--bg-l1)));border-color:var(--border-l2)}
.aw-admin .aw-kpi-sub.over{color:var(--err)}
.aw-admin .aw-sec{background:var(--bg-l1);border-color:var(--border-l2)}
.aw-admin .aw-sec .aw-group{background:var(--bg-l2);border-color:var(--border-l1)}
.aw-admin .aw-btn{background:var(--bg-l1);border-color:var(--border-l2);color:var(--lb-p)}
.aw-admin .aw-btn.primary{background:color-mix(in srgb,var(--accent) 10%,var(--bg-l1));color:var(--accent);border-color:var(--accent-32)}
.aw-admin .aw-btn.primary:hover{background:color-mix(in srgb,var(--accent) 18%,var(--bg-l1))}
.aw-admin .aw-btn.danger{color:var(--err);border-color:var(--err-35);background:var(--err-12)}
.aw-admin .aw-input,.aw-admin .aw-select{background:var(--bg-l1);border-color:var(--border-l2);color:var(--lb-p)}
.aw-admin .aw-stbadge{color:var(--lb-s);border-color:var(--border-l2)}
/* WI-2027-0016: 阴影对齐原型 hifi .aw-drawer 基准 var(--sh-2)（此前缺失——基座裸 color-mix 在令牌缺席时整条丢弃→无深度分离）。 */
.aw-admin .aw-badge{background:var(--bg-l1);border-left:1px solid var(--border-l2);box-shadow:var(--sh-2)}
.aw-admin .aw-badge-head{background:linear-gradient(180deg,var(--bg-l2),var(--bg-l1));border-bottom:1px solid var(--border-l1)}
.aw-admin .aw-badge-foot{background:var(--bg-l1)}
.aw-admin .aw-backdrop{background:color-mix(in srgb,var(--idle) 26%,rgba(0,0,0,.55))}
.aw-admin .aw-modal-box{background:var(--bg-l1);border:1px solid var(--border-l1)}
.aw-admin .aw-pre{background:var(--bg-l2);border-color:var(--border-l1)}
.aw-admin .aw-skl,.aw-admin .aw-skl-lane{background:var(--bg-l1);border-color:var(--border-l1)}
.aw-admin .aw-skl-head{background:var(--bg-l2)}
.aw-admin .aw-banner{display:flex;gap:9px;align-items:center;border:1px solid var(--border-l2);background:var(--bg-l1);color:var(--lb-s);border-radius:var(--r-lg);padding:9px 14px;font-size:var(--fs-2);margin:0 0 var(--sp-4)}
.aw-admin .aw-banner .em{color:var(--warn);flex:none;font-style:normal}
.aw-admin .aw-banner b{color:var(--lb-p);font-weight:600}
.aw-admin .aw-count{font-size:var(--fs-2);color:var(--lb-t);font-variant-numeric:tabular-nums}
.aw-admin .aw-sp{flex:1}
.aw-admin .aw-input{width:240px}
.aw-admin .aw-input:hover,.aw-admin .aw-select:hover{border-color:var(--accent-45)}
.aw-admin .aw-input:focus,.aw-admin .aw-select:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-12)}
.aw-admin .aw-group{gap:8px;flex-wrap:wrap}
.aw-gdot{width:8px;height:8px;border-radius:3px;flex:none;background:var(--idle)}
.aw-gdot.it{background:var(--accent);box-shadow:0 0 0 3px var(--accent-8)}
.aw-gdot.dt{background:var(--ok);box-shadow:0 0 0 3px var(--ok-10)}
.aw-gdot.cm{background:var(--warn);box-shadow:0 0 0 3px var(--warn-10)}
.aw-rule{flex:1;height:1px;background:var(--border-l1);min-width:24px}
.aw-admin .aw-card{border-color:var(--border-l2);background:linear-gradient(180deg,var(--bg-l1),color-mix(in srgb,var(--bg-l2) 45%,var(--bg-l1)));transition:border-color var(--dur),box-shadow var(--dur),transform var(--dur);position:relative}
.aw-admin .aw-card:hover,.aw-admin .aw-card:focus-visible{border-color:var(--accent-45);box-shadow:var(--sh-1);transform:translateY(-2px)}
.aw-admin .aw-card:active{transform:translateY(0)}
.aw-admin .aw-card.use{border-color:var(--accent-45);background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 7%,var(--bg-l1)),var(--bg-l1));cursor:default}
.aw-admin .aw-card.use::before{content:'';position:absolute;left:-1px;top:14px;bottom:14px;width:3px;border-radius:0 3px 3px 0;background:var(--accent)}
.aw-admin .aw-card .hd-main{min-width:0;flex:1}
.aw-admin .aw-card-top{gap:10px}
.aw-avatar{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;font-size:14px;font-weight:600;flex:none;letter-spacing:.02em}
.aw-avatar.it{background:var(--accent-12);color:var(--accent);border:1px solid var(--accent-32)}
.aw-avatar.dt{background:var(--ok-10);color:var(--ok);border:1px solid var(--ok-35)}
.aw-avatar.cm{background:color-mix(in srgb,var(--idle) 14%,transparent);color:var(--lb-s);border:1px solid var(--border-l2)}
.aw-avatar.ret{opacity:.55}
.aw-admin .aw-desc{margin:0;font-size:var(--fs-2);color:var(--lb-s);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aw-admin .aw-desc.clamp2{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.aw-admin .aw-tag.acc{color:var(--accent);border-color:var(--accent-32);background:var(--accent-12)}
.aw-admin .aw-tag.warn{color:var(--warn);border-color:var(--warn-35);background:var(--warn-10)}
.aw-admin .aw-tag.err{color:var(--err);border-color:var(--err-35);background:var(--err-12)}
.aw-meter{height:3px;border-radius:var(--r-full);background:var(--bg-base);border:1px solid var(--border-l1);overflow:hidden;margin-top:2px}
.aw-meter i{display:block;height:100%;background:linear-gradient(90deg,var(--accent-45),var(--accent));border-radius:var(--r-full);transition:width var(--dur-slow)}
.aw-meter.w i{background:linear-gradient(90deg,var(--warn-35),var(--warn))}
.aw-meter.e i{background:linear-gradient(90deg,var(--err-35),var(--err))}
.aw-admin .aw-pill.run{color:var(--ok);border-color:var(--ok-35);background:var(--ok-10)}
.aw-admin .aw-pill.run i{background:var(--ok);box-shadow:0 0 0 3px var(--ok-10)}
.aw-admin .aw-pill.off{color:var(--lb-t)}
.aw-admin .aw-pill.ret{color:var(--warn);border-color:var(--warn-35);background:var(--warn-10)}
.aw-chips{display:flex;flex-wrap:wrap;gap:6px}
.aw-chip{display:inline-flex;align-items:center;gap:6px;font-size:var(--fs-1);padding:3.5px 10px;border-radius:var(--r-full);border:1px solid var(--border-l2);background:var(--bg-l1);color:var(--lb-s);transition:border-color var(--dur),color var(--dur),background var(--dur);max-width:100%}
.aw-chip b{color:var(--accent);font-weight:600;font-variant-numeric:tabular-nums}
.aw-chip:hover{border-color:var(--accent-32);color:var(--lb-p)}
.aw-chip.skl{cursor:pointer}
.aw-chip.skl:hover{border-color:var(--accent);background:var(--accent-8)}
.aw-chip.off{opacity:.62}
.aw-chip .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px}
.aw-sw{display:inline-block;width:26px;height:15px;border-radius:var(--r-full);background:var(--bg-l2);border:1px solid var(--border-l2);position:relative;flex:none;cursor:pointer;transition:background var(--dur),border-color var(--dur);font-style:normal}
.aw-sw::after{content:'';position:absolute;top:1px;left:1px;width:11px;height:11px;border-radius:50%;background:var(--idle);transition:left var(--dur),background var(--dur),transform var(--dur)}
.aw-sw:hover::after{transform:scale(1.1)}
.aw-sw.on{background:var(--ok-10);border-color:var(--ok-35)}
.aw-sw.on::after{left:12px;background:var(--ok)}
.aw-sw:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.aw-sw.lg{transform:scale(1.4);margin-left:8px}
.aw-steps{display:flex;flex-wrap:wrap;align-items:center;gap:5px;row-gap:6px}
.aw-step{display:inline-flex;align-items:center;gap:6px;font-size:10.5px;padding:2.5px 9px 2.5px 3px;border-radius:var(--r-full);border:1px solid var(--border-l1);background:var(--bg-l2);color:var(--lb-s);white-space:nowrap;transition:border-color var(--dur),color var(--dur)}
.aw-step .s-n{width:16px;height:16px;border-radius:50%;background:var(--bg-base);border:1px solid var(--border-l2);display:grid;place-items:center;font-size:9px;color:var(--lb-t);font-family:var(--font-mono);flex:none}
.aw-step:hover{border-color:var(--accent-32);color:var(--lb-p)}
.aw-step.hot{color:var(--accent);border-color:var(--accent-32);background:var(--accent-12);font-weight:600}
.aw-step.hot .s-n{background:var(--accent);border-color:var(--accent);color:#fff}
.aw-ar{color:var(--lb-t);font-size:10px;font-style:normal}
.aw-meta{display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:10.5px;color:var(--lb-t)}
.aw-meta b{color:var(--lb-s);font-weight:600;font-variant-numeric:tabular-nums}
.aw-layer-wrap{display:grid;grid-template-columns:1fr 1.4fr;gap:var(--sp-3)}
.aw-layer-card{border:1px solid var(--border-l2);border-radius:var(--r-lg);background:linear-gradient(180deg,var(--bg-l1),color-mix(in srgb,var(--bg-l2) 42%,var(--bg-l1)));padding:15px 17px;display:flex;flex-direction:column;gap:11px;min-width:0}
.aw-layer-card .hd{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:600;flex-wrap:wrap}
.aw-bigval{font-size:38px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.05;letter-spacing:.01em}
.aw-bigval small{font-size:var(--fs-2);color:var(--lb-t);font-weight:400;letter-spacing:0}
.aw-wsrow{display:flex;align-items:center;gap:10px;border:1px solid var(--border-l1);border-radius:var(--r-md);padding:10px 13px;flex-wrap:wrap;background:var(--bg-l1);transition:border-color var(--dur)}
.aw-wsrow:hover{border-color:var(--border-l2)}
.aw-wsrow .nm{font-weight:600;min-width:150px;overflow-wrap:anywhere}
.aw-wsrow .val{font-variant-numeric:tabular-nums;font-size:var(--fs-4);font-weight:600}
.aw-wsrow .mut{color:var(--lb-t);font-weight:400;font-size:var(--fs-2)}
.aw-resolved{display:flex;align-items:center;gap:10px;border:1px solid var(--accent-32);background:var(--accent-8);border-radius:var(--r-lg);padding:11px 15px;font-size:var(--fs-2);margin-top:var(--sp-3);flex-wrap:wrap}
.aw-resolved b{color:var(--accent);font-size:var(--fs-5);font-variant-numeric:tabular-nums}
.aw-kv2{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:var(--fs-2);margin:0}
.aw-kv2 dt{color:var(--lb-s);white-space:nowrap}
.aw-kv2 dd{margin:0;font-family:var(--font-mono);font-size:11px;word-break:break-all;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--lb-p)}
.aw-proj-foot{display:flex;gap:6px;margin-top:2px;align-items:center}
.aw-anchors{display:flex;flex-wrap:wrap;gap:6px}
.aw-anchor{font-size:var(--fs-1);padding:3px 10px;border-radius:5px;background:var(--bg-l2);color:var(--lb-s);border:1px solid var(--border-l1)}
.aw-para{margin:0;font-size:var(--fs-2);color:var(--lb-s);background:var(--bg-base);border:1px solid var(--border-l1);border-radius:var(--r-md);padding:10px 13px;line-height:1.75}
.aw-para b{color:var(--lb-p)}
.aw-tl{position:relative;padding-left:26px;margin:0;list-style:none}
.aw-tl::before{content:'';position:absolute;left:7px;top:10px;bottom:10px;width:2px;background:var(--border-l2)}
.aw-tl-item{position:relative;padding:8px 0}
.aw-tl-item::before{content:attr(data-i);position:absolute;left:-26px;top:12px;width:16px;height:16px;border-radius:50%;background:var(--bg-base);border:1px solid var(--border-l2);color:var(--lb-t);font-size:9px;font-family:var(--font-mono);display:grid;place-items:center}
.aw-tl-item:first-child::before{background:var(--accent);border-color:var(--accent);color:#fff}
.aw-tl-item .nm{font-weight:600;font-size:var(--fs-3)}
.aw-tl-item .hint{font-size:var(--fs-2);color:var(--lb-s);margin-top:2px;line-height:1.6}
.aw-admin .aw-empty{border:1px dashed var(--border-l2);padding:48px 22px;text-align:center}
.aw-admin .aw-empty .big{font-size:var(--fs-5);color:var(--lb-p);font-weight:600;margin-bottom:6px}
.aw-admin .aw-errline{display:flex;align-items:center;gap:10px;border:1px solid var(--err-35);background:var(--err-8);border-radius:var(--r-lg);padding:12px 15px;color:var(--lb-p);font-size:var(--fs-2);flex-wrap:wrap}
.aw-admin .aw-errline .em{color:var(--err);font-weight:600;font-style:normal}
.aw-warn-note{font-size:var(--fs-1);color:var(--lb-t);margin-top:var(--sp-2);line-height:1.8}
.aw-badge-foot{display:flex;gap:var(--sp-2);padding:13px 18px;border-top:1px solid var(--border-l1);flex-wrap:wrap;flex:none;background:var(--bg-l1)}
.aw-modal-ic{width:30px;height:30px;border-radius:9px;background:var(--warn-10);border:1px solid var(--warn-35);color:var(--warn);display:grid;place-items:center;font-size:15px;flex:none}
@media (max-width:1279px){
  .aw-layer-wrap{grid-template-columns:1fr}
  .aw-admin .aw-input{width:184px}
}
@media (max-width:767px){
  .aw-admin .aw-btn{min-height:44px}
  .aw-admin .aw-btn.sm{min-height:36px}
  .aw-admin .aw-input{width:100%;height:44px}
  .aw-admin .aw-select{height:44px}
  .aw-admin .aw-toolbar{align-items:stretch;flex-direction:column}
  .aw-wsrow{align-items:flex-start;flex-direction:column}
  .aw-chip .nm{max-width:56vw}
  .aw-admin .aw-badge{width:100vw}
  .aw-admin .aw-editform .aw-fm-grid{grid-template-columns:1fr}
  .aw-admin .aw-wsrow .aw-inline{width:100%;flex-wrap:wrap}
  .aw-admin .aw-wsrow .aw-inline .aw-input{flex:1;width:auto}
  .aw-admin .aw-editform textarea.aw-textarea{min-height:96px}
}
/* WI-2027-0011 二期写面：五段编辑表单 / diff 预览 / 覆盖行内编辑（aw-editform·aw-diff·aw-inline） */
.aw-admin .aw-editform .aw-fm-grid{display:grid;grid-template-columns:auto 1fr;gap:7px 12px;align-items:center}
.aw-admin .aw-editform .aw-fm-grid label{font-size:var(--fs-2);color:var(--lb-s)}
.aw-admin .aw-editform textarea.aw-textarea{font-family:var(--font-mono);font-size:11.5px;line-height:1.6;background:var(--bg-l2);border-color:var(--border-l1);color:var(--lb-p);min-height:110px}
.aw-admin .aw-editform textarea.aw-textarea:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-12)}
.aw-admin .aw-diff{font-family:var(--font-mono);font-size:11px;line-height:1.55;background:var(--bg-l2);border:1px solid var(--border-l1);border-radius:var(--r-sm);padding:8px 10px;max-height:220px;overflow:auto;white-space:pre-wrap;word-break:break-all}
.aw-admin .aw-diff .add{color:var(--ok)}
.aw-admin .aw-diff .del{color:var(--err);text-decoration:line-through}
.aw-admin .aw-diff .same{color:var(--lb-t)}
.aw-admin .aw-togglerow{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.aw-admin .aw-wsrow .aw-inline{display:inline-flex;gap:6px;align-items:center}
.aw-admin .aw-wsrow .aw-inline .aw-input{width:96px;height:28px}
.aw-admin .aw-rowerr{color:var(--err);font-size:var(--fs-2)}
@media (prefers-reduced-motion:reduce){
  .aw-admin *,.aw-admin *::before,.aw-admin *::after{transition:none!important;animation:none!important}
}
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

    /* ───────── WI-2027-0004 — admin 三页：挂载（F1/A-2 回落）+ 合成数据层 + 纯函数 ─────────
     * F1 结论（design DR-2 收口）：slots 多入口契约已实证（本 client 双注册 20/22；ticket-usage
     * plugin/client.js 占 21）——order=21 冲突 → 回落 PRD A-2：并入工单配置页签条，不设第 3
     * 侧栏入口；admin 三页签带 autowonder-admin 行守卫（行关即页签消失，rows 数据缺失默认开）。
     * 合成数据层：backend 票并行，联调前以契约 E1–E5 字段结构 mock（真源实测对账：14 角色 /
     * 24+1 技能 / 9 流水线；软引用=角色文件 grep 实测；全局并发读真实 GET /config）。
     * ADMIN_DATA_MODE：'live'=只走真实端点；'synthetic'=只走合成；'auto'=端点 404（行域未上/
     * 关行，契约 §0）回落合成，其余错误照实抛——integrate 票联调后切 'live'。 */
    const ADMIN_DATA_MODE = 'live' // WI-2027-0005 联调收口：autowonder-admin 行域已合入 main，切 live 只走真实 E1-E5；合成层（SYNTH_*/adminSynthetic）保留为测试面与历史回落代码
    const ADMIN_AGENT_ID_RE = /^[a-z][a-z0-9-]*$/
    const ADMIN_GROUP_CLS = { it: 'it', dental: 'dt', common: 'cm' }
    const ADMIN_STATUS_CLS = { active: 'run', retired: 'ret', disabled: 'off' }
    const ADMIN_TABS = [
      { id: 'settings', label: 'tab.settings' },
      { id: 'agents', label: 'admin.tab.agents', row: 'autowonder-admin' },
      { id: 'squads', label: 'admin.tab.squads', row: 'autowonder-admin' },
      { id: 'ws', label: 'admin.tab.ws', row: 'autowonder-admin' },
    ]
    const ADMIN_TAB_IDS = ADMIN_TABS.map((x) => x.id)
    function normalizeAdminTab(v, fallback = 'settings') { return ADMIN_TAB_IDS.includes(v) ? v : fallback }
    function adminStatusCls(status) { return ADMIN_STATUS_CLS[status] || ADMIN_STATUS_CLS.active } // A-3：缺省在役
    function adminAvatarChar(s) { const m = String(s || '').match(/[\u4e00-\u9fff]/); return m ? m[0] : String(s || '—').slice(0, 1).toUpperCase() }
    // 5KB 红线（契约 §0 overLimit=sizeBytes>5120）；≥80% 临近上限转黄（prototype meter.w），越限红（meter.e）。
    function adminSizeMeta(bytes) {
      const n = Number(bytes)
      if (!Number.isFinite(n) || n < 0) return { kb: '—', pct: 0, over: false, cls: '' }
      const pct = Math.round((n / 5120) * 100)
      return { kb: `${(n / 1024).toFixed(1)}KB`, pct: Math.min(pct, 100), over: n > 5120, cls: n > 5120 ? 'e' : pct >= 80 ? 'w' : '' }
    }
    // 三团队分组 + 本地搜索/筛选（契约 §0：无分页，筛选客户端本地做）；组序 it→dental→common 恒定。
    function adminAgentsView(list, q, group) {
      const src = Array.isArray(list) ? list.filter((a) => a && typeof a === 'object' && a.id) : []
      const needle = String(q || '').trim().toLowerCase()
      const shown = src.filter((a) => (!needle || [a.id, a.name, a.title, a.description].some((v) => String(v || '').toLowerCase().includes(needle))) && (group === 'all' || a.group === group))
      return { groups: ['it', 'dental', 'common'].map((key) => ({ key, agents: shown.filter((a) => a.group === key) })).filter((g) => g.agents.length > 0), shown: shown.length, total: src.length }
    }
    function adminCounts(agentsPayload, skillsPayload) {
      const agents = Array.isArray(agentsPayload && agentsPayload.agents) ? agentsPayload.agents : []
      const skills = Array.isArray(skillsPayload && skillsPayload.skills) ? skillsPayload.skills : []
      const active = agents.filter((a) => adminStatusCls(a.status) === 'run').length
      const pkgs = skills.filter((s) => s && s.category !== 'resource').length
      const modes = new Set()
      for (const a of agents) for (const m of (Array.isArray(a.referencedModes) ? a.referencedModes : [])) if (m && m.modeId) modes.add(m.modeId)
      return { roles: agents.length, active, off: agents.length - active, pkgs, res: skills.length - pkgs, modes: [...modes] }
    }
    function adminSkillsByCategory(skills) {
      const list = Array.isArray(skills) ? skills.filter((s) => s && s.name) : []
      return ['sdlc', 'clinic', 'resource'].map((cat) => ({ cat, items: list.filter((s) => (s.category || 'sdlc') === cat) }))
    }
    // E5 生效公式（契约 §1 E5：effectiveConcurrency = override?.concurrency ?? global.concurrency）。
    function resolvedConcurrency(globalConcurrency, override) {
      const o = override && Number.isFinite(Number(override.concurrency)) ? Number(override.concurrency) : null
      if (o != null) return o
      const g = Number(globalConcurrency)
      return Number.isFinite(g) ? g : null
    }
    // E4 附注：在用高亮不在 /squads——客户端以 board-all 在途票 squad+step 推导（契约 §1 E4）。
    function squadUseOf(boardAll) {
      const out = {}
      const groups = boardAll && Array.isArray(boardAll.groups) ? boardAll.groups : []
      for (const g of groups) for (const tk of (Array.isArray(g && g.tickets) ? g.tickets : [])) {
        if (!tk || ['done', 'cancelled'].includes(tk.status) || !tk.squad) continue
        const e = out[tk.squad] || (out[tk.squad] = { count: 0, step: null })
        e.count += 1
        if (!e.step && tk.step) e.step = tk.step
      }
      return out
    }
    // 五态派生（设计 §2.1：五态由真实数据驱动；空态=dirMissing/total 0 引导卡，非错误）。
    function adminViewState(data, err, isEmpty) { if (err && !data) return 'error'; if (!data) return 'loading'; if (isEmpty) return 'empty'; return 'default' }
    // 404 识别（实读 routes.js:529/836：行域守卫/未知路由返回体 { error: 'not found' }，api() 优先抛
    // 该 error 串——故除 HTTP 404 文案外兼认 wire 字面 'not found'；主判定在 adminApi 的 res.status）。
    function isRouteNotFound(e) { return /HTTP\s+404|\b404\b|^not found$/.test(String((e && e.message) || e).trim()) }

    /* —— 合成夹具（契约 E1–E5 字段结构；数值=真源实测：wc -c 角色文件 / SKILL.md / squads yaml）—— */
    const SYNTH_MTIME = '2026-12-30T09:30:00+08:00'
    const SYNTH_AGENTS = {
      workspace: '<synthetic>', dirMissing: false, total: 14,
      agents: [
        { id: 'aw-dispatcher', name: 'IT 交付调度员', title: '模式入口 · 接票派工催办 · SDLC 状态机推进', description: 'IT 交付团队的调度员。通过 ticket_* 五工具驱动工单状态机，派工前后播报进度。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'it', sizeBytes: 3342, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'dispatcher' }], squadRefs: [], softRefSkills: ['sdlc-pipeline'] },
        { id: 'aw-pm', name: 'IT-产品经理', title: '需求澄清 · PRD · 验收标准（AC 即合同）', description: 'IT 交付团队的产品经理。把需求原话澄清为可执行 Spec——先判是不是 AI 工单、先实证再假设。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'it', sizeBytes: 3452, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'pm' }], squadRefs: [], softRefSkills: ['requirement-clarification', 'prototype-and-evals'] },
        { id: 'aw-reviewer', name: '独立代码审查', title: 'R-n 编号审查 · 打回与复审核销', description: '独立代码审查岗：先核对 head_commit 并运行测试，全量 diff 按 blocker/major/minor 分级编号 R-n。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'it', sizeBytes: 2281, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'reviewer' }], squadRefs: [], softRefSkills: ['code-review'] },
        { id: 'aw-qa', name: '验收测试', title: '用例先行 · test-report · 缺陷 DEF-n', description: '验收测试岗：用例契约先行（cases.json）过门禁，逐用例上报，缺陷编号与 R-n/D-n 命名空间隔离。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'it', sizeBytes: 2692, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'qa' }], squadRefs: [], softRefSkills: ['acceptance-testing'] },
        { id: 'aw-release', name: '分支收尾与发布', title: '合并推送 · 发布门禁 · 按需 tag', description: '分支收尾岗：产物一致性门禁（diff 为空 + tree 哈希相同），默认不打 tag（ADR-0003）。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'it', sizeBytes: 2501, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'release' }], squadRefs: [], softRefSkills: ['release-finish'] },
        { id: 'frontend-dev', name: '前端开发（契约消费）', title: '按契约 + 原型实现前端 · 不猜接口', description: 'IT 交付团队的前端工程师。插件前端文件面原生 h() 渲染；按 API 契约消费服务端，不猜接口不私加字段。', model: '未设（profile.json 现无模型路由字段）', status: 'active', group: 'it', sizeBytes: 3154, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'dev-frontend' }], squadRefs: [], softRefSkills: ['frontend-contract-dev'] },
        { id: 'backend-dev', name: '后端开发（契约遵守）', title: '契约先行 · TDD · 数据层实现', description: 'IT 交付团队的后端工程师。API 变更先改契约文件再写实现，按契约实现端点/字段/错误码。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'it', sizeBytes: 3140, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'dev' }, { modeId: 'it', binding: 'dev-backend' }], squadRefs: [], softRefSkills: ['backend-contract-dev'] },
        { id: 'ui-designer', name: 'UI 设计师', title: '高保真原型 · 设计 token 系统 · 视觉基座', description: 'UI 设计师。把 PRD 转成静态可点击的高保真 HTML 原型——token 清单先行，全态三断点。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'it', sizeBytes: 3255, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'it', binding: 'ui-designer' }], squadRefs: [], softRefSkills: ['prototype-design'] },
        { id: 'clinic-dispatcher', name: '口腔科管理·调度员', title: '模式入口 · 接需求开票 · 流程推进', description: '口腔科管理模式入口人格：接需求开票、四问任务单、派工催办与流程核验。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'dental', sizeBytes: 4731, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'nurse', binding: 'dispatcher' }], squadRefs: [], softRefSkills: ['clinic-management-dispatch'] },
        { id: 'dental-director', name: '口腔科管理·老总', title: '高维度业务拆解 · 评审打回 · 终审签发', description: '口腔科管理老总：管理站位业务拆解、逐条编号评审打回标准、V-E 终审签发。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'dental', sizeBytes: 3936, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'nurse', binding: 'pm' }, { modeId: 'nurse', binding: 'reviewer' }, { modeId: 'nurse', binding: 'release' }], squadRefs: [], softRefSkills: ['clinic-business-review'] },
        { id: 'head-nurse', name: '门诊运营主管', title: '运营数据分析 · 排班 · 培训执行初稿', description: '门诊运营主管：运营数据初稿、排班方案、培训计划执行初稿（ADR-0005 阵容）。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'dental', sizeBytes: 4931, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [{ modeId: 'nurse', binding: 'architect' }], squadRefs: [], softRefSkills: ['clinic-operations-analytics', 'clinic-scheduling', 'clinic-training-program', 'clinic-deck-production', 'clinic-infection-qc', 'marketing-mining-compliance', 'consumables-ledger'] },
        { id: 'aw-architect', name: 'IT-架构师', title: '技术设计与实施计划（design+plan）', description: 'IT 交付团队的架构师。把 PRD 转化为 design.md 与 plan.md，登记设计风险 DR-n 并映射 AC。', model: '未设（派工时显式 provider+model 承担）', status: 'active', group: 'common', sizeBytes: 2778, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [], squadRefs: ['standard', 'fullchain', 'greenfield', 'decision', 'nurse-mgmt'], softRefSkills: ['tech-design-planning'] },
        { id: 'aw-dev', name: '全栈单岗（已退役）', title: 'ADR-0004 拆分前后端双岗后停用，档案保留', description: '全栈单岗 aw-dev 已退役（WI-2026-0070），档案保留不删。', model: '未设', status: 'retired', group: 'common', sizeBytes: 2714, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [], squadRefs: [], softRefSkills: ['tdd-implementation', 'systematic-debugging'] },
        { id: 'dental-nurse-supervisor', name: '护士长督导（已停用）', title: '停用不删档 · 由 head-nurse 承接职责', description: '护士长督导已停用，职责由 head-nurse 承接；档案保留。', model: '未设', status: 'disabled', group: 'common', sizeBytes: 3637, overLimit: false, mtime: SYNTH_MTIME, referencedModes: [], squadRefs: [], softRefSkills: ['dental-ops-analytics', 'dental-scheduling', 'dental-training-sop'] },
      ],
    }
    const SYNTH_SKILL_DEFS = [
      ['requirement-clarification', 'sdlc', '需求澄清与 PRD：把需求原话变成可执行 Spec——AC 即合同、先实证再假设。', 11776, ['aw-pm']],
      ['tech-design-planning', 'sdlc', '技术设计与实施计划：把 PRD 转化为 design.md + plan.md（2–5 分钟粒度任务）。', 6809, ['aw-architect']],
      ['prototype-and-evals', 'sdlc', '可体验样张与 AI 评估：clarifying 按需产出 prototype.html / evals.md。', 5092, ['aw-pm']],
      ['prototype-design', 'sdlc', '高保真 HTML 原型纪律：token 清单先行 → 拟真合成数据 → 全态三断点。', 5318, ['ui-designer']],
      ['tdd-implementation', 'sdlc', 'TDD 实现与返工：工单分支 RED→GREEN→REFACTOR，先失败测试后实现。', 6283, ['aw-dev']],
      ['backend-contract-dev', 'sdlc', '后端契约遵守实现：契约先行，端点/字段/错误码逐条对账。', 2358, ['backend-dev']],
      ['frontend-contract-dev', 'sdlc', '前端契约消费实现：按契约实现调用层，不猜接口不私加字段。', 2850, ['frontend-dev']],
      ['code-review', 'sdlc', '独立代码审查：全量 diff 按 blocker/major/minor 编号 R-n，PASS/REJECT。', 11300, ['aw-reviewer']],
      ['acceptance-testing', 'sdlc', '验收测试：用例契约先行（cases.json）过门禁，缺陷 DEF-n，test-report。', 12646, ['aw-qa']],
      ['release-finish', 'sdlc', '分支收尾与发布：合并/门禁/push 常规授权，默认不打 tag（ADR-0003）。', 9375, ['aw-release']],
      ['sdlc-pipeline', 'sdlc', '调度员 SDLC 状态机：ticket_* 五工具驱动工单，有未核销 R/DEF 即优先使用。', 14568, ['aw-dispatcher']],
      ['systematic-debugging', 'sdlc', '系统化排障：复现 → 证据 → 单一假设验证 → 修复根因（先写复现测试）。', 2054, ['aw-dev']],
      ['clinic-management-dispatch', 'clinic', '口腔科管理模式纯调度流程册：接需求开票 + 四问任务单 + 流程核验。', 2446, ['clinic-dispatcher']],
      ['clinic-business-review', 'clinic', '口腔科管理模式老总业务册：业务拆解 + 评审打回标准 + 终审签发标准。', 2457, ['dental-director']],
      ['clinic-operations-analytics', 'clinic', '口腔门诊运营数据分析：勾稽核账、YOY/MOM、种植/正畸/基础分线。', 4624, ['head-nurse']],
      ['clinic-scheduling', 'clinic', '口腔护士排班：客流预测与手术量科学分配人力，Python 约束求解。', 5218, ['head-nurse']],
      ['clinic-training-program', 'clinic', '护士培训体系六大模块：基础/种植/正畸/院感/服务礼仪/应急。', 4911, ['head-nurse']],
      ['clinic-deck-production', 'clinic', '口腔门诊汇报 PPT 工艺：内容取自运营分析产物，审计纪律不过不交。', 2557, ['head-nurse']],
      ['clinic-infection-qc', 'clinic', '口腔门诊院感质控：四手操作核查、消毒灭菌四环节、抽查频次设计。', 2045, ['head-nurse']],
      ['dental-ops-analytics', 'clinic', '口腔运营数据分析（Excel 文档）：多表清洗核账、异常诊断、WPS 图表。', 4665, ['dental-nurse-supervisor']],
      ['dental-scheduling', 'clinic', '口腔护理智能排班：企微 Excel 读入，班次/配比/锁定/公平约束。', 5018, ['dental-nurse-supervisor']],
      ['dental-training-sop', 'clinic', '口腔护理培训 PPT 与 SOP：循证完善（WS/T 标准）+ PPT Studio 工艺。', 6432, ['dental-nurse-supervisor']],
      ['marketing-mining-compliance', 'clinic', '口腔诊所营销点挖掘（合规约束内）：满意度/转诊/召回/低峰引流。', 2571, ['head-nurse']],
      ['consumables-ledger', 'clinic', '口腔诊所耗材器械台账：ABC 分类、效期先进先出、月度成本简报。', 1926, ['head-nurse']],
    ]
    const SYNTH_SKILLS = {
      workspace: '<synthetic>', dirMissing: false, scanRoot: '.dsh/skills', totalSkillDirs: 24, totalResourceDirs: 1,
      skills: [
        ...SYNTH_SKILL_DEFS.map(([name, category, description, sizeBytes, refs], i) => ({ name, category, description, sizeBytes, mtime: `2026-12-${String(20 + (i % 8)).padStart(2, '0')}T09:${String(10 + i).padStart(2, '0')}:00+08:00`, softRefRoles: refs, softRefCount: refs.length, enabled: true })),
        { name: 'references', category: 'resource', description: '共享引用资源目录（无 SKILL.md，不参与启停）', sizeBytes: 0, mtime: '2026-12-28T09:34:00+08:00', softRefRoles: [], softRefCount: 0, enabled: true },
      ],
    }
    const SYNTH_SQUADS = {
      workspace: '<synthetic>', builtinCount: 4, fileCount: 5,
      squads: [
        { id: 'solo', source: 'builtin', file: null, steps: ['implement', 'testing', 'releasing'], roles: ['dev', 'qa', 'release'], stepHints: null, referencedModes: [{ modeId: 'it', refType: 'squads' }] },
        { id: 'dev-review', source: 'builtin', file: null, steps: ['implement', 'reviewing', 'testing', 'releasing'], roles: ['dev', 'reviewer', 'qa', 'release'], stepHints: null, referencedModes: [{ modeId: 'it', refType: 'squads' }] },
        { id: 'standard', source: 'builtin', file: null, steps: ['design+plan', 'implement', 'reviewing', 'testing', 'releasing'], roles: ['architect', 'dev', 'reviewer', 'qa', 'release'], stepHints: null, referencedModes: [{ modeId: 'it', refType: 'squads' }] },
        { id: 'fullchain', source: 'builtin', file: null, steps: ['clarifying', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'], roles: ['architect', 'pm', 'dev', 'reviewer', 'qa', 'release'], stepHints: null, referencedModes: [{ modeId: 'it', refType: 'squads' }] },
        { id: 'quickfix', source: 'file', file: 'squads/quickfix.yaml', steps: ['implement', 'testing', 'releasing'], roles: ['dev', 'dev-frontend', 'dev-backend', 'qa', 'release'], stepHints: null, referencedModes: [{ modeId: 'it', refType: 'squads' }] },
        { id: 'standard-ui', source: 'file', file: 'squads/standard-ui.yaml', steps: ['clarifying', 'prototype', 'design+plan', 'implement', 'reviewing', 'testing', 'releasing'], roles: ['pm', 'ui-designer', 'architect', 'dev', 'dev-frontend', 'dev-backend', 'reviewer', 'qa', 'release'], stepHints: null, referencedModes: [{ modeId: 'it', refType: 'squads' }] },
        { id: 'greenfield', source: 'file', file: 'squads/greenfield.yaml', steps: ['design+plan', 'implement', 'reviewing', 'testing', 'releasing'], roles: ['architect', 'dev', 'dev-frontend', 'dev-backend', 'reviewer', 'qa', 'release'], stepHints: null, referencedModes: [{ modeId: 'it', refType: 'squads' }] },
        { id: 'nurse-mgmt', source: 'file', file: 'squads/nurse-mgmt.yaml', steps: ['clarifying', 'design+plan', 'reviewing', 'releasing'], roles: ['pm', 'architect', 'reviewer', 'release'], stepHints: null, referencedModes: [{ modeId: 'nurse', refType: 'squads' }] },
        { id: 'decision', source: 'file', file: 'squads/decision.yaml', steps: ['clarifying', 'design+plan', 'reviewing', 'releasing'], roles: ['pm', 'architect', 'dev', 'reviewer', 'release'], stepHints: ['澄清议题与约束，登记待决策与假设（A-n）', '起草方案并列对抗论证：反方视角逐条驳，缝写进正文', '评审拍板：决议块落盘，微调意见闭环，超缝开 R 挂账', '归档 decisions/ADR-NNNN 并分流挂账（本载体 releasing=归档+分流，无合并/tag）'], referencedModes: [{ modeId: 'it', refType: 'squads' }] },
      ],
    }
    const SYNTH_WORKSPACES = {
      defaultWorkspace: '/Volumes/samsung-9100-pro/developer/ai/dsh-workspace',
      global: { file: '<synthetic>/.data/config.json', fileMissing: false, concurrency: 5, stale: [] },
      workspaces: [
        { path: '/Volumes/samsung-9100-pro/developer/ai/dsh-workspace', title: 'AutoWonder 平台', isDefault: true, override: null, effectiveConcurrency: 5 },
        { path: '/Volumes/samsung-9100-pro/developer/ai/clinic-mgmt', title: '口腔科管理工作区', isDefault: false, override: { concurrency: 3 }, effectiveConcurrency: 3 },
      ],
    }
    // E2 详情合成：五段锚点（契约：sections=正文 H2 锚点，五段+skills+delegationTargets）+ 全文样例。
    function adminSyntheticAgentDetail(a) {
      const sections = ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions', 'skills', 'delegationTargets'].map((anchor) => ({ anchor, title: anchor }))
      const body = [`## role`, a.description, '', `## responsibilities`, `- ${a.title}`, '', '## style', '务实、精准；汇报只说事实与证据。', '', '## guardrails', '- 契约没写的接口不猜、不私加。', '- 不改与工单无关的文件；未真实跑过的测试不得写通过。', '', '## extraInstructions', '- （合成样例正文，完整原文以后端端点 /agent?id= 返回为准）', '', '## skills', ...(a.softRefSkills || []).map((s) => `- .dsh/skills/${s}/`), '', '## delegationTargets', '- （无）'].join('\n')
      return { ...a, path: `.agents/roles/${a.id}.md`, body, sections, skillRefs: a.softRefSkills || [], delegationTargets: [], referencedModes: a.referencedModes || [] }
    }
    function adminSynthetic(path) {
      if (/\/agents(\?|$)/.test(path)) return SYNTH_AGENTS
      if (/\/skills(\?|$)/.test(path)) return SYNTH_SKILLS
      if (/\/squads(\?|$)/.test(path)) return SYNTH_SQUADS
      if (/\/workspaces(\?|$)/.test(path)) return SYNTH_WORKSPACES
      if (/\/workspace-config(\?|$)/.test(path)) {
        const ws = adminWorkspaceFromPath(path)
        const w = SYNTH_WORKSPACES.workspaces.find((x) => x.path === ws)
        if (!w) throw new Error(`ERR_WORKSPACE_MISSING: 工作区不存在：${ws}`)
        return { workspace: w.path, file: `${w.path}/autowonder.workspace.json`, fileMissing: !w.override, override: w.override } // 契约 §3.3 GET
      }
      if (/\/config\/resolved(\?|$)/.test(path)) {
        const ws = adminWorkspaceFromPath(path)
        const w = SYNTH_WORKSPACES.workspaces.find((x) => x.path === ws)
        if (!w) throw new Error(`ERR_WORKSPACE_MISSING: 工作区不存在：${ws}`)
        // 契约 §3.4（backend 0010 定稿形态）：global/override=读链块，resolved={concurrency}
        return { workspace: w.path, global: { file: SYNTH_WORKSPACES.global.file, fileMissing: false, concurrency: SYNTH_WORKSPACES.global.concurrency, stale: [] }, override: { file: `${w.path}/autowonder.workspace.json`, fileMissing: !w.override, override: w.override }, resolved: { concurrency: resolvedConcurrency(SYNTH_WORKSPACES.global.concurrency, w.override) } }
      }
      if (/\/agent(\?|$)/.test(path)) {
        const m = /[?&]id=([^&]+)/.exec(path)
        const id = m ? decodeURIComponent(m[1]) : ''
        if (!ADMIN_AGENT_ID_RE.test(id)) throw new Error(`ERR_AGENT_BAD_ID: 角色 id 不合法：${id}`)
        const a = SYNTH_AGENTS.agents.find((x) => x.id === id)
        if (!a) throw new Error(`ERR_AGENT_NOT_FOUND: 角色不存在：${id}`)
        return { agent: adminSyntheticAgentDetail(a) }
      }
      throw new Error(`ERR_ADMIN_SYNTH_NO_FIXTURE: 合成数据层无该端点夹具：${path}`)
    }
    async function adminApi(path) {
      if (ADMIN_DATA_MODE === 'synthetic') return adminSynthetic(path)
      try {
        // 不走 api()：需读 res.status 判行域 404（响应体 error='not found' 不含状态码，见 isRouteNotFound 注）。
        const res = await fetch(path.startsWith('/autowonder') ? path : `autowonder${path}`, { credentials: 'same-origin' })
        if (res.status === 404 && ADMIN_DATA_MODE === 'auto') return adminSynthetic(path) // 行域未上/关行（契约 §0：404 仅=路由不存在/行域关）
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
        return data
      } catch (e) {
        if (ADMIN_DATA_MODE === 'auto' && isRouteNotFound(e)) return adminSynthetic(path) // 兜底：异常路径携带 404 语义时仍回落；其余错误照实抛
        throw e
      }
    }

    /* ───────── WI-2027-0011 — 二期写面（契约 §3.1–3.4 消费；0004 ADMIN_DATA_MODE 式样的写侧 seam）─────────
     * backend 票（WI-2027-0010）并行改 routes.js——写面端点未合入窗口内以契约驱动 + 合成 stub 开发
     * （联调在 integrate 票）。ADMIN_WRITE_MODE：'live'=只走真实端点；'synthetic'=只走合成写 stub；
     * 'auto'=先真实，404（契约 §0：仅=路由不存在/行域关）回落合成 stub，校验类 4xx（409 冲突/
     * 400 拒写）照实抛不回落。返回 { body, via } 信封：via='synthetic' 时 UI toast 必须如实标注
     * 「合成演示未落盘」。adminSynthReset 供测试恢复夹具（stub 突变 SYNTH_* 后零串扰）。
     * 契约对账（backend WI-2027-0010 已完成，lead 变更通知三条=互引契约以变更后为准）：
     * ① §3.1 冲突流裁剪：baseMtimeMs 兼容忽略不炸（无 409）——客户端不分支 409，body 仍容忍携带；
     * ② 错误码定稿：ERR_SKELETON_INVALID（骨架拒写）/ERR_BACKUP_FAIL（备份失败即停）/ERR_YAML_INVALID（yaml 拒写）/
     *    ERR_SQUAD_BAD_ID / ERR_SQUAD_BAD_TARGET——adminWriteErrorText 逐码映射 UI 文案；
     * ③ §3.4 resolved={concurrency}——生效条=前端 override??global 本地推导（与后端语义一致）。
     * 仍有缺口（D-n，均不私加语义，转 release/后续票）：
     * ① E4 无 mtime/yaml 读面 → PUT /squad 的 baseMtimeMs 无来源（按裁剪后契约已无冲突检测，字段省略）；
     * ② E4 无 builtin 清单字段——stub 内置集硬编码 4 条（backend 真源 BUILTIN_SQUADS 同名对账）。 */
    /* WI-2027-0012 integrate 收口：backend 0010 已并入 main（/squad、/workspace-config、/config/resolved
     * 全量在 ROW_SUBS.admin），E2E+联调探针真路由全链走通 → 切 'live' 只走真实端点（0005
     * ADMIN_DATA_MODE 切 live 同式样）。合成 stub 层与 adminWriteModeApi 的 auto 回落分支退役为
     * 测试面/历史回落代码（测试经 __pure 直调 adminWriteSynthetic 不受影响）。 */
    const ADMIN_WRITE_MODE = 'live'
    const SYNTH_PRISTINE = structuredClone({ agents: SYNTH_AGENTS.agents, squads: SYNTH_SQUADS.squads, workspaces: SYNTH_WORKSPACES.workspaces })
    function adminSynthReset() {
      SYNTH_AGENTS.agents = structuredClone(SYNTH_PRISTINE.agents)
      SYNTH_SQUADS.squads = structuredClone(SYNTH_PRISTINE.squads)
      SYNTH_WORKSPACES.workspaces = structuredClone(SYNTH_PRISTINE.workspaces)
    }
    function adminWorkspaceFromPath(path) {
      const m = /[?&]workspace=([^&]+)/.exec(path)
      return m ? decodeURIComponent(m[1]) : (SYNTH_WORKSPACES.defaultWorkspace || '')
    }
    // §3.4 global 形态容错解析（backend 定稿=读链块 {file,fileMissing,concurrency,stale}；兼容数值旧形）
    function resolvedGlobalOf(payload) {
      const g = payload ? payload.global : undefined
      if (typeof g === 'number' && Number.isFinite(g)) return g
      const c = g && typeof g === 'object' ? g.concurrency : undefined
      return typeof c === 'number' && Number.isFinite(c) ? c : null
    }
    // §3.4 override 块容错解析（backend 定稿={file,fileMissing,override:{concurrency}|null}；兼容 {concurrency} 旧形）
    function payloadOverrideOf(payload) {
      const o = payload && payload.override
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null
      const inner = o.override !== undefined ? o.override : (o.concurrency !== undefined ? { concurrency: o.concurrency } : null)
      const c = inner && typeof inner === 'object' ? inner.concurrency : inner
      return typeof c === 'number' && Number.isFinite(c) ? { concurrency: c } : null
    }
    // §3.4 resolved={concurrency}（backend 定稿）——生效层由前端 override??global 本地推导（lead 变更③）
    function resolvedValueOf(payload) {
      const r = payload ? payload.resolved : undefined
      if (r && typeof r === 'object' && Number.isFinite(Number(r.concurrency))) return Number(r.concurrency)
      if (typeof r === 'number' && Number.isFinite(r)) return r // 兼容数值旧形
      const g = resolvedGlobalOf(payload)
      const ov = payloadOverrideOf(payload)
      return ov ? ov.concurrency : (Number.isFinite(g) ? g : null) // resolved 缺席 → 本地 override??global 兜底推导
    }
    // 写面错误态逐码文案（lead 变更②：ERR_SKELETON_INVALID/ERR_BACKUP_FAIL/ERR_YAML_INVALID/
    // ERR_SQUAD_BAD_ID/ERR_SQUAD_BAD_TARGET 等各给文案；未映射码回退原文）
    function adminWriteErrorText(t, e) {
      const msg = String((e && e.message) || e)
      const code = (/^(ERR_[A-Z_]+)/.exec(msg) || [])[1]
      if (!code) return msg
      const key = `admin.err.${code}`
      const mapped = t(key)
      return mapped && mapped !== key ? `${mapped}（${msg}）` : msg
    }
    /* —— 角色文件内容纯函数（骨架镜像 backend agents-write.validateAgentSkeleton：fm 键齐含 id +
     * fm.id=目标 id + 五段 H2 标题齐 + ≤5KB；前端预检镜像，服务端 ERR_SKELETON_INVALID/ERR_AGENT_BAD_BODY 仍为最终防线）—— */
    const ADMIN_FM_KEYS = ['id', 'name', 'title', 'description', 'model']
    const ADMIN_SECTION_ANCHORS = ['role', 'responsibilities', 'style', 'guardrails', 'extraInstructions']
    // E2 详情 → 角色文件全文：body 已带 frontmatter（live 原文）原样；合成夹具 body 无 fm 时按 E2 字段补建。
    function adminAgentBuildFile(detail) {
      const d = detail || {}
      const body = String(d.body || '')
      if (/^---\r?\n/.test(body)) return body
      const fm = ['---', `id: ${d.id || ''}`, `name: ${d.name || ''}`, `title: ${d.title || ''}`, `description: ${d.description || ''}`, `model: ${d.model || ''}`, `status: ${d.status || 'active'}`, `group: ${d.group || 'common'}`, '---'].join('\n')
      return `${fm}\n${body}`
    }
    // frontmatter status 翻转/插入（启停开关唯一写路径；退役=档案语义不由开关改写，目标态仅 active|disabled）
    function adminAgentWithStatus(content, nextStatus) {
      const s = String(nextStatus || '')
      if (!['active', 'disabled'].includes(s)) throw new Error(`ERR_AGENT_BAD_BODY: 角色启停目标状态非法：${s || '（空）'}（仅 active|disabled；退役档案不由开关改写）`)
      const m = /^(---\r?\n[\s\S]*?\r?\n---)(\r?\n|$)/.exec(String(content || ''))
      if (!m) throw new Error('ERR_AGENT_BAD_BODY: 角色文件缺 frontmatter（骨架保护）')
      const fm = /^status:.*$/m.test(m[1]) ? m[1].replace(/^status:.*$/m, `status: ${s}`) : `${m[1]}\nstatus: ${s}`
      return content.slice(0, m.index) + fm + content.slice(m.index + m[1].length)
    }
    // frontmatter 指定键改值（编辑表单；其余键行原样保留；值内换行折为空格防 fm 破形）
    function adminFmWithFields(fm, fields) {
      let out = String(fm || '---\n---')
      for (const [k, raw] of Object.entries(fields || {})) {
        const val = String(raw ?? '').replace(/\r?\n/g, ' ')
        const re = new RegExp(`^(${k}:)[ \\t]*.*$`, 'm')
        out = re.test(out) ? out.replace(re, (_m0, g1) => `${g1} ${val}`) : out.replace(/\n---[ \t]*$/, `\n${k}: ${val}\n---`)
      }
      return out
    }
    function adminValidateAgentContent(content, expectedId) {
      const c = String(content || '')
      const errors = []
      const bytes = new TextEncoder().encode(c).length
      if (bytes > 5120) errors.push({ code: 'size', msg: `超 5KB 上限（${(bytes / 1024).toFixed(1)}KB / 5KB）` })
      if (!c.trim()) errors.push({ code: 'body', msg: 'content 为空（PUT /agent body 需非空字符串）' })
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(c)
      if (!fm) errors.push({ code: 'frontmatter', msg: '缺 frontmatter 块' })
      else {
        const missing = ADMIN_FM_KEYS.filter((k) => !new RegExp(`^${k}:[ \\t]*\\S`, 'm').test(fm[1]))
        if (missing.length) errors.push({ code: 'frontmatter', msg: `frontmatter 缺键：${missing.join('、')}` })
        if (expectedId != null) {
          const fmid = /^id:[ \\t]*(\S+)/m.exec(fm[1])
          if (!fmid || fmid[1] !== String(expectedId)) errors.push({ code: 'frontmatter', msg: `frontmatter id=${fmid ? fmid[1] : '（缺）'} 与目标 ${expectedId} 不一致（身份漂移拒写）` })
        }
      }
      const missingSec = ADMIN_SECTION_ANCHORS.filter((a) => !new RegExp(`^## ${a}[ \\t]*$`, 'm').test(c))
      if (missingSec.length) errors.push({ code: 'sections', msg: `五段标题缺失：${missingSec.join('、')}` })
      return { ok: errors.length === 0, errors }
    }
    // 全文 → { fm, sections }（H2 切分；fm=开头 --- 块或 null；五段表单化与其余段无损重组的基础）
    function adminSplitAgentBody(content) {
      const c = String(content || '').replace(/\r\n/g, '\n')
      let rest = c
      let fm = null
      const fmM = /^---\n[\s\S]*?\n---/.exec(c)
      if (fmM) { fm = fmM[0]; rest = c.slice(fmM[0].length).replace(/^\n+/, '') }
      const sections = []
      let cur = null
      for (const line of rest.split('\n')) {
        const hm = /^## (.+)$/.exec(line)
        if (hm) { cur = { anchor: hm[1].trim(), title: hm[1].trim(), text: [] }; sections.push(cur) }
        else if (cur) cur.text.push(line)
      }
      return { fm, sections: sections.map((s) => ({ ...s, text: s.text.join('\n').replace(/^\n+/, '').replace(/\s+$/, '') })) }
    }
    function adminJoinAgentBody(split) {
      const parts = []
      if (split.fm) parts.push(split.fm)
      for (const s of split.sections || []) parts.push(`## ${s.title}\n${String(s.text || '').trim()}`)
      return parts.join('\n\n') + '\n'
    }
    // 行级 diff（'='/'+'/'-' 三色；LCS——≤5KB 文本规模可承受，超阈值退化整块替换防内存放大）
    function adminDiffLines(oldText, newText) {
      const a = String(oldText || '').replace(/\r\n/g, '\n').split('\n')
      const b = String(newText || '').replace(/\r\n/g, '\n').split('\n')
      const n = a.length, m = b.length
      const out = []
      if (n * m > 4000000) { // 降级：前缀/后缀公共行提取，中段整块替换
        let p = 0
        while (p < n && p < m && a[p] === b[p]) { out.push({ t: '=', s: a[p] }); p++ }
        let s0 = 0
        while (s0 < n - p && s0 < m - p && a[n - 1 - s0] === b[m - 1 - s0]) s0++
        for (let k = p; k < n - s0; k++) out.push({ t: '-', s: a[k] })
        for (let k = p; k < m - s0; k++) out.push({ t: '+', s: b[k] })
        for (let k = n - s0; k < n; k++) out.push({ t: '=', s: a[k] })
        return out
      }
      const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
      let i = 0, j = 0
      while (i < n && j < m) {
        if (a[i] === b[j]) { out.push({ t: '=', s: a[i] }); i++; j++ }
        else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: '-', s: a[i] }); i++ }
        else { out.push({ t: '+', s: b[j] }); j++ }
      }
      while (i < n) out.push({ t: '-', s: a[i++] })
      while (j < m) out.push({ t: '+', s: b[j++] })
      return out
    }
    // diff 紧凑：连续同段超 5 行折叠为「… n 行未变 …」（确认模态可读性）
    function adminDiffCompact(lines) {
      const out = []
      let run = []
      const flush = () => {
        if (!run.length) return
        if (run.length > 5) out.push({ t: '=', s: `… ${run.length} 行未变 …` })
        else for (const x of run) out.push(x)
        run = []
      }
      for (const x of lines) { if (x.t === '=') run.push(x); else { flush(); out.push(x) } }
      flush()
      return out
    }
    /* —— 流水线 yaml（契约缺口 D-n①：无 yaml 读端点——E4 steps/roles 重建草稿，UI 显著警示非原文）—— */
    function adminSquadYamlDraft(squad) {
      const s = squad || {}
      const lines = ['# 前端重构草稿（E4 steps/roles 重建——契约暂无 yaml 读端点，可能缺未透出键；保存 = 整文件覆盖，请核对全文）', 'steps:']
      for (const st of s.steps || []) lines.push(`  - ${st}`)
      lines.push('roles:')
      for (const r of s.roles || []) lines.push(`  - ${r}`)
      if (Array.isArray(s.stepHints) && s.stepHints.length) {
        lines.push('stepHints:')
        for (const hint of s.stepHints) lines.push(`  - ${JSON.stringify(hint)}`)
      }
      return lines.join('\n') + '\n'
    }
    function adminSquadPreflight(content) {
      const c = String(content || '')
      const errors = []
      if (new TextEncoder().encode(c).length > 5120) errors.push({ code: 'size', msg: '超 5KB 上限' })
      if (!/^steps:[ \t]*(?:#.*)?$/m.test(c)) errors.push({ code: 'steps', msg: '缺 steps: 键' })
      if (!/^roles:[ \t]*(?:#.*)?$/m.test(c)) errors.push({ code: 'roles', msg: '缺 roles: 键' })
      return { ok: errors.length === 0, errors }
    }
    function adminParseYamlListBlock(content, key) {
      const km = new RegExp(`^${key}:[ \\t]*(?:#.*)?$`, 'm').exec(String(content || ''))
      if (!km) return null
      const out = []
      for (const line of String(content).slice(km.index + km[0].length).split('\n')) {
        if (!line.trim()) { if (out.length) break; continue }
        const li = /^ {2}- (.+)$/.exec(line)
        if (!li) break
        out.push(li[1].replace(/^"([\s\S]*)"$/, '$1'))
      }
      return out
    }
    /* —— 合成写 stub（镜像 backend 0010 语义：备份先行/骨架校验/冲突检测/结构校验；突变 SYNTH_* 可被 adminSynthReset 复位）—— */
    /* 合成写 stub（镜像 backend agents-write/squads-write/workspace-config 定稿语义：校验拒写在前→
     * 备份先行→原子写→生效提示；无 409 冲突流——baseMtimeMs 兼容忽略；突变 SYNTH_* 可被 adminSynthReset 复位） */
    const SYNTH_BUILTIN_SQUADS = ['solo', 'dev-review', 'standard', 'fullchain'] // 同名对账 backend BUILTIN_SQUADS（E4 无 builtin 清单字段，D-n②）
    function adminSyntheticPutAgent(path, body) {
      const m = /[?&]id=([^&]+)/.exec(path)
      const id = m ? decodeURIComponent(m[1]) : ''
      if (!id) throw new Error('ERR_BAD_PARAMS: id required')
      if (!ADMIN_AGENT_ID_RE.test(id)) throw new Error(`ERR_AGENT_BAD_ID: 角色 id 不合法：${id}`)
      const a = SYNTH_AGENTS.agents.find((x) => x.id === id)
      if (!a) throw new Error(`ERR_AGENT_NOT_FOUND: 角色不存在：${id}（GET /agents 看清单）`)
      const content = body ? body.content : undefined
      if (typeof content !== 'string' || !content.trim()) throw new Error('ERR_AGENT_BAD_BODY: content required（PUT /agent body 需非空字符串 content）')
      if (new TextEncoder().encode(content).length > 5120) throw new Error(`ERR_AGENT_BAD_BODY: 角色文件超 5KB 红线（契约 §0 overLimit 口径）`)
      const v = adminValidateAgentContent(content, id) // 骨架镜像：fm 键齐含 id + fm.id=目标 id + 五段标题齐
      const skel = v.errors.filter((e) => e.code === 'frontmatter' || e.code === 'sections')
      if (skel.length) throw new Error(`ERR_SKELETON_INVALID: ${skel.map((e) => e.msg).join('；')}`)
      const sm = /^status:[ \t]*([a-z]+)/m.exec(content)
      if (sm && ['active', 'retired', 'disabled'].includes(sm[1])) a.status = sm[1]
      return { ok: true, id, path: a.path || `.agents/roles/${a.id}.md`, backupPath: `${a.path || `.agents/roles/${a.id}.md`}.bak`, effectiveAfterRestart: true }
    }
    function adminSyntheticPutSquad(path, body) {
      const m = /[?&]id=([^&]+)/.exec(path)
      const id = m ? decodeURIComponent(m[1]) : ''
      if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`ERR_SQUAD_BAD_ID: 流水线 id 不合法：${id}（应为 ^[a-z][a-z0-9-]*$，loadSquads 同口径）`)
      const content = body ? body.content : undefined
      if (typeof content !== 'string' || !content.trim()) throw new Error('ERR_BAD_PARAMS: content required（PUT /squad body 需非空字符串 content）')
      if (SYNTH_BUILTIN_SQUADS.includes(id)) throw new Error(`ERR_SQUAD_BUILTIN_READONLY: 内置流水线真源只读：${id}（PUT /squad 仅 file 源可编辑，契约 §3.2）`)
      // yaml 校验（镜像 squads-write：steps 非空字符串数组；roles/stepHints 可选字符串数组）
      const steps = adminParseYamlListBlock(content, 'steps')
      const roles = adminParseYamlListBlock(content, 'roles')
      const hints = adminParseYamlListBlock(content, 'stepHints')
      if (!Array.isArray(steps) || steps.length === 0 || !steps.every((x) => typeof x === 'string' && x.trim())) throw new Error('ERR_YAML_INVALID: steps 必须是非空字符串数组（loadSquads 读侧同语义）')
      if (roles !== null && !roles.every((x) => typeof x === 'string')) throw new Error('ERR_YAML_INVALID: roles 必须是字符串数组（可选，缺省不写）')
      if (hints !== null && !hints.every((x) => typeof x === 'string')) throw new Error('ERR_YAML_INVALID: stepHints 必须是字符串数组（可选，缺省不写）')
      const sq = SYNTH_SQUADS.squads.find((x) => x.id === id)
      if (!sq) {
        // backend：新建允许（id 非 builtin 且无同名文件）——stub 追加合成条目
        SYNTH_SQUADS.squads.push({ id, source: 'file', file: `squads/${id}.yaml`, steps, roles: roles || [], stepHints: hints, referencedModes: [] })
        return { ok: true, id, file: `squads/${id}.yaml`, backupPath: null, effectiveAfterRestart: true }
      }
      sq.steps = steps
      sq.roles = roles || sq.roles
      if (hints !== null) sq.stepHints = hints
      return { ok: true, id, file: sq.file || `squads/${id}.yaml`, backupPath: `${sq.file || `squads/${id}.yaml`}.bak`, effectiveAfterRestart: true }
    }
    function adminSyntheticPutWorkspaceConfig(path, body) {
      const ws = adminWorkspaceFromPath(path)
      const w = SYNTH_WORKSPACES.workspaces.find((x) => x.path === ws)
      if (!w) throw new Error(`ERR_WORKSPACE_MISSING: 工作区不存在：${ws}`)
      const c = body ? body.concurrency : undefined
      if (c === undefined) throw new Error('ERR_BAD_PARAMS: concurrency required')
      if (!Number.isInteger(c) || c < 1 || c > 99) throw new Error(`ERR_CONFIG_BAD_CONCURRENCY: 并发覆盖值须为 1..99 整数（收到 ${JSON.stringify(c)}）`)
      w.override = { concurrency: c }
      w.effectiveConcurrency = c
      return { ok: true, effectiveAfterRestart: false } // 配置类即时生效（契约 §3 尾注，backend 同）
    }
    function adminWriteSynthetic(path, body) {
      if (/\/agent\?/.test(path)) return adminSyntheticPutAgent(path, body)
      if (/\/squad\?/.test(path)) return adminSyntheticPutSquad(path, body)
      if (/\/workspace-config(\?|$)/.test(path)) return adminSyntheticPutWorkspaceConfig(path, body)
      throw new Error(`ERR_ADMIN_SYNTH_NO_FIXTURE: 合成写面无该端点 stub：${path}`)
    }
    /* 写面调用层唯一入口：{ body, via } 信封（via='synthetic' → UI 必须如实标注未落盘） */
    async function adminWriteModeApi(path, opts = {}) {
      const method = opts.method || 'GET'
      const synth = () => ({ body: method === 'GET' ? adminSynthetic(path) : adminWriteSynthetic(path, opts.body), via: 'synthetic' })
      if (ADMIN_WRITE_MODE === 'synthetic') return synth()
      try {
        const init = { method, credentials: 'same-origin' }
        if (opts.body != null) { init.headers = { 'content-type': 'application/json' }; init.body = JSON.stringify(opts.body) }
        const res = await fetch(path.startsWith('/autowonder') ? path : `autowonder${path}`, init)
        if (res.status === 404 && ADMIN_WRITE_MODE === 'auto') return synth() // 契约 §0：404 仅=路由不存在/行域关（backend 票合入前窗口）
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
        return { body: data, via: 'live' }
      } catch (e) {
        if (ADMIN_WRITE_MODE === 'auto' && isRouteNotFound(e)) return synth() // 兜底：异常路径携带 404 语义仍回落；其余照实抛
        throw e
      }
    }
    // 写面保存 toast 文案（备份路径 + 生效节奏 + 合成演示如实注记）
    function adminWriteSavedText(t, result) {
      const body = (result && result.body) || {}
      const via = result && result.via
      const restart = body.effectiveAfterRestart === false ? t('admin.write.effectiveNow') : t('admin.write.effectiveRestart')
      const backup = body.backupPath ? ` · ${t('admin.write.backup')}: ${body.backupPath}` : ''
      const core = `${t('admin.write.saved')}${backup}`
      return via === 'synthetic' ? `${core}（${t('admin.write.syntheticNote')}）· ${restart}` : `${core} · ${restart}`
    }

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

    /* ═══════════ WI-2027-0004 — admin 三页组件（IA/视觉=prototype-hifi 基准；挂载回落 A-2 并入工单配置页签条） ═══════════
     * 加载编排沿 0100 纪律：loadWithRecovery 三语义 + useLoadRetry 2s + registerPanelLoader
     * （挂载/SSE/5s 兜底）；数据经 adminApi（404 回落合成）。五态由真实数据驱动
     * （adminViewState）：默认/加载骨架/空态引导（dirMissing 非错误）/错误重试/极限
     * （overLimit 红标 + 空字段「—」+ 超长截断）。技能开关 = 确认模态 → 确认回弹不落盘
     * （AC-6 一期口径，PRD §9 A-5）；编辑/新增 = 分级引导 toast 不出表单（AC-7）。 */
    function AdminBanner({ tr }) {
      return h('div', { className: 'aw-banner', role: 'note' }, h('span', { className: 'em' }, 'ℹ'), h('span', null, tr('admin.banner.effect')))
    }

    function AgentsAdminPanel({ workspace, tr, toast }) {
      const t = tr
      const [agents, setAgents] = useState(null) // E1
      const [aErr, setAErr] = useState(null)
      const [skills, setSkills] = useState(null) // E3
      const [sErr, setSErr] = useState(null)
      const [q, setQ] = useState('')
      const [group, setGroup] = useState('all')
      const [agentId, setAgentId] = useState(null) // E2 抽屉
      const [skillName, setSkillName] = useState(null) // 技能抽屉
      const [confirmSkill, setConfirmSkill] = useState(null) // AC-6 确认模态
      const loadAgents = useCallback(() => {
        if (!workspace) { setAErr(null); setAgents(null); return Promise.resolve() }
        return loadWithRecovery(() => adminApi(`/autowonder/agents?workspace=${encodeURIComponent(workspace)}`), { setErr: setAErr, setData: setAgents })
      }, [workspace])
      const loadSkills = useCallback(() => {
        if (!workspace) { setSErr(null); setSkills(null); return Promise.resolve() }
        return loadWithRecovery(() => adminApi(`/autowonder/skills?workspace=${encodeURIComponent(workspace)}`), { setErr: setSErr, setData: setSkills })
      }, [workspace])
      useLoadRetry(aErr, loadAgents)
      useLoadRetry(sErr, loadSkills)
      useEffect(() => registerPanelLoader(loadAgents), [loadAgents])
      useEffect(() => registerPanelLoader(loadSkills), [loadSkills])
      useEffect(() => { loadAgents(); loadSkills() }, [loadAgents, loadSkills])

      const view = !workspace ? 'waiting' : adminViewState(agents, aErr, !!agents && (agents.dirMissing || !agents.total))
      // E3 无 total 字段（契约：totalSkillDirs/totalResourceDirs）——空态按 skills 数组判，勿用 .total
      const skView = !workspace ? 'waiting' : adminViewState(skills, sErr, !!skills && (skills.dirMissing || !(Array.isArray(skills.skills) && skills.skills.length > 0)))
      const counts = adminCounts(agents, skills)
      const view3 = adminAgentsView(agents ? agents.agents : [], q, group)
      const groupTotals = {}
      for (const a of (agents && Array.isArray(agents.agents) ? agents.agents : [])) groupTotals[a.group] = (groupTotals[a.group] || 0) + 1
      const groupStatusTag = (key) => {
        const list = (agents && Array.isArray(agents.agents) ? agents.agents : []).filter((a) => a.group === key)
        const parts = ['active', 'retired', 'disabled'].map((st) => { const n = list.filter((a) => adminStatusCls(a.status) === ADMIN_STATUS_CLS[st]).length; return n > 0 ? `${t('admin.status.' + st)} ${n}` : null }).filter(Boolean)
        return parts.join(' · ') || '—'
      }
      const roleCard = (a) => {
        const st = adminStatusCls(a.status)
        const sm = adminSizeMeta(a.sizeBytes)
        return h('div', { key: a.id, className: 'aw-card role', role: 'button', tabIndex: 0, onClick: () => setAgentId(a.id), onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setAgentId(a.id) } } },
          h('div', { className: 'aw-card-top' },
            h('span', { className: `aw-avatar ${ADMIN_GROUP_CLS[a.group] || 'cm'}${st === 'run' ? '' : ' ret'}`, 'aria-hidden': true }, adminAvatarChar(a.name || a.id)),
            h('div', { className: 'hd-main' }, h('code', { className: 'aw-id', title: a.id }, a.id), h('p', { className: 'aw-title-line', title: a.name }, a.name || a.id)),
            h('span', { className: 'aw-pill ' + st }, h('i'), t('admin.status.' + (a.status || 'active')))),
          h('p', { className: 'aw-desc' + (a.overLimit ? ' clamp2' : ''), title: a.title }, a.title || '—'),
          h('div', { className: 'aw-tags' },
            // 卡片标签按 modeId 去重（多 binding 只显一次；完整 binding 明细在详情抽屉）
            [...new Set((a.referencedModes || []).map((m) => m.modeId))].map((modeId, i) => h('span', { key: `m${i}`, className: 'aw-tag acc', title: (a.referencedModes || []).filter((m) => m.modeId === modeId).map((m) => m.binding ? `${modeId} · roleBindings.${m.binding}` : modeId).join('、') }, modeId)),
            (a.squadRefs || []).length > 0 && h('span', { className: 'aw-tag', title: (a.squadRefs || []).join('、') }, t('admin.tag.squadRefs')),
            h('span', { className: 'aw-tag' + (sm.over ? ' err' : sm.cls === 'w' ? ' warn' : '') }, sm.kb),
            a.overLimit && h('span', { className: 'aw-tag err' }, t('admin.tag.overLimit'))),
          h('div', { className: 'aw-meter ' + sm.cls, title: `${sm.kb} / 5KB` }, h('i', { style: { width: `${sm.pct}%` } })))
      }
      const refsOf = (s) => (Number.isFinite(s && s.softRefCount) ? s.softRefCount : ((s && s.softRefRoles) || []).length)
      const skillChip = (s) => {
        if (s.category === 'resource') return h('span', { key: s.name, className: 'aw-chip', title: t('admin.chip.resourceTitle') }, h('span', { className: 'nm' }, s.name))
        return h('span', { key: s.name, className: 'aw-chip skl' + (s.enabled === false ? ' off' : ''), role: 'button', tabIndex: 0, title: t('admin.chip.refsTitle').replace('{n}', String(refsOf(s))), onClick: () => setSkillName(s.name), onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSkillName(s.name) } } },
          h('span', { className: 'nm' }, s.name),
          h('b', null, String(refsOf(s))),
          h('i', { className: 'aw-sw' + (s.enabled === false ? '' : ' on'), role: 'switch', 'aria-checked': String(s.enabled !== false), 'aria-label': t('admin.chip.switchLabel').replace('{n}', s.name), tabIndex: 0, onClick: (e) => { e.stopPropagation(); setConfirmSkill(s) }, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setConfirmSkill(s) } } }),
          s.enabled === false && h('span', { className: 'aw-tag err' }, t('admin.status.disabled')))
      }
      const skN = skills ? (Number.isFinite(skills.totalSkillDirs) ? skills.totalSkillDirs : counts.pkgs) : counts.pkgs
      const skM = skills ? (Number.isFinite(skills.totalResourceDirs) ? skills.totalResourceDirs : counts.res) : counts.res
      const skillsSection = () => h(React.Fragment, null,
        h('div', { className: 'aw-group' },
          t('admin.skills.title'),
          h('code', null, t('admin.skills.sub').replace('{n}', String(skN)).replace('{m}', String(skM))),
          h('span', { className: 'aw-rule' }),
          h('button', { type: 'button', className: 'aw-btn sm', onClick: () => toast(t('admin.skill.addGuide')) }, t('admin.skills.add'))),
        h('div', { className: 'aw-banner', style: { marginBottom: 12 } }, h('span', { className: 'em' }, 'ⓘ'), h('span', null, t('admin.skills.threelayer'))),
        skView === 'waiting' ? null
          : skView === 'loading' ? h('div', { className: 'aw-skl', style: { height: 52 } })
          : skView === 'error' ? h('div', { className: 'aw-errline' }, h('span', { className: 'em' }, '✕'), h('span', null, sErr), h('span', { className: 'aw-sp' }), h('button', { type: 'button', className: 'aw-btn sm', onClick: loadSkills }, t('page.retry')))
          : skView === 'empty' ? h('div', { className: 'aw-hint' }, t('admin.empty.skills'))
          : h(React.Fragment, null,
            h('div', { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
              adminSkillsByCategory(skills.skills).map((g) => h('div', { key: g.cat },
                h('div', { className: 'aw-group', style: { margin: '0 0 7px' } }, t('admin.cat.' + g.cat), h('code', null, t('admin.catSub.' + g.cat).replace('{n}', String(g.items.length)))),
                h('div', { className: 'aw-chips' }, g.items.map(skillChip))))),
            h('p', { className: 'aw-warn-note' }, t('admin.skills.note'))))
      let body
      if (view === 'waiting') body = h('div', { className: 'aw-empty' }, h('div', { className: 's' }, t('admin.waiting')))
      else if (view === 'loading') body = h('div', { className: 'aw-grid' }, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => h('div', { key: i, className: 'aw-skl', style: { height: 118 } })))
      else if (view === 'error') body = h('div', { className: 'aw-state-error' },
        h('div', { className: 't' }, t('page.error')), h('div', { className: 's' }, aErr),
        h('button', { type: 'button', className: 'aw-btn', onClick: loadAgents }, t('page.retry')))
      else if (view === 'empty') body = h('div', { className: 'aw-empty' },
        h('div', { className: 'ring', 'aria-hidden': true }),
        h('div', { className: 'big' }, t('admin.empty.agents.big')),
        h('div', { className: 's' }, t('admin.empty.agents.sub')),
        h('button', { type: 'button', className: 'aw-btn primary', onClick: loadAgents }, t('admin.empty.rescan')))
      else body = h(React.Fragment, null,
        view3.groups.map((g) => h('div', { key: g.key },
          h('div', { className: 'aw-group' },
            h('span', { className: 'aw-gdot ' + (ADMIN_GROUP_CLS[g.key] || 'cm') }),
            t('admin.group.' + g.key),
            h('code', null, t('admin.groupSub.' + g.key).replace('{n}', String(groupTotals[g.key] || g.agents.length))),
            h('span', { className: 'aw-rule' }),
            h('span', { className: 'aw-tag' }, groupStatusTag(g.key))),
          h('div', { className: 'aw-grid' }, g.agents.map(roleCard)))),
        skillsSection())
      const banner = (aErr && agents) || (sErr && skills) ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${aErr && agents ? aErr : sErr}`) : null
      const kpis = agents && !agents.dirMissing && agents.total > 0 ? h('div', { className: 'aw-kpis' }, [
        h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.active')), h('div', { className: 'aw-kpi-value' }, String(counts.active)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.activeSub').replace('{n}', String(counts.roles)))),
        h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.off')), h('div', { className: 'aw-kpi-value' }, String(counts.off)), h('div', { className: 'aw-kpi-sub' }, counts.off > 0 ? t('admin.kpi.offSub').replace('{n}', (agents.agents || []).filter((a) => adminStatusCls(a.status) !== 'run').map((a) => a.id).join(' · ')) : '—')),
        h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.skills')), h('div', { className: 'aw-kpi-value' }, `${counts.pkgs} `, h('small', null, `+${counts.res}`)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.skillsSub').replace('{n}', String(counts.res)))),
        h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.modes')), h('div', { className: 'aw-kpi-value' }, String(counts.modes.length)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.modesSub').replace('{n}', counts.modes.join('、') || '—'))),
      ]) : null
      return h('div', { className: 'aw-admin' },
        h('style', null, ADMIN_STYLES),
        h(AdminBanner, { tr: t }),
        h('div', { className: 'aw-toolbar' },
          h('span', { className: 'aw-title-sm' }, t('admin.agents.title')),
          h('input', { className: 'aw-input', type: 'search', placeholder: t('admin.agents.search'), 'aria-label': t('admin.agents.search'), value: q, onChange: (e) => setQ(e.target.value) }),
          h('select', { className: 'aw-select', value: group, 'aria-label': t('admin.agents.groupAll'), onChange: (e) => setGroup(e.target.value) },
            h('option', { value: 'all' }, t('admin.agents.groupAll')),
            h('option', { value: 'it' }, t('admin.group.it')),
            h('option', { value: 'dental' }, t('admin.group.dental')),
            h('option', { value: 'common' }, t('admin.group.common'))),
          h('span', { className: 'aw-count' }, t('admin.count').replace('{a}', String(view3.shown)).replace('{b}', String(view3.total)))),
        kpis,
        banner,
        body,
        agentId != null && h(AdminAgentDrawer, { id: agentId, tr: t, toast, onClose: () => setAgentId(null) }),
        skillName != null && h(AdminSkillDrawer, { name: skillName, skills, tr: t, toast, onClose: () => setSkillName(null), onToggle: (s) => setConfirmSkill(s) }),
        confirmSkill && h(AdminConfirmModal, { skill: confirmSkill, tr: t, onCancel: () => setConfirmSkill(null), onConfirm: () => { setConfirmSkill(null); toast(t('admin.skill.switchPending')) } }))
    }

    /* 角色详情抽屉（E2：frontmatter / 五段锚点+全文 / 软引用 / delegationTargets / 被引用模式）
     * WI-2027-0011 接真①②：启停开关（active⇄disabled，PUT /agent §3.1——全局影响确认模态+需重启 toast+
     * 错误态）+ 编辑按钮激活（AdminAgentEditModal 五段表单）。retired=档案语义开关锁死（admin.toggle.retiredHint）；
     * 技能启停开关维持一期占位回弹（契约 §3.5 待 Q-2 勿消费，本票不做清单保留）。 */
    function AdminAgentDrawer({ id, tr, toast, onClose }) {
      const t = tr
      const [d, setD] = useState(null)
      const [err, setErr] = useState(null)
      const [confirmToggle, setConfirmToggle] = useState(null) // { nextStatus }——接真① 确认流
      const [toggling, setToggling] = useState(false)
      const [editing, setEditing] = useState(false) // 接真② 编辑表单
      const load = useCallback(() => loadWithRecovery(() => adminApi(`/autowonder/agent?id=${encodeURIComponent(id)}`), { setErr, setData: setD }), [id])
      useLoadRetry(err, load)
      useEffect(() => { setD(null); setErr(null); load() }, [load])
      useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [onClose])
      useEffect(() => { document.querySelector('.aw-badge-head .aw-btn')?.focus() }, [])
      const agent = d ? d.agent : null
      const st = adminStatusCls(agent ? agent.status : 'active')
      const sm = adminSizeMeta(agent ? agent.sizeBytes : NaN)
      const toggleable = !!agent && ['active', 'disabled'].includes(agent.status || 'active') // retired 锁死
      const doToggle = async () => {
        if (!confirmToggle || toggling) return
        setToggling(true)
        try {
          const file = adminAgentWithStatus(adminAgentBuildFile(agent), confirmToggle.nextStatus)
          const r = await adminWriteModeApi(`/autowonder/agent?id=${encodeURIComponent(id)}`, { method: 'PUT', body: { content: file, baseMtimeMs: Date.parse(agent.mtime) } }) // baseMtimeMs 兼容忽略（backend 0010 冲突流裁剪）
          toast(adminWriteSavedText(t, r))
          setConfirmToggle(null); load() // 重载详情：写→读回（合成 stub 落夹具 / live 落盘），状态实时反映
        } catch (e) {
          toast(adminWriteErrorText(t, e)) // 校验拒写/备份失败/网络错——逐码文案（lead 变更②）
          setConfirmToggle(null)
        } finally { setToggling(false) }
      }
      const sec = (title, ...kids) => h('div', { className: 'aw-sec' }, h('h4', null, title), ...kids)
      const chips = (list) => h('div', { className: 'aw-chips' }, (list || []).length === 0 ? h('span', { className: 'aw-chip' }, t('admin.none')) : (list || []).map((x, i) => h('span', { key: `${x}:${i}`, className: 'aw-chip' }, x)))
      const modesChips = ((agent && agent.referencedModes) || []).map((m, i) => h('span', { key: `md${i}`, className: 'aw-chip', style: { color: 'var(--accent)', borderColor: 'var(--accent-32)' } }, m.binding ? `${m.modeId} · roleBindings.${m.binding}` : m.modeId))
      const nextStatus = agent && (agent.status || 'active') === 'disabled' ? 'active' : 'disabled'
      const toggleSec = agent ? sec(t('admin.toggle.title'),
        h('div', { className: 'aw-togglerow' },
          h('span', null, t('admin.skill.state')),
          h('span', { className: 'aw-sp', style: { flex: 1 } }),
          h('span', { className: 'aw-pill ' + st }, h('i'), t('admin.status.' + (agent.status || 'active'))),
          h('i', { className: 'aw-sw lg' + (st === 'off' ? '' : ' on'), role: 'switch', 'aria-checked': String(st !== 'off'), 'aria-label': `${t('admin.toggle.title')} ${id}`, title: toggleable ? undefined : t('admin.toggle.retiredHint'), tabIndex: 0, onClick: () => { if (toggleable && !toggling) setConfirmToggle({ nextStatus }) }, onKeyDown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && toggleable && !toggling) { e.preventDefault(); setConfirmToggle({ nextStatus }) } } })),
        h('p', { className: 'aw-warn-note' }, t('admin.toggle.hint'))) : null
      let body
      if (err && !d) body = h('div', { className: 'aw-state-error' }, h('div', { className: 't' }, t('page.error')), h('div', { className: 's' }, err), h('button', { type: 'button', className: 'aw-btn', onClick: load }, t('page.retry')))
      else if (!d) body = h('div', { className: 'aw-empty' }, t('admin.agent.loading'))
      else body = h(React.Fragment, null,
        toggleSec,
        sec('frontmatter', h('dl', { className: 'aw-kv' },
          h('dt', null, 'name'), h('dd', null, agent.name || '—'),
          h('dt', null, 'title'), h('dd', null, agent.title || '—'),
          h('dt', null, 'description'), h('dd', null, agent.description || '—'),
          h('dt', null, 'model'), h('dd', null, agent.model || '—'),
          h('dt', null, t('admin.agent.fm.path')), h('dd', null, agent.path || '—'),
          h('dt', null, t('admin.agent.fm.size')), h('dd', null, t('admin.agent.fm.sizeVal').replace('{n}', sm.kb)),
          h('dt', null, t('admin.agent.fm.mtime')), h('dd', null, agent.mtime || '—'))),
        sec(t('admin.agent.sections'),
          h('div', { className: 'aw-anchors' }, (agent.sections || []).map((s, i) => h('span', { key: `${s.anchor}:${i}`, className: 'aw-anchor', title: s.title || s.anchor }, s.anchor))),
          h('div', { className: 'aw-md', style: { marginTop: 10 } }, renderMarkdown(agent.body))),
        sec(t('admin.agent.skillRefs'), chips(agent.skillRefs), h('p', { className: 'aw-warn-note' }, t('admin.agent.skillRefsNote'))),
        sec(t('admin.agent.delegation'), chips(agent.delegationTargets)),
        sec(t('admin.agent.modes'), h('div', { className: 'aw-chips' }, modesChips.length === 0 ? h('span', { className: 'aw-chip' }, t('admin.none')) : modesChips)))
      const staleBanner = err && d ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${err}`) : null
      return h(React.Fragment, null,
        h('div', { className: 'aw-backdrop', onClick: onClose }),
        h('div', { className: 'aw-badge', role: 'dialog', 'aria-modal': true, 'aria-label': t('admin.agent.drawerLabel') },
          h('div', { className: 'aw-badge-head' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 } },
              h('span', { className: `aw-avatar ${ADMIN_GROUP_CLS[agent ? agent.group : 'common'] || 'cm'}${st === 'run' ? '' : ' ret'}`, 'aria-hidden': true }, adminAvatarChar(agent ? (agent.name || agent.id) : id)),
              h('div', { style: { minWidth: 0 } },
                h('code', { className: 'aw-id', style: { fontSize: 13 } }, id),
                h('div', { style: { fontWeight: 600, overflowWrap: 'anywhere' } }, agent ? (agent.name || '—') : '…')),
              h('span', { className: 'aw-pill ' + st }, h('i'), t('admin.status.' + (agent ? (agent.status || 'active') : 'active')))),
            h('div', { style: { display: 'flex', gap: 8, flex: 'none' } },
              h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, t('detail.close')))),
          h('div', { className: 'aw-badge-body' }, staleBanner, body),
          h('div', { className: 'aw-badge-foot' },
            h('button', { type: 'button', className: 'aw-btn', onClick: () => toast(t('admin.agent.viewSourceToast')) }, t('admin.agent.viewSource')),
            h('button', { type: 'button', className: 'aw-btn aw-edit-open', disabled: !agent || !!err, title: t('admin.agent.editHint'), onClick: () => setEditing(true) }, t('admin.agent.edit')))),
        editing && agent && h(AdminAgentEditModal, { agent, tr: t, toast, onClose: () => setEditing(false), onSaved: load }),
        confirmToggle && agent && h(AdminWriteConfirmModal, {
          title: nextStatus === 'disabled' ? t('admin.modal.agentOff') : t('admin.modal.agentOn'),
          hint: t('admin.modal.writeHint'), confirmLabel: nextStatus === 'disabled' ? t('admin.modal.confirm') : t('admin.edit.saveShort'), busy: toggling, tr: t,
          onCancel: () => { if (!toggling) setConfirmToggle(null) },
          onConfirm: doToggle,
        }, h(React.Fragment, null,
          h('div', null, (nextStatus === 'disabled' ? t('admin.modal.agentOffBody') : t('admin.modal.agentOnBody')).replace('{n}', id)),
          h('div', null, `${t('admin.write.effectiveRestart')}`))))
    }

    /* 技能详情抽屉（E3：frontmatter / 注入机制 / 软引用 / 启停占位行） */
    function AdminSkillDrawer({ name, skills, tr, toast, onClose, onToggle }) {
      const t = tr
      useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [onClose])
      const s = (Array.isArray(skills && skills.skills) ? skills.skills : []).find((x) => x && x.name === name)
      const refs = Number.isFinite(s && s.softRefCount) ? s.softRefCount : ((s && s.softRefRoles) || []).length
      const sec = (title, ...kids) => h('div', { className: 'aw-sec' }, h('h4', null, title), ...kids)
      const body = !s ? h('div', { className: 'aw-empty' }, t('admin.agent.loading')) : h(React.Fragment, null,
        sec('SKILL.md（frontmatter）', h('dl', { className: 'aw-kv' },
          h('dt', null, 'name'), h('dd', null, s.name),
          h('dt', null, 'description'), h('dd', null, s.description || '—'),
          h('dt', null, t('admin.agent.fm.path')), h('dd', null, `${(skills && skills.scanRoot) || '.dsh/skills'}/${s.name}/SKILL.md`),
          h('dt', null, t('admin.agent.fm.size')), h('dd', null, adminSizeMeta(s.sizeBytes).kb),
          h('dt', null, t('admin.agent.fm.mtime')), h('dd', null, s.mtime || '—'))),
        sec(t('admin.skill.inject'), h('div', { className: 'aw-banner', style: { margin: 0 } }, h('span', { className: 'em' }, 'ⓘ'), h('span', null, t('admin.skill.injectBody')))),
        sec(t('admin.agent.skillRefs'), h('div', { className: 'aw-chips' }, ((s.softRefRoles) || []).length === 0 ? h('span', { className: 'aw-chip' }, t('admin.none')) : (s.softRefRoles || []).map((r) => h('span', { key: r, className: 'aw-chip' }, r))), h('p', { className: 'aw-warn-note' }, `${t('admin.chip.refsTitle').replace('{n}', String(refs))} · ${t('admin.agent.skillRefsNote')}`)),
        sec(t('admin.skill.toggle'),
          h('div', { className: 'aw-wsrow' },
            h('span', null, t('admin.skill.state')),
            h('span', { className: 'aw-sp' }),
            h('span', { className: 'aw-pill ' + (s.enabled === false ? 'off' : 'run') }, h('i'), t('admin.skill.stateOn')),
            h('i', { className: 'aw-sw lg' + (s.enabled === false ? '' : ' on'), role: 'switch', 'aria-checked': String(s.enabled !== false), 'aria-label': t('admin.chip.switchLabel').replace('{n}', s.name), tabIndex: 0, onClick: () => onToggle(s), onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(s) } } })),
          h('p', { className: 'aw-warn-note' }, t('admin.modal.pending'))))
      return h(React.Fragment, null,
        h('div', { className: 'aw-backdrop', onClick: onClose }),
        h('div', { className: 'aw-badge', role: 'dialog', 'aria-modal': true, 'aria-label': t('admin.skill.drawerLabel') },
          h('div', { className: 'aw-badge-head' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 } },
              h('span', { className: 'aw-avatar it', 'aria-hidden': true }, t('admin.skill.avatarChar')),
              h('div', { style: { minWidth: 0 } },
                h('code', { className: 'aw-id', style: { fontSize: 13 } }, name),
                h('div', { style: { fontWeight: 600, overflowWrap: 'anywhere' } }, t('admin.skills.title'))),
              h('span', { className: 'aw-pill ' + (s && s.enabled === false ? 'off' : 'run') }, h('i'), s && s.enabled === false ? t('admin.status.disabled') : t('admin.skill.stateOn'))),
            h('div', { style: { display: 'flex', gap: 8, flex: 'none' } },
              h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, t('detail.close')))),
          h('div', { className: 'aw-badge-body' }, body),
          h('div', { className: 'aw-badge-foot' },
            h('button', { type: 'button', className: 'aw-btn', onClick: () => toast(t('admin.skill.viewToast')) }, t('admin.agent.viewSource')),
            h('button', { type: 'button', className: 'aw-btn', onClick: () => toast(t('admin.skill.editToast')) }, t('admin.skill.editToast')))))
    }

    /* AC-6 一期口径：确认流存在；确认动作=占位回弹不落盘（开关状态不变，toast 如实说明）。 */
    function AdminConfirmModal({ skill, tr, onCancel, onConfirm }) {
      const t = tr
      const refs = Number.isFinite(skill && skill.softRefCount) ? skill.softRefCount : ((skill && skill.softRefRoles) || []).length
      return h('div', { className: 'aw-modal', onClick: (e) => { if (e.target === e.currentTarget) onCancel() } },
        h('div', { className: 'aw-modal-box', role: 'dialog', 'aria-modal': true, style: { borderColor: 'var(--err-35)' } },
          h('h3', { style: { display: 'flex', alignItems: 'center', gap: 10, margin: 0 } }, h('span', { className: 'aw-modal-ic', 'aria-hidden': true }, '⚠'), t('admin.modal.title')),
          h('div', { className: 'aw-md' }, t('admin.modal.body').replace('{n}', (skill && skill.name) || '—').replace('{m}', String(refs))),
          h('div', { className: 'aw-hint' }, t('admin.modal.pending')),
          h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
            h('button', { type: 'button', className: 'aw-btn', onClick: onCancel }, t('detail.cancel')),
            h('button', { type: 'button', className: 'aw-btn danger', onClick: onConfirm }, t('admin.modal.confirm')))))
    }

    /* WI-2027-0011 — 写面确认模态（prototype-hifi 全局影响确认模态交互基座复用：
     * ⚠ 图标 + err 边框 + 影响文案 + 恢复说明；confirmLabel/内容全参数化，供角色启停/编辑表单/yaml 保存复用） */
    function AdminWriteConfirmModal({ title, children, hint, confirmLabel, busy, tr, onCancel, onConfirm }) {
      const t = tr
      return h('div', { className: 'aw-modal', onClick: (e) => { if (e.target === e.currentTarget && !busy) onCancel() } },
        h('div', { className: 'aw-modal-box', role: 'dialog', 'aria-modal': true, style: { borderColor: 'var(--err-35)', width: 'min(560px, 100%)' } },
          h('h3', { style: { display: 'flex', alignItems: 'center', gap: 10, margin: 0 } }, h('span', { className: 'aw-modal-ic', 'aria-hidden': true }, '⚠'), title),
          h('div', { className: 'aw-md' }, children),
          hint ? h('div', { className: 'aw-hint' }, hint) : null,
          h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
            h('button', { type: 'button', className: 'aw-btn', onClick: onCancel }, t('detail.cancel')),
            h('button', { type: 'button', className: 'aw-btn danger', disabled: !!busy, onClick: onConfirm }, busy ? '…' : confirmLabel))))
    }

    /* WI-2027-0011 接真② — 角色编辑表单（契约 §3.1：frontmatter 字段 + 五段逐段 textarea；
     * 其余段（skills / delegationTargets）原样保留重组零丢失；diff 预览（§3.1 guardrails 前端 diff）+
     * 5KB/frontmatter/五段骨架镜像预检（超限/缺键/缺段禁保存并内联报错）→ 确认模态（备份+重启提示）
     * → PUT /agent?id= {content, baseMtimeMs}；409 冲突/400 拒写/网络错 → toast 错误态。 */
    function AdminAgentEditModal({ agent, tr, toast, onClose, onSaved }) {
      const t = tr
      const original = useMemo(() => adminAgentBuildFile(agent), [agent])
      const split0 = useMemo(() => adminSplitAgentBody(original), [original])
      const [fmFields, setFmFields] = useState(() => {
        const get = (k) => { const m = new RegExp(`^${k}:[ \\t]*(.*)$`, 'm').exec(split0.fm || ''); return m ? m[1] : '' }
        return { id: get('id'), name: get('name'), title: get('title'), description: get('description'), model: get('model') }
      })
      const [secText, setSecText] = useState(() => Object.fromEntries(split0.sections.filter((s) => ADMIN_SECTION_ANCHORS.includes(s.anchor)).map((s) => [s.anchor, s.text])))
      const [showDiff, setShowDiff] = useState(false)
      const [confirming, setConfirming] = useState(false)
      const [busy, setBusy] = useState(false)
      const setField = (k) => (e) => setFmFields((v) => ({ ...v, [k]: e.target.value }))
      const setSec = (k) => (e) => setSecText((v) => ({ ...v, [k]: e.target.value }))
      const content = useMemo(() => adminJoinAgentBody({ fm: adminFmWithFields(split0.fm, fmFields), sections: split0.sections.map((s) => (ADMIN_SECTION_ANCHORS.includes(s.anchor) && s.anchor in secText ? { ...s, text: secText[s.anchor] } : s)) }), [split0, fmFields, secText])
      const bytes = new TextEncoder().encode(content).length
      const sizeMeta = adminSizeMeta(bytes)
      const v = useMemo(() => adminValidateAgentContent(content, agent.id), [content, agent]) // 骨架镜像含 fm.id=目标 id（backend ERR_SKELETON_INVALID 语义）
      const diff = useMemo(() => (showDiff ? adminDiffCompact(adminDiffLines(original, content)) : null), [showDiff, original, content])
      const changed = content !== original
      const fmMissing = (v.errors.find((e) => e.code === 'frontmatter') || {}).msg
      const secMissing = (v.errors.find((e) => e.code === 'sections') || {}).msg
      const save = async () => {
        if (busy) return
        setBusy(true)
        try {
          const r = await adminWriteModeApi(`/autowonder/agent?id=${encodeURIComponent(agent.id)}`, { method: 'PUT', body: { content, baseMtimeMs: Date.parse(agent.mtime) } }) // baseMtimeMs 兼容忽略（backend 冲突流裁剪）
          toast(adminWriteSavedText(t, r))
          setConfirming(false); onSaved && onSaved(); onClose()
        } catch (e) {
          toast(adminWriteErrorText(t, e)) // 骨架拒写/备份失败/网络错——逐码文案
        } finally { setBusy(false) }
      }
      if (confirming) return h(AdminWriteConfirmModal, {
        title: t('admin.edit.title').replace('{n}', agent.id), busy,
        tr: t,
        confirmLabel: t('admin.edit.saveShort'),
        hint: t('admin.modal.writeHint'),
        onCancel: () => { if (!busy) setConfirming(false) },
        onConfirm: save,
      }, h(React.Fragment, null,
        h('div', null, `${t('admin.edit.preserved')}`),
        diff ? h('div', { className: 'aw-diff' }, diff.map((x, i) => h('div', { key: i, className: x.t === '+' ? 'add' : x.t === '-' ? 'del' : 'same' }, x.s))) : null))
      return h('div', { className: 'aw-modal', onClick: (e) => { if (e.target === e.currentTarget && !busy) onClose() } },
        h('div', { className: 'aw-modal-box aw-editform', role: 'dialog', 'aria-modal': true, style: { width: 'min(760px, 100%)' } },
          h('h3', { style: { display: 'flex', alignItems: 'center', gap: 10, margin: 0 } },
            h('span', { className: 'aw-modal-ic', 'aria-hidden': true }, '✎'),
            t('admin.edit.title').replace('{n}', agent.id),
            h('span', { className: 'aw-tag' + (changed ? ' acc' : '') }, changed ? t('admin.edit.changedLabel') : t('admin.edit.unchangedLabel')),
            h('span', { className: 'aw-sp', style: { flex: 1 } }),
            h('span', { className: 'aw-tag' + (sizeMeta.cls === 'e' ? ' err' : sizeMeta.cls === 'w' ? ' warn' : '') }, t('admin.edit.bytes').replace('{n}', `${(bytes / 1024).toFixed(1)}KB`))),
          h('div', { className: 'aw-sec', style: { margin: 0 } },
            h('h4', null, t('admin.edit.fm')),
            h('div', { className: 'aw-fm-grid' },
              ADMIN_FM_KEYS.map((k) => h(React.Fragment, { key: k },
                h('label', { htmlFor: `aw-fm-${k}` }, k),
                k === 'id'
                  ? h('input', { id: `aw-fm-${k}`, className: 'aw-input', style: { width: '100%' }, value: fmFields[k] || agent.id, disabled: true, title: '身份键：须与文件名一致（fm.id 漂移将拒写 ERR_SKELETON_INVALID）' })
                  : k === 'description' || k === 'title'
                    ? h('textarea', { id: `aw-fm-${k}`, className: 'aw-textarea', style: { minHeight: k === 'description' ? 64 : 40 }, value: fmFields[k], onChange: setField(k) })
                    : h('input', { id: `aw-fm-${k}`, className: 'aw-input', style: { width: '100%' }, value: fmFields[k], onChange: setField(k) })))),
            fmMissing ? h('p', { className: 'aw-rowerr' }, fmMissing) : null),
          h('div', { className: 'aw-sec', style: { margin: 0 } },
            h('h4', null, t('admin.edit.sections')),
            ADMIN_SECTION_ANCHORS.map((k) => {
              const sec = split0.sections.find((s) => s.anchor === k)
              return h('div', { key: k, style: { marginBottom: 10 } },
                h('label', { htmlFor: `aw-sec-${k}`, style: { display: 'block', fontSize: 'var(--fs-2)', color: 'var(--lb-s)', margin: '0 0 4px' } }, `## ${k}`),
                h('textarea', { id: `aw-sec-${k}`, className: 'aw-textarea', value: secText[k] ?? (sec ? sec.text : ''), onChange: setSec(k) }))
            }),
            secMissing ? h('p', { className: 'aw-rowerr' }, secMissing) : null,
            h('p', { className: 'aw-hint', style: { marginTop: 6 } }, t('admin.edit.preserved'))),
          sizeMeta.over ? h('p', { className: 'aw-rowerr' }, t('admin.edit.errSize')) : null,
          showDiff && diff ? h('div', { className: 'aw-diff' }, diff.map((x, i) => h('div', { key: i, className: x.t === '+' ? 'add' : x.t === '-' ? 'del' : 'same' }, x.s))) : null,
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('button', { type: 'button', className: 'aw-btn sm', onClick: () => setShowDiff((x) => !x) }, showDiff ? t('admin.edit.diffHide') : t('admin.edit.diff')),
            changed && !v.ok ? h('span', { className: 'aw-rowerr' }, [fmMissing, secMissing, sizeMeta.over ? t('admin.edit.errSize') : null].filter(Boolean).join(' · ')) : null,
            h('span', { className: 'aw-sp', style: { flex: 1 } }),
            h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, t('detail.cancel')),
            h('button', { type: 'button', className: 'aw-btn primary', disabled: !changed || !v.ok || busy, onClick: () => setConfirming(true) }, busy ? '…' : t('admin.edit.save')))))
    }

    /* WI-2027-0011 接真② — 流水线 yaml 编辑区（契约 §3.2：仅文件源；草稿=E4 重构（D-n 无 yaml 读端点，
     * 显著警示）；steps/roles 键+≤5KB 镜像预检 → 确认模态（整文件覆盖警示+备份+重启提示）→
     * PUT /squad?id= {content, baseMtimeMs:null（D-n①：读侧无 mtime，跳过冲突检测）}。 */
    function AdminSquadYamlModal({ squad, tr, toast, onClose, onSaved }) {
      const t = tr
      const draft = useMemo(() => adminSquadYamlDraft(squad), [squad])
      const [yaml, setYaml] = useState(draft)
      const [confirming, setConfirming] = useState(false)
      const [busy, setBusy] = useState(false)
      const pf = useMemo(() => adminSquadPreflight(yaml), [yaml])
      const changed = yaml !== draft
      const save = async () => {
        if (busy) return
        setBusy(true)
        try {
          const r = await adminWriteModeApi(`/autowonder/squad?id=${encodeURIComponent(squad.id)}`, { method: 'PUT', body: { content: yaml } }) // 契约裁剪后无冲突检测字段（D-n①：E4 无 mtime 读面）
          toast(adminWriteSavedText(t, r))
          setConfirming(false); onSaved && onSaved(); onClose()
        } catch (e) { toast(adminWriteErrorText(t, e)) } finally { setBusy(false) } // ERR_YAML_INVALID/ERR_BACKUP_FAIL/ERR_SQUAD_BAD_TARGET 逐码文案
      }
      if (confirming) return h(AdminWriteConfirmModal, {
        title: t('admin.squad.confirmTitle'), busy, confirmLabel: t('admin.edit.saveShort'),
        tr: t,
        hint: t('admin.modal.writeHint'),
        onCancel: () => { if (!busy) setConfirming(false) },
        onConfirm: save,
      }, h(React.Fragment, null,
        h('div', null, t('admin.squad.confirmBody').replace(/\{n\}/g, squad.id)),
        h('div', { className: 'aw-diff' }, adminDiffCompact(adminDiffLines(draft, yaml)).map((x, i) => h('div', { key: i, className: x.t === '+' ? 'add' : x.t === '-' ? 'del' : 'same' }, x.s)))))
      return h('div', { className: 'aw-modal', onClick: (e) => { if (e.target === e.currentTarget && !busy) onClose() } },
        h('div', { className: 'aw-modal-box aw-yamlform', role: 'dialog', 'aria-modal': true, style: { width: 'min(720px, 100%)' } },
          h('h3', { style: { display: 'flex', alignItems: 'center', gap: 10, margin: 0 } },
            h('span', { className: 'aw-modal-ic', 'aria-hidden': true }, '✎'),
            t('admin.squad.editTitle').replace('{n}', squad.id),
            h('span', { className: 'aw-tag acc', style: { flex: 'none' } }, squad.file || '')),
          h('p', { className: 'aw-warn-note', style: { margin: 0 } }, t('admin.squad.yamlDraftNote')),
          h('textarea', { className: 'aw-textarea', style: { minHeight: 260 }, 'aria-label': t('admin.squad.editTitle').replace('{n}', squad.id), value: yaml, onChange: (e) => setYaml(e.target.value) }),
          !pf.ok ? h('p', { className: 'aw-rowerr' }, t('admin.squad.yamlBad').replace('{n}', pf.errors.map((e) => e.msg).join('；'))) : null,
          h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } },
            h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, t('detail.cancel')),
            h('button', { type: 'button', className: 'aw-btn primary', disabled: !changed || !pf.ok || busy, onClick: () => setConfirming(true) }, busy ? '…' : t('admin.edit.save')))))
    }

    /* 流水线配置页（E4）：9 卡 stepper + 内置/文件来源徽章 + 在用高亮（board-all 在途票推导）。 */
    function SquadsAdminPanel({ workspace, boardAll, tr, toast }) {
      const t = tr
      const [data, setData] = useState(null) // E4
      const [err, setErr] = useState(null)
      const [src, setSrc] = useState('all')
      const [detail, setDetail] = useState(null)
      const load = useCallback(() => {
        if (!workspace) { setErr(null); setData(null); return Promise.resolve() }
        return loadWithRecovery(() => adminApi('/autowonder/squads'), { setErr, setData })
      }, [workspace])
      useLoadRetry(err, load)
      useEffect(() => registerPanelLoader(load), [load])
      useEffect(() => { setSrc('all'); load() }, [load])
      // WI-2027-0012 遗留②（QA 评注级）：抽屉 detail 与最新清单同步——yaml 保存成功 onSaved: load
      // 读回后按 id 换新（保存后抽屉即时显示新步）；SSE refreshAll 同拍刷新同享；id 从清单消失
      // 保持当前 detail（外部变更不遮抽屉，不炸）。
      useEffect(() => {
        if (!detail) return
        const fresh = (data && Array.isArray(data.squads) ? data.squads : []).find((s) => s && s.id === detail.id)
        if (fresh && fresh !== detail) setDetail(fresh)
      }, [data, detail])
      const squads = data && Array.isArray(data.squads) ? data.squads.filter((s) => s && s.id) : []
      const use = useMemo(() => squadUseOf(boardAll), [boardAll])
      const filtered = squads.filter((s) => src === 'all' || s.source === src)
      const builtinCount = data && Number.isFinite(data.builtinCount) ? data.builtinCount : squads.filter((s) => s.source === 'builtin').length
      const fileCount = data && Number.isFinite(data.fileCount) ? data.fileCount : squads.length - builtinCount
      const longest = squads.reduce((n, s) => Math.max(n, (s.steps || []).length), 0)
      const modeRefCount = {}
      for (const s of squads) for (const m of s.referencedModes || []) modeRefCount[m.modeId] = (modeRefCount[m.modeId] || 0) + 1
      const refTotal = Object.values(modeRefCount).reduce((a, b) => a + b, 0)
      const view = !workspace ? 'waiting' : adminViewState(data, err, !!data && squads.length === 0)
      const squadCard = (s) => {
        const u = use[s.id]
        return h('div', { key: s.id, className: 'aw-card squad' + (u ? ' use' : ''), role: 'button', tabIndex: 0, onClick: () => setDetail(s), onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetail(s) } } },
          h('div', { className: 'aw-card-top' },
            h('div', { className: 'hd-main' }, h('code', { className: 'aw-id' }, s.id), h('p', { className: 'aw-title-line', title: s.id }, s.id)),
            s.source === 'file' ? h('span', { className: 'aw-tag acc', title: s.file || '' }, t('admin.squad.src.file').replace('{n}', s.file || s.id)) : h('span', { className: 'aw-tag' }, t('admin.squad.src.builtin')),
            u ? h('span', { className: 'aw-tag warn' }, t('admin.squad.inUse')) : null),
          h('div', { className: 'aw-steps' }, (s.steps || []).map((st, i) => h(React.Fragment, { key: `${st}:${i}` },
            i > 0 && h('i', { className: 'aw-ar', 'aria-hidden': true }, '→'),
            h('span', { className: 'aw-step' + (st === 'implement' ? ' hot' : ''), title: st === 'implement' ? t('admin.squads.note') : undefined },
              h('i', { className: 's-n', 'aria-hidden': true }, String(i + 1)), st)))),
          h('div', { className: 'aw-tags' }, (s.roles || []).map((r) => h('span', { key: r, className: 'aw-tag' }, r))),
          h('div', { className: 'aw-meta' },
            h('span', null, t('admin.squad.nodes').replace('{n}', String((s.steps || []).length))),
            h('span', null, t('admin.squad.refBy').replace('{n}', String((s.referencedModes || []).map((m) => m.modeId).join('、') || '0'))),
            u && u.step ? h('span', { className: 'aw-tag acc' }, t('admin.squad.curStep').replace('{n}', u.step)) : null))
      }
      let body
      if (view === 'waiting') body = h('div', { className: 'aw-empty' }, h('div', { className: 's' }, t('admin.waiting')))
      else if (view === 'loading') body = h('div', { className: 'aw-grid' }, [0, 1, 2, 3].map((i) => h('div', { key: i, className: 'aw-skl', style: { height: 132 } })))
      else if (view === 'error') body = h('div', { className: 'aw-state-error' },
        h('div', { className: 't' }, t('page.error')), h('div', { className: 's' }, err),
        h('button', { type: 'button', className: 'aw-btn', onClick: load }, t('page.retry')))
      else if (view === 'empty') body = h('div', { className: 'aw-empty' },
        h('div', { className: 'ring', 'aria-hidden': true }),
        h('div', { className: 'big' }, t('admin.empty.squads.big')),
        h('div', { className: 's' }, t('admin.empty.squads.sub')),
        src !== 'all' && h('button', { type: 'button', className: 'aw-btn', onClick: () => setSrc('all') }, t('admin.empty.clearFilter')))
      else body = h(React.Fragment, null,
        h('div', { className: 'aw-kpis' }, [
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.builtin')), h('div', { className: 'aw-kpi-value' }, String(builtinCount)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.builtinSub'))),
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.file')), h('div', { className: 'aw-kpi-value' }, String(fileCount)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.fileSub'))),
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.longest')), h('div', { className: 'aw-kpi-value' }, String(longest)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.longestSub').replace('{n}', String(longest)))),
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.refModes')), h('div', { className: 'aw-kpi-value' }, String(refTotal)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.refModesSub').replace('{n}', Object.entries(modeRefCount).map(([m, c]) => `${m} ×${c}`).join(' · ') || '—'))),
        ]),
        filtered.length === 0 ? h('div', { className: 'aw-empty' },
          h('div', { className: 'ring', 'aria-hidden': true }),
          h('div', { className: 'big' }, t('admin.empty.squads.big')),
          h('div', { className: 's' }, t('admin.empty.squads.sub')),
          h('button', { type: 'button', className: 'aw-btn', onClick: () => setSrc('all') }, t('admin.empty.clearFilter')))
          : h('div', { className: 'aw-grid' }, filtered.map(squadCard)),
        h('p', { className: 'aw-warn-note' }, t('admin.squads.note')),
        detail && h(AdminSquadDrawer, { squad: detail, tr: t, toast, onClose: () => setDetail(null), onSaved: load }))
      const staleBanner = err && data ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${err}`) : null
      return h('div', { className: 'aw-admin' },
        h('style', null, ADMIN_STYLES),
        h(AdminBanner, { tr: t }),
        h('div', { className: 'aw-toolbar' },
          h('span', { className: 'aw-title-sm' }, t('admin.squads.title')),
          h('select', { className: 'aw-select', value: src, 'aria-label': t('admin.squads.srcAll'), onChange: (e) => setSrc(e.target.value) },
            h('option', { value: 'all' }, t('admin.squads.srcAll').replace('{n}', String(squads.length))),
            h('option', { value: 'builtin' }, t('admin.squads.srcBuiltin').replace('{n}', String(builtinCount))),
            h('option', { value: 'file' }, t('admin.squads.srcFile').replace('{n}', String(fileCount)))),
          h('span', { className: 'aw-count' }, t('admin.count').replace('{a}', String(filtered.length)).replace('{b}', String(squads.length))),
          h('span', { className: 'aw-sp' }),
          h('button', { type: 'button', className: 'aw-btn', onClick: load }, t('page.refresh'))),
        staleBanner,
        body)
    }

    /* 流水线抽屉（E4 静态渲染：steps 时间线（stepHints 对齐）/ 角色 / 被引用模式）
     * WI-2027-0011 接真②：文件源 → 编辑 yaml 写面（AdminSquadYamlModal：重构草稿警示+预检+确认模态
     * →PUT /squad §3.2）；内置 → 永久只读保持置灰（ERR_SQUAD_BUILTIN_READONLY 前置拦截）。
     * WI-2027-0012 遗留②：onSaved 接线——保存成功后经面板 load 读回（抽屉即时刷新新步）。 */
    function AdminSquadDrawer({ squad, tr, toast, onClose, onSaved }) {
      const t = tr
      const [editing, setEditing] = useState(false)
      useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey) }, [onClose])
      const steps = squad.steps || []
      const hints = Array.isArray(squad.stepHints) ? squad.stepHints : null
      const sec = (title, ...kids) => h('div', { className: 'aw-sec' }, h('h4', null, title), ...kids)
      return h(React.Fragment, null,
        h('div', { className: 'aw-backdrop', onClick: onClose }),
        h('div', { className: 'aw-badge', role: 'dialog', 'aria-modal': true, 'aria-label': t('admin.squad.drawerLabel') },
          h('div', { className: 'aw-badge-head' },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 } },
              h('div', { style: { minWidth: 0 } },
                h('code', { className: 'aw-id', style: { fontSize: 13 } }, squad.id),
                h('div', { style: { fontWeight: 600, overflowWrap: 'anywhere' } }, squad.id)),
              h('span', { className: 'aw-tag' + (squad.source === 'file' ? ' acc' : ''), style: { flex: 'none' } }, squad.source === 'file' ? t('admin.squad.src.fileFull').replace('{n}', squad.file || squad.id) : t('admin.squad.src.builtinFull'))),
            h('div', { style: { display: 'flex', gap: 8, flex: 'none' } },
              h('button', { type: 'button', className: 'aw-btn', onClick: onClose }, t('detail.close')))),
          h('div', { className: 'aw-badge-body' },
            sec(t('admin.squad.steps').replace('{n}', String(steps.length)),
              h('ul', { className: 'aw-tl' }, steps.map((st, i) => h('li', { key: `${st}:${i}`, className: 'aw-tl-item', 'data-i': String(i + 1) },
                h('div', { className: 'nm' }, st),
                h('div', { className: 'hint' }, hints ? (hints[i] || '—') : '—')))),
              !hints && h('p', { className: 'aw-warn-note' }, t('admin.squad.noHints'))),
            sec(t('admin.squad.roles').replace('{n}', String((squad.roles || []).length)),
              h('div', { className: 'aw-chips' }, (squad.roles || []).map((r) => h('span', { key: r, className: 'aw-chip' }, r)))),
            sec(t('admin.squad.modes'),
              h('div', { className: 'aw-chips' }, (squad.referencedModes || []).length === 0 ? h('span', { className: 'aw-chip' }, t('admin.none')) : (squad.referencedModes || []).map((m, i) => h('span', { key: `md${i}`, className: 'aw-chip', style: { color: 'var(--accent)', borderColor: 'var(--accent-32)' } }, m.refType ? `${m.modeId}（${m.refType}）` : m.modeId)))),
            h('div', { className: 'aw-banner', style: { margin: 0 } }, h('span', { className: 'em' }, 'ℹ'), h('span', null, t('admin.squad.restartBanner')))),
          h('div', { className: 'aw-badge-foot' },
            h('button', { type: 'button', className: 'aw-btn', onClick: () => toast(t('admin.squad.viewYamlToast')) }, t('admin.squad.viewYaml')),
            squad.source === 'file'
              ? h('button', { type: 'button', className: 'aw-btn aw-squad-edit-open', title: t('admin.squad.fileHint'), onClick: () => setEditing(true) }, t('admin.squad.edit'))
              : h('button', { type: 'button', className: 'aw-btn', disabled: true, title: t('admin.squad.builtinHint') }, t('admin.squad.edit')))),
        editing && h(AdminSquadYamlModal, { squad, tr: t, toast, onClose: () => setEditing(false), onSaved }))
    }

    /* 工作空间配置页（E5 + 复用端点混合）：并发三层视图 + 项目清单（消费既有 /projects 数据）。
     * 全局默认值优先取真实 GET /config 回显（live 端点今天就绪），E5 载荷兜底；
     * 「编辑全局值」= 既有 POST /config 通道平移（1..99 客户端预检+服务端兜底）；
     * 覆盖行置灰（一期只读待后端 workspace-config，契约 §3.3）。 */
    /* 工作空间配置页（E5 + 复用端点混合）：并发三层视图 + 项目清单（消费既有 /projects 数据）。
     * 全局默认值优先取真实 GET /config 回显（live 端点今天就绪），E5 载荷兜底；
     * 「编辑全局值」= 既有 POST /config 通道平移（1..99 客户端预检+服务端兜底）；
     * WI-2027-0011 接真③：覆盖行激活（契约 §3.3 PUT /workspace-config 1..99 严格）——行内编辑+
     * 生效条实时刷新（①保存即本地 resolved 预览 override??global 语义 ②GET /config/resolved 端点
     * 回显（§3.4，seam auto 回落合成）③E5 重载）。错误态：行内非法值提示 + 服务端错误行内+toast。 */
    function WorkspacesAdminPanel({ workspace, globalConcurrency, onGlobalSaved, tr, toast }) {
      const t = tr
      const [data, setData] = useState(null) // E5
      const [err, setErr] = useState(null)
      const [projects, setProjects] = useState(null) // 既有 GET /projects
      const [pErr, setPErr] = useState(null)
      const [editing, setEditing] = useState(false)
      const [input, setInput] = useState(null)
      const [saving, setSaving] = useState(false)
      const [editingWs, setEditingWs] = useState(null) // 接真③：行内编辑的 workspace path
      const [inputWs, setInputWs] = useState(null) // 行内输入草稿
      const [savingWs, setSavingWs] = useState(false)
      const [resolvedPreview, setResolvedPreview] = useState(null) // { value, via } §3.4 端点回显
      const [rowErr, setRowErr] = useState(null) // { path, text }
      const loadWs = useCallback(() => {
        if (!workspace) { setErr(null); setData(null); return Promise.resolve() }
        return loadWithRecovery(() => adminApi('/autowonder/workspaces'), { setErr, setData })
      }, [workspace])
      const loadProjects = useCallback(() => {
        if (!workspace) { setPErr(null); setProjects(null); return Promise.resolve() }
        return loadWithRecovery(() => api(`/autowonder/projects?workspace=${encodeURIComponent(workspace)}`), { setErr: setPErr, setData: setProjects })
      }, [workspace])
      // §3.4 resolved 回显（backend 0010 定稿形态：global/override 读链块 + resolved={concurrency}；
      // backend 票合入前 404 → seam auto 回落合成；失败静默降级 E5/本地公式）。生效层=前端 override??global 本地推导。
      const loadResolved = useCallback(() => {
        if (!workspace) return Promise.resolve()
        return adminWriteModeApi(`/autowonder/config/resolved?workspace=${encodeURIComponent(workspace)}`, { method: 'GET' })
          .then((r) => { const b = r && r.body; if (b && (resolvedGlobalOf(b) != null || payloadOverrideOf(b))) setResolvedPreview({ global: resolvedGlobalOf(b), override: payloadOverrideOf(b), via: r.via }) })
          .catch(() => { /* 静默降级：生效条保持 E5/本地公式，不遮数据 */ })
      }, [workspace])
      useLoadRetry(err, loadWs)
      useLoadRetry(pErr, loadProjects)
      useEffect(() => registerPanelLoader(loadWs), [loadWs])
      useEffect(() => registerPanelLoader(loadProjects), [loadProjects])
      useEffect(() => registerPanelLoader(loadResolved), [loadResolved])
      useEffect(() => { loadWs(); loadProjects(); loadResolved() }, [loadWs, loadProjects, loadResolved])
      const wsList = data && Array.isArray(data.workspaces) ? data.workspaces.filter((w) => w && w.path) : []
      const gConc = Number.isFinite(globalConcurrency) ? globalConcurrency : (data && data.global && Number.isFinite(data.global.concurrency) ? data.global.concurrency : null)
      const cur = wsList.find((w) => w.path === workspace)
      const eff = cur ? (Number.isFinite(cur.effectiveConcurrency) ? cur.effectiveConcurrency : resolvedConcurrency(gConc, cur.override)) : resolvedConcurrency(gConc, null)
      const overrides = wsList.filter((w) => w.override)
      const projList = projects && Array.isArray(projects.projects) ? projects.projects : []
      const concValue = input ?? String(Number.isFinite(gConc) ? gConc : '')
      const concParsed = Number(String(concValue).trim())
      const concValid = Number.isInteger(concParsed) && concParsed >= 1 && concParsed <= 99
      const gText = Number.isFinite(gConc) ? String(gConc) : '—'
      // 接真③：覆盖行保存（§3.3 PUT {concurrency} 1..99；成功 → toast + 本地 resolved 预览 +
      // resolved 端点回显 + E5 重载；错误 → 行内错误行 + toast）
      const saveWsRow = async (w) => {
        const parsed = Number(String(inputWs ?? '').trim())
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99 || savingWs) return
        setSavingWs(true)
        try {
          const r = await adminWriteModeApi(`/autowonder/workspace-config?workspace=${encodeURIComponent(w.path)}`, { method: 'PUT', body: { concurrency: parsed } })
          toast(adminWriteSavedText(t, r))
          setEditingWs(null); setInputWs(null); setRowErr(null)
          if (w.path === workspace) {
            // 生效条实时刷新（lead 变更③）：①保存即本地 override??global 预览 ②resolved 端点回显（同一语义）
            setResolvedPreview({ global: resolvedGlobalOf(r.body) ?? gConc, override: { concurrency: parsed }, via: 'local' })
            const rd = await adminWriteModeApi(`/autowonder/config/resolved?workspace=${encodeURIComponent(w.path)}`, { method: 'GET' }).catch(() => null)
            const rb = rd && rd.body
            if (rb && (resolvedGlobalOf(rb) != null || payloadOverrideOf(rb))) setResolvedPreview({ global: resolvedGlobalOf(rb), override: payloadOverrideOf(rb), via: rd.via })
          }
          loadWs()
        } catch (e) {
          setRowErr({ path: w.path, text: adminWriteErrorText(t, e) })
          toast(`${t('admin.ws.rowSavedErr')}: ${adminWriteErrorText(t, e)}`)
        } finally { setSavingWs(false) }
      }
      const saveGlobal = async () => {
        if (!concValid || saving || !workspace) return
        setSaving(true)
        try {
          await post('/autowonder/config', { workspace, concurrency: concParsed })
          toast(t('msg.saved')); setEditing(false); setInput(null)
          loadWs(); loadResolved(); if (onGlobalSaved) onGlobalSaved()
        } catch (e) { toast(String(e.message || e)) } finally { setSaving(false) }
      }
      const view = !workspace ? 'waiting' : adminViewState(data, err, !!data && wsList.length === 0 && data.dirMissing === true)
      const rowParsed = Number(String(inputWs ?? '').trim())
      const rowValid = Number.isInteger(rowParsed) && rowParsed >= 1 && rowParsed <= 99
      const wsRows = wsList.map((w) => h('div', { key: w.path, className: 'aw-wsrow', style: { flexDirection: 'column', alignItems: 'stretch', gap: 6 } },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          h('span', { className: 'nm' }, w.title || w.path, w.path === workspace ? h('span', { className: 'aw-tag', style: { marginLeft: 6 } }, t('admin.ws.currentTag')) : null),
          h('span', { className: 'aw-sp' }),
          w.override ? h('span', { className: 'aw-tag warn' }, t('admin.ws.overrideBadge')) : h('span', { className: 'aw-pill off' }, h('i'), t('admin.ws.inherit')),
          h('span', { className: 'val' },
            w.override ? String(resolvedConcurrency(gConc, w.override)) : `${gText} `,
            !w.override && h('span', { className: 'mut' }, `（${t('admin.ws.inherit')}）`))),
        editingWs === w.path
          ? h('div', { className: 'aw-inline' },
              h('input', { className: 'aw-input', type: 'number', min: 1, max: 99, step: 1, 'aria-label': `${t('admin.ws.overrideActive')} · ${w.title || w.path}`, value: inputWs ?? '', onChange: (e) => setInputWs(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter' && rowValid) saveWsRow(w); if (e.key === 'Escape') { setEditingWs(null); setInputWs(null) } } }),
              h('button', { type: 'button', className: 'aw-btn sm primary', disabled: !rowValid || savingWs, title: rowValid ? undefined : t('admin.ws.badConc'), onClick: () => saveWsRow(w) }, savingWs ? '…' : t('settings.conc.save')),
              h('button', { type: 'button', className: 'aw-btn sm', onClick: () => { setEditingWs(null); setInputWs(null); setRowErr(null) } }, t('detail.cancel')),
              !rowValid && h('span', { className: 'aw-rowerr' }, t('admin.ws.badConc')),
              rowErr && rowErr.path === w.path ? h('span', { className: 'aw-rowerr' }, rowErr.text) : null)
          : h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('button', { type: 'button', className: 'aw-btn sm aw-override-open', title: t('admin.ws.overrideActive'), onClick: () => { setEditingWs(w.path); setInputWs(w.override ? String(w.override.concurrency) : ''); setRowErr(null) } }, w.override ? t('admin.ws.editOverride') : t('admin.ws.setOverride')),
              rowErr && rowErr.path === w.path ? h('span', { className: 'aw-rowerr' }, rowErr.text) : null)))
      const projCard = (p) => {
        const preview = p.preview || {}
        const modes = Array.isArray(p.modeIds) ? p.modeIds : []
        return h('div', { key: p.id, className: 'aw-card proj-card' },
          h('div', { className: 'aw-card-top' },
            h('span', { className: 'aw-avatar it', 'aria-hidden': true }, String(p.id || '?').slice(0, 1).toUpperCase()),
            h('div', { className: 'hd-main' }, h('code', { className: 'aw-id' }, p.id), h('p', { className: 'aw-title-line', title: p.name }, p.name || p.id)),
            modes.length > 0 ? h('span', { className: 'aw-tag acc' }, t('admin.ws.proj.bind').replace('{n}', modes.join('、'))) : null),
          h('dl', { className: 'aw-kv2' },
            h('dt', null, t('admin.ws.proj.repo')), h('dd', { title: p.repo }, p.repo || '—'),
            h('dt', null, t('admin.ws.proj.branch')), h('dd', null, p.prodBranch || '—'),
            h('dt', null, t('admin.ws.proj.test')), h('dd', null, preview.test || '—'),
            h('dt', null, t('admin.ws.proj.port')), h('dd', null, preview.port ? `:${preview.port}` : t('admin.ws.proj.portAuto'))),
          h('div', { className: 'aw-proj-foot' },
            h('button', { type: 'button', className: 'aw-btn sm', onClick: () => toast(t('admin.ws.proj.guideToast')) }, t('proj.edit')),
            h('button', { type: 'button', className: 'aw-btn sm danger', onClick: () => toast(t('admin.ws.proj.guideToast')) }, t('proj.delete'))))
      }
      let body
      if (view === 'waiting') body = h('div', { className: 'aw-empty' }, h('div', { className: 's' }, t('admin.waiting')))
      else if (view === 'loading') body = h('div', { className: 'aw-grid', style: { gridTemplateColumns: '1fr 1fr' } }, [0, 1].map((i) => h('div', { key: i, className: 'aw-skl', style: { height: 130 } })))
      else if (view === 'error') body = h('div', { className: 'aw-state-error' },
        h('div', { className: 't' }, t('page.error')), h('div', { className: 's' }, err),
        h('button', { type: 'button', className: 'aw-btn', onClick: loadWs }, t('page.retry')))
      else body = h(React.Fragment, null,
        h('div', { className: 'aw-kpis' }, [
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.globalConc')), h('div', { className: 'aw-kpi-value' }, gText), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.globalConcSub'))),
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.wsCount')), h('div', { className: 'aw-kpi-value' }, String(wsList.length)), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.wsCountSub'))),
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.overrides')), h('div', { className: 'aw-kpi-value' }, String(overrides.length)), h('div', { className: 'aw-kpi-sub' }, overrides.length > 0 ? t('admin.kpi.offSub').replace('{n}', overrides.map((w) => `${w.title || w.path}=${resolvedConcurrency(gConc, w.override)}`).join(' · ')) : '—')),
          h('div', { className: 'aw-kpi' }, h('div', { className: 'aw-kpi-label' }, t('admin.kpi.projects')), h('div', { className: 'aw-kpi-value' }, projects ? String(projList.length) : '…'), h('div', { className: 'aw-kpi-sub' }, t('admin.kpi.projectsSub'))),
        ]),
        h('div', { className: 'aw-group' }, t('admin.ws.layers'), h('code', null, t('admin.ws.layersSub'))),
        h('div', { className: 'aw-layer-wrap' },
          h('div', { className: 'aw-layer-card' },
            h('div', { className: 'hd' }, h('span', null, t('admin.ws.globalCard')), h('span', { className: 'aw-tag' }, t('admin.ws.globalTag'))),
            h('div', { className: 'aw-bigval' }, `${gText} `, h('small', null, t('admin.ws.globalValUnit'))),
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
              editing ? h(React.Fragment, null,
                h('input', { className: 'aw-input', type: 'number', min: 1, max: 99, step: 1, value: concValue, 'aria-label': t('admin.kpi.globalConc'), style: { width: 110 }, onChange: (e) => setInput(e.target.value) }),
                h('button', { type: 'button', className: 'aw-btn sm primary', disabled: !concValid || saving || !workspace, onClick: saveGlobal }, saving ? '…' : t('settings.conc.save')),
                h('button', { type: 'button', className: 'aw-btn sm', onClick: () => { setEditing(false); setInput(null) } }, t('detail.cancel')),
                !concValid && h('span', { className: 'aw-err' }, t('settings.conc.bad')))
                : h('button', { type: 'button', className: 'aw-btn sm primary', disabled: !workspace, onClick: () => { setEditing(true); setInput(null) } }, t('admin.ws.editGlobal')),
              h('span', { style: { fontSize: 11, color: 'var(--lb-t)' } }, t('admin.ws.globalHint')))),
          h('div', { className: 'aw-layer-card' },
            h('div', { className: 'hd' }, h('span', null, t('admin.ws.overrideCard')), h('span', { className: 'aw-tag err' }, t('admin.ws.overrideTag'))),
            wsRows.length === 0 ? h('div', { className: 'aw-hint' }, '—') : wsRows)),
        h('div', { className: 'aw-resolved', role: 'status' },
          h('span', null, t('admin.ws.resolved')),
          (() => {
            // 生效层=前端 override??global 本地推导（lead 变更③：与后端 resolved 端点语义一致）；
            // resolvedPreview（§3.4 端点/保存预览）在场优先，E5 生效公式兜底。
            const pv = resolvedPreview && (resolvedPreview.override != null || Number.isFinite(resolvedPreview.global)) ? resolvedConcurrency(resolvedPreview.global, resolvedPreview.override) : null
            const shown = Number.isFinite(pv) ? pv : (Number.isFinite(eff) ? eff : null)
            const srcTag = resolvedPreview ? (resolvedPreview.via === 'live' ? t('admin.ws.resolvedLive') : t('admin.ws.resolvedLocal')) : ''
            const layerTag = (resolvedPreview && resolvedPreview.override != null) || (cur && cur.override) ? t('admin.ws.resolvedOverride') : t('admin.ws.resolvedInherit')
            return h(React.Fragment, null,
              h('b', null, String(Number.isFinite(shown) ? shown : '—')),
              h('span', { style: { color: 'var(--lb-s)' } }, `${srcTag ? `${srcTag} · ` : ''}${layerTag}`))
          })()),
        h('div', { className: 'aw-group', style: { marginTop: 16 } }, t('admin.ws.projects'), h('code', null, t('admin.ws.projectsSub')), h('span', { className: 'aw-rule' }), h('button', { type: 'button', className: 'aw-btn sm primary', onClick: () => toast(t('admin.ws.newProjectToast')) }, t('admin.ws.newProject'))),
        pErr && projects ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${pErr}`) : null,
        pErr && !projects ? h('div', { className: 'aw-errline' }, h('span', { className: 'em' }, '✕'), h('span', null, pErr), h('span', { className: 'aw-sp' }), h('button', { type: 'button', className: 'aw-btn sm', onClick: loadProjects }, t('page.retry'))) : null,
        !projects && !pErr ? h('div', { className: 'aw-skl', style: { height: 96 } }) : null,
        projects && projList.length === 0 ? h('div', { className: 'aw-empty' },
          h('div', { className: 'ring', 'aria-hidden': true }),
          h('div', { className: 'big' }, t('admin.empty.projects.big')),
          h('div', { className: 's' }, t('admin.empty.projects.sub'))) : null,
        projects && projList.length > 0 ? h('div', { className: 'aw-grid' }, projList.map(projCard)) : null,
        h('p', { className: 'aw-warn-note' }, t('admin.ws.note')))
      const staleBanner = err && data ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${err}`) : null
      return h('div', { className: 'aw-admin' },
        h('style', null, ADMIN_STYLES),
        h(AdminBanner, { tr: t }),
        h('div', { className: 'aw-toolbar' },
          h('span', { className: 'aw-title-sm' }, t('admin.ws.title')),
          h('span', { className: 'aw-sp' }),
          h('button', { type: 'button', className: 'aw-btn', onClick: () => { loadWs(); loadProjects() } }, t('page.refresh'))),
        staleBanner,
        body)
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
      // WI-2027-0004（A-2 回落）：admin 三页并入本页页签条——存储键 aw.adminTab，白名单守卫
      // （垃圾值回 settings，不白屏）；admin 三页签带 autowonder-admin 行守卫（行关即页签消失）。
      const [adminTab, setAdminTab] = useState(() => { try { return normalizeAdminTab(localStorage.getItem('aw.adminTab') || undefined) } catch { return 'settings' } })
      useEffect(() => { try { localStorage.setItem('aw.adminTab', normalizeAdminTab(adminTab)) } catch {} }, [adminTab])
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
      // WI-2027-0004：admin 行守卫（沿 0065 行数据源语义：数据缺失默认开）——行关 → admin 页签
      // 消失且存值回退 settings（BoardPage activeTab 双守卫同款，不白屏）。
      const adminRowOn = rowOn('autowonder-admin')
      const activeAdminTab = normalizeAdminTab(adminTab) === 'settings' || adminRowOn ? normalizeAdminTab(adminTab) : 'settings'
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
      const staleBanner = cfgErr && cfg && activeAdminTab === 'settings' ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${cfgErr}`) : null
      // WI-2026-0104 (AC3)：board 同源源失败降级细条——页面已有数据（boardAll 或 cfg）时顶部细提示
      // 条不遮数据（0099 staleBanner 同款 aw-state-banner CSS，零新增）；全错误态仍仅 cfgErr && !cfg
      //（0100 锁定式样），其重试按钮与工具栏刷新一并触发两 loader。
      const boardBanner = boardErr && (boardAll || cfg) ? h('div', { className: 'aw-state-banner', role: 'status' }, `${t('page.error')}: ${boardErr}`) : null
      let body
      if (!settingsOn) body = h('div', { className: 'aw-state-empty' },
        h('div', { className: 'ring', 'aria-hidden': true }),
        h('div', { className: 's' }, t('settings.rowOff')))
      // WI-2027-0004（A-2 回落）：admin 三页页签体——工单配置既有四分区零改动（默认页签不变）。
      else if (activeAdminTab === 'agents') body = h(AgentsAdminPanel, { workspace, tr: t, toast })
      else if (activeAdminTab === 'squads') body = h(SquadsAdminPanel, { workspace, boardAll, tr: t, toast })
      else if (activeAdminTab === 'ws') body = h(WorkspacesAdminPanel, { workspace, globalConcurrency: cfg && cfg.config && Number.isFinite(cfg.config.concurrency) ? cfg.config.concurrency : undefined, onGlobalSaved: loadConfig, tr: t, toast })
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
            h('button', { type: 'button', className: 'aw-btn', onClick: () => { loadConfig(); loadBoard() } }, t('page.refresh')),
            // WI-2027-0004（A-2 回落，DR-2）：order=21 与工单用量冲突 → 不设第 3 侧栏入口，
            // 管理面三页以页签条并入本页（页签随 autowonder-admin 行守卫显隐）。
            h('div', { className: 'aw-tabs', role: 'tablist', 'aria-label': t('admin.tabsLabel') },
              ADMIN_TABS.filter((x) => !x.row || rowOn(x.row)).map((x) => h('button', { key: x.id, type: 'button', role: 'tab', 'aria-selected': activeAdminTab === x.id, className: 'aw-tab' + (activeAdminTab === x.id ? ' on' : ''), onClick: () => setAdminTab(x.id) }, t(x.label)))))),
        h('div', { className: 'aw-header-row' },
          h('div', { className: 'aw-header-left' },
            // WI-2026-0110 — 全局单源：pill 显示「全局配置」（不再显示 per-工作区文件名/归属）
            cfg && h('span', { className: 'aw-pill', title: cfg.file || '' }, h('i'), cfg.fileMissing ? t('settings.fileMissing') : t('settings.globalConfig')),
            cfgErr && h('span', { className: 'aw-gapbadge', title: cfgErr }, t('page.error'))),
          h('div', { className: 'aw-header-right' })),
        staleBanner,
        boardBanner,
        // WI-2026-0110 DR① — 旧 per-工作区配置迁移后被外部改动 → 警示条（不吞不阻塞，读全局）
        activeAdminTab === 'settings' && Array.isArray(cfg?.stale) && cfg.stale.length > 0 && h('div', { className: 'aw-state-banner', role: 'status', title: cfg.stale.join('\n') },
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
        // WI-2027-0004：追加 admin 三页纯函数面 + 合成夹具（契约 E1–E5 字段结构；test/admin-client.test.js 消费）。
        __pure: { SORT_MODES, DEFAULT_SORT_MODE, normalizeSortMode, compareTickets, sortGroupedTickets, buildUsageMap, abbrevTokens, openGapTotalOf, SORT_DIMS, SORT_DIRS, DEFAULT_SORT_DIM, DEFAULT_SORT_DIR, DEFAULT_SORT_PREF, normalizeSortPref, ticketIdSuffix, compareTicketIds, compareTicketsByDim, sortGroupedTicketsDimDir, LANE_DEFS, FILTER_ALL, FILTER_ENUMS, normalizeFilter, groupedLanesOf, projectSummaryOf, projectGroupsOf, modesSummaryOf, ticketOnlyBadges, TABS, TAB_IDS, normalizeTab, sortPrefFromConfig, resolveSortPref, ADMIN_DATA_MODE, ADMIN_AGENT_ID_RE, ADMIN_GROUP_CLS, ADMIN_STATUS_CLS, ADMIN_TABS, ADMIN_TAB_IDS, normalizeAdminTab, adminStatusCls, adminAvatarChar, adminSizeMeta, adminAgentsView, adminCounts, adminSkillsByCategory, resolvedConcurrency, squadUseOf, adminViewState, isRouteNotFound, SYNTH_AGENTS, SYNTH_SKILLS, SYNTH_SQUADS, SYNTH_WORKSPACES, adminSynthetic, adminSyntheticAgentDetail,
        // WI-2027-0011：追加二期写面（契约 §3.1–3.4 seam + 合成写 stub + 五段表单化纯函数；test/admin-write.test.js 消费）。
        ADMIN_WRITE_MODE, adminWriteModeApi, adminWriteSynthetic, adminSynthReset, SYNTH_MTIME, SYNTH_BUILTIN_SQUADS, adminWorkspaceFromPath, resolvedGlobalOf, payloadOverrideOf, resolvedValueOf, adminWriteErrorText, ADMIN_FM_KEYS, ADMIN_SECTION_ANCHORS, adminAgentBuildFile, adminAgentWithStatus, adminFmWithFields, adminValidateAgentContent, adminSplitAgentBody, adminJoinAgentBody, adminDiffLines, adminDiffCompact, adminSquadYamlDraft, adminSquadPreflight, adminParseYamlListBlock },
    }
  },
})
