# Antigravity runtime binding

Use [native host interaction](native-host-interaction.md) for current-host continuation, bounded delegation and returning child results to the active conversation without assuming Gemini CLI schemas or headless stage-runner authority.

## Use when

Use this reference only when the active host is Google Antigravity (Antigravity desktop/IDE app or `agy` CLI), not Gemini CLI. Antigravity and Gemini CLI share the `~/.gemini/` parent directory and workspace `.agents/skills/` convention, but their global roots (`~/.gemini/config/` versus `~/.gemini/`), hook schemas, MCP files, plugin bundles and multi-agent tools are incompatible.

## Required inputs

Read the current host tool inventory, trusted workspace root, active `.agents/` and `~/.gemini/config/` customization state (or `$META_KIM_ANTIGRAVITY_HOME` / `$ANTIGRAVITY_HOME`), installed plugin inventory and `.meta-kim/install-manifest.json` when present. For governed runs, bind the pending artifact, task identity, settled user decisions and active tool schemas before constructing any call.

## Native surfaces and boundaries

- Discovery and skill budget: Antigravity walks hierarchically from the current working directory to the repository root across `.agents/` (and compatible `.agent/`, `_agents/`, `_agent/` roots) plus directory rules (`GEMINI.md`, `AGENTS.md`). Precedence from highest to lowest is: (1) workspace hierarchical discovery, (2) workspace declared JSON configs (`.agents/skills.json`, `.agents/plugins.json`), (3) global discovery (`~/.gemini/config/`), (4) built-in customizations, and (5) global declared JSON configs. `skills.json` and `plugins.json` use `{ "inherits": [...], "entries": [{ "path": "...", "include_only": [...], "exclude": [...] }] }`; each `entries[].path` scans one level deep, and `include_only` / `exclude` perform literal string matching (never regular expressions or wildcards; directory `entries` `include_only` accepts exact directory names or relative subpaths without leading `/` or `..`). Skills use progressive disclosure (only `name` and `description` enter the prompt catalog until read), and always-on rules enforce a 24,000-byte per-file cap and a 20,000-token aggregate `defaultRulesBudget` (demoting overflow rules to path pointers). Local Antigravity 2.41.1 host probes additionally observed (not a documented upstream guarantee) that one-level scanning skips directory-level symlinks, `SKILL.md` deduplication and Workspace-versus-Global classification follow symlink-resolved realpaths (so a workspace symlink pointing into a global skill root resolves as Global whereas real workspace files or same-volume hardlinks retain Workspace priority), and oversized global skill sets evict longer descriptions under the prompt catalog budget (`excluded due to context budget limits`); curate workspace skill visibility via `.agents/skills.json` `include_only` / `exclude` rather than deleting shared global skill folders.
- Native plugin bundles: `~/.gemini/config/plugins/<dir>/` and workspace `.agents/plugins/<dir>/` (or directories declared via `plugins.json`). Native discovery checks `plugin.json` (parsed as JSONC), `.antigravity-plugin/plugin.json` and `.gemini-plugin/plugin.json`. The install directory `<dir>`—never `plugin.json`'s `name`—keys `customization://<dir>` management links and `~/.gemini/config/config.json` enablement overrides, while `name` shares one global namespace where duplicate names drop silently after the first match. A plugin can bundle `skills/<skill>/SKILL.md`, `agents/<agent>.md` (YAML frontmatter with `name`, `description`, optional `tools`, `subagent: true`, `mainAgent`, `commandExecutionPolicy`), `rules/AGENTS.md` (plain Markdown, always active while the plugin is enabled), `mcp_config.json` and root `hooks.json`. Native plugins do not run Gemini/Claude `hooks/hooks.json` extension staging and **must** place `hooks.json` at `<plugin_dir>/hooks.json`. When `ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` are available and unsandboxed, read-only live inventory queries `LanguageServerService/GetAllPlugins` with projected fields (never unfiltered, because the raw response inlines full `SKILL.md` bodies); under loopback sandboxes, fall back to disk inspection and note that `config.json` overrides are unobserved.
- Lifecycle hooks (`hooks.json`): `.agents/hooks.json`, `~/.gemini/config/hooks.json` and `<plugin_dir>/hooks.json`. Unlike Gemini CLI's `.gemini/settings.json -> hooks` (`BeforeAgent` / `BeforeTool`), Antigravity `hooks.json` is a JSON object whose **top-level keys are hook group names** (for example user-owned `"orca-status"` or `"glance"`), each mapping to optional `"enabled": boolean` and event arrays: flat handler lists for `SessionStart`, `PreInvocation`, `PostInvocation` and `Stop`, and `{ "matcher": "<regex|*>", "hooks": [{ "type": "command", "command": "...", "timeout": 30 }] }` groups for `PreToolUse` and `PostToolUse`. All stdin/stdout payloads use strict protojson camelCase (`conversationId`, `workspacePaths`, `hookEventName`, `toolCall`, `injectSteps`, `terminationBehavior`); unknown stdout keys fail deserialization and user/workspace hooks fail open. `PreInvocation` fires before **every** model call in a turn (`invocationNum` `0, 1, ...`), so turn-level injections must gate on `invocationNum == 0` or idempotent scratch state, and `Stop` handlers returning `{"decision": "continue"}` must check `continuationActive` to prevent infinite loops. Any hook write or merge must preserve unrelated top-level named hook objects byte-for-byte.
- Three-tier delegation and concurrency: (1) single or bounded specialist delegation uses `invoke_subagent` (targeting discovered `subagent: true` agents); (2) programmatic fan-out, staged pipelines and schema-checked aggregation use `run_workflow` (Python 3.8+ scripts with `phase`, `agent(..., schema=..., workspace="inherit"|"share"|"branch", model=...)`, `parallel`, `pipeline`, `call_tool` and `trajectory`, where `"share"` and `"branch"` workspaces are ephemeral and deleted when the workflow agent exits); (3) multi-agent message-board collaboration uses `/swarm` (`swarm`, `post_message`, `read_board`, zero-token `swarm_wait(since=...)`, `fork`, `workspace: "inherit"|"share"|"branch"`), which carries `disable-model-invocation: true` and must only be managed when the user explicitly invoked `/swarm`, an active swarm already exists, or an explicit skill contract instructs it.
- MCP and interactive choice: MCP servers live in `~/.gemini/config/mcp_config.json` and `<plugin_dir>/mcp_config.json` under `mcpServers` supporting Stdio (`command`, `args`, `env`) and Streamable HTTP (`url` / `serverUrl`; legacy HTTP+SSE requires a stdio bridge). Material branch-changing human decisions use native `ask_question` (`questions: [{ question, options, is_multi_select }]`) when exposed in the active toolset.
- Current Meta_Kim integration boundary: Antigravity is cataloged as `dependency_install_target`, not a `config/sync.json` `runtime_projection` or headless stage-runner target. Workspace `.agents/skills/meta-theory/` and `AGENTS.md` are shared through Codex/Gemini project sync, `~/.gemini/config/skills/meta-theory/` (or `$META_KIM_ANTIGRAVITY_HOME` / `$ANTIGRAVITY_HOME`) is synced as a companion global skill alongside `gemini` global sync, and `discoverNativeHostInventory` inspects Antigravity surfaces read-only without mutating `hooks.json`, `mcp_config.json` or `config.json`.

## Do

Produce actual Critical, Fetch and Thinking artifacts from this host using the governed entry and active tool schemas (`read_file`, `write_file`, `edit_file`, `run_command`, `ask_question`, `invoke_subagent`, `run_workflow`, or active `/swarm` board tools when in a swarm). Bind each delegated lane's owner, explicit `write_allowlist`, non-goals and verification contract before fan-out, and land or extract changes from ephemeral `"share"` / `"branch"` workspaces before killing a swarm helper or exiting a `run_workflow` agent.

Keep canonical source facts, read-only disk inventory (`discoverNativeHostInventory`), live Language Server plugin inventory (`GetAllPlugins`) and actual session invocation evidence distinct. When curating workspace skills to fit the prompt catalog budget, edit `.agents/skills.json` with literal skill directory names and preserve user-owned global skill directories.

## Do not

Do not write Gemini CLI `.gemini/settings.json` hook payloads (`BeforeAgent` / `BeforeTool`) or Claude `hookSpecificOutput` payloads into Antigravity `hooks.json`. Do not overwrite or delete existing top-level named hook entries (such as `"orca-status"` or `"glance"`), hand-edit mode-0600 `~/.gemini/config/config.json`, or invoke restricted Language Server mutation RPCs (`JetboxWriteState`, `DeletePlugin`, `InstallCustomization`) from `run_command`. Do not start or inspect `/swarm` unprompted outside an active swarm or explicit `/swarm` request, emit dead `plugin://` links instead of `customization://<dir>`, read `GetAllPlugins` unfiltered, or claim that Meta_Kim formally projects Antigravity hooks, MCP servers or custom agents.

## Required packet

Reuse the governed Critical/Fetch/Thinking inputs, worker work orders and `hostInvocationRequestPacket` with their bound task, intent, revision and capability-inventory records. Retain exact `.meta-kim/install-manifest.json` ownership records (`purpose: "antigravity-global-skill"`) separately from read-only native host observations.

## Pass

Companion skill sync passes when `meta:sync:global` (with `gemini` selected) and `--check` verify `~/.gemini/config/skills/meta-theory/` (or the explicit `$META_KIM_ANTIGRAVITY_HOME` / `$ANTIGRAVITY_HOME` override) without unresolved ownership conflicts, and host inventory discovery reports only sanitized public configuration names. Governed task delivery additionally requires fresh host-observed execution, verification output and human acceptance for the current task.

## Fail

Fail any operation that corrupts or clobbers unrelated named hooks in `hooks.json`, mutates `~/.gemini/config/config.json`, leaks commands/tokens/paths through host inventory, uses regex/wildcards in `skills.json` `include_only` / `exclude`, or loses work inside an ephemeral `"share"` / `"branch"` worker workspace. Fail any claim that promotes file presence or `dependency_install_target` compatibility into formal `runtime_projection` or `live_verified` status.

## Block

Block writes when `.meta-kim/install-manifest.json` ownership disagrees with on-disk `skills/meta-theory` bytes or when a requested action requires mutating restricted Antigravity Language Server state (`config.json` / plugin lifecycle RPCs) instead of handing the user a `customization://<dir>` link or `<plugin-card>`. Block native-only workflow steps when the required tool (`ask_question`, `invoke_subagent`, `run_workflow`, or active swarm board tools) is absent from the current session schema, recording the exact capability gap.

## Return to stage

Return to Fetch when workspace `skills.json` truncation, plugin state or active tool availability is unobserved; return to Thinking when delegation boundaries (`invoke_subagent` versus `run_workflow` versus `/swarm`), file ownership slices or hook coexistence rules must be redesigned; and return to Critical when user scope, risk or acceptance criteria change. Preserve settled user decisions unless new evidence invalidates them.

## Verification

Run `node scripts/sync-global-meta-theory.mjs --targets gemini` (and `--check`) in an isolated home environment, verifying `~/.gemini/config/skills/meta-theory/SKILL.md` and explicit `ANTIGRAVITY_HOME` / `META_KIM_ANTIGRAVITY_HOME` resolution plus clean removal via `scripts/uninstall.mjs`. Run `node --test tests/live/native-host-inventory.test.mjs tests/setup/resolve-runtime-home.test.mjs tests/governance/prompt-executability.test.mjs tests/governance/reference-contract.test.mjs` and `npm run meta:check` to confirm catalog, inventory and prompt contracts. For live host verification, inspect projected `GetAllPlugins` output (when unsandboxed) and observe actual Skill loading, `ask_question` or delegation results in a real Antigravity session.

## Writeback

Record companion global skill ownership exclusively through `.meta-kim/install-manifest.json` and task outcomes through the bound run/checkpoint artifacts. Keep `dependency_install_target` catalog evidence, read-only host inventory (`configured_only`) and live session observations distinct; route durable adapter or governance lessons through Evolution review.

## Preserve

Preserve canonical responsibility sources, user-owned `~/.gemini/config/config.json` settings and permissions, existing named hooks in `.agents/hooks.json` and `~/.gemini/config/hooks.json`, installed Marketplace or user plugins under `~/.gemini/config/plugins/`, shared `~/.agents/skills/` and `.agents/skills/` bundles, and uncommitted work across concurrent workspaces.

## Primary documentation

- https://antigravity.google/docs/skills
- https://antigravity.google/docs/rules
- https://antigravity.google/docs/plugins
- https://antigravity.google/docs/hooks
- https://antigravity.google/docs/mcp
- https://antigravity.google/docs/features
- https://antigravity.google/docs/permissions

Reviewed 2026-12-16 against Antigravity 2.41.1 (`agy` 1.5.25) built-in customization specifications (`agy-customizations`, `plugin`, `run-workflow`, `native_swarm`) and read-only local host inspection; Antigravity remains a `dependency_install_target` with companion global skill sync, not a formal `config/sync.json` projection.
