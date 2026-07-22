import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import {
  AgentTeamMemberActivityPayload,
  AgentTeamStartCommand,
  ClientOrchestrationCommand,
  OrchestrationCommand,
} from "./orchestration.ts";

const decodeAgentTeamStart = Schema.decodeUnknownEffect(AgentTeamStartCommand);
const decodeClientCommand = Schema.decodeUnknownEffect(ClientOrchestrationCommand);
const decodeOrchestrationCommand = Schema.decodeUnknownEffect(OrchestrationCommand);
const decodeMemberActivity = Schema.decodeUnknownEffect(AgentTeamMemberActivityPayload);

function startCommand(members: ReadonlyArray<Record<string, unknown>>) {
  return {
    type: "agent-team.start",
    commandId: " command-team-1 ",
    threadId: " lead-thread ",
    teamId: " team-1 ",
    goal: " Inspect the repository from multiple perspectives. ",
    titleSeed: " Repository audit ",
    messageId: " lead-message ",
    leadModelSelection: {
      provider: "codex",
      model: "gpt-5.4",
    },
    runtimeMode: "full-access",
    interactionMode: "default",
    members,
    createdAt: "2026-07-14T12:00:00.000Z",
  };
}

const scout = {
  memberId: " scout ",
  threadId: " scout-thread ",
  messageId: " scout-message ",
  role: "scout",
  title: " Architecture scout ",
  modelSelection: {
    provider: "claudeAgent",
    model: "claude-opus-4-6",
  },
};

it.effect("decodes an agent-team start command and normalizes model routing", () =>
  Effect.gen(function* () {
    const parsed = yield* decodeAgentTeamStart(startCommand([scout]));

    assert.strictEqual(parsed.commandId, "command-team-1");
    assert.strictEqual(parsed.threadId, "lead-thread");
    assert.strictEqual(parsed.teamId, "team-1");
    assert.strictEqual(parsed.goal, "Inspect the repository from multiple perspectives.");
    assert.strictEqual(parsed.leadModelSelection.instanceId, "codex");
    assert.strictEqual(parsed.members[0]?.memberId, "scout");
    assert.strictEqual(parsed.members[0]?.title, "Architecture scout");
    assert.strictEqual(parsed.members[0]?.modelSelection.instanceId, "claudeAgent");
  }),
);

it.effect("enforces the one-to-three member contract", () =>
  Effect.gen(function* () {
    const noMembers = yield* Effect.exit(decodeAgentTeamStart(startCommand([])));
    const tooManyMembers = yield* Effect.exit(
      decodeAgentTeamStart(
        startCommand([
          scout,
          { ...scout, memberId: "scout-2", threadId: "thread-2", messageId: "message-2" },
          { ...scout, memberId: "scout-3", threadId: "thread-3", messageId: "message-3" },
          { ...scout, memberId: "scout-4", threadId: "thread-4", messageId: "message-4" },
        ]),
      ),
    );

    assert.strictEqual(noMembers._tag, "Failure");
    assert.strictEqual(tooManyMembers._tag, "Failure");
  }),
);

it.effect("caps team and member ids before deterministic reactor ids are derived", () =>
  Effect.gen(function* () {
    const longId = "x".repeat(81);
    const longTeamId = yield* Effect.exit(
      decodeAgentTeamStart({ ...startCommand([scout]), teamId: longId }),
    );
    const longMemberId = yield* Effect.exit(
      decodeAgentTeamStart(startCommand([{ ...scout, memberId: longId }])),
    );

    assert.strictEqual(longTeamId._tag, "Failure");
    assert.strictEqual(longMemberId._tag, "Failure");
  }),
);

it.effect("rejects ids that deterministic reactor ids would normalize", () =>
  Effect.gen(function* () {
    const slashTeamId = yield* Effect.exit(
      decodeAgentTeamStart({ ...startCommand([scout]), teamId: "team/one" }),
    );
    const whitespaceMemberId = yield* Effect.exit(
      decodeAgentTeamStart(startCommand([{ ...scout, memberId: "scout one" }])),
    );

    assert.strictEqual(slashTeamId._tag, "Failure");
    assert.strictEqual(whitespaceMemberId._tag, "Failure");
  }),
);

it.effect("registers agent-team cancellation in the client command union", () =>
  Effect.gen(function* () {
    const parsed = yield* decodeClientCommand({
      type: "agent-team.cancel",
      commandId: "cancel-team-1",
      threadId: "lead-thread",
      teamId: "team-1",
      createdAt: "2026-07-14T12:01:00.000Z",
    });

    assert.strictEqual(parsed.type, "agent-team.cancel");
    if (parsed.type !== "agent-team.cancel") return assert.fail("Expected cancellation command.");
    assert.strictEqual(parsed.teamId, "team-1");
  }),
);

it.effect("keeps the lead handoff command internal", () =>
  Effect.gen(function* () {
    const command = {
      type: "agent-team.lead.turn.start",
      commandId: "lead-handoff-team-1",
      threadId: "lead-thread",
      teamId: "team-1",
      message: {
        messageId: "lead-message",
        text: "Synthesize the specialist reports safely.",
      },
      createdAt: "2026-07-14T12:02:00.000Z",
    };

    const internal = yield* decodeOrchestrationCommand(command);
    const client = yield* Effect.exit(decodeClientCommand(command));

    assert.strictEqual(internal.type, "agent-team.lead.turn.start");
    assert.strictEqual(client._tag, "Failure");
  }),
);

it.effect("validates token usage carried by member activities", () =>
  Effect.gen(function* () {
    const payload = {
      teamId: "team-1",
      memberId: "scout",
      threadId: "scout-thread",
      role: "scout",
      modelSelection: { provider: "codex", model: "gpt-5.4" },
      summary: "Repository map complete.",
      usage: {
        usedTokens: 800,
        inputTokens: 600,
        outputTokens: 200,
        toolUses: 3,
      },
    };
    const parsed = yield* decodeMemberActivity(payload);
    const invalid = yield* Effect.exit(
      decodeMemberActivity({ ...payload, usage: { usedTokens: -1 } }),
    );

    assert.strictEqual(parsed.usage?.usedTokens, 800);
    assert.strictEqual(parsed.usage?.toolUses, 3);
    assert.strictEqual(invalid._tag, "Failure");
  }),
);
