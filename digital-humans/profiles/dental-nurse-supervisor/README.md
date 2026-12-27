# dental-nurse-supervisor 归档快照（已停用，只读）

> **停用来源注记**：本目录是数字人「口腔护士主管」（dental-nurse-supervisor）的仓内版本化快照。
> 该数字人已在三岗阵容（dental-director / head-nurse / ppt-expert）覆盖其能力后停用（ADR-0004 名册纪律），
> 运行时 `~/.dsh/digital-humans/dental-nurse-supervisor/` 维持 `enabled=false` 不删除。
> 本快照按 ADR-0005 T2 / WI-2026-0077 从运行时**只读拷贝**纳入 git 管理（原文无版本管理），
> 内容未做任何改写；`profile.json` 中 `instructionFiles`（排班与科室规则.md / DENTAL_RULES.md）为悬空引用（实体文件从未入仓），原样保留存证。

## 技能回收去向（ADR-0005 D3 合并式回收，非拷贝）

| 归档技能 | 去向 | 精华吸收 | 裁剪 |
|---|---|---|---|
| dental-scheduling | head-nurse `nurse-scheduling` | Python 硬/软约束求解、无解冲突零静默违规、WPS 经典公式红线、.xls 先转换、交付必检 | 「规则沉淀到工作区文件」（改存任务单与 evidence） |
| dental-training-sop | head-nurse `nurse-training-program` | 权威标准检索溯源纪律（WS/T 系+【本院待核定】【待核实】）、受控文件 SOP 结构 | 培训 PPT 制作分支整段（PPT 归 ppt-expert，留一句路由）；「接管已打开 WPS」交互语义 |
| dental-ops-analytics | head-nurse `clinic-operations-analytics` | 脏数据体检清单、100% 勾稽核账、椅位/人效 KPI 补全 | 「接管已打开 WPS」交互语义；汇报 PPT 直制（归 ppt-expert 路由） |

references 迁移：`rules-template.md` → nurse-scheduling；`sop-and-ppt-structure.md` → nurse-training-program（删 PPT 半段）；`dental-kpi-framework.md` → clinic-operations-analytics。
另：调度技能 §1 三线框架下沉为 head-nurse 共享 `../head-nurse/skills/references/clinic-three-lines.md`。

> 本目录内容与运行时快照以拷贝时点为准；恢复启用（如需）应按 0078 同类流程重建档案，不直接编辑本快照。
