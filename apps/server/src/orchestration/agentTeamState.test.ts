import {
  EventId,
  MessageId,
  ProviderInstanceId,
  ThreadId,
  type OrchestrationThreadActivity,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  areAgentTeamWorkersTerminal,
  deriveAgentTeamRuns,
  findAgentTeamRun,
  isTerminalAgentTeamRun,
  latestThreadTokenUsage,
  nextAgentTeamActivityTimestamp,
  shouldStartAgentTeamLead,
  terminalAgentTeamWorkers,
} from "./agentTeamState.ts";

const activity = (
  id: string,
  kind: string,
  payload: unknown,
  createdAt: string,
  sequence?: number,
): OrchestrationThreadActivity => ({
  id: EventId.make(id),
  tone: kind.endsWith("failed") ? "error" : "info",
  kind,
  summary: kind,
  payload,
  turnId: null,
  createdAt,
  ...(sequence === undefined ? {} : { sequence }),
});

const startedPayload = (teamId = "team-1") => ({
  teamId,
  goal: "Inspect the provider architecture",
  titleSeed: "Provider architecture",
  messageId: MessageId.make(`lead-message-${teamId}`),
  leadModelSelection: {
    instanceId: ProviderInstanceId.make("codex"),
    model: "gpt-5.4",
  },
  runtimeMode: "approval-required",
  interactionMode: "default",
  members: [
    {
      memberId: "scout",
      threadId: ThreadId.make(`thread-${teamId}-scout`),
      messageId: MessageId.make(`message-${teamId}-scout`),
      role: "scout",
      title: "Scout",
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-haiku-4-5",
      },
    },
    {
      memberId: "reviewer",
      threadId: ThreadId.make(`thread-${teamId}-reviewer`),
      messageId: MessageId.make(`message-${teamId}-reviewer`),
      role: "reviewer",
      title: "Reviewer",
      modelSelection: {
        instanceId: ProviderInstanceId.make("claudeAgent"),
        model: "claude-sonnet-5",
      },
    },
  ],
  createdAt: "2026-07-14T12:00:00.000Z",
});

describe("agentTeamState", () => {
  it("derives member, lead, and terminal team state", () => {
    const activities = [
      activity("team-started", "agent-team.started", startedPayload(), "2026-07-14T12:00:00.000Z"),
      activity(
        "scout-started",
        "agent-team.member-started",
        { teamId: "team-1", memberId: "scout", threadId: "thread-team-1-scout" },
        "2026-07-14T12:00:01.000Z",
      ),
      activity(
        "reviewer-started",
        "agent-team.member-started",
        { teamId: "team-1", memberId: "reviewer", threadId: "thread-team-1-reviewer" },
        "2026-07-14T12:00:02.000Z",
      ),
      activity(
        "scout-completed",
        "agent-team.member-completed",
        {
          teamId: "team-1",
          memberId: "scout",
          threadId: "thread-team-1-scout",
          summary: "Mapped the provider layer.",
          usage: { usedTokens: 120, outputTokens: 20 },
        },
        "2026-07-14T12:00:03.000Z",
      ),
      activity(
        "reviewer-failed",
        "agent-team.member-failed",
        {
          teamId: "team-1",
          memberId: "reviewer",
          threadId: "thread-team-1-reviewer",
          error: "Provider unavailable",
        },
        "2026-07-14T12:00:04.000Z",
      ),
    ];

    const beforeLead = findAgentTeamRun(activities, "team-1");
    expect(beforeLead).toBeDefined();
    expect(beforeLead?.members.map(({ memberId, status }) => ({ memberId, status }))).toEqual([
      { memberId: "scout", status: "completed" },
      { memberId: "reviewer", status: "failed" },
    ]);
    expect(beforeLead?.members[0]?.usage).toMatchObject({ usedTokens: 120, outputTokens: 20 });
    expect(terminalAgentTeamWorkers(beforeLead!).map((member) => member.memberId)).toEqual([
      "scout",
      "reviewer",
    ]);
    expect(areAgentTeamWorkersTerminal(beforeLead!)).toBe(true);
    expect(shouldStartAgentTeamLead(beforeLead!)).toBe(true);

    const completed = findAgentTeamRun(
      [
        ...activities,
        activity(
          "lead-started",
          "agent-team.lead-started",
          { teamId: "team-1" },
          "2026-07-14T12:00:05.000Z",
        ),
        activity(
          "team-completed",
          "agent-team.completed",
          { teamId: "team-1", summary: "Lead synthesized the result." },
          "2026-07-14T12:00:06.000Z",
        ),
      ],
      "team-1",
    );
    expect(completed?.status).toBe("completed");
    expect(completed?.lead.status).toBe("completed");
    expect(completed?.summary).toBe("Lead synthesized the result.");
    expect(shouldStartAgentTeamLead(completed!)).toBe(false);
  });

  it("derives expected members from plans and tolerates legacy expectedMemberIds", () => {
    const payload = {
      ...startedPayload(),
      members: [startedPayload().members[0]],
      expectedMemberIds: ["scout", "legacy-reviewer", "legacy-reviewer", "  "],
    };
    const run = findAgentTeamRun(
      [
        activity("started", "agent-team.started", payload, "2026-07-14T12:00:00.000Z"),
        activity(
          "legacy-done",
          "agent-team.member-completed",
          {
            teamId: "team-1",
            memberId: "legacy-reviewer",
            threadId: "legacy-thread",
          },
          "2026-07-14T12:00:02.000Z",
        ),
      ],
      "team-1",
    );

    expect(run?.expectedMemberIds).toEqual(["scout", "legacy-reviewer"]);
    expect(run?.members[1]).toMatchObject({
      memberId: "legacy-reviewer",
      threadId: "legacy-thread",
      status: "completed",
    });
    expect(shouldStartAgentTeamLead(run!)).toBe(false);
  });

  it("derives cancellation requests and terminal cancellation", () => {
    const baseActivities = [
      activity("started", "agent-team.started", startedPayload(), "2026-07-14T12:00:00.000Z"),
      activity(
        "scout-started",
        "agent-team.member-started",
        { teamId: "team-1", memberId: "scout", threadId: "thread-team-1-scout" },
        "2026-07-14T12:00:01.000Z",
      ),
      activity(
        "cancel-requested",
        "agent-team.cancel-requested",
        { teamId: "team-1", summary: "Stopping workers." },
        "2026-07-14T12:00:02.000Z",
      ),
      activity(
        "scout-failed",
        "agent-team.member-failed",
        {
          teamId: "team-1",
          memberId: "scout",
          threadId: "thread-team-1-scout",
          error: "Cancelled",
        },
        "2026-07-14T12:00:03.000Z",
      ),
    ];

    const cancelling = findAgentTeamRun(baseActivities, "team-1");
    expect(cancelling).toMatchObject({
      status: "cancelling",
      finishedAt: null,
      summary: "Stopping workers.",
    });
    expect(cancelling?.members[0]).toMatchObject({ status: "failed", error: "Cancelled" });
    expect(isTerminalAgentTeamRun(cancelling!)).toBe(false);
    expect(shouldStartAgentTeamLead(cancelling!)).toBe(false);

    const cancelled = findAgentTeamRun(
      [
        ...baseActivities,
        activity(
          "cancelled",
          "agent-team.cancelled",
          { teamId: "team-1", summary: "Team stopped." },
          "2026-07-14T12:00:04.000Z",
        ),
      ],
      "team-1",
    );
    expect(cancelled).toMatchObject({
      status: "cancelled",
      finishedAt: "2026-07-14T12:00:04.000Z",
      summary: "Team stopped.",
    });
    expect(isTerminalAgentTeamRun(cancelled!)).toBe(true);
  });

  it("ignores malformed, orphaned, unknown, and mismatched member events", () => {
    const run = findAgentTeamRun(
      [
        activity(
          "orphan",
          "agent-team.member-completed",
          { teamId: "team-1", memberId: "scout", threadId: "thread-team-1-scout" },
          "2026-07-14T11:59:00.000Z",
        ),
        activity("bad-start", "agent-team.started", { teamId: " " }, "2026-07-14T11:59:30.000Z"),
        activity("started", "agent-team.started", startedPayload(), "2026-07-14T12:00:00.000Z"),
        activity(
          "unknown",
          "agent-team.member-completed",
          { teamId: "team-1", memberId: "intruder", threadId: "thread-intruder" },
          "2026-07-14T12:00:01.000Z",
        ),
        activity(
          "mismatch",
          "agent-team.member-completed",
          { teamId: "team-1", memberId: "scout", threadId: "wrong-thread" },
          "2026-07-14T12:00:02.000Z",
        ),
        activity(
          "missing-thread",
          "agent-team.member-failed",
          { teamId: "team-1", memberId: "reviewer" },
          "2026-07-14T12:00:03.000Z",
        ),
      ],
      "team-1",
    );

    expect(run?.members).toHaveLength(2);
    expect(run?.members.every((member) => member.status === "pending")).toBe(true);
    expect(findAgentTeamRun([], " ")).toBeUndefined();
  });

  it("uses event timestamps deterministically and finds the requested team", () => {
    const activities = [
      activity(
        "team-a-completed",
        "agent-team.completed",
        { teamId: "team-a", summary: "done" },
        "2026-07-14T12:00:03.000Z",
      ),
      activity(
        "team-b-started",
        "agent-team.started",
        startedPayload("team-b"),
        "2026-07-14T12:00:01.000Z",
      ),
      activity(
        "team-a-started",
        "agent-team.started",
        startedPayload("team-a"),
        "2026-07-14T12:00:00.000Z",
      ),
    ];

    expect(deriveAgentTeamRuns(activities).map((run) => run.teamId)).toEqual(["team-a", "team-b"]);
    expect(findAgentTeamRun(activities, "team-a")?.status).toBe("completed");
    expect(findAgentTeamRun(activities, "team-b")?.status).toBe("running");
  });

  it("uses sequence as the authority and keeps the first terminal state", () => {
    const activities = [
      activity(
        "completed",
        "agent-team.completed",
        { teamId: "team-1", summary: "done" },
        "2026-07-14T12:00:10.000Z",
        3,
      ),
      activity("started", "agent-team.started", startedPayload(), "2026-07-14T12:00:20.000Z", 1),
      activity(
        "cancelled",
        "agent-team.cancelled",
        { teamId: "team-1", summary: "too late" },
        "2026-07-14T12:00:00.000Z",
        4,
      ),
    ];

    expect(findAgentTeamRun(activities, "team-1")).toMatchObject({
      status: "completed",
      summary: "done",
    });
  });

  it("creates a monotonic activity timestamp", () => {
    expect(
      nextAgentTeamActivityTimestamp("2026-07-14T12:00:00.000Z", "2026-07-14T12:00:00.000Z"),
    ).toBe("2026-07-14T12:00:00.001Z");
    expect(
      nextAgentTeamActivityTimestamp("2026-07-14T12:00:01.000Z", "2026-07-14T12:00:00.000Z"),
    ).toBe("2026-07-14T12:00:01.000Z");
  });

  it("extracts the latest valid token usage from child-thread activities", () => {
    const activities = [
      activity(
        "new-usage",
        "context-window.updated",
        { usage: { usedTokens: 400, totalProcessedTokens: 900, outputTokens: 80 } },
        "2026-07-14T12:00:03.000Z",
      ),
      activity(
        "invalid-usage",
        "context-window.updated",
        { usedTokens: -1 },
        "2026-07-14T12:00:04.000Z",
      ),
      activity(
        "old-usage",
        "context-window.updated",
        { usedTokens: 100, outputTokens: 10 },
        "2026-07-14T12:00:01.000Z",
      ),
      activity("unrelated", "tool.completed", { usedTokens: 9999 }, "2026-07-14T12:00:05.000Z"),
    ];

    expect(latestThreadTokenUsage(activities)).toEqual({
      usedTokens: 400,
      totalProcessedTokens: 900,
      outputTokens: 80,
    });
    expect(
      latestThreadTokenUsage([
        activity(
          "invalid",
          "context-window.updated",
          { usedTokens: "lots" },
          "2026-07-14T12:00:00.000Z",
        ),
      ]),
    ).toBeUndefined();
  });
});
