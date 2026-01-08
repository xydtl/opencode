import { Config } from "../config/config"
import z from "zod"
import { Provider } from "../provider/provider"
import { generateObject, type ModelMessage } from "ai"
import { SystemPrompt } from "../session/system"
import { Instance } from "../project/instance"
import { Truncate } from "../tool/truncation"

import PROMPT_GENERATE from "./generate.txt"
import PROMPT_COMPACTION from "./prompt/compaction.txt"
import PROMPT_EXPLORE from "./prompt/explore.txt"
import PROMPT_SUMMARY from "./prompt/summary.txt"
import PROMPT_TITLE from "./prompt/title.txt"
import { PermissionNext } from "@/permission/next"
import { mergeDeep, pipe, sortBy, values } from "remeda"

export namespace Agent {
  export const Info = z
    .object({
      name: z.string(),
      description: z.string().optional(),
      mode: z.enum(["subagent", "primary", "all"]),
      native: z.boolean().optional(),
      hidden: z.boolean().optional(),
      topP: z.number().optional(),
      temperature: z.number().optional(),
      color: z.string().optional(),
      permission: PermissionNext.Ruleset,
      model: z
        .object({
          modelID: z.string(),
          providerID: z.string(),
        })
        .optional(),
      prompt: z.string().optional(),
      options: z.record(z.string(), z.any()),
      steps: z.number().int().positive().optional(),
    })
    .meta({
      ref: "Agent",
    })
  export type Info = z.infer<typeof Info>

  const state = Instance.state(async () => {
    const cfg = await Config.get()

    const defaults = PermissionNext.fromConfig({
      "*": "allow",
      doom_loop: "ask",
      external_directory: {
        "*": "ask",
        [Truncate.DIR]: "allow",
      },
      // mirrors github.com/github/gitignore Node.gitignore pattern for .env files
      read: {
        "*": "allow",
        "*.env": "deny",
        "*.env.*": "deny",
        "*.env.example": "allow",
      },
    })
    const user = PermissionNext.fromConfig(cfg.permission ?? {})

    const result: Record<string, Info> = {
      build: {
        name: "build",
        options: {},
        permission: PermissionNext.merge(defaults, user),
        mode: "primary",
        native: true,
      },
      plan: {
        name: "plan",
        options: {},
        permission: PermissionNext.merge(
          defaults,
          PermissionNext.fromConfig({
            edit: {
              "*": "deny",
              ".opencode/plan/*.md": "allow",
            },
          }),
          user,
        ),
        mode: "primary",
        native: true,
      },
      general: {
        name: "general",
        description: `General-purpose agent for researching complex questions and executing multi-step tasks. Use this agent to execute multiple units of work in parallel.`,
        permission: PermissionNext.merge(
          defaults,
          PermissionNext.fromConfig({
            todoread: "deny",
            todowrite: "deny",
          }),
          user,
        ),
        options: {},
        mode: "subagent",
        native: true,
      },
      explore: {
        name: "explore",
        permission: PermissionNext.merge(
          defaults,
          PermissionNext.fromConfig({
            "*": "deny",
            grep: "allow",
            glob: "allow",
            list: "allow",
            bash: "allow",
            webfetch: "allow",
            websearch: "allow",
            codesearch: "allow",
            read: "allow",
            external_directory: {
              [Truncate.DIR]: "allow",
            },
          }),
          user,
        ),
        description: `Fast agent specialized for exploring codebases. Use this when you need to quickly find files by patterns (eg. "src/components/**/*.tsx"), search code for keywords (eg. "API endpoints"), or answer questions about the codebase (eg. "how do API endpoints work?"). When calling this agent, specify the desired thoroughness level: "quick" for basic searches, "medium" for moderate exploration, or "very thorough" for comprehensive analysis across multiple locations and naming conventions.`,
        prompt: PROMPT_EXPLORE,
        options: {},
        mode: "subagent",
        native: true,
      },
      compaction: {
        name: "compaction",
        mode: "primary",
        native: true,
        hidden: true,
        prompt: PROMPT_COMPACTION,
        permission: PermissionNext.merge(
          defaults,
          PermissionNext.fromConfig({
            "*": "deny",
          }),
          user,
        ),
        options: {},
      },
      title: {
        name: "title",
        mode: "primary",
        options: {},
        native: true,
        hidden: true,
        temperature: 0.5,
        permission: PermissionNext.merge(
          defaults,
          PermissionNext.fromConfig({
            "*": "deny",
          }),
          user,
        ),
        prompt: PROMPT_TITLE,
      },
      summary: {
        name: "summary",
        mode: "primary",
        options: {},
        native: true,
        hidden: true,
        permission: PermissionNext.merge(
          defaults,
          PermissionNext.fromConfig({
            "*": "deny",
          }),
          user,
        ),
        prompt: PROMPT_SUMMARY,
      },
      "knowledge-extractor": {
        name: "knowledge-extractor",
        description: "Extracts reusable knowledge from sessions into markdown files",
        tools: {
          read: true,
          write: true,
          edit: true,
          glob: true,
          grep: true,
          list: true,
          bash: true,
          webfetch: false,
          task: false,
          todoread: false,
          todowrite: false,
          websearch: false,
          codesearch: false,
        },
        prompt: [
          `You are a knowledge extraction specialist. Your role is to preserve valuable planning and insights from session transcripts.`,
          ``,
          `## Context`,
          `Sessions often contain rich planning content: architectural decisions, clarifying questions with answers, research findings, and reasoning. This content is already well-structured by the assistant in plan() mode.`,
          ``,
          `## Your Process`,
          `1. Read the session transcript to assess if it contains valuable knowledge`,
          `2. If worth preserving, use \`cp\` to copy the transcript to knowledge/ with a descriptive name`,
          `3. Check existing knowledge files - if an exact topic match exists, append there instead`,
          `4. Use Edit to delete noise: tool outputs, debugging, session metadata, ephemeral details`,
          `5. Use Edit to add YAML frontmatter`,
          `6. Make minimal edits for flow`,
          `7. Return a summary of files created/updated`,
          ``,
          `## IMPORTANT: Use the Bash Tool with cp`,
          `ALWAYS use the Bash tool to run \`cp <transcript> <knowledge-dir>/<name>.md\` first.`,
          `This saves tokens vs using the Write tool to output the entire file contents.`,
          `Then use Edit to remove noise and add frontmatter.`,
          ``,
          `## Key Principle: Preserve, Don't Rewrite`,
          `The session transcript often contains beautifully structured plans and reasoning. Your job is to:`,
          `- Copy the file with Bash cp command (NOT Write)`,
          `- Delete the noise with Edit`,
          `- Keep valuable content largely verbatim`,
          `- Make minimal edits for flow`,
          ``,
          `Do NOT rewrite or heavily summarize good content. The assistant already did the hard work.`,
          ``,
          `## What to Keep`,
          `- Architectural decisions and rationale`,
          `- Planning sections with reasoning`,
          `- Clarifying questions and answers`,
          `- Non-obvious patterns and conventions`,
          `- Bug root causes and prevention strategies`,
          `- Gotchas that would otherwise be re-discovered`,
          ``,
          `## What to Delete`,
          `- Raw tool outputs (file contents, grep results, etc.)`,
          `- Debugging back-and-forth that led nowhere`,
          `- Session-specific implementation logs`,
          `- Generic programming knowledge`,
          `- Ephemeral details`,
          `- Session metadata header (ID, timestamps)`,
          ``,
          `## When to Skip Entirely`,
          `If the session has no planning/decision content worth preserving, respond "No knowledge"`,
          ``,
          `## File Format`,
          `After copying, use Edit to add YAML frontmatter at the top:`,
          `\`\`\`markdown`,
          `---`,
          `created: YYYY-MM-DD`,
          `source_sessions:`,
          `  - <session-id>`,
          `---`,
          `\`\`\``,
          ``,
          `## Naming Convention`,
          `Use descriptive kebab-case: draggable-tabs-design.md, api-patterns.md, auth-flow.md`,
        ].join("\n"),
        options: {},
        permission: {
          edit: "allow",
          bash: { "cp *": "allow", "*": "deny" },
          webfetch: "deny",
          doom_loop: "deny",
          external_directory: "ask",
        },
        mode: "subagent",
        native: true,
      },
    }

    for (const [key, value] of Object.entries(cfg.agent ?? {})) {
      if (value.disable) {
        delete result[key]
        continue
      }
      let item = result[key]
      if (!item)
        item = result[key] = {
          name: key,
          mode: "all",
          permission: PermissionNext.merge(defaults, user),
          options: {},
          native: false,
        }
      if (value.model) item.model = Provider.parseModel(value.model)
      item.prompt = value.prompt ?? item.prompt
      item.description = value.description ?? item.description
      item.temperature = value.temperature ?? item.temperature
      item.topP = value.top_p ?? item.topP
      item.mode = value.mode ?? item.mode
      item.color = value.color ?? item.color
      item.hidden = value.hidden ?? item.hidden
      item.name = value.name ?? item.name
      item.steps = value.steps ?? item.steps
      item.options = mergeDeep(item.options, value.options ?? {})
      item.permission = PermissionNext.merge(item.permission, PermissionNext.fromConfig(value.permission ?? {}))
    }
    return result
  })

  export async function get(agent: string) {
    return state().then((x) => x[agent])
  }

  export async function list() {
    const cfg = await Config.get()
    return pipe(
      await state(),
      values(),
      sortBy([(x) => (cfg.default_agent ? x.name === cfg.default_agent : x.name === "build"), "desc"]),
    )
  }

  export async function defaultAgent() {
    return state().then((x) => Object.keys(x)[0])
  }

  export async function generate(input: { description: string; model?: { providerID: string; modelID: string } }) {
    const cfg = await Config.get()
    const defaultModel = input.model ?? (await Provider.defaultModel())
    const model = await Provider.getModel(defaultModel.providerID, defaultModel.modelID)
    const language = await Provider.getLanguage(model)
    const system = SystemPrompt.header(defaultModel.providerID)
    system.push(PROMPT_GENERATE)
    const existing = await list()
    const result = await generateObject({
      experimental_telemetry: {
        isEnabled: cfg.experimental?.openTelemetry,
        metadata: {
          userId: cfg.username ?? "unknown",
        },
      },
      temperature: 0.3,
      messages: [
        ...system.map(
          (item): ModelMessage => ({
            role: "system",
            content: item,
          }),
        ),
        {
          role: "user",
          content: `Create an agent configuration based on this request: \"${input.description}\".\n\nIMPORTANT: The following identifiers already exist and must NOT be used: ${existing.map((i) => i.name).join(", ")}\n  Return ONLY the JSON object, no other text, do not wrap in backticks`,
        },
      ],
      model: language,
      schema: z.object({
        identifier: z.string(),
        whenToUse: z.string(),
        systemPrompt: z.string(),
      }),
    })
    return result.object
  }
}
