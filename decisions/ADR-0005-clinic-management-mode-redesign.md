# ADR 草案 — WI-2026-0075 口腔科管理模式重设计：载体语义+流水线+数字人阵容

> 状态：Proposed（待需求方拍板）· 规模 M — 跨 modes.json/squads/三岗档案/两插件展示层，零实现代码 · 技能 tech-design-planning（设计阶段只读）
> 项目指令：已读工作区 AGENTS.md——患者隐私红线（visit-id）维持；本设计全部为文本/配置/档案改动，不涉及插件卸载与 ~/.dsh 删除（回收为只读拷贝）。无冲突。
> 编号：DR=设计风险，A=待需求方确认。决策载体五问（D1-D5），完整性优先于 M 篇幅基线（0022 先例）。
> 修订 v2：需求方拍板 **A-7 调度纯化原则**（2026-12-27）已并入 D2/D3/D5——调度员只保留流程/编排技能，领域知识全部下沉执行岗（参照系：aw-dispatcher 仅持 sdlc-pipeline 一本流程手册）。
> 修订 v3：**A-2 已拍板**——执行岗定名「门诊运营主管」（需求方确认「运维」系笔误，单一口径；id=head-nurse 保留）；新增 **A-8 办公产物岗定位**分叉（需求方两模型，对抗论证后交终拍）。
> 修订 v4：**A-9 已拍板**——内置数字人显示名命名规约 = {模式短名}-{名称}，全量映射表 12 项（见 A-9 节）；0078 票范围由「三岗更名」扩为「全内置数字人命名调整」，规模重估 S→M。
> 修订 v5：需求方**整包拍板**（A-1/A-3~A-6/A-8 全按推荐，A-8=模型乙）+ 新增 **A-10**（口腔科管理模式新增纯调度岗，老总与调度职责分离，设计见 A-10 节）。0075 已 close，本版为 close 后追加拍板修订——归档 ADR-0005 以 v5 为准；拆票表按在途实况（0076/0077 已开）重排。

## 现状实证（只读）

1. **模式配置**（modes.json:45-72）：id=nurse、name=「护士主管模式」、dispatcher=dental-director、roles=[dental-director, head-nurse, ppt-expert]、roleBindings pm→老总 / architect→护士长 / reviewer→老总 / release→老总、squads=[nurse-mgmt]、carrier={type:"management-deliverables", note:"docx/xlsx/pptx→outputs/nurse/；患者数据零出现（visit-id）；对外发布前需合规审查"}、entry=诊所会话/IM。modes.json 为 git **未跟踪**运行时配置（改配置不走分支提交，0029 release 数据动作先例）。
2. **carrier.type 是自由字符串**：validateMode 只硬校验 sizeBasis（mode-store.js:157-162），type 无枚举、无逻辑消费（ticket-store.js:358-364 carrierSizeBasis 只认 sizeBasis）；缺省兜底 type='ticket'（mode-store.js:47）。
3. **「病例档案」化石分布（三处，均在活文档/活代码）**：①配置页模式表单「载体类型」placeholder='case-file'（client.js:1161）；②同表单「调度人格」placeholder='dental-nurse-supervisor'（client.js:1152）——引导指向**已停用**数字人；③MODES.md 模式②「v1 临床病例载体（case file）降级为未来扩展 V-G」。历史工单标题（0029「nurse-case 载体」）属档案不追溯。**模式卡列表当前不展示 carrier**（tags 仅 squads+disabled，client.js:1171-1174），载体只在编辑表单可见。
4. **流水线**（squads/nurse-mgmt.yaml:1-18）：clarifying→design+plan→reviewing→releasing；机器键 pm/architect/reviewer/release（STEP_ROLE 8 键白名单，ticket-store.js:44——**加新步骤=动共享状态机代码**）；打回 ≤2 轮为文本纪律（loadSquads 不解析扩展键，机制化刻意另票）。ppt-expert 不绑步骤，仅经老总 delegationTargets 进入初稿协作。
5. **三岗现役**：dental-director（1 技能 nurse-management-dispatch）、head-nurse（六技能 880–1147 字符/份）、ppt-expert（零本地技能，复用全局 ppt-design-mastery，0029 拍板）。档案在仓 digital-humans/profiles/，运行时同步 ~/.dsh/digital-humans/。
6. **已停用 dental-nurse-supervisor**：**仅存运行时 ~/.dsh**（仓 profiles/ 13 目录无它，无版本管理），enabled=false，档案+三技能+三 references 完整：SKILL.md 2278/3178/2091 **字符**（工单盘点口径=字符；UTF-8 字节实为 5018/6432/4665），references 1714/2401/1712 字符——**全部远低于技能预算 8192 字符/份**。两份 instructionFiles（排班与科室规则.md / DENTAL_RULES.md）**悬空**（仓与 ~/.dsh 均无实体文件）。
7. **重叠对照**：dental-scheduling↔nurse-scheduling、dental-training-sop↔nurse-training-program、dental-ops-analytics↔clinic-operations-analytics。停用版=**工具链专家知识**（Python 硬/软约束求解、无解冲突零静默违规、权威标准检索溯源、WPS 兼容经典公式红线、交付必检）；现役版=**流水线纪律**（进入/退出条件、evidence 交接、V-D 脱敏、V-C 可复算、不越权签发）——**互补非重复**。
8. **零冲突前提**：无在途票；0062 系（0071/0072/0073）与 0065/0066/0067/0074 全 done；**0068/0069/0070 未开票**——ADR-0004 列入 0069 的「AGENTS.md 数字人入口指引更新」（现仍指向已停用的 dental-nurse-supervisor）尚未执行，本 ADR 拆票吸收。
9. **dental-director 技能构成（调度纯化视角，A-7 依据）**：nurse-management-dispatch 实测 **1783 字符**（3911 字节），五节中仅「§1 经营三线框架」（医疗质量线/经营线/团队线领域坐标系）为领域知识，§2–§5（调度约定/迭代上限/独立复核/签发）为流程纪律——对照 aw-dispatcher「全身只有 sdlc-pipeline 一本流程手册」，本模式调度员持「流程+领域」一册半，未对齐。
10. **办公产物岗事实（A-8 依据）**：ppt-expert **零本地技能**，PPT 工艺=全局技能 ppt-design-mastery+PPT Studio 工具链（任何数字人可加载，非岗位专属资产）；IT 侧两处可达机制实测均不含它（aw-dispatcher delegationTargets=[aw-pm,aw-dev,aw-reviewer,aw-qa,aw-release]；it.roles 八岗无 ppt-expert）——IT 流水线内调用任何办公岗均需动 IT 配置，撞硬约束「IT 模式与其数字人零改动」；head-nurse 六技能合计 5908 字符，预算口径=**每份** ≤8192（0046 先例为单技能文件 14293 超线瘦身，非总和）；0072 用量页改动面恰 ticket-usage/plugin/{client.js,package.json,test}、读 ~/.dsh 会话日志，与数字人名册/preset 零耦合（0072 evidence 自证「ticket-usage 零交集」）。
11. **数字人名册与旧显示名（A-9 依据）**：仓内 profiles/ 13 目录+运行时停用 1（dental-nurse-supervisor，enabled=false）=**启用 13 个**；aw-dev 显示名「内部·开发工程师」不在更名表（待退役 0070，A-9 明示不更名）→ 更名 **12 项**。9 个 IT 岗现役显示名逐项实测（「内部·交付调度员」…「UI 设计师」）与 A-9 映射表旧名完全吻合，无编造。

## D1 载体语义与命名

**方案 A（推荐）——type 值不动，清化石+定中文展示口径**：
- type=management-deliverables **保留**：语义已对（管理交付物），且无代码消费，改值零功能收益；
- 化石清理：两处 placeholder（case-file→management-deliverables；dental-nurse-supervisor→aw-dispatcher 类通用示例）+MODES.md 模式②更名段；
- 载体中文：模式卡 tags 加一枚载体标签，已知 type→中文映射（ticket→工单载体 / decision→决策载体 / management-deliverables→**管理交付物**），未知 type 原样回显——纯展示层一处小改，载体从「只在表单可见」变为「卡上一眼可见」（正中需求方关切）；中文只进展示，不进配置。

**方案 B——type 改值**（如 clinic-management）：仅审美收益，需同步 note/文档/展示，成本>收益。
**方案 C——type 存中文**（「管理交付物」直接入库）：type 是 slug 风格机器字段（与 ticket/decision 同族），中文化破坏清单一致性。

**对抗（对 A）**：①「placeholder 自由输入无所谓」——驳：需求方刚因「病例档案」产生误解，化石即误解源头；②「加 carrier.label 字段更好」——驳：label 是配置结构变更（校验+表单+卡三处联动），映射表仅 3 已知值+兜底，更轻。
**裁决**：A。中文名「管理交付物」交需求方过目（A-1）。

## D2 流水线重设计

**方案 A（推荐）——四步骨架保留+产物线判定表细化（零代码）**：
- 骨架不动：两层迭代（拆解→初稿→消化→签发）经 0029 试点实证；加/改进新步骤=动 STEP_ROLE 共享状态机，跨模式回归，违背最小变更；
- 细化一：**产物形态判定表**写进 dental-director 调度技能（下表），含「一票一产物」纪律（排班+培训=两张票，防单票混产物）；判定表是**编排路由**（产物→岗→技能，与 aw-dispatcher `sdlc-pipeline` 场景路由同性质，A-7 允许调度员持有），表内验收要点只留一句，领域细节以引用指向执行岗技能；
- 细化二：数据类产物（排班/分析）clarifying 拆解任务单必填「来源结构表」（现役分析技能已有纪律，升级为拆解必填项）；
- 细化三：培训/汇报 PPT **双段协作显式化**——内容初稿（head-nurse：大纲+数据+考核档案）→ 版式初稿（ppt-expert，经老总 delegation）→ 老总消化一轮覆盖两稿（现状仅 profile 一句话提及，未成文）；
- 多轮迭代：**不需要新机制**——「reviewing 打回回 design+plan」已是多轮循环，≤2 轮上限保留；rounds 机制化按 yaml 原注记另票。

| 产物线 | 初稿（design+plan） | 协作 | 签发（releasing） |
|---|---|---|---|
| 排班表 xlsx | head-nurse（合并后排班技能） | — | 老总 |
| 培训计划 / SOP docx | head-nurse（合并后培训技能） | — | 老总 |
| 培训 / 汇报 PPT pptx | 内容=head-nurse；版式=ppt-expert（delegation）〔A-8 选乙则简化：内容+版式同岗一次产出〕 | 老总一轮消化 | 老总 |
| 运营分析报告 xlsx/docx | head-nurse（合并后分析技能） | — | 老总 |
| 营销建议 docx | head-nurse（marketing-mining-compliance） | — | 老总（V-E 页脚） |

**方案 B——重构流水线**（给 ppt-expert 设正式步骤）：STEP_ROLE 8 机器键固定（ticket-store.js:44），为一条已工作的 delegation 通路付出共享状态机代码成本，不划算。
**方案 C——迭代机制化**（rounds 进 yaml）：loadSquads 不解析扩展键（yaml:4-5 原注记），另票。

**对抗（对 A）**：①「判定表冗余，老总自由裁量即可」——驳：PPT 协作路径现状未成文，隐式约定显式化正是本票价值，且「一票一产物」可核对；②「产物多了该上并行步骤」——驳：一票一产物+多票并行已是并行结构，无需流水线重构。

## D3 数字人阵容

**阵容处置（A-2 已定名、A-8 定规模）**：
- **dental-director：保留+技能纯化瘦身（A-7 已拍板）**。「口腔部门老总」是经营站位（管理系），无护理系问题（A-3）；title/description/persona/技能中「护士模式」字样全量改「口腔科管理模式」；技能 nurse-management-dispatch 更名 clinic-management-dispatch（技能=目录+frontmatter 改名，**零注册代价**，引用处同步）。**纯化口径**：剥离「§1 经营三线框架」（领域坐标系，原文下沉执行岗 references 作为初稿依据）；保留纯调度流程——拆解任务单结构模板（四问）、派工、评审流程、签发、V-A 站位 / V-B 迭代上限 / V-C 独立复核 / V-D 脱敏 / V-E 营销红线；预估 1783→约 1400 字符内，与 aw-dispatcher「只有 sdlc-pipeline 一本流程手册」同标准（双模式调度员对齐）。职责不变（拆解/消化/签发）。
- **dental-director：保留+技能纯化瘦身（A-7 已拍板）**。「口腔部门老总」是经营站位（管理系），无护理系问题（A-3，显示名按 A-9 规约演进为组合名「口腔科管理-老总」——A-3「保留老总岗位名」在新规约下的演进，非推翻）；title/description/persona/技能中「护士模式」字样全量改「口腔科管理模式」；技能 nurse-management-dispatch 更名 clinic-management-dispatch（技能=目录+frontmatter 改名，**零注册代价**，引用处同步）。**纯化口径**：剥离「§1 经营三线框架」（领域坐标系，原文下沉执行岗 references 作为初稿依据）；保留纯调度流程——拆解任务单结构模板（四问）、派工、评审流程、签发、V-A 站位 / V-B 迭代上限 / V-C 独立复核 / V-D 脱敏 / V-E 营销红线；预估 1783→约 1400 字符内，与 aw-dispatcher「只有 sdlc-pipeline 一本流程手册」同标准（双模式调度员对齐）。职责不变（拆解/消化/签发）。
- **head-nurse：定名「门诊运营主管」（A-2 已拍板），显示名按 A-9 组合为「口腔科管理-门诊运营主管」**。论证记录：案甲（护理系）保留「护士长」——诊所真实岗位名、零改名成本；案乙（管理系）更名——贴合需求方「管理的工作」导向，终拍取案乙。落地：id=head-nurse 保留（同 D4 逻辑）；显示名/title/avatar badge（「护」→「管」）/description/persona 全量更名；六技能重定位为「运营主管管辖的质控与培训事务」消解头衔与护理专业属性的错位；技能名是否同步去 nurse 前缀随 A-5（条件已激活，仍待拍板）。
- **ppt-expert：定位待终拍（A-8 两模型对抗，见下节）**——模型甲更名扩域「办公产物专家」三岗保留，模型乙停用+技能直赋运营主管三岗→两岗。
- **扩编：不扩**。反方驳「加前台/店长岗」：三岗已覆盖拆解/执行/汇报闭环，扩编增调度成本无新产物线；将来需要时按 roleBindings 配置加岗即可（配置变更非架构变更）。

**三份成熟技能回收——并入 head-nurse，合并式回收（非拷贝）**：
前提事实：资产只在 ~/.dsh 运行时无版本管理——回收同时把三技能+references 纳入仓与 git，是本票额外收益；停用档案维持 enabled=false 不删（ADR-0004 名册纪律，A-6）。

| 现役（保留骨架） | 停用（吸收精华） | 合并后 | 预算（≤8192/份） |
|---|---|---|---|
| nurse-scheduling（927） | dental-scheduling（2278） | 新 nurse-scheduling ≈2600 字符 | 富余 |
| nurse-training-program（991） | dental-training-sop（3178） | 新 nurse-training-program ≈3200 字符 | 富余 |
| clinic-operations-analytics（1147） | dental-ops-analytics（2091） | 新 clinic-operations-analytics ≈2400 字符 | 富余 |

- **吸收（硬价值专家知识）**：①排班——Python 硬/软约束求解、**无解冲突零静默违规**（报告冲突定位+2–3 套最小调整方案）、WPS 兼容经典公式红线（禁 XLOOKUP/LET/LAMBDA）、.xls 先转换、交付必检（recalculate/render）；②培训——**权威标准检索溯源纪律**（WS/T 506/313/367/512、卫健委/CSA 优先级、【本院待核定】【待核实】红线，零编造）、受控文件 SOP 结构（受控抬头/修订记录）；③分析——**脏数据体检清单**（小计行剔除/单位/退费负值/重复记录）、100% 勾稽核账、KPI 补全（椅位利用/人效配比反哺排班）。
- **裁剪（与流水线模式冲突的单岗直连语义）**：「接管已打开 WPS 窗口实时改稿」（初稿应交 evidence，非交互接管）；「排班规则沉淀到工作区文件」（规则实体从未存在，与悬空 instructionFiles 同源——规则改存工单 evidence，模板以 references/rules-template.md 随迁）；**培训 PPT 制作分支整段删除**（PPT 归 ppt-expert，留一句路由）。
- **保留**：现役流水线纪律全文（进入/退出条件、evidence 交接、V-D 脱敏、V-C 可复算、不越权签发）。
- **领域知识下沉（A-7）**：dental-director §1 经营三线框架原文（约 430 字符）下沉为 head-nurse 共享 `references/clinic-three-lines.md`；合并后三技能在「输入与口径」节各加一行三线归属引用作初稿依据（排班/培训→团队线，分析/营销→经营线，院感/质控→医疗质量线）——方法论零丢失、原文零重复。
- **references 处理**：rules-template.md（1714）随迁排班；dental-kpi-framework.md（1712）随迁分析；sop-and-ppt-structure.md（2401）随迁培训但删 PPT 半段；新增 clinic-three-lines.md（≈430，源自老总技能剥离段）。合并稿逐条对账表（吸收/裁剪/保留/下沉）为必交证据（DR-1）。

**对抗**：①「原样拷入省工」——驳：同岗双技能覆盖同一任务域，触发描述冲突+双份预算，合并才是真回收；②「dental 版更厚应以它为主干」——驳：现役纪律是流水线守卫（丢=破坏 V-B~V-E 纪律链），dental 版还含直连语义，工具链知识依附现役骨架才正确；③「培训 PPT 分支迁给 ppt-expert」——驳：ppt-expert 零本地技能是 0029 拍板原则，视觉已由全局技能覆盖，知识大纲属 head-nurse，分工不变；④「三线框架是老总拆解坐标系，调度员没了拆不准」——驳：拆解的**结构框架**（四问任务单模板）保留在调度技能，三线只是**领域坐标系**；执行岗接任务单按线归位出初稿，评审流程仍可要求「说明主线条与牵连线条」（流程要求≠持有方法论）——A-7 拍板即此分界。

## A-8 办公产物岗定位（需求方两模型，对抗论证待终拍）

需求方要点：①PPT 专家应是通用数字人，能适配不同领域（IT 文档也可交它）；②甚至不叫 PPT 专家——就是 Word/Excel/PPT 领域专家；③或像旧护士主管直操 WPS 那样把 WPS 技能直接赋予门诊运营主管，少一个 PPT 专家。

**模型甲（通用办公专家）——ppt-expert 更名扩域「办公产物专家」（Word/Excel/PPT 全栈），三岗保留**：
- 兑现路径实证：IT 流水线内调用需动 it.roles 或 aw-dispatcher delegationTargets（实测均不含 ppt-expert）→ **撞硬约束「IT 模式与其数字人零改动」，不可达**；「全模式通用」实际只剩直接对话/需求方直呼——此路径现状已可用，扩域边际收益≈文案；
- 优点：专职专注、汇报产物质量线独立人格化；与需求方「通用办公专家」命名诉求对齐；改动面最小（纯文案）；
- 缺点：产物域切割变碎——docx/xlsx 本就由运营主管产出（六技能产物模板全是 xlsx/docx），扩域后同形态产物两岗都能出，判定表按形态切两岗；「专家」无知识护城河（零本地技能）；「少一个角色」诉求未满足。
- 甲案内建议：id 保留 ppt-expert 仅改显示名与扩域文案；IT 侧零改动口径写死（延展=直呼可用）。

**模型乙（技能直赋，推荐）——取消 PPT 专家，office 产物能力并入门诊运营主管，三岗→两岗**：
- 做法：ppt-expert toggle 停用（可逆不删档，同 dental-nurse-supervisor 先例）；PPT 工艺三行（加载全局 ppt-design-mastery、PPT Studio 工具链、ppt_audit+render_preview 不过不交）并入运营主管 guardrails+薄技能一份（≈1200 字符，预算富余）；nurse.roles 3→2；判定表 PPT 行简化为同岗一次产出——现 ppt-expert persona 明说「不发明内容，内容来自运营主管分析」，兼任后内容与版式同岗，少一轮两岗交接；
- 预算口径澄清（要点①）：8192 是**每份技能**预算非六技能总和（0046 先例=单技能文件超线）；合并回收后六份各自 880–3200 字符全部富余；真实成本=按任务单加载的上下文增量≈一份薄技能；
- 质量/专注度（要点②）：第七域专注度稀释是真实风险——缓解=审计纪律硬内建（guardrails「ppt_audit+render_preview 不过不交」）+老总 V-C 独立复核/reviewing 打回兜底；旧单岗直操实证：dental-nurse-supervisor 三技能即 docx/xlsx/pptx 产出工艺，其停用原因=三岗覆盖后冗余（ADR-0004 名册治理节），**非质量问题**——反向支持综合岗兼办公产出可行；
- 旧直操 WPS 教训（要点⑤）：并入的是**产出工艺**，不是「接管已打开 WPS 窗口」交互语义（v2 已裁剪；直呼场景运营主管用 mcp__wps 接管自然可用，流水线场景守 evidence 纪律——两场景分写）；当年单岗无拆解/评审/签发闭环，现两岗阵容闭环完整；
- 0072 用量页（要点④）：两案均零影响——用量页读 ~/.dsh 会话日志，与数字人名册/preset 零耦合。

**裁决建议：模型乙**。理由链：①PPT 产出能力无岗位专属资产，「专家岗」独占价值仅人格专注度，流水线已有老总复核+打回兜底；②产物域按形态统一到运营主管，判定表一列到底，消除甲案同形态两岗重叠；③直接满足「少一个 PPT 专家」；④甲的「全模式通用」IT 流水线内撞硬约束不可达、直呼场景乙等价可达——核心卖点不成立；⑤旧单岗产出能力被实证。**保留条件**：需求方若把「专职汇报产物人格」看得重于阵容精简，则取甲（成本=纯文案+判定表两行切割，无大害）——交终拍。
**终拍结果（2026-12-27）：模型乙，全按推荐通过**——PPT 工艺内建与 ppt-expert 停用落 0078；A-9 映射表 ppt-expert 行随之作废（停用不更名），DR-6 ②消除。

## A-9 内置数字人显示名命名规约（已拍板）

**规约**：显示名 = {模式短名}-{名称}（连字符）。模式短名：IT 模式=「IT」，口腔科管理模式=「口腔科管理」。**边界**：presetId（dh-<id>）、delegationTargets、skills、数字人 id 一律不动，仅 profile.json `name` 字段+persona/title/description 内旧名引用同步；看板与数字人选择器显示为档案驱动（读 profile.name），运行时同步后自动更新，零插件代码改动。停用的 dental-nurse-supervisor 不更名（A-6）；aw-dev 待退役（0070）不更名。

全量映射表（启用 13 个中更名 12 项；旧名经 profile.json 实测逐项核对）：

| id | 旧显示名 | 新显示名 |
|---|---|---|
| aw-dispatcher | 内部·交付调度员 | IT-交付调度员 |
| aw-pm | 内部·产品经理 | IT-产品经理 |
| frontend-dev | 内部·前端工程师 | IT-前端工程师 |
| backend-dev | 内部·后端工程师 | IT-后端工程师 |
| aw-reviewer | 内部·代码评审员 | IT-代码评审员 |
| aw-qa | 内部·测试工程师 | IT-测试工程师 |
| aw-release | 内部·发布工程师 | IT-发布工程师 |
| aw-architect | 内部·技术架构师 | IT-技术架构师 |
| ui-designer | UI 设计师 | IT-UI设计师 |
| dental-director | 口腔部门老总 | 口腔科管理-老总 |
| head-nurse | 护士长 | 口腔科管理-门诊运营主管 |
| ppt-expert | PPT 专家 | 口腔科管理-PPT专家〔**仅 A-8 终拍选甲时生效**；选乙则停用不更名，同停用档案纪律〕 |

- **A-3 演进注**：「口腔部门老总→口腔科管理-老总」是 A-3「保留老总」在新规约下的组合名演进（岗位名保留、前置模式短名），非推翻。
- **用字注（DR-6）**：派工消息映射表中 head-nurse 新名两度写作「门诊运维主管」，按 A-2 勘误口径收敛为「门诊**运营**主管」落版；若需求方确认改用「运维」一词再全量替换。
- **用字注更新（2026-12-27 终局）**：需求方已书面确认「运维」系笔误、定名「门诊**运营**主管」终局（原话：笔误，就要门诊运营主管）——落版口径即终局，无需再确认；DR-6 ①关闭。
- **规模联动**：0078 由「三岗更名（S）」扩为「全内置数字人命名调整（12 项档案+引用面+运行时同步）」，重估 **M**。

## A-10 口腔科管理模式新增纯调度岗（已拍板：老总与调度职责分离）

需求方架构指令：「调度岗需要新增」「老总岗是纯粹的业务管理岗位，调度是一个纯粹的数字人」。0075 已 close，本节为 close 后追加拍板（ADR-0005 归档以 v5 为准）。

**职责分离表**：

| 职责 | 归属 | 载体 |
|---|---|---|
| 接需求 / 按模式开票 / 流程推进 / 催办 / 轮次台账（V-B 程序纪律） | **新调度岗** | clinic-management-dispatch 流程册（自 0077 纯化产物迁移） |
| 拆解任务单结构模板（四问） | 新调度岗（结构）+ 老总（业务内容：产物形态/验收标准定义） | 模板 + clarifying 棒 |
| 高维度业务拆解 / 评审打回意见 / 提炼总结 / 终审签发（V-C 独立复核） | **老总（重定位=纯业务管理岗）** | 新业务册 clinic-business-review |
| 三线框架：原文=执行岗初稿依据（A-7 已下沉 references）；评审检验点=按线检查单（引用不复制） | 执行岗 references / 老总业务册 | 分别持有，零重复 |
| V-A 站位话术 / V-D 脱敏 / V-E 营销合规 | 各岗 guardrails（不变） | 档案 |

**新调度岗档案设计**：
- id=`clinic-dispatcher`（**新增档案**，preset 自动派生 `dh-clinic-dispatcher`——非 A-9 更名路径）；显示名「口腔科管理-调度员」（A-9 规约）；title「口腔科管理模式调度岗 · 流程编排 · 派工催办」；
- avatar：preset=assistant、badge=「调」、color=#2B6CB0；order=19（工作台排序先于老总 20——入口人格优先）；
- capabilities：delegation=true（派工老总/运营主管）、planning=true、office=false（不产文件）、webSearch=false、schedule=false；delegationTargets=["dental-director","head-nurse"]；
- 技能=流程册（迁移+裁剪后 ≈1000–1200 字符，预算富余）：接需求→开票→组装任务单（四问结构+老总业务定义）→派工→流程核验（格式完整性/来源标注齐套——**非业务判断**）→催办→轮次台账→超限升级需求方；站位声明「调度员是流程数字人，不做业务判断」；
- starterPrompts：「接一个排班需求走口腔科管理模式」「现在到哪一步了」「帮我把初稿催一下」。

**老总技能再瘦（接力 0077，文件边界）**：0077 产出纯化版 clinic-management-dispatch（挂老总名下）→ 0080 把流程册整体迁移至新调度岗 skills/，同时拆出业务段（V-C 独立复核/终审签发标准）与三线评审检验点，另立老总业务册 **clinic-business-review**（≈900–1100 字符）；V-B 轮次上限随流程册归调度岗。

**绑定与流水线（nurse-mgmt.yaml 零改动论证）**：modes.json nurse 条目仅两处变——`dispatcher: dental-director→clinic-dispatcher`；`roles: [dental-director,head-nurse,ppt-expert]→[clinic-dispatcher,dental-director,head-nurse]`（A-8 乙案 ppt-expert 出、新岗进，池仍 3）。roleBindings 四步绑定**全部不变**（clarifying/reviewing/releasing 仍老总=业务拆解/评审/签发；design+plan 仍运营主管）——调度岗是 dispatcher（会话层接需求/派工/催办），不占步骤机器键，与 aw-dispatcher「不占 IT 步骤键」同构。桥联动：dispatcher 改指后模式预设 dh-mode-nurse 的 shadow 档案自动切换为新调度岗（modeShadowProfile 继承 dispatcherFull，mode-presets.js:69-87），模式会话入口人格变调度员；老总保留 dh-dental-director preset 可直呼。

**对抗**：
- 反方①「老总兼调度已在工作，为何加岗」——驳：兼岗正是 A-7 所治「流程+领域一册半」病灶的根源；需求方架构指令明确分离；分离后与 aw-dispatcher 参照系同构（全身一本流程手册）。
- 反方②「让 aw-dispatcher 跨模式兼任」——驳：MODES.md 解耦原则「数字人在任何模式里都是纯角色池成员」；aw-dispatcher persona 是 IT 语境（任务包/分支/TDD 话术），兼任会把 IT 话术带进口腔科会话；调度岗是口腔科管理的模式岗位，不是 IT 岗兼职。
- 反方③「多一岗多一份调度成本」——驳：调度岗承接的是原老总已承担的流程职责（净转移非新增叠加）；dispatcher 独立后老总 delegation 可关（纯业务岗不再派工），职责链更短。
- 反方④「调度岗该入 roleBindings 占 clarifying 棒」——驳：clarifying=业务拆解（老总业务判断）；调度岗的接需求/开票是会话层 dispatcher 职能。

**阵容终态（三岗全组合名 + 一停用）**：

| 显示名 | id | 职责 | 状态 |
|---|---|---|---|
| 口腔科管理-调度员 | clinic-dispatcher | 纯流程：接需求/开票/派工/催办/轮次台账 | **新增** |
| 口腔科管理-老总 | dental-director | 纯业务：拆解/评审/签发 | 重定位 |
| 口腔科管理-门诊运营主管 | head-nurse | 执行：六域产物（PPT 工艺内建，A-8 乙案） | A-2/A-8 落版 |
| 口腔科管理-PPT专家 | ppt-expert | — | **停用（A-8 乙案，可逆不删档）** |

## D4 模式名与 id

**显示名**：「口腔科管理模式」确认（需求方原话点名）。
**id=nurse：保留（推荐）**。①内部稳定标识：工单 frontmatter mode 字段、历史 nurse 票（0029）数据、预设 id dh-mode-nurse（modeShadowId=f(mode.id)，mode-presets.js:33）全部引用；②更名=预设重注册（旧预设残留需注销重建，会话快捷入口断，恢复扫描只兜底重建不保引用）；③历史票按 mode=nurse 存档，更名需迁移或双读；④id 无用户可见面，显示名承担全部语义。更名唯一收益=语义洁癖，成本>收益。
**对抗（对保留案）**：①「nurse 字样持续引新人误解」——驳：MODES.md 一句沿革注记（「id=nurse 系历史沿革，语义=口腔科管理模式」）即消解；②「将来开第二个口腔科模式时挡路」——驳：届时新开 id、存量退役另票，现在预支改名无必要。
**产物目录**：outputs/nurse/ **随 id 保留**（目录名=模式 id，与上同逻辑；现无实际签发产物，目录未创建）；若更名 outputs/clinic-mgmt/ 需同步 5 处文本引用——交 A-4，推荐保留。

## D5 实现拆票表

**零冲突核验**：无在途票；本组票改动面=modes.json（未跟踪运行时配置）+squads/nurse-mgmt.yaml+三岗档案+MODES.md/AGENTS.md/GUIDE+autowonder-bundle 仅配置页 ModesPanel 词表两处展示层小改（**非** 0062 重设计的看板/用量页）→ 与 0062 系**零文件面冲突**。

| 票（建议编号，开票按实际顺序分配——ADR-0004 校正先例） | 内容 | squad | size | 依赖 |
|---|---|---|---|---|
| 0076（T1） | 配置改名+化石清理：modes.json name→口腔科管理模式+note 复核、nurse-mgmt.yaml 头注、MODES.md 模式②更名段+id 沿革注记、autowonder-bundle 两处 placeholder 清理+模式卡载体中文标签映射（两语言词表+mode-client 测试同步） | dev-review | S | **在途 implementing** |
| 0077（T2） | 技能回收合并+调度纯化：三对技能合并入 head-nurse（对账表+references 迁移裁剪+悬空 instructionFiles 清理+三线框架下沉 references）、dental-director 技能纯化瘦身（A-7：剥离领域段留纯流程册 clinic-management-dispatch）+产物判定表 | dev-review | M | **在途 reviewing（4 个未核销编号）**；范围按 v4 任务包执行，A-8 乙案/A-5 增量不在内 |
| 0078（新） | A-8 乙案+A-5 落版：PPT 工艺内建运营主管（guardrails 三行+薄技能 clinic-deck-production ≈1200 字符）+技能名去 nurse 前缀（nurse-scheduling→clinic-scheduling、nurse-training-program→clinic-training-program，引用处同步）+ppt-expert toggle 停用（可逆不删档） | dev-review | S | 0077 核销后；若其评审意见已覆盖则随返工合并 |
| 0079（原 T3） | **A-9 全内置数字人命名调整（12 项映射表）**：各 profile.json name+title/description/persona/extraInstructions/starterPrompts 旧名引用同步（IT 九岗「内部·×」→「IT-×」、口腔科组合名）+~/.dsh preset 运行时同步；ppt-expert 停用后 nurse.roles 3→2 | dev-review | **M** | 可与 0077 并行；先于 0080（modes.json 串行） |
| 0080（新，A-10） | 新调度岗落地：档案创建（clinic-dispatcher/口腔科管理-调度员/avatar assistant·badge 调/order 19/capabilities）+流程册 clinic-management-dispatch 自老总名下迁移（V-C/签发业务段拆出留老总）+老总新业务册 clinic-business-review+modes.json dispatcher 改指+roles 换血（ppt-expert→clinic-dispatcher）+nurse-mgmt.yaml 头注+运行时 preset 同步 | dev-review | M | 0077+0078（modes.json 与 0079 串行） |
| 0081（原 T4） | 文档与入口收口：AGENTS.md 口腔科入口改指新调度岗（**吸收已列未开的 0069 文档票该项**）+CHARTER §5 岗位表加调度岗+AUTOWONDER_DSH_GUIDE/MODES.md 模式②（调度人格与入口人格变更说明）+活文档「护士主管模式/case-file/旧显示名」残留 grep 清零（历史工单/ADR 档案不追溯） | quickfix | S | 0079+0080 |

编号说明：v4 表建议号 T3=0078/T4=0079 已被实际开票序占用（0076/0077 在途），v5 重排：A-8/A-5 增量→0078、命名调整→0079、A-10→0080、收口→0081；开票按实际顺序分配（ADR-0004 校正先例）。
衔接（0076/0077 在途）：0076 范围不受 A-10 影响（先行不变）；0077 纯化产物 clinic-management-dispatch（老总名下）是 0080 的迁移源——0080 在 0077 核销后接力，不改在途任务包；0077 评审 4 个未核销编号若涉及 v5 新拍板可随返工一并核销，否则留 0078 落版。
验证方式：0076=autowonder-bundle npm test+看板模式页回读+桥重算 preset 描述；0077=wc -m 技能 ≤8192+对账表评审+manage_digital_humans get 冒烟；0078=PPT 工艺三行在档断言+技能旧名 grep 清零+停用态核验；0079=A-9 十二项映射逐一断言+presetId 零变动断言+看板/选择器显示新名冒烟；0080=新岗 preset 注册断言+调度岗技能零业务判断/老总技能零流程机制双向 grep+模式预设描述含调度员；0081=残留 grep 清零报告。

## 待需求方拍板（分叉清单）

**已全部拍板（2026-12-27 整包，全按推荐）**：A-1 管理交付物+中文标签映射｜A-2 门诊运营主管（终局）｜A-3 老总名保留（A-9 下演进组合名）｜A-4 outputs/nurse/ 不更名｜A-5 技能名去 nurse 前缀｜A-6 停用档案只读回收+版本化｜A-7 调度纯化｜A-8 模型乙｜A-9 命名规约 12 项｜A-10 新增纯调度岗——**无未决分叉**，实现拆票见 D5 表。

## 已拍板（纳入执行）

- **A-7 调度纯化原则（2026-12-27 需求方拍板）**：调度员是纯粹的数字人，只保留流程/编排技能，领域知识全部下沉业务岗。口腔科模式落点：dental-director 技能剥离「口腔门诊经营三线框架」等拆解领域内容（下沉 head-nurse references 作初稿依据），瘦身为纯调度流程（任务单结构模板/派工/评审流程/签发/V-A~V-E 红线）；参照系=aw-dispatcher 仅持 sdlc-pipeline 一本流程手册。D2 细化一、D3 技能回收、D5 拆票 T2 已按此修订。
- **A-2 执行岗定名（2026-12-27 需求方拍板，勘误后收敛）**：定名「门诊**运营**主管」（需求方确认「运维」系笔误，单一口径；id=head-nurse 保留不变）。D3 已按此落版。
- **A-2 终局确认（同日）**：需求方书面确认「运维」系笔误（原话：笔误，就要门诊运营主管）——口径终局，DR-6 ①关闭。
- **A-9 内置数字人显示名命名规约（2026-12-27 需求方拍板）**：显示名 = {模式短名}-{名称}；全量映射表 12 项与边界（presetId/delegationTargets/skills 零变动）见 A-9 节；0078 扩围至全内置数字人命名调整、规模 S→M。
- **整包拍板（2026-12-27，全按推荐）**：A-1 管理交付物+中文标签映射、A-3 老总名保留、A-4 outputs/nurse/ 不更名、A-5 技能名去 nurse 前缀（clinic-scheduling/clinic-training-program）、A-6 停用档案只读回收+版本化、**A-8 模型乙**（取消 PPT 专家、office 产物并入执行岗）——落票：内建+更名+停用→0078，映射表 ppt-expert 行作废。
- **A-10 新增纯调度岗（2026-12-27 需求方架构指令）**：老总与调度职责分离——新增 clinic-dispatcher（口腔科管理-调度员）承接流程机制，老总重定位纯业务管理岗；档案/技能边界/绑定设计见 A-10 节，落票 0080。

## 设计风险

- **DR-1** 技能合并可能超预算或丢纪律——对账表（吸收/裁剪/保留）必交+wc -m ≤8192 硬校验+评审棒按表核对。
- **DR-2** T3 运行时 preset 同步窗口期失败则模式会话入口短暂失联——沿用 0029/0066 同步流程+恢复扫描兜底，同步步骤写进 T3 证据。
- **DR-3** 新旧称谓混用期（活文档已改、历史档案保留旧称）——T4 验收明确「活文档清零/档案不追溯」分界，防评审误报。
- **DR-4** A-8 乙案下运营主管兼第七域（PPT），专注度稀释风险——审计纪律硬内建（guardrails「ppt_audit+render_preview 不过不交」）+薄技能+老总 V-C 复核兜底；终拍甲案则此风险不成立。
- **DR-5** A-8 两案的 IT 侧零改动口径必须写死：无论甲乙，it.roles、aw-dispatcher delegationTargets 及 IT 流水线均不动——「全模式通用」仅指直呼场景可用，防实现票顺手接 IT。
- **DR-6**（**已全部关闭 2026-12-27**：①head-nurse 用字经需求方书面终局确认「门诊运营主管」；②A-8 终拍模型乙，映射表 ppt-expert 行作废、停用不更名——条件消除）。
- **DR-7** 调度/业务边界交叉污染（A-10）：0080 后调度岗技能零业务判断语句、老总技能零流程机制语句（无派工/催办/轮次职责）——评审双向 grep 断言，越界即打回。
- **DR-8** 模式入口人格切换体验断层（A-10）：模式预设 dh-mode-nurse 人格由老总变调度员，「跟老总说话」的习惯入口改变——0081 文档写明入口变化，老总 dh-dental-director preset 直呼兜底；模式描述自动随桥更新（modeDescription 含 dispatcher 显示名）。

## 验证记录（只读）

- cat modes.json（nurse 条目全字段）；grep carrier：mode-store.js:157-162 仅校验 sizeBasis、client.js:1152/1161 两处 placeholder 化石、ticket-store.js:44 STEP_ROLE 8 键。
- wc -m：停用三技能 2091/2278/3178 字符（字节 4665/5018/6432）、现役六技能 880–1147 字符、references 1712–2401 字符、nurse-management-dispatch 1783 字符（字节 3911，五节仅 §1 为领域内容）；ls ~/.dsh/digital-humans/dental-nurse-supervisor（无 instructionFiles 实体）；ls digital-humans/profiles（13 目录，无 dental-nurse-supervisor）。
- ticket_board：0062 系/0065/0066/0067/0074 全 done，0068–0070 无票在册；git：main 分支干净，仅 modes.json 未跟踪。
- A-8 实证：aw-dispatcher delegationTargets=[aw-pm,aw-dev,aw-reviewer,aw-qa,aw-release]、it.roles 无 ppt-expert；head-nurse 六技能合计 5908 字符（8192=每份预算，0046 先例）；0072 改动面恰 ticket-usage/plugin/{client.js,package.json,test}（读会话日志，与名册零耦合）。
- A-9 实证：仓 profiles/ 13 目录+运行时停用 1（dental-nurse-supervisor）=启用 13；aw-dev「内部·开发工程师」不更名（待退役）→ 更名 12 项；9 IT 岗+dental-director+head-nurse+ppt-expert 现役显示名逐项实测与映射表旧名吻合。
- v5 实证（2026-12-27 17:4x 看板）：0075 done/close（ADR-0005 已归档 decisions/，v3 时点快照——A-8/A-9/A-10 为 close 后追加拍板，归档件以 v5 更新）；0076 implementing、0077 reviewing（openItems 4 未核销）；0068–0070 仍未开票。

---

> **归档注记（2026-12-27）**：本件初档归档于 0075 close 时点（v3）；**A-8（办公产物岗模型乙）/A-9（内置数字人命名规约 12 项映射）/A-10（新增纯调度岗 clinic-dispatcher）为 0075 close 后追加拍板**，本文件以 v5 终版覆盖归档保持单源。台账轨迹见 tickets/WI-2026-0075/LOG.md。

