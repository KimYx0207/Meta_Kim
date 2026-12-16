# Runtime evidence re-review — 2026-12-16

Review date: 2026-12-16, Asia/Shanghai. Source baseline: [`7beeedee046c76aab2af3cc62882c2e321228b2f`](https://github.com/KimYx0207/Meta_Kim/commit/7beeedee046c76aab2af3cc62882c2e321228b2f).

## Decision and scope

The 180 capability rows were substantively re-reviewed against current documentation and the exact repository projection sources. The review can be renewed with the corrections below. All 716 declared mode claims, all row-level support/confidence and acceptance fields, automation boundaries, and execution eligibility remain unchanged. This is documentation and repository evidence maintenance, not current-host acceptance or a new runtime compatibility release.

Three separate agent reviews covered Claude Code/Codex, OpenClaw/Cursor, and Gemini CLI/ZCode. An additional agent checked the six projection observations, source bindings, evidence maintenance commands, profile boundaries and actual local regression results. No user device, host account, paid model, native agent session, workflow dispatch or rerun was needed for this review. Individual page-access instants were not retained; this report records the actual review date and requested/resolved URLs without inventing precise fetch times.

## Why the existing gate failed

The matrix root, all 180 review rows and the six conservative-review observations were dated 2026-11-10. On 2026-12-16 they were 36 days old and exceeded the existing 30-day freshness window. Read-only validation produced exactly 361 issues: one root-date error, 180 row-date errors and 180 missing-fresh-review-binding errors. All 23 repository digest bindings across 12 distinct source paths already matched the baseline; there were no other evidence validation categories.

The same baseline reproduced the packaged MCP failure locally: its effective resource returned a blocked/null matrix when review was stale. After the genuine review and regular maintenance commands, the unchanged MCP test passes while retaining zero observed host results, ten missing observations, `observedInCurrentRun: false` and `executionAuthority: false`.

The validator, 30-day threshold, seven-day advance warning, source allowlist, tests and workflow triggers were not changed. The gate will require another substantive review; this patch does not automatically renew evidence or bypass future expiry.

## Findings that changed the written evidence

### Claude Code and Codex

Claude's [old slash-command URL](https://code.claude.com/docs/en/slash-commands) now resolves to [Skills](https://code.claude.com/docs/en/skills). Both actual request and resolved official URL are recorded. Legacy command files remain documented, but a user's local Skills do not automatically become available in cloud/Cowork sessions. The [sandbox documentation](https://code.claude.com/docs/en/sandboxing) explicitly limits the command sandbox: file tools, command Hooks and local MCP are outside it, and native Windows commands do not acquire this isolation. Existing partial support remains partial.

Codex's current [subagent reference](https://learn.chatgpt.com/docs/agent-configuration/subagents) documents `agents.max_concurrent_threads_per_session`; `agents.max_threads` remains a legacy alias. `agents.max_depth` was not re-established in the current subagent/configuration reference. The [command reference](https://learn.chatgpt.com/docs/developer-commands?surface=cli) uses `/subagents` and `/review`; `/agents` manages chats, so the old singular `/agent` example was corrected. The [skill documentation](https://learn.chatgpt.com/docs/build-skills) makes initial description loading client/configuration-dependent.

The repository's `Skill` Hook event and `features.default_mode_request_user_input` setting were not found in the current [Hooks](https://learn.chatgpt.com/docs/hooks) / [configuration](https://learn.chatgpt.com/docs/config-file/config-reference) references. Missing documentation is recorded as unverified scope, not a claim that a feature was removed. Existing Hook partial support and native-choice unknown/unverified states remain unchanged. TOML values, Hook registrations, host authorization and the actual executor are unchanged; comments and explanatory references no longer promise unverified behavior.

### OpenClaw

A real compatibility gap was found: the current [agent roster reference](https://docs.openclaw.ai/gateway/config-agents/entries-and-multi-agent) uses `agents.entries.<id>`, and the [SDK migration reference](https://docs.openclaw.ai/plugins/sdk-migration/how-to-migrate) rejects authored `agents.list` and entry `default`. Meta_Kim's tracked template still emits `agents.list`. Temporary compatibility for old plugin reads does not make that authored configuration valid. The matrix, ledger, declared-gap document and four README translations now explicitly disclose the mismatch and no longer instruct users to merge the legacy roster unchanged into a current host.

This patch does not migrate the template or installer. Such a migration is a separate compatibility change requiring current-host configuration validation. For the affected agent/custom-agent capabilities, interactive/headless acceptance stays `not_run` and execution stays `not_executable`; project/global projections are references and structural smoke is not host acceptance.

The [internal Hook reference](https://docs.openclaw.ai/automation/hooks) and [typed-plugin approval reference](https://docs.openclaw.ai/plugins/plugin-permission-requests) describe distinct event systems. Typed interception uses `before_tool_call` / `requireApproval` and the actual permitted decision. The old declared-gap explanations mixing lifecycle events with generic raise/abort claims were corrected. Meta_Kim still has no verified typed tool-blocking adapter; its current tool-blocking integration remains declarative-only.

### Cursor

Eight original Cursor documentation URLs actually redirected to `docs.grok.com` in this review. Most destinations describe explicit `.cursor` compatibility in Agents Window or legacy `cursor-agent`; the former CLI usage URL lands on Terminal UI. The [Cursor 2.4](https://cursor.com/changelog/2-4), [2.5](https://cursor.com/changelog/2-5) and [sandbox article](https://cursor.com/blog/agent-sandboxing) remain historical Cursor evidence. The redirected CLI documentation did not re-establish legacy Cursor noninteractive write behavior, so that old assertion was qualified.

A redirect is not independent proof of corporate/product succession or Meta_Kim support for Terminal UI. The ledger retains original official source URLs, records this limited evidence scope, and does not add a new source-domain exception. New-product support, current-host acceptance and executable routes are not inferred; the original partial/unknown and unaccepted states remain in force.

### Gemini CLI and ZCode

The five current Gemini pages re-establish the documented Skill, subagent, instruction, Hook-output and MCP schemas within their stated scope. Each of Gemini and ZCode retains 11 documented native row conclusions and 19 unknown row conclusions; no runtime or model was invoked.

ZCode's current [Hook documentation](https://zcode.z.ai/en/docs/hooks) supports workspace Hooks after Trust review. The old statement that the host ignores all project Hooks was therefore corrected in the ledger, runtime guidance and README translations. The actual `scope === 'global'` condition remains unchanged: Meta_Kim still installs only opt-in global Hooks. Current [MCP documentation](https://zcode.z.ai/en/docs/mcp-services) describes workspace duplicate-name precedence and separate native/fallback rules; the old bundled guide's general first-match statement is historical, not a current rule for every resource.

The old [ZCode marketplace source](https://cdn-zcode.z.ai/zcode/official-plugin/marketplace.json) was unavailable through the page-reading tool. Its original `2026-10-17` observation date remains intact and it was not counted as newly read. The five current specific ZCode pages support this review's documented scope. Prior plugin details retain their original review date and are not presented as newly reviewed here.

## Preserved capability conclusions

The following counts describe row-level host support, not successful invocation. All are identical to the baseline.

| Runtime | Rows | Native | Partial | Unknown | Not applicable |
| --- | ---: | ---: | ---: | ---: | ---: |
| claude_code | 30 | 15 | 4 | 0 | 11 |
| codex | 30 | 10 | 7 | 2 | 11 |
| openclaw | 30 | 7 | 10 | 2 | 11 |
| cursor | 30 | 10 | 9 | 0 | 11 |
| gemini | 30 | 11 | 0 | 19 | 0 |
| zcode | 30 | 11 | 0 | 19 | 0 |

There are 716 actual `claimsByMode` records, not 900: the first four runtimes each declare 104, while Gemini and ZCode each declare 150. The complete mode objects, not just selected status fields, were compared against the immutable baseline and are identical. No test source or workflow was modified by this evidence-maintenance patch.

## Maintainer operations and source binding

The repository's existing pin checker and recorder first verified all six projection observations. After intended text/comment changes, the official refresh command updated five expected bindings: the Codex canonical-assets directory and AGENTS.md, the OpenClaw canonical-assets directory, and the shared native-projection script in the Gemini and ZCode observations. No template value or executable projection logic changed.

```sh
node scripts/refresh-runtime-evidence-pins.mjs
node scripts/record-runtime-capability-evidence.mjs --roll-review --date 2026-12-16 --rationale 'Reviewed all 180 rows against current official documentation and exact repository sources; recorded source redirects and compatibility gaps without host acceptance or execution promotion.'
node scripts/refresh-runtime-evidence-pins.mjs --check
node scripts/check-runtime-evidence-review.mjs
node scripts/validate-runtime-matrix.mjs
```

The regular roller renewed 187 review bindings: the matrix root, 180 row reviews and six conservative-review observations. The 39 actually read official-document observations and six rechecked repository observations record this review date. The inaccessible historical ZCode observation was left dated 2026-10-17. Observation IDs remain stable for existing references; their IDs are not newly fabricated invocation receipts. The roller preserves nonblank row rationales, so this report records the actual new review instead of relying on its command-line rationale alone.

A final wording correction to the OpenClaw declared-gap document was followed by another official pin refresh/check. The same five baseline-to-final bindings account for all pin changes. The repository digest contract normalizes UTF-8 line endings and binds sorted relative paths plus file digests; no ad hoc raw-directory checksum or silent read-time repair was substituted.

## Actual verification

Tests ran in an isolated cloud checkout under Node 24.24.0. Basic evidence/MCP tests require only Node and the full repository closure. Additional lane dependencies were installed using the locked `npm ci --engine-strict --ignore-scripts --no-audit --no-fund` path; TLS verification remained enabled with the runtime-provided CA. These local tests consume no GitHub Actions runner minutes and invoke no paid models.

| Check | Actual result |
| --- | --- |
| Baseline projection pins | All 23 bindings matched; no drift |
| Baseline actual freshness check | Failed with 361 freshness issues |
| Baseline actual MCP contract test | 15 passed, 1 failed at the blocked/null matrix assertion, 1 pre-existing Windows-only skip |
| Renewed freshness / matrix / pin checks | Passed; current review, 0 issues, 30 days remaining at the observed clock |
| Exact runtime-evidence workflow test set | 50 tests: 49 passed, 0 failed, 1 existing Windows-junction-only skip on Linux |
| Localized documentation / offline npm package semantics | 12 tests passed, 0 failed, 0 skipped after the true Skill entrypoint was restored to the existing AGENTS tree entry |
| Final source/privacy boundary and whitespace checks | Existing validator and git diff --check passed; the only new public-doc exception names this report exactly |
| Existing native projection / consumer / pin-maintenance regressions | Exit 0; 25 tests passed, 0 failed, 0 skipped; 171.213 seconds |
| Existing isolated CI core lane | Exit 0; 725.465 seconds; see the bounded outcome notes below |
| Existing isolated CI governance lane | Exit 0; 735.396 seconds; see the bounded outcome notes below |

The runtime-evidence command was the workflow's unchanged six-file test set:

```sh
node --test tests/governance/runtime-evidence-review-maintenance.test.mjs tests/governance/runtime-capability-evidence.test.mjs tests/governance/runtime-capability-matrix.test.mjs tests/setup/runtime-capability-evidence-review-roll.test.mjs tests/setup/runtime-capability-evidence-record.test.mjs tests/setup/mcp-runtime-resource-contract.test.mjs
node --test tests/setup/refresh-runtime-evidence-pins.test.mjs tests/governance/runtime-capability-consumers.test.mjs tests/setup/native-runtime-projection.test.mjs
npm run meta:test:ci -- --suite core
npm run meta:test:ci -- --suite governance
```

The two full lane commands use separate checkout copies and their existing credential-free isolated runner, so their preparation steps cannot race over the same projection files. Their source snapshot precedes final README compatibility wording, one declared-gap wording correction, the single AGENTS entrypoint clarification, and this report's exact publication exception; those later documentation changes receive final documentation/package, diff/pin/gate checks separately. No test was removed or rewritten to obtain a pass. Native projection tests exercise actual isolated install/update/check/uninstall and package persistence after source removal; those structural results are not host execution acceptance.

The extra documentation regression initially exposed a pre-existing assertion failure: AGENTS.md omitted the complete `.agents/skills/meta-theory/SKILL.md` path, and the exact baseline AGENTS.md plus sync configuration also lacked it. The existing tree entry now states that actual shared Skill entrypoint. The test was retained, all 12 documentation/package checks then passed, and the AGENTS source pin was refreshed again. This was a documentation correction, not a change to installation or runtime behavior.

### Bounded lane outcome notes

This is the pre-commit verification snapshot. Both complete isolated lane commands finished with exit 0 before the final source freeze: core took 725.465 seconds and governance took 735.396 seconds.

Across the core command's reported test stages, 1,923 tests were reported: 1,917 passed, zero failed and six retained their existing conditional skips. Those skips concern a Windows-only check and local-private planning documents absent from the isolated checkout. The governance command reported 1,291 tests: 1,251 passed, zero failed and 40 retained existing conditional skips. Thirty-eight require an explicitly selected real Kim_Service/professional-method source, which this standalone isolated lane did not provide; two are Windows-only checks. The separate dependency-calculation workflow supplies its reviewed source through its existing environment binding. No skip condition or test source was changed in this maintenance.

The lane counts are command-level reports and are not added to the focused groups as a claim of unique coverage. Their full receipts are retained separately, alongside the natural GitHub checks for the committed SHA. These local fixture/product regressions do not establish current-host acceptance, all-platform installation success, full-release verification or live certification. This dated report does not need another commit merely to append later remote check results.

## Profile snapshots and remaining work

Canonical document review does not renew host observations. The effective loader validates the canonical matrix first, then independently validates immutable profile attempt/source-report/raw-artifact digests and their original timestamps. Persisted evidence remains advisory, with `observedInCurrentRun: false` and `executionAuthority: false`. Portable snapshots cannot satisfy release resolution. No user profile, receipt, snapshot, host timestamp or release binding was rewritten or rebound by this maintenance.

OpenClaw's roster compatibility migration, Codex's unverified legacy event/settings, and any current-host runtime acceptance remain separate work with their own evidence requirements. This patch renews an honest, conservative review and repairs its CI dependency; it does not publish an npm release, enable new hooks, select a model, grant permissions or claim live certification.

## Source access record

The following 56 distinct requested URLs were actually attempted. One historical marketplace URL was unavailable. Requested and resolved URLs are distinguished where a redirect occurred. Additional migration/permission references supplement the ledger's original sources; redirected domains were not added to the ledger's authority allowlist.

| Runtime / requested source | Observed result and scope |
| --- | --- |
| claude_code · [https://code.claude.com/docs/en/sub-agents](https://code.claude.com/docs/en/sub-agents) | read_success. Separate subagent contexts, custom instructions, tool lists, permission modes, and file-based definitions remain documented. Scope and plugin restrictions matter; no Meta_Kim custom-agent loading was exercised. |
| claude_code · [https://code.claude.com/docs/en/tools-reference](https://code.claude.com/docs/en/tools-reference) | read_success. File, shell, web, background, and AskUserQuestion tools are documented. The optional timeout applies only to AskUserQuestion multiple-choice questions; it is not evidence that an authorization prompt was approved. |
| claude_code · [https://code.claude.com/docs/en/hooks](https://code.claude.com/docs/en/hooks) | read_success. Lifecycle hooks, event-specific output, PreToolUse denial, and user/project/local/managed scopes remain documented. Managed policy and cloud-session loading can exclude local hooks. |
| claude_code · [https://code.claude.com/docs/en/sandboxing](https://code.claude.com/docs/en/sandboxing) | read_success. The documented command sandbox covers macOS, Linux and WSL2, with native Windows commands unsandboxed. File tools, command hooks and local MCP remain outside that sandbox. The page explicitly disclaims a complete security boundary. |
| claude_code · [https://code.claude.com/docs/en/permission-modes](https://code.claude.com/docs/en/permission-modes) | read_success. Permission modes and differing defaults are documented. Client, version, provider, managed settings, and actual session policy still control applicability. |
| claude_code · [https://code.claude.com/docs/en/slash-commands](https://code.claude.com/docs/en/slash-commands) | read_success_redirect → [https://code.claude.com/docs/en/skills](https://code.claude.com/docs/en/skills). The old slash-commands URL redirects to skills. SKILL.md and legacy .claude/commands are supported. Local user skills do not automatically reach cloud/Cowork sessions; account or repository scope is required. |
| claude_code · [https://code.claude.com/docs/en/mcp](https://code.claude.com/docs/en/mcp) | read_success. Local stdio and remote HTTP/SSE transports remain documented. A configuration entry alone does not show a server connection, authentication, or successful tool call. |
| claude_code · [https://code.claude.com/docs/en/memory](https://code.claude.com/docs/en/memory) | read_success. CLAUDE.md, scoped rules and auto memory are contextual instructions. The page explicitly separates such context from enforced settings. Documentation does not prove local loading or saved-memory behavior. |
| codex · [https://learn.chatgpt.com/docs/agent-configuration/subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) | read_success. Parallel subagents and TOML custom local agents inherit parent permissions. The documented concurrency key is agents.max_concurrent_threads_per_session; max_threads remains a legacy alias. Neither this page nor the config reference re-established agents.max_depth. |
| codex · [https://learn.chatgpt.com/docs/build-skills](https://learn.chatgpt.com/docs/build-skills) | read_success. SKILL.md metadata and deferred instruction loading remain supported; repository discovery uses .agents/skills. CLI 0.176.0 onward defaults to names and locations in the initial list; descriptions are optional there. Discovery still does not prove invocation. |
| codex · [https://learn.chatgpt.com/docs/extend/mcp?surface=cli](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) | read_success. CLI, IDE and config.toml support stdio/Streamable HTTP, with per-surface authentication and execution environment controls. Cached catalog readiness can precede connection; actual tool calls need a live connection. |
| codex · [https://learn.chatgpt.com/docs/hooks](https://learn.chatgpt.com/docs/hooks) | read_success. Trusted lifecycle hooks and PreToolUse denial remain documented, including apply_patch file-edit coverage. Unsupported PreToolUse output can fail the hook yet continue the call. No Skill event was found. Local hooks do not prove cloud orchestration coverage. |
| codex · [https://learn.chatgpt.com/docs/config-file/config-reference](https://learn.chatgpt.com/docs/config-file/config-reference) | read_success. Filesystem/network profiles, command tools and approval policy are documented; local and cloud scopes differ. No current entries for agents.max_depth or default_mode_request_user_input were found. Their presence in repository templates is not proof of active host behavior. |
| codex · [https://learn.chatgpt.com/docs/agent-configuration/agents-md](https://learn.chatgpt.com/docs/agent-configuration/agents-md) | read_success. Global/project instruction loading, precedence and size limits remain documented. This is prompt-context discovery, not execution authorization or successful Meta_Kim installation. |
| codex · [https://learn.chatgpt.com/docs/developer-commands?surface=cli](https://learn.chatgpt.com/docs/developer-commands?surface=cli) | read_success. Interactive /review and /subagents are documented alongside non-interactive CLI commands. /agents manages chats. The prior summary's singular /agent is not re-established by the current command reference; ChatGPT web has a separate command surface. |
| openclaw · [https://docs.openclaw.ai/tools/ask-user](https://docs.openclaw.ai/tools/ask-user) | readable. Structured questions exist on supported primary-session/channel surfaces; they gather input and do not substitute for execution authorization. Keep Meta_Kim native choice unknown; no integrated host question was exercised. |
| openclaw · [https://docs.openclaw.ai/tools/exec-approvals](https://docs.openclaw.ai/tools/exec-approvals) | readable. Host execution approval and fallback behavior are documented as a policy boundary. Configuration and documentation do not demonstrate enforcement in this session. |
| openclaw · [https://docs.openclaw.ai/plugins/plugin-permission-requests](https://docs.openclaw.ai/plugins/plugin-permission-requests) | readable. before_tool_call may request approval; only a permitted exact approval allows the current action, while absent, mismatched or expired decisions block. This is separate from exec approval and general questions; Meta_Kim has no verified typed adapter. |
| openclaw · [https://docs.openclaw.ai/tools/subagents](https://docs.openclaw.ai/tools/subagents) | readable. Subagents have separate sessions, return results, support background work, optional sandboxing and configurable nesting. No invocation of a Meta_Kim agent was tested. |
| openclaw · [https://docs.openclaw.ai/cli/mcp](https://docs.openclaw.ai/cli/mcp) | readable. The index distinguishes OpenClaw serving MCP from its outbound managed server registry; configuration inspection differs from a live capability probe. Saved definitions do not prove a runtime consumed the Meta_Kim MCP. |
| openclaw · [https://docs.openclaw.ai/tools/permission-modes](https://docs.openclaw.ai/tools/permission-modes) | readable. Host exec policy and ACPX/harness permission settings are separate layers; noninteractive behavior has explicit constraints. Do not infer host acceptance or loosen either policy. |
| openclaw · [https://docs.openclaw.ai/automation/hooks](https://docs.openclaw.ai/automation/hooks) | readable. Internal lifecycle handlers run in the Gateway; typed plugin interception via api.on is a different surface. Eligible/enabled is distinct from loaded and fired. Internal hooks are trusted Gateway code; they are not a typed enforcement adapter or a sandbox. |
| openclaw · [https://docs.openclaw.ai/concepts/memory](https://docs.openclaw.ai/concepts/memory) | readable. Durable memory uses saved workspace Markdown and source-specific import/provenance handling. This does not show that Meta_Kim's HTTP memory bridge executed or saved anything. |
| openclaw · [https://docs.openclaw.ai/tools/skills](https://docs.openclaw.ai/tools/skills) | readable. SKILL.md inventory and activation depend on configuration, required binaries and environment; sandbox tools need their own available dependencies. Installed or discovered does not prove active use. |
| openclaw · [https://docs.openclaw.ai/tools/slash-commands](https://docs.openclaw.ai/tools/slash-commands) | readable. Text and native slash commands have channel-dependent behavior; native skill commands are not universal. Keep command/slash support partial and do not assume every channel has the same interface. |
| openclaw · [https://docs.openclaw.ai/tools](https://docs.openclaw.ai/tools) | readable. Tool overview documents filesystem, execution, web/browser capabilities and related policy/sandbox boundaries. A catalog is not a current-host tool probe. |
| openclaw · [https://docs.openclaw.ai/tools/apply-patch](https://docs.openclaw.ai/tools/apply-patch) | readable. apply_patch is documented with workspace/session containment rules. No local patch-tool probe was run; existing unknown host claim remains unknown. |
| cursor · [https://cursor.com/docs/subagents](https://cursor.com/docs/subagents) | redirected_readable → [https://docs.grok.com/build/agents-window/subagents](https://docs.grok.com/build/agents-window/subagents). Redirected page explicitly describes .cursor/agents project files and legacy cursor-agent, with different user/cloud scopes. Evidence of a documented compatibility surface only; no product succession identity or Meta_Kim acceptance was independently established. |
| cursor · [https://cursor.com/docs/skills](https://cursor.com/docs/skills) | redirected_readable → [https://docs.grok.com/build/agents-window/skills](https://docs.grok.com/build/agents-window/skills). Redirected page documents .cursor skill locations, discovery and explicit-only slash invocation. Agents Window and Terminal UI imports/scopes differ; do not transfer all new-product claims to Cursor or Meta_Kim. |
| cursor · [https://cursor.com/docs/hooks](https://cursor.com/docs/hooks) | redirected_readable → [https://docs.grok.com/build/agents-window/hooks](https://docs.grok.com/build/agents-window/hooks). Redirected page distinguishes .cursor/hooks.json version 1/camelCase events from Terminal UI configuration; failClosed handles crashes/timeouts. Meta_Kim hook configuration presence is not observed hook execution, including cloud initial read-only turns. |
| cursor · [https://cursor.com/changelog/2-4](https://cursor.com/changelog/2-4) | readable. Historical Cursor changelog documents custom subagents/skills, Ask Question in conversations, and mode-transition requests. It does not grant arbitrary Meta_Kim popup authority or current-host acceptance. |
| cursor · [https://cursor.com/docs/cli/using](https://cursor.com/docs/cli/using) | redirected_readable → [https://docs.grok.com/build/modes-and-commands](https://docs.grok.com/build/modes-and-commands). The actual redirect now lands on a Terminal UI modes/commands page. The prior assertion that this page proves legacy Cursor CLI noninteractive write behavior was not re-established; qualify the ledger summary. |
| cursor · [https://cursor.com/docs/cloud-agent](https://cursor.com/docs/cloud-agent) | redirected_readable → [https://docs.grok.com/build/agents-window/cloud-agent](https://docs.grok.com/build/agents-window/cloud-agent). Redirected Agents Window page documents isolated cloud VMs and parallel work. Cloud behavior is distinct from local configuration and does not verify Meta_Kim cloud integration. |
| cursor · [https://cursor.com/changelog/2-5](https://cursor.com/changelog/2-5) | readable. Historical Cursor changelog documents async/nested subagents and network/filesystem sandbox controls. Historical feature documentation does not prove current installation or behavior. |
| cursor · [https://cursor.com/docs/rules](https://cursor.com/docs/rules) | redirected_readable → [https://docs.grok.com/build/agents-window/rules](https://docs.grok.com/build/agents-window/rules). Redirected page documents project/user/team rules, AGENTS.md, and .cursor/rules/*.mdc for Agents Window. Terminal UI uses different rule extensions/import behavior; automatic conversation memory remains unverified. |
| cursor · [https://cursor.com/blog/agent-sandboxing](https://cursor.com/blog/agent-sandboxing) | readable. Cursor's engineering article describes different platform sandbox implementations, with Windows using WSL2 in this account. Do not equate Windows-native acceptance with WSL2 or infer local enforcement. |
| cursor · [https://cursor.com/docs/agent/overview](https://cursor.com/docs/agent/overview) | redirected_readable → [https://docs.grok.com/build/agents-window/agent/overview](https://docs.grok.com/build/agents-window/agent/overview). Redirected overview describes file/search/edit, terminal, web/browser and question tools. Tool availability documentation is not Meta_Kim invocation or acceptance. |
| cursor · [https://cursor.com/docs/mcp](https://cursor.com/docs/mcp) | redirected_readable → [https://docs.grok.com/build/agents-window/mcp](https://docs.grok.com/build/agents-window/mcp). Redirected MCP page documents project/global .cursor/mcp.json and transports; hosted cloud has distinct configuration ownership. Some Terminal UI compatibility imports exist, but do not establish whole-product Meta_Kim support. |
| openclaw · [https://docs.openclaw.ai/gateway/config-agents/entries-and-multi-agent](https://docs.openclaw.ai/gateway/config-agents/entries-and-multi-agent) | readable. Current agent roster is keyed agents.entries; the old default marker is retired. Workspace, state and nested-agent policies are explicit. Meta_Kim's existing agents.list template is a confirmed schema compatibility gap. |
| openclaw · [https://docs.openclaw.ai/plugins/sdk-migration/how-to-migrate](https://docs.openclaw.ai/plugins/sdk-migration/how-to-migrate) | readable. Authored agents.list and boolean default markers are rejected. Temporary old-plugin in-memory read compatibility does not permit writing legacy configuration. Do not run migrations or alter provider configuration in this Actions optimization task. |
| openclaw · [https://docs.openclaw.ai/concepts/agent-workspace](https://docs.openclaw.ai/concepts/agent-workspace) | readable. Workspace is a context/default-directory boundary, not isolation; current per-agent workspace settings use agents.entries. No current-host sandbox validation was performed. |
| openclaw · [https://docs.openclaw.ai/concepts/multi-agent](https://docs.openclaw.ai/concepts/multi-agent) | readable. Each agent has workspace/state/session ownership; sharing agentDir can collide, and plugin storage may need separate scoping. Documentation supports the separation principle, not acceptance of Meta_Kim's legacy roster format. |
| cursor · [https://docs.grok.com/build/agents-window/agent/security/run-modes](https://docs.grok.com/build/agents-window/agent/security/run-modes) | readable. Additional redirected-documentation-family reference explicitly separates Agents Window and Terminal UI and names legacy cursor-agent configuration. Keep out of ledger sourceRefs if current allowed-source policy excludes this domain; do not modify that policy merely to pass review. |
| cursor · [https://docs.grok.com/build/agents-window/reference/permissions](https://docs.grok.com/build/agents-window/reference/permissions) | readable. Additional reference describes .cursor permissions.json for Agents Window and a separate Terminal UI policy. This is supplementary scope evidence, not proof of legacy noninteractive write behavior or product succession. |
| cursor · [https://cursor.com/docs/cli/headless](https://cursor.com/docs/cli/headless) | redirected_readable → [https://docs.grok.com/build/cli/headless-scripting](https://docs.grok.com/build/cli/headless-scripting). Additional former headless URL also redirects into the new CLI documentation; no cursor-agent match was found. It does not restore the missing legacy CLI behavior claim. |
| gemini · [https://geminicli.com/docs/cli/skills/](https://geminicli.com/docs/cli/skills/) | read. User and workspace skill directories, .agents alias precedence, progressive activation and explicit skill consent remain documented. |
| gemini · [https://geminicli.com/docs/core/subagents/](https://geminicli.com/docs/core/subagents/) | read. Custom Markdown/YAML agents in .gemini/agents and ~/.gemini/agents are documented. Agent enablement is host configuration, not evidence of Meta_Kim execution. |
| gemini · [https://geminicli.com/docs/cli/gemini-md/](https://geminicli.com/docs/cli/gemini-md/) | read. Global GEMINI.md and trusted workspace/ancestor context are documented; AGENTS.md can be configured as an alternate filename. |
| gemini · [https://geminicli.com/docs/hooks/reference/](https://geminicli.com/docs/hooks/reference/) | read. BeforeTool uses tool_name/tool_input and top-level deny/block decision; denial and whole-loop termination have distinct outputs. |
| gemini · [https://geminicli.com/docs/tools/mcp-server/](https://geminicli.com/docs/tools/mcp-server/) | read. settings.json mcpServers, stdio/SSE/HTTP transports and server trust/filtering are documented; configuration alone does not prove a live connection. |
| zcode · [https://zcode.z.ai/en/docs/skill](https://zcode.z.ai/en/docs/skill) | read. User/project SKILL.md directories, .agents compatibility and description-driven discovery remain documented. |
| zcode · [https://zcode.z.ai/en/docs/subagents](https://zcode.z.ai/en/docs/subagents) | read. User/project Markdown definitions, project/global instruction injection, tool allowlists and no recursive dispatch are documented. |
| zcode · [https://zcode.z.ai/en/docs/hooks](https://zcode.z.ai/en/docs/hooks) | read. Current documentation supports reviewed workspace hooks and user hooks. New/modified workspace hooks remain inactive until Trust review. This conflicts with the old claim that the host ignores all project hooks; Meta_Kim adapter activation is separate. |
| zcode · [https://zcode.z.ai/en/docs/mcp-services](https://zcode.z.ai/en/docs/mcp-services) | read. User ~/.zcode/cli/config.json and project .zcode/config.json use mcp.servers. Within a scope .zcode takes precedence; workspace duplicate names beat user names. Workspace servers require host trust. |
| zcode · [https://zcode.z.ai/en/docs/qa](https://zcode.z.ai/en/docs/qa) | read. Current FAQ confirms global ~/.zcode/AGENTS.md and the cli/config.json configuration location. |
| zcode · [https://cdn-zcode.z.ai/zcode/official-plugin/marketplace.json](https://cdn-zcode.z.ai/zcode/official-plugin/marketplace.json) | unavailable_via_web_tool. Do not refresh the old bundled-guide observation as a newly fetched source. Preserve its historical timestamp and scope limitation; current claims were reviewed using official ZCode pages above. |
