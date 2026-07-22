import {
  MessageId,
  ModelSelection,
  ProviderInstanceId,
  ThreadId,
  ThreadTokenUsageSnapshot,
  type ModelSelection as ModelSelectionType,
  type OrchestrationThreadActivity,
  type ProviderInteractionMode,
  type RuntimeMode,
  type ThreadTokenUsageSnapshot as ThreadTokenUsageSnapshotType,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import * as DateTime from "effect/DateTime";

export const AGENT_TEAM_ACTIVITY_KINDS = [
  "agent-team.started",
  "agent-team.member-started",
  "agent-team.member-completed",
  "agent-team.member-failed",
  "agent-team.lead-started",
  "agent-team.cancel-requested",
  "agent-team.cancelled",
  "agent-team.completed",
  "agent-team.failed",
] as const;

export type AgentTeamActivityKind = (typeof AGENT_TEAM_ACTIVITY_KINDS)[number];
export type AgentTeamMemberRole = "scout" | "reviewer";
export type AgentTeamMemberStatus = "pending" | "running" | "completed" | "failed";
export type AgentTeamLeadStatus = "pending" | "running" | "completed" | "failed" | "cancelled";
export type AgentTeamRunStatus = "running" | "cancelling" | "completed" | "failed" | "cancelled";
export type AgentTeamTerminalStatus = "completed" | "failed" | "cancelled";

export interface AgentTeamMemberState {
  readonly memberId: string;
  readonly threadId: ThreadId | null;
  readonly messageId: MessageId | null;
  readonly role: AgentTeamMemberRole | null;
  readonly title: string | null;
  readonly modelSelection: ModelSelectionType | null;
  readonly status: AgentTeamMemberStatus;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly summary: string | null;
  readonly error: string | null;
  readonly usage: ThreadTokenUsageSnapshotType | null;
}

export interface AgentTeamLeadState {
  readonly status: AgentTeamLeadStatus;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface AgentTeamRunState {
  readonly teamId: string;
  readonly goal: string;
  readonly titleSeed: string;
  readonly messageId: MessageId;
  readonly leadModelSelection: ModelSelectionType;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly expectedMemberIds: ReadonlyArray<string>;
  readonly members: ReadonlyArray<AgentTeamMemberState>;
  readonly lead: AgentTeamLeadState;
  readonly status: AgentTeamRunStatus;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly lastActivityAt: string;
  readonly summary: string | null;
  readonly error: string | null;
}

interface AgentTeamMemberPlan {
  readonly memberId: string;
  readonly threadId: ThreadId;
  readonly messageId: MessageId;
  readonly role: AgentTeamMemberRole;
  readonly title: string;
  readonly modelSelection: ModelSelectionType;
}

interface AgentTeamStartedPayload {
  readonly teamId: string;
  readonly goal: string;
  readonly titleSeed: string;
  readonly messageId: MessageId;
  readonly leadModelSelection: ModelSelectionType;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly members: ReadonlyArray<AgentTeamMemberPlan>;
  readonly expectedMemberIds: ReadonlyArray<string>;
  readonly createdAt: string;
}

interface AgentTeamMemberEventPayload {
  readonly teamId: string;
  readonly memberId: string;
  readonly threadId: ThreadId;
  readonly summary: string | null;
  readonly error: string | null;
  readonly usage: ThreadTokenUsageSnapshotType | null;
}

interface AgentTeamEventPayload {
  readonly teamId: string;
  readonly summary: string | null;
  readonly error: string | null;
}

const isModelSelection = Schema.is(ModelSelection);
const isThreadTokenUsageSnapshot = Schema.is(ThreadTokenUsageSnapshot);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function optionalString(value: unknown): string | null {
  return nonEmptyString(value) ?? null;
}

function parseModelSelection(value: unknown): ModelSelectionType | undefined {
  if (!isModelSelection(value)) return undefined;
  return {
    instanceId: ProviderInstanceId.make(value.instanceId),
    model: value.model,
    ...(value.options === undefined
      ? {}
      : { options: value.options.map((option) => ({ ...option })) }),
  };
}

function parseTokenUsage(value: unknown): ThreadTokenUsageSnapshotType | null {
  if (!isThreadTokenUsageSnapshot(value)) return null;
  return { ...value };
}

function parseRuntimeMode(value: unknown): RuntimeMode | undefined {
  switch (value) {
    case "approval-required":
    case "auto-accept-edits":
    case "full-access":
      return value;
    default:
      return undefined;
  }
}

function parseInteractionMode(value: unknown): ProviderInteractionMode | undefined {
  return value === "default" || value === "plan" ? value : undefined;
}

function parseMemberRole(value: unknown): AgentTeamMemberRole | undefined {
  return value === "scout" || value === "reviewer" ? value : undefined;
}

function parseMemberPlan(value: unknown): AgentTeamMemberPlan | undefined {
  if (!isRecord(value)) return undefined;
  const memberId = nonEmptyString(value.memberId);
  const threadId = nonEmptyString(value.threadId);
  const messageId = nonEmptyString(value.messageId);
  const role = parseMemberRole(value.role);
  const title = nonEmptyString(value.title);
  const modelSelection = parseModelSelection(value.modelSelection);
  if (!memberId || !threadId || !messageId || !role || !title || !modelSelection) {
    return undefined;
  }
  return {
    memberId,
    threadId: ThreadId.make(threadId),
    messageId: MessageId.make(messageId),
    role,
    title,
    modelSelection,
  };
}

function uniqueStrings(value: unknown): ReadonlyArray<string> {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const entry of value) {
    const parsed = nonEmptyString(entry);
    if (parsed) unique.add(parsed);
  }
  return [...unique];
}

function parseStartedPayload(
  value: unknown,
  activityCreatedAt: string,
): AgentTeamStartedPayload | undefined {
  if (!isRecord(value)) return undefined;
  const teamId = nonEmptyString(value.teamId);
  const goal = nonEmptyString(value.goal);
  const titleSeed = nonEmptyString(value.titleSeed);
  const messageId = nonEmptyString(value.messageId);
  const leadModelSelection = parseModelSelection(value.leadModelSelection);
  const runtimeMode = parseRuntimeMode(value.runtimeMode);
  const interactionMode = parseInteractionMode(value.interactionMode);
  if (
    !teamId ||
    !goal ||
    !titleSeed ||
    !messageId ||
    !leadModelSelection ||
    !runtimeMode ||
    !interactionMode
  ) {
    return undefined;
  }

  const members: AgentTeamMemberPlan[] = [];
  const seenMembers = new Set<string>();
  const seenThreads = new Set<string>();
  if (Array.isArray(value.members)) {
    for (const rawMember of value.members) {
      const member = parseMemberPlan(rawMember);
      if (!member || seenMembers.has(member.memberId) || seenThreads.has(String(member.threadId))) {
        continue;
      }
      seenMembers.add(member.memberId);
      seenThreads.add(String(member.threadId));
      members.push(member);
    }
  }

  const expectedMemberIds = members.map((member) => member.memberId);
  for (const memberId of uniqueStrings(value.expectedMemberIds)) {
    if (!seenMembers.has(memberId)) {
      seenMembers.add(memberId);
      expectedMemberIds.push(memberId);
    }
  }

  return {
    teamId,
    goal,
    titleSeed,
    messageId: MessageId.make(messageId),
    leadModelSelection,
    runtimeMode,
    interactionMode,
    members,
    expectedMemberIds,
    createdAt: nonEmptyString(value.createdAt) ?? activityCreatedAt,
  };
}

function parseMemberEventPayload(value: unknown): AgentTeamMemberEventPayload | undefined {
  if (!isRecord(value)) return undefined;
  const teamId = nonEmptyString(value.teamId);
  const memberId = nonEmptyString(value.memberId);
  const threadId = nonEmptyString(value.threadId);
  if (!teamId || !memberId || !threadId) return undefined;
  return {
    teamId,
    memberId,
    threadId: ThreadId.make(threadId),
    summary: optionalString(value.summary),
    error: optionalString(value.error),
    usage: parseTokenUsage(value.usage),
  };
}

function parseTeamEventPayload(value: unknown): AgentTeamEventPayload | undefined {
  if (!isRecord(value)) return undefined;
  const teamId = nonEmptyString(value.teamId);
  if (!teamId) return undefined;
  return {
    teamId,
    summary: optionalString(value.summary),
    error: optionalString(value.error),
  };
}

function pendingMember(memberId: string): AgentTeamMemberState {
  return {
    memberId,
    threadId: null,
    messageId: null,
    role: null,
    title: null,
    modelSelection: null,
    status: "pending",
    startedAt: null,
    finishedAt: null,
    summary: null,
    error: null,
    usage: null,
  };
}

function plannedMember(member: AgentTeamMemberPlan): AgentTeamMemberState {
  return {
    ...pendingMember(member.memberId),
    threadId: member.threadId,
    messageId: member.messageId,
    role: member.role,
    title: member.title,
    modelSelection: member.modelSelection,
  };
}

function initialRun(payload: AgentTeamStartedPayload): AgentTeamRunState {
  const plannedById = new Map(payload.members.map((member) => [member.memberId, member] as const));
  return {
    teamId: payload.teamId,
    goal: payload.goal,
    titleSeed: payload.titleSeed,
    messageId: payload.messageId,
    leadModelSelection: payload.leadModelSelection,
    runtimeMode: payload.runtimeMode,
    interactionMode: payload.interactionMode,
    expectedMemberIds: payload.expectedMemberIds,
    members: payload.expectedMemberIds.map((memberId) => {
      const plan = plannedById.get(memberId);
      return plan ? plannedMember(plan) : pendingMember(memberId);
    }),
    lead: {
      status: "pending",
      startedAt: null,
      finishedAt: null,
    },
    status: "running",
    startedAt: payload.createdAt,
    finishedAt: null,
    lastActivityAt: payload.createdAt,
    summary: null,
    error: null,
  };
}

function activityTimestamp(activity: OrchestrationThreadActivity): number {
  const parsed = Date.parse(activity.createdAt);
  return Number.isFinite(parsed) ? parsed : Number.MIN_SAFE_INTEGER;
}

function orderedAgentTeamActivities(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): ReadonlyArray<OrchestrationThreadActivity> {
  return activities
    .map((activity, index) => ({ activity, index }))
    .sort((left, right) => {
      if (left.activity.sequence !== undefined && right.activity.sequence !== undefined) {
        const sequenceDelta = left.activity.sequence - right.activity.sequence;
        if (sequenceDelta !== 0) return sequenceDelta;
      }
      const timeDelta = activityTimestamp(left.activity) - activityTimestamp(right.activity);
      if (timeDelta !== 0) return timeDelta;
      return left.index - right.index;
    })
    .map(({ activity }) => activity);
}

function updateMember(
  run: AgentTeamRunState,
  payload: AgentTeamMemberEventPayload,
  activity: OrchestrationThreadActivity,
  status: Exclude<AgentTeamMemberStatus, "pending">,
): AgentTeamRunState {
  if (isTerminalAgentTeamRun(run)) return run;
  if (run.status === "cancelling" && status === "running") return run;
  let memberIndex = run.members.findIndex((member) => member.memberId === payload.memberId);
  if (memberIndex < 0 && run.expectedMemberIds.length > 0) return run;

  const members = [...run.members];
  if (memberIndex < 0) {
    memberIndex = members.length;
    members.push(pendingMember(payload.memberId));
  }
  const current = members[memberIndex]!;
  if (current.threadId !== null && current.threadId !== payload.threadId) return run;
  if (status === "running" && (current.status === "completed" || current.status === "failed")) {
    return run;
  }

  members[memberIndex] = {
    ...current,
    threadId: payload.threadId,
    status,
    startedAt: current.startedAt ?? activity.createdAt,
    finishedAt: status === "running" ? null : activity.createdAt,
    summary: status === "running" ? current.summary : payload.summary,
    error: status === "failed" ? payload.error : null,
    usage: payload.usage ?? current.usage,
  };

  return {
    ...run,
    expectedMemberIds:
      run.expectedMemberIds.length === 0
        ? [...run.expectedMemberIds, payload.memberId]
        : run.expectedMemberIds,
    members,
    lastActivityAt: activity.createdAt,
  };
}

function updateLeadStarted(
  run: AgentTeamRunState,
  activity: OrchestrationThreadActivity,
): AgentTeamRunState {
  if (run.status !== "running" || run.lead.status !== "pending") return run;
  return {
    ...run,
    lead: {
      status: "running",
      startedAt: activity.createdAt,
      finishedAt: null,
    },
    lastActivityAt: activity.createdAt,
  };
}

function updateRunTerminal(
  run: AgentTeamRunState,
  payload: AgentTeamEventPayload,
  activity: OrchestrationThreadActivity,
  status: AgentTeamTerminalStatus,
): AgentTeamRunState {
  if (isTerminalAgentTeamRun(run)) return run;
  return {
    ...run,
    status,
    lead:
      run.lead.status === "running"
        ? {
            ...run.lead,
            status,
            finishedAt: activity.createdAt,
          }
        : run.lead,
    finishedAt: activity.createdAt,
    lastActivityAt: activity.createdAt,
    summary: payload.summary,
    error: status === "failed" ? payload.error : null,
  };
}

export function nextAgentTeamActivityTimestamp(now: string, previous: string): string {
  const nowMillis = Date.parse(now);
  const previousMillis = Date.parse(previous);
  if (!Number.isFinite(previousMillis) || nowMillis > previousMillis) return now;
  return DateTime.formatIso(DateTime.add(DateTime.makeUnsafe(previous), { milliseconds: 1 }));
}

function updateCancelRequested(
  run: AgentTeamRunState,
  payload: AgentTeamEventPayload,
  activity: OrchestrationThreadActivity,
): AgentTeamRunState {
  if (isTerminalAgentTeamRun(run)) return run;
  return {
    ...run,
    status: "cancelling",
    lastActivityAt: activity.createdAt,
    summary: payload.summary ?? run.summary,
    error: null,
  };
}

export function deriveAgentTeamRuns(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): ReadonlyArray<AgentTeamRunState> {
  const runs = new Map<string, AgentTeamRunState>();
  for (const activity of orderedAgentTeamActivities(activities)) {
    switch (activity.kind) {
      case "agent-team.started": {
        const payload = parseStartedPayload(activity.payload, activity.createdAt);
        if (payload && !runs.has(payload.teamId)) runs.set(payload.teamId, initialRun(payload));
        break;
      }
      case "agent-team.member-started":
      case "agent-team.member-completed":
      case "agent-team.member-failed": {
        const payload = parseMemberEventPayload(activity.payload);
        if (!payload) break;
        const run = runs.get(payload.teamId);
        if (!run) break;
        const status =
          activity.kind === "agent-team.member-started"
            ? "running"
            : activity.kind === "agent-team.member-completed"
              ? "completed"
              : "failed";
        runs.set(payload.teamId, updateMember(run, payload, activity, status));
        break;
      }
      case "agent-team.lead-started": {
        const payload = parseTeamEventPayload(activity.payload);
        if (!payload) break;
        const run = runs.get(payload.teamId);
        if (run) runs.set(payload.teamId, updateLeadStarted(run, activity));
        break;
      }
      case "agent-team.cancel-requested": {
        const payload = parseTeamEventPayload(activity.payload);
        if (!payload) break;
        const run = runs.get(payload.teamId);
        if (run) runs.set(payload.teamId, updateCancelRequested(run, payload, activity));
        break;
      }
      case "agent-team.cancelled":
      case "agent-team.completed":
      case "agent-team.failed": {
        const payload = parseTeamEventPayload(activity.payload);
        if (!payload) break;
        const run = runs.get(payload.teamId);
        if (!run) break;
        runs.set(
          payload.teamId,
          updateRunTerminal(
            run,
            payload,
            activity,
            activity.kind === "agent-team.completed"
              ? "completed"
              : activity.kind === "agent-team.cancelled"
                ? "cancelled"
                : "failed",
          ),
        );
        break;
      }
    }
  }
  return [...runs.values()];
}

export function findAgentTeamRun(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
  teamId: string,
): AgentTeamRunState | undefined {
  const normalizedTeamId = nonEmptyString(teamId);
  if (!normalizedTeamId) return undefined;
  return deriveAgentTeamRuns(activities).find((run) => run.teamId === normalizedTeamId);
}

export function isTerminalAgentTeamWorker(member: AgentTeamMemberState): boolean {
  return member.status === "completed" || member.status === "failed";
}

export function isTerminalAgentTeamRun(run: AgentTeamRunState): boolean {
  return run.status === "completed" || run.status === "failed" || run.status === "cancelled";
}

export function terminalAgentTeamWorkers(
  run: AgentTeamRunState,
): ReadonlyArray<AgentTeamMemberState> {
  return run.members.filter(isTerminalAgentTeamWorker);
}

export function areAgentTeamWorkersTerminal(run: AgentTeamRunState): boolean {
  if (run.expectedMemberIds.length === 0) return false;
  const membersById = new Map(run.members.map((member) => [member.memberId, member] as const));
  return run.expectedMemberIds.every((memberId) => {
    const member = membersById.get(memberId);
    return member !== undefined && isTerminalAgentTeamWorker(member);
  });
}

export function shouldStartAgentTeamLead(run: AgentTeamRunState): boolean {
  return (
    run.status === "running" && run.lead.status === "pending" && areAgentTeamWorkersTerminal(run)
  );
}

export function latestThreadTokenUsage(
  activities: ReadonlyArray<OrchestrationThreadActivity>,
): ThreadTokenUsageSnapshotType | undefined {
  let latest: ThreadTokenUsageSnapshotType | undefined;
  for (const activity of orderedAgentTeamActivities(activities)) {
    if (activity.kind !== "context-window.updated") continue;
    const candidate =
      isRecord(activity.payload) && "usage" in activity.payload
        ? activity.payload.usage
        : activity.payload;
    const parsed = parseTokenUsage(candidate);
    if (parsed) latest = parsed;
  }
  return latest;
}
