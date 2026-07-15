import type { OrchestrationThreadActivity } from "@t3tools/contracts";

import type {
  AgentTeamMemberStatus,
  AgentTeamRun,
  AgentTeamRunStatus,
} from "./components/AgentTeamPanel";

type AgentTeamRole = "scout" | "reviewer";

interface ModelSelectionView {
  readonly instanceId: string;
  readonly model: string;
}

interface MemberViewState {
  readonly memberId: string;
  readonly threadId: string;
  readonly role: AgentTeamRole;
  readonly title: string;
  readonly modelSelection: ModelSelectionView;
  status: AgentTeamMemberStatus;
  startedAt: string | null;
  finishedAt: string | null;
  tokens: number | null;
}

interface RunViewState {
  readonly teamId: string;
  readonly goal: string;
  readonly title: string;
  readonly leadModelSelection: ModelSelectionView;
  readonly members: MemberViewState[];
  readonly startedAt: string;
  status: AgentTeamRunStatus;
  leadStatus: AgentTeamMemberStatus;
  finishedAt: string | null;
}

export interface AgentTeamPresentationOptions {
  readonly leadThreadId: string;
  readonly leadLabel?: string;
  readonly providerLabels?: Readonly<Record<string, string>>;
  readonly nowMs?: number;
}

export interface PresentedAgentTeamRun {
  readonly run: AgentTeamRun;
  readonly goal: string;
  readonly title: string;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function modelSelection(value: unknown): ModelSelectionView | null {
  if (!isRecord(value)) return null;
  const instanceId = nonEmptyString(value.instanceId);
  const model = nonEmptyString(value.model);
  return instanceId && model ? { instanceId, model } : null;
}

function memberRole(value: unknown): AgentTeamRole | null {
  return value === "scout" || value === "reviewer" ? value : null;
}

function memberPlan(value: unknown): MemberViewState | null {
  if (!isRecord(value)) return null;
  const memberId = nonEmptyString(value.memberId);
  const threadId = nonEmptyString(value.threadId);
  const role = memberRole(value.role);
  const title = nonEmptyString(value.title);
  const selection = modelSelection(value.modelSelection);
  if (!memberId || !threadId || !role || !title || !selection) return null;

  return {
    memberId,
    threadId,
    role,
    title,
    modelSelection: selection,
    status: "queued",
    startedAt: null,
    finishedAt: null,
    tokens: null,
  };
}

function startedRun(value: unknown, activityCreatedAt: string): RunViewState | null {
  if (!isRecord(value)) return null;
  const teamId = nonEmptyString(value.teamId);
  const goal = nonEmptyString(value.goal);
  const title = nonEmptyString(value.titleSeed);
  const leadModelSelection = modelSelection(value.leadModelSelection);
  if (!teamId || !goal || !title || !leadModelSelection || !Array.isArray(value.members)) {
    return null;
  }

  const members: MemberViewState[] = [];
  const seenMemberIds = new Set<string>();
  const seenThreadIds = new Set<string>();
  for (const rawMember of value.members) {
    const member = memberPlan(rawMember);
    if (!member || seenMemberIds.has(member.memberId) || seenThreadIds.has(member.threadId)) {
      continue;
    }
    seenMemberIds.add(member.memberId);
    seenThreadIds.add(member.threadId);
    members.push(member);
  }
  if (members.length === 0) return null;

  return {
    teamId,
    goal,
    title,
    leadModelSelection,
    members,
    startedAt: nonEmptyString(value.createdAt) ?? activityCreatedAt,
    status: "running",
    leadStatus: "queued",
    finishedAt: null,
  };
}

function teamIdFromPayload(value: unknown): string | null {
  return isRecord(value) ? nonEmptyString(value.teamId) : null;
}

function activityTime(activity: OrchestrationThreadActivity): number {
  const parsed = Date.parse(activity.createdAt);
  return Number.isFinite(parsed) ? parsed : Number.MIN_SAFE_INTEGER;
}

function orderedActivities(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): ReadonlyArray<OrchestrationThreadActivity> {
  return activities
    .map((activity, index) => ({ activity, index }))
    .sort((left, right) => {
      const timeDelta = activityTime(left.activity) - activityTime(right.activity);
      if (timeDelta !== 0) return timeDelta;
      const sequenceDelta = (left.activity.sequence ?? -1) - (right.activity.sequence ?? -1);
      return sequenceDelta !== 0 ? sequenceDelta : left.index - right.index;
    })
    .map(({ activity }) => activity);
}

function isTerminal(status: AgentTeamRunStatus): boolean {
  return status === "completed" || status === "failed" || status === "cancelled";
}

function tokenCount(value: unknown): number | null {
  if (!isRecord(value)) return null;
  for (const candidate of [value.totalProcessedTokens, value.usedTokens]) {
    if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0) {
      return candidate;
    }
  }
  return null;
}

function updateMember(
  run: RunViewState,
  activity: OrchestrationThreadActivity,
  status: "running" | "completed" | "failed",
): void {
  if (isTerminal(run.status) || !isRecord(activity.payload)) return;
  if (run.status === "waiting" && status === "running") return;

  const memberId = nonEmptyString(activity.payload.memberId);
  const threadId = nonEmptyString(activity.payload.threadId);
  if (!memberId || !threadId) return;
  const member = run.members.find((candidate) => candidate.memberId === memberId);
  if (!member || member.threadId !== threadId) return;
  if (status === "running" && (member.status === "completed" || member.status === "failed")) {
    return;
  }

  member.status = status;
  member.startedAt ??= activity.createdAt;
  member.finishedAt = status === "running" ? null : activity.createdAt;
  member.tokens = tokenCount(activity.payload.usage) ?? member.tokens;
}

function applyActivity(
  runs: Map<string, RunViewState>,
  activity: OrchestrationThreadActivity,
): void {
  if (activity.kind === "agent-team.started") {
    const run = startedRun(activity.payload, activity.createdAt);
    if (run && !runs.has(run.teamId)) runs.set(run.teamId, run);
    return;
  }

  const teamId = teamIdFromPayload(activity.payload);
  if (!teamId) return;
  const run = runs.get(teamId);
  if (!run) return;

  switch (activity.kind) {
    case "agent-team.member-started":
      updateMember(run, activity, "running");
      break;
    case "agent-team.member-completed":
      updateMember(run, activity, "completed");
      break;
    case "agent-team.member-failed":
      updateMember(run, activity, "failed");
      break;
    case "agent-team.lead-started":
      if (run.status === "running" && run.leadStatus === "queued") {
        run.leadStatus = "running";
      }
      break;
    case "agent-team.cancel-requested":
      if (!isTerminal(run.status)) run.status = "waiting";
      break;
    case "agent-team.completed":
    case "agent-team.failed":
    case "agent-team.cancelled": {
      const status = activity.kind.slice("agent-team.".length) as
        | "completed"
        | "failed"
        | "cancelled";
      run.status = status;
      run.finishedAt = activity.createdAt;
      run.leadStatus = status;
      if (status === "cancelled") {
        for (const member of run.members) {
          if (member.status === "completed" || member.status === "failed") continue;
          member.status = "cancelled";
          member.finishedAt = activity.createdAt;
        }
      }
      break;
    }
  }
}

function elapsedMs(
  startedAt: string | null,
  finishedAt: string | null,
  nowMs: number,
): number | null {
  if (!startedAt) return null;
  const start = Date.parse(startedAt);
  const finish = finishedAt ? Date.parse(finishedAt) : nowMs;
  if (!Number.isFinite(start) || !Number.isFinite(finish)) return null;
  return Math.max(0, finish - start);
}

function presentRun(
  state: RunViewState,
  options: AgentTeamPresentationOptions,
): PresentedAgentTeamRun {
  const nowMs = options.nowMs ?? Date.now();
  return {
    goal: state.goal,
    title: state.title,
    startedAt: state.startedAt,
    finishedAt: state.finishedAt,
    run: {
      id: state.teamId,
      status: state.status,
      lead: {
        id: options.leadThreadId,
        label: options.leadLabel ?? "SLATE Lead",
        model: state.leadModelSelection.model,
        status: state.leadStatus,
      },
      workers: state.members.map((member) => ({
        id: member.threadId,
        role: member.role,
        title: member.title,
        provider:
          options.providerLabels?.[member.modelSelection.instanceId] ??
          member.modelSelection.instanceId,
        model: member.modelSelection.model,
        status: member.status,
        elapsedMs: elapsedMs(member.startedAt, member.finishedAt, nowMs),
        tokens: member.tokens,
      })),
    },
  };
}

/** Converts persisted orchestration activities into panel-ready runs, newest first. */
export function deriveAgentTeamPanelRuns(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
  options: AgentTeamPresentationOptions,
): ReadonlyArray<PresentedAgentTeamRun> {
  const runs = new Map<string, RunViewState>();
  for (const activity of orderedActivities(activities)) applyActivity(runs, activity);

  return [...runs.values()]
    .sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt))
    .map((run) => presentRun(run, options));
}

export function selectLatestAgentTeamPanelRun(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
  options: AgentTeamPresentationOptions,
): PresentedAgentTeamRun | null {
  return deriveAgentTeamPanelRuns(activities, options)[0] ?? null;
}

/** Keeps internal specialist context out of the visible user-message bubble. */
export function deriveAgentTeamGoalByMessageId(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): ReadonlyMap<string, string> {
  const goals = new Map<string, string>();
  for (const activity of orderedActivities(activities)) {
    if (activity.kind !== "agent-team.started" || !isRecord(activity.payload)) continue;
    const messageId = nonEmptyString(activity.payload.messageId);
    const goal = nonEmptyString(activity.payload.goal);
    if (messageId && goal) goals.set(messageId, goal);
  }
  return goals;
}
