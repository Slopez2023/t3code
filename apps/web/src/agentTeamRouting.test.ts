import type {
  ModelSelection,
  ProviderDriverKind,
  ProviderInstanceId,
  ServerProvider,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  describeAgentTeamDestinations,
  isAgentTeamToggleAvailable,
  routeAgentTeamWorkers,
} from "./agentTeamRouting";

function provider(input: {
  readonly instanceId: string;
  readonly driver: string;
  readonly models: ReadonlyArray<string>;
  readonly enabled?: boolean;
  readonly installed?: boolean;
  readonly availability?: "available" | "unavailable";
  readonly status?: ServerProvider["status"];
  readonly authStatus?: ServerProvider["auth"]["status"];
}): ServerProvider {
  return {
    instanceId: input.instanceId as ProviderInstanceId,
    driver: input.driver as ProviderDriverKind,
    enabled: input.enabled ?? true,
    installed: input.installed ?? true,
    version: null,
    status: input.status ?? "ready",
    auth: { status: input.authStatus ?? "authenticated" },
    checkedAt: "2026-07-14T12:00:00.000Z",
    ...(input.availability ? { availability: input.availability } : {}),
    models: input.models.map((slug) => ({
      slug,
      name: slug,
      isCustom: false,
      capabilities: {},
    })),
    slashCommands: [],
    skills: [],
  };
}

function selection(instanceId: string, model: string): ModelSelection {
  return { instanceId: instanceId as ProviderInstanceId, model };
}

describe("agent team routing", () => {
  it("always lets the user disable an already-enabled team", () => {
    expect(
      isAgentTeamToggleAvailable({
        enabled: true,
        taskAvailable: false,
        hasUnsupportedContent: true,
        routesAvailable: false,
      }),
    ).toBe(true);

    expect(
      isAgentTeamToggleAvailable({
        enabled: false,
        taskAvailable: true,
        hasUnsupportedContent: true,
        routesAvailable: true,
      }),
    ).toBe(false);
  });

  it("describes every provider and model before a team starts", () => {
    const workers = routeAgentTeamWorkers(
      [
        provider({ instanceId: "lead", driver: "atlas", models: ["atlas-pro"] }),
        provider({ instanceId: "research", driver: "nebula", models: ["nebula-mini"] }),
        provider({ instanceId: "review", driver: "quartz", models: ["quartz-opus"] }),
      ],
      selection("lead", "atlas-pro"),
    );

    expect(workers).not.toBeNull();
    expect(describeAgentTeamDestinations(selection("lead", "atlas-pro"), workers!)).toBe(
      "Lead: lead/atlas-pro · Scout: research/nebula-mini · Reviewer: review/quartz-opus",
    );
  });

  it("routes a fast Scout and a strong Reviewer with maximum provider diversity", () => {
    const result = routeAgentTeamWorkers(
      [
        provider({ instanceId: "lead", driver: "atlas", models: ["atlas-pro"] }),
        provider({
          instanceId: "research",
          driver: "nebula",
          models: ["nebula-ultra", "nebula-mini"],
        }),
        provider({ instanceId: "review", driver: "quartz", models: ["quartz-opus"] }),
      ],
      selection("lead", "atlas-pro"),
    );

    expect(result).toEqual([
      {
        role: "scout",
        displayName: "Scout",
        providerDriver: "nebula",
        modelSelection: { instanceId: "research", model: "nebula-mini" },
        sandboxMode: "read-only",
      },
      {
        role: "reviewer",
        displayName: "Reviewer",
        providerDriver: "quartz",
        modelSelection: { instanceId: "review", model: "quartz-opus" },
        sandboxMode: "read-only",
      },
    ]);
  });

  it("filters every provider readiness and authentication gate", () => {
    const result = routeAgentTeamWorkers(
      [
        provider({
          instanceId: "good",
          driver: "atlas",
          models: ["atlas-mini", "atlas-pro", "atlas-ultra"],
        }),
        provider({
          instanceId: "disabled",
          driver: "nebula",
          models: ["nebula-opus"],
          enabled: false,
        }),
        provider({
          instanceId: "missing",
          driver: "quartz",
          models: ["quartz-opus"],
          installed: false,
        }),
        provider({
          instanceId: "unavailable",
          driver: "ember",
          models: ["ember-opus"],
          availability: "unavailable",
        }),
        provider({
          instanceId: "warning",
          driver: "lumen",
          models: ["lumen-opus"],
          status: "warning",
        }),
        provider({
          instanceId: "signed_out",
          driver: "vector",
          models: ["vector-opus"],
          authStatus: "unauthenticated",
        }),
      ],
      selection("good", "atlas-pro"),
    );

    expect(result?.map((assignment) => assignment.modelSelection)).toEqual([
      { instanceId: "good", model: "atlas-mini" },
      { instanceId: "good", model: "atlas-ultra" },
    ]);
  });

  it("never reuses the exact lead model for a worker", () => {
    const result = routeAgentTeamWorkers(
      [
        provider({ instanceId: "lead", driver: "atlas", models: ["atlas-pro", "atlas-ultra"] }),
        provider({ instanceId: "worker", driver: "nebula", models: ["nebula-mini"] }),
      ],
      selection("lead", "atlas-pro"),
    );

    expect(result?.[0].modelSelection).toEqual({ instanceId: "worker", model: "nebula-mini" });
    expect(result?.[1].modelSelection).toEqual({ instanceId: "lead", model: "atlas-ultra" });
    expect(result?.[0].providerDriver).not.toBe(result?.[1].providerDriver);
  });

  it("is deterministic regardless of provider and model input order", () => {
    const ordered = [
      provider({ instanceId: "alpha", driver: "atlas", models: ["atlas-mini", "atlas-lite"] }),
      provider({ instanceId: "beta", driver: "nebula", models: ["nebula-pro", "nebula-max"] }),
      provider({ instanceId: "gamma", driver: "quartz", models: ["quartz-ultra"] }),
    ];
    const reversed = [
      provider({ instanceId: "gamma", driver: "quartz", models: ["quartz-ultra"] }),
      provider({ instanceId: "beta", driver: "nebula", models: ["nebula-max", "nebula-pro"] }),
      provider({ instanceId: "alpha", driver: "atlas", models: ["atlas-lite", "atlas-mini"] }),
    ];
    const active = selection("alpha", "atlas-mini");

    expect(routeAgentTeamWorkers(reversed, active)).toEqual(routeAgentTeamWorkers(ordered, active));
  });

  it("deduplicates repeated instance/model pairs", () => {
    const repeated = provider({
      instanceId: "only",
      driver: "atlas",
      models: ["atlas-mini", "atlas-mini"],
    });

    expect(routeAgentTeamWorkers([repeated], selection("only", "atlas-mini"))).toBeNull();
  });

  it("returns null when fewer than two eligible choices remain", () => {
    expect(
      routeAgentTeamWorkers(
        [
          provider({ instanceId: "ready", driver: "atlas", models: ["atlas-mini"] }),
          provider({
            instanceId: "signed_out",
            driver: "nebula",
            models: ["nebula-opus"],
            authStatus: "unknown",
          }),
        ],
        selection("ready", "atlas-mini"),
      ),
    ).toBeNull();
  });
});
