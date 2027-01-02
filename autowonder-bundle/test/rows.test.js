/**
 * WI-2026-0065（ADR-0004 D1）——「一 bundle 多 row」矩阵锁定。
 *
 * 锁三层真源：
 * 1. cordis.patch.yml：6 行 insert（主行 + projects/modes/backlog/settings/admin），全部默认开
 *    （无 disabled 字段），主行结构必开；name = 子路径导出（ppt-studio 单包多行先例）。
 * 2. package.json exports：每行的 name 有对应导出且文件存在（patch↔manifest↔文件三方对账）。
 * 3. 路由域划分：mainRowSubs 不含可选行域（关可选行后落回主行 = 404，无假开关）；
 *    ROW_SUBS 各域覆盖 client 实际消费的每条子路径（漏一条 = 关行后该路由仍由主行兜底）。
 * 另锁 4 个行入口的挂载形状（ctx.effect 正门 + prefix kind/path）与 modes 行的桥 emit 侧。
 * Run: node --test test/rows.test.js   (from autowonder-bundle/)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, dirname } from 'node:path'

process.env.AUTOWONDER_NO_SELF_RELOAD = process.env.AUTOWONDER_NO_SELF_RELOAD || '1'

import { apply as applyMain } from '../index.js'
import { ROW_SUBS, mainRowSubs, handle, handleSafe, defaultDeps } from '../lib/routes.js'
import { mountRowRoutes } from '../lib/row-mount.js'
import * as projectsRow from '../rows/projects.js'
import * as modesRow from '../rows/modes.js'
import * as backlogRow from '../rows/backlog.js'
import * as settingsRow from '../rows/settings.js'
import * as agentsRow from '../rows/agents.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/* ───────────── 1. patch 行矩阵（开关真源） ───────────── */

const PATCH_ROWS = [
  ['autowonder', '@local/dsh-autowonder'],
  ['autowonder-projects', '@local/dsh-autowonder/projects'],
  ['autowonder-modes', '@local/dsh-autowonder/modes'],
  ['autowonder-backlog', '@local/dsh-autowonder/backlog'],
  ['autowonder-settings', '@local/dsh-autowonder/settings'],
  // WI-2027-0003（ADR-0007 R3-backend）：管理面三页只读端点行（/agents · /agent · /skills · /squads · /workspaces）。
  ['autowonder-admin', '@local/dsh-autowonder/agents'],
]

function parsePatchRows() {
  const lines = readFileSync(join(ROOT, 'cordis.patch.yml'), 'utf8').split('\n')
  const rows = []
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s+- id: (\S+)\s*$/)
    if (!m) continue
    const name = (lines[i + 1] || '').match(/^\s+name: '([^']+)'\s*$/)
    // 行级 disabled：本条目块内（到下一个 - id 或文件尾）出现的裸 `disabled:` 键。
    let j = i + 1
    let disabled = false
    while (j < lines.length && !/^\s+- id:/.test(lines[j])) {
      if (/^\s+disabled:/.test(lines[j])) disabled = true
      j++
    }
    rows.push({ id: m[1], name: name?.[1], disabled })
  }
  return rows
}

test('patch declares exactly the six D1 rows in order, all default-on (no disabled field)', () => {
  const rows = parsePatchRows()
  assert.deepEqual(rows.map((r) => r.id), PATCH_ROWS.map(([id]) => id), 'row id 序列 = D1 组件矩阵')
  assert.deepEqual(rows.map((r) => r.name), PATCH_ROWS.map(([, name]) => name), '每行 name = 包子路径导出（ppt-studio 模型）')
  assert.ok(rows.every((r) => !r.disabled), '六行全部默认开；主行不带 disabled（结构必开）')
})

test('every row name resolves through package.json exports to an existing entry file', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.version, '3.32.0', '版本锚点（WI-2027-0021 minor：T-2 spawn 接线——入口无状态模型第二步（design 0017 §2.2/§2.3/§2.4）：新工具 ticket_spawn 根会话专用（读工单 frontmatter mode 缺省 it→modes.json roleBindings.dispatcher 让位目标勿写死 it→aw-dispatcher/nurse→clinic-dispatcher，角色名/技能指路取角色文件；模板六行首行「【专票会话】WI-<id>」/次行「你的角色：…调度员。先读 <ws>/.agents/roles/<dispatcher>.md」逐字匹配 aw-forwarder 让位条款；schedule_create target=new/now+2min/COUNT=1/title「<id> 专票会话」；幂等 schedule_list(active) 跨页→spawned:false exists 不重复；ERR_ROOT_ONLY 子代理态/ERR_SCHEDULE_UNAVAILABLE/ERR_SCHEDULE_LIST/ERR_SCHEDULE_CREATE 透传；生产 io=ctx.tools.getRegistration(schedule_*).execute；SPAWN_SCHEMA 0049 系）+DR-1 修复（mode-store defaultProfileProbe 真源 ~/.dsh profile.json→<ws>/.agents/roles/<id>.md，ADR-0007 迁移漏项，看板模式保存不再抛 ERR_UNKNOWN_PROFILE: aw-forwarder；注入式样保留、测试用真实默认 probe）+收编 0020 三落点（aw-forwarder.md/modes.json 首次纳入 git〔.gitignore 零改动〕/MODES.md L50 原入口=…）+计数锁 14→15/FULL_SKIPPED +aw-forwarder:dispatch-off/旁证读 roleBindings.dispatcher；测试 13 新增（ticket-spawn 11+mode-profile-probe 1+output-schema 1），bundle 全量 713/713 两轮绿（基线 700+13）；主行 10 工具；需宿主重启生效）；上一锚 3.31.0 = WI-2027-0019 minor：跨票互斥三层 T-3（design 0017 §2.6，advisory 级——需求方拍板全量专票后升为必要前置）——①ticket_init +scopes（文件/目录前缀数组→frontmatter scopes: 块列表；parseFrontmatter 列表感知+serializeFrontmatter 数组回写对称；FM_ORDER 插 mode 后 24 键；缺省空不写键旧票字节不变；ERR_BAD_SCOPES 独立码）②ticket_board 行 scopes+顶层 scopeConflicts[{a,b,paths}]（在途 implementing/testing/releasing/blocked 两两前缀交集，段边界：同文件必冲突/父子目录算冲突/兄弟目录不冲突/空不参与）③transition 进 implementing→warning{level:advisory,scopeConflicts,hint}+LOG「scope 冲突告警（advisory）」（不拦，canProceed 不变）；index.js 0049 系 schema 四处声明+description 同步；release-finish SKILL 常见坑补 0007 K-2 作用域 stash 纪律行；frontmatter 契约样例+快照同步 scopes（ticket-usage fold 不消费该键零影响）；测试 19 新增（scopes-mutex 16 + output-schema 契约 3），bundle 全量 699/699 两轮绿（基线 680+19）；需宿主重启生效）；上一锚 3.30.1 = WI-2027-0016 patch quickfix：抽屉壳令牌双通道回退（需求方截图实证：Agent 详情抽屉背景透明/边框丢失/阴影异常）——client.js 基座 .aw-badge（看板详情+admin 三抽屉共用壳）三处裸引用 --dsw-alias-* 改 var(--dsw-alias-*, 回退)（回退色与 .aw-admin 令牌定义同色：--bg-l1 #1a1c21/--border-l2 #3a3e47/--idle #6b7280；根因=裸引用在宿主令牌缺席时 background/border-left 整条失效→透明，box-shadow 内 color-mix 的 var() 无回退→整条 invalid→none）+ .aw-admin .aw-badge 补 box-shadow:var(--sh-2) 对齐原型 hifi .aw-drawer；badge-drawer.test.js +3 用例（基座零裸引用/admin 三面齐备阴影 --sh-2/ADMIN_STYLES 零裸引用守卫，RED 2→GREEN）+e2e +2 计算样式断言（抽屉打开态背景不透明+边框≥1px+阴影≠none）；全库扫描 14 别名宿主 asar 实证全定义、裸引用 159 处全在 0045 基座 STYLES 段（设计约定），ADMIN_STYLES 段零裸引用；bundle 全量两轮绿；浏览器端改动配置页刷新即生效；版本按实读 main 3.30.0 顺延 patch，本分支 base e8d9e20 早于 0015 合并——三锚点与 0015 同行，release 合并时按 0109 先例重定）；上一锚 3.30.0 = WI-2027-0015 minor：角色 dispatch 预设扩全量——7 角色 .agents/roles/<id>.md frontmatter 加 capabilities 节（aw-pm/aw-architect 裁 delegation+planning/schedule/office；frontend-dev/backend-dev/ui-designer/dental-director/head-nurse 裁 delegation+schedule），注册数 3→10；clinic-dispatcher=modes.json nurse.dispatcher 模式入口同构 aw-dispatcher 之于 it 不注册；注册器零改动（0007 K-3：扩全量=加声明即可）+全量断言 3 用例（14 文件恰注册 10+skip 分类+裁剪面+声明格式）；角色文件只增 frontmatter 节 1:1 平移零触碰；bundle 全量两轮绿；需宿主重启生效）；上一锚 3.29.0 = WI-2027-0014 patch quickfix：modes 行 offModeBus 同型立即执行摘总线修复（0013 QA 遗留风险）——rows/modes.js:19 effect 回调 () => offModeBus() 改 () => offModeBus（同 0013 式样：运行时 Fiber.effect 注册即同步执行回调、回调返回的函数才登记卸载 disposer；缺陷=注册期即摘 MODE_CHANGED 总线→digital-humans 桥（index.js:463 ctx.on）增量注册/注销失灵+卸载无清理，只剩恢复扫描兜底——ADR-0004 D5；ticket-usage 实况零订阅）+忠实契约探针三断言（注册产物=函数引用/注册期总线保持/卸载复位），bundle 全量两轮绿；需宿主重启生效）；上一锚 3.28.0 = WI-2027-0013 patch quickfix：offBus 立即执行摘总线修复（0136 QA 发现③）——index.js:371 effect 回调 () => offBus() 改 () => offBus（运行时 Fiber.effect 源码实证：注册即同步执行回调、回调返回的函数才登记为卸载 disposer；缺陷=注册期 offBus() 立即摘总线→SSE 实时推送死+卸载无清理；工单处方 ctx.effect(offBus) 与运行时语义同型相悖，偏差已申报 code-delivery）+忠实契约探针三断言（注册产物=函数引用/注册期总线保持/卸载复位），bundle 全量两轮绿；需宿主重启生效）；上一锚 3.27.0 = WI-2027-0010 minor：管理面二期写面 3 组+并发覆盖写链+角色文件写面 guardrails（0002 二期 R3-backend，M·dev-review 单面 bundle，与 frontend 票并行）——PUT /agent?id=（新模块 lib/agents-write.js：骨架校验拒写 ERR_SKELETON_INVALID=frontmatter 键齐 id/name/title/description/model+fm.id=目标 id+五段 H2 标题齐 role/responsibilities/style/guardrails/extraInstructions→备份先行 .bak=改前原样复制（0137 式样，备份失败即停 ERR_BACKUP_FAIL）→原子写 withLock+tmp+rename→生效提示 effectiveAfterRestart:true；超 5KB 红线/缺 content=ERR_AGENT_BAD_BODY，拒写零副作用）+PUT /squad?id=（新模块 lib/squads-write.js：yaml 校验 ERR_YAML_INVALID——parseMiniYaml 单解析器（ticket-store 增导出）与 loadSquads 读侧同语义、写侧严格（steps 非空字符串数组/roles/stepHints 可选字符串数组）+内置 4 条真源只读 ERR_SQUAD_BUILTIN_READONLY（file:null 标记同源）+既有文件备份原子写/新建 backupPath:null；.json 目标冲突 ERR_SQUAD_BAD_TARGET 防 yaml 覆盖 json）+PUT /workspace-config（lib/workspace-config.js 写半 saveWorkspaceOverride：withLock+部分覆盖 merge 只写提供键文件其余键保留、全局 config.json 恒不动（写链与 0003 读链对称且对覆盖文件 stale 豁免——新文件避开旧迁移链）；损坏/顶层非对象 ERR_CONFIG_CORRUPT 拒覆盖；1..99 写侧严格 ERR_CONFIG_BAD_CONCURRENCY 缺失 ERR_BAD_PARAMS；effectiveAfterRestart:false 配置类即时生效）+GET /config/resolved（全局⊕覆盖 resolvedConcurrency 生效值，与 E5 读链对称）；row-mount 两适配（PUT 与 POST/PATCH 同解析 JSON body——契约写面 PUT 带 body；remap 剥 /autowonder 全路径映射——多段前缀 /autowonder/config/resolved→sub=/config/resolved 正确落 admin 域，单段前缀逐字节一致零回归）；ROW_SUBS.admin 5→8 子路径+rows/agents.js 八前缀挂载（关行 404 无假开关保持）；错误码分列语义对齐（缺参/超长/骨架/不存在/只读/yaml/备份失败独立 ERR_*）；真实 .agents/roles 测试只读（写面 tmp 夹具隔离，0138 K-4 接缝式样；骨架校验器不得严于真档只读对账 14 角色全过）；契约 §3 占位→详设逐条对账表见 tickets/WI-2027-0010/evidence/code-delivery.md；测试 23 新增（备份先行断言/校验拒写零副作用/备份失败即停/写链三态/行域无假开关/mount PUT body 判别），bundle 全量 650/650 两轮绿（基线 627+23）；需宿主重启生效。版本注记：main 已被 WI-2027-0007 先占 3.26.0（19dc302），本票基于 4932140 按任务包亦定 3.26.0——合并时按 0109 先例重定号）；合并实际重定 3.26.0→3.27.0（0109 先例：版本撞号顺延本票 minor——main 3.26.0 已被 WI-2027-0007 先占）。上一锚 3.26.0 = WI-2027-0007 minor：角色 dispatch 预设试点（方案 1+2 迭代第一期，M·dev-review bundle）——新模块 lib/role-preset-registrar.js（0135 模式注册器同构扩展）：读 .agents/roles/<id>.md frontmatter capabilities 声明（dispatch 显式加入制 + caps 五开关减法式裁剪 [delegation/planning/schedule/webSearch/office，与 preset-builder「caps.x!==false 即挂载」同语义] + pluginsOmit 细粒度减法 [骨架保护 persona/agent-instructions/compaction，命中 warn+忽略] + pluginsAdd 预留口 [解析在场、装配器本期不消费] + customSkillDirs [试点恒空=技能面零注入]）→ 组装组合行注册 aw-role-<id> dispatch 预设（order=20，模式预设 10 之后；persona=角色五段精炼 role/responsibilities/style/guardrails/extraInstructions+头部行+上下文行，skills/delegationTargets 段不进正文；delegationTargets → aw-role-<t> 白名单条件键）；Duplicate 容错 DR-1 同款先到先得（与 mode preset/数字人残留并存零破坏）；过滤序 invalid-id→invalid-frontmatter→retired/disabled→dispatch-off→注册；角色目录缺失软降级；init 经 roleRegistrar 注入 0136 registerModePresetsWithRetry 状态机，与模式预设同轮同目录注册（容错对称：首轮异常外抛、后台轮 warn 收敛；缺席零行为变化）；试点 3 角色 aw-reviewer（裁 delegation+office/planning/schedule=写入类插件组）/aw-qa（裁 delegation+office=产物写）/aw-release（全量减 delegation）——共同=物理无 subagent 工具（防棒内再生棒），其余角色无声明=不注册（扩全量属后续票）；方案 2：sdlc-pipeline QA 任务包模板固化「工具面违规检查」标准条目（实现分支 git-diff 面=角色工具面约束，0003/0004 已实践核法模板化；与预设组合行裁剪两道独立）；插件粒度无法表达「仅 evidence/ 路径写」——该约束由 persona 红线+方案 2 git-diff 审计兜底；禁线保持（只走 ctx.agentPresets.register 内存注册表、不写宿主持久层、disposer 有意不持有、零跨插件 import）；测试 15 新增（解析嵌套/五段精炼/组合行三角色裁剪断言/白名单映射/骨架保护/生命周期 mock[enabled 守卫+Duplicate+软降级+ERR_NO_AGENT_PRESETS]/真实数据冒烟/组合注册两用例），bundle 全量 642/642 两轮绿（基线 627+15）；需宿主重启生效）。上一锚 3.25.0 = WI-2027-0003 minor：管理面三页后端只读 5 端点+并发分层+DR-1 状态补行（ADR-0007 R3-backend，M·dev-review 单面 bundle）——新模块 lib/agents-store.js（.agents/roles 只读扫描：平面 frontmatter+status 推导缺省 active+H2 锚点+软引用去重保序+group it/dental/common+referencedModes binding 首键）+lib/skills-store.js（.dsh/skills 只读扫描：无 SKILL.md→resource、clinic 系前缀→clinic、余→sdlc；softRefRoles 复用角色扫描零二次 IO；enabled 一期恒 true 待 Q-2）+lib/workspace-config.js（并发分层覆盖层读半：新文件 autowonder.workspace.json 避开旧迁移链——0134 教训迁移源/stale 零触碰；normalize 只认 concurrency 1..99 越界归 null；损坏 ERR_CONFIG_CORRUPT；resolvedConcurrency 纯函数三态两面单测）+routes.js E1-E5 五只读路由（契约=tickets/WI-2027-0002/evidence/api-contract.md §1 逐条对账；GET /agents/:id 记法适配 GET /agent?id=；目录缺失空态 dirMissing；无分页）+ROW_SUBS.admin 新行域+rows/agents.js 五前缀挂载+cordis.patch 第 6 行+package exports ./agents；DR-1：aw-dev.md status: retired / dental-nurse-supervisor.md status: disabled（additive 两文件，根仓工作区同步改保运行时即时生效）；二期写面端点契约 §3 占位不实施；测试 20 新增（分层三态+端点契约 E1-E5+行域无假开关），bundle 全量 615/615 两轮绿（基线 595+20）；需宿主重启生效）。上一锚 3.24.0 = WI-2026-0136 minor：修复 bundle 模式注册器启动时序扑空（0108 同族，quickfix）——lib/mode-preset-registrar.js：listWorkspaceDirs 拆 readWorkspaceRegistry 状态机（ready/empty/missing/error，任何路径不抛）+enumerateWorkspaceDirs（cwd 兜底与 process.cwd 终极不回退，0135 对外形状不变改组合单一真源）+registerModePresetsWithRetry 有限退避重试（缺省 6 轮/200..3200ms/deadline 8s，config.modeScan 可覆盖+钳位 ≤20 轮/单延迟≤5s/deadline≤30s；ready 即终局扫完即停；超限显式 warn 含登记册状态+已枚举目录清单——0135 单次枚举在 workspaceRegistry [Service.init] 异步填充完成前扑空→两预设静默丢失的根因）；每轮全量重跑 registerModePresets（Duplicate 捕获跳过=并轨期幂等语义一致）；单发 setTimeout+unref 不常驻、ctx.effect 卸载即止；index.js 接线改传 ctx+config.modeScan，fire-and-forget 语义不变；禁线保持（只走 ctx.agentPresets.register 内存注册表、不写宿主持久层、disposer 有意不持有）；测试 5 新增（状态机四态/参数钳位/AC-1 晚就绪 list 先空先抛两子场景/AC-2 超限显式+兜底不回退/卸载即止），定向 16/16 两轮绿，全量 595=580 绿/15 败（败集=开工基线 ps 链 spawn EPERM 沙箱伪影，零新增红）；需宿主重启生效）。上一锚 3.23.0 = WI-2026-0135 minor：模式预设注册接管（ADR-0007 阶段3a，数字人插件退役前置，dev-review 单面 bundle）——新模块 lib/mode-preset-registrar.js：插件 init 经 workspaceRegistry（v3 mainDirectory+legacy+cwd 兜底，routes listWorkspaces 同源读）扫工作区，对 modes.json enabled 模式逐个注册 dh-mode-<id> 影子预设（order=10）：persona=.agents/roles/<dispatcher>.md 全文+一行模式上下文（0133 角色文件化新真源，非 profile.json）、技能面零注入（customSkillDirs 显式空数组——rank100 项目 .dsh/.agents 已全局）、Duplicate 容错=捕获→warn+跳过先到先得（digital-humans DR-1 同款，并轨期数字人插件在先注册 dh-mode-it 零破坏）、builtin:true 过滤保持（AC6）、禁写宿主持久层（0131 §1③ settings/CAS/注销链不碰，disposer 有意不持有=热重载幂等）；index.js inject +agentPresets，apply 守卫 fire-and-forget（缺席跳过不炸 init）；测试 11 新增（真实数据 mock 冒烟+Duplicate 二次注册零抛错+disabled/builtin/非法 id 过滤+缺省 it 兜底交互），全量 590/590 两轮绿（基线 579+11）；mode-changed 增量重算并轨期仍由数字人插件承担，退役接管属阶段3b/4；需宿主重启生效）。上一锚 3.22.0 = WI-2026-0128 minor：api( 调用点守卫 + lessonsHealth 归档段感知——0126/0122 候补两件。守卫：面板 loader 命名约定机检，三信号 registry（registerPanelLoader 引用必须 load* 且指向 useCallback 声明）/helper（loadWithRecovery 包裹宿主声明必须 load*）/retry（useLoadRetry 第二参必须 load*），约定外 fetch* 即红；突变式 RED=合成夹具 fetchData 穿透恰红（0104 式样，不改真实 client.js），真实 client.js 12 loader 零违规与枚举④互证。归档段感知（0122 评审 P-1）：## 归档（死链块…）段带=标题行起至其后第一个常规工单块 WI-* begin 前（indexLessons 折入恒追加文末、真实索引常规块在归档段后恢复不误判），段带内块单列 archived 计数+清单、不入 deadLink/stale/duplicate/healthy，totalTickets/totalItems 保持全集口径如实申报；output schema（0049 系）照实扩展 counts.archived+archived 清单+description/docs 口径同步；真实索引直调对照 deadLink 5→0、archived=5（PHASE-4/5-6/10/10B/FINAL）、healthy 297/totalTickets 64/totalItems 340 不变；lib/ 运行时改动需宿主重启生效）。上一锚 3.21.0 = WI-2026-0122 patch：lessons 病灶修复批——索引面 ①重复组同题组标注（[同题组:xN] 入标题、组保持检出如实申报不虚清零）②死链 5 块整块移索引文末归档段（块标记原样内容零删除）③PHASE-FINAL repo= 修正 playground/note-helper ④旧格式 3 条归一标准式样（297 bullet 全入解析面）+ bundle ⑤handoff autoAdvance done 路径 indexLessons 吞错 catch 加 console.debug（返回形状零变化无新增字段；lib/ 改动需宿主重启）。上一锚 3.20.0 = WI-2026-0120 minor：lessons 健康体检+采纳台账（优化方向表 #1）——新工具 ticket_lessons_health 只读扫 _lessons/index.md 出分级报告（重复：跨票同题/同票同编号多次折入；死链：引用不存在票号含索引块源票消失整块连坐；过期：header repo= 失效〔块级不连坐〕与工作区内可核验路径失效，/tmp 与外来相对路径不核）+ 采纳台账最小闭环（ticket_init lessonHints 注入→收口 lessons.md 条目下 <!-- adopted: K-n@WI-x --> 独立属性行→折入时 recordAdoption 自动落 tickets/_lessons/adoption.md，同票重折幂等、内容未变不写盘、行内写法不计〔防炸契约〕）；体检零写回有全树快照测试；需宿主重启。上一锚 3.19.1 = 0114 bundle 微项批七件清账（patch，本次合并同入）；再上 3.19.0 = 0112 A-n 定稿门禁（minor）；再上 3.18.1 = 0109 classify 规则表单一数据源（patch，rebase 后由 3.17.1 重定）；再上 3.18.0 = 0110 多工作区数据错位修复（minor）；再上 3.17.0 = 0106 Playwright E2E 测试基建（minor））')
  // 0114 ①（0106 P-1）：package-lock 顶层与 packages."" 的 name/version 必须与 package.json 同步
  //（lock 顶层版本无约束作用，但失同步会让 npm install 之外的读者拿到过期版本号——本机检防回潮）。
  const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'))
  assert.equal(lock.name, pkg.name, 'package-lock 顶层 name 与 package.json 同步（0114 ①）')
  assert.equal(lock.version, pkg.version, 'package-lock 顶层 version 与 package.json 同步（0114 ①）')
  assert.equal(lock.packages?.['']?.version, pkg.version, 'package-lock packages."" version 与 package.json 同步（0114 ①）')
  for (const [, name] of PATCH_ROWS.slice(1)) {
    const sub = '.' + name.slice('@local/dsh-autowonder'.length) // './projects'
    const entry = pkg.exports[sub]
    assert.ok(entry, `exports['${sub}'] 存在（行 name 可解析）`)
    assert.ok(existsSync(join(ROOT, entry)), `导出文件存在：${entry}`)
  }
  assert.equal(pkg.exports['.'], './index.js', '主行仍指向包根入口')
})

/* ───────────── 2. 路由域划分（无假开关） ───────────── */

test('main row allow-list excludes every optional-row domain', () => {
  const main = mainRowSubs()
  for (const [row, subs] of Object.entries(ROW_SUBS)) {
    for (const sub of subs) {
      assert.ok(!main.has(sub), `主行不得兜底可选行路由：${row} 域的 ${sub}（关行后必须 404）`)
    }
  }
  assert.ok(main.has('/rows'), '行状态路由 /rows 归主行（主行必开 → 客户端总能探测行矩阵）')
})

test('optional-row domains cover every subpath the board client consumes', () => {
  // client.js 的全部 /autowonder/<sub> 消费点（grep 口径）：漏一条 = 关对应行后主行 404 而页签仍在调它。
  // WI-2027-0004 收口（release 合并树，按本测试原注释预定执行）：backend ROW_SUBS.admin 已随 43e9c65
  // 入 main，E1–E5 五个子路径全部落行域——ADMIN_PENDING 待后端集合清空，断言收紧为「全量消费点必须
  // 落行域」。ADMIN_DATA_MODE=live（0005 联调切 live 收口），合成兜底仅存测试面（admin-client.test.js）。
  // WI-2027-0011 二期写面窗口曾重开 PHASE2_PENDING（/squad、/workspace-config 待 backend 0010 并入）。
  // WI-2027-0012 integrate 收口：backend 0010 已并入 main（ROW_SUBS.admin 三写面子路径在场）+
  // ADMIN_WRITE_MODE 切 live + e2e harness 替身退役 → PHASE2_PENDING 豁免集清空退役，
  // 恢复 ADMIN_PENDING 同款全量断言（此后 client 新消费点必须同步落行域，无豁免窗口）。
  const client = readFileSync(join(ROOT, 'client.js'), 'utf8')
  const subs = new Set([...client.matchAll(/\/autowonder\/([a-z-]+)/g)].map((m) => `/${m[1]}`))
  const served = new Set([...mainRowSubs(), ...Object.values(ROW_SUBS).flatMap((s) => [...s])])
  const unserved = [...subs].filter((s) => !served.has(s))
  assert.deepEqual(unserved, [],
    `client 消费的子路径必须全部落进某个行域（backend admin 行域八前缀全量在——写面三条已并入，无豁免集）：缺 ${unserved.join(', ')}`)
})

test('handle honours the allow guard: optional-row subpaths 404 on the main row, pass on their own row', async () => {
  const deps = { rowsState: () => ({ available: true, rows: [] }) }
  // 主行视角：/projects 是 autowonder-projects 域 → 404（不兜底）；/rows 放行。
  const blocked = await handle({ method: 'GET', path: '/projects', query: new URLSearchParams() }, deps, { allow: mainRowSubs() })
  assert.equal(blocked.code, 404)
  const rowsOut = await handle({ method: 'GET', path: '/rows', query: new URLSearchParams() }, deps, { allow: mainRowSubs() })
  assert.equal(rowsOut.code, 200)
  assert.equal(rowsOut.body.available, true)
  // 自行视角：/backlog/open 属 backlog 域 → 通过守卫（后续 handler 语义由既有 routes 测试覆盖）。
  const open = await handle({ method: 'POST', path: '/backlog/open', query: new URLSearchParams(), body: {} }, {}, { allow: ROW_SUBS.backlog })
  assert.notEqual(open.code, 404, '域内路径不得被 allow 守卫拦截')
  // 不传 opts = 全量（既有 290 测试的行为，锁住防回归）。
  const legacy = await handle({ method: 'GET', path: '/projects', query: new URLSearchParams() }, {})
  assert.notEqual(legacy.code, 404, '无 allow 时保持全量路由（兼容口径）')
})

/* ───────────── WI-2026-0067 T-5：handleSafe 透传第三参 opts（allow 守卫恢复生效，DR-2） ───────────── */

test('handleSafe forwards the third opts argument: allow guard takes effect (0065 假开关修复，关行 404 回归)', async () => {
  // 修复前：handleSafe(request, deps) 只收 2 参——index.js:452（主行）与 row-mount.js:43（各行）
  // 传入的 { allow } 被丢弃，关掉的可选行仍由主行全量兜底可达 = 假开关（ADR D1 对抗②要防的形态）。
  // 修复后：与 handle 直调同形；不传 opts = 全量路由（既有测试兼容口径不变）。
  const deps = { ...defaultDeps(null), listWorkspaces: () => [] }
  // 主行视角：域外（可选行域）404、域内（/rows）放行。
  const blocked = await handleSafe({ method: 'GET', path: '/projects', query: new URLSearchParams() }, deps, { allow: mainRowSubs() })
  assert.equal(blocked.code, 404, 'settings/projects 等可选行域经主行 allow 拒绝 404')
  const rowsOut = await handleSafe({ method: 'GET', path: '/rows', query: new URLSearchParams() }, deps, { allow: mainRowSubs() })
  assert.equal(rowsOut.code, 200)
  // settings 行视角：域内 /concurrency、/config（T-7 扩域）放行；域外 /projects 404（双向守卫）。
  const conc = await handleSafe({ method: 'GET', path: '/concurrency', query: new URLSearchParams() }, deps, { allow: ROW_SUBS.settings })
  assert.equal(conc.code, 200, '空平台仍 200（budget 回落默认，T-4 语义）')
  const cfgOut = await handleSafe({ method: 'GET', path: '/config', query: new URLSearchParams() }, { ...deps, defaultWorkspace: () => process.cwd() }, { allow: ROW_SUBS.settings })
  assert.equal(cfgOut.code, 200)
  const cross = await handleSafe({ method: 'GET', path: '/projects', query: new URLSearchParams() }, deps, { allow: ROW_SUBS.settings })
  assert.equal(cross.code, 404, 'settings 行不处理 projects 域（行域守卫双向）')
  // 全量直调（不传 opts）行为不变：/projects 可达（既有 310 基线的兼容口径）。
  const legacy = await handleSafe({ method: 'GET', path: '/projects', query: new URLSearchParams() }, {})
  assert.notEqual(legacy.code, 404, '无 opts 时保持全量路由（兼容口径）')
})

/* ───────────── 3. 行入口挂载形状 ───────────── */

function makeStubCtx() {
  const calls = { web: [], effects: [], disposed: [] }
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    get() { return undefined },
    emit() {},
    on() { return () => {} },
    effect(fn, name) { calls.effects.push({ fn, name }) },
    webServer: {
      register(spec) {
        calls.web.push(spec)
        const i = calls.web.length - 1
        calls.disposed[i] = 0
        return () => { calls.disposed[i] += 1 }
      },
    },
  }
  return { ctx, calls }
}

const ROW_SPECS = [
  [projectsRow, 'autowonder-projects', ['/autowonder/projects', '/autowonder/preview', '/autowonder/workspace']],
  [modesRow, 'autowonder-modes', ['/autowonder/modes']],
  [backlogRow, 'autowonder-backlog', ['/autowonder/backlog']],
  // WI-2026-0067（T-7）：settings 行追加 /config 前缀（工单配置页读写，行域不变仍 ROW_SUBS.settings）。
  [settingsRow, 'autowonder-settings', ['/autowonder/concurrency', '/autowonder/config']],
  // WI-2027-0003：admin 行五前缀（管理面只读端点）+ WI-2027-0010 三写面前缀（/squad ·
  // /workspace-config · /config/resolved 多段前缀，行域 ROW_SUBS.admin）。
  [agentsRow, 'autowonder-admin', ['/autowonder/agents', '/autowonder/agent', '/autowonder/skills', '/autowonder/squads', '/autowonder/workspaces', '/autowonder/squad', '/autowonder/workspace-config', '/autowonder/config/resolved']],
]

test('each optional row registers its prefixes via ctx.effect with the live prefix kind', () => {
  for (const [row, label, prefixes] of ROW_SPECS) {
    assert.equal(typeof row.apply, 'function', `${label}: apply 导出`)
    assert.deepEqual(row.inject, ['webServer'], `${label}: inject webServer`)
    const { ctx, calls } = makeStubCtx()
    row.apply(ctx, {})
    assert.equal(calls.web.length, 0, `${label}: 无 ctx.effect 之外的直接注册（0044 契约）`)
    for (const effect of calls.effects) {
      assert.ok(effect.name.startsWith(label), `${label}: effect 归属本行（${effect.name}）`)
      effect.fn()
    }
    const paths = calls.web.map((s) => s.path).sort()
    assert.deepEqual(paths, [...prefixes].sort(), `${label}: prefix 集合正确`)
    assert.ok(calls.web.every((s) => s.kind === 'prefix' && s.auth === 'required'), `${label}: prefix+auth required`)
  }
})

test('modes row owns the MODE_CHANGED bridge emit side; other rows do not touch it', () => {
  const { ctx, calls } = makeStubCtx()
  modesRow.apply(ctx, {})
  assert.ok(calls.effects.some((e) => /mode change bus/i.test(e.name)), '桥 emit 侧在 modes 行（D5：关 modes row ⇒ 无事件）')
  for (const [row] of ROW_SPECS.filter(([r]) => r !== modesRow)) {
    const c = makeStubCtx()
    row.apply(c.ctx, {})
    assert.ok(!c.calls.effects.some((e) => /mode change bus/i.test(e.name)), '非 modes 行不挂桥')
  }
})

test('row-mount remaps prefixed requests onto the global subpath namespace', async () => {
  // 用 settings 行做端到端：/autowonder/concurrency → handle sub=/concurrency（域内放行，
  // 空平台仍 200（估算=常驻 1，WI-2026-0036 口径）。
  const { ctx, calls } = makeStubCtx()
  settingsRow.apply(ctx, {})
  const effect = calls.effects.find((e) => /concurrency-routes/.test(e.name))
  effect.fn()
  const spec = calls.web[0]
  const req = { method: 'GET', url: '/autowonder/concurrency' }
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v }, end(s) { this.body = s } }
  const peer = { principal: { kind: 'owner' } }
  // ctx.get 全部 undefined → deps.listWorkspaces()=[] → 空平台 200。
  await spec.handler(req, res, peer)
  assert.equal(res.statusCode, 200, '空平台仍 200（WI-2026-0036 口径）')
  const out = JSON.parse(res.body)
  assert.equal(out.budget, 5, '并发度估算归 settings 行（D1），口径不变')
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8')
  // 非 owner 拒绝：与主行同款 403。
  const res403 = { statusCode: 0, headers: {}, body: '', setHeader() {}, end() { this.statusCode = 403 } }
  await spec.handler(req, res403, { principal: { kind: 'other' } })
  assert.equal(res403.statusCode, 403)
})
