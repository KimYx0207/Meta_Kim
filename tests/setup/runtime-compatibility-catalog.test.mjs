import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..", "..");
const catalog = JSON.parse(
  readFileSync(
    path.join(repoRoot, "config", "runtime-compatibility-catalog.json"),
    "utf8",
  ),
);
const syncManifest = JSON.parse(
  readFileSync(path.join(repoRoot, "config", "sync.json"), "utf8"),
);
const skillsManifest = JSON.parse(
  readFileSync(path.join(repoRoot, "config", "skills.json"), "utf8"),
);

function sorted(values) {
  return [...values].sort();
}

describe("runtime compatibility catalog", () => {
  test("formal runtime projection tier matches sync supportedTargets exactly", () => {
    const projectionIds = catalog.products
      .filter((product) => product.tier === "runtime_projection")
      .map((product) => product.id);

    assert.deepEqual(sorted(projectionIds), sorted(syncManifest.supportedTargets));
  });

  test("direct-enter defaults select only the primary Claude Code and Codex path", () => {
    assert.deepEqual(syncManifest.defaultTargets, ["claude", "codex"]);

    const byId = new Map(catalog.products.map((product) => [product.id, product]));
    assert.equal(byId.get("claude").formalProjection.isDefaultTarget, true);
    assert.equal(byId.get("codex").formalProjection.isDefaultTarget, true);
    assert.equal(byId.get("openclaw").formalProjection.isDefaultTarget, false);
    assert.equal(byId.get("cursor").formalProjection.isDefaultTarget, false);
  });

  test("non-projection products cannot claim sync/profile/layout support", () => {
    const supportedTargets = new Set(syncManifest.supportedTargets);
    const defaultTargets = new Set(syncManifest.defaultTargets);

    for (const product of catalog.products) {
      if (product.tier === "runtime_projection") continue;

      assert.equal(supportedTargets.has(product.id), false, product.id);
      assert.equal(defaultTargets.has(product.id), false, product.id);
      assert.deepEqual(
        product.formalProjection,
        {
          inSyncManifest: false,
          hasRuntimeProfile: false,
          hasProjectionLayout: false,
          isDefaultTarget: false,
        },
        product.id,
      );
    }
  });

  test("ECC install targets are represented without becoming sync projections", () => {
    const ecc = skillsManifest.skills.find((skill) => skill.id === "ecc");
    const byId = new Map(catalog.products.map((product) => [product.id, product]));

    assert.ok(ecc);
    for (const target of ecc.targets) {
      const product = byId.get(target);
      assert.ok(product, `missing catalog product for ${target}`);
      assert.equal(product.dependencyInstall.ecc.support, "native", target);
    }
  });

  test("Qoder stays a non-formal beta adapter with docs evidence and no ECC target", () => {
    const qoder = catalog.products.find((product) => product.id === "qoder");
    const ecc = skillsManifest.skills.find((skill) => skill.id === "ecc");

    assert.ok(qoder);
    assert.equal(qoder.tier, "beta_compatibility");
    assert.equal(qoder.formalProjection.inSyncManifest, false);
    assert.equal(qoder.dependencyInstall.ecc.support, "not_supported");
    assert.equal(qoder.genericCompatibility.status, "verified_current");
    assert.equal(syncManifest.supportedTargets.includes("qoder"), false);
    assert.equal(ecc.targets.includes("qoder"), false);
    assert.ok(qoder.evidence.some((entry) => entry.ref.includes("/issues/7")));
    assert.ok(
      qoder.evidence.filter((entry) => entry.type === "official_docs").length >= 4,
    );
  });

  test("candidate probes are surface-mapped without becoming formal projections", () => {
    const candidates = new Map(
      catalog.products
        .filter((product) => product.tier === "candidate_probe")
        .map((product) => [product.id, product]),
    );
    const requiredCandidates = [
      "kiro",
      "windsurf",
      "cline",
      "roo-code",
      "continue",
    ];
    const requiredSurfaces = [
      "instruction_context",
      "skill_workflow",
      "agent_mode",
      "hook_automation",
      "mcp_tooling",
      "command_cli",
      "memory_context",
      "permission_safety",
    ];

    assert.equal(catalog.decisionBoundary.noFormalClaimFromSurfaceMatch, true);
    for (const surface of requiredSurfaces) {
      assert.ok(catalog.surfaceTaxonomy[surface], surface);
    }
    for (const id of requiredCandidates) {
      const product = candidates.get(id);
      assert.ok(product, id);
      assert.equal(syncManifest.supportedTargets.includes(id), false, id);
      assert.equal(product.formalProjection.hasRuntimeProfile, false, id);
      assert.equal(product.formalProjection.hasProjectionLayout, false, id);
      assert.equal(product.dependencyInstall.ecc.support, "not_supported", id);
      assert.ok(product.compatibilitySurfaces.includes("mcp_tooling"), id);
      assert.ok(
        product.evidence.filter((entry) => entry.type === "official_docs").length >= 2,
        id,
      );
      assert.match(product.decision, /candidate_probe only/i, id);
    }
  });

  test("remaining beta adapters stay below primary runtimes and outside formal sync", () => {
    const byId = new Map(catalog.products.map((product) => [product.id, product]));

    for (const id of ["deepseek-harness", "qoder", "trae"]) {
      const product = byId.get(id);
      assert.ok(product, id);
      assert.equal(product.tier, "beta_compatibility", id);
      assert.equal(product.formalProjection.inSyncManifest, false, id);
      assert.equal(product.formalProjection.hasRuntimeProfile, false, id);
      assert.equal(product.formalProjection.hasProjectionLayout, false, id);
      assert.equal(product.formalProjection.isDefaultTarget, false, id);
      assert.equal(syncManifest.supportedTargets.includes(id), false, id);
      if (id === "deepseek-harness") {
        assert.match(product.decision, /existing plan-only candidate authority/u);
        assert.match(product.decision, /opt-in native profile\/Skills\/MCP installation/u);
        assert.match(product.decision, /no promotion of stage-runner authority/u);
        assert.equal(product.genericCompatibility.status, "partial");
        assert.equal(product.genericCompatibility.hookConfig, null);
      } else {
        assert.match(product.decision, /packed structural/i, id);
        assert.match(product.decision, /not.*formal|forbid formal/i, id);
      }
    }
  });

  test("Gemini and ZCode expose optional native projections without claiming live acceptance", () => {
    for (const id of ["gemini", "zcode"]) {
      const product = catalog.products.find((entry) => entry.id === id);
      assert.equal(product.tier, "runtime_projection", id);
      assert.equal(product.formalProjection.hasRuntimeProfile, true, id);
      assert.equal(product.formalProjection.hasProjectionLayout, true, id);
      assert.equal(product.formalProjection.isDefaultTarget, false, id);
      assert.equal(product.genericCompatibility.status, "partial", id);
      assert.match(product.decision, /projection_implemented/u, id);
      assert.match(product.decision, /live_verified/u, id);
    }
  });

  test("current official evidence keeps Qoder paths and Cline skill primitive fresh", () => {
    const byId = new Map(catalog.products.map((product) => [product.id, product]));
    const qoder = byId.get("qoder");
    const cline = byId.get("cline");

    assert.ok(qoder);
    assert.ok(cline);
    for (const ref of [
      "https://docs.qoder.com/en/cli/Skills",
      "https://docs.qoder.com/en/cli/subagent",
      "https://docs.qoder.com/en/cli/hooks",
      "https://docs.qoder.com/en/cli/mcp-servers",
    ]) {
      assert.ok(
        qoder.evidence.some((entry) => entry.ref === ref),
        `missing Qoder evidence ${ref}`,
      );
    }
    assert.ok(cline.compatibilitySurfaces.includes("skill_workflow"));
    assert.match(cline.genericCompatibility.skillPath, /\.cline\/skills/);
    assert.ok(
      cline.evidence.some(
        (entry) => entry.ref === "https://docs.cline.bot/customization/skills",
      ),
    );
    assert.match(cline.decision, /rules, skills, CLI, and MCP/);
    assert.match(cline.decision, /candidate_probe only/);
  });

  test("formal projection wording preserves support and self-test boundaries", () => {
    const byId = new Map(catalog.products.map((product) => [product.id, product]));
    const claude = byId.get("claude");
    const codex = byId.get("codex");
    const openclaw = byId.get("openclaw");
    const cursor = byId.get("cursor");

    assert.equal(claude.genericCompatibility.status, "verified_current");
    assert.equal(codex.genericCompatibility.status, "verified_current");
    assert.equal(openclaw.genericCompatibility.status, "verified_current");
    assert.equal(cursor.genericCompatibility.status, "verified_current");
    assert.match(openclaw.nextAction, /strict OpenClaw self-test evidence/i);
    assert.match(cursor.nextAction, /strict Cursor self-test evidence/i);
    assert.match(openclaw.nextAction, /passes review/i);
    assert.match(cursor.nextAction, /passes review/i);
    assert.doesNotMatch(openclaw.nextAction, /before merge/i);
    assert.doesNotMatch(cursor.nextAction, /before merge/i);
    assert.doesNotMatch(openclaw.decision, /unsupported|not supported|partial/i);
    assert.doesNotMatch(cursor.decision, /unsupported|not supported|partial|light/i);
  });

  test("Antigravity documents plugin, named-hook, skills.json, and MCP surfaces without overclaiming formal sync projection", () => {
    const antigravity = catalog.products.find((product) => product.id === "antigravity");
    assert.ok(antigravity);
    assert.equal(antigravity.tier, "dependency_install_target");
    assert.deepEqual(antigravity.formalProjection, {
      inSyncManifest: false,
      hasRuntimeProfile: false,
      hasProjectionLayout: false,
      isDefaultTarget: false,
    });
    assert.equal(antigravity.genericCompatibility.status, "partial");
    assert.match(antigravity.genericCompatibility.skillPath, /\.agents\/skills\.json/u);
    assert.match(antigravity.genericCompatibility.agentPath, /plugins\/<plugin>\/agents\/<agent>\.md/u);
    assert.match(antigravity.genericCompatibility.hookConfig, /named-hook objects/u);
    assert.match(antigravity.genericCompatibility.mcpConfig, /mcp_config\.json/u);
    assert.equal(antigravity.nativePlugin.status, "documented_not_live_verified");
    assert.deepEqual(antigravity.nativePlugin.manifestSearchOrder, [
      "plugin.json",
      ".antigravity-plugin/plugin.json",
      ".gemini-plugin/plugin.json",
    ]);
    assert.deepEqual(antigravity.nativePlugin.components, [
      "skills",
      "agents",
      "rules",
      "mcpServers",
      "hooks",
    ]);
    for (const ref of [
      "https://antigravity.google/docs/skills",
      "https://antigravity.google/docs/plugins",
      "https://antigravity.google/docs/hooks",
      "https://antigravity.google/docs/mcp",
      "https://antigravity.google/docs/rules",
    ]) {
      assert.ok(
        antigravity.evidence.some((entry) => entry.type === "official_docs" && entry.ref === ref),
        `missing Antigravity official_docs ref ${ref}`,
      );
    }
    assert.ok(
      antigravity.evidence.some(
        (entry) => entry.type === "local_file" && entry.ref === "canonical/skills/meta-theory/references/runtime-antigravity.md",
      ),
    );
    assert.ok(
      antigravity.evidence.some(
        (entry) => entry.type === "command_output" && /GetAllPlugins read-only probe/u.test(entry.ref),
      ),
    );
  });
});
