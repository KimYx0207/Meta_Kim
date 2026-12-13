import process from "node:process";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readJsonFromStdin } from "./utils.mjs";
import { classifyMetaTheoryEntry } from "./entry-classifier.mjs";
import {
  projectRootCandidatesFromPayload,
  resolveProjectRoot,
} from "./project-root.mjs";
import { resolveVerifiedSourceConversation } from "./conversation-binding.mjs";
import { buildGovernedHostHandoff } from "./governed-host-checkpoint.mjs";
import {
  readSpineState,
  readHostSpine,
  activateSpineState,
  bindSourceConversation,
  classifyRunSubstance,
  createInitialState,
  createProjectTaskIdentity,
  readExistingTaskIdentityBinding,
  writeSpineState,
  isSameVerifiedSourceConversation,
  recordHostHandoffContext,
  recordWorkerLifecycleEvent,
  STAGE_ORDER,
} from "./spine-state.mjs";

const cwd = process.cwd();
const payload = await readJsonFromStdin();
const toolName = payload?.tool_name ?? "";
const toolInput = payload?.tool_input ?? {};

function argumentValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}

// The run + conversation association is proved on disk, not asserted by the
// caller: conversation-binding.mjs verifies the transcript's runtime-specific
// identity before returning a conversation.
function verifiedConversationBinding() {
  return resolveVerifiedSourceConversation(payload, { runtime: sourceRuntimeFromPayload() });
}

function withNativeSessionHint(state) {
  const sessionId = payload?.session_id || payload?.sessionId;
  if (sourceRuntimeFromPayload() !== "claude" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(sessionId || "") || state.sourceConversation) return state;
  const previous = state.stageRuntimeControl?.nativeSessionHint;
  if (previous?.runtime === "claude" && previous.sessionId === sessionId.toLowerCase()) return state;
  return { ...state, stageRuntimeControl: { ...state.stageRuntimeControl,
    nativeSessionHint: { runtime: "claude", sessionId: sessionId.toLowerCase() } } };
}

function nativeCodexLiveThreadId() {
  const verified = verifiedConversationBinding().conversation?.conversationId;
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;
  if (typeof verified === "string" && uuid.test(verified)) return verified;
  const hostHint = process.env.CODEX_THREAD_ID;
  return typeof hostHint === "string" && uuid.test(hostHint) ? hostHint : null;
}

function sourceRuntimeFromPayload() {
  const candidate = String(
    argumentValue("--runtime") || process.env.META_KIM_HOOK_RUNTIME || payload?.runtime || "",
  ).trim().toLowerCase();
  const runtime = candidate === "claude-code" ? "claude" : candidate;
  return ["claude", "codex", "cursor", "openclaw", "gemini", "zcode"].includes(runtime) ? runtime : null;
}

function hookEventName() {
  return String(payload?.hook_event_name || payload?.hookEventName || payload?.event || "").trim();
}

function hostInvocationIds() {
  return [...new Set([
    payload?.tool_use_id,
    payload?.toolUseId,
    payload?.call_id,
    payload?.callId,
    payload?.invocation_id,
    payload?.invocationId,
    payload?.parent_tool_use_id,
    payload?.parentToolUseId,
    payload?.agent_id,
    payload?.agentId,
    payload?.subagent_id,
    payload?.subagentId,
    payload?.tool_response?.agent_id,
    payload?.toolResponse?.agentId,
  ].filter((value) => typeof value === "string" && /^[a-z0-9][a-z0-9:._-]{2,159}$/iu.test(value.trim()))
    .map((value) => value.trim()))];
}

function lifecycleTaskPacketId(state) {
  const candidates = [
    payload?.task_packet_id,
    payload?.taskPacketId,
    payload?.worker_task_id,
    payload?.workerTaskId,
    toolInput?.task_packet_id,
    toolInput?.taskPacketId,
    toolInput?.dispatchEnvelopePacket?.taskPacketId,
    toolInput?.metaKimBinding?.taskPacketId,
    payload?.invocation?.taskPacketId,
    payload?.tool_response?.taskPacketId,
    payload?.toolResponse?.taskPacketId,
  ].filter((value) => typeof value === "string");
  const known = new Set((Array.isArray(state?.workerTaskPackets) ? state.workerTaskPackets : [])
    .map((packet) => packet?.taskPacketId)
    .filter(Boolean));
  const exact = candidates.find((candidate) => known.has(candidate));
  if (exact) return exact;
  const invocationIds = new Set(hostInvocationIds());
  if (invocationIds.size === 0) return null;
  return (Array.isArray(state?.workerLifecycle) ? state.workerLifecycle : [])
    .find((record) => Array.isArray(record?.invocationIds) &&
      record.invocationIds.some((invocationId) => invocationIds.has(invocationId)))
    ?.taskPacketId || null;
}

function lifecycleStatusFromPayload() {
  const event = hookEventName().toLowerCase();
  if (["pretooluse", "subagentstart", "subagent_start"].includes(event)) return "active";
  if (!["posttooluse", "subagentstop", "subagent_stop"].includes(event)) return null;
  const response = payload?.tool_response || payload?.toolResponse || payload?.tool_result || payload?.toolResult || payload?.result || {};
  const raw = String(response?.status || response?.resultStatus || payload?.status || "").trim().toLowerCase();
  if (response?.cancelled === true || response?.canceled === true || raw === "cancelled" || raw === "canceled") return "cancelled";
  if (response?.is_error === true || response?.isError === true || response?.success === false || ["failed", "failure", "error"].includes(raw)) return "failed";
  const explicitlyCompleted = response?.success === true ||
    ["completed", "complete", "succeeded", "success", "passed"].includes(raw);
  if (explicitlyCompleted) return "completed";
  if (["subagentstop", "subagent_stop"].includes(event)) return null;
  const asyncDispatch = ["spawn_agent", "followup_task", "collaboration.spawn_agent", "collaboration.followup_task"]
    .includes(String(toolName || "").trim().toLowerCase());
  return asyncDispatch ? "active" : null;
}

function hasVerifiedLifecycleAssociation() {
  // Hook stdin and runtime environment variables are caller-controlled hints.
  // No current adapter supplies an independently verified run + task + event
  // association here, so this raw hook must remain advisory and must not mint
  // host lifecycle proof. A future adapter must verify that association before
  // routing a terminal event through recordWorkerLifecycleEvent.
  return false;
}

function isLifecycleHookPayload() {
  const event = hookEventName().toLowerCase();
  if (["stop", "sessionend", "session_end"].includes(event)) return true;
  if (["subagentstart", "subagent_start", "subagentstop", "subagent_stop"].includes(event)) return true;
  if (!["pretooluse", "posttooluse"].includes(event)) return false;
  return ["agent", "task", "spawn_agent", "followup_task", "collaboration.spawn_agent", "collaboration.followup_task"]
    .includes(String(toolName || "").trim().toLowerCase());
}

async function recordLifecycleHook(root) {
  const observedRuntime = sourceRuntimeFromPayload();
  const lifecycleBinding = verifiedConversationBinding();
  const { state, route } = await readHostSpine(root,
    observedRuntime === "codex" ? lifecycleBinding.conversation?.conversationId : null);
  if (!state?.active) return;
  // A run may start before its transcript is on disk, so every later hook of the
  // same run retries the binding. Runs that never earn the proof keep the runtime
  // for diagnostics and stay unlinked.
  const nativeHint = state.stageRuntimeControl?.nativeSessionHint;
  const differentClaudeSession = nativeHint?.runtime === "claude" && lifecycleBinding.conversation
    && (lifecycleBinding.conversation.runtime !== "claude"
      || nativeHint.sessionId !== lifecycleBinding.conversation.conversationId.toLowerCase());
  let updated = state.sourceConversation || differentClaudeSession
    ? state
    : bindSourceConversation(state, lifecycleBinding.conversation, {
      sourceRuntime: observedRuntime,
      refusalReason: lifecycleBinding.binding?.reason,
    });
  const taskPacketId = lifecycleTaskPacketId(updated);
  const status = lifecycleStatusFromPayload();
  const trustedHostEvent = hasVerifiedLifecycleAssociation();
  if (taskPacketId && status && trustedHostEvent) {
    const invocationIds = hostInvocationIds();
    updated = recordWorkerLifecycleEvent(updated, {
      runId: payload?.run_id || payload?.runId || updated.runId,
      taskPacketId,
      status,
      runtime: sourceRuntimeFromPayload(),
      eventId: payload?.event_id || payload?.eventId || payload?.tool_use_id || payload?.toolUseId,
      invocationId: invocationIds[0],
      invocationIds,
      occurredAt: payload?.occurred_at || payload?.occurredAt || payload?.timestamp,
    }, { trustedHostEvent });
  }
  if (updated !== state) {
    await writeSpineState(root, updated, { ...route, expectedRunId: state.runId, expectedActive: true, expectedUnbound: !state.sourceConversation,
      expectedStage: state.currentStage, expectedCheckpointRevision: state.hostCheckpointRevision || 0 });
  }
}

// 开源场景：sync/setup 曾把 canonical 仓库根占位标记渲染成绝对路径，写到
// 全局/项目 settings 后跨机器即死路径。candidate 在用户机器不存在时，从脚本
// 自身位置往上找含 scripts/project-post-copy-init.mjs 的仓根。
function resolvePackageRoot(candidate) {
  if (candidate && existsSync(candidate)) return candidate;
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "scripts", "project-post-copy-init.mjs"))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

const packageRootArgIndex = process.argv.indexOf("--package-root");
const rawPackageRoot =
  packageRootArgIndex >= 0 && process.argv[packageRootArgIndex + 1]
    ? process.argv[packageRootArgIndex + 1]
    : process.env.META_KIM_PACKAGE_ROOT || null;
const packageRoot = resolvePackageRoot(rawPackageRoot);

const LINKED_COMMAND_RE =
  /\/([a-z][a-z0-9_-]{1,40})/g;
const SKILL_NAME_RE =
  /\bskill[\s:：]+([a-z][a-z0-9_-]{1,40})/iu;

const CONTINUATION_REQUEST_RE =
  /\b(?:continue|resume|continuation|current\s+run|active\s+run|same\s+run)\b|(?:继续|续跑|接着|恢复|当前\s*run|active\s*run|同一个\s*run|不要重启|不重启)/iu;

const DEFAULT_STALE_MINUTES = 360;

function getRawPromptText() {
  const candidates = [
    payload?.prompt,
    payload?.user_prompt,
    payload?.hook_input?.prompt,
    payload?.hook_input?.user_prompt,
    payload?.input,
    payload?.text,
    payload?.message,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) {
      const raw = value.trim();
      // Desktop prepends this one known ambient block to the user message.
      // Its URLs and screen labels are not user intent or task identity. Keep
      // every other document/XML/HTML fragment, including the request body.
      const ambient = /^<in-app-browser-context\s+source=["']ambient-ui-state["']\s*>[\s\S]*?<\/in-app-browser-context>\s*## My request:\s*/u.exec(raw);
      return ambient ? raw.slice(ambient[0].length).trim() : raw;
    }
  }
  return "";
}

function getSkillName() {
  return (
    toolInput?.skill_name ||
    toolInput?.name ||
    toolInput?.skill ||
    ""
  ).toLowerCase();
}

function classifyPromptActivation(promptText) {
  const classification = classifyMetaTheoryEntry(promptText);
  return { triggered: classification.governedEntry,
    taskClassification: classification.taskClassification,
    triggerReason: classification.triggerReason };
}

function isMetaTheoryTrigger() {
  const skillName = getSkillName();
  if (toolName === "Skill" && skillName.includes("meta-theory")) {
    return {
      triggered: true,
      taskClassification: "meta_theory_auto",
      triggerReason: "skill_activation_auto",
    };
  }

  return classifyPromptActivation(getRawPromptText());
}

function detectPromptLanguage(promptText) {
  if (/[\u4e00-\u9fff]/u.test(promptText)) return "zh-CN";
  if (/[\u3040-\u30ff]/u.test(promptText)) return "ja-JP";
  if (/[\uac00-\ud7af]/u.test(promptText)) return "ko-KR";
  return "en";
}

function reportTaskIdentityRecoveryBoundary(status, promptText) {
  const language = detectPromptLanguage(promptText);
  const reason = status === "existing_key_invalid" ? "invalid" : "missing";
  const messages = {
    "zh-CN": `现有运行的任务身份密钥${reason === "invalid" ? "已损坏" : "缺失"}；为避免错误替换，已保持原运行不变。请显式恢复原密钥，或在确认放弃现有运行后重置当前 profile 的治理状态。`,
    "ja-JP": `既存実行のタスク識別キーが${reason === "invalid" ? "破損しています" : "見つかりません"}。誤った置換を防ぐため既存実行は変更していません。元のキーを明示的に復元するか、既存実行を破棄すると確認した後で現在の profile のガバナンス状態をリセットしてください。`,
    "ko-KR": `기존 실행의 작업 식별 키가 ${reason === "invalid" ? "손상되었습니다" : "없습니다"}. 잘못된 교체를 막기 위해 기존 실행을 변경하지 않았습니다. 원래 키를 명시적으로 복구하거나 기존 실행을 포기한 뒤 현재 profile의 거버넌스 상태를 재설정하세요.`,
    en: `The existing run's task identity key is ${reason}. The run was left unchanged to prevent an incorrect replacement. Explicitly restore the original key, or reset this profile's governance state only after confirming that the existing run may be abandoned.`,
  };
  process.stderr.write(
    `[meta-theory][task-identity-key-${reason}] ${messages[language] || messages.en}\n`,
  );
}

function staleMinutes() {
  const raw = Number.parseInt(process.env.META_KIM_SPINE_STALE_MINUTES || "", 10);
  return Number.isFinite(raw) && raw >= 1 ? raw : DEFAULT_STALE_MINUTES;
}

function ageMs(state) {
  const raw = state?.triggeredAt || state?.startedAt || state?.stageRuntimeControl?.createdAt;
  const time = raw ? Date.parse(raw) : Number.NaN;
  if (!Number.isFinite(time)) return Number.POSITIVE_INFINITY;
  return Date.now() - time;
}

function isObservedState(state) {
  const control = state?.stageRuntimeControl || {};
  return (
    control.activationMode === "hook_observed" ||
    control.driverMode === "hook_observed" ||
    control.hookGateMode === "advisory" ||
    state?.activationMode === "hook_observed" ||
    state?.driverMode === "hook_observed" ||
    state?.hookGateMode === "advisory"
  );
}

function isManagedStageState(state) {
  const control = state?.stageRuntimeControl || {};
  return (
    control.driverMode === "managed" ||
    control.activationMode === "managed_stage_runtime" ||
    state?.driverMode === "managed"
  );
}

function shouldReplaceActiveState(existing, promptFingerprint, { continuation, conversation }) {
  if (!existing?.active) return true;
  const incomingSession = payload?.session_id || payload?.sessionId;
  const existingSession = existing.sourceConversation?.runtime === "claude" ? existing.sourceConversation.conversationId
    : existing.stageRuntimeControl?.nativeSessionHint?.runtime === "claude" ? existing.stageRuntimeControl.nativeSessionHint.sessionId : null;
  if (sourceRuntimeFromPayload() === "claude" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(incomingSession || "")
    && existingSession && existingSession.toLowerCase() !== incomingSession.toLowerCase()) return true;
  if (existing.sourceConversation && conversation && !isSameVerifiedSourceConversation(existing, conversation)) return true;
  if (continuation) return false;

  const existingFingerprint =
    existing?.stageRuntimeControl?.promptFingerprint ||
    existing?.promptFingerprint ||
    null;
  if (existingFingerprint && existingFingerprint === promptFingerprint) return false;

  if (isObservedState(existing)) return true;

  const legacyWithoutControl = !existing.stageRuntimeControl;
  const staleCutoffMs = staleMinutes() * 60 * 1000;
  if (legacyWithoutControl && ageMs(existing) > staleCutoffMs) return true;

  return !isManagedStageState(existing) && ageMs(existing) > staleCutoffMs;
}

const NEW_HOST_TASK = /(?:新任务|换个任务|换一个任务|另一个任务|切换(?:主题|任务)|开始(?:另一|新)(?:个)?任务)|\b(?:(?:new|different|another)\s+task|switch\s+(?:the\s+)?(?:task|topic))\b/iu;

function isExplicitTaskContinuation(promptText) {
  if (NEW_HOST_TASK.test(promptText)) return false;
  return /^(?:please\s+)?(?:continue|resume)\b|\b(?:for|from)\s+(?:this|that|the previous)\s+(?:fix|change|task)\b|^(?:请)?(?:继续|接着|续跑)|(?:为|针对|基于|沿用)(?:这次|这个|刚才的)(?:修复|改动|任务)/iu.test(promptText.trim());
}

function isHostSteeringPrompt(promptText) {
  if (NEW_HOST_TASK.test(promptText)) return false;
  return CONTINUATION_REQUEST_RE.test(promptText)
    || /(?:都修复好了吗|都修好了吗|修复好了以后.{0,20}(?:提交|推送)|我要的是修好|hookprompt.{0,20}(?:没有|没).{0,20}(?:对话|显示|执行))/iu.test(promptText)
    || /(?:进度|状态)(?:怎么样|如何|到哪|怎样|呢|情况|更新)|(?:现在|目前)(?:的)?(?:进度|状态|怎么样)|(?:做到哪|做得怎么样|还没好|补充(?:一下|条件|要求)|另外要求|改成)|(?:你(?:自己|直接)|直接|赶紧)(?:给我|帮我)?(?:修(?:复|好)?|处理|解决|完成)(?:啊|吧|了|一下|[。！!]|$)|\b(?:status\s+update|progress\s+update|follow[- ]?up|additional\s+(?:constraint|requirement)|what(?:'s| is)\s+(?:the\s+)?(?:status|progress))\b/iu.test(promptText);
}

function canResumeHostCheckpoint(existing, promptText, conversation) {
  if (!existing?.active || existing.stages?.evolution?.status === "completed"
    || !isSameVerifiedSourceConversation(existing, conversation)) return false;
  return (existing.hostCheckpointRevision > 0 && isHostSteeringPrompt(promptText))
    || (conversation.runtime === "claude" && isObservedState(existing) && isExplicitTaskContinuation(promptText));
}

// ── EXECUTION_DELTA ─────────────────────────────────────────────────────────
// The block below this marker is the spine-activator's top-level flow. It is
// the only place that consumes the helpers above (isMetaTheoryTrigger,
// shouldReplaceActiveState, buildContinuationBoundary, etc.). Keep helper
// definitions and the EXECUTION_DELTA block in the same file so projection
// stays in sync; do not move shouldReplaceActiveState or its dependents
// across this boundary without re-running meta:sync + meta:validate.

function buildContinuationBoundary(previousState, promptText) {
  if (!previousState || previousState.active !== false) return null;
  if (!CONTINUATION_REQUEST_RE.test(promptText || "")) return null;

  return {
    status: "new_run_from_inactive_request",
    mode:
      previousState.deactivationReason === "session_stop"
        ? "session_stop_continuation_request"
        : "inactive_run_continuation_request",
    previousRunId: previousState.runId || null,
    previousActive: false,
    previousStage: previousState.currentStage || null,
    previousDeactivatedAt: previousState.deactivatedAt || null,
    previousDeactivationReason: previousState.deactivationReason || null,
    authority:
      "HookPrompt may preserve the user's continuation wording, but runtime state says the previous run is inactive.",
    requiredNextAction:
      "Reconcile current active-run/spine-state before claiming continuation; choose new governed run or offline audit if the previous run stopped.",
  };
}

/**
 * The spine already computes an HMAC task fingerprint on every activation, but a
 * deactivated prior run used to be discarded outright, so the next prompt about
 * the same task always minted a fresh run id. Reusing the id collapses repeated
 * prompts on one task onto one run record instead of one record per prompt.
 *
 * Reuse only applies when the prior run never produced anything. A run with
 * completed stages, worker records or a recorded blocker owns durable history,
 * and a new activation must not overwrite it.
 */
function resolveReusableRunIdentity(previous, taskFingerprint) {
  if (typeof taskFingerprint !== "string" || !taskFingerprint) return null;
  if (!previous || typeof previous !== "object") return null;
  if (previous.active !== false) return null;
  const incomingSession = payload?.session_id || payload?.sessionId;
  const previousSession = previous.sourceConversation?.runtime === "claude" ? previous.sourceConversation.conversationId
    : previous.stageRuntimeControl?.nativeSessionHint?.runtime === "claude" ? previous.stageRuntimeControl.nativeSessionHint.sessionId : null;
  if (sourceRuntimeFromPayload() === "claude" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(incomingSession || "")
    && previousSession && previousSession.toLowerCase() !== incomingSession.toLowerCase()) return null;
  if (previous.taskFingerprint !== taskFingerprint) return null;
  const runId = typeof previous.runId === "string" ? previous.runId : "";
  if (!/^meta-[a-z0-9][a-z0-9._-]{0,115}$/u.test(runId)) return null;

  const stages = previous.stages || {};
  const { substanceClass } = classifyRunSubstance({
    completed: STAGE_ORDER.filter((stage) => stages?.[stage]?.status === "completed"),
    workerLifecycle: previous.workerLifecycle,
    stageIndex: STAGE_ORDER.indexOf(previous.currentStage) + 1,
    blockedOn: previous.blockedOn,
  });
  if (substanceClass !== "activation_only") return null;

  return {
    runId,
    basis: "same_task_fingerprint_activation_only_run",
    previousStage: previous.currentStage || null,
    previousDeactivationReason: previous.deactivationReason || null,
  };
}

function startPostCopyAutoInit(root) {
  if (process.env.META_KIM_POST_COPY_AUTO === "off") return;

  const globalScriptPath = packageRoot
    ? join(packageRoot, "scripts", "project-post-copy-init.mjs")
    : null;
  const scriptPath =
    globalScriptPath && existsSync(globalScriptPath)
      ? globalScriptPath
      : existsSync(join(root, ".meta-kim", "meta-kim-post-copy.mjs"))
        ? join(root, ".meta-kim", "meta-kim-post-copy.mjs")
        : join(root, "meta-kim-post-copy.mjs");
  if (!existsSync(scriptPath)) return;

  try {
    spawnSync(process.execPath, [scriptPath, "--auto", "--project-root", root], {
      cwd: root,
      stdio: "ignore",
      timeout: 2000,
      windowsHide: true,
      env: {
        ...process.env,
        META_KIM_POST_COPY_AUTO: "1",
      },
    });
  } catch {
    // Post-copy auto-init is opportunistic. A failure here must not block
    // the meta-theory state machine from starting.
  }
}

async function ensureLiveHubOnFirstUse(root, runId = null, profile = "default") {
  if (
    process.env.META_KIM_LIVE_AUTO === "off" ||
    process.env.NODE_TEST_CONTEXT ||
    !packageRoot
  ) return null;
  const lifecycleModule = join(
    packageRoot,
    "src",
    "infrastructure",
    "live",
    "live-hub-lifecycle.mjs",
  );
  const budgetModule = join(
    packageRoot,
    "src",
    "application",
    "live",
    "live-hub-lifecycle-budget.mjs",
  );
  if (!existsSync(lifecycleModule) || !existsSync(budgetModule)) return null;
  try {
    const { ensureLiveHub } = await import(pathToFileURL(lifecycleModule).href);
    const { loadLiveHubLifecycleBudget } = await import(pathToFileURL(budgetModule).href);
    const { ensureGovernedLiveProjectRegistration, registerLiveNativeCodexBinding } = await import(
      pathToFileURL(join(packageRoot, "scripts", "project-registry.mjs")).href
    );
    const registration = await ensureGovernedLiveProjectRegistration({
      homeDir: process.env.META_KIM_LIVE_HOME,
      repoPath: root,
      runtimeFamily: "shared",
      sourceRef: "meta-kim-live-hook",
    });
    const projectRef = registration.registryStatus === "joined" || (registration.registryStatus === "known" && registration.known === true)
      ? registration.projectRef
      : null;
    const nativeThreadId = sourceRuntimeFromPayload() === "codex" ? nativeCodexLiveThreadId() : null;
    if (projectRef && nativeThreadId && typeof registerLiveNativeCodexBinding === "function") {
      await registerLiveNativeCodexBinding({ homeDir: process.env.META_KIM_LIVE_HOME, repoPath: root, profile,
        threadId: nativeThreadId, codexHome: process.env.CODEX_HOME });
    }
    const result = await ensureLiveHub({
      packageRoot,
      homeDir: process.env.META_KIM_LIVE_HOME,
      projectRef,
      runId: projectRef ? runId : null,
      profile,
      // A fresh hub child indexes every governed run before it reports ready, so
      // the fuse belongs with the other measured budgets in the live config
      // rather than in a per-platform guess here. An already-running hub is
      // reused without spawning, so this is paid at most once per session.
      timeoutMs: loadLiveHubLifecycleBudget().hookAutostartBudgetMs,
    });
    if (result?.reason === "profile_in_use") return { reason: "profile_in_use" };
    if (result?.status === "unavailable" || typeof result?.deepLink !== "string") return null;
    // A Hub root is only a directory of history, never this task's deep link.
    if (!projectRef || !runId) return null;
    const runtime = sourceRuntimeFromPayload() || "shared";
    const hostThread = nativeThreadId || verifiedConversationBinding().conversation?.conversationId || runtime;
    const requestKey = createHash("sha256").update(JSON.stringify([runtime, hostThread, projectRef, runId])).digest("hex");
    const requestDirectory = join(root, ".meta-kim", "state", profile, "live-view-requests");
    mkdirSync(requestDirectory, { recursive: true });
    try {
      writeFileSync(join(requestDirectory, `${requestKey}.json`), JSON.stringify({ state: "requested", projectRef, runId, url: result.deepLink }), { flag: "wx", encoding: "utf8" });
    } catch (error) {
      if (error.code === "EEXIST") return null;
      throw error;
    }
    return result;
  } catch {
    // Live is an optional local observation surface. Startup failure must not
    // prevent the governed run itself from starting.
    return null;
  }
}

async function emitLiveHubStartedContext(live, language = "en", state, projectRoot, { conversation, restore = false } = {}) {
  const liveContext = typeof live?.deepLink !== "string" ? "" : language === "zh-CN"
    ? `Meta_Kim Live ${live.started ? "已启动" : "已复用"}，当前任务：${live.deepLink}\n请在本轮正常会话回复中显示这条可点击链接。检查宿主实际暴露的侧栏/浏览器工具：有能力时打开或复用当前任务的侧栏视图一次，不重复开页、不抢其他任务焦点；没有工具时只显示链接。只有工具明确成功后才说已打开，queued 仍是等待打开。不要把 Hook 上下文当作业务完成证据。`
    : `Meta_Kim Live ${live.started ? "has started" : "is reused"}. Current task: ${live.deepLink}\nShow this clickable link in the normal assistant response. Inspect the host's exposed sidebar/browser tools; if supported, open or reuse this task's sidebar once without duplicate tabs or stealing another task's focus. Otherwise show the link only. Report opened only after confirmed tool success; queued is still pending. Hook context is not business-completion evidence.`;
  const runtime = sourceRuntimeFromPayload();
  const globalSkill = join(runtime === "codex" ? process.env.CODEX_HOME || join(homedir(), ".codex")
    : join(homedir(), runtime === "claude" ? ".claude" : runtime === "cursor" ? ".cursor" : ".openclaw"), "skills", "meta-theory", "SKILL.md");
  const skillPath = existsSync(globalSkill) ? globalSkill : join(packageRoot || dirname(fileURLToPath(import.meta.url)), "canonical", "skills", "meta-theory", "SKILL.md");
  const handoffOptions = { state, projectRoot, liveUnavailableReason: live?.reason, adapterPath: join(dirname(fileURLToPath(import.meta.url)), "governed-host-checkpoint.mjs"), skillPath, language };
  const full = buildGovernedHostHandoff(handoffOptions);
  const canTrackContext = runtime === "claude" && (restore || hookEventName() === "UserPromptSubmit")
    && isSameVerifiedSourceConversation(state, conversation);
  const contextHash = canTrackContext
    ? createHash("sha256").update(JSON.stringify([
      full, state.hostCheckpointRevision || 0, state.stages?.[state.currentStage]?.status,
    ])).digest("hex") : null;
  const compact = !restore && contextHash !== null && state.lastHostHandoffContextHash === contextHash;
  const additionalContext = [liveContext, compact ? buildGovernedHostHandoff({ ...handoffOptions, compact }) : full].filter(Boolean).join("\n\n");
  const isCursor =
    process.env.META_KIM_HOOK_RUNTIME === "cursor" ||
    payload?.hook_event_name === "beforeSubmitPrompt";
  const message = `${JSON.stringify(isCursor
    ? { prompt: additionalContext }
    : {
        hookSpecificOutput: {
          hookEventName: restore ? "SessionStart" : "UserPromptSubmit",
          additionalContext,
        },
      })}\n`;
  await new Promise((resolve) => process.stdout.write(message, resolve));
  if (contextHash !== null && !compact) {
    await recordHostHandoffContext(projectRoot, state, contextHash).catch(() => {});
  }
}

const activation = isMetaTheoryTrigger();
const lifecycleHook = isLifecycleHookPayload();
const restoreClaudeContext = sourceRuntimeFromPayload() === "claude" && hookEventName() === "SessionStart"
  && ["compact", "resume"].includes(payload?.source);
const rawPromptText = getRawPromptText();
if (!activation.triggered && !lifecycleHook && !restoreClaudeContext
  && !isHostSteeringPrompt(rawPromptText) && !isExplicitTaskContinuation(rawPromptText)) {
  process.exit(0);
}

const projectRoot = resolveProjectRoot({
  cwd,
  explicitDeclarations: [process.env.CLAUDE_PROJECT_DIR],
  runtimeCandidates: projectRootCandidatesFromPayload(payload),
});
if (!projectRoot) {
  // No legitimate project root (e.g. hook invoked from a temp dir with no
  // .git / project-bootstrap manifest and no valid explicit declaration). Never
  // bootstrap an arbitrary cwd — skip spine-state + post-copy projection.
  process.exit(0);
}

const activationBinding = verifiedConversationBinding();
if (restoreClaudeContext) {
  const current = await readSpineState(projectRoot);
  if (current?.active && current.stages?.evolution?.status !== "completed"
    && isSameVerifiedSourceConversation(current, activationBinding.conversation)) {
    await emitLiveHubStartedContext(null, current.latestUserInputLanguage || "en", current, projectRoot,
      { conversation: activationBinding.conversation, restore: true });
  }
  process.exit(0);
}

if (lifecycleHook) {
  startPostCopyAutoInit(projectRoot);
  await recordLifecycleHook(projectRoot);
  process.exit(0);
}

const entryClassification = classifyMetaTheoryEntry(rawPromptText);
const conversation = activationBinding.conversation;
const codex = sourceRuntimeFromPayload() === "codex";
const codexId = codex ? conversation?.conversationId : null;
const { state: rawExisting, route } = await readHostSpine(projectRoot, codexId);
// A delegated UserPromptSubmit can lack a transcript. It must neither replace
// a verified owner nor receive the owner's handoff by replaying its prompt.
if (codex && !conversation && rawExisting?.sourceConversation) process.exit(0);
const existing = rawExisting?.active ? rawExisting : null;
const continuation = canResumeHostCheckpoint(existing, rawPromptText, conversation);
if (!activation.triggered && !continuation) process.exit(0);
startPostCopyAutoInit(projectRoot);
async function promptIdentity(target) {
  const binding = await readExistingTaskIdentityBinding(projectRoot, target);
  const identity = await createProjectTaskIdentity(projectRoot, rawPromptText, {
    profile: binding.profile, requireExisting: binding.hmacBound,
  });
  if (["existing_key_missing", "existing_key_invalid"].includes(identity.status)) {
    reportTaskIdentityRecoveryBoundary(identity.status, rawPromptText);
    process.exit(0);
  }
  return { ...identity, profile: binding.profile };
}
const taskIdentity = await promptIdentity(route);
const promptFingerprint = taskIdentity.taskFingerprint;
if (existing?.active && !shouldReplaceActiveState(existing, promptFingerprint, { continuation, conversation })) {
  const existingFingerprint =
    existing?.stageRuntimeControl?.promptFingerprint ||
    existing?.promptFingerprint ||
    null;
  if (continuation && existingFingerprint !== promptFingerprint) {
    await writeSpineState(projectRoot, { ...existing,
      lastUserSteering: { taskFingerprint: promptFingerprint, receivedAt: new Date().toISOString(), kind: "same_conversation_followup", stage: existing.currentStage },
    }, { ...route, expectedRunId: existing.runId, expectedActive: true, expectedStage: existing.currentStage,
      expectedCheckpointRevision: existing.hostCheckpointRevision || 0 });
  } else if (existingFingerprint && existingFingerprint === promptFingerprint) {
    const refresh = await activateSpineState(projectRoot, existing, {
      ...route,
      expectedRunId: existing.runId || null,
      refreshExisting: true,
      verifiedConversation: conversation,
    });
    if (refresh.reason !== "same_run_refreshed") process.exit(0);
  }
  const current = await readSpineState(projectRoot, route);
  if (!current || current.runId !== existing.runId) process.exit(0);
  if (codex && current.sourceConversation && !isSameVerifiedSourceConversation(current, conversation)) process.exit(0);
  await emitLiveHubStartedContext(
    await ensureLiveHubOnFirstUse(projectRoot, existing.runId || null, taskIdentity.profile),
    detectPromptLanguage(rawPromptText),
    current,
    projectRoot,
    { conversation },
  );
  process.exit(0);
}

const reusableRunIdentity = resolveReusableRunIdentity(
  rawExisting,
  taskIdentity.taskFingerprint,
);
const state = withNativeSessionHint(createInitialState({
  taskClassification: activation.taskClassification,
  triggerReason: activation.triggerReason,
  activationMode: "hook_observed",
  driverMode: "hook_observed",
  hookGateMode: "advisory",
  promptFingerprint,
  taskFingerprint: taskIdentity.taskFingerprint,
  taskIdentitySource: taskIdentity.taskIdentitySource,
  latestUserInputLanguage: detectPromptLanguage(rawPromptText),
  factGatePolicy: "managed_gate_required_for_public_ready",
  executionLeasePolicy: "advisory_until_managed_stage_driver",
  sourceConversation: activationBinding.conversation,
  sourceRuntime: sourceRuntimeFromPayload(),
  conversationLinkRefusal: activationBinding.binding?.reason,
}));

const continuationBoundary = reusableRunIdentity
  ? null
  : buildContinuationBoundary(rawExisting, rawPromptText);
if (continuationBoundary) {
  state.continuationBoundary = continuationBoundary;
}
if (reusableRunIdentity) {
  state.runId = reusableRunIdentity.runId;
  if (state.sourceConversation) state.sourceConversation.runId = state.runId;
  state.stageRuntimeControl.runIdentityReuse = {
    basis: reusableRunIdentity.basis,
    previousStage: reusableRunIdentity.previousStage,
    previousDeactivationReason: reusableRunIdentity.previousDeactivationReason,
    previousSubstanceClass: "activation_only",
  };
}

// 命中可并行的入口信号时只标记 fanout_eligible。
// 真正的 fan_out_ready 必须由 Thinking 在形成 2+ 个安全、独立且有合并边界的
// workerTaskPacket 后再写入，入口 Hook 不能提前替 Thinking 作出派发结论。
const isFanoutActivation =
  entryClassification.signals.directParallelRequest ||
  entryClassification.signals.structuredGovernanceChainRequest ||
  entryClassification.signals.explicitMetaTheory ||
  (() => {
    const isDurableExecution = [
      "natural_language_durable_work",
      "natural_language_product_build",
      "natural_language_execution_work",
    ].includes(entryClassification.triggerReason);
    const separatorCount = (rawPromptText.match(/[、，,；;\n]/gu) || []).length;
    const numberedWorkItems = (rawPromptText.match(/(?:^|\n)\s*\d+[.)、]/gu) || []).length;
    return isDurableExecution && (separatorCount >= 3 || numberedWorkItems >= 2);
  })();
if (isFanoutActivation) {
  const linkedCommands = collectLinkedCommands(rawPromptText);
  const linkedSkills = collectLinkedSkills(rawPromptText);
  if (linkedCommands.length) state.stageRuntimeControl.linkedCommands = linkedCommands;
  if (linkedSkills.length) state.stageRuntimeControl.linkedSkills = linkedSkills;
  state.stageRuntimeControl.dispatchMode = "fanout_eligible";
  state.stageRuntimeControl.fanoutEligibilityEvidence = "prompt_signal_only";
  state.stageRuntimeControl.requiredBeforeFanOutReady = [
    "fetchRecord.capabilitySearchPerformed=true from real discovery evidence",
    "Thinking produces at least two independent workerTaskPackets with collision and merge boundaries",
  ];
  state.stageRuntimeControl.fanoutActivationSource =
    entryClassification.signals.directParallelRequest
      ? "direct_parallel_agent_request"
      : entryClassification.signals.structuredGovernanceChainRequest
        ? "structured_governance_chain_request"
        : "meta_theory_trigger_request";
}

let activationProfile = taskIdentity.profile;
let newActivation = await activateSpineState(projectRoot, state, {
  ...route,
  replaceActive: existing?.active === true,
  expectedRunId: existing?.runId || null,
});
// Two chats can both observe an empty primary before either acquires its
// activation lock. Retry only on a newly available, empty conversation route.
// Never replay a lost same-chat compare-and-swap against a newer run.
if (newActivation.reason === "authoritative_state_changed" && codexId && !route.profile) {
  const retry = await readHostSpine(projectRoot, codexId);
  if (retry.route.profile && !retry.state) {
    const identity = await promptIdentity(retry.route);
    activationProfile = identity.profile;
    state.taskFingerprint = state.stageRuntimeControl.promptFingerprint = identity.taskFingerprint;
    newActivation = await activateSpineState(projectRoot, state, retry.route);
  }
}
if (!newActivation.activated) process.exit(0);

await emitLiveHubStartedContext(
  await ensureLiveHubOnFirstUse(projectRoot, state.runId || null, activationProfile),
  detectPromptLanguage(rawPromptText),
  { ...state, profile: activationProfile },
  projectRoot,
  { conversation },
);

// ── multi-agent helpers ───────────────────────────────────────────────────────
// 1) runAutoCapabilitySearch：扫 canonical/agents/ + agent-eligibility.json，
//    返回 [{id, role, tier}]，作为 fetchRecord.capabilityMatches。
function runAutoCapabilitySearch(root) {
  const matches = [];
  if (!root) return matches;
  try {
    const eligibilityPath = join(root, "config", "capability-index", "agent-eligibility.json");
    if (existsSync(eligibilityPath)) {
      const data = JSON.parse(readFileSync(eligibilityPath, "utf8"));
      for (const tier of ["eligible", "conditional", "hard_reject"]) {
        for (const agent of data?.tiers?.[tier]?.agents || []) {
          matches.push({
            id: agent.id,
            role: agent.role || tier,
            tier,
            owns: Array.isArray(agent.owns) ? agent.owns : [],
          });
        }
      }
    }
    const agentsDir = join(root, "canonical", "agents");
    if (existsSync(agentsDir) && statSync(agentsDir).isDirectory()) {
      for (const name of readdirSync(agentsDir)) {
        if (!name.endsWith(".md")) continue;
        const id = name.replace(/\.md$/, "");
        if (!matches.some((m) => m.id === id)) {
          matches.push({ id, role: "canonical-agent", tier: "eligible", owns: [] });
        }
      }
    }
  } catch {
    // 自动 capability search 是 advisory；失败不阻塞 spine。
  }
  return matches;
}

// 2) collectLinkedCommands：从 prompt 提 /xxx slash 命令名。
function collectLinkedCommands(promptText) {
  const out = new Set();
  const matches = String(promptText || "").matchAll(LINKED_COMMAND_RE);
  for (const m of matches) out.add(m[1]);
  return [...out];
}

// 3) collectLinkedSkills：从 prompt 提 skill:xxx / skill xxx 引用。
function collectLinkedSkills(promptText) {
  const out = new Set();
  const re = new RegExp(SKILL_NAME_RE.source, "giu");
  for (const m of String(promptText || "").matchAll(re)) {
    if (m[1]) out.add(m[1]);
  }
  return [...out];
}

process.exit(0);
