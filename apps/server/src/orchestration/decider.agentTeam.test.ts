import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import {
  AgentTeamId,
  AgentTeamMemberId,
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  EventId,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type AgentTeamStartCommand,
  type OrchestrationReadModel,
  type OrchestrationThreadActivity,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import { decideOrchestrationCommand } from "./decider.ts";
import { createEmptyReadModel, projectEvent } from "./projector.ts";

const now = "2026-07-14T12:00:00.000Z";
const leadThreadId = ThreadId.make("agent-team-lead");

const model = (instanceId: string, name: string) => ({
  instanceId: ProviderInstanceId.make(instanceId),
  model: name,
});

const startCommand = (overrides: Partial<AgentTeamStartCommand> = {}): AgentTeamStartCommand => ({
  type: "agent-team.start",
  commandId: CommandId.make("start-team-1"),
  threadId: leadThreadId,
  teamId: AgentTeamId.make("team-1"),
  goal: "Inspect the provider architecture.",
  titleSeed: "Provider architecture",
  messageId: MessageId.make("lead-team-1"),
  leadModelSelection: model("codex", "gpt-5.4"),
  runtimeMode: "approval-required",
  interactionMode: "default",
  members: [
    {
      memberId: AgentTeamMemberId.make("scout"),
      threadId: ThreadId.make("team-1-scout"),
      messageId: MessageId.make("team-1-scout-message"),
      role: "scout",
      title: "Scout",
      modelSelection: model("claude", "haiku"),
    },
    {
      memberId: AgentTeamMemberId.make("reviewer"),
      threadId: ThreadId.make("team-1-reviewer"),
      messageId: MessageId.make("team-1-reviewer-message"),
      role: "reviewer",
      title: "Reviewer",
      modelSelection: model("claude", "sonnet"),
    },
  ],
  createdAt: now,
  ...overrides,
});

const seedReadModel = Effect.gen(function* () {
  const initial = createEmptyReadModel(now);
  const withProject = yield* projectEvent(initial, {
    sequence: 1,
    eventId: EventId.make("project-created"),
    aggregateKind: "project",
    aggregateId: ProjectId.make("project-1"),
    type: "project.created",
    occurredAt: now,
    commandId: CommandId.make("create-project"),
    causationEventId: null,
    correlationId: CommandId.make("create-project"),
    metadata: {},
    payload: {
      projectId: ProjectId.make("project-1"),
      title: "Project",
      workspaceRoot: "/tmp/project",
      defaultModelSelection: null,
      scripts: [],
      createdAt: now,
      updatedAt: now,
    },
  });
  return yield* projectEvent(withProject, {
    sequence: 2,
    eventId: EventId.make("lead-created"),
    aggregateKind: "thread",
    aggregateId: leadThreadId,
    type: "thread.created",
    occurredAt: now,
    commandId: CommandId.make("create-lead"),
    causationEventId: null,
    correlationId: CommandId.make("create-lead"),
    metadata: {},
    payload: {
      threadId: leadThreadId,
      projectId: ProjectId.make("project-1"),
      title: "Lead",
      modelSelection: model("codex", "gpt-5.4"),
      interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
      runtimeMode: "approval-required",
      branch: null,
      worktreePath: null,
      createdAt: now,
      updatedAt: now,
    },
  });
});

function appendActivity(
  readModel: OrchestrationReadModel,
  activity: OrchestrationThreadActivity,
): OrchestrationReadModel {
  return {
    ...readModel,
    threads: readModel.threads.map((thread) =>
      thread.id === leadThreadId
        ? { ...thread, activities: [...thread.activities, activity] }
        : thread,
    ),
  };
}

interface ActivityAppendedEvent {
  readonly type: "thread.activity-appended";
  readonly occurredAt: string;
  readonly payload: { readonly activity: OrchestrationThreadActivity };
}

function activityEvent(result: unknown): ActivityAppendedEvent {
  const event = Array.isArray(result) ? result[0] : result;
  if (!event || typeof event !== "object" || !("type" in event)) {
    throw new Error("Expected an orchestration event.");
  }
  if ((event as { readonly type: unknown }).type !== "thread.activity-appended") {
    throw new Error("Expected thread.activity-appended.");
  }
  return event as ActivityAppendedEvent;
}

it.layer(NodeServices.layer)("agent-team decider", (it) => {
  it.effect("starts a team with server-ordered activity time", () =>
    Effect.gen(function* () {
      const readModel = yield* seedReadModel;
      const command = startCommand({ createdAt: "2099-01-01T00:00:00.000Z" });
      const event = activityEvent(yield* decideOrchestrationCommand({ command, readModel }));

      expect(event.type).toBe("thread.activity-appended");
      expect(event.payload.activity.kind).toBe("agent-team.started");
      expect(event.payload.activity.createdAt).toBe(event.occurredAt);
      expect(event.payload.activity.createdAt).not.toBe(command.createdAt);
    }),
  );

  it.effect("rejects reusing an existing child thread", () =>
    Effect.gen(function* () {
      const readModel = yield* seedReadModel;
      const lead = readModel.threads[0]!;
      const withExistingChild = {
        ...readModel,
        threads: [...readModel.threads, { ...lead, id: ThreadId.make("team-1-scout") }],
      };

      const error = yield* Effect.flip(
        decideOrchestrationCommand({ command: startCommand(), readModel: withExistingChild }),
      );
      expect(error.message).toContain("already exists");
    }),
  );

  it.effect("rejects a worker using the lead model pair", () =>
    Effect.gen(function* () {
      const readModel = yield* seedReadModel;
      const command = startCommand();
      const error = yield* Effect.flip(
        decideOrchestrationCommand({
          command: {
            ...command,
            members: [
              { ...command.members[0]!, modelSelection: command.leadModelSelection },
              command.members[1]!,
            ],
          },
          readModel,
        }),
      );

      expect(error.message).toContain("lead and members");
      expect(error.message).toContain("model selections");
    }),
  );

  it.effect("rejects repeated and terminal cancellation", () =>
    Effect.gen(function* () {
      const readModel = yield* seedReadModel;
      const started = activityEvent(
        yield* decideOrchestrationCommand({ command: startCommand(), readModel }),
      );
      const active = appendActivity(readModel, started.payload.activity);
      const cancelCommand = {
        type: "agent-team.cancel" as const,
        commandId: CommandId.make("cancel-team-1"),
        threadId: leadThreadId,
        teamId: AgentTeamId.make("team-1"),
        createdAt: now,
      };
      const cancel = activityEvent(
        yield* decideOrchestrationCommand({ command: cancelCommand, readModel: active }),
      );
      expect(Date.parse(cancel.payload.activity.createdAt)).toBeGreaterThan(
        Date.parse(started.payload.activity.createdAt),
      );

      const cancelling = appendActivity(active, cancel.payload.activity);
      const repeatedError = yield* Effect.flip(
        decideOrchestrationCommand({
          command: { ...cancelCommand, commandId: CommandId.make("cancel-team-1-again") },
          readModel: cancelling,
        }),
      );
      expect(repeatedError.message).toContain("already requested");

      const cancelled = appendActivity(cancelling, {
        id: EventId.make("team-cancelled"),
        tone: "approval",
        kind: "agent-team.cancelled",
        summary: "cancelled",
        payload: { teamId: "team-1" },
        turnId: null,
        createdAt: "2099-01-01T00:00:00.001Z",
      });
      const terminalError = yield* Effect.flip(
        decideOrchestrationCommand({
          command: { ...cancelCommand, commandId: CommandId.make("cancel-finished-team") },
          readModel: cancelled,
        }),
      );
      expect(terminalError.message).toContain("already cancelled");
    }),
  );

  it.effect("reserves public turns and allows only the internal safe lead handoff", () =>
    Effect.gen(function* () {
      const readModel = yield* seedReadModel;
      const command = startCommand({ runtimeMode: "full-access" });
      const started = activityEvent(yield* decideOrchestrationCommand({ command, readModel }));
      const active = appendActivity(readModel, started.payload.activity);
      const turnCommand = {
        type: "thread.turn.start" as const,
        commandId: CommandId.make("manual-turn"),
        threadId: leadThreadId,
        message: {
          messageId: MessageId.make("manual-message"),
          role: "user" as const,
          text: "Unrelated turn",
          attachments: [],
        },
        runtimeMode: "approval-required" as const,
        interactionMode: "default" as const,
        createdAt: now,
      };
      const error = yield* Effect.flip(
        decideOrchestrationCommand({ command: turnCommand, readModel: active }),
      );
      expect(error.message).toContain("reserved for active agent team");

      const replayError = yield* Effect.flip(
        decideOrchestrationCommand({
          command: {
            ...turnCommand,
            commandId: CommandId.make("forged-team-lead-turn"),
            message: { ...turnCommand.message, messageId: command.messageId },
          },
          readModel: active,
        }),
      );
      expect(replayError.message).toContain("reserved for active agent team");

      const runtimeModeError = yield* Effect.flip(
        decideOrchestrationCommand({
          command: {
            type: "thread.runtime-mode.set",
            commandId: CommandId.make("unsafe-runtime-change"),
            threadId: leadThreadId,
            runtimeMode: "full-access",
            createdAt: now,
          },
          readModel: active,
        }),
      );
      expect(runtimeModeError.message).toContain("runtime mode is reserved");

      let ready = active;
      for (const member of command.members) {
        ready = appendActivity(ready, {
          id: EventId.make(`${member.memberId}-completed`),
          tone: "info",
          kind: "agent-team.member-completed",
          summary: `${member.role} completed`,
          payload: {
            teamId: command.teamId,
            memberId: member.memberId,
            threadId: member.threadId,
            summary: `${member.role} report`,
          },
          turnId: null,
          createdAt: "2026-07-14T12:00:01.000Z",
        });
      }
      ready = appendActivity(ready, {
        id: EventId.make("lead-started"),
        tone: "tool",
        kind: "agent-team.lead-started",
        summary: "Lead started",
        payload: { teamId: command.teamId },
        turnId: null,
        createdAt: "2026-07-14T12:00:02.000Z",
      });

      const leadTurn = yield* decideOrchestrationCommand({
        command: {
          type: "agent-team.lead.turn.start",
          commandId: CommandId.make("internal-team-lead-turn"),
          threadId: leadThreadId,
          teamId: command.teamId,
          message: { messageId: command.messageId, text: "Safe synthesis prompt" },
          createdAt: now,
        },
        readModel: ready,
      });
      expect(Array.isArray(leadTurn)).toBe(true);
      if (!Array.isArray(leadTurn)) return;
      const turnRequested = leadTurn.find((event) => event.type === "thread.turn-start-requested");
      expect(turnRequested?.payload).toMatchObject({ runtimeMode: "approval-required" });
    }),
  );
});
