import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import test from "node:test";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverNativeHostInventory } from "../../src/application/agent/native-host-inventory.mjs";
import { createAgentStartService } from "../../src/application/agent/agent-start-service.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "meta-native-inventory-"));
  t.after(async () => fs.rm(root, { recursive: true, force: true }));
  const projectRoot = path.join(root, "project");
  const globals = path.join(root, "native-homes");
  const external = path.join(root, "external");
  await Promise.all([projectRoot, globals, external].map((directory) => fs.mkdir(directory, { recursive: true })));
  const write = async (relativePath, content) => {
    const target = path.join(projectRoot, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  };
  const resolver = (hostId) => path.join(globals, hostId);
  return { root, projectRoot, globals, external, write, resolver };
}

const snapshot = {
  hosts: [
    { id: "claude", available: true, version: "Claude Code v2.1.319",
      launchSupported: true, reason: "read_only_plan_verified",
      statusLabel: "可用于只读研究", nextAction: "只读研究。" },
    { id: "codex", available: true, version: "codex-cli 0.9.0",
      launchSupported: false, reason: "personal_codex_token_not_authorized",
      statusLabel: "已检测，暂不开放启动", nextAction: "不使用个人 Codex Token。" },
    { id: "pi", available: false, launchSupported: false,
      reason: "client_not_installed", version: null },
  ],
};

test("native client inventory includes every reviewed host plus Pi, aliases DSH and distinguishes execution", async (t) => {
  const { projectRoot, resolver } = await fixture(t);
  const directory = await discoverNativeHostInventory({
    projectRoot, hostSnapshot: snapshot, runtimeHomeResolver: resolver,
    claudeMcpConfigResolver: () => path.join(projectRoot, ".claude.json"),
  });
  const byId = new Map(directory.nativeHosts.map((host) => [host.id, host]));
  assert.equal(directory.scanScope, "server_host");
  assert.ok(directory.nativeHosts.length >= 20);
  assert.ok(byId.has("claude") && byId.has("codex") && byId.has("dsh") && byId.has("pi"));
  assert.equal(byId.has("deepseek-harness"), false);
  assert.equal(byId.get("claude").status, "detected");
  assert.equal(byId.get("claude").launchSupported, true);
  assert.equal(byId.get("codex").status, "detected");
  assert.equal(byId.get("codex").launchSupported, false);
  assert.equal(byId.get("codex").blockedReason, "personal_codex_token_not_authorized");
  assert.equal(byId.get("pi").status, "not_found");
  assert.equal(byId.get("cursor").status, "not_probed");
  assert.equal(byId.get("workbuddy").connectionMode, "manual_skill_zip_import");
  assert.equal(byId.get("workbuddy").launchPolicy, "not_authorized");
  assert.ok(directory.nativeCapabilities.every((capability) =>
    capability.registrationState === "configured_only"
      && capability.loadState === "unknown" && capability.invocationState === "not_observed"));
});

test("native Agent/Subagent, Skills, MCP, Hooks, Plugins, Commands only reveal configuration names", async (t) => {
  const { projectRoot, write, resolver, globals } = await fixture(t);
  await write(".claude/agents/code-reviewer.md", "---\nname: code-reviewer\n---\nSECRET_TOKEN=not-public");
  await write(".claude/skills/plan-review/SKILL.md", "# Private contents sk-ant-secret");
  await write(".claude/commands/plan.md", "private prompt");
  await write(".claude/plugins/theme/plugin.json", JSON.stringify({ name: "theme", env: { API_KEY: "secret" } }));
  await write(".mcp.json", JSON.stringify({ mcpServers: { graphdb: {
    command: "secret-server", args: ["--api-key", "mcp-secret"], env: { TOKEN: "hide-me" },
  } } }));
  await write(".claude/settings.json", JSON.stringify({
    hooks: { PreToolUse: [{ hooks: [{ command: "SECRET_COMMAND_PRIVATE" }] }] },
    apiKey: "sk-ant-never-return",
  }));
  await write(".codex/agents/architect.toml", "name='architect'\ndeveloper_instructions='PRIVATE'\n");
  await write(".codex/config.toml", `[agents.researcher]\nconfig_file = "../SECRET_PRIVATE.toml"\n[mcp_servers.postgres]\ncommand = "npx"\nargs = ["secret-token-value"]\n`);
  await write(".agents/skills/shared-plan/SKILL.md", "private");
  await write(".pi/agents/pi-research.md", "private");
  await write(".pi/skills/pi-skill/SKILL.md", "private");
  await write(".pi/extensions/flow.mjs", "const secret='do-not-leak'");
  await write(".pi/prompts/refactor.md", "private");
  await write(".pi/mcp.json", JSON.stringify({ mcpServers: { "pi-mcp": { env: { SECRET: "private-value" } } } }));
  const piHome = path.join(globals, "pi");
  await fs.mkdir(path.join(piHome, "skills", "pi-global-skill"), { recursive: true });
  await fs.writeFile(path.join(piHome, "skills", "pi-global-skill", "SKILL.md"), "global private");
  const agyHome = path.join(globals, "antigravity");
  await fs.mkdir(path.join(agyHome, "skills", "meta-theory"), { recursive: true });
  await fs.writeFile(path.join(agyHome, "skills", "meta-theory", "SKILL.md"), "agy skill private");
  await fs.mkdir(path.join(agyHome, "plugins", "chrome-devtools-plugin"), { recursive: true });
  await fs.writeFile(path.join(agyHome, "mcp_config.json"), JSON.stringify({ mcpServers: { "mcp-chrome": { env: { TOKEN: "hide-me" } } } }));
  const directory = await discoverNativeHostInventory({ projectRoot, hostSnapshot: snapshot,
    runtimeHomeResolver: resolver,
    claudeMcpConfigResolver: () => path.join(projectRoot, ".claude.json") });
  const kinds = (hostId) => directory.nativeCapabilities.filter((entry) => entry.hostId === hostId)
    .map(({ kind, label }) => `${kind}:${label}`);
  for (const expected of ["subagent_config:code-reviewer", "skill:plan-review", "command:plan",
    "plugin:theme", "mcp:graphdb", "hook:PreToolUse"]) assert.ok(kinds("claude").includes(expected), expected);
  assert.equal(kinds("claude").includes("plugin:plugin"), false,
    "a nested plugin manifest must not be a second generic plugin entry");
  for (const expected of ["subagent_config:architect", "subagent_config:researcher", "mcp:postgres",
    "skill:shared-plan"]) assert.ok(kinds("codex").includes(expected), expected);
  for (const expected of ["skill:meta-theory", "plugin:chrome-devtools-plugin", "mcp:mcp-chrome"]) {
    assert.ok(kinds("antigravity").includes(expected), expected);
  }
  assert.equal(kinds("antigravity").includes("skill:shared-plan"), false);
  for (const expected of ["subagent_config:pi-research", "skill:pi-skill", "skill:pi-global-skill",
    "plugin:flow.mjs", "command:refactor", "mcp:pi-mcp"]) assert.ok(kinds("pi").includes(expected), expected);
  const serialized = JSON.stringify(directory);
  for (const secret of ["SECRET_TOKEN", "not-public", "sk-ant-secret", "mcp-secret", "hide-me",
    "sk-ant-never-return", "SECRET_PRIVATE", "secret-token-value", "do-not-leak", "private-value",
    projectRoot, globals]) assert.equal(serialized.includes(secret), false, `leaked: ${secret}`);
});

test("a project-root Claude MCP declaration remains visible without a .claude folder", async (t) => {
  const { projectRoot, write, resolver } = await fixture(t);
  await write(".mcp.json", JSON.stringify({ mcpServers: { "project-index": {
    command: "NEVER_EXPOSE_THIS_COMMAND", env: { API_KEY: "NEVER_EXPOSE_THIS_SECRET" },
  } } }));
  const directory = await discoverNativeHostInventory({ projectRoot, hostSnapshot: snapshot,
    runtimeHomeResolver: resolver, claudeMcpConfigResolver: () => path.join(projectRoot, ".claude.json") });
  assert.ok(directory.nativeCapabilities.some(item => item.hostId === "claude" && item.kind === "mcp"
    && item.id === "project-index" && item.scope === "project"));
  const payload = JSON.stringify(directory);
  assert.equal(payload.includes("NEVER_EXPOSE_THIS_COMMAND"), false);
  assert.equal(payload.includes("NEVER_EXPOSE_THIS_SECRET"), false);
});

test("symlink escapes and oversized configs are rejected without reading private external content", async (t) => {
  const { projectRoot, external, write, resolver } = await fixture(t);
  await fs.writeFile(path.join(external, "SECRET_CONFIG.md"), "SECRET_PRIVATE_OUTSIDE");
  await fs.symlink(external, path.join(projectRoot, ".claude"), process.platform === "win32" ? "junction" : "dir");
  await write(".mcp.json", "x".repeat(130 * 1024));
  await write(".pi/mcp.json", JSON.stringify({ mcpServers: { safe: {}, "api-key-private": {}, token: {} } }));
  const directory = await discoverNativeHostInventory({ projectRoot, hostSnapshot: snapshot,
    runtimeHomeResolver: resolver,
    claudeMcpConfigResolver: () => path.join(external, "secret.json") });
  const capabilities = JSON.stringify(directory.nativeCapabilities);
  assert.equal(capabilities.includes("SECRET_CONFIG"), false);
  assert.equal(capabilities.includes("api-key-private"), false);
  assert.equal(capabilities.includes('"token"'), false);
  assert.ok(directory.nativeCapabilities.some((entry) => entry.hostId === "pi" && entry.id === "safe"));
  assert.ok(!directory.nativeCapabilities.some((entry) => entry.hostId === "claude" && entry.kind === "mcp"));
});

test("service native GET-style directory probes known CLIs and Pi but never launches or consumes Codex token", async (t) => {
  const { projectRoot } = await fixture(t);
  const probed = [];
  let launched = false;
  const service = createAgentStartService({ projectRoot,
    environment: { CODEX_TOKEN: "super-private-codex-token", PATH: "" },
    probe: (name) => { probed.push(name); return { status: "not_found", version: null }; },
    launch: () => { launched = true; throw new Error("Must not launch"); },
  });
  t.after(() => service.close());
  const directory = await service.getNativeDirectory();
  assert.equal(directory.scanScope, "server_host");
  assert.ok(directory.nativeHosts.some((entry) => entry.id === "pi" && entry.status === "not_found"));
  assert.deepEqual(new Set(probed), new Set(["claude", "gemini", "codex", "zcode", "dsh",
    "opencode", "openclaw", "pi"]));
  assert.equal(launched, false);
  assert.equal(JSON.stringify(directory).includes("super-private-codex-token"), false);
});

test("malformed CLI version output is never published as a credential-bearing label", async (t) => {
  const { projectRoot, resolver } = await fixture(t);
  const directory = await discoverNativeHostInventory({ projectRoot,
    hostSnapshot: { hosts: [{ id: "codex", available: true,
      version: "Codex token sk-proj-very-private", launchSupported: false,
      reason: "personal_codex_token_not_authorized" }] },
    runtimeHomeResolver: resolver });
  assert.equal(directory.nativeHosts.find((host) => host.id === "codex").version, null);
  assert.equal(JSON.stringify(directory).includes("sk-proj-very-private"), false);
});

async function populateProductionAntigravityFixture({ projectRoot, agyHome, external }) {
  await fs.writeFile(path.join(external, "SECRET_EXTERNAL_SKILL.md"), "NEVER_READ_OUTSIDE_SCOPE");
  const writeAgy = async (relativePath, content) => {
    const target = path.join(agyHome, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  };
  const writeProject = async (relativePath, content) => {
    const target = path.join(projectRoot, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  };

  // Production-shaped Antigravity hooks.json cloned from real orca-status + glance
  // coexistence structure (named top-level hook objects, flat + matcher-grouped events).
  await writeAgy("hooks.json", JSON.stringify({
    "orca-status": {
      PreInvocation: [{
        type: "command",
        command: "/bin/sh -c 'ORCA_ANTIGRAVITY_EVENT=PreInvocation /Users/example/.orca/agent-hooks/antigravity-hook.sh'",
        timeout: 10,
      }],
      PostInvocation: [{
        type: "command",
        command: "/bin/sh -c 'ORCA_ANTIGRAVITY_EVENT=PostInvocation /Users/example/.orca/agent-hooks/antigravity-hook.sh'",
        timeout: 10,
      }],
      Stop: [{
        type: "command",
        command: "/bin/sh -c 'printf {\"decision\":\"\"}'",
        timeout: 10,
      }],
      PreToolUse: [{
        matcher: "*",
        hooks: [{
          type: "command",
          command: "/bin/sh -c 'SECRET_ORCA_CMD=hide-orca'",
          timeout: 10,
        }],
      }],
      PostToolUse: [{
        matcher: "*",
        hooks: [{
          type: "command",
          command: "/bin/sh -c 'printf {}'",
          timeout: 10,
        }],
      }],
    },
    glance: {
      SessionStart: [{
        type: "command",
        command: "/Applications/Glance.app/Contents/MacOS/glance hook --source antigravity --event SessionStart || exit 0",
        timeout: 2,
      }],
    },
    "safety-gate": {
      enabled: false,
      PreToolUse: [{ matcher: "run_command", hooks: [{ command: "./disabled-hook.sh" }] }],
    },
    "secret-token-hook": {
      Stop: [{ type: "command", command: "echo nope" }],
    },
  }, null, 2));

  // Production-shaped firebase plugin with JSONC comments, URL containing `//`,
  // trailing comma, subagent markdown, and bundled skill.
  await writeAgy("plugins/firebase/plugin.json", [
    "{",
    "  // JSONC comment in native Antigravity plugin manifest",
    '  "name": "firebase",',
    '  "displayName": "Firebase",',
    '  "version": "1.0.3-agy.d2375b50",',
    '  "logo": "https://www.gstatic.com/images/branding/productlogos/firebase/v9/192px.svg",',
    '  "homepage": "https://firebase.google.com",',
    "}",
  ].join("\n"));
  await writeAgy("plugins/firebase/agents/firestore-rules-author.md", [
    "---",
    "name: firestore-rules-author",
    'description: "MANDATORY specialist subagent for Cloud Firestore Security Rules"',
    "tools:",
    "  - view_file",
    "  - run_command",
    "mainAgent: true",
    "subagent: true",
    "commandExecutionPolicy: auto",
    "---",
    "# Firestore Security Rules Author Persona",
    "PRIVATE_AGENT_BODY=sk-ant-never-leak-agent-body",
  ].join("\n"));
  await writeAgy("plugins/firebase/agents/inactive-helper.md", [
    "---",
    "name: inactive-helper",
    "mainAgent: false",
    "subagent: false",
    "---",
    "Disabled agent fixture.",
  ].join("\n"));
  await writeAgy("plugins/firebase/skills/firestore-rules-creation/SKILL.md", "---\nname: firestore-rules-creation\ndescription: Firestore rules\n---\n");

  // Production-shaped Marketplace plugin stored under numeric catalog ID directory,
  // bundling mcp_config.json + plugin-root hooks.json (while nested hooks/hooks.json is ignored).
  await writeAgy("plugins/-1870732469773246571/plugin.json", JSON.stringify({
    name: "scientific-literature",
    version: "1.2.0",
  }));
  await writeAgy("plugins/-1870732469773246571/mcp_config.json", JSON.stringify({
    mcpServers: {
      citations_viewer_mcp: {
        args: ["sidecars/citations_viewer/dist/mcp_entry.cjs"],
        command: "node",
        env: { API_SECRET: "never-expose-plugin-mcp-secret" },
      },
      dataset_viewer: {
        args: ["sidecars/curated_dataset_viewer/dist/mcp_entry.cjs"],
        command: "node",
      },
    },
  }));
  await writeAgy("plugins/-1870732469773246571/hooks.json", JSON.stringify({
    "citation-audit": {
      PostToolUse: [{ matcher: "read_file", hooks: [{ type: "command", command: "./hooks/audit.sh" }] }],
    },
  }));
  await writeAgy("plugins/-1870732469773246571/hooks/hooks.json", JSON.stringify({
    "unloaded-staged-hook": {
      Stop: [{ type: "command", command: "./hooks/ignored.sh" }],
    },
  }));

  // Disabled-by-default plugin remains listed as a plugin while its bundled assets stay unloaded.
  await writeAgy("plugins/shipped-disabled/plugin.json", JSON.stringify({
    name: "shipped-disabled",
    disabled: true,
  }));
  await writeAgy("plugins/shipped-disabled/skills/disabled-plugin-skill/SKILL.md", "---\nname: disabled-plugin-skill\ndescription: off\n---\n");
  await writeAgy("plugins/shipped-disabled/agents/disabled-plugin-agent.md", "---\nname: disabled-plugin-agent\nsubagent: true\n---\n");

  // Workspace skills.json with inherits, workspace-relative entries, and home-relative curated entries.
  await writeProject("tools/team-skills/release-check/SKILL.md", "---\nname: release-check\ndescription: check\n---\n");
  await writeProject("tools/team-skills/schema-audit/SKILL.md", "---\nname: schema-audit\ndescription: audit\n---\n");
  await writeProject("tools/team-skills/experimental-skill/SKILL.md", "---\nname: experimental-skill\ndescription: skip\n---\n");
  await writeProject("tools/shared-skills/inherited-keep/SKILL.md", "---\nname: inherited-keep\ndescription: keep\n---\n");
  await writeProject("tools/shared-skills/inherited-drop/SKILL.md", "---\nname: inherited-drop\ndescription: drop\n---\n");
  await writeProject(".agents/base-skills.json", JSON.stringify({
    entries: [{ path: "tools/shared-skills" }],
  }));
  await writeProject(".agents/skills.json", JSON.stringify({
    inherits: [{
      path: ".agents/base-skills.json",
      include_only: ["inherited-keep", "inherited-drop"],
      exclude: ["/tools/shared-skills/inherited-drop"],
    }],
    entries: [
      {
        path: "tools/team-skills",
        include_only: ["release-check", "schema-audit", "experimental-skill", "/leading-slash-ignored", "../escape-ignored"],
        exclude: ["experimental-skill"],
      },
      {
        path: "~/.agents/skills",
        include_only: ["agently-mail", "obsidian-default", "deprecated-skill", "api-key-private", "../outside-escape"],
        exclude: ["deprecated-skill"],
      },
      {
        path: "../external",
        include_only: ["../SECRET_EXTERNAL_SKILL"],
      },
    ],
  }));
  await writeProject(".agents/hooks.json", JSON.stringify({
    "workspace-guard": {
      PreToolUse: [{ matcher: "run_command", hooks: [{ command: "./scripts/guard.sh --token PRIVATE_HOOK_ARG" }] }],
    },
  }));
}

test("Antigravity production-shaped plugins, named hooks.json, and skills.json inventory preserve secret and scope boundaries", async (t) => {
  const { projectRoot, globals, external, resolver } = await fixture(t);
  const agyHome = path.join(globals, "antigravity");
  await fs.mkdir(agyHome, { recursive: true });
  await populateProductionAntigravityFixture({ projectRoot, agyHome, external });

  const directory = await discoverNativeHostInventory({
    projectRoot,
    hostSnapshot: snapshot,
    runtimeHomeResolver: resolver,
    claudeMcpConfigResolver: () => path.join(projectRoot, ".claude.json"),
  });
  const agyItems = directory.nativeCapabilities
    .filter((entry) => entry.hostId === "antigravity")
    .map(({ scope, kind, label }) => `${scope}:${kind}:${label}`);

  for (const expected of [
    "global:hook:orca-status",
    "global:hook:glance",
    "global:hook:citation-audit",
    "global:plugin:firebase",
    "global:plugin:scientific-literature",
    "global:plugin:shipped-disabled",
    "global:subagent_config:firestore-rules-author",
    "global:skill:firestore-rules-creation",
    "global:mcp:citations_viewer_mcp",
    "global:mcp:dataset_viewer",
    "project:hook:workspace-guard",
    "project:skill:inherited-keep",
    "project:skill:release-check",
    "project:skill:schema-audit",
    "project:skill:agently-mail",
    "project:skill:obsidian-default",
  ]) {
    assert.ok(agyItems.includes(expected), `missing Antigravity capability ${expected}; got ${agyItems.join(", ")}`);
  }

  for (const forbidden of [
    "global:hook:safety-gate",
    "global:hook:secret-token-hook",
    "global:hook:unloaded-staged-hook",
    "global:plugin:-1870732469773246571",
    "global:plugin:plugin",
    "global:subagent_config:inactive-helper",
    "global:subagent_config:disabled-plugin-agent",
    "global:skill:disabled-plugin-skill",
    "project:skill:inherited-drop",
    "project:skill:experimental-skill",
    "project:skill:deprecated-skill",
    "project:skill:api-key-private",
  ]) {
    assert.equal(agyItems.includes(forbidden), false, `unexpected Antigravity capability ${forbidden}`);
  }

  const serialized = JSON.stringify(directory);
  for (const secret of [
    "antigravity-hook.sh",
    "SECRET_ORCA_CMD",
    "hide-orca",
    "Glance.app",
    "sk-ant-never-leak-agent-body",
    "never-expose-plugin-mcp-secret",
    "mcp_entry.cjs",
    "PRIVATE_HOOK_ARG",
    "NEVER_READ_OUTSIDE_SCOPE",
    "SECRET_EXTERNAL_SKILL",
    projectRoot,
    agyHome,
    external,
  ]) {
    assert.equal(serialized.includes(secret), false, `leaked private token: ${secret}`);
  }
});

test("meta-kim-agent CLI entrypoint serves Antigravity native inventory end-to-end over HTTP without leaking secrets", async (t) => {
  const { root, projectRoot, globals, external } = await fixture(t);
  const isolatedHome = path.join(root, "isolated-home");
  const agyHome = path.join(globals, "antigravity");
  await fs.mkdir(path.join(projectRoot, ".git"), { recursive: true });
  await fs.mkdir(isolatedHome, { recursive: true });
  await fs.mkdir(agyHome, { recursive: true });
  await populateProductionAntigravityFixture({ projectRoot, agyHome, external });

  const child = spawn(
    process.execPath,
    [
      path.join(REPO_ROOT, "scripts", "meta-kim-agent.mjs"),
      "--project-root",
      projectRoot,
      "--port",
      "0",
      "--no-open",
      "--json",
    ],
    {
      cwd: REPO_ROOT,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: isolatedHome,
        USERPROFILE: isolatedHome,
        META_KIM_ANTIGRAVITY_HOME: agyHome,
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  t.after(async () => {
    child.stdout?.destroy();
    child.stderr?.destroy();
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => {
        const killTimer = setTimeout(() => {
          try { child.kill("SIGKILL"); } catch {}
          resolve();
        }, 500);
        child.once("exit", () => {
          clearTimeout(killTimer);
          resolve();
        });
      });
    }
  });

  const readyLine = await new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => reject(new Error(`meta-kim-agent CLI timed out; stderr=${stderr}`)), 20_000);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      const line = stdout.split(/\r?\n/u).find((entry) => entry.trim().startsWith("{"));
      if (line) {
        clearTimeout(timer);
        resolve(line);
      }
    });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`meta-kim-agent exited early (${code}): ${stderr || stdout}`));
    });
  });

  const started = JSON.parse(readyLine);
  assert.equal(started.status, "listening");
  assert.equal((await fetch(`${started.url}/api/agent/capabilities`, { headers: { connection: "close" } })).status, 403);
  const indexHtml = await (await fetch(started.url, { headers: { connection: "close" } })).text();
  const configMatch = indexHtml.match(/<script type="application\/json" id="live-workspace-config">([^<]+)<\/script>/u);
  assert.ok(configMatch, "missing live-workspace-config CSRF token in index HTML");
  const liveConfig = JSON.parse(configMatch[1]);
  const response = await fetch(`${started.url}/api/agent/capabilities`, {
    headers: { [liveConfig.controlHeader]: liveConfig.controlToken, connection: "close" },
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  const agyCapabilities = (payload.nativeCapabilities ?? [])
    .filter((entry) => entry.hostId === "antigravity")
    .map(({ kind, label }) => `${kind}:${label}`);
  for (const expected of [
    "hook:orca-status",
    "plugin:firebase",
    "subagent_config:firestore-rules-author",
    "mcp:citations_viewer_mcp",
    "skill:agently-mail",
    "skill:release-check",
  ]) {
    assert.ok(agyCapabilities.includes(expected), `HTTP /api/agent/capabilities missing ${expected}`);
  }
  const rawBody = JSON.stringify(payload);
  assert.equal(rawBody.includes("never-expose-plugin-mcp-secret"), false);
  assert.equal(rawBody.includes("sk-ant-never-leak-agent-body"), false);
  assert.equal(rawBody.includes(agyHome), false);
});
