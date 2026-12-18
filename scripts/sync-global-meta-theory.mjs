#!/usr/bin/env node
import { ENTRY_CLASSIFIER_HOOK_FILES } from "./runtime-hook-mapping.mjs";
/**
 * Global sync: canonical meta-theory skill + Meta_Kim Claude runtime hook assets into runtime homes.
 * Flags: --check, --print-targets, --with-global-hooks (opt into global hook copy + settings merge where supported), --skip-durable-mcp.
 */

import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { fileURLToPath } from "node:url";
import { describeGlobalHookDrift, hookCommandScriptPath } from "./global-hook-diagnostics.mjs";
import {
  buildMetaKimHooksTemplate,
  hookCommandNode,
  isGlobalMetaKimManagedHookCommand,
  mergeHookMatcherBlocks,
  mergeGlobalMetaKimHooksIntoSettings,
} from "./claude-settings-merge.mjs";
import {
  canonicalAgentsDir,
  canonicalRuntimeAssetsDir,
  canonicalSkillRoot,
  globalAgentProjectionFileName,
  globalProjectionIsOwnedBy,
  resolveGlobalAgentProjectionTargets,
  resolveTargetContext,
  resolveRuntimeHomeInfo,
  resolveClaudeUserConfigPath,
  resolveRuntimeProjection,
  localStateRoot,
  GLOBAL_PROJECTION_OWNER_SYNC_GLOBAL,
} from "./meta-kim-sync-config.mjs";
import {
  CODEX_REQUEST_USER_INPUT_FEATURE,
  assertCodexConfigTomlMergeable,
  hasCodexRequestUserInputFeature,
  hasCodexRequestUserInputConfiguration,
  planCodexAppNativeControls,
} from "./codex-config-merge.mjs";
import {
  CATEGORIES,
  directoryClosureEntriesSync,
  directoryClosureSync,
  manifestPathFor,
  openRecorder,
  readManifest,
} from "./install-manifest.mjs";
import { validateSkillFrontmatter } from "./install-skill-sanitizer.mjs";
import {
  applyRuntimePaths,
  buildCodexSkillContent,
  buildCursorProjectHooksJson,
  loadCanonicalAgents,
  parseCanonicalAgent,
  renderGlobalAgentProjection,
} from "./sync-runtimes.mjs";
import {
  buildDurableMetaKimMcpServer,
  isExplicitClaudeMcpRepairCandidate,
  legacyMetaKimMcpAliases,
  legacyMetaKimSourceScriptPath,
  mcpDefinitionFingerprint,
  isStrictSemVer,
  mergeClaudeUserMcpConfig,
  normalizeExactDurableMetaKimMcpDefinition,
  resolveDurableMetaKimRuntimeLayout,
  resolvePortableMetaKimPackageIdentity,
} from "./global-runtime-mcp.mjs";
import {
  buildCodexHooksJson,
  buildHookPromptAdapterSource,
  runtimeHookSourceOwner,
} from "./runtime-hook-mapping.mjs";
import { readSetupRuntimeLaunchInventory } from "./runtime-executable-binding.mjs";
import { resolveNpmCliJsPath } from "./runtime-cli-invocation.mjs";
import {
  findAuthoritativeGlobalProjectionPackage,
  materializeGlobalProjectionPackage,
  packageContentClosure,
  recordGlobalProjectionPackage,
  runGlobalProjectionPackageChild,
  verifyExecutingGlobalProjectionPackage,
} from "./global-projection-package-store.mjs";
import { assertSourceRuntimeEvidencePins } from "../src/infrastructure/installer/projection-package-boundary.mjs";
import { NATIVE_PROJECTION_RUNTIME_IDS, planNativeRuntimeSettings } from "./native-runtime-projection.mjs";

// Recorder is lazily opened in runSync(); helpers record through this holder
// so we do not have to thread recorder arg through every sync function.
let manifestRecorder = null;
let globalManifestSnapshot = null;
let executingProjectionPackage = null;
let checkMissingProjectionPackageAuthority = false;
const projectionAuthorityDiagnostics = [];
const manifestRecordFailures = [];
const nativeConfigurationTransactions = [];
const PRIMARY_PROJECTION_TARGET_IDS = new Set(["claude", "codex", "gemini", "zcode"]);
function primaryProjectionTargetSelected() {
  return selectedTargetIds.some((targetId) =>
    PRIMARY_PROJECTION_TARGET_IDS.has(targetId)
  );
}
function packagePathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
function recordSafe(fn) {
  if (!manifestRecorder) return;
  try {
    fn(manifestRecorder);
  } catch (error) {
    manifestRecordFailures.push(error?.message ?? String(error));
  }
}

// ANSI colors matching setup.mjs
const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  amber: "\x1b[38;2;160;120;60m",
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const sourceDir = canonicalSkillRoot;
const sourceSkillFile = path.join(sourceDir, "SKILL.md");

const cliArgs = process.argv.slice(2);

function printHelp() {
  console.log(`Usage: node scripts/sync-global-meta-theory.mjs [options]

Options:
  --check                 Check selected global projections without writing.
                          An already installed global Hook package is audited
                          for staleness even without --with-global-hooks.
  --print-targets         Print resolved runtime homes and selected targets
  --targets <ids>         Comma-separated runtime ids
  --with-global-hooks     Include global Hook files and runtime registration
  --skip-global-hooks     Explicitly skip global Hook synchronization
  --skip-durable-mcp      Explicitly skip Claude durable MCP runtime and MCP config
  --repair-claude-mcp     Explicitly repair a recognizable old Claude Meta_Kim MCP entry;
                          preserve unrelated config and back up before changing it
  --help, -h              Show this help without resolving homes or writing`);
}

function parseCliArgs(args) {
  const flags = new Set([
    "--check",
    "--print-targets",
    "--with-global-hooks",
    "--cursor-hooks-config-only",
    "--skip-global-hooks",
    "--skip-durable-mcp",
    "--repair-claude-mcp",
    "--help",
    "-h",
  ]);

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (flags.has(arg)) continue;
    if (arg === "--targets") {
      const value = args[index + 1];
      if (!value || value.startsWith("-")) {
        throw new Error("--targets requires a comma-separated value");
      }
      index += 1;
      continue;
    }
    if (arg.startsWith("--targets=")) {
      if (!arg.slice("--targets=".length).trim()) {
        throw new Error("--targets requires a comma-separated value");
      }
      continue;
    }
    throw new Error(`Unknown option: ${arg}. Run with --help for usage.`);
  }

  const help = args.includes("--help") || args.includes("-h");
  const skipGlobalHooks = args.includes("--skip-global-hooks");
  if (args.includes("--repair-claude-mcp") && args.includes("--skip-durable-mcp")) {
    throw new Error("--repair-claude-mcp cannot be combined with --skip-durable-mcp");
  }
  return {
    help,
    checkOnly: args.includes("--check"),
    printTargetsOnly: args.includes("--print-targets"),
    skipGlobalHooks,
    withGlobalHooks: args.includes("--with-global-hooks") && !skipGlobalHooks,
    cursorHooksConfigOnly: args.includes("--cursor-hooks-config-only"),
    skipDurableMcp: args.includes("--skip-durable-mcp"),
    repairClaudeMcp: args.includes("--repair-claude-mcp"),
  };
}

let cliOptions;
try {
  cliOptions = parseCliArgs(cliArgs);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

const checkOnly = cliOptions?.checkOnly ?? false;
const printTargetsOnly = cliOptions?.printTargetsOnly ?? false;
const withGlobalHooks = cliOptions?.withGlobalHooks ?? false;
const skipDurableMcp = cliOptions?.skipDurableMcp ?? false;
const repairClaudeMcp = cliOptions?.repairClaudeMcp ?? false;

const repoHooksDir = path.join(canonicalRuntimeAssetsDir, "claude", "hooks");
const sharedHooksDir = path.join(canonicalRuntimeAssetsDir, "shared", "hooks");
// Files shipped into ~/.claude/hooks/meta-kim/ during global sync.
// Sources: canonical/runtime-assets/claude/hooks/*.mjs + shared/hooks/*.mjs.
// This whitelist is the single source of truth for "what belongs to Meta_Kim
// in the global hooks dir" — used by sync, cleanup, and migration flows.
const CANONICAL_CLAUDE_HOOKS_DIR = path.join(
  canonicalRuntimeAssetsDir,
  "claude",
  "hooks",
);
const CANONICAL_SHARED_HOOKS_DIR = path.join(
  canonicalRuntimeAssetsDir,
  "shared",
  "hooks",
);
const GLOBAL_HOOK_PACKAGE_FILES = new Set([
  // ── canonical/runtime-assets/shared/hooks/ dependency order ──
  "project-root.mjs",
  "utils.mjs",
  "skip-reminder.mjs",
  "conversation-binding.mjs",
  "spine-state-utils.mjs",
  "spine-state-gates.mjs",
  "live-record-origin.mjs",
  "spine-state.mjs",
  "live-workspace-gate.mjs",
  "governed-task-reference.mjs",
  "task-progress.mjs",
  "governed-host-checkpoint.mjs",
  ...ENTRY_CLASSIFIER_HOOK_FILES,
  "activate-meta-theory-spine.mjs",
  "planning-continuity.mjs",
  // ── canonical/runtime-assets/claude/hooks/ ──
  "bash-readonly-whitelist.mjs",
  "block-dangerous-bash.mjs",
  "ecc-permission-cache-wrapper.mjs",
  "enforce-agent-dispatch.mjs",
  "graphify-context.mjs",
  "post-console-log-warn.mjs",
  "post-format.mjs",
  "post-typecheck.mjs",
  "stop-compaction.mjs",
  "stop-completion-guard.mjs",
  "stop-console-log-audit.mjs",
  "stop-memory-save.mjs",
  "stop-save-progress.mjs",
  "stop-spine-cleanup.mjs",
  "subagent-context.mjs",
  // ── runtime-owned source selected per target ──
  "meta-kim-memory-save.mjs",
]);
const GLOBAL_HOOK_PACKAGE_FILES_LEGACY = new Set([
  // Files that were shipped historically but are no longer in canonical.
  // Listed here so migration logic can clean them up instead of leaving ghosts.
]);
const RETIRED_HOOK_FILES = ["pre-git-push-confirm.mjs"];
const legacyHookBackupStamp = new Date()
  .toISOString()
  .replace(/[:.]/g, "-");
const codexCommandsSourceDir = path.join(
  canonicalRuntimeAssetsDir,
  "codex",
  "commands",
);
const claudeCommandsSourceDir = path.join(
  canonicalRuntimeAssetsDir,
  "claude",
  "commands",
);
const canonicalClaudeMcpPath = path.join(
  canonicalRuntimeAssetsDir,
  "claude",
  "mcp.json",
);
const distributionPath = path.join(repoRoot, "config", "distribution.json");
const historicalAgentMigrationCatalogPath = path.join(
  repoRoot,
  "config",
  "migrations",
  "global-agent-projection-fingerprints.json",
);
const STALE_META_KIM_SKILL_ALIAS_SPECS = [
  {
    name: "meta_kim",
    label: "legacy Meta Arsenal skill package",
    required: [/Meta Arsenal/i, /Smallest Governable Unit/i],
  },
  {
    name: "meta-theory-agent-calling-gap",
    label: "fixed Meta Theory agent-calling gap skill",
    required: [/Meta-Theory Agent Calling Gap/i, /Status:\s*.*FIXED/i],
  },
  {
    name: "source-command-meta-theory-report",
    label: "legacy Meta Theory report source-command skill",
    required: [/source-command-meta-theory-report/i, /run-meta-theory-governed-execution\.mjs/i],
  },
  {
    name: "source-command-meta-theory-verify",
    label: "legacy Meta Theory verify source-command skill",
    required: [/source-command-meta-theory-verify/i, /meta:(release:smoke|verify:all|check:global:release)/i],
  },
  {
    name: "critical-fetch-thinking-review",
    label: "legacy Critical/Fetch/Thinking/Review Meta_Kim alias",
    required: [/Meta[_ -]?Kim|Meta Theory/i, /Critical[\s\S]*Fetch[\s\S]*Thinking[\s\S]*Review/i],
  },
  {
    name: "critical-fetch-thinking-and-review",
    label: "legacy Critical/Fetch/Thinking/Review Meta_Kim alias",
    required: [/Meta[_ -]?Kim|Meta Theory/i, /Critical[\s\S]*Fetch[\s\S]*Thinking[\s\S]*Review/i],
  },
  {
    name: "critical-and-fetch-thinking-review",
    label: "legacy Critical/Fetch/Thinking/Review Meta_Kim alias",
    required: [/Meta[_ -]?Kim|Meta Theory/i, /Critical[\s\S]*Fetch[\s\S]*Thinking[\s\S]*Review/i],
  },
  {
    name: "critical-and-fetch-thinking-and-review",
    label: "legacy Critical/Fetch/Thinking/Review Meta_Kim alias",
    required: [/Meta[_ -]?Kim|Meta Theory/i, /Critical[\s\S]*Fetch[\s\S]*Thinking[\s\S]*Review/i],
  },
];
const CODEX_LEGACY_SHARED_SKILL_ROOT = path.join(
  os.homedir(),
  ".agents",
  "skills",
);
const PROJECTION_PACKAGE_STORE_ROOT = path.join(
  os.homedir(),
  ".meta-kim",
  "runtime",
  "projection-packages",
);

let runtimeHomes = {};
let allowedRoots = [];
let allowedRealRoots = [];
let allowedExactFiles = [];
let allowedExactRealFiles = [];
let activeTargets = [];
let cleanupTargets = [];
let staleSkillCleanupTargets = [];
let selectedTargetIds = [];
let runtimeProfiles = {};
let globalAgentTargets = [];
let globalAgentMigrationTargets = [];
const removedOwnedLegacyHookPaths = new Set();

function stagedSiblingForExactFile(resolved, exactFile) {
  if (path.dirname(resolved) !== path.dirname(exactFile)) return false;
  const prefix = `.meta-kim-staged-${path.basename(exactFile).replace(/^\.+/u, "")}-`;
  return path.basename(resolved).startsWith(prefix);
}

function exactFileAllowanceIndex(resolved) {
  return allowedExactFiles.findIndex(
    (exactFile) => resolved === exactFile || stagedSiblingForExactFile(resolved, exactFile),
  );
}

function assertHomeBound(targetPath) {
  const resolved = path.resolve(targetPath);
  const isAllowed = allowedRoots.some(
    (root) => resolved === root || resolved.startsWith(`${root}${path.sep}`),
  ) || exactFileAllowanceIndex(resolved) !== -1;
  if (!isAllowed) {
    throw new Error(
      `Refusing to write outside the configured runtime homes: ${resolved}`,
    );
  }
}

async function projectedRealPath(targetPath) {
  let cursor = path.resolve(targetPath);
  const missing = [];
  while (true) {
    try {
      const real = await fs.realpath(cursor);
      return path.join(real, ...missing.reverse());
    } catch (error) {
      if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR") throw error;
      const parent = path.dirname(cursor);
      if (parent === cursor) throw error;
      missing.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

function pathIsWithin(root, target) {
  const relativePath = path.relative(root, target);
  return (
    relativePath === "" ||
    (!relativePath.startsWith("..") && !path.isAbsolute(relativePath))
  );
}

async function assertRealHomeBound(targetPath) {
  assertHomeBound(targetPath);
  const resolved = path.resolve(targetPath);
  const realTarget = await projectedRealPath(resolved);
  const realProjectionStoreRoot = await projectedRealPath(
    PROJECTION_PACKAGE_STORE_ROOT,
  );
  if (pathIsWithin(realProjectionStoreRoot, realTarget)) {
    throw new Error(
      `Refusing to write a runtime projection into the immutable package store: ${resolved}`,
    );
  }
  const matched = allowedRoots
    .map((root, index) => ({ root, realRoot: allowedRealRoots[index] }))
    .filter(({ root }) => pathIsWithin(root, resolved));
  const exactIndex = exactFileAllowanceIndex(resolved);
  const exactAllowed = exactIndex !== -1 && (
    resolved === allowedExactFiles[exactIndex]
      ? realTarget === allowedExactRealFiles[exactIndex]
      : path.dirname(realTarget) === path.dirname(allowedExactRealFiles[exactIndex]) &&
        stagedSiblingForExactFile(resolved, allowedExactFiles[exactIndex])
  );
  if (!matched.some(({ realRoot }) => pathIsWithin(realRoot, realTarget)) && !exactAllowed) {
    throw new Error(
      `Refusing to follow a symlink or junction outside configured runtime homes: ${resolved} -> ${realTarget}`,
    );
  }
}

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function writeUtf8FileIfChanged(targetPath, content) {
  let current = null;
  try {
    current = await fs.readFile(targetPath, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
  }

  if (current === content) {
    return false;
  }

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, content, "utf8");
  return true;
}

async function renameDirectoryWithRetry(sourcePath, targetPath) {
  const retryable = new Set(["EACCES", "EBUSY", "EPERM"]);
  let lastError = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await fs.rename(sourcePath, targetPath);
      return;
    } catch (error) {
      lastError = error;
      if (!retryable.has(error?.code) || attempt === 7) throw error;
      await delay(50 * (attempt + 1));
    }
  }
  throw lastError;
}

function isRetryableDirectoryLock(error) {
  return ["EACCES", "EBUSY", "EPERM"].includes(error?.code);
}

function sha256Text(content) {
  return createHash("sha256").update(content).digest("hex");
}

function manifestOwnsExactAgent(targetPath, content, targetId, agentId) {
  const purpose = `${targetId}-global-agent:${agentId}`;
  const size = Buffer.byteLength(content);
  const sha256 = sha256Text(content);
  return Boolean(globalManifestSnapshot?.entries?.some((entry) =>
    entry.kind === "file" &&
    entry.source === "sync-global-meta-theory" &&
    entry.purpose === purpose &&
    path.resolve(entry.path) === path.resolve(targetPath) &&
    entry.size === size &&
    entry.sha256 === sha256,
  ));
}

const historicalAgentProjectionCache = new Map();
let historicalAgentMigrationCatalog = null;

async function loadHistoricalAgentMigrationCatalog() {
  if (historicalAgentMigrationCatalog) return historicalAgentMigrationCatalog;
  const parsed = JSON.parse(await fs.readFile(historicalAgentMigrationCatalogPath, "utf8"));
  if (parsed?.schemaVersion !== 1 || !Array.isArray(parsed.projections)) {
    throw new Error(`Invalid global Agent migration catalog: ${historicalAgentMigrationCatalogPath}`);
  }
  const index = new Map();
  const migrationTargetIds = new Set(
    globalAgentMigrationTargets.map((target) => target.targetId),
  );
  for (const projection of parsed.projections) {
    if (
      typeof projection?.agentId !== "string" ||
      !migrationTargetIds.has(projection?.targetId) ||
      !Array.isArray(projection?.fingerprints) ||
      !projection.fingerprints.every((value) => /^[a-f0-9]{64}$/u.test(value))
    ) {
      throw new Error(`Invalid projection entry in global Agent migration catalog: ${historicalAgentMigrationCatalogPath}`);
    }
    index.set(
      `${projection.targetId}:${projection.agentId}`,
      new Set(projection.fingerprints),
    );
  }
  historicalAgentMigrationCatalog = index;
  return index;
}

async function catalogOwnsHistoricalAgentProjection(agentId, targetId, content) {
  const catalog = await loadHistoricalAgentMigrationCatalog();
  return catalog.get(`${targetId}:${agentId}`)?.has(sha256Text(content)) === true;
}

function historicalAgentProjections(agentId, targetId) {
  const cacheKey = `${targetId}:${agentId}`;
  if (historicalAgentProjectionCache.has(cacheKey)) {
    return historicalAgentProjectionCache.get(cacheKey);
  }
  const target = globalAgentMigrationTargets.find(
    (candidate) => candidate.targetId === targetId,
  );
  if (!target) {
    const empty = new Set();
    historicalAgentProjectionCache.set(cacheKey, empty);
    return empty;
  }
  const sourceFile = path
    .relative(repoRoot, path.join(canonicalAgentsDir, `${agentId}.md`))
    .replace(/\\/g, "/");
  const projections = new Set();
  try {
    const revisions = execFileSync(
      "git",
      ["log", "--format=%H", "--", sourceFile],
      { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim().split(/\r?\n/u).filter(Boolean);
    for (const revision of revisions) {
      const raw = execFileSync(
        "git",
        ["show", `${revision}:${sourceFile}`],
        { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      );
      const historical = parseCanonicalAgent(raw, sourceFile);
      if (historical.id === agentId) {
        projections.add(renderGlobalAgentProjection(historical, target));
      }
    }
  } catch {
    // Packaged installs do not necessarily include git history. In that case,
    // only exact manifest ownership can authorize replacing a stale file.
  }
  historicalAgentProjectionCache.set(cacheKey, projections);
  return projections;
}

function globalAgentPath(target, agentId) {
  return path.join(
    runtimeHomes[target.targetId].dir,
    target.agentsDir,
    globalAgentProjectionFileName(target, agentId),
  );
}

async function buildGlobalAgentPlan() {
  const agents = await loadCanonicalAgents();
  const entries = [];
  const collisions = [];
  for (const target of globalAgentTargets) {
    const { targetId } = target;
    for (const agent of agents) {
      const targetPath = globalAgentPath(target, agent.id);
      const expected = renderGlobalAgentProjection(agent, target);
      const current = (await pathExists(targetPath)) ? await fs.readFile(targetPath, "utf8") : null;
      const migration = current !== null && current !== expected;
      const owned = migration && (
        manifestOwnsExactAgent(targetPath, current, targetId, agent.id) ||
        await catalogOwnsHistoricalAgentProjection(agent.id, targetId, current) ||
        historicalAgentProjections(agent.id, targetId).has(current)
      );
      if (migration && !owned) {
        collisions.push({ targetId, agentId: agent.id, targetPath });
      }
      entries.push({ targetId, agentId: agent.id, targetPath, expected });
    }
  }
  return { entries, collisions };
}

async function syncGlobalAgents(plan) {
  for (const entry of plan.entries) {
    assertHomeBound(entry.targetPath);
    await assertRealHomeBound(entry.targetPath);
    const current = (await pathExists(entry.targetPath))
      ? await fs.readFile(entry.targetPath, "utf8")
      : null;
    if (current === entry.expected) {
      recordSafe((rec) => rec.recordFile(entry.targetPath, {
        source: "sync-global-meta-theory",
        purpose: `${entry.targetId}-global-agent:${entry.agentId}`,
        category: CATEGORIES.A,
        runtimeTarget: entry.targetId,
      }));
      continue;
    }
    if (current !== null) {
      const owned = manifestOwnsExactAgent(
        entry.targetPath,
        current,
        entry.targetId,
        entry.agentId,
      ) || await catalogOwnsHistoricalAgentProjection(
        entry.agentId,
        entry.targetId,
        current,
      ) || historicalAgentProjections(entry.agentId, entry.targetId).has(current);
      if (!owned) {
        throw new Error(`Refusing to overwrite concurrently changed or unowned global agent: ${entry.targetPath}`);
      }
      await backupExistingPath(entry.targetPath, {
        family: "agent",
        label: `${entry.targetId} global agent ${entry.agentId}`,
        backupRoot: path.join(runtimeHomes[entry.targetId].dir, ".meta-kim", "backups"),
      });
    }
    await writeUtf8FileAtomic(entry.targetPath, entry.expected, `${entry.targetId}-global-agent`);
    recordSafe((rec) => rec.recordFile(entry.targetPath, {
      source: "sync-global-meta-theory",
      purpose: `${entry.targetId}-global-agent:${entry.agentId}`,
      category: CATEGORIES.A,
      runtimeTarget: entry.targetId,
    }));
  }
}

async function checkGlobalAgents(plan) {
  let inSync = true;
  for (const { targetId } of globalAgentTargets) {
    const targetEntries = plan.entries.filter((entry) => entry.targetId === targetId);
    let current = 0;
    const unbound = [];
    for (const entry of targetEntries) {
      // Judge the same boundary the write path enforces. Reading content through
      // an out-of-home redirect would report "in sync" for a layout that
      // syncGlobalAgents refuses to maintain, so the two gates would disagree
      // about identical on-disk state.
      try {
        assertHomeBound(entry.targetPath);
        await assertRealHomeBound(entry.targetPath);
      } catch {
        unbound.push(path.basename(entry.targetPath));
        continue;
      }
      if ((await fs.readFile(entry.targetPath, "utf8").catch(() => null)) === entry.expected) current += 1;
    }
    console.log(`${current === targetEntries.length ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}${targetId} global agents: ${current}/${targetEntries.length}${C.reset}`);
    if (unbound.length > 0) {
      console.log(
        `  ${C.dim}${unbound.length} agent path(s) resolve outside the configured runtime homes: ${unbound.join(", ")}; redirect the whole runtime home instead of individual assets${C.reset}`,
      );
    }
    if (current !== targetEntries.length) inSync = false;
  }
  return inSync;
}

async function canonicalClaudeMcpIdentity() {
  const parsed = JSON.parse(await fs.readFile(canonicalClaudeMcpPath, "utf8"));
  const entries = Object.entries(parsed.mcpServers ?? {});
  if (entries.length !== 1) throw new Error(`${canonicalClaudeMcpPath} must declare exactly one canonical server.`);
  const packageManifest = JSON.parse(await fs.readFile(path.join(repoRoot, "package.json"), "utf8"));
  const distribution = JSON.parse(await fs.readFile(distributionPath, "utf8"));
  const identity = resolvePortableMetaKimPackageIdentity(packageManifest, distribution);
  const runtimeBaseDir = path.dirname(runtimeHomes.claude.dir);
  const layout = resolveDurableMetaKimRuntimeLayout(
    runtimeBaseDir,
    identity,
    packageManifest,
    process.execPath,
    "claude",
  );
  const legacyScriptArg = (entries[0][1].args ?? []).find((value) =>
    typeof value === "string" && value.includes("__REPO_ROOT__"),
  );
  if (!legacyScriptArg) throw new Error(`${canonicalClaudeMcpPath} must declare a portable legacy script marker.`);
  return {
    name: entries[0][0],
    identity,
    packageManifest,
    layout,
    legacyScriptSuffix: legacyScriptArg.replace(/^__REPO_ROOT__[\\/]/u, ""),
    definition: layout.definition,
  };
}

function bundleTrackedFiles(layout) {
  return [
    [layout.packageManifestPath, "package-manifest"],
    [layout.cliPath, "cli"],
    [layout.serverPath, "server"],
  ];
}

async function manifestOwnsExactBundle(layout) {
  const directoryEntry = globalManifestSnapshot?.entries?.find((candidate) =>
    candidate.kind === "dir" &&
    candidate.source === "sync-global-meta-theory" &&
    candidate.purpose === "claude-global-mcp-runtime-bundle" &&
    path.resolve(candidate.path) === path.resolve(layout.bundleDir),
  );
  if (!directoryEntry) return false;
  if (
    typeof directoryEntry.directoryClosureSha256 === "string" ||
    Number.isFinite(directoryEntry.directoryClosureEntryCount)
  ) {
    const closure = directoryClosureSync(layout.bundleDir);
    return Boolean(
      closure &&
      closure.sha256 === directoryEntry.directoryClosureSha256 &&
      closure.entryCount === directoryEntry.directoryClosureEntryCount,
    );
  }

  // Manifests written before directory-closure ownership existed may be
  // migrated only when every historically tracked identity file is exact.
  for (const [filePath, label] of bundleTrackedFiles(layout)) {
    const content = await fs.readFile(filePath).catch(() => null);
    if (!content) return false;
    const entry = globalManifestSnapshot?.entries?.find((candidate) =>
      candidate.kind === "file" &&
      candidate.source === "sync-global-meta-theory" &&
      candidate.purpose === `claude-global-mcp-runtime-bundle:${label}` &&
      path.resolve(candidate.path) === path.resolve(filePath),
    );
    if (!entry || entry.size !== content.byteLength || entry.sha256 !== createHash("sha256").update(content).digest("hex")) {
      return false;
    }
  }
  return true;
}

function candidateLockContent(identity, sourcePackageSha256) {
  return `${JSON.stringify({
    schemaVersion: 1,
    packageName: identity.packageName,
    packageVersion: identity.packageVersion,
    sourcePackageSha256,
  }, null, 2)}\n`;
}

async function liveBundleMatchesCandidate(layout, identity, sourcePackageSha256) {
  const lockPath = path.join(layout.bundleDir, ".meta-kim-candidate.json");
  const current = await fs.readFile(lockPath, "utf8").catch(() => null);
  return current === candidateLockContent(identity, sourcePackageSha256);
}

// A durable bundle store can be shared by several HOMEs when their Claude
// profiles live in one directory. Each install manifest only sees its own HOME,
// so a record in one manifest cannot prove that the directory on disk is the
// same instance that HOME installed. The HOME that creates a bundle directory
// therefore leaves an owner record in the store itself, outside the bundle
// closure, and only that HOME may later retire the bundle.
const DURABLE_MCP_BUNDLE_OWNER_DIR = ".meta-kim-bundle-owners";

function durableMcpBundleOwnerRecordPath(runtimeRoot, bundleDir) {
  return path.join(
    runtimeRoot,
    DURABLE_MCP_BUNDLE_OWNER_DIR,
    `${path.relative(runtimeRoot, bundleDir)}.json`,
  );
}

// The record also pins the identity of the directory it was written for:
// device, inode and creation time. A directory that was removed and created
// again at the same path, for example by another HOME whose installer writes
// no owner record, has a different identity, so the stale record no longer
// claims it. A file system that reports no inode or creation time cannot pin
// the directory; its record holds no identity and the bundle is never retired.
async function durableMcpBundleDirectoryIdentity(directoryPath) {
  const stat = await fs.lstat(directoryPath, { bigint: true });
  if (!stat.isDirectory() || stat.ino === 0n || stat.birthtimeNs <= 0n) return null;
  return {
    dev: String(stat.dev),
    ino: String(stat.ino),
    birthtimeNs: String(stat.birthtimeNs),
  };
}

function durableMcpBundleOwnerRecordContent(bundleDir, directoryIdentity) {
  return `${JSON.stringify({
    schemaVersion: 2,
    bundleDir: path.resolve(bundleDir),
    installManifest: path.resolve(manifestPathFor("global")),
    directoryIdentity,
  }, null, 2)}\n`;
}

// Parses a record and returns it only when it names this bundle and this
// HOME's install manifest.
function parseOwnDurableMcpBundleOwnerRecord(raw, bundleDir) {
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    return null;
  }
  if (
    record?.schemaVersion !== 2 ||
    typeof record.bundleDir !== "string" ||
    typeof record.installManifest !== "string" ||
    packagePathKey(record.bundleDir) !== packagePathKey(path.resolve(bundleDir)) ||
    packagePathKey(record.installManifest) !== packagePathKey(path.resolve(manifestPathFor("global")))
  ) return null;
  return record;
}

async function writeDurableMcpBundleOwnerRecord(layout) {
  await writeUtf8FileAtomic(
    durableMcpBundleOwnerRecordPath(layout.runtimeRoot, layout.bundleDir),
    durableMcpBundleOwnerRecordContent(
      layout.bundleDir,
      await durableMcpBundleDirectoryIdentity(layout.bundleDir),
    ),
    "durable-mcp-bundle-owner",
  );
}

function recordDurableMcpBundle(layout) {
  recordSafe((rec) => rec.recordDir(layout.bundleDir, {
    source: "sync-global-meta-theory",
    purpose: "claude-global-mcp-runtime-bundle",
    category: CATEGORIES.C,
  }));
  for (const [filePath, label] of bundleTrackedFiles(layout)) {
    recordSafe((rec) => rec.recordFile(filePath, {
      source: "sync-global-meta-theory",
      purpose: `claude-global-mcp-runtime-bundle:${label}`,
      category: CATEGORIES.C,
      runtimeTarget: "claude",
    }));
  }
}

function runDurableMcpSelfTest(cliPath, cwd) {
  return execFileSync(
    process.execPath,
    [cliPath, "mcp", "self-test"],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

async function verifyDurableMcpLayout(layout, identity, sourcePackageSha256 = null) {
  const installedManifest = JSON.parse(await fs.readFile(layout.packageManifestPath, "utf8"));
  const installedBins = Object.keys(installedManifest.bin ?? {});
  const expectedBinPath = path.relative(layout.packageRoot, layout.cliPath);
  if (
    installedManifest.name !== identity.packageName ||
    installedManifest.version !== identity.packageVersion ||
    installedBins.length !== 1 ||
    installedBins[0] !== identity.cliName ||
    path.normalize(installedManifest.bin[identity.cliName]) !== path.normalize(expectedBinPath)
  ) {
    throw new Error("Durable MCP runtime package identity does not match the executing candidate.");
  }
  if (
    !(await pathIsPlainOwnedDirectory(layout.bundleDir)) ||
    !(await directoryChainHasNoLinks(layout.bundleDir, layout.packageRoot))
  ) {
    throw new Error("Durable MCP runtime package path contains a link or non-directory boundary.");
  }
  const realBundleDir = await fs.realpath(layout.bundleDir);
  for (const filePath of [layout.packageManifestPath, layout.cliPath, layout.serverPath]) {
    if (!(await pathIsPlainOwnedFile(filePath))) {
      throw new Error("Durable MCP runtime contains a linked or non-file identity asset.");
    }
    const realFile = await fs.realpath(filePath);
    if (!pathIsWithin(realBundleDir, realFile)) {
      throw new Error("Durable MCP runtime identity asset escapes the candidate bundle.");
    }
  }
  if (sourcePackageSha256 !== null) {
    const lockPath = path.join(layout.bundleDir, ".meta-kim-candidate.json");
    if (!(await pathIsPlainOwnedFile(lockPath))) {
      throw new Error("Durable MCP runtime candidate lock is missing or linked.");
    }
    const realLockPath = await fs.realpath(lockPath);
    const lockContent = await fs.readFile(lockPath, "utf8");
    if (
      !pathIsWithin(realBundleDir, realLockPath) ||
      lockContent !== candidateLockContent(identity, sourcePackageSha256)
    ) {
      throw new Error("Durable MCP runtime candidate lock does not match the packed source digest.");
    }
  }
  const output = runDurableMcpSelfTest(layout.cliPath, layout.packageRoot);
  if (!/"ok"\s*:\s*true/u.test(output)) {
    throw new Error("Durable MCP runtime self-test did not return ok=true.");
  }
}

function stagedLayoutFor(layout, stageDir) {
  const relativePackageRoot = path.relative(layout.bundleDir, layout.packageRoot);
  const packageRoot = path.join(stageDir, relativePackageRoot);
  return {
    ...layout,
    bundleDir: stageDir,
    packageRoot,
    packageManifestPath: path.join(packageRoot, "package.json"),
    cliPath: path.join(stageDir, path.relative(layout.bundleDir, layout.cliPath)),
    serverPath: path.join(stageDir, path.relative(layout.bundleDir, layout.serverPath)),
  };
}

async function copyDurableMcpRuntimeFromProjectionAuthority(targetBundleDir) {
  if (!executingProjectionPackage?.bundleDir) {
    throw new Error("Verified projection package authority is unavailable for durable MCP copy.");
  }
  const sourceBundleDir = executingProjectionPackage.bundleDir;
  if (
    !(await pathIsPlainOwnedDirectory(sourceBundleDir)) ||
    !(await directoryChainHasNoLinks(sourceBundleDir, executingProjectionPackage.packageRoot))
  ) {
    throw new Error("Verified projection package bundle is not safe to copy.");
  }
  await fs.rm(targetBundleDir, { recursive: true, force: true });
  await fs.cp(sourceBundleDir, targetBundleDir, {
    recursive: true,
    dereference: true,
    errorOnExist: true,
    force: false,
  });
}

async function materializeDurableMcpRuntime(plan) {
  const { layout, identity } = plan;
  const stageDir = path.join(
    path.dirname(layout.bundleDir),
    `.meta-kim-runtime-staged-${process.pid}-${randomUUID()}`,
  );
  assertHomeBound(stageDir);
  await assertRealHomeBound(stageDir);
  await fs.mkdir(stageDir, { recursive: true });
  let displacedPath = null;
  let promoted = false;
  let promotedClosure = null;
  try {
    if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "pack") {
      throw new Error("Injected durable MCP pack failure.");
    }
    let archivePath = null;
    let sourcePackageSha256 = null;
    if (executingProjectionPackage) {
      sourcePackageSha256 = executingProjectionPackage.packageTarballSha256;
    } else {
      const npmCliPath = resolveNpmCliJsPath();
      execFileSync(
        process.execPath,
        [npmCliPath, "pack", repoRoot, "--pack-destination", stageDir],
        { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
      const archives = (await fs.readdir(stageDir)).filter((name) => name.endsWith(".tgz"));
      if (archives.length !== 1) throw new Error(`Expected one packed candidate, found ${archives.length}.`);
      archivePath = path.join(stageDir, archives[0]);
      sourcePackageSha256 = createHash("sha256")
        .update(await fs.readFile(archivePath))
        .digest("hex");
    }
    if (await pathExists(layout.bundleDir)) {
      if (!(await manifestOwnsExactBundle(layout))) {
        throw new Error(`Refusing to replace an unowned durable MCP runtime: ${layout.bundleDir}`);
      }
      if (await liveBundleMatchesCandidate(layout, identity, sourcePackageSha256)) {
        await fs.rm(stageDir, { recursive: true, force: true });
        recordDurableMcpBundle(layout);
        return { displacedPath: null, installed: false };
      }
    }
    if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "install") {
      throw new Error("Injected durable MCP install failure.");
    }
    if (executingProjectionPackage) {
      await copyDurableMcpRuntimeFromProjectionAuthority(stageDir);
    } else {
      const npmCliPath = resolveNpmCliJsPath();
      execFileSync(
        process.execPath,
        [npmCliPath, "install", "--prefix", stageDir, "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", archivePath],
        { cwd: stageDir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
      await fs.rm(archivePath, { force: true });
    }
    await fs.writeFile(
      path.join(stageDir, ".meta-kim-candidate.json"),
      candidateLockContent(identity, sourcePackageSha256),
      "utf8",
    );
    if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "candidate_lock") {
      await fs.appendFile(path.join(stageDir, ".meta-kim-candidate.json"), "\n", "utf8");
    }
    const stagedLayout = stagedLayoutFor(layout, stageDir);
    await verifyDurableMcpLayout(stagedLayout, identity, sourcePackageSha256);
    promotedClosure = directoryClosureSync(stageDir);
    if (!promotedClosure) {
      throw new Error("Unable to capture the staged durable MCP bundle closure.");
    }

    await fs.mkdir(path.dirname(layout.bundleDir), { recursive: true });
    if (await pathExists(layout.bundleDir)) {
      displacedPath = path.join(
        path.dirname(layout.runtimeRoot),
        "backups",
        "mcp-runtime",
        legacyHookBackupStamp,
        `${path.basename(layout.bundleDir)}-${randomUUID()}`,
      );
      assertHomeBound(displacedPath);
      await assertRealHomeBound(displacedPath);
      await fs.mkdir(path.dirname(displacedPath), { recursive: true });
      try {
        if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "locked_rename") {
          const locked = new Error("Injected durable MCP locked_rename failure.");
          locked.code = "EPERM";
          throw locked;
        }
        await renameDirectoryWithRetry(layout.bundleDir, displacedPath);
      } catch (error) {
        if (!isRetryableDirectoryLock(error) || !executingProjectionPackage) {
          throw error;
        }
        const authorityLayout = projectionPackageMcpLayout(executingProjectionPackage);
        await verifyDurableMcpLayout(authorityLayout, identity);
        plan.layout = authorityLayout;
        plan.definition = authorityLayout.definition;
        await fs.rm(stageDir, { recursive: true, force: true });
        console.log(
          `${C.yellow}⊘${C.reset} ${C.dim}Active durable MCP bundle is locked; switched future launches to the exact immutable projection package and preserved the running bundle without interruption.${C.reset}`,
        );
        return {
          displacedPath: null,
          installed: false,
        };
      }
    }
    if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "rename") {
      throw new Error("Injected durable MCP rename failure.");
    }
    await renameDirectoryWithRetry(stageDir, layout.bundleDir);
    promoted = true;
    if (process.env.META_KIM_TEST_CONCURRENT_DURABLE_MCP_EDIT === "post_rename_bundle") {
      await fs.writeFile(
        path.join(layout.bundleDir, "user-concurrent-runtime-file.txt"),
        "preserve concurrent bundle edit\n",
        "utf8",
      );
    }
    if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "post_rename_verify") {
      throw new Error("Injected durable MCP post_rename_verify failure.");
    }
    await verifyDurableMcpLayout(layout, identity, sourcePackageSha256);
    await writeDurableMcpBundleOwnerRecord(layout);
  } catch (error) {
    const rollbackErrors = [];
    if (promoted && await pathExists(layout.bundleDir)) {
      const currentClosure = directoryClosureSync(layout.bundleDir);
      if (
        !currentClosure ||
        !promotedClosure ||
        currentClosure.sha256 !== promotedClosure.sha256 ||
        currentClosure.entryCount !== promotedClosure.entryCount
      ) {
        rollbackErrors.push("rollback_incomplete: promoted bundle changed concurrently");
      } else {
        try {
          await fs.rm(layout.bundleDir, { recursive: true, force: true });
        } catch (rollbackError) {
          rollbackErrors.push(`remove promoted bundle: ${rollbackError?.message ?? rollbackError}`);
        }
      }
    }
    if (
      rollbackErrors.length === 0 &&
      displacedPath &&
      !(await pathExists(layout.bundleDir)) &&
      await pathExists(displacedPath)
    ) {
      try {
        await renameDirectoryWithRetry(displacedPath, layout.bundleDir);
      } catch (rollbackError) {
        rollbackErrors.push(`restore displaced bundle: ${rollbackError?.message ?? rollbackError}`);
      }
    }
    await fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    if (rollbackErrors.length > 0) {
      throw new Error(`${error?.message ?? error}; durable MCP rollback incomplete: ${rollbackErrors.join("; ")}`);
    }
    throw error;
  }

  recordDurableMcpBundle(layout);
  return { displacedPath, installed: true, promotedClosure };
}

function claudeUserConfigPath() {
  return resolveClaudeUserConfigPath(runtimeHomes.claude);
}

async function buildClaudeUserMcpPlan() {
  if (!selectedTargetIds.includes("claude")) return null;
  const configPath = claudeUserConfigPath();
  assertHomeBound(configPath);
  await assertRealHomeBound(configPath);
  const base = (await pathExists(configPath))
    ? JSON.parse(await fs.readFile(configPath, "utf8"))
    : {};
  let canonical = await canonicalClaudeMcpIdentity();
  const managedFingerprints = new Set(
    (globalManifestSnapshot?.entries ?? [])
      .filter((entry) =>
        entry.kind === "mcp-server" &&
        path.resolve(entry.path) === path.resolve(configPath) &&
        entry.mcpServerName === canonical.name &&
        typeof entry.mcpServerFingerprint === "string",
      )
      .map((entry) => entry.mcpServerFingerprint),
  );
  for (const fingerprint of await verifiedHistoricalClaudeMcpFingerprints(base, canonical)) {
    managedFingerprints.add(fingerprint);
  }
  for (const fingerprint of await verifiedLegacySourceClaudeMcpFingerprints(base, canonical)) {
    managedFingerprints.add(fingerprint);
  }
  if (repairClaudeMcp) {
    for (const alias of [canonical.name, canonical.name.replaceAll("-", "_")]) {
      const existing = base?.mcpServers?.[alias];
      if (isExplicitClaudeMcpRepairCandidate(existing, {
        legacyScriptSuffix: canonical.legacyScriptSuffix,
        packageName: canonical.identity.packageName,
        binRelativePath: canonical.packageManifest.bin?.[canonical.identity.cliName],
      })) {
        managedFingerprints.add(mcpDefinitionFingerprint(existing));
      }
    }
  }
  if (executingProjectionPackage) {
    const authorityLayout = projectionPackageMcpLayout(executingProjectionPackage);
    const existing = base?.mcpServers?.[canonical.name];
    const normalized = normalizeExactDurableMetaKimMcpDefinition(existing, "claude");
    if (
      normalized !== null &&
      managedFingerprints.has(mcpDefinitionFingerprint(existing)) &&
      mcpDefinitionFingerprint({ ...normalized, env: authorityLayout.definition.env }) ===
        mcpDefinitionFingerprint(authorityLayout.definition)
    ) {
      canonical = {
        ...canonical,
        layout: authorityLayout,
        definition: authorityLayout.definition,
        usesProjectionPackageAuthority: true,
      };
    }
  }
  const merged = mergeClaudeUserMcpConfig(
    base,
    { ...canonical, canonicalName: canonical.name, portableDefinition: canonical.definition, managedFingerprints },
  );
  return { configPath, base, managedFingerprints, ...canonical, ...merged };
}

function projectionPackageMcpLayout(authority) {
  if (!authority?.packageRoot || !authority?.cliPath || !authority?.bundleDir) {
    throw new Error("Exact immutable projection package authority is unavailable.");
  }
  const serverPath = path.join(
    authority.packageRoot,
    "scripts",
    "mcp",
    "meta-runtime-server.mjs",
  );
  return {
    runtimeRoot: authority.storeRoot,
    bundleDir: authority.bundleDir,
    packageRoot: authority.packageRoot,
    packageManifestPath: authority.packageManifestPath,
    cliPath: authority.cliPath,
    serverPath,
    definition: buildDurableMetaKimMcpServer(process.execPath, authority.cliPath, "claude"),
  };
}

async function pathIsPlainOwnedFile(targetPath) {
  const stat = await fs.lstat(targetPath);
  return stat.isFile() && !stat.isSymbolicLink();
}

async function pathIsPlainOwnedDirectory(targetPath) {
  const stat = await fs.lstat(targetPath);
  return stat.isDirectory() && !stat.isSymbolicLink();
}

async function directoryChainHasNoLinks(root, target) {
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return false;
  let cursor = root;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, segment);
    if (!(await pathIsPlainOwnedDirectory(cursor))) return false;
  }
  return true;
}

/**
 * Migrate the original checkout-backed Claude MCP launch on ordinary update,
 * but only while its complete Meta_Kim source identity is still inspectable.
 * A matching script basename alone is not ownership proof. Deleted checkouts,
 * unknown command flags and edited configurations still need explicit repair.
 */
async function verifiedLegacySourceClaudeMcpFingerprints(base, canonical) {
  const fingerprints = new Set();
  const scriptSuffix = canonical.legacyScriptSuffix.replaceAll("\\", "/");
  const binPath = canonical.packageManifest.bin?.[canonical.identity.cliName];
  if (typeof binPath !== "string") return fingerprints;

  for (const alias of legacyMetaKimMcpAliases(canonical.name)) {
    const definition = base?.mcpServers?.[alias];
    const script = legacyMetaKimSourceScriptPath(definition, scriptSuffix);
    if (!script || !path.isAbsolute(script)) continue;
    const scriptPath = path.resolve(script);
    const sourceRoot = path.resolve(scriptPath, "../../..");
    if (packagePathKey(path.join(sourceRoot, scriptSuffix)) !== packagePathKey(scriptPath)) continue;

    try {
      const expectedFiles = [
        path.join(sourceRoot, "package.json"),
        path.join(sourceRoot, binPath),
        path.join(sourceRoot, "AGENTS.md"),
        path.join(sourceRoot, "CLAUDE.md"),
        scriptPath,
      ];
      if (!(await pathIsPlainOwnedDirectory(sourceRoot)) ||
          !(await directoryChainHasNoLinks(sourceRoot, path.dirname(scriptPath))) ||
          !(await directoryChainHasNoLinks(sourceRoot, path.dirname(path.join(sourceRoot, binPath))))) continue;
      if (!(await Promise.all(expectedFiles.map(pathIsPlainOwnedFile))).every(Boolean)) continue;
      if (packagePathKey(await fs.realpath(sourceRoot)) !== packagePathKey(sourceRoot) ||
          packagePathKey(await fs.realpath(scriptPath)) !== packagePathKey(scriptPath)) continue;

      const installed = JSON.parse(await fs.readFile(expectedFiles[0], "utf8"));
      const agentsHeader = await fs.readFile(expectedFiles[2], "utf8");
      const claudeHeader = await fs.readFile(expectedFiles[3], "utf8");
      if (installed.name !== canonical.identity.packageName ||
          !isStrictSemVer(installed.version) ||
          Object.keys(installed.bin ?? {}).length !== 1 ||
          path.normalize(installed.bin?.[canonical.identity.cliName] ?? "") !== path.normalize(binPath) ||
          !agentsHeader.startsWith("# Meta_Kim for Codex") ||
          !claudeHeader.startsWith("# Meta_Kim for Claude Code")) continue;

      fingerprints.add(mcpDefinitionFingerprint(definition));
    } catch {
      // Missing, unreadable, modified or linked source is not auto-adopted.
    }
  }
  return fingerprints;
}

async function verifiedHistoricalClaudeMcpFingerprints(base, canonical) {
  const fingerprints = new Set();
  const existing = base?.mcpServers?.[canonical.name];
  const normalized = normalizeExactDurableMetaKimMcpDefinition(existing, "claude");
  if (!normalized) return fingerprints;

  try {
    const runtimeBaseDir = path.resolve(path.dirname(runtimeHomes.claude.dir));
    const runtimeRoot = path.join(runtimeBaseDir, ".meta-kim", "runtime");
    const realHome = await fs.realpath(runtimeBaseDir);
    const realRuntimeRoot = await fs.realpath(runtimeRoot);
    if (
      !pathIsWithin(realHome, realRuntimeRoot) ||
      packagePathKey(realRuntimeRoot) !== packagePathKey(path.join(realHome, ".meta-kim", "runtime")) ||
      !(await pathIsPlainOwnedDirectory(runtimeRoot))
    ) {
      return fingerprints;
    }

    const nodeRealPath = await fs.realpath(normalized.command);
    const currentNodeRealPath = await fs.realpath(process.execPath);
    if (
      packagePathKey(nodeRealPath) !== packagePathKey(currentNodeRealPath) ||
      !(await pathIsPlainOwnedFile(normalized.command))
    ) {
      return fingerprints;
    }

    const cliPath = path.resolve(normalized.args[0]);
    const relativeCliPath = path.relative(runtimeRoot, cliPath);
    if (!relativeCliPath || relativeCliPath.startsWith("..") || path.isAbsolute(relativeCliPath)) {
      return fingerprints;
    }
    const packageSegments = canonical.identity.packageName.split("/");
    const binRelativePath = canonical.packageManifest.bin?.[canonical.identity.cliName];
    if (typeof binRelativePath !== "string" || path.isAbsolute(binRelativePath)) return fingerprints;
    const binSegments = path.normalize(binRelativePath).split(path.sep);
    if (binSegments.includes("..") || binSegments.includes(".")) return fingerprints;
    const actualSegments = relativeCliPath.split(path.sep);
    const versionIndex = packageSegments.length;
    const version = actualSegments[versionIndex];
    const expectedSegments = [
      ...packageSegments,
      version,
      "node_modules",
      ...packageSegments,
      ...binSegments,
    ];
    if (
      !isStrictSemVer(version) ||
      actualSegments.length !== expectedSegments.length ||
      actualSegments.some((segment, index) => packagePathKey(segment) !== packagePathKey(expectedSegments[index]))
    ) {
      return fingerprints;
    }

    const bundleDir = path.join(runtimeRoot, ...packageSegments, version);
    const packageRoot = path.join(bundleDir, "node_modules", ...packageSegments);
    const packageManifestPath = path.join(packageRoot, "package.json");
    const serverPath = path.join(packageRoot, "scripts", "mcp", "meta-runtime-server.mjs");
    if (!(await directoryChainHasNoLinks(runtimeBaseDir, packageRoot))) return fingerprints;
    for (const directory of [bundleDir, packageRoot]) {
      if (!(await pathIsPlainOwnedDirectory(directory))) return fingerprints;
      const realDirectory = await fs.realpath(directory);
      if (!pathIsWithin(realRuntimeRoot, realDirectory)) return fingerprints;
    }
    for (const filePath of [packageManifestPath, cliPath, serverPath]) {
      if (!(await pathIsPlainOwnedFile(filePath))) return fingerprints;
      const realFile = await fs.realpath(filePath);
      if (!pathIsWithin(realRuntimeRoot, realFile)) return fingerprints;
    }

    const installedManifest = JSON.parse(await fs.readFile(packageManifestPath, "utf8"));
    const installedBins = Object.keys(installedManifest.bin ?? {});
    if (
      installedManifest.name !== canonical.identity.packageName ||
      installedManifest.version !== version ||
      installedBins.length !== 1 ||
      installedBins[0] !== canonical.identity.cliName ||
      path.normalize(installedManifest.bin[canonical.identity.cliName]) !== path.normalize(binRelativePath)
    ) {
      return fingerprints;
    }
    const historicalLayout = {
      bundleDir,
      packageRoot,
      packageManifestPath,
      cliPath,
      serverPath,
    };
    if (!(await manifestOwnsExactBundle(historicalLayout))) return fingerprints;
    const candidateLockPath = path.join(bundleDir, ".meta-kim-candidate.json");
    if (!(await pathIsPlainOwnedFile(candidateLockPath))) return fingerprints;
    const realCandidateLock = await fs.realpath(candidateLockPath);
    if (!pathIsWithin(realRuntimeRoot, realCandidateLock)) return fingerprints;
    const candidateLock = JSON.parse(await fs.readFile(candidateLockPath, "utf8"));
    if (
      candidateLock?.schemaVersion !== 1 ||
      candidateLock.packageName !== canonical.identity.packageName ||
      candidateLock.packageVersion !== version ||
      !/^[a-f0-9]{64}$/u.test(candidateLock.sourcePackageSha256 ?? "")
    ) {
      return fingerprints;
    }
    fingerprints.add(mcpDefinitionFingerprint(existing));
    fingerprints.add(mcpDefinitionFingerprint(normalized));
  } catch {
    // Any missing, malformed, linked, or unowned historical bundle is
    // preserved as a collision. Auto-migration never weakens fail-closed.
  }
  return fingerprints;
}

async function syncClaudeUserMcp(plan) {
  if (!plan) return;
  const configExisted = await pathExists(plan.configPath);
  const originalRaw = configExisted ? await fs.readFile(plan.configPath, "utf8") : null;
  const base = configExisted ? JSON.parse(originalRaw) : {};
  const merged = mergeClaudeUserMcpConfig(base, {
    canonicalName: plan.name,
    portableDefinition: plan.definition,
    identity: plan.identity,
    legacyScriptSuffix: plan.legacyScriptSuffix,
    managedFingerprints: plan.managedFingerprints,
  });
  if (merged.collisions.length > 0) {
    throw new Error(`Refusing to overwrite concurrently changed or unowned Claude MCP entries: ${merged.collisions.join(", ")}`);
  }
  if (!isDeepStrictEqual(base, merged.config)) {
    const promotedRaw = `${JSON.stringify(merged.config, null, 2)}\n`;
    plan.configTransaction = {
      existed: configExisted,
      raw: originalRaw,
      promotedRaw,
      changed: true,
    };
    if (await pathExists(plan.configPath)) {
      await backupExistingPath(plan.configPath, {
        family: "mcp",
        label: "Claude user MCP config",
        backupRoot: path.join(runtimeHomes.claude.dir, ".meta-kim", "backups"),
      });
    }
    await writeUtf8FileAtomic(plan.configPath, promotedRaw, "claude-user-mcp");
  }
  const registeredDefinition = merged.config.mcpServers?.[plan.name];
  recordSafe((rec) => rec.recordMcpServer(plan.configPath, plan.name, {
    source: "sync-global-meta-theory",
    purpose: "claude-global-mcp",
    category: CATEGORIES.C,
    fingerprint: mcpDefinitionFingerprint(registeredDefinition),
  }));
}

async function fsyncDirectoryBestEffort(directoryPath) {
  let handle = null;
  try {
    handle = await fs.open(directoryPath, "r");
    await handle.sync();
  } catch {
    // Directory fsync is unavailable on some Windows/filesystem combinations.
    // The staged file itself is still fsynced before the atomic rename.
  } finally {
    await handle?.close().catch(() => {});
  }
}

function fileStatIdentity(stat) {
  return {
    dev: stat.dev,
    ino: stat.ino,
    mode: stat.mode,
    nlink: stat.nlink,
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    ctimeMs: stat.ctimeMs,
  };
}

function fileStatIdentityHash(stat) {
  return sha256Text(JSON.stringify(fileStatIdentity(stat)));
}

async function captureExactFileSnapshot(targetPath) {
  let before;
  try {
    before = await fs.lstat(targetPath);
  } catch (error) {
    if (error?.code === "ENOENT") {
      return { exists: false, bytes: null, size: 0, sha256: null };
    }
    throw error;
  }
  if (before.isSymbolicLink() || !before.isFile()) {
    throw new Error(`Unsafe config file type: ${targetPath}`);
  }
  const bytes = await fs.readFile(targetPath);
  const after = await fs.lstat(targetPath);
  if (
    after.isSymbolicLink() ||
    !after.isFile() ||
    fileStatIdentityHash(before) !== fileStatIdentityHash(after) ||
    bytes.length !== after.size
  ) {
    throw new Error(`Concurrent config change while taking snapshot: ${targetPath}`);
  }
  return {
    exists: true,
    bytes,
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    stat: fileStatIdentity(after),
    identitySha256: fileStatIdentityHash(after),
  };
}

function exactFileSnapshotMatches(actual, expected, { requireIdentity = true } = {}) {
  if (actual?.exists !== expected?.exists) return false;
  if (!expected?.exists) return true;
  return Boolean(
    actual.size === expected.size &&
    actual.sha256 === expected.sha256 &&
    (!requireIdentity || actual.identitySha256 === expected.identitySha256),
  );
}

async function injectConcurrentCodexConfigEdit(targetPath, phase) {
  if (process.env.META_KIM_TEST_CONCURRENT_CODEX_CONFIG_EDIT !== phase) return;
  const current = await fs.readFile(targetPath, "utf8").catch((error) => {
    if (error?.code === "ENOENT") return "";
    throw error;
  });
  const separator = current && !/(?:\r\n|\n|\r)$/u.test(current) ? "\n" : "";
  await fs.writeFile(
    targetPath,
    `${current}${separator}# concurrent user edit during ${phase}\n`,
    "utf8",
  );
}

async function promoteExactFileFromSnapshot(
  targetPath,
  originalSnapshot,
  replacementBytes,
  {
    failureId = null,
    beforeCommit = null,
    replacementMode = originalSnapshot?.stat?.mode ?? 0o600,
  } = {},
) {
  assertHomeBound(targetPath);
  await assertRealHomeBound(targetPath);
  const bytes = Buffer.isBuffer(replacementBytes)
    ? replacementBytes
    : Buffer.from(replacementBytes);
  const parentDir = path.dirname(targetPath);
  await fs.mkdir(parentDir, { recursive: true });
  const stagePath = path.join(
    parentDir,
    `.meta-kim-staged-${path.basename(targetPath).replace(/^\.+/u, "")}-${process.pid}-${randomUUID()}`,
  );
  assertHomeBound(stagePath);
  await assertRealHomeBound(stagePath);

  let handle = null;
  let renamed = false;
  try {
    handle = await fs.open(stagePath, "wx", replacementMode);
    await handle.writeFile(bytes);
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.chmod(stagePath, replacementMode);

    if (
      failureId &&
      process.env.META_KIM_TEST_FAIL_ATOMIC_SETTINGS_WRITE === failureId
    ) {
      throw new Error(`Injected atomic settings write failure: ${failureId}`);
    }
    await beforeCommit?.();
    const current = await captureExactFileSnapshot(targetPath);
    if (!exactFileSnapshotMatches(current, originalSnapshot)) {
      throw new Error(`concurrent_change:${targetPath}`);
    }

    await fs.rename(stagePath, targetPath);
    renamed = true;
    await fsyncDirectoryBestEffort(parentDir);
    const promoted = await captureExactFileSnapshot(targetPath);
    const expectedHash = createHash("sha256").update(bytes).digest("hex");
    if (
      !promoted.exists ||
      promoted.size !== bytes.length ||
      promoted.sha256 !== expectedHash
    ) {
      throw new Error(
        `rollback_incomplete: promoted config changed before verification: ${targetPath}`,
      );
    }
    return {
      changed: true,
      targetPath,
      original: originalSnapshot,
      promoted,
    };
  } finally {
    await handle?.close().catch(() => {});
    if (!renamed) await fs.rm(stagePath, { force: true }).catch(() => {});
  }
}

async function writeUtf8FileAtomic(targetPath, content, failureId) {
  assertHomeBound(targetPath);
  await assertRealHomeBound(targetPath);

  const parentDir = path.dirname(targetPath);
  await fs.mkdir(parentDir, { recursive: true });
  const existingStat = await fs.stat(targetPath).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  const stagePath = path.join(
    parentDir,
    `.meta-kim-staged-${path.basename(targetPath).replace(/^\.+/u, "")}-${process.pid}-${randomUUID()}`,
  );
  assertHomeBound(stagePath);
  await assertRealHomeBound(stagePath);

  let handle = null;
  let renamed = false;
  try {
    handle = await fs.open(stagePath, "wx", existingStat?.mode ?? 0o600);
    await handle.writeFile(content, "utf8");
    await handle.sync();
    await handle.close();
    handle = null;

    if (existingStat) {
      await fs.chmod(stagePath, existingStat.mode);
    }
    if (process.env.META_KIM_TEST_FAIL_ATOMIC_SETTINGS_WRITE === failureId) {
      throw new Error(`Injected atomic settings write failure: ${failureId}`);
    }

    await fs.rename(stagePath, targetPath);
    renamed = true;
    await fsyncDirectoryBestEffort(parentDir);
  } finally {
    await handle?.close().catch(() => {});
    if (!renamed) {
      await fs.rm(stagePath, { force: true }).catch(() => {});
    }
  }
}

async function backupExistingPath(targetPath, { family, label, backupRoot = null }) {
  assertHomeBound(targetPath);
  await assertRealHomeBound(targetPath);
  if (!(await pathExists(targetPath))) return null;

  const backupDir = backupRoot
    ? path.join(backupRoot, family, legacyHookBackupStamp)
    : path.join(
      path.dirname(targetPath),
      `.meta-kim-${family}-backup`,
      legacyHookBackupStamp,
    );
  assertHomeBound(backupDir);
  await assertRealHomeBound(backupDir);
  await fs.mkdir(backupDir, { recursive: true });

  const backupPath = path.join(backupDir, path.basename(targetPath));
  assertHomeBound(backupPath);
  await assertRealHomeBound(backupPath);
  await fs.cp(targetPath, backupPath, {
    recursive: true,
    force: true,
    errorOnExist: false,
  });
  console.log(`Backed up previous ${label} to ${backupPath}`);
  return backupPath;
}

async function resolveTargets() {
  const targetContext = await resolveTargetContext(cliArgs);
  runtimeProfiles = targetContext.profiles;
  runtimeHomes = Object.fromEntries(
    Object.keys(runtimeProfiles).map((targetId) => [
      targetId,
      resolveRuntimeHomeInfo(targetId),
    ]),
  );

  selectedTargetIds = [...targetContext.activeTargets];
  if (repairClaudeMcp && !selectedTargetIds.includes("claude")) {
    throw new Error("--repair-claude-mcp requires Claude in the selected --targets");
  }
  globalAgentTargets = resolveGlobalAgentProjectionTargets(
    runtimeProfiles,
    selectedTargetIds,
  );
  globalAgentMigrationTargets = resolveGlobalAgentProjectionTargets(
    runtimeProfiles,
    Object.keys(runtimeProfiles),
    { requireMigrationSupport: true },
  );

  const antigravityHome = selectedTargetIds.includes("gemini")
    ? (process.env.META_KIM_ANTIGRAVITY_HOME?.trim() || process.env.ANTIGRAVITY_HOME?.trim()
      ? resolveRuntimeHomeInfo("antigravity").dir
      : path.join(runtimeHomes.gemini.dir, "config"))
    : null;

  allowedRoots = Object.values(runtimeHomes).map(({ dir }) =>
    path.resolve(dir),
  );
  if (antigravityHome) {
    allowedRoots.push(path.resolve(antigravityHome));
  }
  if (selectedTargetIds.includes("codex")) {
    allowedRoots.push(path.resolve(path.dirname(CODEX_LEGACY_SHARED_SKILL_ROOT)));
  }
  if (selectedTargetIds.includes("claude")) {
    const runtimeBaseDir = path.dirname(runtimeHomes.claude.dir);
    allowedRoots.push(path.resolve(runtimeBaseDir, ".meta-kim", "runtime"));
    allowedRoots.push(path.resolve(runtimeBaseDir, ".meta-kim", "backups"));
  }
  allowedExactFiles = selectedTargetIds.includes("claude")
    ? [path.resolve(claudeUserConfigPath())]
    : [];
  allowedRealRoots = await Promise.all(
    allowedRoots.map((root) => projectedRealPath(root)),
  );
  allowedExactRealFiles = await Promise.all(allowedExactFiles.map(async (filePath) => {
    const realParent = await projectedRealPath(path.dirname(filePath));
    return path.join(realParent, path.basename(filePath));
  }));
  globalManifestSnapshot = readManifest(manifestPathFor("global"));

  activeTargets = selectedTargetIds.map((targetId) => ({
    targetId,
    purpose: `${targetId}-global-skill`,
    label: `${targetContext.profiles[targetId]?.label ?? targetId} global skill`,
    dir: path.join(runtimeHomes[targetId].dir, "skills", "meta-theory"),
  }));
  if (antigravityHome) {
    activeTargets.push({
      targetId: "gemini",
      purpose: "antigravity-global-skill",
      label: "Antigravity global skill",
      dir: path.join(antigravityHome, "skills", "meta-theory"),
    });
  }

  const legacyFlatSkillLabels = {
    claude: "legacy Claude Code flat skill",
    codex: "legacy Codex flat skill",
    openclaw: "legacy OpenClaw flat skill",
    cursor: "legacy Cursor flat skill",
  };
  cleanupTargets = selectedTargetIds.map((targetId) => ({
    label:
      legacyFlatSkillLabels[targetId] ??
      `legacy ${targetContext.profiles[targetId]?.label ?? targetId} flat skill`,
    dir: path.join(runtimeHomes[targetId].dir, "skills", "meta-theory.md"),
  }));

  staleSkillCleanupTargets = [];
  for (const targetId of selectedTargetIds) {
    const roots = [path.join(runtimeHomes[targetId].dir, "skills")];
    if (targetId === "codex") {
      roots.push(CODEX_LEGACY_SHARED_SKILL_ROOT);
    }
    if (targetId === "gemini" && antigravityHome) {
      roots.push(path.join(antigravityHome, "skills"));
    }
    for (const skillsRoot of roots) {
      for (const aliasSpec of STALE_META_KIM_SKILL_ALIAS_SPECS) {
        staleSkillCleanupTargets.push({
          ...aliasSpec,
          runtimeId: targetId,
          dir: path.join(skillsRoot, aliasSpec.name),
        });
      }
    }
  }
  if (selectedTargetIds.includes("codex") && !selectedTargetIds.includes("gemini") &&
      !(await pathExists(path.join(runtimeHomes.gemini.dir, "skills", "meta-theory")))) {
    staleSkillCleanupTargets.push({
      name: "meta-theory",
      label: "legacy shared Codex global meta-theory duplicate",
      runtimeId: "codex",
      dir: path.join(CODEX_LEGACY_SHARED_SKILL_ROOT, "meta-theory"),
      required: [/name:\s*meta-theory/i, /Meta_Kim executable governance dispatcher/i],
      removeOnlyWhenPathExists: path.join(
        runtimeHomes.codex.dir,
        "skills",
        "meta-theory",
      ),
    });
  }
}

async function* walkFiles(rootDir) {
  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      yield* walkFiles(fullPath);
      continue;
    }
    if (entry.isFile()) {
      yield fullPath;
    }
  }
}

async function fingerprintDir(rootDir) {
  if (!(await pathExists(rootDir))) {
    return null;
  }

  const filePaths = [];
  for await (const filePath of walkFiles(rootDir)) {
    filePaths.push(filePath);
  }
  filePaths.sort((left, right) => left.localeCompare(right));

  const hash = createHash("sha256");
  for (const filePath of filePaths) {
    const relativePath = path.relative(rootDir, filePath).replace(/\\/g, "/");
    hash.update(relativePath);
    hash.update("\n");
    hash.update(await fs.readFile(filePath));
    hash.update("\n");
  }

  return {
    fileCount: filePaths.length,
    hash: hash.digest("hex"),
  };
}

function renderGlobalSkillContent(content, targetId, relativePath) {
  if (!["codex", "gemini", "zcode"].includes(targetId)) {
    return content;
  }
  const projected = applyRuntimePaths(content, targetId);
  return relativePath === "SKILL.md"
    ? buildCodexSkillContent(projected)
    : projected;
}

async function fingerprintSourceForTarget(targetId) {
  if (!(await pathExists(sourceDir))) {
    return null;
  }

  const filePaths = [];
  for await (const filePath of walkFiles(sourceDir)) {
    filePaths.push(filePath);
  }
  filePaths.sort((left, right) => left.localeCompare(right));

  const hash = createHash("sha256");
  for (const filePath of filePaths) {
    const relativePath = path.relative(sourceDir, filePath).replace(/\\/g, "/");
    const content = await fs.readFile(filePath, "utf8");
    hash.update(relativePath);
    hash.update("\n");
    hash.update(renderGlobalSkillContent(content, targetId, relativePath));
    hash.update("\n");
  }

  return {
    fileCount: filePaths.length,
    hash: hash.digest("hex"),
  };
}

async function canonicalHookSourcePath(fileName, runtimeId) {
  const owner = runtimeHookSourceOwner(runtimeId, fileName);
  if (!owner) return null;
  if (owner === "shared") {
    const shared = path.join(sharedHooksDir, fileName);
    return (await pathExists(shared)) ? shared : null;
  }
  const claudeSpecific = path.join(repoHooksDir, fileName);
  if (await pathExists(claudeSpecific)) {
    return claudeSpecific;
  }
  return null;
}

async function fingerprintGlobalHookSources(runtimeId) {
  const hash = createHash("sha256");
  let fileCount = 0;
  const files = {};
  for (const fileName of [...GLOBAL_HOOK_PACKAGE_FILES].sort((left, right) => left.localeCompare(right))) {
    const filePath = await canonicalHookSourcePath(fileName, runtimeId);
    if (!filePath) {
      throw new Error(`Missing canonical Hook source for ${runtimeId}:${fileName}`);
    }
    hash.update(fileName);
    hash.update("\n");
    const content = await fs.readFile(filePath);
    hash.update(content);
    hash.update("\n");
    files[fileName] = {
      hash: createHash("sha256").update(content).digest("hex"),
      source: path.relative(repoRoot, filePath).replaceAll("\\", "/"),
    };
    fileCount += 1;
  }
  return {
    fileCount,
    hash: hash.digest("hex"),
    files,
  };
}

async function fingerprintInstalledGlobalHooks(rootDir) {
  if (!(await pathExists(rootDir))) {
    return null;
  }
  const hash = createHash("sha256");
  let fileCount = 0;
  const files = {};
  for (const fileName of [...GLOBAL_HOOK_PACKAGE_FILES].sort((left, right) => left.localeCompare(right))) {
    const filePath = path.join(rootDir, fileName);
    if (!(await pathExists(filePath))) continue;
    hash.update(fileName);
    hash.update("\n");
    const content = await fs.readFile(filePath);
    hash.update(content);
    hash.update("\n");
    files[fileName] = { hash: createHash("sha256").update(content).digest("hex") };
    fileCount += 1;
  }
  return {
    fileCount,
    hash: hash.digest("hex"),
    files,
  };
}

function reportGlobalHookDifferences(expected, installed) {
  for (const [fileName, source] of Object.entries(expected?.files ?? {})) {
    const actual = installed?.files?.[fileName];
    const difference = !actual ? "missing" : actual.hash !== source.hash ? "content-diff" : null;
    if (difference) {
      console.log(`  ${difference}: ${fileName} (expected source: ${source.source})`);
    }
  }
}

// `--with-global-hooks` gates *writing* into a runtime home, which is why an
// absent package stays a non-failure by default. An installed package is a
// different object: it executes on every prompt entry, and reading it costs
// nothing. So the default check reports an absent package as skipped and fails
// on an installed package that no longer matches canonical, rather than
// declaring the one file that actually runs out of scope.
async function auditInstalledGlobalHookPackage(runtimeId, label, hooksPath) {
  const installed = await fingerprintInstalledGlobalHooks(hooksPath);
  if (installed === null) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}${label} global hooks skipped (use --with-global-hooks to check them): ${hooksPath}${C.reset}`,
    );
    return true;
  }

  const canonicalHooks = await fingerprintGlobalHookSources(runtimeId);
  const inSync =
    canonicalHooks !== null &&
    canonicalHooks.hash === installed.hash &&
    canonicalHooks.fileCount === installed.fileCount;
  if (inSync) {
    console.log(
      `${C.green}✓${C.reset} ${C.dim}${label} global hooks (meta-kim, installed package audited): ${hooksPath}${C.reset}`,
    );
    return true;
  }

  console.log(
    `${C.yellow}⊘${C.reset} ${C.dim}${label} global hooks (meta-kim) are installed but stale: ${hooksPath}${C.reset}`,
  );
  console.log(
    `  ${C.dim}canonical ${canonicalHooks?.fileCount ?? 0} file(s), installed ${installed.fileCount} file(s); repair with: npm run meta:sync:global:release${C.reset}`,
  );
  reportGlobalHookDifferences(canonicalHooks, installed);
  return false;
}

async function assertGeminiSharedSkillPrecedence(targetId) {
  if (targetId !== "gemini") return;
  // Gemini gives the standard .agents alias priority in user scope too. A
  // different active bundle must not silently shadow a successful install.
  const shared = path.join(path.dirname(runtimeHomes.gemini.dir), ".agents/skills/meta-theory");
  if (!(await pathExists(shared))) return;
  const current = await fingerprintDir(shared);
  const expected = await fingerprintSourceForTarget("gemini");
  if (current?.hash !== expected?.hash) {
    throw new Error(`Gemini's active shared skill differs at ${shared}; preserve the existing owner and reconcile that skill before installing or updating its native projection.`);
  }
}

async function copyCanonicalSkill(targetDir, targetId, purpose = `${targetId ?? "runtime"}-global-skill`) {
  await assertGeminiSharedSkillPrecedence(targetId);
  assertHomeBound(targetDir);
  await assertRealHomeBound(targetDir);
  if (NATIVE_PROJECTION_RUNTIME_IDS.includes(targetId) && await pathExists(targetDir)) {
    const recorded = globalManifestSnapshot?.entries?.find((entry) =>
      entry.path === targetDir && entry.kind === "dir" && entry.source === "sync-global-meta-theory" && entry.purpose === purpose);
    const currentClosure = directoryClosureSync(targetDir);
    const owned = recorded && currentClosure?.sha256 === recorded.directoryClosureSha256 &&
      currentClosure?.entryCount === recorded.directoryClosureEntryCount;
    const currentFingerprint = await fingerprintDir(targetDir);
    const desiredFingerprint = await fingerprintSourceForTarget(targetId);
    if (!owned && currentFingerprint?.hash !== desiredFingerprint?.hash) {
      throw new Error(`Refusing to overwrite an unowned or edited native skill: ${targetDir}`);
    }
  }
  await fs.mkdir(path.dirname(targetDir), { recursive: true });
  await fs.mkdir(targetDir, { recursive: true });

  const expectedFiles = new Set();
  for await (const sourcePath of walkFiles(sourceDir)) {
    const relativePath = path.relative(sourceDir, sourcePath).replace(/\\/g, "/");
    expectedFiles.add(relativePath);
    const targetPath = path.join(targetDir, ...relativePath.split("/"));
    assertHomeBound(targetPath);
    await assertRealHomeBound(targetPath);
    const content = await fs.readFile(sourcePath, "utf8");
    await writeUtf8FileIfChanged(
      targetPath,
      renderGlobalSkillContent(content, targetId, relativePath),
    );
  }

  // The skill directory is fully Meta_Kim-owned. Retire files removed from the
  // canonical source without recreating unchanged files and churning mtimes.
  for await (const targetPath of walkFiles(targetDir)) {
    const relativePath = path.relative(targetDir, targetPath).replace(/\\/g, "/");
    if (expectedFiles.has(relativePath)) continue;
    assertHomeBound(targetPath);
    await assertRealHomeBound(targetPath);
    await fs.rm(targetPath, { force: true });
  }

  recordSafe((rec) =>
    rec.recordDir(targetDir, {
      source: "sync-global-meta-theory",
      purpose,
      category: CATEGORIES.A,
      runtimeTarget: targetId,
    }),
  );
}

async function assertCanonicalSkillFrontmatter() {
  const raw = await fs.readFile(sourceSkillFile, "utf8");
  const validation = validateSkillFrontmatter(raw);
  if (!validation.ok) {
    throw new Error(
      `Invalid canonical skill frontmatter in ${sourceSkillFile}: ${validation.message}`,
    );
  }
}

function renderGlobalCommandContent(raw) {
  return raw.replaceAll("__META_KIM_PACKAGE_ROOT__", repoRoot.replace(/\\/g, "/"));
}

async function collectCanonicalCommands(sourceDir) {
  const entries = await fs.readdir(sourceDir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (
      !entry.isFile() ||
      !entry.name.endsWith(".md") ||
      entry.name.includes(".tmp.") ||
      entry.name.endsWith(".tmp")
    ) {
      continue;
    }
    files.push({
      name: entry.name,
      content: renderGlobalCommandContent(
        await fs.readFile(path.join(sourceDir, entry.name), "utf8"),
      ),
    });
  }
  return files.sort((left, right) => left.name.localeCompare(right.name));
}

async function copyRuntimeCommands(targetId, sourceDir) {
  const commandsDir = path.join(runtimeHomes[targetId].dir, "commands");
  assertHomeBound(commandsDir);
  await assertRealHomeBound(commandsDir);
  const commands = await collectCanonicalCommands(sourceDir);
  await fs.mkdir(commandsDir, { recursive: true });

  const targetPaths = [];
  for (const command of commands) {
    const targetPath = path.join(commandsDir, command.name);
    assertHomeBound(targetPath);
    await assertRealHomeBound(targetPath);
    await writeUtf8FileIfChanged(targetPath, command.content);
    targetPaths.push(targetPath);
    recordSafe((rec) =>
      rec.recordFile(targetPath, {
        source: "sync-global-meta-theory",
        purpose: `${targetId}-global-command`,
        category: CATEGORIES.A,
      }),
    );
  }
  return targetPaths;
}

async function checkRuntimeCommands(targetId, sourceDir) {
  const commandsDir = path.join(runtimeHomes[targetId].dir, "commands");
  assertHomeBound(commandsDir);
  const commands = await collectCanonicalCommands(sourceDir);
  const outOfSync = [];

  for (const command of commands) {
    const targetPath = path.join(commandsDir, command.name);
    assertHomeBound(targetPath);
    const targetRaw = (await pathExists(targetPath))
      ? await fs.readFile(targetPath, "utf8")
      : null;
    if (targetRaw !== command.content) {
      outOfSync.push(command.name);
    }
  }

  const inSync = outOfSync.length === 0;
  const label = targetId === "claude" ? "Claude Code" : "Codex";
  console.log(
    `${inSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}${label} commands: ${commandsDir} (${commands.length} files)${C.reset}`,
  );
  if (!inSync) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}Out-of-sync ${label} commands: ${outOfSync.join(", ")}${C.reset}`,
    );
  }
  return { inSync, outOfSync, commands };
}

async function ensureCodexGlobalConfigChoiceSurface() {
  const configPath = path.join(runtimeHomes.codex.dir, "config.toml");
  const manifestPurpose =
    "codex-global-config-choice-surface-and-app-native-controls";
  assertHomeBound(configPath);
  await assertRealHomeBound(configPath);
  await fs.mkdir(path.dirname(configPath), { recursive: true });

  const originalSnapshot = await captureExactFileSnapshot(configPath);
  const prev = originalSnapshot.exists
    ? originalSnapshot.bytes.toString("utf8")
    : "";
  if (
    originalSnapshot.exists &&
    !Buffer.from(prev, "utf8").equals(originalSnapshot.bytes)
  ) {
    throw new Error(`Codex config is not valid UTF-8: ${configPath}`);
  }
  const planned = planCodexAppNativeControls(prev, {
    codexHome: runtimeHomes.codex.dir,
  });
  const next = planned.text;

  if (prev === next) {
    const previousEntry = (globalManifestSnapshot?.entries ?? []).find((entry) =>
      path.resolve(entry.path) === path.resolve(configPath) &&
      entry.purpose === manifestPurpose
    );
    if (previousEntry?.kind === "settings-merge") {
      recordSafe((rec) => rec.forget(configPath, manifestPurpose));
    }
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Codex choice surface and App native controls already enabled: ${configPath}${C.reset}`,
    );
    return { configPath, transaction: null };
  }
  if (planned.mutations.length === 0) {
    throw new Error(
      `Codex config planner changed bytes without a mutation journal: ${configPath}`,
    );
  }

  if (originalSnapshot.exists) {
    await backupExistingPath(configPath, {
      family: "settings",
      label: "Codex config",
    });
  }

  const transaction = await promoteExactFileFromSnapshot(
    configPath,
    originalSnapshot,
    Buffer.from(next, "utf8"),
    {
      failureId: "codex-global-config",
      beforeCommit: () => injectConcurrentCodexConfigEdit(
        configPath,
        "precommit",
      ),
    },
  );
  recordSafe((rec) =>
    rec.recordTomlFragmentMerge(
      configPath,
      planned.mutations,
      {
        source: "sync-global-meta-theory",
        purpose: manifestPurpose,
        category: CATEGORIES.C,
      },
    ),
  );
  console.log(
    `${C.green}✓${C.reset} ${C.dim}Enabled Codex choice surface and App native controls: ${configPath}${C.reset}`,
  );
  return { configPath, transaction };
}

async function removeIfExists(targetPath) {
  assertHomeBound(targetPath);
  if (!(await pathExists(targetPath))) {
    return false;
  }
  await assertRealHomeBound(targetPath);
  await fs.rm(targetPath, { recursive: true, force: true });
  return true;
}

async function readSkillSignatureText(targetPath) {
  if (!(await pathExists(targetPath))) {
    return "";
  }
  const stat = await fs.lstat(targetPath);
  if (stat.isFile()) {
    return fs.readFile(targetPath, "utf8");
  }
  if (!stat.isDirectory()) {
    return "";
  }

  const chunks = [];
  for await (const filePath of walkFiles(targetPath)) {
    if (path.basename(filePath) !== "SKILL.md") continue;
    chunks.push(await fs.readFile(filePath, "utf8"));
    if (chunks.length >= 8) break;
  }
  return chunks.join("\n\n");
}

async function isStaleMetaKimSkillAlias(target) {
  if (!(await pathExists(target.dir))) {
    return false;
  }
  if (
    target.removeOnlyWhenPathExists &&
    !(await pathExists(target.removeOnlyWhenPathExists))
  ) {
    return false;
  }
  const signatureText = await readSkillSignatureText(target.dir);
  if (!signatureText) {
    return false;
  }
  return target.required.every((pattern) => pattern.test(signatureText));
}

async function backupAndRemoveStaleSkillAlias(target) {
  assertHomeBound(target.dir);
  if (!(await isStaleMetaKimSkillAlias(target))) {
    return false;
  }
  await assertRealHomeBound(target.dir);

  const backupRoot = path.join(
    runtimeHomes[target.runtimeId].dir,
    ".meta-kim",
    "backups",
    "stale-skill-aliases",
    legacyHookBackupStamp,
  );
  assertHomeBound(backupRoot);
  await assertRealHomeBound(backupRoot);
  await fs.mkdir(backupRoot, { recursive: true });
  const backupPath = path.join(
    backupRoot,
    `${path.basename(target.dir)}-${path
      .resolve(target.dir)
      .replace(/^[A-Za-z]:/, "")
      .replace(/[^A-Za-z0-9_.-]+/g, "_")}`,
  );
  assertHomeBound(backupPath);
  await assertRealHomeBound(backupPath);
  await fs.cp(target.dir, backupPath, {
    recursive: true,
    force: true,
    errorOnExist: false,
  });
  await fs.rm(target.dir, { recursive: true, force: true });
  console.log(
    `${C.green}✓${C.reset} ${C.dim}Removed ${target.label}: ${target.dir}${C.reset}`,
  );
  console.log(
    `${C.dim}  backup: ${backupPath}${C.reset}`,
  );
  return true;
}

async function sameFileContent(leftPath, rightPath) {
  try {
    const [left, right] = await Promise.all([
      fs.readFile(leftPath),
      fs.readFile(rightPath),
    ]);
    return left.equals(right);
  } catch {
    return false;
  }
}

async function backupAndRemoveLegacyRootHook(
  topHooksDir,
  fileName,
  { canonicalSourcePath = null, retired = false } = {},
) {
  const legacyTopPath = path.join(topHooksDir, fileName);
  assertHomeBound(legacyTopPath);
  await assertRealHomeBound(legacyTopPath);
  if (!(await pathExists(legacyTopPath))) {
    return false;
  }
  const owned = retired
    ? await isOwnedRetiredMetaKimHook(legacyTopPath, fileName)
    : canonicalSourcePath &&
      (await sameFileContent(legacyTopPath, canonicalSourcePath));
  if (!owned) return false;
  const backupDir = path.join(
    topHooksDir,
    ".meta-kim-legacy-backup",
    legacyHookBackupStamp,
  );
  assertHomeBound(backupDir);
  await assertRealHomeBound(backupDir);
  await fs.mkdir(backupDir, { recursive: true });
  await fs.copyFile(legacyTopPath, path.join(backupDir, fileName));
  await fs.rm(legacyTopPath, { force: true });
  removedOwnedLegacyHookPaths.add(
    path.resolve(legacyTopPath).replace(/\\/g, "/"),
  );
  return true;
}

async function isOwnedRetiredMetaKimHook(filePath, fileName) {
  if (fileName !== "pre-git-push-confirm.mjs" || !(await pathExists(filePath))) {
    return false;
  }
  let source;
  try {
    source = await fs.readFile(filePath, "utf8");
  } catch {
    return false;
  }
  return [
    "PreToolUse hook: remind before git push",
    "readJsonFromStdin",
    "About to git push",
    "permissionDecision: \"allow\"",
  ].every((marker) => source.includes(marker));
}

function runtimeGlobalMetaKimHooksDir(runtimeId) {
  const home = runtimeHomes[runtimeId]?.dir;
  if (!home) {
    throw new Error(`No resolved runtime home for ${runtimeId}`);
  }
  return path.join(home, "hooks", "meta-kim");
}

// Cursor assigns its global `hooks` asset to sync-runtimes; Claude and Codex
// keep theirs here. Both scripts lay down the same canonical bytes, so the split
// only decides who claims the paths in the install manifest — and a path claimed
// twice leaves uninstall and drift repair reading whichever record they hit
// first. Yield the record when the profile names another owner.
function ownsGlobalHookPackageRecords(runtimeId) {
  const profile = runtimeProfiles[runtimeId];
  if (!profile) {
    throw new Error(`No resolved runtime profile for ${runtimeId}`);
  }
  return globalProjectionIsOwnedBy(
    profile,
    "hooks",
    GLOBAL_PROJECTION_OWNER_SYNC_GLOBAL,
  );
}

function globalMetaKimHooksDir() {
  return runtimeGlobalMetaKimHooksDir("claude");
}

function codexGlobalMetaKimHooksDir() {
  return runtimeGlobalMetaKimHooksDir("codex");
}

function cursorGlobalMetaKimHooksDir() {
  return runtimeGlobalMetaKimHooksDir("cursor");
}

async function copyCanonicalHooksToGlobal() {
  const dest = globalMetaKimHooksDir();
  assertHomeBound(dest);
  await assertRealHomeBound(dest);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await backupExistingPath(dest, {
    family: "hook-package",
    label: "Claude Code global hook package",
  });
  await fs.rm(dest, { recursive: true, force: true });
  await fs.mkdir(dest, { recursive: true });
  for (const fileName of GLOBAL_HOOK_PACKAGE_FILES) {
    const sourcePath = await canonicalHookSourcePath(fileName, "claude");
    if (!sourcePath) {
      throw new Error(`Missing canonical Hook source for claude:${fileName}`);
    }
    const destPath = path.join(dest, fileName);
    await assertRealHomeBound(destPath);
    await fs.copyFile(sourcePath, destPath);
    const removed = await backupAndRemoveLegacyRootHook(
      path.dirname(dest),
      fileName,
      { canonicalSourcePath: sourcePath },
    );
    const legacyPath = path.join(path.dirname(dest), fileName);
    if (!removed && (await pathExists(legacyPath))) {
      console.warn(`Preserved unowned same-name Hook: ${legacyPath}`);
    }
  }

  // Cleanup hooks removed from canonical but still present in older installs.
  for (const retired of RETIRED_HOOK_FILES) {
    const retiredPath = path.join(dest, retired);
    assertHomeBound(retiredPath);
    if (await pathExists(retiredPath)) {
      await fs.rm(retiredPath, { force: true });
    }
  }
  // Also cleanup top-level global hooks dir (pre-meta-kim-subdir layout)
  const topHooksDir = path.dirname(dest);
  for (const retired of RETIRED_HOOK_FILES) {
    const topPath = path.join(topHooksDir, retired);
    assertHomeBound(topPath);
    await assertRealHomeBound(topPath);
    if (await isOwnedRetiredMetaKimHook(topPath, retired)) {
      await backupAndRemoveLegacyRootHook(topHooksDir, retired, {
        retired: true,
      });
    } else if (await pathExists(topPath)) {
      console.warn(
        `Preserved unowned same-name Hook during retired cleanup: ${topPath}`,
      );
    }
  }

  recordSafe((rec) =>
    rec.recordDir(dest, {
      source: "sync-global-meta-theory",
      purpose: "claude-global-hooks-dir",
      category: CATEGORIES.B,
    }),
  );
  try {
    const entries = await fs.readdir(dest, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      recordSafe((rec) =>
        rec.recordFile(path.join(dest, entry.name), {
          source: "sync-global-meta-theory",
          purpose: "claude-global-hook",
          category: CATEGORIES.B,
        }),
      );
    }
  } catch {
    /* directory iteration best-effort */
  }
}

// Claude keeps its own copier above because it must also migrate the
// pre-meta-kim-subdir layout that older installs left in the hooks root. Codex
// and Cursor both post-date that layout, so they share one body rather than
// carrying a second and third copy of it.
async function copyCanonicalHooksToRuntimeGlobal(runtimeId, label) {
  const dest = runtimeGlobalMetaKimHooksDir(runtimeId);
  assertHomeBound(dest);
  await assertRealHomeBound(dest);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await backupExistingPath(dest, {
    family: "hook-package",
    label: `${label} global hook package`,
  });
  await fs.rm(dest, { recursive: true, force: true });
  await fs.mkdir(dest, { recursive: true });
  for (const fileName of GLOBAL_HOOK_PACKAGE_FILES) {
    const sourcePath = await canonicalHookSourcePath(fileName, runtimeId);
    if (!sourcePath) {
      throw new Error(`Missing canonical Hook source for ${runtimeId}:${fileName}`);
    }
    const destPath = path.join(dest, fileName);
    await assertRealHomeBound(destPath);
    await fs.copyFile(sourcePath, destPath);
  }

  for (const retired of RETIRED_HOOK_FILES) {
    const retiredPath = path.join(dest, retired);
    assertHomeBound(retiredPath);
    if (await pathExists(retiredPath)) {
      await fs.rm(retiredPath, { force: true });
    }
  }

  if (!ownsGlobalHookPackageRecords(runtimeId)) {
    return;
  }

  recordSafe((rec) =>
    rec.recordDir(dest, {
      source: "sync-global-meta-theory",
      purpose: `${runtimeId}-global-hooks-dir`,
      category: CATEGORIES.B,
    }),
  );
  try {
    const entries = await fs.readdir(dest, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      recordSafe((rec) =>
        rec.recordFile(path.join(dest, entry.name), {
          source: "sync-global-meta-theory",
          purpose: `${runtimeId}-global-hook`,
          category: CATEGORIES.B,
        }),
      );
    }
  } catch {
    /* directory iteration best-effort */
  }
}

async function copyCanonicalHooksToCodexGlobal() {
  await copyCanonicalHooksToRuntimeGlobal("codex", "Codex");
}

async function copyCanonicalHooksToCursorGlobal() {
  await copyCanonicalHooksToRuntimeGlobal("cursor", "Cursor");
}

async function syncClaudeGlobalSettingsHooks() {
  const absHooks = globalMetaKimHooksDir();
  const settingsPath = path.join(runtimeHomes.claude.dir, "settings.json");
  assertHomeBound(settingsPath);
  await assertRealHomeBound(settingsPath);

  const template = buildMetaKimHooksTemplate(absHooks, repoRoot, {
    hookPromptCommand: await claudeGlobalHookPromptCommand(),
  });
  const recordSettingsMerge = () => {
    recordSafe((rec) => {
      const managedCommands = [];
      for (const blocks of Object.values(template)) {
        for (const block of blocks ?? []) {
          for (const h of block.hooks ?? []) {
            if (h?.command) managedCommands.push(h.command);
          }
        }
      }
      rec.recordSettingsMerge(settingsPath, managedCommands, {
        source: "sync-global-meta-theory",
        purpose: "claude-global-settings-merge",
        category: CATEGORIES.C,
        managedHookFragments: flattenHookFragments(template),
      });
    });
  };

  let base = {};
  if (await pathExists(settingsPath)) {
    const raw = await fs.readFile(settingsPath, "utf8");
    try {
      base = JSON.parse(raw);
    } catch {
      throw new Error(
        `Invalid JSON in ${settingsPath}; fix or move aside before sync.`,
      );
    }
  }

  if (base.disableAllHooks === true) {
    console.warn(
      "Warning: ~/.claude/settings.json has disableAllHooks=true — Meta_Kim hook entries were merged but will not run until disabled.",
    );
  }

  const merged = mergeGlobalMetaKimHooksIntoSettings(base, template, {
    isManagedHookCommand: isOwnedGlobalMetaKimHookCommand,
  });
  const out = `${JSON.stringify(merged, null, 2)}\n`;
  const prev = (await pathExists(settingsPath))
    ? await fs.readFile(settingsPath, "utf8")
    : null;

  if (prev === out) {
    console.log(
      `Claude Code settings hooks already up to date: ${settingsPath}`,
    );
    recordSettingsMerge();
    return;
  }

  if (prev !== null) {
    await backupExistingPath(settingsPath, {
      family: "settings",
      label: "Claude Code settings",
    });
  }

  await writeUtf8FileAtomic(settingsPath, out, "claude-settings");
  console.log(`Merged Meta_Kim hooks into ${settingsPath}`);
  recordSettingsMerge();
}

function codexGlobalHooksJsonPath() {
  return path.join(runtimeHomes.codex.dir, "hooks.json");
}

function codexGlobalHookPromptAdapterPath() {
  return path.join(runtimeHomes.codex.dir, "hooks", "hookprompt-adapter.mjs");
}

async function claudeGlobalHookPromptCommand() {
  const scriptPath = path.join(
    runtimeHomes.claude.dir,
    "hooks",
    "user-prompt-submit.js",
  );
  return (await pathExists(scriptPath)) ? hookCommandNode(scriptPath) : null;
}

async function ensureCodexGlobalHookPromptAdapter() {
  const adapterPath = codexGlobalHookPromptAdapterPath();
  assertHomeBound(adapterPath);
  await assertRealHomeBound(adapterPath);
  await fs.mkdir(path.dirname(adapterPath), { recursive: true });
  await fs.writeFile(adapterPath, buildHookPromptAdapterSource("codex"), "utf8");
  recordSafe((rec) =>
    rec.recordFile(adapterPath, {
      source: "sync-global-meta-theory",
      purpose: "codex-global-hookprompt-adapter",
      category: CATEGORIES.B,
    }),
  );
  return adapterPath;
}

function buildCodexGlobalHooksTemplate() {
  const absHooks = codexGlobalMetaKimHooksDir();
  return buildCodexHooksJson({
    graphifyHookPath: path.join(absHooks, "graphify-context.mjs"),
    memoryHookPath: path.join(absHooks, "meta-kim-memory-save.mjs"),
    spineHookPath: path.join(absHooks, "activate-meta-theory-spine.mjs"),
    packageRoot: repoRoot,
    enforceAgentDispatchHookPath: path.join(
      absHooks,
      "enforce-agent-dispatch.mjs",
    ),
    hookPromptAdapterPath: codexGlobalHookPromptAdapterPath(),
    planningContinuityHookPath: path.join(absHooks, "planning-continuity.mjs"),
    stopSpineCleanupHookPath: path.join(absHooks, "stop-spine-cleanup.mjs"),
  });
}

function cursorGlobalHooksJsonPath() {
  return path.join(runtimeHomes.cursor.dir, "hooks.json");
}

function cursorGlobalHookPromptAdapterPath() {
  return path.join(runtimeHomes.cursor.dir, "hooks", "hookprompt-adapter.mjs");
}

function isCursorGlobalHookCommand(command) {
  const script = hookCommandScriptPath(command);
  return Boolean(script && path.isAbsolute(script) && (
    packagePathKey(path.dirname(script)) === packagePathKey(cursorGlobalMetaKimHooksDir()) ||
    packagePathKey(script) === packagePathKey(cursorGlobalHookPromptAdapterPath())
  ));
}

async function ensureCursorGlobalHookPromptAdapter() {
  const adapterPath = cursorGlobalHookPromptAdapterPath();
  assertHomeBound(adapterPath);
  await assertRealHomeBound(adapterPath);
  await fs.mkdir(path.dirname(adapterPath), { recursive: true });
  await fs.writeFile(adapterPath, buildHookPromptAdapterSource("cursor"), "utf8");
  if (!ownsGlobalHookPackageRecords("cursor")) {
    return adapterPath;
  }
  recordSafe((rec) =>
    rec.recordFile(adapterPath, {
      source: "sync-global-meta-theory",
      purpose: "cursor-global-hookprompt-adapter",
      category: CATEGORIES.B,
    }),
  );
  return adapterPath;
}

function buildCursorGlobalHooksTemplate() {
  const absHooks = cursorGlobalMetaKimHooksDir();
  return buildCursorProjectHooksJson({
    graphifyHookPath: path.join(absHooks, "graphify-context.mjs"),
    memoryHookPath: path.join(absHooks, "meta-kim-memory-save.mjs"),
    spineHookPath: path.join(absHooks, "activate-meta-theory-spine.mjs"),
    packageRoot: repoRoot,
    enforceAgentDispatchHookPath: path.join(
      absHooks,
      "enforce-agent-dispatch.mjs",
    ),
    hookPromptAdapterPath: cursorGlobalHookPromptAdapterPath(),
    hooksDir: absHooks,
  });
}

// Codex hooks.json uses nested event blocks; Cursor hooks.json uses native flat
// command blocks. Both shapes are accepted here, with ownership keyed on the
// command so a runtime-specific representation is never rewritten.
function stripGlobalMetaKimHooksFromRuntimeHooksConfig(config, isOwnedCommand) {
  const next = structuredClone(config && typeof config === "object" ? config : {});
  const hooks = {};
  for (const [event, blocks] of Object.entries(next.hooks ?? {})) {
    if (!Array.isArray(blocks)) {
      hooks[event] = blocks;
      continue;
    }
    const keptBlocks = [];
    for (const block of blocks) {
      const blockHooks = Array.isArray(block?.hooks)
        ? block.hooks.filter(
            (hook) =>
              !isOwnedCommand(hook?.command ?? ""),
          )
        : [];
      if (Array.isArray(block?.hooks)) {
        if (blockHooks.length > 0 || block.hooks.length === 0) {
          keptBlocks.push({ ...block, hooks: blockHooks });
        }
        continue;
      }
      if (
        !isOwnedCommand(block?.command ?? "")
      ) {
        keptBlocks.push(block);
      }
    }
    if (keptBlocks.length > 0 || blocks.length === 0) {
      hooks[event] = keptBlocks;
    }
  }
  next.hooks = hooks;
  return next;
}

function mergeRuntimeGlobalHooksIntoConfig(config, template, isOwnedCommand) {
  const next = stripGlobalMetaKimHooksFromRuntimeHooksConfig(config, isOwnedCommand);
  next.hooks ??= {};
  for (const [event, additionBlocks] of Object.entries(template.hooks ?? {})) {
    const existingBlocks = Object.hasOwn(next.hooks, event) ? next.hooks[event] : [];
    if (!Array.isArray(existingBlocks)) throw new Error(`Expected an array for hooks.${event}`);
    next.hooks[event] = mergeHookMatcherBlocks(
      existingBlocks,
      Array.isArray(additionBlocks) ? additionBlocks : [additionBlocks],
    );
  }
  return next;
}

function parseRuntimeHooksConfig(raw, configPath) {
  let config;
  try {
    config = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in ${configPath}; fix or move aside before sync.`);
  }
  if (!config || typeof config !== "object" || Array.isArray(config) ||
      (Object.hasOwn(config, "hooks") &&
       (!config.hooks || typeof config.hooks !== "object" || Array.isArray(config.hooks)))) {
    throw new Error(`Invalid hook configuration in ${configPath}; expected a JSON object.`);
  }
  return config;
}

async function syncRuntimeGlobalHooksJson({
  runtimeId,
  label,
  hooksJsonPath,
  template,
  isOwnedCommand = isOwnedGlobalMetaKimHookCommand,
}) {
  assertHomeBound(hooksJsonPath);
  await assertRealHomeBound(hooksJsonPath);
  const snapshot = await captureExactFileSnapshot(hooksJsonPath);
  const previous = snapshot.bytes?.toString("utf8") ?? null;
  const base = previous !== null
    ? parseRuntimeHooksConfig(previous, hooksJsonPath)
    : runtimeId === "cursor" ? { version: template.version } : {};
  const merged = mergeRuntimeGlobalHooksIntoConfig(base, template, isOwnedCommand);
  const out = `${JSON.stringify(merged, null, 2)}\n`;

  const managedCommands = flattenHookCommands(template.hooks);
  const recordHooksJsonMerge = () => {
    recordSafe((rec) => {
      if (runtimeId === "cursor") {
        const legacyFile = rec.snapshot().entries.find((entry) =>
          packagePathKey(entry.path) === packagePathKey(hooksJsonPath) && entry.kind === "file" &&
          entry.source === "sync-runtimes" && entry.purpose === "cursor-global-hooksFile"
        );
        if (legacyFile) rec.forget(legacyFile.path, legacyFile.purpose);
      }
      rec.recordSettingsMerge(hooksJsonPath, managedCommands, {
        source: "sync-global-meta-theory",
        purpose: `${runtimeId}-global-hooks-json-merge`,
        category: CATEGORIES.C,
        managedHookFragments: flattenHookFragments(template.hooks),
      });
    });
  };

  if (previous === out) {
    console.log(`${label} hooks.json already up to date: ${hooksJsonPath}`);
    recordHooksJsonMerge();
    return;
  }

  if (snapshot.exists) {
    await backupExistingPath(hooksJsonPath, {
      family: "settings",
      label: `${label} hooks.json`,
    });
  }

  await promoteExactFileFromSnapshot(hooksJsonPath, snapshot, out, { failureId: `${runtimeId}-hooks` });
  console.log(`Merged Meta_Kim hooks into ${hooksJsonPath}`);
  recordHooksJsonMerge();
}

async function syncCodexGlobalHooksJson() {
  await syncRuntimeGlobalHooksJson({
    runtimeId: "codex",
    label: "Codex",
    hooksJsonPath: codexGlobalHooksJsonPath(),
    template: buildCodexGlobalHooksTemplate(),
  });
}

async function syncCursorGlobalHooksJson() {
  await syncRuntimeGlobalHooksJson({
    runtimeId: "cursor",
    label: "Cursor",
    hooksJsonPath: cursorGlobalHooksJsonPath(),
    template: buildCursorGlobalHooksTemplate(),
    isOwnedCommand: isCursorGlobalHookCommand,
  });
}

// sync-runtimes projects the Cursor hook scripts. It delegates registration to
// the same writer as a normal global sync, with no unrelated global assets.
async function runCursorHooksConfigOnly() {
  if (selectedTargetIds.length !== 1 || selectedTargetIds[0] !== "cursor") {
    throw new Error("--cursor-hooks-config-only requires --targets cursor");
  }
  if (checkOnly) {
    if (!(await checkCursorGlobalHooksJson())) process.exitCode = 2;
    return;
  }
  const packageVersion = JSON.parse(await fs.readFile(path.join(repoRoot, "package.json"), "utf8")).version;
  manifestRecorder = openRecorder({ scope: "global", metaKimVersion: packageVersion });
  await syncCursorGlobalHooksJson();
  const result = await manifestRecorder.flush();
  if (!result.ok || manifestRecordFailures.length > 0) {
    const reasons = [...manifestRecordFailures, result.error].filter(Boolean).join("; ");
    throw globalManifestPartialFailure(reasons);
  }
}

async function readClaudeGlobalSettings(settingsPath) {
  if (!(await pathExists(settingsPath))) {
    return {};
  }
  const raw = await fs.readFile(settingsPath, "utf8");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(
      `Invalid JSON in ${settingsPath}; fix or move aside before sync.`,
    );
  }
}

function flattenHookCommands(hooks = {}) {
  const commands = [];
  for (const blocks of Object.values(hooks ?? {})) {
    for (const block of blocks ?? []) {
      if (block?.command) {
        commands.push(block.command);
      }
      for (const hook of block?.hooks ?? []) {
        if (hook?.command) {
          commands.push(hook.command);
        }
      }
    }
  }
  return commands;
}

function flattenHookFragments(hooks = {}) {
  const fragments = [];
  for (const [event, blocks] of Object.entries(hooks ?? {})) {
    for (const block of blocks ?? []) {
      if (block && typeof block === "object" && !Array.isArray(block)) {
        if (block.command) {
          fragments.push({
            event,
            matcher: block.matcher ?? null,
            hook: structuredClone(block),
          });
        }
      }
      for (const hook of block?.hooks ?? []) {
        if (hook && typeof hook === "object" && !Array.isArray(hook)) {
          fragments.push({
            event,
            matcher: block?.matcher ?? null,
            hook: structuredClone(hook),
          });
        }
      }
    }
  }
  return fragments;
}

async function checkClaudeGlobalSettingsHooks() {
  const settingsPath = path.join(runtimeHomes.claude.dir, "settings.json");
  const absHooks = globalMetaKimHooksDir();
  const template = buildMetaKimHooksTemplate(absHooks, repoRoot, {
    hookPromptCommand: await claudeGlobalHookPromptCommand(),
  });
  const settings = await readClaudeGlobalSettings(settingsPath);
  const expected = mergeGlobalMetaKimHooksIntoSettings(settings, template, {
    isManagedHookCommand: isOwnedGlobalMetaKimHookCommand,
  });

  let inSync = isDeepStrictEqual(settings.hooks ?? {}, expected.hooks ?? {});
  const missingCommands = [];

  for (const command of flattenHookCommands(settings.hooks)) {
    if (!isGlobalMetaKimManagedHookCommand(command)) {
      continue;
    }
    const scriptPath = hookCommandScriptPath(command);
    if (!scriptPath || !(await pathExists(scriptPath))) {
      missingCommands.push(command);
    }
  }

  if (missingCommands.length > 0) {
    inSync = false;
  }

  console.log(
    `${inSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}Claude Code global settings hooks: ${settingsPath}${C.reset}`,
  );
  for (const drift of describeGlobalHookDrift(settings.hooks, expected.hooks, Object.keys(template.hooks ?? {}))) {
    console.log(`  Claude Code configured vs expected: ${drift}`);
  }
  if (!inSync && missingCommands.length > 0) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}Missing registered Meta_Kim hook scripts: ${missingCommands.length}${C.reset}`,
    );
  }
  return inSync;
}

async function checkRuntimeGlobalHooksJson({
  label, hooksJsonPath, template, isOwnedCommand = isOwnedGlobalMetaKimHookCommand,
}) {
  const json = await fs.readFile(hooksJsonPath, "utf8").catch((error) => {
    if (error.code === "ENOENT") return "{}";
    throw error;
  });
  const config = parseRuntimeHooksConfig(json, hooksJsonPath);
  const expected = mergeRuntimeGlobalHooksIntoConfig(config, template, isOwnedCommand);

  // Object insertion order is not semantic JSON state; array order is. Node's
  // deep strict comparison preserves that boundary without stringifying keys.
  let inSync = isDeepStrictEqual(config.hooks ?? {}, expected.hooks ?? {});
  const missingCommands = [];

  for (const command of flattenHookCommands(config.hooks)) {
    if (!isOwnedCommand(command)) {
      continue;
    }
    const scriptPath = hookCommandScriptPath(command);
    if (!scriptPath || !(await pathExists(scriptPath))) {
      missingCommands.push(command);
    }
  }

  if (missingCommands.length > 0) {
    inSync = false;
  }

  console.log(
    `${inSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}${label} global hooks.json: ${hooksJsonPath}${C.reset}`,
  );
  const drift = describeGlobalHookDrift(config.hooks, expected.hooks, Object.keys(template.hooks ?? {}));
  for (const line of drift) console.log(`  ${label} configured vs expected: ${line}`);
  if (label === "Codex" && drift.length) console.log("  Codex runtime hook trust is a separate host state; verify it in Codex.");
  if (!inSync && missingCommands.length > 0) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}Missing registered Meta_Kim ${label} hook scripts: ${missingCommands.length}${C.reset}`,
    );
  }
  return inSync;
}

async function checkCodexGlobalHooksJson() {
  return checkRuntimeGlobalHooksJson({
    label: "Codex",
    hooksJsonPath: codexGlobalHooksJsonPath(),
    template: buildCodexGlobalHooksTemplate(),
  });
}

async function checkCursorGlobalHooksJson() {
  return checkRuntimeGlobalHooksJson({
    label: "Cursor",
    hooksJsonPath: cursorGlobalHooksJsonPath(),
    template: buildCursorGlobalHooksTemplate(),
    isOwnedCommand: isCursorGlobalHookCommand,
  });
}

function isOwnedGlobalMetaKimHookCommand(command) {
  if (isGlobalMetaKimManagedHookCommand(command)) return true;
  const normalized = String(command ?? "").replace(/\\\\/g, "\\").replace(/\\/g, "/");
  return [...removedOwnedLegacyHookPaths].some((ownedPath) =>
    normalized.includes(ownedPath),
  );
}

function checkSelectedRuntimeLaunchInventories() {
  const descriptorTargets = [
    selectedTargetIds.includes("claude")
      ? {
          label: "Claude Code",
          runtime: "claude_code",
          root: path.dirname(runtimeHomes.claude.dir),
        }
      : null,
    selectedTargetIds.includes("codex")
      ? {
          label: "Codex",
          runtime: "codex",
          root: path.dirname(runtimeHomes.codex.dir),
        }
      : null,
  ].filter(Boolean);
  if (descriptorTargets.length === 0) return true;

  const groupsByRoot = new Map();
  for (const target of descriptorTargets) {
    const rootKey = path.resolve(target.root);
    const group = groupsByRoot.get(rootKey) ?? [];
    group.push(target);
    groupsByRoot.set(rootKey, group);
  }

  let allReady = true;
  for (const [root, group] of groupsByRoot) {
    let groupReady = false;
    try {
      const inventory = readSetupRuntimeLaunchInventory({
        root,
        profile: process.env.META_KIM_PROFILE || "default",
        runtimes: group.map((entry) => entry.runtime),
      });
      groupReady = inventory.executionAuthority === false &&
        group.every(
          (entry) => inventory.bindings[entry.runtime]?.executionAuthority === false,
        );
    } catch (error) {
      console.error(`Runtime launch inventory readback failed: ${error.message}`);
    }
    const labels = group.map((entry) => entry.label).join(" + ");
    console.log(
      `${groupReady ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}${labels} setup launch descriptor (read-only, no runtime start)${C.reset}`,
    );
    if (!groupReady) allReady = false;
  }
  return allReady;
}

async function syncNativeGlobalConfiguration(runtimeId, inspectOnly) {
  await assertGeminiSharedSkillPrecedence(runtimeId);
  const projection = resolveRuntimeProjection(runtimeId, "global");
  const purpose = `${runtimeId}-global-settings-merge`;
  const previousJournal = globalManifestSnapshot?.entries?.find((entry) =>
    entry.path === projection.settingsFile && entry.purpose === purpose && entry.kind === "json-fragment-merge")?.jsonMutationJournal ?? [];
  const original = await captureExactFileSnapshot(projection.settingsFile);
  const base = original.exists ? JSON.parse(original.bytes.toString("utf8")) : {};
  const adapterPath = path.join(projection.hooksDir, "native-runtime-adapter.mjs");
  const source = await fs.readFile(path.join(canonicalRuntimeAssetsDir, "shared", "hooks", "native-runtime-adapter.mjs"), "utf8");
  const hooksInstalled = previousJournal.some((entry) => entry.path?.[0] === "hooks");
  const mcpInstalled = previousJournal.some((entry) => ["mcp", "mcpServers"].includes(entry.path?.[0]));
  let compatibleMcpServers = {};
  if (runtimeId === "zcode") {
    const compatiblePath = path.join(path.dirname(runtimeHomes.zcode.dir), ".agents", "mcp.json");
    const compatibleRaw = await fs.readFile(compatiblePath, "utf8").catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (compatibleRaw) compatibleMcpServers = JSON.parse(compatibleRaw).mcpServers ?? {};
  }
  const usesHooks = withGlobalHooks || hooksInstalled;
  const plan = planNativeRuntimeSettings(base, {
    runtimeId, scope: "global", packageRoot: repoRoot, adapterPath, previousJournal,
    compatibleMcpServers, withHooks: usesHooks, withMcp: !skipDurableMcp || mcpInstalled,
  });
  const currentAdapter = await fs.readFile(adapterPath, "utf8").catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (inspectOnly) {
    const inSync = !plan.changed && (!usesHooks || currentAdapter === source);
    console.log(`${inSync ? "✓" : "⊘"} ${runtimeId} native settings${usesHooks ? " and hooks" : ""}: ${projection.settingsFile}`);
    return inSync;
  }
  if (usesHooks) {
    assertHomeBound(adapterPath);
    await assertRealHomeBound(adapterPath);
    if (currentAdapter !== null && currentAdapter !== source) {
      const entry = globalManifestSnapshot?.entries?.find((item) =>
        item.path === adapterPath && item.purpose === `${runtimeId}-global-hook` && item.kind === "file");
      if (!entry || entry.sha256 !== sha256Text(currentAdapter) || entry.size !== Buffer.byteLength(currentAdapter)) {
        throw new Error(`Refusing to overwrite an unowned native hook: ${adapterPath}`);
      }
    }
    await writeUtf8FileIfChanged(adapterPath, source);
    recordSafe((rec) => rec.recordFile(adapterPath, { source: "sync-global-meta-theory", purpose: `${runtimeId}-global-hook`, category: CATEGORIES.B, runtimeTarget: runtimeId }));
    recordSafe((rec) => rec.recordDir(projection.hooksDir, { source: "sync-global-meta-theory", purpose: `${runtimeId}-global-hooks-dir`, category: CATEGORIES.B }));
  }
  if (plan.changed) {
    if (original.exists) await backupExistingPath(projection.settingsFile, { family: "settings", label: `${runtimeId} native settings`, backupRoot: path.join(runtimeHomes[runtimeId].dir, ".meta-kim", "backups") });
    nativeConfigurationTransactions.push(await promoteExactFileFromSnapshot(projection.settingsFile, original, `${JSON.stringify(plan.config, null, 2)}\n`));
  }
  recordSafe((rec) => rec.recordJsonFragmentMerge(projection.settingsFile, plan.mutations, {
    source: "sync-global-meta-theory", purpose, category: CATEGORIES.C, runtimeTarget: runtimeId,
  }));
  console.log(`✓ ${runtimeId} native projection configured; live verification remains unverified.`);
  return true;
}

async function runCheck() {
  await assertCanonicalSkillFrontmatter();
  let failed = false;
  const agentPlan = await buildGlobalAgentPlan();
  const skipClaudeDurableMcp = skipDurableMcp && selectedTargetIds.includes("claude");
  const mcpPlan = skipClaudeDurableMcp ? null : await buildClaudeUserMcpPlan();

  if (agentPlan.collisions.length > 0) failed = true;
  if (!(await checkGlobalAgents(agentPlan))) failed = true;
  for (const runtimeId of selectedTargetIds.filter((id) => NATIVE_PROJECTION_RUNTIME_IDS.includes(id))) {
    if (!(await syncNativeGlobalConfiguration(runtimeId, true))) failed = true;
  }
  if (mcpPlan) {
    let durableReady = false;
    try {
      await verifyDurableMcpLayout(mcpPlan.layout, mcpPlan.identity);
      durableReady = true;
    } catch {
      durableReady = false;
    }
    const mcpInSync = durableReady && mcpPlan.collisions.length === 0 &&
      isDeepStrictEqual(mcpPlan.base, mcpPlan.config);
    console.log(`${mcpInSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}Claude user MCP: ${mcpPlan.configPath}${C.reset}`);
    if (!mcpInSync) failed = true;
  } else if (skipClaudeDurableMcp) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}Claude durable MCP runtime and user MCP config not checked; skipped because explicitly requested with --skip-durable-mcp.${C.reset}`,
    );
  }

  for (const target of activeTargets) {
    const sourceFingerprint = await fingerprintSourceForTarget(
      target.targetId,
    );
    const targetFingerprint = await fingerprintDir(target.dir);
    const inSync =
      targetFingerprint !== null &&
      sourceFingerprint !== null &&
      targetFingerprint.hash === sourceFingerprint.hash &&
      targetFingerprint.fileCount === sourceFingerprint.fileCount;
    console.log(
      `${inSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}${target.label}: ${target.dir}${C.reset}`,
    );
    if (!inSync) {
      failed = true;
    }
  }

  for (const target of cleanupTargets) {
    const exists = await pathExists(target.dir);
    console.log(
      `${exists ? `${C.yellow}⊘${C.reset}` : `${C.green}✓${C.reset}`} ${C.dim}${target.label}: ${target.dir}${C.reset}`,
    );
    if (exists) {
      failed = true;
    }
  }

  for (const target of staleSkillCleanupTargets) {
    const exists = await pathExists(target.dir);
    const isStale = exists && (await isStaleMetaKimSkillAlias(target));
    console.log(
      `${isStale ? `${C.yellow}⊘${C.reset}` : `${C.green}✓${C.reset}`} ${C.dim}${target.label}: ${target.dir}${C.reset}`,
    );
    if (isStale) {
      failed = true;
    }
  }

  if (selectedTargetIds.includes("claude") && withGlobalHooks) {
    const repoHooksFp = await fingerprintGlobalHookSources("claude");
    const globalHooksPath = globalMetaKimHooksDir();
    const globalHooksFp = await fingerprintInstalledGlobalHooks(globalHooksPath);
    const hooksInSync =
      repoHooksFp !== null &&
      globalHooksFp !== null &&
      repoHooksFp.hash === globalHooksFp.hash &&
      repoHooksFp.fileCount === globalHooksFp.fileCount;
    console.log(
      `${hooksInSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}Claude Code global hooks (meta-kim): ${globalHooksPath}${C.reset}`,
    );
    if (!hooksInSync) {
      reportGlobalHookDifferences(repoHooksFp, globalHooksFp);
      failed = true;
    }
    const settingsHooksInSync = await checkClaudeGlobalSettingsHooks();
    if (!settingsHooksInSync) {
      failed = true;
    }
  } else if (selectedTargetIds.includes("claude")) {
    if (!(await auditInstalledGlobalHookPackage("claude", "Claude Code", globalMetaKimHooksDir()))) {
      failed = true;
    }
  }

  if (selectedTargetIds.includes("codex") && withGlobalHooks) {
    const repoHooksFp = await fingerprintGlobalHookSources("codex");
    const codexHooksPath = codexGlobalMetaKimHooksDir();
    const codexHooksFp = await fingerprintInstalledGlobalHooks(codexHooksPath);
    const hooksInSync =
      repoHooksFp !== null &&
      codexHooksFp !== null &&
      repoHooksFp.hash === codexHooksFp.hash &&
      repoHooksFp.fileCount === codexHooksFp.fileCount;
    console.log(
      `${hooksInSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}Codex global hooks (meta-kim): ${codexHooksPath}${C.reset}`,
    );
    if (!hooksInSync) {
      reportGlobalHookDifferences(repoHooksFp, codexHooksFp);
      failed = true;
    }
    const hooksJsonInSync = await checkCodexGlobalHooksJson();
    if (!hooksJsonInSync) {
      failed = true;
    }
  } else if (selectedTargetIds.includes("codex")) {
    if (!(await auditInstalledGlobalHookPackage("codex", "Codex", codexGlobalMetaKimHooksDir()))) {
      failed = true;
    }
  }

  if (selectedTargetIds.includes("cursor") && withGlobalHooks) {
    const repoHooksFp = await fingerprintGlobalHookSources("cursor");
    const cursorHooksPath = cursorGlobalMetaKimHooksDir();
    const cursorHooksFp = await fingerprintInstalledGlobalHooks(cursorHooksPath);
    const hooksInSync =
      repoHooksFp !== null &&
      cursorHooksFp !== null &&
      repoHooksFp.hash === cursorHooksFp.hash &&
      repoHooksFp.fileCount === cursorHooksFp.fileCount;
    console.log(
      `${hooksInSync ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}Cursor global hooks (meta-kim): ${cursorHooksPath}${C.reset}`,
    );
    if (!hooksInSync) {
      reportGlobalHookDifferences(repoHooksFp, cursorHooksFp);
      failed = true;
    }
    const hooksJsonInSync = await checkCursorGlobalHooksJson();
    if (!hooksJsonInSync) {
      failed = true;
    }
  } else if (selectedTargetIds.includes("cursor")) {
    if (!(await auditInstalledGlobalHookPackage("cursor", "Cursor", cursorGlobalMetaKimHooksDir()))) {
      failed = true;
    }
  }

  if (selectedTargetIds.includes("claude")) {
    const commandResults = await checkRuntimeCommands("claude", claudeCommandsSourceDir);
    if (!commandResults.inSync) failed = true;
  }

  if (selectedTargetIds.includes("codex")) {
    const commandResults = await checkRuntimeCommands("codex", codexCommandsSourceDir);
    if (!commandResults.inSync) failed = true;

    const configPath = path.join(runtimeHomes.codex.dir, "config.toml");
    const configRaw = (await pathExists(configPath))
      ? await fs.readFile(configPath, "utf8")
      : "";
    let featureConfigured = false;
    let featureEnabled = false;
    try {
      assertCodexConfigTomlMergeable(configRaw);
      featureConfigured = hasCodexRequestUserInputConfiguration(configRaw);
      featureEnabled = hasCodexRequestUserInputFeature(configRaw);
    } catch (error) {
      console.log(
        `${C.red}×${C.reset} ${C.dim}Codex config.toml is invalid: ${configPath}${C.reset}`,
      );
      console.error(error.message);
      failed = true;
    }
    console.log(
      `${featureConfigured ? `${C.green}✓${C.reset}` : `${C.yellow}⊘${C.reset}`} ${C.dim}Codex ${CODEX_REQUEST_USER_INPUT_FEATURE}: ${configPath} (${featureEnabled ? "enabled" : featureConfigured ? "explicitly disabled" : "not configured"})${C.reset}`,
    );
    if (!featureConfigured) {
      failed = true;
    }
  }

  if (!checkSelectedRuntimeLaunchInventories()) failed = true;

  process.exitCode = failed ? 1 : 0;
}

async function restoreFileSnapshot(filePath, raw) {
  if (raw === null) {
    await fs.rm(filePath, { force: true });
    return;
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, raw, "utf8");
}

async function readFileSnapshot(filePath) {
  return fs.readFile(filePath, "utf8").catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
}

async function restoreCodexConfigTransaction(transaction) {
  if (!transaction?.changed) return;
  const current = await captureExactFileSnapshot(transaction.targetPath);
  if (!exactFileSnapshotMatches(current, transaction.promoted)) {
    throw new Error("rollback_incomplete: Codex config changed concurrently");
  }

  if (transaction.original.exists) {
    await promoteExactFileFromSnapshot(
      transaction.targetPath,
      transaction.promoted,
      transaction.original.bytes,
      { replacementMode: transaction.original.stat.mode },
    );
    return;
  }

  const quarantinePath = path.join(
    path.dirname(transaction.targetPath),
    `.meta-kim-rollback-${path.basename(transaction.targetPath)}-${process.pid}-${randomUUID()}`,
  );
  assertHomeBound(quarantinePath);
  await assertRealHomeBound(quarantinePath);
  await fs.rename(transaction.targetPath, quarantinePath);
  await fsyncDirectoryBestEffort(path.dirname(transaction.targetPath));
  const quarantined = await captureExactFileSnapshot(quarantinePath);
  if (!exactFileSnapshotMatches(quarantined, transaction.promoted, {
    requireIdentity: false,
  })) {
    if (!(await pathExists(transaction.targetPath))) {
      await fs.rename(quarantinePath, transaction.targetPath);
    }
    throw new Error("rollback_incomplete: Codex config changed during removal");
  }
  await fs.rm(quarantinePath, { force: true });
  await fsyncDirectoryBestEffort(path.dirname(transaction.targetPath));
}

function directoryClosureMatches(actual, expected) {
  return Boolean(
    actual &&
    expected &&
    actual.sha256 === expected.sha256 &&
    actual.entryCount === expected.entryCount,
  );
}

async function injectConcurrentDurableMcpEdit(mcpPlan) {
  const mode = process.env.META_KIM_TEST_CONCURRENT_DURABLE_MCP_EDIT;
  if (!mcpPlan || !["config", "bundle", "both"].includes(mode)) return;
  if (["config", "both"].includes(mode) && await pathExists(mcpPlan.configPath)) {
    const current = JSON.parse(await fs.readFile(mcpPlan.configPath, "utf8"));
    current.userConcurrentEdit = { preserve: true };
    await fs.writeFile(mcpPlan.configPath, `${JSON.stringify(current, null, 2)}\n`, "utf8");
  }
  if (["bundle", "both"].includes(mode) && await pathExists(mcpPlan.layout.bundleDir)) {
    await fs.writeFile(
      path.join(mcpPlan.layout.bundleDir, "user-concurrent-runtime-file.txt"),
      "preserve concurrent bundle edit\n",
      "utf8",
    );
  }
}

async function rollbackGlobalSyncTransaction(
  mcpPlan,
  bundleTransaction,
  codexConfigTransaction,
  recorder = manifestRecorder,
) {
  const rollbackErrors = [];
  if (codexConfigTransaction?.changed) {
    const currentConfig = await captureExactFileSnapshot(
      codexConfigTransaction.targetPath,
    );
    if (!exactFileSnapshotMatches(currentConfig, codexConfigTransaction.promoted)) {
      rollbackErrors.push("rollback_incomplete: Codex config changed concurrently");
    }
  }
  if (mcpPlan?.configTransaction?.changed) {
    const currentConfig = await readFileSnapshot(mcpPlan.configPath);
    if (currentConfig !== mcpPlan.configTransaction.promotedRaw) {
      rollbackErrors.push("rollback_incomplete: Claude MCP config changed concurrently");
    }
  }
  if (bundleTransaction?.installed && mcpPlan?.layout) {
    const currentClosure = directoryClosureSync(mcpPlan.layout.bundleDir);
    if (!directoryClosureMatches(currentClosure, bundleTransaction.promotedClosure)) {
      rollbackErrors.push("rollback_incomplete: durable MCP bundle changed concurrently");
    }
  }
  // Treat bundle, registration, and ledger as one rollback unit. If any CAS
  // precondition fails, preserve every current artifact rather than creating a
  // mixed old/new runtime state or overwriting user edits.
  if (rollbackErrors.length > 0) {
    throw new Error(`Global sync rollback incomplete: ${rollbackErrors.join("; ")}`);
  }

  if (mcpPlan?.configTransaction?.changed) {
    try {
      await restoreFileSnapshot(mcpPlan.configPath, mcpPlan.configTransaction.raw);
    } catch (error) {
      rollbackErrors.push(`Claude MCP config: ${error?.message ?? error}`);
    }
  }
  if (bundleTransaction?.installed && mcpPlan?.layout) {
    try {
      await fs.rm(mcpPlan.layout.bundleDir, { recursive: true, force: true });
      if (bundleTransaction.displacedPath && await pathExists(bundleTransaction.displacedPath)) {
        await fs.mkdir(path.dirname(mcpPlan.layout.bundleDir), { recursive: true });
        await renameDirectoryWithRetry(bundleTransaction.displacedPath, mcpPlan.layout.bundleDir);
      }
    } catch (error) {
      rollbackErrors.push(`durable MCP bundle: ${error?.message ?? error}`);
    }
  }
  if (codexConfigTransaction?.changed) {
    try {
      await restoreCodexConfigTransaction(codexConfigTransaction);
    } catch (error) {
      rollbackErrors.push(`Codex config: ${error?.message ?? error}`);
    }
  }
  if (recorder) {
    const result = await recorder.rollback();
    if (!result.ok) {
      rollbackErrors.push(`install manifest: ${result.error ?? "rollback failed"}`);
    }
  }
  if (rollbackErrors.length > 0) {
    throw new Error(`Global sync rollback incomplete: ${rollbackErrors.join("; ")}`);
  }
}

// Every update materializes the durable Claude MCP bundle under a new version
// directory, so a server that is still running keeps its files. This step
// bounds that growth: after a committed sync it retires superseded bundles that
// still hold exactly the bytes this installer recorded and that the Claude MCP
// configuration does not mention. The current version and the most recently
// installed earlier version always stay.
const RETAINED_SUPERSEDED_DURABLE_MCP_BUNDLES = 1;
const DURABLE_MCP_BUNDLE_PURPOSE = "claude-global-mcp-runtime-bundle";

function jsonMentionsPathWithin(value, directoryPath) {
  if (typeof value === "string") {
    const portable = (text) => {
      const forward = text.replaceAll("\\", "/");
      return process.platform === "win32" ? forward.toLowerCase() : forward;
    };
    const needle = portable(path.resolve(directoryPath));
    const haystack = portable(value);
    return haystack === needle || haystack.includes(`${needle}/`);
  }
  if (Array.isArray(value)) {
    return value.some((item) => jsonMentionsPathWithin(item, directoryPath));
  }
  if (value && typeof value === "object") {
    return Object.values(value).some((item) => jsonMentionsPathWithin(item, directoryPath));
  }
  return false;
}

function durableMcpBundleMatchesRecord(directoryPath, entry) {
  const closure = directoryClosureSync(directoryPath);
  return Boolean(closure) &&
    closure.sha256 === entry.directoryClosureSha256 &&
    closure.entryCount === entry.directoryClosureEntryCount;
}

// Only the HOME named by the store-level owner record may retire a bundle.
// A missing, unreadable or foreign record means another HOME may have
// installed the directory and may still launch it, so the bundle stays.
async function durableMcpBundleOwnerBlocker(entry, runtimeRoot) {
  const recordPath = durableMcpBundleOwnerRecordPath(runtimeRoot, entry.path);
  let raw;
  try {
    raw = await fs.readFile(recordPath, "utf8");
  } catch (error) {
    return error?.code === "ENOENT"
      ? "no owner record in the runtime store shows that this HOME installed it"
      : "its owner record in the runtime store could not be read";
  }
  const record = parseOwnDurableMcpBundleOwnerRecord(raw, entry.path);
  if (!record) {
    return "its owner record in the runtime store names another installation";
  }
  if (!record.directoryIdentity) {
    return "this file system cannot confirm that it is the directory this HOME installed";
  }
  return (await durableMcpBundleDirectoryIdentityMatches(entry.path, record))
    ? null
    : "it is not the directory this HOME installed (it was removed and created again)";
}

async function durableMcpBundleDirectoryIdentityMatches(directoryPath, record) {
  const current = await durableMcpBundleDirectoryIdentity(directoryPath).catch(() => null);
  const recorded = record?.directoryIdentity;
  return Boolean(
    current && recorded &&
    current.dev === recorded.dev &&
    current.ino === recorded.ino &&
    current.birthtimeNs === recorded.birthtimeNs,
  );
}

async function removeDurableMcpBundleOwnerRecord(runtimeRoot, bundleDir) {
  const recordPath = durableMcpBundleOwnerRecordPath(runtimeRoot, bundleDir);
  const raw = await fs.readFile(recordPath, "utf8").catch(() => null);
  // Another HOME may have installed the same version after the removal; its
  // record is left alone.
  if (raw === null || !parseOwnDurableMcpBundleOwnerRecord(raw, bundleDir)) return;
  await fs.rm(recordPath, { force: true }).catch(() => {});
}

async function supersededDurableMcpBundleBlocker(entry, { runtimeBaseDir, runtimeRoot, claudeConfigs }) {
  if (claudeConfigs.some((config) => jsonMentionsPathWithin(config, entry.path))) {
    return "the Claude MCP configuration still refers to it";
  }
  const ownerBlocker = await durableMcpBundleOwnerBlocker(entry, runtimeRoot);
  if (ownerBlocker) return ownerBlocker;
  try {
    if (
      !(await directoryChainHasNoLinks(runtimeBaseDir, entry.path)) ||
      !pathIsWithin(await fs.realpath(runtimeRoot), await fs.realpath(entry.path))
    ) {
      return "its path contains a link or leaves the runtime store";
    }
  } catch {
    return "its path could not be inspected";
  }
  if (
    typeof entry.directoryClosureSha256 !== "string" ||
    !Number.isFinite(entry.directoryClosureEntryCount)
  ) {
    return "the manifest holds no content record for it";
  }
  if (!durableMcpBundleMatchesRecord(entry.path, entry)) {
    return "its contents differ from the recorded install";
  }
  return null;
}

// Claude profiles whose CLAUDE_CONFIG_DIR share a parent directory share one
// runtime store but keep separate MCP configurations. A bundle is in use while
// any configuration this installer has written to still mentions it, not only
// the configuration of the profile being synced.
async function readClaudeMcpConfigsSharingStore(plan, manifest) {
  const configPaths = new Map([[packagePathKey(plan.configPath), plan.configPath]]);
  for (const entry of manifest?.entries ?? []) {
    if (
      entry.source === "sync-global-meta-theory" &&
      entry.kind === "mcp-server" &&
      entry.purpose === "claude-global-mcp" &&
      typeof entry.path === "string" &&
      path.isAbsolute(entry.path)
    ) {
      configPaths.set(packagePathKey(entry.path), entry.path);
    }
  }
  const configs = [];
  for (const configPath of configPaths.values()) {
    try {
      if (await pathExists(configPath)) {
        configs.push(JSON.parse(await fs.readFile(configPath, "utf8")));
      }
    } catch {
      return null;
    }
  }
  return configs;
}

// Test-only failure points for retirement; several may be combined with commas.
function injectedRetirementFailure(point) {
  return (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT ?? "").split(",").includes(point);
}

// Removes exactly the entries of a verified directory closure instead of the
// whole tree. Each file and link is compared with its closure entry right
// before it is unlinked, and directories are removed only once empty, so
// anything added after the final closure check stays where it was written.
// Returns whether the directory itself is gone.
async function removeVerifiedDirectoryClosure(directoryPath, closureEntries) {
  const absolute = (entry) => path.join(directoryPath, ...entry.path.split("/"));
  const missing = (error) => error?.code === "ENOENT";
  // Every level from the staged root down to the parent of a target must
  // still be a plain directory, so a recorded directory that was swapped for
  // a link never leads the removal outside the staged bundle.
  const parentsArePlainDirectories = async (relativePath) => {
    const segments = relativePath.split("/").slice(0, -1);
    let cursor = directoryPath;
    for (const segment of [null, ...segments]) {
      if (segment) cursor = path.join(cursor, segment);
      const stat = await fs.lstat(cursor).catch(() => null);
      if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return false;
    }
    return true;
  };
  if (injectedRetirementFailure("retire_delete")) {
    throw new Error("Injected durable MCP retire_delete failure.");
  }
  for (const entry of closureEntries.filter((item) => item.kind !== "dir")) {
    const target = absolute(entry);
    if (!(await parentsArePlainDirectories(entry.path))) continue;
    let stat;
    try {
      stat = await fs.lstat(target);
    } catch (error) {
      if (missing(error)) continue;
      throw error;
    }
    if (entry.kind === "file") {
      if (!stat.isFile()) continue;
      const bytes = await fs.readFile(target);
      if (bytes.length !== entry.size || sha256Text(bytes) !== entry.sha256) continue;
    } else if (!stat.isSymbolicLink() || (await fs.readlink(target)) !== entry.target) {
      continue;
    }
    await fs.unlink(target).catch((error) => {
      if (!missing(error)) throw error;
    });
  }
  const directories = closureEntries
    .filter((item) => item.kind === "dir")
    .map((item) => item.path)
    .sort((left, right) => right.split("/").length - left.split("/").length);
  const removeIfEmpty = async (target) => {
    try {
      await fs.rmdir(target);
      return true;
    } catch (error) {
      if (missing(error)) return true;
      if (["ENOTEMPTY", "EEXIST"].includes(error?.code)) return false;
      throw error;
    }
  };
  for (const relativePath of directories) {
    const target = path.join(directoryPath, ...relativePath.split("/"));
    const stat = await fs.lstat(target).catch(() => null);
    if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) continue;
    if (!(await parentsArePlainDirectories(relativePath))) continue;
    await removeIfEmpty(target);
  }
  return removeIfEmpty(directoryPath);
}

async function retireSupersededDurableMcpBundles(plan) {
  if (!plan?.identity || !plan?.packageManifest) return;
  const runtimeBaseDir = path.resolve(path.dirname(runtimeHomes.claude.dir));
  const currentLayout = resolveDurableMetaKimRuntimeLayout(
    runtimeBaseDir,
    plan.identity,
    plan.packageManifest,
    process.execPath,
    "claude",
  );
  const bundleParent = path.dirname(currentLayout.bundleDir);
  const manifest = readManifest(manifestPathFor("global"));
  const recordedBySync = (entry) =>
    entry.source === "sync-global-meta-theory" &&
    typeof entry.path === "string" &&
    path.isAbsolute(entry.path);
  const superseded = (manifest?.entries ?? [])
    .filter((entry) =>
      recordedBySync(entry) &&
      entry.kind === "dir" &&
      entry.purpose === DURABLE_MCP_BUNDLE_PURPOSE &&
      packagePathKey(path.dirname(entry.path)) === packagePathKey(bundleParent) &&
      isStrictSemVer(path.basename(entry.path)) &&
      packagePathKey(entry.path) !== packagePathKey(currentLayout.bundleDir))
    .sort((left, right) =>
      String(right.installedAt ?? "").localeCompare(String(left.installedAt ?? "")));
  const candidates = [];
  for (const entry of superseded.slice(RETAINED_SUPERSEDED_DURABLE_MCP_BUNDLES)) {
    if (await pathExists(entry.path)) candidates.push(entry);
  }
  if (candidates.length === 0) return;

  const claudeConfigs = await readClaudeMcpConfigsSharingStore(plan, manifest);
  if (!claudeConfigs) return;

  const recorder = openRecorder({
    scope: "global",
    metaKimVersion: plan.identity.packageVersion,
    requireExistingValidManifest: true,
  });
  const trackedPurposes = new Set(
    ["package-manifest", "cli", "server"].map((label) => `${DURABLE_MCP_BUNDLE_PURPOSE}:${label}`),
  );
  const bundleFileRecords = (entry) => manifest.entries.filter((fileEntry) =>
    recordedBySync(fileEntry) &&
    fileEntry.kind === "file" &&
    trackedPurposes.has(fileEntry.purpose) &&
    pathIsWithin(entry.path, fileEntry.path));
  const forgetBundleRecords = (entry) => {
    recorder.forget(entry.path, entry.purpose);
    for (const fileEntry of bundleFileRecords(entry)) {
      recorder.forget(fileEntry.path, fileEntry.purpose);
    }
  };
  // A bundle that is back at its own path with exactly the recorded bytes is
  // still this installer's, so its records return and a later sync retries.
  const recordBundleAgain = async (entry) => {
    const again = openRecorder({
      scope: "global",
      metaKimVersion: plan.identity.packageVersion,
      requireExistingValidManifest: true,
    });
    again.recordDir(entry.path, {
      source: entry.source,
      purpose: entry.purpose,
      category: entry.category,
      // Keeps its place in the retention order.
      installedAt: entry.installedAt,
    });
    for (const fileEntry of bundleFileRecords(entry)) {
      again.recordFile(fileEntry.path, {
        source: fileEntry.source,
        purpose: fileEntry.purpose,
        category: fileEntry.category,
        runtimeTarget: fileEntry.runtimeTarget ?? undefined,
        installedAt: fileEntry.installedAt,
      });
    }
    const result = await again.flush();
    return result.ok;
  };
  const staged = [];
  const stranded = [];
  const preserved = [];
  const retired = [];
  const report = () => {
    if (retired.length > 0) {
      console.log(
        `${C.green}✓${C.reset} ${C.dim}Removed ${retired.length} superseded durable MCP bundle(s) from ${bundleParent}: ${retired.join(", ")}${C.reset}`,
      );
    }
    if (preserved.length > 0) {
      console.log(
        `${C.yellow}⊘${C.reset} ${C.dim}Kept superseded durable MCP bundle(s): ${preserved.join("; ")}${C.reset}`,
      );
    }
  };
  // Every staged bundle is moved back even if an earlier one fails, and each
  // one that stays at its staged path is named with both locations.
  const restoreStaged = async () => {
    for (const item of staged.splice(0)) {
      try {
        if (injectedRetirementFailure("retire_rollback_restore")) {
          throw new Error("Injected durable MCP retire_rollback_restore failure.");
        }
        await renameDirectoryWithRetry(item.stagedPath, item.entry.path);
      } catch {
        preserved.push(
          `${path.basename(item.entry.path)} (it could not be moved back after a failed retirement; it is kept at ${item.stagedPath}; move it back to ${item.entry.path} manually)`,
        );
      }
    }
  };
  try {
    for (const entry of candidates) {
      const blocker = await supersededDurableMcpBundleBlocker(entry, {
        runtimeBaseDir,
        runtimeRoot: currentLayout.runtimeRoot,
        claudeConfigs,
      });
      if (blocker) {
        preserved.push(`${path.basename(entry.path)} (${blocker})`);
        continue;
      }
      const stagedPath = path.join(
        bundleParent,
        `.meta-kim-runtime-retired-${process.pid}-${randomUUID()}`,
      );
      assertHomeBound(stagedPath);
      await assertRealHomeBound(stagedPath);
      if (process.env.META_KIM_TEST_CONCURRENT_DURABLE_MCP_EDIT === "pre_retire_rename") {
        await fs.writeFile(
          path.join(entry.path, "user-concurrent-runtime-file.txt"),
          "preserve concurrent bundle edit\n",
          "utf8",
        );
      }
      try {
        await renameDirectoryWithRetry(entry.path, stagedPath);
      } catch (error) {
        if (!isRetryableDirectoryLock(error)) throw error;
        preserved.push(`${path.basename(entry.path)} (it is in use)`);
        continue;
      }
      // Another process may have changed the bundle between the closure check
      // and the rename. Ownership is only forgotten for the exact recorded
      // bytes; anything else goes back in place with its manifest records.
      const ownerRecord = parseOwnDurableMcpBundleOwnerRecord(
        await fs.readFile(durableMcpBundleOwnerRecordPath(currentLayout.runtimeRoot, entry.path), "utf8")
          .catch(() => ""),
        entry.path,
      );
      if (
        !durableMcpBundleMatchesRecord(stagedPath, entry) ||
        !(await durableMcpBundleDirectoryIdentityMatches(stagedPath, ownerRecord))
      ) {
        const restored = await (
          injectedRetirementFailure("retire_restore")
            ? Promise.reject(new Error("Injected durable MCP retire_restore failure."))
            : renameDirectoryWithRetry(stagedPath, entry.path)
        ).then(() => true, () => false);
        if (restored) {
          preserved.push(`${path.basename(entry.path)} (its contents changed while it was being retired)`);
          continue;
        }
        // The recorded path no longer exists, so the manifest stops claiming
        // it and the directory stays where it is as unknown content.
        forgetBundleRecords(entry);
        stranded.push(entry);
        preserved.push(
          `${path.basename(entry.path)} (its contents changed while it was being retired and it could not be moved back; it is kept at ${stagedPath}; move it back to ${entry.path} manually)`,
        );
        continue;
      }
      staged.push({ entry, stagedPath });
      forgetBundleRecords(entry);
    }
    if (staged.length > 0 || stranded.length > 0) {
      const result = injectedRetirementFailure("retire_manifest")
        ? { ok: false, error: "Injected durable MCP retire_manifest failure." }
        : await recorder.flush();
      if (!result.ok) throw new Error(result.error ?? "install manifest flush failed");
    }
  } catch (error) {
    await restoreStaged();
    report();
    throw error;
  }

  for (const { entry, stagedPath } of staged) {
    if (process.env.META_KIM_TEST_CONCURRENT_DURABLE_MCP_EDIT === "pre_retire_delete") {
      await fs.writeFile(
        path.join(stagedPath, "user-concurrent-runtime-file.txt"),
        "preserve concurrent bundle edit\n",
        "utf8",
      );
    }
    const finalClosure = directoryClosureEntriesSync(stagedPath);
    if (
      !finalClosure ||
      finalClosure.sha256 !== entry.directoryClosureSha256 ||
      finalClosure.entryCount !== entry.directoryClosureEntryCount
    ) {
      // The manifest no longer claims it, so the changed directory is kept as
      // unknown content rather than deleted.
      await renameDirectoryWithRetry(stagedPath, entry.path).catch(() => {});
      const keptAt = (await pathExists(entry.path)) ? entry.path : stagedPath;
      const manualNote = keptAt === stagedPath ? `; move it back to ${entry.path} manually` : "";
      preserved.push(`${path.basename(entry.path)} (its contents changed while it was being retired; kept at ${keptAt}${manualNote})`);
      continue;
    }
    if (process.env.META_KIM_TEST_CONCURRENT_DURABLE_MCP_EDIT === "during_retire_delete") {
      await fs.writeFile(
        path.join(stagedPath, "user-concurrent-runtime-file.txt"),
        "preserve concurrent bundle edit\n",
        "utf8",
      );
    }
    if (process.env.META_KIM_TEST_CONCURRENT_DURABLE_MCP_EDIT === "swap_retire_subdir") {
      // A recorded directory is replaced by a link to a byte-identical copy
      // outside the staged bundle.
      const outside = path.join(bundleParent, ".meta-kim-test-swapped-outside");
      await fs.rename(path.join(stagedPath, "node_modules"), outside);
      await fs.symlink(outside, path.join(stagedPath, "node_modules"), "dir");
    }
    let deleteError = null;
    const deleted = await removeVerifiedDirectoryClosure(stagedPath, finalClosure.entries).catch((error) => {
      deleteError = error;
      return null;
    });
    if (deleted === null) {
      preserved.push(`${path.basename(entry.path)} (${await keepUndeletedBundle(entry, stagedPath, deleteError)})`);
      continue;
    }
    await removeDurableMcpBundleOwnerRecord(currentLayout.runtimeRoot, entry.path);
    if (deleted) {
      retired.push(path.basename(entry.path));
      continue;
    }
    // Only files added after the final check remain. They go back to the path
    // they were written for, as content the installer does not own.
    await renameDirectoryWithRetry(stagedPath, entry.path).catch(() => {});
    const keptAt = (await pathExists(entry.path)) ? entry.path : stagedPath;
    const manualNote = keptAt === stagedPath ? `; move them back to ${entry.path} manually` : "";
    preserved.push(`${path.basename(entry.path)} (its recorded files were removed; files added while it was being retired were kept at ${keptAt}${manualNote})`);
  }
  report();

  // Describes where a bundle that could not be deleted now is, and whether the
  // install manifest still records it.
  async function keepUndeletedBundle(entry, stagedPath, error) {
    const reason = `it could not be deleted (${error?.message ?? error})`;
    const movedBack = await renameDirectoryWithRetry(stagedPath, entry.path).then(() => true, () => false);
    const keptAt = movedBack ? entry.path : stagedPath;
    const manualNote = movedBack ? "" : `; move it back to ${entry.path} manually`;
    if (!durableMcpBundleMatchesRecord(keptAt, entry)) {
      await removeDurableMcpBundleOwnerRecord(currentLayout.runtimeRoot, entry.path);
      return `${reason}; some of its files were removed and the rest are kept at ${keptAt}${manualNote}`;
    }
    if (movedBack && await recordBundleAgain(entry).catch(() => false)) {
      return `${reason}; kept at ${keptAt}`;
    }
    return `${reason}; kept at ${keptAt}${manualNote}; the install manifest no longer records it`;
  }
}

function globalManifestPartialFailure(reasons) {
  return new Error(
    `Global sync is partial because install manifest persistence failed: ${reasons}. ` +
    "Resolve the manifest write failure, then rerun the same sync command; " +
    "non-MCP projections may already be updated and will be reconciled on rerun.",
  );
}

async function runSync() {
  let mcpPlan = null;
  let bundleTransaction = null;
  let codexConfigTransaction = null;
  try {
  // Leading newline to separate from parent's progress message
  console.log("");
  if (!(await pathExists(sourceSkillFile))) {
    throw new Error(`Missing canonical skill source: ${sourceSkillFile}`);
  }
  await assertCanonicalSkillFrontmatter();
  const agentPlan = await buildGlobalAgentPlan();
  const skipClaudeDurableMcp = skipDurableMcp && selectedTargetIds.includes("claude");
  mcpPlan = skipClaudeDurableMcp ? null : await buildClaudeUserMcpPlan();
  const collisions = [
    ...agentPlan.collisions.map((item) => item.targetPath),
    ...(mcpPlan?.collisions ?? []).map((name) => `${mcpPlan.configPath}#${name}`),
  ];
  if (collisions.length > 0) {
    throw new Error(`Refusing to overwrite unowned global runtime assets:\n${collisions.join("\n")}`);
  }
  const packageVersion = JSON.parse(
    await fs.readFile(path.join(repoRoot, "package.json"), "utf8"),
  ).version;
  manifestRecorder = openRecorder({
    scope: "global",
    metaKimVersion: packageVersion,
  });

  if (mcpPlan) {
    if (mcpPlan.usesProjectionPackageAuthority) {
      await verifyDurableMcpLayout(mcpPlan.layout, mcpPlan.identity);
    } else {
      bundleTransaction = await materializeDurableMcpRuntime(mcpPlan);
    }
  }

  for (const target of cleanupTargets) {
    const removed = await removeIfExists(target.dir);
    if (removed) {
      console.log(
        `${C.green}✓${C.reset} ${C.dim}Removed ${target.label}: ${target.dir}${C.reset}`,
      );
    }
  }

  for (const target of activeTargets) {
    await copyCanonicalSkill(target.dir, target.targetId, target.purpose);
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Synced ${target.label}: ${target.dir}${C.reset}`,
    );
  }

  await syncGlobalAgents(agentPlan);
  for (const runtimeId of selectedTargetIds.filter((id) => NATIVE_PROJECTION_RUNTIME_IDS.includes(id))) {
    await syncNativeGlobalConfiguration(runtimeId, false);
  }
  await syncClaudeUserMcp(mcpPlan);
  if (skipClaudeDurableMcp) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}Claude durable MCP runtime and user MCP config skipped because explicitly requested with --skip-durable-mcp.${C.reset}`,
    );
  }

  for (const target of staleSkillCleanupTargets) {
    await backupAndRemoveStaleSkillAlias(target);
  }

  if (selectedTargetIds.includes("claude") && withGlobalHooks) {
    await copyCanonicalHooksToGlobal();
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Synced Claude Code global hooks: ${globalMetaKimHooksDir()}${C.reset}`,
    );
    await syncClaudeGlobalSettingsHooks();
  } else {
    if (selectedTargetIds.includes("claude")) {
      console.log(
        `${C.yellow}⊘${C.reset} ${C.dim}Skipped Claude Code global hooks (opt in with --with-global-hooks).${C.reset}`,
      );
    }
  }

  if (selectedTargetIds.includes("codex") && withGlobalHooks) {
    await copyCanonicalHooksToCodexGlobal();
    await ensureCodexGlobalHookPromptAdapter();
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Synced Codex global hooks: ${codexGlobalMetaKimHooksDir()}${C.reset}`,
    );
    await syncCodexGlobalHooksJson();
  } else if (selectedTargetIds.includes("codex")) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}Skipped Codex global hooks (opt in with --with-global-hooks).${C.reset}`,
    );
  }

  if (selectedTargetIds.includes("cursor") && withGlobalHooks) {
    await copyCanonicalHooksToCursorGlobal();
    await ensureCursorGlobalHookPromptAdapter();
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Synced Cursor global hooks: ${cursorGlobalMetaKimHooksDir()}${C.reset}`,
    );
    await syncCursorGlobalHooksJson();
  } else if (selectedTargetIds.includes("cursor")) {
    console.log(
      `${C.yellow}⊘${C.reset} ${C.dim}Skipped Cursor global hooks (opt in with --with-global-hooks).${C.reset}`,
    );
  }

  if (selectedTargetIds.includes("claude")) {
    const commandPaths = await copyRuntimeCommands("claude", claudeCommandsSourceDir);
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Synced Claude Code commands: ${path.join(runtimeHomes.claude.dir, "commands")} (${commandPaths.length} files)${C.reset}`,
    );
  }

  if (selectedTargetIds.includes("codex")) {
    const commandPaths = await copyRuntimeCommands("codex", codexCommandsSourceDir);
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Synced Codex commands: ${path.join(runtimeHomes.codex.dir, "commands")} (${commandPaths.length} files)${C.reset}`,
    );
    const codexConfigResult = await ensureCodexGlobalConfigChoiceSurface();
    codexConfigTransaction = codexConfigResult.transaction;
  }

  if (manifestRecorder) {
    if (primaryProjectionTargetSelected()) {
      await recordGlobalProjectionPackage(
        manifestRecorder,
        executingProjectionPackage,
      );
    }
    if (["manifest", "rollback"].includes(
      process.env.META_KIM_TEST_FAIL_CODEX_CONFIG_AT,
    )) {
      throw globalManifestPartialFailure("Injected Codex config manifest failure");
    }
    if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "manifest") {
      await injectConcurrentDurableMcpEdit(mcpPlan);
      throw globalManifestPartialFailure("Injected durable MCP manifest failure");
    }
    const result = await manifestRecorder.flush();
    if (!result.ok || manifestRecordFailures.length > 0) {
      const reasons = [...manifestRecordFailures, result.error].filter(Boolean).join("; ");
      throw globalManifestPartialFailure(reasons);
    }
    if (process.env.META_KIM_TEST_FAIL_DURABLE_MCP_AT === "late") {
      await injectConcurrentDurableMcpEdit(mcpPlan);
      throw globalManifestPartialFailure("Injected durable MCP late failure");
    }
    if (process.env.META_KIM_TEST_FAIL_CODEX_CONFIG_AT === "late") {
      throw globalManifestPartialFailure("Injected Codex config late failure");
    }
    console.log(
      `${C.green}✓${C.reset} ${C.dim}Install manifest: ${result.path} (${result.entries} entries)${C.reset}`,
    );
    // The sync above is committed. A failed retirement keeps every bundle and
    // must not roll the committed update back.
    await retireSupersededDurableMcpBundles(mcpPlan).catch((error) => {
      console.warn(
        `${C.yellow}⚠${C.reset} ${C.dim}Superseded durable MCP bundles were kept: ${error?.message ?? error}${C.reset}`,
      );
    });
  }
  } catch (error) {
    try {
      for (const transaction of [...nativeConfigurationTransactions].reverse()) {
        await restoreCodexConfigTransaction(transaction);
      }
      if (
        codexConfigTransaction?.changed &&
        process.env.META_KIM_TEST_CONCURRENT_CODEX_CONFIG_EDIT === "rollback"
      ) {
        await injectConcurrentCodexConfigEdit(
          codexConfigTransaction.targetPath,
          "rollback",
        );
      }
      await rollbackGlobalSyncTransaction(
        mcpPlan,
        bundleTransaction,
        codexConfigTransaction,
        manifestRecorder,
      );
    } catch (rollbackError) {
      throw new Error(`${error?.message ?? error}; ${rollbackError.message}`);
    }
    throw error;
  }
}

function propagateProjectionPackageChildResult(result) {
  if (result.error) throw result.error;
  if (result.signal) {
    throw new Error(
      `Stable global projection package child terminated by signal ${result.signal}`,
    );
  }
  process.exitCode = Number.isInteger(result.status) ? result.status : 1;
}

async function handOffToStableProjectionPackage() {
  if (cliOptions.help || printTargetsOnly) return false;
  if (!primaryProjectionTargetSelected()) return false;

  const homeRoot = os.homedir();
  const executing = await verifyExecutingGlobalProjectionPackage({
    packageRoot: repoRoot,
    homeRoot,
  });
  const currentPackageManifest = JSON.parse(
    await fs.readFile(path.join(repoRoot, "package.json"), "utf8"),
  );

  if (checkOnly) {
    const manifest = readManifest(manifestPathFor("global"));
    const currentPackageContent = executing
      ? executing.firstPartyClosure
      : await packageContentClosure(repoRoot, {
        env: process.env,
        homeRoot,
      });
    const authority = await findAuthoritativeGlobalProjectionPackage(manifest, {
      homeRoot,
      expectedPackageName: currentPackageManifest.name,
      expectedPackageVersion: currentPackageManifest.version,
      expectedFirstPartyClosure: currentPackageContent,
      diagnostics: projectionAuthorityDiagnostics,
    });
    if (!authority) {
      checkMissingProjectionPackageAuthority = true;
      return false;
    }
    if (
      executing &&
      packagePathKey(executing.packageRoot) === packagePathKey(authority.packageRoot)
    ) {
      executingProjectionPackage = executing;
      return false;
    }
    propagateProjectionPackageChildResult(
      await runGlobalProjectionPackageChild(authority, cliArgs, {
        env: process.env,
        sourceRoot: repoRoot,
        callerCwd: localStateRoot,
      }),
    );
    return true;
  }

  if (executing) {
    executingProjectionPackage = executing;
    return false;
  }

  assertSourceRuntimeEvidencePins({ packageRoot: repoRoot, homeRoot, env: process.env });
  const stablePackage = await materializeGlobalProjectionPackage({
    sourceRoot: repoRoot,
    homeRoot,
    env: process.env,
  });
  propagateProjectionPackageChildResult(
    await runGlobalProjectionPackageChild(stablePackage, cliArgs, {
      env: process.env,
      sourceRoot: repoRoot,
      callerCwd: localStateRoot,
    }),
  );
  return true;
}

function printTargets() {
  console.log("Resolved runtime homes:");
  console.log(
    `- Claude Code: ${runtimeHomes.claude.dir} (${runtimeHomes.claude.source})`,
  );
  console.log(
    `- OpenClaw: ${runtimeHomes.openclaw.dir} (${runtimeHomes.openclaw.source})`,
  );
  console.log(
    `- Codex: ${runtimeHomes.codex.dir} (${runtimeHomes.codex.source})`,
  );
  console.log(
    `- Cursor: ${runtimeHomes.cursor.dir} (${runtimeHomes.cursor.source})`,
  );
  console.log("");
  console.log("Resolved active targets:");
  for (const target of activeTargets) {
    console.log(`- ${target.label}: ${target.dir}`);
  }
  console.log("");
  console.log("Environment overrides:");
  console.log("- META_KIM_CLAUDE_HOME or CLAUDE_HOME");
  console.log("- META_KIM_OPENCLAW_HOME or OPENCLAW_HOME");
  console.log("- META_KIM_CODEX_HOME or CODEX_HOME");
  console.log("- META_KIM_CURSOR_HOME or CURSOR_HOME");
  console.log("");
  console.log("Runtime slash commands:");
  console.log(
    `- ${path.join(runtimeHomes.claude.dir, "commands")} (Claude Code)`,
  );
  console.log(
    `- ${path.join(runtimeHomes.codex.dir, "commands")} (Codex)`,
  );
  console.log(
    `- ${path.join(runtimeHomes.codex.dir, "config.toml")} ([features].${CODEX_REQUEST_USER_INPUT_FEATURE} = true)`,
  );
  console.log("");
  console.log("Runtime hooks (only with --with-global-hooks):");
  console.log(`- Codex scripts: ${codexGlobalMetaKimHooksDir()}`);
  console.log(`- Codex merged into: ${codexGlobalHooksJsonPath()}`);
  console.log(`- Cursor scripts: ${cursorGlobalMetaKimHooksDir()}`);
  console.log(`- Cursor merged into: ${cursorGlobalHooksJsonPath()}`);
  console.log(`- Scripts: ${globalMetaKimHooksDir()}`);
  console.log(
    `- Claude Code merged into: ${path.join(runtimeHomes.claude.dir, "settings.json")}`,
  );
}

async function main() {
  if (!cliOptions) return;
  if (cliOptions.help) {
    printHelp();
    return;
  }
  await resolveTargets();
  if (cliOptions.cursorHooksConfigOnly) {
    await runCursorHooksConfigOnly();
    return;
  }
  if (printTargetsOnly) {
    printTargets();
    return;
  }
  if (await handOffToStableProjectionPackage()) return;
  if (checkOnly) {
    if (checkMissingProjectionPackageAuthority) {
      if (projectionAuthorityDiagnostics.some((item) => item.reason === "source_closure_mismatch")) {
        console.error("Projection package authority is stale: current source package content has changed (firstPartyClosure mismatch). Refresh with: node scripts/sync-global-meta-theory.mjs --with-global-hooks --skip-durable-mcp");
      } else {
        console.error(`Projection package authority diagnosis: ${projectionAuthorityDiagnostics.map((item) => item.reason).join(", ") || "unavailable"}. Refresh with: node scripts/sync-global-meta-theory.mjs --with-global-hooks --skip-durable-mcp`);
      }
      console.error(
        "Global projection package authority is missing or invalid; " +
        "the current-root check below is diagnostic only and cannot pass release-grade validation.",
      );
    }
    await runCheck();
    if (checkMissingProjectionPackageAuthority) process.exitCode = 1;
    return;
  }
  await runSync();
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
