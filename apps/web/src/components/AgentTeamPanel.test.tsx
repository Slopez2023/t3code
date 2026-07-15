import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import {
  AgentTeamPanel,
  formatAgentElapsed,
  formatAgentTokens,
  type AgentTeamPanelProps,
  type AgentTeamRun,
} from "./AgentTeamPanel";

const RUN: AgentTeamRun = {
  id: "team-audit-42",
  status: "running",
  lead: {
    id: "lead-codex",
    label: "SLATE Lead",
    model: "gpt-5.4",
    status: "running",
  },
  workers: [
    {
      id: "worker-scout",
      role: "Scout",
      title: "Map repository structure",
      provider: "Codex",
      model: "gpt-5.4-mini",
      status: "completed",
      elapsedMs: 92_000,
      tokens: 4_240,
    },
    {
      id: "worker-reviewer",
      role: "Reviewer",
      title: "Review architecture risks",
      provider: "Claude",
      model: "claude-sonnet-5",
      status: "failed",
      elapsedMs: 3_661_000,
      tokens: 12_600,
    },
  ],
};

function props(overrides?: Partial<AgentTeamPanelProps>): AgentTeamPanelProps {
  return {
    run: RUN,
    onOpenAgent: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
}

function findElement(
  node: ReactNode,
  predicate: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | undefined {
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  if (predicate(node)) return node;

  const children = Children.toArray(node.props.children as ReactNode);
  for (const child of children) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return undefined;
}

describe("AgentTeamPanel", () => {
  it("shows team progress, models, metrics, and the safety boundary", () => {
    const markup = renderToStaticMarkup(<AgentTeamPanel {...props()} />);

    expect(markup).toContain('aria-label="Agent team team-audit-42"');
    expect(markup).toContain("SLATE Lead");
    expect(markup).toContain("gpt-5.4-mini");
    expect(markup).toContain("Claude · claude-sonnet-5");
    expect(markup).toContain("1m 32s");
    expect(markup).toContain("4.2k tokens");
    expect(markup).toContain(
      'aria-label="Team summary: 3 agents, 1 active, 1 complete, 1 need attention"',
    );
    expect(markup).toContain(
      "Agents stay isolated. SLATE asks before merge, push, deploy, or sensitive changes.",
    );
  });

  it("forwards worker and cancel actions", () => {
    const onOpenAgent = vi.fn();
    const onCancel = vi.fn();
    const tree = AgentTeamPanel(props({ onOpenAgent, onCancel }));
    const workerRow = findElement(
      tree,
      (element) => element.props["data-agent-id"] === "worker-reviewer",
    );
    const cancelButton = findElement(
      tree,
      (element) => element.props["data-testid"] === "agent-team-cancel",
    );

    expect(workerRow).toBeDefined();
    expect(cancelButton).toBeDefined();
    (workerRow?.props.onClick as (() => void) | undefined)?.();
    (cancelButton?.props.onClick as (() => void) | undefined)?.();

    expect(onOpenAgent).toHaveBeenCalledOnce();
    expect(onOpenAgent).toHaveBeenCalledWith("worker-reviewer");
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("hides cancel after the team reaches a terminal state", () => {
    const markup = renderToStaticMarkup(
      <AgentTeamPanel {...props({ run: { ...RUN, status: "completed" } })} />,
    );

    expect(markup).toContain('data-team-status="completed"');
    expect(markup).not.toContain('data-testid="agent-team-cancel"');
  });

  it("formats elapsed time and token counts compactly", () => {
    expect(formatAgentElapsed(null)).toBe("—");
    expect(formatAgentElapsed(59_900)).toBe("59s");
    expect(formatAgentElapsed(60_000)).toBe("1m");
    expect(formatAgentElapsed(3_661_000)).toBe("1h 1m");

    expect(formatAgentTokens(null)).toBe("—");
    expect(formatAgentTokens(999)).toBe("999");
    expect(formatAgentTokens(4_240)).toBe("4.2k");
    expect(formatAgentTokens(1_250_000)).toBe("1.3m");
  });
});
