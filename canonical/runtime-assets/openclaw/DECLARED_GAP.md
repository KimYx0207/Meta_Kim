# OpenClaw Declared Gap

## Purpose

This document is the canonical declaration of what Meta_Kim does **not** project into OpenClaw, and why. Meta_Kim's OpenClaw tool-blocking integration is **declarative-only**: Meta_Kim ships identity/workspace files, a template config, the `meta-kim-runtime` MCP, and one lifecycle bridge hook (`mcp-memory-service`). It does not ship the Claude/Codex/Cursor-shaped agents directory, the deny-payload PreToolUse hook surface, or the per-runtime command layer.

This gap is intentional. Treating it as a missing feature — or trying to "fix" it by copying codex/claude projections — would produce runtime shapes OpenClaw does not support and would silently degrade governance. Read this file before opening a work order that touches `openclaw/`.

## Why openclaw has no agents/ projection

Meta_Kim's projection is **workspace-and-template**, not **agent-files**: each role lives in `openclaw/workspaces/<id>/` with `HEARTBEAT.md`, `SOUL.md`, and a manifest. Meta_Kim projects that surface via `canonical/runtime-assets/openclaw/HEARTBEAT.template.md` and `canonical/runtime-assets/openclaw/openclaw.template.json` (rendered to `openclaw/openclaw.template.json` by `npm run meta:sync`). The existing template still uses the legacy `agents.list` array.

**Known compatibility gap, reviewed 2026-12-16:** current OpenClaw configuration uses `agents.entries.<id>` and rejects authored `agents.list` / entry `default`. The SDK's compatibility window for reading legacy plugin data does not make the authored Meta_Kim template current. A separate configuration migration and validation are required before claiming current-host compatibility. This evidence review neither migrates the template nor marks it accepted.

Three reasons Meta_Kim does not project a Claude-shaped `openclaw/agents/*.md` tree:

1. **Governance shape mismatch.** Meta_Kim's `meta-*` owners are nine durable governance files in `canonical/agents/`. OpenClaw uses configured agent entries plus per-workspace `SOUL.md` / `HEARTBEAT.md`; Meta_Kim's legacy template remains subject to the compatibility gap above. Forcing a Claude-shaped `.md` mirror would require either a translation layer or duplicate governance that can drift.
2. **Bootstrap order.** OpenClaw loads `openclaw/openclaw.json` first and resolves workspaces from there. A parallel `openclaw/agents/` tree would either be ignored (false completeness) or shadow the JSON source (two truths). Sync projects choose JSON as the single source.
3. **Meta_Kim's declarative-only tool-blocking projection.** Meta_Kim currently supplies refusal guidance in workspace `HEARTBEAT.md` and `SOUL.md` (`executionBlock=true`), without a verified typed plugin enforcement adapter. There is no Claude-shaped PreToolUse deny payload surface. A "mirror the Claude hook tree here" change would not establish enforcement — it would just create inert files.

## Why openclaw has no hooks/ projection (except mcp-memory-service)

The only Meta_Kim hook shipped into OpenClaw is `canonical/runtime-assets/openclaw/hooks/mcp-memory-service/` — a lifecycle bridge that records `command:new`, `command:reset`, `command:stop`, `session:compact:after` to the MCP Memory Service HTTP API. It complements, and never replaces, OpenClaw's internal `session-memory` store.

Meta_Kim does **not** ship `enforce-agent-dispatch.mjs` to OpenClaw for four reasons:

1. **Different tool-policy protocol.** A PreToolUse hook that returns `permissionDecision: "deny"` is not an OpenClaw typed-plugin adapter. Current official plugin permission documentation uses `before_tool_call` and `requireApproval`; execution requires the allowed decision. Meta_Kim does not have a verified adapter for that protocol.
2. **Capability-gate policy is declarative in OpenClaw.** `executionBlock=true` plus refusal prose is policy and refusal guidance, not a mechanical tool-call security boundary. Adding a script that calls `process.exit(2)` on every `Agent` dispatch would not create a valid typed-plugin adapter and could fight OpenClaw's own policy graph.
3. **Separate event systems.** Claude's `enforce-agent-dispatch.mjs` keys off `Bash|apply_patch|Edit|Write|MultiEdit|...`. OpenClaw's internal command/message lifecycle hooks are separate from typed plugin hooks registered through `api.on(...)`; copying the matcher or treating lifecycle events as typed tool-policy events does not establish enforcement.
4. **Trust review cost.** `AGENTS.md` flags OpenClaw skills/hooks as needing third-party risk and sandbox review. Projecting our Claude hook tree without that review would skip a declared gate.

If a future typed plugin enforcement adapter is built, this section is where the design contract lives; do not silently re-enable by deleting this paragraph.

## Capability Boundary Table

| Surface | Claude Code | Codex | OpenClaw | Cursor |
|---|---|---|---|---|
| `agents/` projection | `.claude/agents/*.md` | `.codex/agents/*.toml` | declared-only (workspaces + legacy `agents.list`; current-host compatibility unverified) | `.cursor/agents/*.md` |
| `hooks/` projection (gate) | `enforce-agent-dispatch.mjs` deny payload | same script projected | **none** (declarative `executionBlock`) | typed hook surface (`failClosed: true`) |
| `hooks/` projection (bridge) | stop / post-format / etc. | mirrors of selected hooks | `mcp-memory-service` only | mirrors of selected hooks |
| `commands/` projection | `.claude/commands/*.md` | Codex native commands | **none** (typed plugin commands only) | Cursor commands + rules |
| `skills/` projection | `.claude/skills/meta-theory/` | `.agents/skills/` | `openclaw/skills/` (extraDirs) | `.cursor/skills/meta-theory/` |
| Capability gate | `META_KIM_CAPABILITY_GATE` PreToolUse | same script, runtime-version dependent | declarative prose + `executionBlock` | `preToolUse` with `failClosed: true` |
| Per-tool deny schema | `{hookSpecificOutput.permissionDecision}` | stdout JSON | host typed-plugin protocol; no verified Meta_Kim adapter | exit 2 + JSON `{permission:"deny"}` |

`declared-only` means Meta_Kim ships the template but does not ship per-agent mirror files or prove that the current host accepts its legacy schema. `none` means no Meta_Kim hook is installed and enforcement is left to OpenClaw's own mechanism (declarative or native).

## User expectations

The repository projection contains the following intended surfaces; their presence is not current-host compatibility or live acceptance:

- the nine `meta-*` governance workspaces, hydrated from `canonical/runtime-assets/openclaw/HEARTBEAT.template.md` and `openclaw.template.json`
- the `meta-kim-runtime` MCP server and its `dispatch_meta_agent` / `list_meta_agents` tools
- the `mcp-memory-service` lifecycle bridge so MCP Memory Service sees OpenClaw checkpoints
- declarative capability-gate enforcement via workspace `HEARTBEAT.md` / `SOUL.md`

A user should **not** expect OpenClaw to provide:

- a `openclaw/agents/*.md` directory mirrored from `canonical/agents/`
- a Claude-shaped `enforce-agent-dispatch.mjs` running on every `Agent` call
- a Bash/Edit `matcher` registry that blocks Edit/Write before they happen
- the same deny-payload schema Claude Code uses
- project-level commands at `openclaw/commands/*.md`

If you find yourself opening an issue that says "OpenClaw is missing X" and X is on the second list, the gap is by design — fix the expectation, not the runtime.

## See also

- `AGENTS.md` § Mechanical Enforcement → `OpenClaw` bullet (the line this document cross-references from)
- `AGENTS.md` § Runtime Tree Map for the four-runtime projection layout
- `canonical/skills/meta-theory/references/global-owner-discovery.md` for the global-first discovery contract that all four runtimes share
- `canonical/runtime-assets/openclaw/HEARTBEAT.template.md` and `openclaw.template.json` for the surfaces that *are* projected
- `canonical/runtime-assets/openclaw/hooks/mcp-memory-service/HOOK.md` for the one bridge hook and its lifecycle contract
- https://docs.openclaw.ai/plugins/sdk-migration/how-to-migrate for the authored agent roster migration
- https://docs.openclaw.ai/gateway/config-agents/entries-and-multi-agent for current `agents.entries` configuration
- https://docs.openclaw.ai/automation/hooks for the internal lifecycle / typed-plugin event boundary
- https://docs.openclaw.ai/plugins/plugin-permission-requests for current plugin approval semantics
