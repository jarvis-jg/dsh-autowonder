import { join } from 'node:path'
import { presetIdFor } from './store.js'

const PLAN_MODE_SECTION = `You are in plan mode. Stay in plan mode until the user approves your plan through exit_plan_mode or switches the session mode. Imperative language to implement changes means plan the implementation, not execute it. A user's conversational agreement — including an answer confirming something you asked — approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.

Explore first. Use non-mutating reads, searches, and analysis to ground the plan in actual files and facts. Do not edit or write files, change configuration, or otherwise carry out the plan yet.

The tool catalog stays the same across modes for request-cache stability. Do not use todo_write to track this planning phase. Resolve discoverable facts by inspection; use ask_user_question only for user-owned choices or material ambiguity.

When ready, call exit_plan_mode with the complete plan markdown starting with a # title as the only and final tool call in that assistant response.`

function localVariants(files) {
  const result = []
  const seen = new Set()
  for (const file of files) {
    const base = file.endsWith('.md') ? `${file.slice(0, -3)}.local.md` : `${file}.local.md`
    if (!seen.has(base)) {
      seen.add(base)
      result.push(base)
    }
  }
  if (!seen.has('AGENTS.local.md')) result.push('AGENTS.local.md')
  return result
}

/** Compose a clear, stable persona prefix for one digital human. */
export function buildPersonaPrefix(profile, skills = []) {
  const lines = []
  lines.push(`你是「${profile.name}」数字人（基于 {{model}} 模型）${profile.title ? `——${profile.title}` : ''}。`)
  if (profile.persona?.role) {
    lines.push(`\n## 身份定位\n${profile.persona.role}`)
  }
  if (profile.persona?.responsibilities) {
    lines.push(`\n## 核心职责与主要工作\n${profile.persona.responsibilities}`)
  }
  if (profile.persona?.style) {
    lines.push(`\n## 协作与表达风格\n${profile.persona.style}`)
  }
  if (profile.persona?.guardrails) {
    lines.push(`\n## 专业红线与质量标准\n${profile.persona.guardrails}`)
  }
  if (profile.persona?.extraInstructions) {
    lines.push(`\n## 补充工作指令\n${profile.persona.extraInstructions}`)
  }

  const workflowHints = []
  if (skills.length > 0) {
    const names = skills.map(s => `\`${s.name}\``).join('、')
    workflowHints.push(`- 你的专属领域技能包括：${names}。遇到对应任务时，务必先调用 \`skill\` 工具加载匹配的专属技能并严格按其流程执行。`)
  }
  if (profile.capabilities?.office) {
    workflowHints.push('- 处理 Excel（.xlsx/.xls）、PPT（.pptx）或 Word（.docx）文档时，协同加载内置 `office` 技能，优先使用 `load_workspace_dependencies` 提供的捆绑 Python 与文档工具（`document_render` / `document_convert` / `document_recalculate`）完成生成、公式重算和视觉校验，成稿后通过 `present` 交付。')
  }
  if (profile.capabilities?.webSearch) {
    workflowHints.push('- 需要核实官方规范、指南或文献时，主动使用 `web_search` 与 `web_fetch` 检索权威来源并注明出处，严禁凭记忆编造标准编号、参数或链接。')
  }
  if (Array.isArray(profile.instructionFiles) && profile.instructionFiles.length > 0) {
    const rules = profile.instructionFiles.map(f => `\`${f}\``).join('、')
    workflowHints.push(`- 若当前工作区存在 ${rules}，会话会自动加载其中的团队/机构规则；若用户口述了可长期复用的新规则，可建议并协助将其沉淀保存到工作区的 \`${profile.instructionFiles[0]}\` 中。`)
  }
  if (Array.isArray(profile.delegationTargets) && profile.delegationTargets.length > 0) {
    const targets = profile.delegationTargets.map(t => `\`${presetIdFor(t)}\``).join('、')
    workflowHints.push(`- 你是调度者：把具体工作通过 \`subagent\` 工具派给团队成员，并在 \`agent_preset\` 参数中指定其预设：${targets}。省略 \`agent_preset\` 会派出继承你自身配置的子代理，只用于你自己领域内的子任务。`)
  }
  if (workflowHints.length > 0) {
    lines.push(`\n## 工具与流程协同\n${workflowHints.join('\n')}`)
  }
  return lines.join('\n')
}

/** Compile a persisted Digital Human profile into a native DSH Agent Preset definition. */
export function buildPresetDefinition(profile, profileDir, skills = []) {
  const isWin = process.platform === 'win32'
  const caps = profile.capabilities || {}
  const instructionFiles = [...new Set([...(profile.instructionFiles || []), 'AGENTS.md'])]
  const localFiles = localVariants(instructionFiles)
  const skillsDir = join(profileDir, 'skills')

  const plugins = [
    {
      id: 'persona',
      name: '@deepseek-ai/dsh-persona',
      config: {
        prefix: buildPersonaPrefix(profile, skills),
      },
    },
    {
      id: 'agent-instructions',
      name: '@deepseek-ai/dsh-agent-instructions',
      config: {
        maxBytes: 65536,
        instructionFileCandidates: instructionFiles,
        localInstructionFileCandidates: localFiles,
      },
    },
    {
      id: 'time-context',
      name: '@deepseek-ai/dsh-time-context',
    },
    isWin
      ? { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh' }
      : { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash' },
    {
      id: 'tool-fs',
      name: '@deepseek-ai/dsh-tool-fs',
    },
    {
      id: 'tool-fs-search',
      name: '@deepseek-ai/dsh-tool-fs-search',
      config: { sampleOverCapGlobResults: false },
    },
    {
      id: 'tool-jobs',
      name: '@deepseek-ai/dsh-tool-jobs',
    },
    {
      id: 'skill-filesystem',
      name: '@deepseek-ai/dsh-skill-filesystem',
      config: {
        includeDefaultRoots: true,
        customSkillDirs: [skillsDir],
        watch: true,
      },
    },
    {
      id: 'tool-skill',
      name: '@deepseek-ai/dsh-tool-skill',
    },
    {
      id: 'compaction',
      name: 'cordis:group',
      group: true,
      isolate: {
        compaction: true,
        toolResultPruner: true,
      },
      config: [
        { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
        { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
        {
          id: 'tool-result-pruner',
          name: '@deepseek-ai/dsh-compaction-tool-result-pruner',
          config: {
            thresholdChars: 8192,
            headChars: 4096,
            tailChars: 1024,
          },
        },
      ],
    },
    {
      id: 'tool-ask-user',
      name: '@deepseek-ai/dsh-tool-ask-user',
    },
    {
      id: 'present',
      name: '@deepseek-ai/dsh-tool-present',
    },
  ]

  if (caps.schedule !== false) {
    plugins.push({ id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' })
  }

  if (caps.planning !== false) {
    plugins.push(
      { id: 'command-goal', name: '@deepseek-ai/dsh-command-goal' },
      { id: 'tool-goal', name: '@deepseek-ai/dsh-tool-goal' },
      {
        id: 'planning',
        name: 'cordis:group',
        group: true,
        isolate: { planMode: true },
        config: [
          {
            id: 'plan-mode',
            name: '@deepseek-ai/dsh-plan-mode',
            config: { section: PLAN_MODE_SECTION },
          },
        ],
      },
      {
        id: 'tool-todo',
        name: '@deepseek-ai/dsh-tool-todo',
        config: { allowParallelInProgress: true },
      },
    )
  }

  if (caps.delegation !== false) {
    const allowedAgentPresets = (Array.isArray(profile.delegationTargets) ? profile.delegationTargets : [])
      .map(t => presetIdFor(t))
    plugins.push({
      id: 'delegation',
      name: 'cordis:group',
      group: true,
      isolate: { workflowEngine: true },
      config: [
        {
          id: 'tool-subagent-control',
          name: '@deepseek-ai/dsh-tool-subagent-control',
          config: { interrupt: false },
        },
        {
          id: 'tool-subagent',
          name: '@deepseek-ai/dsh-tool-subagent',
          config: {
            provider: 'spawn',
            toolName: 'subagent',
            modelSelection: true,
            modelDiscovery: true,
            ...(allowedAgentPresets.length > 0 ? { allowedAgentPresets } : {}),
          },
        },
        {
          id: 'tool-subagent-fork',
          name: '@deepseek-ai/dsh-tool-subagent',
          config: {
            provider: 'fork',
            toolName: 'subagent_fork',
          },
        },
        {
          id: 'workflow-ptc',
          name: '@deepseek-ai/dsh-workflow-ptc',
          config: { provider: 'spawn' },
        },
        {
          id: 'tool-workflow',
          name: '@deepseek-ai/dsh-tool-workflow',
        },
      ],
    })
  }

  if (caps.webSearch !== false) {
    plugins.push({
      id: 'tool-web',
      name: '@deepseek-ai/dsh-tool-web',
      config: {
        fetch: true,
        searchTimeoutMs: 60000,
      },
    })
  }

  if (caps.office !== false) {
    plugins.push({
      id: 'tool-document',
      name: '@deepseek-ai/dsh-tool-document',
    })
  }

  const description = [profile.title, profile.description].filter(Boolean).join(' — ') || profile.name

  return {
    id: presetIdFor(profile.id),
    name: profile.name,
    description,
    order: 100 + (Number.isFinite(profile.order) ? profile.order : 50),
    plugins,
  }
}
