import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildIsolatedTestEnvironment } from "../../scripts/run-local-verification.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function runCli(scriptArgs, env) {
  return spawnSync(process.execPath, scriptArgs, {
    cwd: REPO_ROOT,
    env,
    encoding: "utf8",
    timeout: 180_000,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
}

test("global sync and uninstall honor ANTIGRAVITY_HOME while preserving user hooks.json, mcp_config.json, and plugins byte-for-byte", (t) => {
  // Resolve macOS /var -> /private/var once so parent HOME and spawned bundle
  // child paths share one canonical realpath identity.
  const root = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "meta-kim-agy-lifecycle-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const userHome = path.join(root, "user-home");
  mkdirSync(userHome, { recursive: true });
  for (const dir of ["tmp", "appdata", "localappdata", "config", "cache", "data", "state", "npm-cache"]) {
    mkdirSync(path.join(userHome, dir), { recursive: true });
  }
  const customAgyHome = path.join(userHome, ".custom-antigravity-config");
  mkdirSync(path.join(customAgyHome, "plugins", "firebase", "agents"), { recursive: true });

  const orcaHooksBytes = `${JSON.stringify({
    "orca-status": {
      PreInvocation: [{ type: "command", command: "/bin/sh -c 'printf {}'", timeout: 10 }],
      PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: "/bin/sh -c 'true'", timeout: 10 }] }],
      Stop: [{ type: "command", command: "/bin/sh -c 'printf {\"decision\":\"\"}'", timeout: 10 }],
    },
  }, null, 2)}\n`;
  const mcpBytes = `${JSON.stringify({
    mcpServers: {
      "user-mcp": { command: "node", args: ["server.mjs"] },
    },
  }, null, 2)}\n`;
  const pluginBytes = `${JSON.stringify({
    name: "firebase",
    version: "1.0.3-agy.d2375b50",
  }, null, 2)}\n`;

  const hooksPath = path.join(customAgyHome, "hooks.json");
  const mcpPath = path.join(customAgyHome, "mcp_config.json");
  const pluginPath = path.join(customAgyHome, "plugins", "firebase", "plugin.json");
  writeFileSync(hooksPath, orcaHooksBytes, "utf8");
  writeFileSync(mcpPath, mcpBytes, "utf8");
  writeFileSync(pluginPath, pluginBytes, "utf8");

  const env = buildIsolatedTestEnvironment(userHome);
  for (const key of [
    "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
    "http_proxy", "https_proxy", "all_proxy", "no_proxy",
    "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "SSL_CERT_DIR",
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  env.ANTIGRAVITY_HOME = customAgyHome;
  env.META_KIM_GEMINI_HOME = path.join(userHome, ".gemini");

  const syncResult = runCli(["scripts/sync-global-meta-theory.mjs", "--targets", "gemini"], env);
  assert.equal(syncResult.status, 0, syncResult.stderr || syncResult.stdout);

  const syncedSkill = path.join(customAgyHome, "skills", "meta-theory", "SKILL.md");
  const syncedAgyRef = path.join(customAgyHome, "skills", "meta-theory", "references", "runtime-antigravity.md");
  assert.equal(existsSync(syncedSkill), true);
  assert.equal(existsSync(syncedAgyRef), true);
  assert.equal(readFileSync(hooksPath, "utf8"), orcaHooksBytes);
  assert.equal(readFileSync(mcpPath, "utf8"), mcpBytes);
  assert.equal(readFileSync(pluginPath, "utf8"), pluginBytes);

  const checkResult = runCli(["scripts/sync-global-meta-theory.mjs", "--targets", "gemini", "--check"], env);
  assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

  const uninstallResult = runCli(["scripts/uninstall.mjs", "--scope=global", "--yes"], env);
  assert.equal(uninstallResult.status, 0, uninstallResult.stderr || uninstallResult.stdout);
  assert.equal(existsSync(path.join(customAgyHome, "skills", "meta-theory")), false);
  assert.equal(readFileSync(hooksPath, "utf8"), orcaHooksBytes);
  assert.equal(readFileSync(mcpPath, "utf8"), mcpBytes);
  assert.equal(readFileSync(pluginPath, "utf8"), pluginBytes);
});
