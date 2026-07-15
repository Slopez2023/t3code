import { EventId, type OrchestrationThreadActivity } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  deriveAgentTeamGoalByMessageId,
  deriveAgentTeamPanelRuns,
  selectLatestAgentTeamPanelRun,
} from "./agentTeamPresentation";

let nextActivity = 0;

function activity(input: {
  readonly kind: string;
  readonly createdAt: string;
  readonly payload: unknown;
  readonly sequence?: number;
}): OrchestrationThreadActivity {
  return {
    id: EventId.make(`agent-team-presentation-${nextActivity++}`),
    tone: "info",
    kind: input.kind,
    summary: input.kind,
    payload: input.payload,
    turnId: null,
    createdAt: input.createdAt,
    ...(input.sequence === undefined ? {} : { sequence: input.sequence }),
  };
}

function startedPayload(teamId: string, createdAt: string) {
  return {
    teamId,
    goal: `Audit ${teamId}`,
    titleSeed: `${teamId} audit`,
    messageId: `${teamId}-lead-message`,
    leadModelSelection: { instanceId: "lead", model: "gpt-5.4" },
    createdAt,
    members: [
      {
        memberId: `${teamId}-scout`,
        threadId: `${teamId}-scout-thread`,
        role: "scout",
        title: "Map the repository",
        modelSelection: { instanceId: "codex", model: "gpt-5.4-mini" },
      },
      {
        memberId: `${teamId}-reviewer`,
        threadId: `${teamId}-reviewer-thread`,
        role: "reviewer",
        title: "Review architecture risks",
        modelSelection: { instanceId: "claude", model: "claude-sonnet" },
      },
    ],
  };
}

describe("agent team presentation", () => {
  it("builds panel-ready agents, metrics, and provider labels from activities", () => {
    const activities = [
      activity({
        kind: "agent-team.member-completed",
        createdAt: "2026-07-14T12:01:35.000Z",
        payload: {
          teamId: "team-a",
          memberId: "team-a-scout",
          threadId: "team-a-scout-thread",
          usage: { usedTokens: 900, totalProcessedTokens: 4_240 },
        },
      }),
      activity({
        kind: "agent-team.started",
        createdAt: "2026-07-14T12:00:00.000Z",
        payload: startedPayload("team-a", "2026-07-14T12:00:00.000Z"),
      }),
      activity({
        kind: "agent-team.member-started",
        createdAt: "2026-07-14T12:00:05.000Z",
        payload: {
          teamId: "team-a",
          memberId: "team-a-scout",
          threadId: "team-a-scout-thread",
        },
      }),
      activity({
        kind: "agent-team.member-started",
        createdAt: "2026-07-14T12:00:10.000Z",
        payload: {
          teamId: "team-a",
          memberId: "team-a-reviewer",
          threadId: "team-a-reviewer-thread",
        },
      }),
      activity({
        kind: "agent-team.member-failed",
        createdAt: "2026-07-14T12:02:10.000Z",
        payload: {
          teamId: "team-a",
          memberId: "team-a-reviewer",
          threadId: "team-a-reviewer-thread",
          usage: { usedTokens: 950 },
        },
      }),
      activity({
        kind: "agent-team.lead-started",
        createdAt: "2026-07-14T12:02:11.000Z",
        payload: { teamId: "team-a" },
      }),
    ];

    const presented = selectLatestAgentTeamPanelRun(activities, {
      leadThreadId: "lead-thread",
      leadLabel: "My Lead",
      providerLabels: { codex: "Codex", claude: "Claude" },
      nowMs: Date.parse("2026-07-14T12:03:00.000Z"),
    });

    expect(presented).toEqual({
      goal: "Audit team-a",
      title: "team-a audit",
      startedAt: "2026-07-14T12:00:00.000Z",
      finishedAt: null,
      run: {
        id: "team-a",
        status: "running",
        lead: {
          id: "lead-thread",
          label: "My Lead",
          model: "gpt-5.4",
          status: "running",
        },
        workers: [
          {
            id: "team-a-scout-thread",
            role: "scout",
            title: "Map the repository",
            provider: "Codex",
            model: "gpt-5.4-mini",
            status: "completed",
            elapsedMs: 90_000,
            tokens: 4_240,
          },
          {
            id: "team-a-reviewer-thread",
            role: "reviewer",
            title: "Review architecture risks",
            provider: "Claude",
            model: "claude-sonnet",
            status: "failed",
            elapsedMs: 120_000,
            tokens: 950,
          },
        ],
      },
    });
  });

  it("maps cancellation activity to the waiting and cancelled panel states", () => {
    const base = [
      activity({
        kind: "agent-team.started",
        createdAt: "2026-07-14T12:00:00.000Z",
        payload: startedPayload("team-cancel", "2026-07-14T12:00:00.000Z"),
      }),
      activity({
        kind: "agent-team.lead-started",
        createdAt: "2026-07-14T12:01:00.000Z",
        payload: { teamId: "team-cancel" },
      }),
      activity({
        kind: "agent-team.cancel-requested",
        createdAt: "2026-07-14T12:02:00.000Z",
        payload: { teamId: "team-cancel" },
      }),
    ];

    expect(selectLatestAgentTeamPanelRun(base, { leadThreadId: "lead-thread" })?.run.status).toBe(
      "waiting",
    );

    const cancelledAt = "2026-07-14T12:02:05.000Z";
    const cancelled = selectLatestAgentTeamPanelRun(
      [
        ...base,
        activity({
          kind: "agent-team.cancelled",
          createdAt: cancelledAt,
          payload: { teamId: "team-cancel" },
        }),
      ],
      { leadThreadId: "lead-thread" },
    );

    expect(cancelled?.run.status).toBe("cancelled");
    expect(cancelled?.run.lead.status).toBe("cancelled");
    expect(cancelled?.finishedAt).toBe(cancelledAt);

    const cancelledBeforeLead = selectLatestAgentTeamPanelRun(
      [
        activity({
          kind: "agent-team.started",
          createdAt: "2026-07-14T13:00:00.000Z",
          payload: startedPayload("team-early-cancel", "2026-07-14T13:00:00.000Z"),
        }),
        activity({
          kind: "agent-team.cancelled",
          createdAt: "2026-07-14T13:00:05.000Z",
          payload: { teamId: "team-early-cancel" },
        }),
      ],
      { leadThreadId: "lead-thread" },
    );

    expect(cancelledBeforeLead?.run.lead.status).toBe("cancelled");
    expect(cancelledBeforeLead?.run.workers.map((worker) => worker.status)).toEqual([
      "cancelled",
      "cancelled",
    ]);
  });

  it("returns valid runs newest first and ignores malformed starts", () => {
    const runs = deriveAgentTeamPanelRuns(
      [
        activity({
          kind: "agent-team.started",
          createdAt: "2026-07-14T09:00:00.000Z",
          payload: startedPayload("older", "2026-07-14T09:00:00.000Z"),
        }),
        activity({
          kind: "agent-team.started",
          createdAt: "2026-07-14T11:00:00.000Z",
          payload: { teamId: "broken", goal: "Missing everything else" },
        }),
        activity({
          kind: "agent-team.started",
          createdAt: "2026-07-14T10:00:00.000Z",
          payload: startedPayload("newer", "2026-07-14T10:00:00.000Z"),
        }),
      ],
      { leadThreadId: "lead-thread" },
    );

    expect(runs.map((candidate) => candidate.run.id)).toEqual(["newer", "older"]);
  });

  it("ignores unknown or mismatched worker events after a run is terminal", () => {
    const run = selectLatestAgentTeamPanelRun(
      [
        activity({
          kind: "agent-team.started",
          createdAt: "2026-07-14T12:00:00.000Z",
          payload: startedPayload("team-safe", "2026-07-14T12:00:00.000Z"),
        }),
        activity({
          kind: "agent-team.completed",
          createdAt: "2026-07-14T12:01:00.000Z",
          payload: { teamId: "team-safe" },
        }),
        activity({
          kind: "agent-team.member-failed",
          createdAt: "2026-07-14T12:02:00.000Z",
          payload: {
            teamId: "team-safe",
            memberId: "team-safe-scout",
            threadId: "wrong-thread",
            usage: { usedTokens: 123 },
          },
        }),
      ],
      { leadThreadId: "lead-thread" },
    );

    expect(run?.run.status).toBe("completed");
    expect(run?.run.workers[0]).toMatchObject({ status: "queued", tokens: null });
  });

  it("maps lead message ids back to the original visible goal", () => {
    const activities = [
      activity({
        kind: "agent-team.started",
        createdAt: "2026-07-14T12:00:00.000Z",
        payload: startedPayload("team-visible", "2026-07-14T12:00:00.000Z"),
      }),
      activity({
        kind: "agent-team.started",
        createdAt: "2026-07-14T12:01:00.000Z",
        payload: { teamId: "broken", goal: "Missing message id" },
      }),
    ];

    expect([...deriveAgentTeamGoalByMessageId(activities)]).toEqual([
      ["team-visible-lead-message", "Audit team-visible"],
    ]);
  });
});
