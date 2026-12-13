import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  buildGovernedHostHandoff, checkpointGovernedHost, inspectGovernedHostCheckpoint as inspect,
} from "../../canonical/runtime-assets/shared/hooks/governed-host-checkpoint.mjs";
import {
  bindSourceConversation, createInitialState, readMetaRunStatus, readSpineState, terminalizeSpineState, writeSpineState,
} from "../../canonical/runtime-assets/shared/hooks/spine-state.mjs";
import { runLiveWorkspaceHost } from "../../scripts/live-workspace-host.mjs";

const runHook = promisify(execFile);
const A = "01900000-0000-7000-8000-000000000001";
const B = "01900000-0000-7000-8000-000000000002";
const hooks = path.resolve("canonical/runtime-assets/shared/hooks");

function project(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), "meta-kim-concurrent-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, ".git"));
  const transcript = (chat) => path.join(root, chat + ".jsonl");
  for (const chat of [A, B]) writeFileSync(transcript(chat), "{}\n");

  async function invoke(chat, prompt, verified = true, extra = {}) {
    const script = prompt ? "activate-meta-theory-spine.mjs" : "stop-spine-cleanup.mjs";
    const proc = runHook(process.execPath, [path.join(hooks, script), "--runtime", "codex", "--package-root", process.cwd()], {
      cwd: root, encoding: "utf8",
      env: { ...process.env, META_KIM_HOOK_RUNTIME: "codex", META_KIM_POST_COPY_AUTO: "off", META_KIM_LIVE_AUTO: "off" },
    });
    // Release stdin after all hooks started in this tick have been spawned.
    await Promise.resolve();
    proc.child.stdin.end(JSON.stringify({ hook_event_name: prompt ? "UserPromptSubmit" : "Stop", runtime: "codex",
      session_id: chat, transcript_path: verified ? transcript(chat) : undefined, prompt, ...extra }));
    const { stdout } = await proc;
    return stdout.trim() ? JSON.parse(stdout).hookSpecificOutput.additionalContext : "";
  }

  async function start(conversationId, prompt) {
    const context = await invoke(conversationId, prompt);
    const runId = context.match(/--run-id "([^"]+)"/u)?.[1];
    assert.ok(runId, "expected a runnable handoff");
    assert.ok(context.includes(`--conversation-id "${conversationId}"`));
    return { projectRoot: root, cwd: root, runId, conversationId };
  }
  return { root, start, invoke };
}

function advance(options, criterion) {
  return checkpointGovernedHost({ ...options, stage: "critical", input: {
    ownerAgent: "meta-warden", summary: "Confirmed goal", status: "complete", evidenceRefs: ["request"],
    record: { realIntent: "Repair and verify the project", successCriteria: [criterion],
      nonGoals: ["No deployment"], blockingUnknowns: [], noQuotaClarification: true },
  } });
}

test("an unverified child prompt and Stop cannot displace a parent before its first checkpoint", async (t) => {
  const { start, invoke } = project(t);
  const prompt = "帮我修复 Hook 代码并运行测试";
  const parent = await start(A, prompt);
  const replay = await invoke(B, prompt, false);
  const child = await invoke(B, "请审查这次改动并运行回归测试", false);
  await invoke(B, undefined, false);
  assert.equal((await inspect(parent)).currentStage, "critical");
  assert.equal((await advance(parent, "Parent continues")).currentStage, "fetch");
  assert.equal(replay, "", "a copied prompt is not proof of conversation ownership");
  assert.ok(!child.includes(parent.runId), "an unverified prompt must not receive the parent's handoff");
});

test("interleaved Codex conversations keep independent checkpoints and follow-ups", async (t) => {
  const { start } = project(t);
  const a = await start(A, "帮我修复 Hook 代码并运行测试");
  const b = await start(B, "帮我实现网站登录并验证");
  assert.notEqual(a.runId, b.runId);
  await assert.rejects(advance({ ...a, conversationId: B }, "Wrong owner"), /checkpoint_(active_run|conversation_binding)_mismatch/u);
  await advance(a, "Hook tests");
  assert.equal((await inspect(b)).revision, 0);
  await advance(b, "Login tests");
  for (const [run, criterion] of [[a, "Hook tests"], [b, "Login tests"]]) {
    assert.equal((await start(run.conversationId, "继续修复并验证")).runId, run.runId);
    const check = await inspect(run);
    assert.equal(check.currentStage, "fetch");
    assert.deepEqual(check.goalCriteria.map((goal) => goal.description), [criterion]);
    assert.equal(check.publicReadyAuthority, false);
  }
  const replacement = await start(A, "新任务：帮我实现文件导出并验证");
  assert.notEqual(replacement.runId, a.runId);
  await assert.rejects(inspect(a), /checkpoint_active_run_mismatch/u);
  assert.equal((await inspect(b)).currentStage, "fetch");
});

test("Stop targets the owning unfinished conversation even when another chat started last", async (t) => {
  const { start, invoke } = project(t);
  const a = await start(A, "帮我修复 Hook 代码并运行测试");
  const b = await start(B, "帮我实现网站登录并验证");
  assert.equal((await inspect(a)).revision, 0);
  await invoke(A, undefined, true, { runId: b.runId });
  assert.equal((await inspect(a)).revision, 0);
  await invoke(A);
  await assert.rejects(inspect(a), /checkpoint_active_run_mismatch/u);
  assert.equal((await advance(b, "Login tests")).currentStage, "fetch");
  await invoke(B);
  assert.equal((await inspect(b)).currentStage, "fetch");
});

test("simultaneous cold starts with identical prompts bind different owners", async (t) => {
  const { start, invoke } = project(t);
  const prompt = "帮我修复 Hook 代码并运行测试";
  const [a, b] = await Promise.all([start(A, prompt), start(B, prompt)]);
  assert.notEqual(a.runId, b.runId);
  await Promise.all([advance(a, "First chat"), advance(b, "Second chat")]);
  const replacement = await start(B, "新任务：帮我实现文件导出并验证");
  assert.notEqual(replacement.runId, b.runId);
  await assert.rejects(inspect(b), /checkpoint_active_run_mismatch/u);
  assert.equal((await inspect(replacement)).revision, 0);
  await invoke(B);
  await assert.rejects(inspect(replacement), /checkpoint_active_run_mismatch/u);
  assert.equal((await inspect(a)).goalCriteria[0].description, "First chat");
});

test("the first handoff selects the exact Live profile before any workspace exists", async (t) => {
  const { root, start, invoke } = project(t);
  const a = await start(A, "帮我修复 Hook 代码并运行测试");
  const context = await invoke(B, "帮我修复 Hook 代码并运行测试");
  const profile = context.match(/--profile (codex-[0-9a-f]{24})/u)?.[1];
  assert.ok(profile);
  const runId = context.match(/--run-id "([^"]+)"/u)?.[1];
  const b = { projectRoot: root, cwd: root, conversationId: B, runId };
  assert.equal((await inspect(b)).profile, profile);
  assert.equal((await readMetaRunStatus(root, "default")).runId, a.runId);
  assert.equal((await readMetaRunStatus(root, profile)).runId, runId);
  const args = ["--project-root", root, "--run-id", runId, "--conversation-id", B, "--inspect"];
  const result = await runLiveWorkspaceHost([...args, "--profile", profile]);
  assert.equal(result.designStatus, "not_registered");
  assert.equal(result.runId, runId);
  await assert.rejects(runLiveWorkspaceHost(args));
  const state = await readSpineState(root, { profile });
  assert.notEqual(state.taskFingerprint, (await readSpineState(root)).taskFingerprint);
  for (const language of ["en", "zh-CN"]) {
    const options = { state, projectRoot: root, adapterPath: "checkpoint", skillPath: "skill", language, liveUnavailableReason: "profile_in_use" };
    const handoff = buildGovernedHostHandoff(options);
    assert.match(handoff, /Live Hub (?:is serving|正在服务)/u);
    assert.match(handoff, /checkpoint_active_run_mismatch/u);
    assert.doesNotMatch(buildGovernedHostHandoff({ ...options, state: { ...state, stageRuntimeControl: {} } }), /checkpoint_active_run_mismatch/u);
  }
});

test("a verified Codex prompt cannot replace another runtime even with an identical session ID", async (t) => {
  const { root, start } = project(t);
  const owner = createInitialState({ sourceConversation: { runtime: "claude", conversationId: A, matchBasis: "transcript_file_verified" } });
  await writeSpineState(root, owner);
  const codex = await start(A, "帮我修复 Hook 代码并运行测试");
  assert.equal((await readSpineState(root)).runId, owner.runId);
  assert.equal((await advance(codex, "Codex tests")).currentStage, "fetch");
});

test("a closed primary can be reused without inheriting the old owner's identity", async (t) => {
  const { start, invoke } = project(t);
  const prompt = "帮我修复 Hook 代码并运行测试";
  const first = await start(A, prompt);
  await invoke(A);
  const resumed = await start(A, prompt);
  assert.equal(resumed.runId, first.runId);
  assert.equal((await inspect(resumed)).revision, 0);
  await invoke(A);
  const next = await start(B, prompt);
  assert.notEqual(next.runId, first.runId);
  assert.equal((await inspect(next)).profile, "default");
  await assert.rejects(inspect(first), /checkpoint_active_run_mismatch/u);
});

test("late binding and a stale Stop cannot overwrite newer ownership or progress under the same run ID", async (t) => {
  const { root } = project(t);
  const initial = createInitialState({ sourceRuntime: "codex" });
  await writeSpineState(root, initial);
  const link = (conversationId) => bindSourceConversation(initial, { runtime: "codex", conversationId, matchBasis: "transcript_file_verified" });
  const expected = { expectedUnbound: true, expectedRunId: initial.runId, expectedCheckpointRevision: 0 };
  assert.equal((await writeSpineState(root, link(A), expected)).written, true);
  assert.equal((await writeSpineState(root, link(B), expected)).written, false);
  assert.equal((await terminalizeSpineState(root, expected)).terminalized, false);
  const parent = { projectRoot: root, cwd: root, runId: initial.runId, conversationId: A };
  await advance(parent, "Verify bindings");
  const stale = await terminalizeSpineState(root, { expectedRunId: initial.runId, expectedCheckpointRevision: 0 });
  assert.equal(stale.terminalized, false);
  assert.equal((await inspect(parent)).currentStage, "fetch");
});

test("a Cursor Stop with the launcher runtime keeps its own cleanup behavior", async (t) => {
  const { root } = project(t);
  const state = createInitialState({ sourceConversation: { runtime: "cursor", conversationId: A, matchBasis: "transcript_file_verified" } });
  await writeSpineState(root, state);
  const stop = runHook(process.execPath, [path.join(hooks, "stop-spine-cleanup.mjs"), "--runtime", "cursor"], { cwd: root });
  stop.child.stdin.end(JSON.stringify({ session_id: A, transcript_path: path.join(root, A + ".jsonl") }));
  await stop;
  assert.equal((await readMetaRunStatus(root, "default")).active, false);
});
