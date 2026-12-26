window.__ModuleLoader__.load({
  id: '@local/dsh-digital-humans',
  factory(require) {
    const React = require('react')
    const { useState, useEffect, useMemo, useRef, useCallback } = React
    const h = React.createElement

    const PANEL_ID = 'digital-humans'
    const LOCALE_NS = 'digital-humans'
    const API_BASE = 'digital-humans'

    const DICT_ZH = {
      'nav.title': '数字人',
      'page.title': '数字人工作台',
      'page.subtitle': '按岗位定制可复用的专属数字人，一键开启对应人设、规则与技能会话；新增或修改保存后立即生效。',
      'page.search': '搜索数字人名称、岗位或技能...',
      'page.searchLabel': '搜索数字人',
      'page.new': '新建数字人',
      'page.import': '导入配置',
      'page.restore': '恢复口腔护士主管',
      'page.loading': '正在加载数字人工作台...',
      'page.empty': '还没有配置数字人，点击右上角“新建数字人”或恢复内置“口腔护士主管”模板。',
      'page.noMatch': '未找到匹配的数字人。',
      'card.chat': '发起对话',
      'card.configure': '配置',
      'card.skills': '技能',
      'card.clone': '克隆',
      'card.export': '导出',
      'card.delete': '删除',
      'card.enabled': '已启用',
      'card.disabled': '已停用',
      'card.broken': '预设加载异常',
      'card.noSkills': '暂无专属技能',
      'card.rulesPrefix': '自动加载规则：',
      'card.quickStart': '快捷任务：',
      'cap.office': 'Office 表格/PPT',
      'cap.webSearch': '官网文献检索',
      'cap.schedule': '定时提醒',
      'cap.planning': '任务规划',
      'cap.delegation': '多子代理并行',
      'avatar.dental-nurse': '口腔护理图标',
      'avatar.clinical-expert': '临床院感图标',
      'avatar.analytics': '数据分析图标',
      'avatar.reception': '咨询接待图标',
      'avatar.admin': '行政管理图标',
      'avatar.assistant': '通用助手图标',
      'editor.createTitle': '新建数字人',
      'editor.editTitle': '配置数字人',
      'editor.tabProfile': '人设与能力',
      'editor.tabSkills': '专属技能',
      'editor.blueprints': '快速套用岗位蓝图（可自由修改）',
      'editor.name': '数字人名称 *',
      'editor.namePh': '例如：口腔护士主管、口腔咨询主管',
      'editor.id': '唯一标识 ID（留空自动生成）',
      'editor.idReadonly': '唯一标识 ID（已锁定）',
      'editor.idPh': '留空自动生成，或输入小写英文/连字符如 dental-reception',
      'editor.idHint': '将自动注册为 Agent 预设：dh-',
      'editor.title': '岗位头衔 / 一句话标签',
      'editor.titlePh': '例如：口腔护理排班 · 临床培训 SOP · 运营数据分析专家',
      'editor.desc': '卡片简介',
      'editor.descPh': '简述这位数字人擅长解决哪些日常工作',
      'editor.avatar': '数字人头像与主题色',
      'editor.role': '身份定位',
      'editor.rolePh': '描述数字人的核心专业角色与背景',
      'editor.responsibilities': '核心职责与高频场景',
      'editor.responsibilitiesPh': '分条列出主要工作流程与产出要求',
      'editor.style': '协作与沟通风格',
      'editor.stylePh': '例如：先给结论再附明细，缺少约束时先提问确认',
      'editor.guardrails': '专业红线与禁区',
      'editor.guardrailsPh': '例如：严禁编造医疗规范或数据，公式兼容 WPS',
      'editor.extra': '高级补充指令（选填）',
      'editor.extraPh': '其他需固定注入系统提示词的细化约定',
      'editor.capabilities': '能力模块开关',
      'editor.rules': '自动读取的工作区规则文件名（每行或逗号分隔）',
      'editor.rulesPh': '例如：排班与科室规则.md',
      'editor.delegationTargets': '可派工的团队成员 ID（每行或逗号分隔；填写后才会开放按岗位派工）',
      'editor.delegationTargetsPh': '例如：aw-pm, aw-dev, aw-reviewer',
      'editor.starters': '快捷开场任务（每行一条，显示在卡片上方便一键发问）',
      'editor.startersPh': '每行填写一句高频指令',
      'editor.save': '保存并生效',
      'editor.saving': '保存中...',
      'editor.cancel': '取消',
      'editor.close': '关闭',
      'editor.backToProfile': '返回“人设与能力”页保存',
      'editor.goSkills': '去配置专属技能',
      'editor.chatNow': '立即发起对话',
      'editor.discardTitle': '有未保存的更改',
      'editor.discardAction': '放弃更改并继续',
      'editor.keepEditing': '继续编辑',
      'skill.saveFirst': '请先在“人设与能力”页保存数字人，再为其配置专属技能。',
      'skill.listTitle': '专属技能列表',
      'skill.add': '新增技能',
      'skill.name': '技能标识（英文小写与连字符）*',
      'skill.namePh': '例如：dental-scheduling',
      'skill.desc': '触发描述（告诉模型何时调用此技能）*',
      'skill.descPh': '说明适用场景、输入类型与产出结果',
      'skill.body': '技能执行指令（Markdown）*',
      'skill.bodyPh': '写出分步工作流、校验规范与输出格式...',
      'skill.save': '保存技能',
      'skill.delete': '删除技能',
      'skill.deleteConfirm': '确认删除此技能及附带模板？',
      'skill.refs': '附带参考模板（references/*.md，按需加载）',
      'skill.refAdd': '+ 新增参考模板',
      'skill.refNamePh': '文件名（以 .md 结尾，如 rules-template.md）',
      'skill.refContentPh': '输入参考模板 Markdown 正文，保存技能时一并写入...',
      'skill.chars': '当前字符数：',
      'skill.budgetWarn': '已接近或超过 8,192 字符修剪阈值，建议将长模板拆入下方参考模板。',
      'skill.empty': '点击“新增技能”为该数字人添加专属工作流，支持在对话中通过 /技能名 直接触发。',
      'clone.title': '克隆数字人',
      'clone.desc': '将连同人设、能力开关与全部专属技能完整复制为新数字人，方便快速改配其他岗位。',
      'clone.newName': '新数字人名称 *',
      'clone.newId': '新数字人标识 ID（留空自动生成）',
      'clone.confirm': '确认克隆',
      'import.title': '导入数字人配置',
      'import.desc': '确认导入目标标识与覆盖策略；将连同人设与附带技能一并导入。',
      'import.detected': '配置名称：{name}（含 {count} 个技能）',
      'import.targetId': '目标数字人标识 ID',
      'import.overwrite': '若存在同 ID 数字人，覆盖原有配置与技能',
      'import.confirm': '确认导入',
      'delete.title': '删除数字人',
      'delete.desc': '确认删除数字人“{name}”及其全部本地技能文件吗？此操作不可撤销（已开启的历史会话不受影响）。',
      'delete.confirm': '确认删除',
      'msg.saved': '数字人配置已保存并即时生效（新建会话即可使用）。',
      'msg.skillSaved': '专属技能与参考模板已保存并实时同步。',
      'msg.skillDeleted': '技能已删除。',
      'msg.cloned': '已克隆为新数字人并立即启用。',
      'msg.deleted': '数字人已删除。',
      'msg.exported': '已导出数字人 JSON 配置文件。',
      'msg.imported': '已导入数字人配置并生效。',
      'msg.restored': '已恢复内置“口腔护士主管”数字人。',
      'msg.storageHint': '本地数据目录：',
      'msg.workspaceUnavailable': '工作区会话导航服务暂不可用，请刷新页面后重试。',
      'msg.nameRequired': '请填写数字人名称。',
      'msg.cloneNameRequired': '请填写新数字人名称。',
    }

    const DICT_EN = {
      'nav.title': 'Digital humans',
      'page.title': 'Digital human studio',
      'page.subtitle': 'Configure reusable role-based digital humans with dedicated personas, rule files, and scoped skills. Changes take effect immediately for new sessions.',
      'page.search': 'Search digital humans, roles, or skills...',
      'page.searchLabel': 'Search digital humans',
      'page.new': 'New digital human',
      'page.import': 'Import JSON',
      'page.restore': 'Restore dental nurse supervisor',
      'page.loading': 'Loading digital human studio...',
      'page.empty': 'No digital humans configured yet. Create one or restore the built-in Dental nurse supervisor.',
      'page.noMatch': 'No matching digital humans found.',
      'card.chat': 'Start chat',
      'card.configure': 'Configure',
      'card.skills': 'Skills',
      'card.clone': 'Clone',
      'card.export': 'Export',
      'card.delete': 'Delete',
      'card.enabled': 'Enabled',
      'card.disabled': 'Disabled',
      'card.broken': 'Preset load error',
      'card.noSkills': 'No custom skills yet',
      'card.rulesPrefix': 'Auto-loaded rules: ',
      'card.quickStart': 'Quick prompts:',
      'cap.office': 'Office & charts',
      'cap.webSearch': 'Web research',
      'cap.schedule': 'Schedules',
      'cap.planning': 'Planning',
      'cap.delegation': 'Subagents',
      'avatar.dental-nurse': 'Dental nurse icon',
      'avatar.clinical-expert': 'Clinical expert icon',
      'avatar.analytics': 'Analytics icon',
      'avatar.reception': 'Reception icon',
      'avatar.admin': 'Admin icon',
      'avatar.assistant': 'Assistant icon',
      'editor.createTitle': 'New digital human',
      'editor.editTitle': 'Configure digital human',
      'editor.tabProfile': 'Persona & capabilities',
      'editor.tabSkills': 'Scoped skills',
      'editor.blueprints': 'Start from a role blueprint (editable)',
      'editor.name': 'Display name *',
      'editor.namePh': 'e.g. Dental nurse supervisor',
      'editor.id': 'Unique ID (auto-generated if blank)',
      'editor.idReadonly': 'Unique ID (locked)',
      'editor.idPh': 'Leave blank to auto-generate, or enter e.g. dental-reception',
      'editor.idHint': 'Registers as Agent preset: dh-',
      'editor.title': 'Role headline',
      'editor.titlePh': 'e.g. Scheduling, training SOPs, and clinic analytics',
      'editor.desc': 'Summary',
      'editor.descPh': 'Briefly describe what this digital human handles',
      'editor.avatar': 'Avatar & accent color',
      'editor.role': 'Role identity',
      'editor.rolePh': 'Core expertise and professional stance',
      'editor.responsibilities': 'Primary workflows & responsibilities',
      'editor.responsibilitiesPh': 'List key recurring tasks and deliverables',
      'editor.style': 'Communication style',
      'editor.stylePh': 'Tone, structure, and clarification preferences',
      'editor.guardrails': 'Guardrails & quality rules',
      'editor.guardrailsPh': 'Non-negotiable safety, citation, or accuracy rules',
      'editor.extra': 'Extra system prompt instructions (optional)',
      'editor.extraPh': 'Additional persistent instructions',
      'editor.capabilities': 'Capability switches',
      'editor.rules': 'Workspace rule filenames (comma or newline separated)',
      'editor.rulesPh': 'e.g. 排班与科室规则.md, DENTAL_RULES.md',
      'editor.delegationTargets': 'Team members this dispatcher may delegate to (ids, comma or newline separated)',
      'editor.delegationTargetsPh': 'e.g. aw-pm, aw-dev, aw-reviewer',
      'editor.starters': 'Quick-start prompts (one per line)',
      'editor.startersPh': 'One prompt shortcut per line',
      'editor.save': 'Save & activate',
      'editor.saving': 'Saving...',
      'editor.cancel': 'Cancel',
      'editor.close': 'Close',
      'editor.backToProfile': 'Back to Persona & capabilities',
      'editor.goSkills': 'Configure skills',
      'editor.chatNow': 'Start chat now',
      'editor.discardTitle': 'You have unsaved changes.',
      'editor.discardAction': 'Discard & continue',
      'editor.keepEditing': 'Keep editing',
      'skill.saveFirst': 'Save the digital human profile first, then add or edit scoped skills.',
      'skill.listTitle': 'Scoped skills',
      'skill.add': 'Add skill',
      'skill.name': 'Skill slug (kebab-case) *',
      'skill.namePh': 'e.g. dental-scheduling',
      'skill.desc': 'Routing description *',
      'skill.descPh': 'Explain when the model should load this skill',
      'skill.body': 'Skill instructions (Markdown) *',
      'skill.bodyPh': 'Step-by-step workflow, verification rules, and output structure...',
      'skill.save': 'Save skill',
      'skill.delete': 'Delete skill',
      'skill.deleteConfirm': 'Delete this skill and its references?',
      'skill.refs': 'Reference templates (references/*.md, loaded on demand)',
      'skill.refAdd': '+ Add reference',
      'skill.refNamePh': 'Filename ending in .md, e.g. rules-template.md',
      'skill.refContentPh': 'Reference Markdown content (saved with skill)...',
      'skill.chars': 'Character count: ',
      'skill.budgetWarn': 'Approaching or exceeding 8,192 chars; move long templates into reference files below.',
      'skill.empty': 'Click "Add skill" to attach dedicated workflows invocable via /skill-name.',
      'clone.title': 'Clone digital human',
      'clone.desc': 'Copies persona, capability switches, and all scoped skills into a new digital human.',
      'clone.newName': 'New display name *',
      'clone.newId': 'New unique ID (auto-generated if blank)',
      'clone.confirm': 'Clone now',
      'import.title': 'Import digital human bundle',
      'import.desc': 'Review target ID and overwrite option before importing profile and skills.',
      'import.detected': 'Bundle: {name} ({count} skills)',
      'import.targetId': 'Target digital human ID',
      'import.overwrite': 'Overwrite if a digital human with the same ID already exists',
      'import.confirm': 'Import now',
      'delete.title': 'Delete digital human',
      'delete.desc': 'Delete "{name}" and its local skill files? Existing sessions keep working, but this cannot be undone.',
      'delete.confirm': 'Delete',
      'msg.saved': 'Digital human saved and activated for new sessions.',
      'msg.skillSaved': 'Skill and reference templates saved and synced.',
      'msg.skillDeleted': 'Skill deleted.',
      'msg.cloned': 'Digital human cloned and activated.',
      'msg.deleted': 'Digital human deleted.',
      'msg.exported': 'Exported digital human JSON bundle.',
      'msg.imported': 'Imported and activated digital human.',
      'msg.restored': 'Restored built-in Dental nurse supervisor.',
      'msg.storageHint': 'Data directory: ',
      'msg.workspaceUnavailable': 'Workspace navigation service is unavailable. Refresh and try again.',
      'msg.nameRequired': 'Display name is required.',
      'msg.cloneNameRequired': 'New display name is required.',
    }

    const STYLES = `
.dh-page {
  height: 100%;
  overflow-y: auto;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  padding: calc(24px + var(--dsh-frame-top-clearance, 0px)) 28px 40px;
  box-sizing: border-box;
  font-family: inherit;
}
.dh-container {
  max-width: 1120px;
  margin: 0 auto;
}
.dh-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
}
.dh-title {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--dsw-alias-label-primary);
}
.dh-subtitle {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
  max-width: 680px;
}
.dh-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dh-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}
.dh-search {
  flex: 1 1 240px;
  max-width: 420px;
  height: 36px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  box-sizing: border-box;
}
.dh-search:focus, .dh-input:focus, .dh-textarea:focus {
  border-color: var(--dsw-alias-state-business-primary);
  outline: none;
}
.dh-search:focus-visible, .dh-input:focus-visible, .dh-textarea:focus-visible,
.dh-btn:focus-visible, .dh-switch:focus-visible, .dh-tab:focus-visible,
.dh-tag--skill:focus-visible, .dh-starter-btn:focus-visible,
.dh-blueprint:focus-visible, .dh-icon-btn:focus-visible, .dh-swatch:focus-visible,
.dh-skill-item:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}
.dh-storage-hint {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}
.dh-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 8px;
  font-size: 13px;
  margin-bottom: 14px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
}
.dh-banner--ok {
  border-color: var(--dsw-alias-state-success-primary);
}
.dh-banner--warn {
  border-color: var(--dsw-alias-state-warn-label);
  color: var(--dsw-alias-state-warn-label);
}
.dh-banner--err {
  border-color: var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-state-error-primary);
}
.dh-banner-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.dh-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr));
  gap: 16px;
}
.dh-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-card-fill);
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.dh-card:hover {
  border-color: var(--dsw-alias-border-l3);
}
.dh-card--disabled {
  opacity: 0.72;
}
.dh-card-top {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}
.dh-avatar {
  width: 46px;
  height: 46px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.dh-card-head {
  flex: 1;
  min-width: 0;
}
.dh-card-name-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dh-card-name {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary);
}
.dh-card-id {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  background: var(--dsw-alias-bg-module-platform);
  border: 1px solid var(--dsw-alias-border-l2);
  padding: 1px 6px;
  border-radius: 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  overflow-wrap: anywhere;
}
.dh-card-title {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  line-height: 1.4;
}
.dh-card-desc {
  margin: 0;
  font-size: 13px;
  line-height: 1.55;
  color: var(--dsw-alias-label-primary);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dh-broken {
  font-size: 12px;
  color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-bg-module-platform);
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 6px;
  padding: 6px 8px;
  word-break: break-word;
}
.dh-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.dh-tag {
  font-size: 11px;
  line-height: 1.3;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-secondary);
}
.dh-tag--skill {
  cursor: pointer;
  color: var(--dsw-alias-label-primary);
}
.dh-tag--skill:hover:not(:disabled) {
  border-color: var(--dsw-alias-state-business-primary);
  color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dh-meta-line {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.dh-starters {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--dsw-alias-border-l2);
}
.dh-starter-btn {
  text-align: left;
  font-size: 12px;
  line-height: 1.45;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  white-space: normal;
}
.dh-starter-btn:hover:not(:disabled) {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dh-starter-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.dh-card-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l2);
}
.dh-card-secondary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.dh-divider-v {
  width: 1px;
  height: 14px;
  background: var(--dsw-alias-border-l2);
  margin: 0 2px;
}
.dh-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-card-fill);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}
.dh-btn:hover:not(:disabled) {
  border-color: var(--dsw-alias-border-l3);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dh-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.dh-btn--sm {
  height: 26px;
  padding: 0 9px;
  font-size: 12px;
}
.dh-btn--primary {
  background: var(--dsw-alias-button-primary-fill);
  border-color: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
.dh-btn--primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover);
  border-color: var(--dsw-alias-button-primary-hover);
  color: var(--dsw-alias-label-primary-foreground);
}
.dh-btn--ghost {
  height: 28px;
  padding: 0 8px;
  font-size: 12px;
  border-color: transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
}
.dh-btn--ghost:hover:not(:disabled) {
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dh-btn--danger {
  color: var(--dsw-alias-state-error-primary);
}
.dh-btn--danger:hover:not(:disabled) {
  border-color: var(--dsw-alias-state-error-primary);
  background: var(--dsw-alias-interactive-bg-hover-danger);
  color: var(--dsw-alias-state-error-primary);
}
.dh-switch {
  position: relative;
  width: 34px;
  height: 20px;
  border-radius: 999px;
  border: 1px solid var(--dsw-alias-border-l3);
  background: var(--dsw-alias-border-l3);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}
.dh-switch:disabled {
  opacity: 0.5;
  cursor: wait;
}
.dh-switch[aria-checked="true"] {
  background: var(--dsw-alias-button-primary-fill);
  border-color: var(--dsw-alias-button-primary-fill);
}
.dh-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--dsw-alias-switch-thumb);
  transition: transform 0.15s ease;
}
.dh-switch[aria-checked="true"] .dh-switch-thumb {
  transform: translateX(14px);
}
.dh-empty {
  padding: 40px 24px;
  text-align: center;
  border-radius: 12px;
  border: 1px dashed var(--dsw-alias-border-l3);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-secondary);
  font-size: 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.dh-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: var(--dsw-alias-bg-mask-3);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  box-sizing: border-box;
}
.dh-modal {
  width: 100%;
  max-width: 880px;
  max-height: calc(100vh - 40px);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid var(--dsw-alias-border-l3);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  overflow: hidden;
  box-shadow: 0 18px 48px var(--dsw-alias-bg-mask-3);
}
.dh-modal--narrow {
  max-width: 480px;
}
.dh-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
}
.dh-modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}
.dh-tabs {
  display: flex;
  gap: 4px;
  padding: 0 20px;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
}
.dh-tab {
  border: none;
  background: transparent;
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary);
  border-bottom: 2px solid transparent;
  cursor: pointer;
}
.dh-tab--active {
  color: var(--dsw-alias-label-primary);
  border-bottom-color: var(--dsw-alias-state-business-primary);
}
.dh-modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px;
}
.dh-modal-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 14px 20px;
  border-top: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
}
.dh-blueprints {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 175px), 1fr));
  gap: 8px;
  margin-bottom: 16px;
}
.dh-blueprint {
  text-align: left;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.dh-blueprint:hover, .dh-blueprint--active {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dh-blueprint-title {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 3px;
}
.dh-blueprint-desc {
  font-size: 11px;
  line-height: 1.4;
  color: var(--dsw-alias-label-secondary);
}
.dh-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.dh-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin-bottom: 12px;
}
.dh-field--full {
  grid-column: 1 / -1;
}
.dh-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--dsw-alias-label-secondary);
}
.dh-input, .dh-textarea {
  width: 100%;
  box-sizing: border-box;
  border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  font-size: 13px;
  font-family: inherit;
}
.dh-input {
  height: 34px;
  padding: 0 10px;
}
.dh-textarea {
  padding: 8px 10px;
  line-height: 1.5;
  resize: vertical;
  min-height: 72px;
}
.dh-textarea--code {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  min-height: 200px;
}
.dh-hint {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.dh-hint--warn {
  color: var(--dsw-alias-state-warn-label);
}
.dh-avatar-picker {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.dh-icon-btn {
  width: 36px;
  height: 36px;
  border-radius: 9px;
  border: 2px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}
.dh-icon-btn--active {
  border-color: var(--dsw-alias-label-primary);
}
.dh-swatch {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}
.dh-swatch--active {
  border-color: var(--dsw-alias-label-primary);
}
.dh-caps {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.dh-cap-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
  cursor: pointer;
}
.dh-skills-split {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr);
  gap: 16px;
  min-height: 360px;
}
.dh-skill-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  border-right: 1px solid var(--dsw-alias-border-l2);
  padding-right: 12px;
}
.dh-skill-item {
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
  color: var(--dsw-alias-label-primary);
  cursor: pointer;
}
.dh-skill-item:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dh-skill-item--active {
  border-color: var(--dsw-alias-state-business-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
.dh-skill-item-name {
  font-size: 12px;
  font-weight: 600;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
.dh-skill-item-desc {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  margin-top: 2px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dh-ref-box {
  margin-top: 12px;
  padding: 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-module-platform);
}
.dh-ref-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dh-ref-editor {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
@media (max-width: 720px) {
  .dh-page { padding: calc(16px + var(--dsh-frame-top-clearance, 0px)) 16px 32px; }
  .dh-form-grid, .dh-skills-split { grid-template-columns: 1fr; }
  .dh-skill-list { border-right: none; border-bottom: 1px solid var(--dsw-alias-border-l2); padding-right: 0; padding-bottom: 12px; }
}
`

    function renderAvatarGlyph(preset, size) {
      const s = size || 22
      const common = {
        width: s, height: s, viewBox: '0 0 24 24', fill: 'none',
        stroke: '#FFFFFF', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      }
      switch (preset) {
        case 'dental-nurse':
          return h('svg', common,
            h('path', { d: 'M7 4.5C5.2 4.5 4 6.2 4 8.5c0 2.8 1.2 4.4 1.6 7 .3 2 .9 4 2.1 4 1 0 1.4-1.5 2-3.4.3-1 1-1.6 2.3-1.6s2 .6 2.3 1.6c.6 1.9 1 3.4 2 3.4 1.2 0 1.8-2 2.1-4 .4-2.6 1.6-4.2 1.6-7 0-2.3-1.2-4-3-4-1.5 0-2.5.8-3.4 1.1-.8.3-2.4.3-3.2 0C9.5 5.3 8.5 4.5 7 4.5z' }),
            h('path', { d: 'M12 8.2v3.6M10.2 10h3.6' }),
          )
        case 'clinical-expert':
          return h('svg', common,
            h('path', { d: 'M12 3l8 4v5c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V7l8-4z' }),
            h('path', { d: 'M12 8.5v5M9.5 11h5' }),
          )
        case 'analytics':
          return h('svg', common,
            h('path', { d: 'M4 19h16' }),
            h('rect', { x: 6, y: 11, width: 3, height: 8, rx: 1 }),
            h('rect', { x: 11, y: 7, width: 3, height: 12, rx: 1 }),
            h('rect', { x: 16, y: 4, width: 3, height: 15, rx: 1 }),
          )
        case 'reception':
          return h('svg', common,
            h('path', { d: 'M20 14a6 6 0 0 1-6 6H7l-3 2v-6a6 6 0 0 1 6-6h4a6 6 0 0 1 6 4z' }),
            h('circle', { cx: 10, cy: 14, r: 0.8, fill: '#FFFFFF' }),
            h('circle', { cx: 14, cy: 14, r: 0.8, fill: '#FFFFFF' }),
          )
        case 'admin':
          return h('svg', common,
            h('rect', { x: 5, y: 4, width: 14, height: 17, rx: 2 }),
            h('path', { d: 'M9 2.5h6v3H9zM9 11h6M9 15h4' }),
          )
        default:
          return h('svg', common,
            h('circle', { cx: 12, cy: 8, r: 3.5 }),
            h('path', { d: 'M5.5 19.5c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5' }),
          )
      }
    }

    /** Direct SVG icon child for sidebar.panellist (matches shipped sidebar icons). */
    function DigitalHumansNavIcon({ size }) {
      const s = size || 18
      return h('svg', {
        width: s,
        height: s,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('circle', { cx: 10, cy: 8.5, r: 3.5 }),
      h('path', { d: 'M3.5 19.5c0-3.2 2.9-5.5 6.5-5.5s6.5 2.3 6.5 5.5' }),
      h('path', { d: 'M18.5 5.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z' }))
    }

    async function apiRequest(path, options) {
      const res = await fetch(`${API_BASE}${path}`, {
        credentials: 'same-origin',
        headers: options && options.body ? { 'content-type': 'application/json' } : undefined,
        ...options,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`)
      }
      return data
    }

    function cleanSlug(value, maxLen = 48) {
      return String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, maxLen)
        .replace(/-+$/g, '')
    }

    function nextUniqueId(base, existingIds) {
      const used = new Set(existingIds)
      const cleaned = cleanSlug(base, 40)
      const prefix = cleaned.length >= 2 ? cleaned : `role-${Math.random().toString(36).slice(2, 6)}`
      if (!used.has(prefix)) return prefix
      for (let i = 2; i < 1000; i++) {
        const suffix = `-${i}`
        const stem = prefix.slice(0, Math.max(2, 48 - suffix.length)).replace(/-+$/g, '')
        const candidate = `${stem}${suffix}`
        if (!used.has(candidate)) return candidate
      }
      return `${prefix.slice(0, 38)}-${Date.now().toString(36).slice(-6)}`
    }

    function splitLinesOrCommas(text) {
      return String(text || '')
        .split(/[\n,，]+/)
        .map(s => s.trim())
        .filter(Boolean)
    }

    function splitLines(text) {
      return String(text || '')
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean)
    }

    function emptyDraft() {
      return {
        id: '',
        name: '',
        title: '',
        description: '',
        enabled: true,
        order: 50,
        avatar: { preset: 'assistant', color: '#3B7DDD', badge: '助' },
        persona: { role: '', responsibilities: '', style: '', guardrails: '', extraInstructions: '' },
        capabilities: { office: true, webSearch: true, schedule: true, delegation: true, planning: true },
        instructionFilesText: '',
        delegationTargetsText: '',
        starterPromptsText: '',
      }
    }

    function profileToDraft(p) {
      return {
        id: p.id || '',
        name: p.name || '',
        title: p.title || '',
        description: p.description || '',
        enabled: p.enabled !== false,
        order: Number.isFinite(Number(p.order)) ? Number(p.order) : 50,
        avatar: {
          preset: p.avatar?.preset || 'assistant',
          color: p.avatar?.color || '#0F8B8D',
          badge: p.avatar?.badge || (p.name ? p.name.slice(0, 1) : '助'),
        },
        persona: {
          role: p.persona?.role || '',
          responsibilities: p.persona?.responsibilities || '',
          style: p.persona?.style || '',
          guardrails: p.persona?.guardrails || '',
          extraInstructions: p.persona?.extraInstructions || '',
        },
        capabilities: {
          office: p.capabilities?.office !== false,
          webSearch: p.capabilities?.webSearch !== false,
          schedule: p.capabilities?.schedule !== false,
          delegation: p.capabilities?.delegation !== false,
          planning: p.capabilities?.planning !== false,
        },
        instructionFilesText: Array.isArray(p.instructionFiles) ? p.instructionFiles.join('\n') : '',
        delegationTargetsText: Array.isArray(p.delegationTargets) ? p.delegationTargets.join('\n') : '',
        starterPromptsText: Array.isArray(p.starterPrompts) ? p.starterPrompts.join('\n') : '',
      }
    }

    function draftToPayload(d) {
      return {
        id: cleanSlug(d.id, 48),
        name: d.name.trim(),
        title: d.title.trim(),
        description: d.description.trim(),
        enabled: d.enabled !== false,
        order: Number.isFinite(Number(d.order)) ? Number(d.order) : 50,
        avatar: d.avatar,
        persona: d.persona,
        capabilities: d.capabilities,
        instructionFiles: splitLinesOrCommas(d.instructionFilesText),
        delegationTargets: splitLinesOrCommas(d.delegationTargetsText || ''),
        starterPrompts: splitLines(d.starterPromptsText),
      }
    }

    function emptySkillDraft() {
      return { name: '', description: '', body: '', isNew: true, references: [] }
    }

    function skillToDraft(sk) {
      return {
        name: sk.name || '',
        description: sk.description || '',
        body: sk.body || '',
        isNew: false,
        references: Array.isArray(sk.references)
          ? sk.references.map(r => ({ name: r.name, content: r.content || '' }))
          : [],
      }
    }

    function focusableElements(container) {
      if (!container) return []
      return Array.from(container.querySelectorAll(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ))
    }

    return {
      inject: ['slots', 'locale', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh: DICT_ZH, en: DICT_EN }), 'digital-humans: locale')
        const t = ctx.locale.bind(LOCALE_NS)

        function DigitalHumansPage() {
          const [localeTick, setLocaleTick] = useState(0)
          useEffect(() => ctx.locale.subscribe(() => setLocaleTick(n => n + 1)), [])
          const isEn = useMemo(() => {
            const snap = ctx.locale.getLocale?.() || ctx.locale.getSnapshot?.()
            const id = typeof snap === 'string'
              ? snap
              : (snap?.active || snap?.id || snap?.locale || 'zh')
            return String(id).toLowerCase().startsWith('en')
          }, [localeTick])

          const [loading, setLoading] = useState(true)
          const [catalog, setCatalog] = useState({
            dataDir: '',
            avatarPresets: ['dental-nurse', 'clinical-expert', 'analytics', 'reception', 'admin', 'assistant'],
            avatarColors: ['#0F8B8D', '#2E7D9B', '#3B7DDD', '#6C5CE7', '#2F9E66', '#C97A2B', '#B84B6E'],
            skillWarnChars: 8192,
            blueprints: [],
            items: [],
          })
          const [query, setQuery] = useState('')
          const [banner, setBanner] = useState(null)
          const [togglingIds, setTogglingIds] = useState({})

          // In-modal status/error and unsaved-changes confirmation
          const [modalNotice, setModalNotice] = useState(null)
          const [pendingAction, setPendingAction] = useState(null)

          // Editor modal state
          const [editorOpen, setEditorOpen] = useState(false)
          const [editorMode, setEditorMode] = useState('create')
          const [editorTab, setEditorTab] = useState('profile')
          const [selectedBlueprint, setSelectedBlueprint] = useState('blank')
          const [draft, setDraft] = useState(emptyDraft)
          const [profileDirty, setProfileDirty] = useState(false)
          const [savedItem, setSavedItem] = useState(null)
          const [editorSkills, setEditorSkills] = useState([])
          const [activeSkillName, setActiveSkillName] = useState(null)
          const [skillDraft, setSkillDraft] = useState(emptySkillDraft)
          const [skillDirty, setSkillDirty] = useState(false)
          const [activeRefIndex, setActiveRefIndex] = useState(null)
          const [confirmDeleteSkill, setConfirmDeleteSkill] = useState(false)
          const [busy, setBusy] = useState(false)

          // Clone, Import, and Delete modal states
          const [cloneSource, setCloneSource] = useState(null)
          const [cloneName, setCloneName] = useState('')
          const [cloneId, setCloneId] = useState('')
          const [importState, setImportState] = useState(null)
          const [deleteTarget, setDeleteTarget] = useState(null)

          const fileInputRef = useRef(null)
          const returnFocusRef = useRef(null)
          const modalRef = useRef(null)
          const modalPrimaryInputRef = useRef(null)

          const existingIds = useMemo(() => catalog.items.map(i => i.id), [catalog.items])

          const captureFocus = useCallback(() => {
            if (document.activeElement instanceof HTMLElement) {
              returnFocusRef.current = document.activeElement
            }
          }, [])

          const restoreFocus = useCallback(() => {
            const el = returnFocusRef.current
            returnFocusRef.current = null
            if (el && el.isConnected) {
              setTimeout(() => { try { el.focus() } catch {} }, 0)
            }
          }, [])

          const forceCloseEditor = useCallback(() => {
            setEditorOpen(false)
            setModalNotice(null)
            setPendingAction(null)
            setConfirmDeleteSkill(false)
            setProfileDirty(false)
            setSkillDirty(false)
            restoreFocus()
          }, [restoreFocus])

          const requestGuardedAction = useCallback((isDirty, action) => {
            if (!isDirty) {
              setPendingAction(null)
              action()
              return
            }
            setPendingAction(() => action)
          }, [])

          const requestCloseEditor = useCallback(() => {
            if (busy) return
            const dirty = editorTab === 'profile' ? profileDirty : skillDirty
            requestGuardedAction(dirty, forceCloseEditor)
          }, [busy, editorTab, profileDirty, skillDirty, requestGuardedAction, forceCloseEditor])

          const closeClone = useCallback(() => {
            if (busy) return
            setCloneSource(null)
            setModalNotice(null)
            restoreFocus()
          }, [busy, restoreFocus])

          const closeImport = useCallback(() => {
            if (busy) return
            setImportState(null)
            setModalNotice(null)
            restoreFocus()
          }, [busy, restoreFocus])

          const closeDelete = useCallback(() => {
            if (busy) return
            setDeleteTarget(null)
            setModalNotice(null)
            restoreFocus()
          }, [busy, restoreFocus])

          const loadCatalog = useCallback(async () => {
            try {
              const data = await apiRequest('/list')
              setCatalog(data)
            } catch (err) {
              setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setLoading(false)
            }
          }, [])

          useEffect(() => {
            void loadCatalog()
          }, [loadCatalog])

          const anyModalOpen = editorOpen || Boolean(cloneSource) || Boolean(importState) || Boolean(deleteTarget)

          useEffect(() => {
            if (!anyModalOpen) return
            const timer = setTimeout(() => {
              if (modalPrimaryInputRef.current && modalPrimaryInputRef.current.isConnected) {
                modalPrimaryInputRef.current.focus()
              } else {
                const els = focusableElements(modalRef.current)
                els[0]?.focus?.()
              }
            }, 0)
            return () => clearTimeout(timer)
          }, [anyModalOpen, editorTab])

          // Keyboard handling: IME-safe Escape + Tab focus trap inside active dialog.
          useEffect(() => {
            if (!anyModalOpen) return
            const onKeyDown = (e) => {
              if (e.isComposing || e.keyCode === 229) return
              if (e.key === 'Escape') {
                if (busy) return
                e.preventDefault()
                if (deleteTarget) closeDelete()
                else if (importState) closeImport()
                else if (cloneSource) closeClone()
                else if (editorOpen) requestCloseEditor()
                return
              }
              if (e.key === 'Tab' && modalRef.current) {
                const els = focusableElements(modalRef.current)
                if (els.length === 0) return
                const first = els[0]
                const last = els[els.length - 1]
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault()
                  last.focus()
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault()
                  first.focus()
                }
              }
            }
            window.addEventListener('keydown', onKeyDown)
            return () => window.removeEventListener('keydown', onKeyDown)
          }, [anyModalOpen, busy, deleteTarget, importState, cloneSource, editorOpen, closeDelete, closeImport, closeClone, requestCloseEditor])

          const filteredItems = useMemo(() => {
            const q = query.trim().toLowerCase()
            if (!q) return catalog.items
            return catalog.items.filter((item) => {
              const hay = [
                item.id, item.name, item.title, item.description,
                ...(item.skills || []).map(s => `${s.name} ${s.description}`),
              ].join(' ').toLowerCase()
              return hay.includes(q)
            })
          }, [catalog.items, query])

          const hasDentalNurse = useMemo(
            () => catalog.items.some(i => i.id === 'dental-nurse-supervisor'),
            [catalog.items],
          )

          /**
           * Launch a new conversation with this Digital Human's Agent Preset.
           * uiWorkspace.startSession() owns the full navigation flow and calls
           * layout.selectPanel(null) when ready; calling selectPanel() directly
           * here would abort startSession before it resolves.
           */
          const startChat = useCallback((item, promptText) => {
            if (!item || !item.enabled || item.broken) return
            const uiWorkspace = ctx.get('uiWorkspace')
            if (!uiWorkspace) {
              setBanner({ kind: 'err', text: t('msg.workspaceUnavailable') })
              return
            }
            const opts = { clearPreviousDraft: false, agentPreset: item.presetId }
            if (promptText) {
              opts.prompt = promptText
              opts.whenDraftExists = 'replace'
            }
            uiWorkspace.startSession(undefined, opts)
          }, [])

          const openCreate = useCallback(() => {
            if (busy) return
            captureFocus()
            const bp = (catalog.blueprints || [])[0]
            setEditorMode('create')
            setEditorTab('profile')
            setSelectedBlueprint(bp ? bp.key : 'blank')
            setDraft(bp ? profileToDraft(bp.template) : emptyDraft())
            setProfileDirty(false)
            setSkillDirty(false)
            setSavedItem(null)
            setEditorSkills([])
            setActiveSkillName(null)
            setSkillDraft(emptySkillDraft())
            setActiveRefIndex(null)
            setConfirmDeleteSkill(false)
            setPendingAction(null)
            setModalNotice(null)
            setEditorOpen(true)
          }, [busy, catalog.blueprints, captureFocus])

          const openEdit = useCallback(async (id, initialTab = 'profile', focusSkill = null) => {
            if (busy) return
            captureFocus()
            setBusy(true)
            setBanner(null)
            setModalNotice(null)
            setPendingAction(null)
            try {
              const full = await apiRequest(`/item?id=${encodeURIComponent(id)}`)
              setEditorMode('edit')
              setEditorTab(initialTab)
              setDraft(profileToDraft(full))
              setProfileDirty(false)
              setSkillDirty(false)
              setSavedItem(full)
              const skills = full.skills || []
              setEditorSkills(skills)
              const picked = (focusSkill && skills.find(s => s.name === focusSkill)) || skills[0] || null
              if (picked) {
                setActiveSkillName(picked.name)
                setSkillDraft(skillToDraft(picked))
              } else {
                setActiveSkillName(null)
                setSkillDraft(emptySkillDraft())
              }
              setActiveRefIndex(null)
              setConfirmDeleteSkill(false)
              setEditorOpen(true)
            } catch (err) {
              setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [busy, captureFocus])

          const applyBlueprint = useCallback((bp) => {
            setSelectedBlueprint(bp.key)
            setModalNotice(null)
            const next = profileToDraft(bp.template)
            if (next.id && existingIds.includes(next.id)) {
              next.id = nextUniqueId(next.id, existingIds)
            }
            setDraft(next)
            setProfileDirty(true)
          }, [existingIds])

          const handleSaveProfile = useCallback(async () => {
            setBusy(true)
            setModalNotice(null)
            setPendingAction(null)
            try {
              const payload = draftToPayload(draft)
              if (!payload.name) {
                throw new Error(t('msg.nameRequired'))
              }
              if (!payload.id) {
                payload.id = nextUniqueId(payload.name, existingIds)
              }
              const wasCreate = editorMode === 'create'
              const res = await apiRequest('/save', {
                method: 'POST',
                body: JSON.stringify({ profile: payload, createOnly: wasCreate }),
              })
              const saved = res.item
              setEditorMode('edit')
              setDraft(profileToDraft(saved))
              setProfileDirty(false)
              setSavedItem(saved)
              setEditorSkills(saved.skills || [])
              setModalNotice({ kind: 'ok', text: t('msg.saved'), showNextActions: true })
              setBanner({ kind: 'ok', text: t('msg.saved') })
              await loadCatalog()
            } catch (err) {
              setModalNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [draft, editorMode, existingIds, loadCatalog])

          const handleToggle = useCallback(async (item) => {
            if (togglingIds[item.id]) return
            setTogglingIds(prev => ({ ...prev, [item.id]: true }))
            try {
              await apiRequest('/toggle', {
                method: 'POST',
                body: JSON.stringify({ id: item.id, enabled: !item.enabled }),
              })
              await loadCatalog()
            } catch (err) {
              setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setTogglingIds(prev => {
                const next = { ...prev }
                delete next[item.id]
                return next
              })
            }
          }, [togglingIds, loadCatalog])

          const handleSaveSkill = useCallback(async () => {
            if (editorMode !== 'edit' || !draft.id) return
            setBusy(true)
            setModalNotice(null)
            setPendingAction(null)
            setConfirmDeleteSkill(false)
            try {
              const normalizedSkillName = cleanSlug(skillDraft.name, 64)
              const res = await apiRequest('/skill/save', {
                method: 'POST',
                body: JSON.stringify({
                  id: draft.id,
                  skill: {
                    name: normalizedSkillName,
                    description: skillDraft.description.trim(),
                    body: skillDraft.body,
                    references: (skillDraft.references || [])
                      .filter(r => r && (r.name || '').trim())
                      .map(r => ({ name: r.name.trim(), content: r.content || '' })),
                  },
                }),
              })
              const updated = res.item
              setSavedItem(updated)
              const skills = updated.skills || []
              setEditorSkills(skills)
              const savedSkill = skills.find(s => s.name === normalizedSkillName)
              if (savedSkill) {
                setActiveSkillName(savedSkill.name)
                setSkillDraft(skillToDraft(savedSkill))
              }
              setSkillDirty(false)
              setModalNotice({ kind: 'ok', text: t('msg.skillSaved') })
              setBanner({ kind: 'ok', text: t('msg.skillSaved') })
              await loadCatalog()
            } catch (err) {
              setModalNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [editorMode, draft.id, skillDraft, loadCatalog])

          const handleDeleteSkill = useCallback(async () => {
            if (editorMode !== 'edit' || !draft.id || !activeSkillName) return
            setBusy(true)
            setModalNotice(null)
            setPendingAction(null)
            setConfirmDeleteSkill(false)
            try {
              const res = await apiRequest('/skill/delete', {
                method: 'POST',
                body: JSON.stringify({ id: draft.id, skillName: activeSkillName }),
              })
              const skills = res.profile?.skills || []
              setEditorSkills(skills)
              setSavedItem(res.profile || null)
              const first = skills[0] || null
              if (first) {
                setActiveSkillName(first.name)
                setSkillDraft(skillToDraft(first))
              } else {
                setActiveSkillName(null)
                setSkillDraft(emptySkillDraft())
              }
              setActiveRefIndex(null)
              setSkillDirty(false)
              setModalNotice({ kind: 'ok', text: t('msg.skillDeleted') })
              setBanner({ kind: 'ok', text: t('msg.skillDeleted') })
              await loadCatalog()
            } catch (err) {
              setModalNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [editorMode, draft.id, activeSkillName, loadCatalog])

          const openClone = useCallback((item) => {
            if (busy) return
            captureFocus()
            setModalNotice(null)
            setCloneSource(item)
            setCloneName(`${item.name} 2`)
            setCloneId(nextUniqueId(item.id, existingIds))
          }, [busy, captureFocus, existingIds])

          const handleClone = useCallback(async () => {
            if (!cloneSource) return
            setBusy(true)
            setModalNotice(null)
            try {
              const targetName = cloneName.trim()
              if (!targetName) {
                throw new Error(t('msg.cloneNameRequired'))
              }
              const cleaned = cleanSlug(cloneId, 48)
              const targetId = cleaned || nextUniqueId(cloneSource.id, existingIds)
              await apiRequest('/duplicate', {
                method: 'POST',
                body: JSON.stringify({
                  sourceId: cloneSource.id,
                  targetId,
                  targetName,
                }),
              })
              setCloneSource(null)
              setModalNotice(null)
              restoreFocus()
              setBanner({ kind: 'ok', text: t('msg.cloned') })
              await loadCatalog()
            } catch (err) {
              setModalNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [cloneSource, cloneId, cloneName, existingIds, restoreFocus, loadCatalog])

          const openDelete = useCallback((item) => {
            if (busy) return
            captureFocus()
            setModalNotice(null)
            setDeleteTarget(item)
          }, [busy, captureFocus])

          const handleDelete = useCallback(async () => {
            if (!deleteTarget) return
            setBusy(true)
            setModalNotice(null)
            try {
              await apiRequest('/delete', {
                method: 'POST',
                body: JSON.stringify({ id: deleteTarget.id }),
              })
              setDeleteTarget(null)
              setModalNotice(null)
              restoreFocus()
              setBanner({ kind: 'ok', text: t('msg.deleted') })
              await loadCatalog()
            } catch (err) {
              setModalNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [deleteTarget, restoreFocus, loadCatalog])

          const handleExport = useCallback(async (item) => {
            try {
              const bundle = await apiRequest(`/export?id=${encodeURIComponent(item.id)}`)
              const blob = new Blob([`${JSON.stringify(bundle, null, 2)}\n`], { type: 'application/json' })
              const url = URL.createObjectURL(blob)
              const link = document.createElement('a')
              link.href = url
              link.download = `digital-human-${item.id}.json`
              link.click()
              setTimeout(() => URL.revokeObjectURL(url), 1000)
              setBanner({ kind: 'ok', text: t('msg.exported') })
            } catch (err) {
              setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            }
          }, [])

          const handleImportFile = useCallback(async (e) => {
            const file = e.target.files && e.target.files[0]
            e.target.value = ''
            if (!file) return
            setBanner(null)
            setModalNotice(null)
            try {
              const text = await file.text()
              const bundle = JSON.parse(text)
              const prof = bundle && bundle.profile ? bundle.profile : bundle
              const rawId = typeof prof?.id === 'string' ? prof.id : ''
              const collision = Boolean(rawId && existingIds.includes(rawId))
              captureFocus()
              setImportState({
                bundle,
                name: prof?.name || rawId || file.name,
                skillCount: Array.isArray(bundle?.skills) ? bundle.skills.length : 0,
                targetId: collision ? nextUniqueId(rawId, existingIds) : (cleanSlug(rawId, 48) || nextUniqueId('imported', existingIds)),
                overwrite: false,
              })
            } catch (err) {
              setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            }
          }, [existingIds, captureFocus])

          const handleConfirmImport = useCallback(async () => {
            if (!importState) return
            setBusy(true)
            setModalNotice(null)
            try {
              const targetId = cleanSlug(importState.targetId, 48)
              await apiRequest('/import', {
                method: 'POST',
                body: JSON.stringify({
                  bundle: importState.bundle,
                  overrideId: targetId || undefined,
                  overwrite: importState.overwrite === true,
                }),
              })
              setImportState(null)
              setModalNotice(null)
              restoreFocus()
              setBanner({ kind: 'ok', text: t('msg.imported') })
              await loadCatalog()
            } catch (err) {
              setModalNotice({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [importState, restoreFocus, loadCatalog])

          const handleRestoreDefault = useCallback(async () => {
            setBusy(true)
            setBanner(null)
            try {
              await apiRequest('/restore-default', {
                method: 'POST',
                body: JSON.stringify({ seedId: 'dental-nurse-supervisor' }),
              })
              setBanner({ kind: 'ok', text: t('msg.restored') })
              await loadCatalog()
            } catch (err) {
              setBanner({ kind: 'err', text: err instanceof Error ? err.message : String(err) })
            } finally {
              setBusy(false)
            }
          }, [loadCatalog])

          const capList = [
            ['office', t('cap.office')],
            ['webSearch', t('cap.webSearch')],
            ['schedule', t('cap.schedule')],
            ['planning', t('cap.planning')],
            ['delegation', t('cap.delegation')],
          ]

          const skillCharCount = skillDraft.name.length + skillDraft.description.length + skillDraft.body.length + 32

          function renderModalBanners() {
            return h(React.Fragment, null,
              pendingAction && h('div', { role: 'alert', className: 'dh-banner dh-banner--warn' },
                h('span', null, t('editor.discardTitle')),
                h('div', { className: 'dh-banner-actions' },
                  h('button', {
                    type: 'button',
                    className: 'dh-btn dh-btn--sm dh-btn--danger',
                    onClick: () => {
                      const fn = pendingAction
                      setPendingAction(null)
                      fn()
                    },
                  }, t('editor.discardAction')),
                  h('button', {
                    type: 'button',
                    className: 'dh-btn dh-btn--sm',
                    onClick: () => setPendingAction(null),
                  }, t('editor.keepEditing')),
                ),
              ),
              modalNotice && h('div', {
                role: modalNotice.kind === 'err' ? 'alert' : 'status',
                className: `dh-banner ${modalNotice.kind === 'err' ? 'dh-banner--err' : 'dh-banner--ok'}`,
              },
              h('span', null, modalNotice.text),
              h('div', { className: 'dh-banner-actions' },
                modalNotice.showNextActions && editorTab === 'profile' && h('button', {
                  type: 'button',
                  className: 'dh-btn dh-btn--sm',
                  onClick: () => { setModalNotice(null); setEditorTab('skills') },
                }, t('editor.goSkills')),
                modalNotice.showNextActions && savedItem && savedItem.enabled && !savedItem.broken && h('button', {
                  type: 'button',
                  className: 'dh-btn dh-btn--sm dh-btn--primary',
                  onClick: () => {
                    const target = savedItem
                    forceCloseEditor()
                    startChat(target)
                  },
                }, t('editor.chatNow')),
                h('button', {
                  type: 'button',
                  className: 'dh-btn dh-btn--ghost',
                  'aria-label': t('editor.close'),
                  onClick: () => setModalNotice(null),
                }, '×'))),
            )
          }

          return h('div', { className: 'dh-page' },
            h('style', null, STYLES),
            h('input', {
              ref: fileInputRef,
              type: 'file',
              accept: '.json,application/json',
              style: { display: 'none' },
              onChange: handleImportFile,
            }),
            h('div', { className: 'dh-container' },
              h('div', { className: 'dh-header' },
                h('div', null,
                  h('h1', { className: 'dh-title' }, t('page.title')),
                  h('p', { className: 'dh-subtitle' }, t('page.subtitle')),
                ),
                h('div', { className: 'dh-actions' },
                  !hasDentalNurse && !loading && h('button', {
                    type: 'button',
                    className: 'dh-btn',
                    disabled: busy,
                    onClick: handleRestoreDefault,
                  }, t('page.restore')),
                  h('button', {
                    type: 'button',
                    className: 'dh-btn',
                    disabled: busy,
                    onClick: () => fileInputRef.current?.click(),
                  }, t('page.import')),
                  h('button', {
                    type: 'button',
                    className: 'dh-btn dh-btn--primary',
                    disabled: busy,
                    onClick: openCreate,
                  }, `+ ${t('page.new')}`),
                ),
              ),
              h('div', { className: 'dh-toolbar' },
                h('input', {
                  type: 'search',
                  className: 'dh-search',
                  'aria-label': t('page.searchLabel'),
                  value: query,
                  placeholder: t('page.search'),
                  onChange: e => setQuery(e.target.value),
                }),
                catalog.dataDir && h('span', { className: 'dh-storage-hint', title: catalog.dataDir },
                  `${t('msg.storageHint')}${catalog.dataDir}`,
                ),
              ),
              banner && h('div', {
                role: banner.kind === 'err' ? 'alert' : 'status',
                className: `dh-banner ${banner.kind === 'err' ? 'dh-banner--err' : 'dh-banner--ok'}`,
              },
              h('span', null, banner.text),
              h('button', {
                type: 'button',
                className: 'dh-btn dh-btn--ghost',
                'aria-label': t('editor.close'),
                onClick: () => setBanner(null),
              }, '×')),
              loading
                ? h('div', { className: 'dh-empty' }, t('page.loading'))
                : filteredItems.length === 0
                  ? h('div', { className: 'dh-empty' }, catalog.items.length === 0 ? t('page.empty') : t('page.noMatch'))
                  : h('div', { className: 'dh-grid' },
                    filteredItems.map((item) => {
                      const canChat = item.enabled && !item.broken
                      return h('article', {
                        key: item.id,
                        className: `dh-card${item.enabled ? '' : ' dh-card--disabled'}`,
                      },
                      h('div', { className: 'dh-card-top' },
                        h('div', {
                          className: 'dh-avatar',
                          style: { backgroundColor: item.avatar?.color || '#0F8B8D' },
                        }, renderAvatarGlyph(item.avatar?.preset, 24)),
                        h('div', { className: 'dh-card-head' },
                          h('div', { className: 'dh-card-name-row' },
                            h('h2', { className: 'dh-card-name' }, item.name),
                            h('span', { className: 'dh-card-id' }, item.presetId),
                          ),
                          item.title && h('p', { className: 'dh-card-title' }, item.title),
                        ),
                        h('button', {
                          type: 'button',
                          role: 'switch',
                          'aria-checked': item.enabled,
                          'aria-label': `${item.name} ${item.enabled ? t('card.enabled') : t('card.disabled')}`,
                          title: item.enabled ? t('card.enabled') : t('card.disabled'),
                          disabled: Boolean(togglingIds[item.id]),
                          className: 'dh-switch',
                          onClick: () => handleToggle(item),
                        }, h('span', { className: 'dh-switch-thumb' })),
                      ),
                      item.description && h('p', { className: 'dh-card-desc' }, item.description),
                      item.broken && h('div', { className: 'dh-broken' }, `${t('card.broken')}: ${item.broken}`),
                      h('div', { className: 'dh-tags' },
                        capList
                          .filter(([k]) => item.capabilities?.[k] !== false)
                          .map(([k, label]) => h('span', { key: k, className: 'dh-tag' }, label)),
                      ),
                      h('div', { className: 'dh-tags' },
                        (item.skills && item.skills.length > 0)
                          ? item.skills.map(skill => h('button', {
                            key: skill.name,
                            type: 'button',
                            disabled: busy,
                            className: 'dh-tag dh-tag--skill',
                            title: skill.description || skill.name,
                            onClick: () => openEdit(item.id, 'skills', skill.name),
                          }, `/${skill.name}`))
                          : h('span', { className: 'dh-meta-line' }, t('card.noSkills')),
                      ),
                      item.instructionFiles && item.instructionFiles.length > 0 && h('div', { className: 'dh-meta-line' },
                        `${t('card.rulesPrefix')}${item.instructionFiles.join('、')}`,
                      ),
                      item.delegationTargets && item.delegationTargets.length > 0 && h('div', { className: 'dh-meta-line' },
                        `可派工：${item.delegationTargets.map(id => `dh-${id}`).join('、')}`,
                      ),
                      item.starterPrompts && item.starterPrompts.length > 0 && h('div', { className: 'dh-starters' },
                        h('span', { className: 'dh-meta-line' }, t('card.quickStart')),
                        item.starterPrompts.slice(0, 3).map((promptText, idx) => h('button', {
                          key: idx,
                          type: 'button',
                          className: 'dh-starter-btn',
                          disabled: !canChat,
                          title: promptText,
                          onClick: () => startChat(item, promptText),
                        }, `↗ ${promptText}`)),
                      ),
                      h('div', { className: 'dh-card-footer' },
                        h('button', {
                          type: 'button',
                          className: 'dh-btn dh-btn--primary',
                          disabled: !canChat,
                          onClick: () => startChat(item),
                        }, t('card.chat')),
                        h('div', { className: 'dh-card-secondary' },
                          h('button', { type: 'button', disabled: busy, className: 'dh-btn dh-btn--ghost', onClick: () => openEdit(item.id, 'profile') }, t('card.configure')),
                          h('button', { type: 'button', disabled: busy, className: 'dh-btn dh-btn--ghost', onClick: () => openEdit(item.id, 'skills') }, `${t('card.skills')} (${(item.skills || []).length})`),
                          h('button', { type: 'button', disabled: busy, className: 'dh-btn dh-btn--ghost', onClick: () => openClone(item) }, t('card.clone')),
                          h('button', { type: 'button', disabled: busy, className: 'dh-btn dh-btn--ghost', onClick: () => handleExport(item) }, t('card.export')),
                          h('span', { className: 'dh-divider-v', 'aria-hidden': true }),
                          h('button', { type: 'button', disabled: busy, className: 'dh-btn dh-btn--ghost dh-btn--danger', onClick: () => openDelete(item) }, t('card.delete')),
                        ),
                      ))
                    }),
                  ),
            ),

            // Create / Edit Modal
            editorOpen && h('div', {
              className: 'dh-backdrop',
              role: 'dialog',
              'aria-modal': true,
              'aria-labelledby': 'dh-editor-title',
              onClick: (e) => { if (e.target === e.currentTarget) requestCloseEditor() },
            },
            h('div', { className: 'dh-modal', ref: modalRef },
              h('div', { className: 'dh-modal-head' },
                h('h2', { id: 'dh-editor-title', className: 'dh-modal-title' },
                  editorMode === 'create' ? t('editor.createTitle') : `${t('editor.editTitle')} · ${draft.name || draft.id}`,
                ),
                h('button', {
                  type: 'button',
                  className: 'dh-btn dh-btn--ghost',
                  'aria-label': t('editor.close'),
                  onClick: requestCloseEditor,
                }, '×'),
              ),
              h('div', { className: 'dh-tabs', role: 'tablist' },
                h('button', {
                  id: 'dh-tab-profile',
                  type: 'button',
                  role: 'tab',
                  'aria-selected': editorTab === 'profile',
                  'aria-controls': 'dh-panel-profile',
                  className: `dh-tab${editorTab === 'profile' ? ' dh-tab--active' : ''}`,
                  onClick: () => {
                    if (editorTab === 'profile') return
                    requestGuardedAction(skillDirty, () => {
                      setSkillDirty(false)
                      setModalNotice(null)
                      setEditorTab('profile')
                    })
                  },
                }, t('editor.tabProfile')),
                h('button', {
                  id: 'dh-tab-skills',
                  type: 'button',
                  role: 'tab',
                  'aria-selected': editorTab === 'skills',
                  'aria-controls': 'dh-panel-skills',
                  className: `dh-tab${editorTab === 'skills' ? ' dh-tab--active' : ''}`,
                  onClick: () => {
                    if (editorTab === 'skills') return
                    requestGuardedAction(profileDirty && editorMode === 'edit', () => {
                      setModalNotice(null)
                      setConfirmDeleteSkill(false)
                      setEditorTab('skills')
                    })
                  },
                }, `${t('editor.tabSkills')} (${editorSkills.length})`),
              ),
              h('div', {
                className: 'dh-modal-body',
                role: 'tabpanel',
                id: editorTab === 'profile' ? 'dh-panel-profile' : 'dh-panel-skills',
                'aria-labelledby': editorTab === 'profile' ? 'dh-tab-profile' : 'dh-tab-skills',
              },
              renderModalBanners(),
              editorTab === 'profile'
                ? h('div', null,
                  editorMode === 'create' && catalog.blueprints && catalog.blueprints.length > 0 && h('div', { className: 'dh-field' },
                    h('span', { className: 'dh-label' }, t('editor.blueprints')),
                    h('div', { className: 'dh-blueprints' },
                      catalog.blueprints.map(bp => h('button', {
                        key: bp.key,
                        type: 'button',
                        'aria-pressed': selectedBlueprint === bp.key,
                        className: `dh-blueprint${selectedBlueprint === bp.key ? ' dh-blueprint--active' : ''}`,
                        onClick: () => applyBlueprint(bp),
                      },
                      h('div', { className: 'dh-blueprint-title' }, isEn ? bp.labelEn : bp.label),
                      h('div', { className: 'dh-blueprint-desc' }, isEn ? bp.summaryEn : bp.summary))),
                    ),
                  ),
                  h('div', { className: 'dh-form-grid' },
                    h('div', { className: 'dh-field' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-name' }, t('editor.name')),
                      h('input', {
                        id: 'dh-f-name',
                        ref: modalPrimaryInputRef,
                        className: 'dh-input',
                        value: draft.name,
                        placeholder: t('editor.namePh'),
                        onChange: (e) => {
                          const nextName = e.target.value
                          setProfileDirty(true)
                          setDraft(prev => ({
                            ...prev,
                            name: nextName,
                            avatar: { ...prev.avatar, badge: prev.avatar.badge || nextName.slice(0, 1) },
                          }))
                        },
                      }),
                    ),
                    h('div', { className: 'dh-field' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-id' }, editorMode === 'edit' ? t('editor.idReadonly') : t('editor.id')),
                      h('input', {
                        id: 'dh-f-id',
                        className: 'dh-input',
                        value: draft.id,
                        disabled: editorMode === 'edit',
                        placeholder: t('editor.idPh'),
                        onChange: (e) => {
                          setProfileDirty(true)
                          setDraft(prev => ({ ...prev, id: e.target.value }))
                        },
                        onBlur: () => setDraft(prev => ({ ...prev, id: cleanSlug(prev.id, 48) })),
                      }),
                      h('span', { className: 'dh-hint' }, `${t('editor.idHint')}${cleanSlug(draft.id, 48) || '<auto>'}`),
                    ),
                    h('div', { className: 'dh-field dh-field--full' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-title' }, t('editor.title')),
                      h('input', {
                        id: 'dh-f-title',
                        className: 'dh-input',
                        value: draft.title,
                        placeholder: t('editor.titlePh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, title: e.target.value })) },
                      }),
                    ),
                    h('div', { className: 'dh-field dh-field--full' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-desc' }, t('editor.desc')),
                      h('input', {
                        id: 'dh-f-desc',
                        className: 'dh-input',
                        value: draft.description,
                        placeholder: t('editor.descPh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, description: e.target.value })) },
                      }),
                    ),
                    h('div', { className: 'dh-field dh-field--full' },
                      h('span', { className: 'dh-label' }, t('editor.avatar')),
                      h('div', { className: 'dh-avatar-picker' },
                        (catalog.avatarPresets || []).map((presetKey) => {
                          const label = t(`avatar.${presetKey}`) || presetKey
                          return h('button', {
                            key: presetKey,
                            type: 'button',
                            'aria-pressed': draft.avatar.preset === presetKey,
                            'aria-label': label,
                            title: label,
                            className: `dh-icon-btn${draft.avatar.preset === presetKey ? ' dh-icon-btn--active' : ''}`,
                            style: { backgroundColor: draft.avatar.color || '#0F8B8D' },
                            onClick: () => { setProfileDirty(true); setDraft(prev => ({ ...prev, avatar: { ...prev.avatar, preset: presetKey } })) },
                          }, renderAvatarGlyph(presetKey, 18))
                        }),
                        h('span', { style: { width: 8 } }),
                        (catalog.avatarColors || []).map(hex => h('button', {
                          key: hex,
                          type: 'button',
                          'aria-pressed': draft.avatar.color === hex,
                          'aria-label': hex,
                          title: hex,
                          className: `dh-swatch${draft.avatar.color === hex ? ' dh-swatch--active' : ''}`,
                          style: { backgroundColor: hex },
                          onClick: () => { setProfileDirty(true); setDraft(prev => ({ ...prev, avatar: { ...prev.avatar, color: hex } })) },
                        })),
                      ),
                    ),
                    h('div', { className: 'dh-field dh-field--full' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-role' }, t('editor.role')),
                      h('textarea', {
                        id: 'dh-f-role',
                        className: 'dh-textarea',
                        rows: 2,
                        value: draft.persona.role,
                        placeholder: t('editor.rolePh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, persona: { ...prev.persona, role: e.target.value } })) },
                      }),
                    ),
                    h('div', { className: 'dh-field dh-field--full' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-resp' }, t('editor.responsibilities')),
                      h('textarea', {
                        id: 'dh-f-resp',
                        className: 'dh-textarea',
                        rows: 4,
                        value: draft.persona.responsibilities,
                        placeholder: t('editor.responsibilitiesPh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, persona: { ...prev.persona, responsibilities: e.target.value } })) },
                      }),
                    ),
                    h('div', { className: 'dh-field' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-style' }, t('editor.style')),
                      h('textarea', {
                        id: 'dh-f-style',
                        className: 'dh-textarea',
                        rows: 3,
                        value: draft.persona.style,
                        placeholder: t('editor.stylePh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, persona: { ...prev.persona, style: e.target.value } })) },
                      }),
                    ),
                    h('div', { className: 'dh-field' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-guard' }, t('editor.guardrails')),
                      h('textarea', {
                        id: 'dh-f-guard',
                        className: 'dh-textarea',
                        rows: 3,
                        value: draft.persona.guardrails,
                        placeholder: t('editor.guardrailsPh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, persona: { ...prev.persona, guardrails: e.target.value } })) },
                      }),
                    ),
                    h('div', { className: 'dh-field dh-field--full' },
                      h('span', { className: 'dh-label' }, t('editor.capabilities')),
                      h('div', { className: 'dh-caps' },
                        capList.map(([key, label]) => h('label', { key, className: 'dh-cap-item' },
                          h('input', {
                            type: 'checkbox',
                            checked: draft.capabilities[key] !== false,
                            onChange: (e) => {
                              setProfileDirty(true)
                              setDraft(prev => ({
                                ...prev,
                                capabilities: { ...prev.capabilities, [key]: e.target.checked },
                              }))
                            },
                          }),
                          label,
                        )),
                      ),
                    ),
                    h('div', { className: 'dh-field' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-rules' }, t('editor.rules')),
                      h('textarea', {
                        id: 'dh-f-rules',
                        className: 'dh-textarea',
                        rows: 2,
                        value: draft.instructionFilesText,
                        placeholder: t('editor.rulesPh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, instructionFilesText: e.target.value })) },
                      }),
                    ),
                    draft.capabilities.delegation && h('div', { className: 'dh-field' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-targets' }, t('editor.delegationTargets')),
                      h('textarea', {
                        id: 'dh-f-targets',
                        className: 'dh-textarea',
                        rows: 2,
                        value: draft.delegationTargetsText || '',
                        placeholder: t('editor.delegationTargetsPh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, delegationTargetsText: e.target.value })) },
                      }),
                    ),
                    h('div', { className: 'dh-field' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-starters' }, t('editor.starters')),
                      h('textarea', {
                        id: 'dh-f-starters',
                        className: 'dh-textarea',
                        rows: 2,
                        value: draft.starterPromptsText,
                        placeholder: t('editor.startersPh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, starterPromptsText: e.target.value })) },
                      }),
                    ),
                    h('div', { className: 'dh-field dh-field--full' },
                      h('label', { className: 'dh-label', htmlFor: 'dh-f-extra' }, t('editor.extra')),
                      h('textarea', {
                        id: 'dh-f-extra',
                        className: 'dh-textarea',
                        rows: 2,
                        value: draft.persona.extraInstructions,
                        placeholder: t('editor.extraPh'),
                        onChange: (e) => { setProfileDirty(true); setDraft(prev => ({ ...prev, persona: { ...prev.persona, extraInstructions: e.target.value } })) },
                      }),
                    ),
                  ),
                )
                : editorMode === 'create'
                  ? h('div', { className: 'dh-empty' },
                    h('span', null, t('skill.saveFirst')),
                    h('button', {
                      type: 'button',
                      className: 'dh-btn dh-btn--primary',
                      onClick: () => setEditorTab('profile'),
                    }, t('editor.backToProfile')),
                  )
                  : h('div', { className: 'dh-skills-split' },
                    h('div', { className: 'dh-skill-list' },
                      h('button', {
                        type: 'button',
                        className: 'dh-btn dh-btn--primary',
                        onClick: () => requestGuardedAction(skillDirty, () => {
                          setActiveSkillName(null)
                          setActiveRefIndex(null)
                          setConfirmDeleteSkill(false)
                          setModalNotice(null)
                          setSkillDraft(emptySkillDraft())
                          setSkillDirty(false)
                        }),
                      }, `+ ${t('skill.add')}`),
                      editorSkills.map(sk => h('button', {
                        key: sk.name,
                        type: 'button',
                        className: `dh-skill-item${activeSkillName === sk.name ? ' dh-skill-item--active' : ''}`,
                        onClick: () => {
                          if (activeSkillName === sk.name) return
                          requestGuardedAction(skillDirty, () => {
                            setActiveSkillName(sk.name)
                            setActiveRefIndex(null)
                            setConfirmDeleteSkill(false)
                            setModalNotice(null)
                            setSkillDraft(skillToDraft(sk))
                            setSkillDirty(false)
                          })
                        },
                      },
                      h('div', { className: 'dh-skill-item-name' }, `/${sk.name}`),
                      h('div', { className: 'dh-skill-item-desc' }, sk.description))),
                    ),
                    h('div', null,
                      editorSkills.length === 0 && !skillDraft.name && !skillDraft.body && h('p', { className: 'dh-hint', style: { marginTop: 0 } }, t('skill.empty')),
                      h('div', { className: 'dh-field' },
                        h('label', { className: 'dh-label', htmlFor: 'dh-sk-name' }, t('skill.name')),
                        h('input', {
                          id: 'dh-sk-name',
                          ref: skillDraft.isNew ? modalPrimaryInputRef : undefined,
                          className: 'dh-input',
                          value: skillDraft.name,
                          disabled: !skillDraft.isNew,
                          placeholder: t('skill.namePh'),
                          onChange: (e) => { setSkillDirty(true); setSkillDraft(prev => ({ ...prev, name: e.target.value })) },
                          onBlur: () => setSkillDraft(prev => ({ ...prev, name: cleanSlug(prev.name, 64) })),
                        }),
                      ),
                      h('div', { className: 'dh-field' },
                        h('label', { className: 'dh-label', htmlFor: 'dh-sk-desc' }, t('skill.desc')),
                        h('input', {
                          id: 'dh-sk-desc',
                          ref: !skillDraft.isNew ? modalPrimaryInputRef : undefined,
                          className: 'dh-input',
                          value: skillDraft.description,
                          placeholder: t('skill.descPh'),
                          onChange: (e) => { setSkillDirty(true); setSkillDraft(prev => ({ ...prev, description: e.target.value })) },
                        }),
                      ),
                      h('div', { className: 'dh-field' },
                        h('label', { className: 'dh-label', htmlFor: 'dh-sk-body' }, t('skill.body')),
                        h('textarea', {
                          id: 'dh-sk-body',
                          className: 'dh-textarea dh-textarea--code',
                          value: skillDraft.body,
                          placeholder: t('skill.bodyPh'),
                          onChange: (e) => { setSkillDirty(true); setSkillDraft(prev => ({ ...prev, body: e.target.value })) },
                        }),
                        h('span', {
                          className: `dh-hint${skillCharCount >= (catalog.skillWarnChars || 8192) ? ' dh-hint--warn' : ''}`,
                        }, `${t('skill.chars')}${skillCharCount}${skillCharCount >= (catalog.skillWarnChars || 8192) ? ` — ${t('skill.budgetWarn')}` : ''}`),
                      ),
                      h('div', { className: 'dh-ref-box' },
                        h('div', { className: 'dh-ref-head' },
                          h('span', { className: 'dh-label' }, t('skill.refs')),
                          h('button', {
                            type: 'button',
                            className: 'dh-btn dh-btn--sm',
                            onClick: () => {
                              setSkillDirty(true)
                              const nextIdx = (skillDraft.references || []).length
                              setSkillDraft(prev => ({
                                ...prev,
                                references: [...(prev.references || []), { name: `template-${nextIdx + 1}.md`, content: '' }],
                              }))
                              setActiveRefIndex(nextIdx)
                            },
                          }, t('skill.refAdd')),
                        ),
                        (skillDraft.references || []).length > 0 && h('div', { className: 'dh-tags', style: { marginTop: 8 } },
                          skillDraft.references.map((ref, idx) => h('button', {
                            key: `${ref.name}-${idx}`,
                            type: 'button',
                            'aria-pressed': activeRefIndex === idx,
                            className: 'dh-tag dh-tag--skill',
                            onClick: () => setActiveRefIndex(prev => (prev === idx ? null : idx)),
                          }, `references/${ref.name || 'untitled.md'}`)),
                        ),
                        activeRefIndex !== null && skillDraft.references?.[activeRefIndex] && h('div', { className: 'dh-ref-editor' },
                          h('input', {
                            className: 'dh-input',
                            'aria-label': t('skill.refNamePh'),
                            value: skillDraft.references[activeRefIndex].name,
                            placeholder: t('skill.refNamePh'),
                            onChange: (e) => {
                              const val = e.target.value
                              setSkillDirty(true)
                              setSkillDraft(prev => ({
                                ...prev,
                                references: prev.references.map((r, i) => (i === activeRefIndex ? { ...r, name: val } : r)),
                              }))
                            },
                          }),
                          h('textarea', {
                            className: 'dh-textarea dh-textarea--code',
                            style: { minHeight: 140 },
                            'aria-label': t('skill.refContentPh'),
                            value: skillDraft.references[activeRefIndex].content,
                            placeholder: t('skill.refContentPh'),
                            onChange: (e) => {
                              const val = e.target.value
                              setSkillDirty(true)
                              setSkillDraft(prev => ({
                                ...prev,
                                references: prev.references.map((r, i) => (i === activeRefIndex ? { ...r, content: val } : r)),
                              }))
                            },
                          }),
                        ),
                      ),
                      h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 } },
                        h('button', {
                          type: 'button',
                          className: 'dh-btn dh-btn--primary',
                          disabled: busy,
                          onClick: handleSaveSkill,
                        }, t('skill.save')),
                        !skillDraft.isNew && activeSkillName && !confirmDeleteSkill && h('button', {
                          type: 'button',
                          className: 'dh-btn dh-btn--danger',
                          disabled: busy,
                          onClick: () => setConfirmDeleteSkill(true),
                        }, t('skill.delete')),
                        !skillDraft.isNew && activeSkillName && confirmDeleteSkill && h(React.Fragment, null,
                          h('span', { className: 'dh-hint dh-hint--warn' }, t('skill.deleteConfirm')),
                          h('button', {
                            type: 'button',
                            className: 'dh-btn dh-btn--sm dh-btn--danger',
                            disabled: busy,
                            onClick: handleDeleteSkill,
                          }, t('delete.confirm')),
                          h('button', {
                            type: 'button',
                            className: 'dh-btn dh-btn--sm',
                            onClick: () => setConfirmDeleteSkill(false),
                          }, t('editor.cancel')),
                        ),
                      ),
                    ),
                  )),
              h('div', { className: 'dh-modal-foot' },
                h('button', {
                  type: 'button',
                  className: 'dh-btn',
                  disabled: busy,
                  onClick: requestCloseEditor,
                }, t('editor.close')),
                editorTab === 'profile' && h('button', {
                  type: 'button',
                  className: 'dh-btn dh-btn--primary',
                  disabled: busy,
                  onClick: handleSaveProfile,
                }, busy ? t('editor.saving') : t('editor.save')),
              ),
            )),

            // Clone Modal
            cloneSource && h('div', {
              className: 'dh-backdrop',
              role: 'dialog',
              'aria-modal': true,
              'aria-labelledby': 'dh-clone-title',
              onClick: (e) => { if (e.target === e.currentTarget) closeClone() },
            },
            h('div', { className: 'dh-modal dh-modal--narrow', ref: modalRef },
              h('div', { className: 'dh-modal-head' },
                h('h2', { id: 'dh-clone-title', className: 'dh-modal-title' }, `${t('clone.title')} · ${cloneSource.name}`),
                h('button', { type: 'button', className: 'dh-btn dh-btn--ghost', 'aria-label': t('editor.close'), onClick: closeClone }, '×'),
              ),
              h('div', { className: 'dh-modal-body' },
                renderModalBanners(),
                h('p', { className: 'dh-subtitle', style: { marginTop: 0, marginBottom: 14 } }, t('clone.desc')),
                h('div', { className: 'dh-field' },
                  h('label', { className: 'dh-label', htmlFor: 'dh-clone-name' }, t('clone.newName')),
                  h('input', {
                    id: 'dh-clone-name',
                    ref: modalPrimaryInputRef,
                    className: 'dh-input',
                    value: cloneName,
                    onChange: e => setCloneName(e.target.value),
                  }),
                ),
                h('div', { className: 'dh-field' },
                  h('label', { className: 'dh-label', htmlFor: 'dh-clone-id' }, t('clone.newId')),
                  h('input', {
                    id: 'dh-clone-id',
                    className: 'dh-input',
                    value: cloneId,
                    onChange: e => setCloneId(e.target.value),
                    onBlur: () => setCloneId(prev => cleanSlug(prev, 48)),
                  }),
                ),
              ),
              h('div', { className: 'dh-modal-foot' },
                h('button', { type: 'button', className: 'dh-btn', disabled: busy, onClick: closeClone }, t('editor.cancel')),
                h('button', { type: 'button', className: 'dh-btn dh-btn--primary', disabled: busy, onClick: handleClone }, t('clone.confirm')),
              ),
            )),

            // Import Modal
            importState && h('div', {
              className: 'dh-backdrop',
              role: 'dialog',
              'aria-modal': true,
              'aria-labelledby': 'dh-import-title',
              onClick: (e) => { if (e.target === e.currentTarget) closeImport() },
            },
            h('div', { className: 'dh-modal dh-modal--narrow', ref: modalRef },
              h('div', { className: 'dh-modal-head' },
                h('h2', { id: 'dh-import-title', className: 'dh-modal-title' }, t('import.title')),
                h('button', { type: 'button', className: 'dh-btn dh-btn--ghost', 'aria-label': t('editor.close'), onClick: closeImport }, '×'),
              ),
              h('div', { className: 'dh-modal-body' },
                renderModalBanners(),
                h('p', { className: 'dh-subtitle', style: { marginTop: 0, marginBottom: 10 } },
                  t('import.detected')
                    .replace('{name}', importState.name)
                    .replace('{count}', String(importState.skillCount)),
                ),
                h('p', { className: 'dh-hint', style: { marginTop: 0, marginBottom: 12 } }, t('import.desc')),
                h('div', { className: 'dh-field' },
                  h('label', { className: 'dh-label', htmlFor: 'dh-import-id' }, t('import.targetId')),
                  h('input', {
                    id: 'dh-import-id',
                    ref: modalPrimaryInputRef,
                    className: 'dh-input',
                    value: importState.targetId,
                    onChange: e => setImportState(prev => ({ ...prev, targetId: e.target.value })),
                    onBlur: () => setImportState(prev => (prev ? { ...prev, targetId: cleanSlug(prev.targetId, 48) } : null)),
                  }),
                ),
                h('label', { className: 'dh-cap-item' },
                  h('input', {
                    type: 'checkbox',
                    checked: importState.overwrite,
                    onChange: e => setImportState(prev => ({ ...prev, overwrite: e.target.checked })),
                  }),
                  t('import.overwrite'),
                ),
              ),
              h('div', { className: 'dh-modal-foot' },
                h('button', { type: 'button', className: 'dh-btn', disabled: busy, onClick: closeImport }, t('editor.cancel')),
                h('button', { type: 'button', className: 'dh-btn dh-btn--primary', disabled: busy, onClick: handleConfirmImport }, t('import.confirm')),
              ),
            )),

            // Delete Confirmation Modal
            deleteTarget && h('div', {
              className: 'dh-backdrop',
              role: 'dialog',
              'aria-modal': true,
              'aria-labelledby': 'dh-delete-title',
              onClick: (e) => { if (e.target === e.currentTarget) closeDelete() },
            },
            h('div', { className: 'dh-modal dh-modal--narrow', ref: modalRef },
              h('div', { className: 'dh-modal-head' },
                h('h2', { id: 'dh-delete-title', className: 'dh-modal-title' }, t('delete.title')),
                h('button', { type: 'button', className: 'dh-btn dh-btn--ghost', 'aria-label': t('editor.close'), onClick: closeDelete }, '×'),
              ),
              h('div', { className: 'dh-modal-body' },
                renderModalBanners(),
                h('p', { className: 'dh-subtitle', style: { marginTop: 0 } },
                  t('delete.desc').replace('{name}', deleteTarget.name),
                ),
              ),
              h('div', { className: 'dh-modal-foot' },
                h('button', { type: 'button', className: 'dh-btn', disabled: busy, ref: modalPrimaryInputRef, onClick: closeDelete }, t('editor.cancel')),
                h('button', { type: 'button', className: 'dh-btn dh-btn--danger', disabled: busy, onClick: handleDelete }, t('delete.confirm')),
              ),
            )),
          )
        }

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: () => t('nav.title'),
        }, DigitalHumansNavIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, DigitalHumansPage))
      },
    }
  },
})
