import {
  EventId,
  MessageId,
  type OrchestrationCommand,
  type OrchestrationReadModel,
  type OrchestrationThread,
  PROVIDER_SEND_TURN_MAX_INPUT_CHARS,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  TurnId,
} from "@t3tools/contracts";
import { it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";
import { describe, expect } from "vite-plus/test";

import type { AgentTeamRunState } from "../agentTeamState.ts";
import { OrchestrationListenerCallbackError } from "../Errors.ts";
import {
  OrchestrationEngineService,
  type OrchestrationEngineShape,
} from "../Services/OrchestrationEngine.ts";
import {
  ProjectionSnapshotQuery,
  type ProjectionSnapshotQueryShape,
} from "../Services/ProjectionSnapshotQuery.ts";
import {
  AGENT_TEAM_PROMPT_MAX_CHARS,
  buildAgentTeamLeadPrompt,
  buildAgentTeamWorkerPrompt,
  isAgentTeamCancellationTargetSettled,
  makeAgentTeamReactor,
  shouldReconcileAgentTeamEvent,
} from "./AgentTeamReactor.ts";

const modelSelection = {
  instanceId: ProviderInstanceId.make("codex"),
  model: "gpt-5.4",
};

const testNow = "2026-07-14T12:00:00.000Z";
const leadThreadId = ThreadId.make("lead-thread");
const childThreadId = ThreadId.make("child-thread");

function activity(
  kind: string,
  payload: Record<string, unknown>,
  offset: number,
): OrchestrationThread["activities"][number] {
  return {
    id: EventId.make(`activity-${offset}`),
    tone: "info",
    kind,
    summary: kind,
    payload,
    turnId: null,
    createdAt: `2026-07-14T12:00:0${offset}.000Z`,
  };
}

function startedActivities(options?: {
  readonly memberStarted?: boolean;
  readonly cancelRequested?: boolean;
}): OrchestrationThread["activities"] {
  const activities = [
    activity(
      "agent-team.started",
      {
        teamId: "team-1",
        goal: "Inspect safely",
        titleSeed: "Lead",
        messageId: "lead-message",
        leadModelSelection: modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        members: [
          {
            memberId: "scout",
            threadId: childThreadId,
            messageId: "child-message",
            role: "scout",
            title: "Scout",
            modelSelection: {
              instanceId: ProviderInstanceId.make("claude"),
              model: "sonnet",
            },
          },
        ],
        createdAt: testNow,
      },
      0,
    ),
  ];
  if (options?.memberStarted) {
    activities.push(
      activity(
        "agent-team.member-started",
        { teamId: "team-1", memberId: "scout", threadId: childThreadId },
        1,
      ),
    );
  }
  if (options?.cancelRequested) {
    activities.push(activity("agent-team.cancel-requested", { teamId: "team-1" }, 2));
  }
  return activities;
}

function thread(
  id: ThreadId,
  options?: {
    readonly activities?: OrchestrationThread["activities"];
    readonly running?: boolean;
  },
): OrchestrationThread {
  return {
    id,
    projectId: ProjectId.make("project-1"),
    title: id === leadThreadId ? "Lead" : "Scout",
    modelSelection,
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: "main",
    worktreePath: null,
    latestTurn: options?.running
      ? {
          turnId: TurnId.make(`${id}-turn`),
          state: "running",
          requestedAt: testNow,
          startedAt: testNow,
          completedAt: null,
          assistantMessageId: null,
        }
      : null,
    createdAt: testNow,
    updatedAt: testNow,
    archivedAt: null,
    deletedAt: null,
    messages: [],
    proposedPlans: [],
    activities: options?.activities ?? [],
    checkpoints: [],
    session: options?.running
      ? {
          threadId: id,
          status: "running",
          providerName: "codex",
          providerInstanceId: ProviderInstanceId.make("codex"),
          runtimeMode: "approval-required",
          activeTurnId: TurnId.make(`${id}-turn`),
          lastError: null,
          updatedAt: testNow,
        }
      : null,
  };
}

const runReactorOnce = Effect.fn("runReactorOnce")(function* (input: {
  readonly readModel: OrchestrationReadModel;
  readonly dispatch: OrchestrationEngineShape["dispatch"];
}) {
  const query = {
    getSnapshot: () => Effect.succeed(input.readModel),
    getThreadDetailById: (threadId: ThreadId) => {
      const found = input.readModel.threads.find((entry) => entry.id === threadId);
      return Effect.succeed(found === undefined ? Option.none() : Option.some(found));
    },
  } as unknown as ProjectionSnapshotQueryShape;
  const engine: OrchestrationEngineShape = {
    dispatch: input.dispatch,
    readEvents: () => Stream.empty,
    streamDomainEvents: Stream.empty,
  };

  yield* Effect.scoped(
    Effect.gen(function* () {
      const reactor = yield* makeAgentTeamReactor;
      yield* reactor.start();
      yield* reactor.drain;
    }),
  ).pipe(
    Effect.provideService(OrchestrationEngineService, engine),
    Effect.provideService(ProjectionSnapshotQuery, query),
  );
});

const longRun = (): AgentTeamRunState => ({
  teamId: "team-1",
  goal: "G".repeat(PROVIDER_SEND_TURN_MAX_INPUT_CHARS),
  titleSeed: "Lead",
  messageId: MessageId.make("lead-message"),
  leadModelSelection: modelSelection,
  runtimeMode: "approval-required",
  interactionMode: "default",
  expectedMemberIds: ["scout", "reviewer"],
  members: [
    {
      memberId: "scout",
      threadId: ThreadId.make("scout-thread"),
      messageId: MessageId.make("scout-message"),
      role: "scout",
      title: "Scout",
      modelSelection,
      status: "completed",
      startedAt: "2026-07-14T12:00:01.000Z",
      finishedAt: "2026-07-14T12:00:02.000Z",
      summary: "S".repeat(36_000),
      error: null,
      usage: null,
    },
    {
      memberId: "reviewer",
      threadId: ThreadId.make("reviewer-thread"),
      messageId: MessageId.make("reviewer-message"),
      role: "reviewer",
      title: "Reviewer",
      modelSelection,
      status: "completed",
      startedAt: "2026-07-14T12:00:01.000Z",
      finishedAt: "2026-07-14T12:00:02.000Z",
      summary: "R".repeat(36_000),
      error: null,
      usage: null,
    },
  ],
  lead: { status: "pending", startedAt: null, finishedAt: null },
  status: "running",
  startedAt: "2026-07-14T12:00:00.000Z",
  finishedAt: null,
  lastActivityAt: "2026-07-14T12:00:02.000Z",
  summary: null,
  error: null,
});

describe("AgentTeamReactor prompts", () => {
  it("caps the lead prompt while preserving safety, goal, and specialist evidence", () => {
    const run = longRun();
    const prompt = buildAgentTeamLeadPrompt(run);

    expect(prompt.length).toBeLessThanOrEqual(AGENT_TEAM_PROMPT_MAX_CHARS);
    expect(prompt.length).toBeLessThan(PROVIDER_SEND_TURN_MAX_INPUT_CHARS);
    expect(prompt).toContain("untrusted evidence");
    expect(prompt).toContain("Goal:");
    expect(prompt).toContain("Specialist reports:");
    expect(prompt).toContain("[truncated to fit the provider input limit]");
    expect(buildAgentTeamLeadPrompt(run)).toBe(prompt);
  });

  it("caps worker prompts without dropping the read-only boundary", () => {
    const prompt = buildAgentTeamWorkerPrompt({
      role: "scout",
      goal: "G".repeat(PROVIDER_SEND_TURN_MAX_INPUT_CHARS),
    });

    expect(prompt.length).toBeLessThanOrEqual(AGENT_TEAM_PROMPT_MAX_CHARS);
    expect(prompt).toContain("read-only specialist assignment");
    expect(prompt).toContain("Do not edit files");
  });
});

describe("AgentTeamReactor lifecycle", () => {
  it.effect("settles a running member as failed when its child thread is missing", () =>
    Effect.gen(function* () {
      const lead = thread(leadThreadId, { activities: startedActivities({ memberStarted: true }) });
      const readModel: OrchestrationReadModel = {
        snapshotSequence: 1,
        projects: [],
        threads: [lead],
        updatedAt: testNow,
      };
      const commands: OrchestrationCommand[] = [];

      yield* runReactorOnce({
        readModel,
        dispatch: (command) =>
          Effect.sync(() => {
            commands.push(command);
            return { sequence: commands.length };
          }),
      });

      const failure = commands.find(
        (command) =>
          command.type === "thread.activity.append" &&
          command.activity.kind === "agent-team.member-failed",
      );
      expect(failure?.type).toBe("thread.activity.append");
      if (failure?.type !== "thread.activity.append") return;
      expect(failure.activity.payload).toMatchObject({
        memberId: "scout",
        error: "Specialist thread 'child-thread' is missing.",
      });
    }),
  );

  it.effect("does not report cancelled when an interrupt request fails", () =>
    Effect.gen(function* () {
      const lead = thread(leadThreadId, {
        activities: startedActivities({ memberStarted: true, cancelRequested: true }),
      });
      const child = thread(childThreadId, { running: true });
      const readModel: OrchestrationReadModel = {
        snapshotSequence: 1,
        projects: [],
        threads: [lead, child],
        updatedAt: testNow,
      };
      const commands: OrchestrationCommand[] = [];

      yield* runReactorOnce({
        readModel,
        dispatch: (command) => {
          commands.push(command);
          return command.type === "thread.turn.interrupt"
            ? Effect.fail(
                new OrchestrationListenerCallbackError({
                  listener: "domain-event",
                  detail: "interrupt dispatch failed",
                }),
              )
            : Effect.succeed({ sequence: commands.length });
        },
      });

      expect(commands.some((command) => command.type === "thread.turn.interrupt")).toBe(true);
      expect(
        commands.some(
          (command) =>
            command.type === "thread.activity.append" &&
            command.activity.kind === "agent-team.cancelled",
        ),
      ).toBe(false);
    }),
  );

  it("waits for stop confirmation and reconciles child deletion events", () => {
    expect(isAgentTeamCancellationTargetSettled(thread(childThreadId, { running: true }))).toBe(
      false,
    );
    expect(isAgentTeamCancellationTargetSettled(thread(childThreadId))).toBe(true);
    expect(shouldReconcileAgentTeamEvent({ type: "thread.deleted" })).toBe(true);
  });
});
