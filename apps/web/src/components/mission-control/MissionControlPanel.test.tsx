import { Children, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vite-plus/test";

import type { PresentedAgentTeamRun } from "~/agentTeamPresentation";
import type { MissionProjectState, MissionWorkItem } from "~/missionControlStore";

import { MissionControlPanelView } from "./MissionControlPanel";

const EMPTY_MISSION: MissionProjectState = {
  goal: "",
  viewMode: "focus",
  workItems: [],
};

const TEAM: PresentedAgentTeamRun = {
  goal: "Inspect the repo safely",
  title: "Repository review",
  startedAt: "2026-07-15T12:00:00.000Z",
  finishedAt: null,
  run: {
    id: "team-1",
    status: "running",
    lead: {
      id: "lead-1",
      label: "SLATE Lead",
      model: "gpt-5.4",
      status: "running",
    },
    workers: [
      {
        id: "scout-1",
        role: "Scout",
        title: "Map the code",
        provider: "Codex",
        model: "gpt-5.4-mini",
        status: "completed",
        elapsedMs: 60_000,
        tokens: 4_240,
      },
      {
        id: "reviewer-1",
        role: "Reviewer",
        title: "Check the plan",
        provider: "Claude",
        model: "sonnet",
        status: "running",
        elapsedMs: 30_000,
        tokens: 12_600,
      },
    ],
  },
};

function workItem(overrides: Partial<MissionWorkItem> = {}): MissionWorkItem {
  return {
    id: "task-1",
    title: "Shape the Mission Control panel",
    status: "queued",
    createdAt: "2026-07-15T12:00:00.000Z",
    updatedAt: "2026-07-15T12:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

function baseProps(
  overrides: Partial<Parameters<typeof MissionControlPanelView>[0]> = {},
): Parameters<typeof MissionControlPanelView>[0] {
  return {
    projectKey: "env-1:project-1",
    projectTitle: "SLATE",
    pendingApprovalCount: 0,
    agentTeam: null,
    onOpenAgentTeam: vi.fn(),
    onShowPendingApproval: vi.fn(),
    mission: EMPTY_MISSION,
    completedToday: [],
    onSetGoal: vi.fn(),
    onSetViewMode: vi.fn(),
    onAddWorkItem: vi.fn(),
    onRenameWorkItem: vi.fn(),
    onSetWorkItemStatus: vi.fn(),
    onMoveWorkItem: vi.fn(),
    onRemoveWorkItem: vi.fn(),
    ...overrides,
  };
}

function findElement(
  node: ReactNode,
  predicate: (element: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | undefined {
  if (!isValidElement<Record<string, unknown>>(node)) return undefined;
  if (predicate(node)) return node;

  if (
    typeof node.type === "function" &&
    [
      "ApprovalCallout",
      "FlowView",
      "FocusDayView",
      "MissionSection",
      "TeamSummary",
      "WorkItemComposer",
      "WorkItemRow",
    ].includes(node.type.name)
  ) {
    const expanded = (node.type as (props: Record<string, unknown>) => ReactNode)(node.props);
    const found = findElement(expanded, predicate);
    if (found) return found;
  }

  for (const child of Children.toArray(node.props.children as ReactNode)) {
    const found = findElement(child, predicate);
    if (found) return found;
  }
  return undefined;
}

describe("MissionControlPanelView", () => {
  it("shows compact onboarding when a project has no mission yet", () => {
    const markup = renderToStaticMarkup(<MissionControlPanelView {...baseProps()} />);

    expect(markup).toContain("Mission Control");
    expect(markup).toContain("SLATE");
    expect(markup).toContain("Give today a clear direction.");
    expect(markup).toContain("Add the next useful task");
    expect(markup).toContain("Working now");
    expect(markup).toContain("Done today");
  });

  it("forwards goal, add, rename, status, ordering, and delete interactions", () => {
    const onSetGoal = vi.fn();
    const onAddWorkItem = vi.fn();
    const onRenameWorkItem = vi.fn();
    const onSetWorkItemStatus = vi.fn();
    const onMoveWorkItem = vi.fn();
    const onRemoveWorkItem = vi.fn();
    const second = workItem({ id: "task-2", title: "Verify the panel" });
    const tree = MissionControlPanelView(
      baseProps({
        mission: {
          goal: "Make daily work visible",
          viewMode: "focus",
          workItems: [workItem(), second],
        },
        onSetGoal,
        onAddWorkItem,
        onRenameWorkItem,
        onSetWorkItemStatus,
        onMoveWorkItem,
        onRemoveWorkItem,
      }),
    );

    const goal = findElement(tree, (element) => element.props["data-testid"] === "mission-goal");
    const addForm = findElement(
      tree,
      (element) => element.props["data-testid"] === "mission-add-work-item-form",
    );
    const title = findElement(
      tree,
      (element) => element.props["data-testid"] === "mission-work-item-title-task-1",
    );
    const startWork = findElement(
      tree,
      (element) => element.props["data-status-target"] === "active",
    );
    const moveDown = findElement(
      tree,
      (element) => element.props["data-move-direction"] === "down",
    );
    const deleteTask = findElement(
      tree,
      (element) => element.props["data-testid"] === "mission-delete-work-item-task-1",
    );

    expect(goal).toBeDefined();
    expect(addForm).toBeDefined();
    expect(title).toBeDefined();
    expect(startWork).toBeDefined();
    expect(moveDown).toBeDefined();
    expect(deleteTask).toBeDefined();

    const goalChange = goal?.props.onChange as
      | ((event: { currentTarget: { value: string } }) => void)
      | undefined;
    goalChange?.({ currentTarget: { value: "Ship a dependable daily workflow" } });

    const addAction = addForm?.props.action as ((formData: FormData) => void) | undefined;
    const formData = new FormData();
    formData.set("workItemTitle", "Connect real agent activity");
    addAction?.(formData);

    const rename = title?.props.onBlur as
      | ((event: { currentTarget: { value: string } }) => void)
      | undefined;
    rename?.({ currentTarget: { value: "Polish Mission Control" } });
    (startWork?.props.onClick as (() => void) | undefined)?.();
    (moveDown?.props.onClick as (() => void) | undefined)?.();
    (deleteTask?.props.onClick as (() => void) | undefined)?.();

    expect(onSetGoal).toHaveBeenCalledWith("Ship a dependable daily workflow");
    expect(onAddWorkItem).toHaveBeenCalledWith("Connect real agent activity");
    expect(onRenameWorkItem).toHaveBeenCalledWith("task-1", "Polish Mission Control");
    expect(onSetWorkItemStatus).toHaveBeenCalledWith("task-1", "active");
    expect(onMoveWorkItem).toHaveBeenCalledWith("task-1", "down");
    expect(onRemoveWorkItem).toHaveBeenCalledWith("task-1");
  });

  it("lets Stephen switch between Focus Day and High Volume", () => {
    const onSetViewMode = vi.fn();
    const tree = MissionControlPanelView(baseProps({ onSetViewMode }));
    const highVolume = findElement(tree, (element) => element.props["data-view-mode"] === "flow");

    expect(highVolume?.props["aria-pressed"]).toBe(false);
    (highVolume?.props.onClick as (() => void) | undefined)?.();
    expect(onSetViewMode).toHaveBeenCalledWith("flow");

    const markup = renderToStaticMarkup(
      <MissionControlPanelView
        {...baseProps({ mission: { ...EMPTY_MISSION, viewMode: "flow" } })}
      />,
    );
    expect(markup).toContain('data-mission-view="flow"');
    expect(markup).toContain("High Volume");
    expect(markup).toContain("Review");
    expect(markup).toContain("Blocked");
  });

  it("shows real pending approvals and opens their review flow", () => {
    const onShowPendingApproval = vi.fn();
    const props = baseProps({ pendingApprovalCount: 2, onShowPendingApproval });
    const markup = renderToStaticMarkup(<MissionControlPanelView {...props} />);
    const tree = MissionControlPanelView(props);
    const approval = findElement(
      tree,
      (element) => element.props["data-testid"] === "mission-pending-approval",
    );

    expect(markup).toContain("2 approvals need you");
    (approval?.props.onClick as (() => void) | undefined)?.();
    expect(onShowPendingApproval).toHaveBeenCalledOnce();
  });

  it("summarizes the live agent team with real agent and token totals", () => {
    const onOpenAgentTeam = vi.fn();
    const props = baseProps({ agentTeam: TEAM, onOpenAgentTeam });
    const markup = renderToStaticMarkup(<MissionControlPanelView {...props} />);
    const tree = MissionControlPanelView(props);
    const team = findElement(
      tree,
      (element) => element.props["data-testid"] === "mission-agent-team",
    );

    expect(markup).toContain("Repository review");
    expect(markup).toContain("3 agents");
    expect(markup).toContain("17k worker tokens");
    expect(markup).toContain("2 active");
    (team?.props.onClick as (() => void) | undefined)?.();
    expect(onOpenAgentTeam).toHaveBeenCalledOnce();
  });
});
