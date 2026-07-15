import type { PresentedAgentTeamRun } from "~/agentTeamPresentation";
import {
  type MissionProjectState,
  type MissionViewMode,
  type MissionWorkItem,
  type MissionWorkItemStatus,
  selectMissionCompletedToday,
  selectMissionProjectState,
  useMissionControlStore,
} from "~/missionControlStore";
import { cn } from "~/lib/utils";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckCircle2Icon,
  CircleAlertIcon,
  CircleDotIcon,
  Clock3Icon,
  EllipsisIcon,
  EyeIcon,
  ListTodoIcon,
  Loader2Icon,
  PlusIcon,
  ShieldAlertIcon,
  SparklesIcon,
  TargetIcon,
  Trash2Icon,
  UsersIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { formatAgentTokens } from "../AgentTeamPanel";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardAction, CardHeader, CardPanel, CardTitle } from "../ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { Textarea } from "../ui/textarea";

export interface MissionControlPanelProps {
  readonly projectKey: string;
  readonly projectTitle: string;
  readonly pendingApprovalCount: number;
  readonly agentTeam: PresentedAgentTeamRun | null;
  readonly onOpenAgentTeam: () => void;
  readonly onShowPendingApproval: () => void;
}

interface MissionControlPanelViewProps extends MissionControlPanelProps {
  readonly mission: MissionProjectState;
  readonly completedToday: ReadonlyArray<MissionWorkItem>;
  readonly onSetGoal: (goal: string) => void;
  readonly onSetViewMode: (viewMode: MissionViewMode) => void;
  readonly onAddWorkItem: (title: string) => void;
  readonly onRenameWorkItem: (workItemId: string, title: string) => void;
  readonly onSetWorkItemStatus: (workItemId: string, status: MissionWorkItemStatus) => void;
  readonly onMoveWorkItem: (workItemId: string, direction: "up" | "down") => void;
  readonly onRemoveWorkItem: (workItemId: string) => void;
}

const STATUS_CONFIG: Record<
  MissionWorkItemStatus,
  {
    readonly label: string;
    readonly actionLabel: string;
    readonly icon: typeof Clock3Icon;
    readonly badge: "secondary" | "info" | "warning" | "success" | "outline";
  }
> = {
  queued: {
    label: "Next",
    actionLabel: "Move to Next",
    icon: Clock3Icon,
    badge: "secondary",
  },
  active: {
    label: "Working now",
    actionLabel: "Start work",
    icon: Loader2Icon,
    badge: "info",
  },
  review: {
    label: "Review",
    actionLabel: "Send to review",
    icon: EyeIcon,
    badge: "warning",
  },
  blocked: {
    label: "Blocked",
    actionLabel: "Mark blocked",
    icon: CircleAlertIcon,
    badge: "warning",
  },
  done: {
    label: "Done",
    actionLabel: "Mark done",
    icon: CheckCircle2Icon,
    badge: "success",
  },
};

const WORK_ITEM_STATUSES = Object.keys(STATUS_CONFIG) as MissionWorkItemStatus[];

function normalizeApprovalCount(count: number): number {
  return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
}

function statusItems(
  mission: MissionProjectState,
  status: MissionWorkItemStatus,
): ReadonlyArray<MissionWorkItem> {
  return mission.workItems.filter((workItem) => workItem.status === status);
}

function TeamSummary({
  team,
  onOpen,
}: {
  readonly team: PresentedAgentTeamRun;
  readonly onOpen: () => void;
}) {
  const members = [team.run.lead, ...team.run.workers];
  const activeCount = members.filter((member) => member.status === "running").length;
  const attentionCount = members.filter((member) => member.status === "failed").length;
  const knownWorkerTokens = team.run.workers.flatMap((worker) =>
    worker.tokens === null ? [] : [worker.tokens],
  );
  const tokenTotal = knownWorkerTokens.reduce((total, tokens) => total + tokens, 0);

  return (
    <button
      type="button"
      className="group flex w-full items-center gap-3 rounded-xl border border-border/65 bg-card/55 px-3 py-2.5 text-left shadow-xs/5 transition-colors hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="mission-agent-team"
      onClick={onOpen}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <UsersIcon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-medium">{team.title}</span>
          <Badge
            size="sm"
            variant={attentionCount > 0 ? "warning" : activeCount > 0 ? "info" : "outline"}
          >
            {attentionCount > 0
              ? `${attentionCount} attention`
              : activeCount > 0
                ? `${activeCount} active`
                : team.run.status}
          </Badge>
        </span>
        <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
          {members.length} agents ·{" "}
          {knownWorkerTokens.length > 0
            ? `${formatAgentTokens(tokenTotal)} worker tokens`
            : "tokens pending"}
        </span>
      </span>
      <span className="text-[10px] font-medium text-muted-foreground transition-colors group-hover:text-foreground">
        Open
      </span>
    </button>
  );
}

function ApprovalCallout({
  count,
  onOpen,
}: {
  readonly count: number;
  readonly onOpen: () => void;
}) {
  if (count === 0) return null;

  return (
    <button
      type="button"
      className="flex w-full items-center gap-3 rounded-xl border border-warning/25 bg-warning/6 px-3 py-2.5 text-left outline-none transition-colors hover:bg-warning/10 focus-visible:ring-2 focus-visible:ring-ring"
      data-testid="mission-pending-approval"
      onClick={onOpen}
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/12 text-warning-foreground">
        <ShieldAlertIcon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium">
          {count} {count === 1 ? "approval needs you" : "approvals need you"}
        </span>
        <span className="mt-0.5 block text-[11px] text-muted-foreground">
          Review the request before work continues.
        </span>
      </span>
      <span className="text-[10px] font-medium text-warning-foreground">Review</span>
    </button>
  );
}

function WorkItemRow({
  item,
  index,
  totalCount,
  onRename,
  onSetStatus,
  onMove,
  onRemove,
}: {
  readonly item: MissionWorkItem;
  readonly index: number;
  readonly totalCount: number;
  readonly onRename: (title: string) => void;
  readonly onSetStatus: (status: MissionWorkItemStatus) => void;
  readonly onMove: (direction: "up" | "down") => void;
  readonly onRemove: () => void;
}) {
  const config = STATUS_CONFIG[item.status];
  const StatusIcon = config.icon;

  return (
    <div
      className={cn(
        "group flex min-w-0 items-start gap-2 rounded-lg border border-border/60 bg-background/55 px-2.5 py-2",
        item.status === "active" && "border-info/25 bg-info/4",
        item.status === "blocked" && "border-warning/25 bg-warning/4",
      )}
      data-status={item.status}
      data-testid={`mission-work-item-${item.id}`}
    >
      <StatusIcon
        className={cn(
          "mt-1 size-3.5 shrink-0 text-muted-foreground",
          item.status === "active" && "animate-spin text-info",
          item.status === "blocked" && "text-warning-foreground",
          item.status === "done" && "text-success",
        )}
        aria-hidden="true"
      />
      <input
        key={item.updatedAt}
        type="text"
        defaultValue={item.title}
        aria-label={`Rename ${item.title}`}
        className={cn(
          "min-w-0 flex-1 bg-transparent py-0.5 text-xs leading-5 text-foreground outline-none placeholder:text-muted-foreground focus-visible:underline focus-visible:underline-offset-4",
          item.status === "done" && "text-muted-foreground line-through",
        )}
        data-testid={`mission-work-item-title-${item.id}`}
        onBlur={(event) => onRename(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon-xs"
              variant="ghost"
              className="-mr-1 -mt-0.5 text-muted-foreground"
              aria-label={`Actions for ${item.title}`}
            />
          }
        >
          <EllipsisIcon />
        </MenuTrigger>
        <MenuPopup align="end" className="min-w-44">
          {WORK_ITEM_STATUSES.map((status) => {
            const action = STATUS_CONFIG[status];
            const ActionIcon = action.icon;
            return (
              <MenuItem
                key={status}
                data-status-target={status}
                disabled={status === item.status}
                onClick={() => onSetStatus(status)}
              >
                <ActionIcon />
                {action.actionLabel}
              </MenuItem>
            );
          })}
          <MenuSeparator />
          <MenuItem data-move-direction="up" disabled={index === 0} onClick={() => onMove("up")}>
            <ArrowUpIcon />
            Move up
          </MenuItem>
          <MenuItem
            data-move-direction="down"
            disabled={index >= totalCount - 1}
            onClick={() => onMove("down")}
          >
            <ArrowDownIcon />
            Move down
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            variant="destructive"
            data-testid={`mission-delete-work-item-${item.id}`}
            onClick={onRemove}
          >
            <Trash2Icon />
            Delete task
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}

function MissionSection({
  title,
  icon,
  items,
  allItems,
  emptyMessage,
  children,
  onRename,
  onSetStatus,
  onMove,
  onRemove,
}: {
  readonly title: string;
  readonly icon: ReactNode;
  readonly items: ReadonlyArray<MissionWorkItem>;
  readonly allItems: ReadonlyArray<MissionWorkItem>;
  readonly emptyMessage: string;
  readonly children?: ReactNode;
  readonly onRename: (workItemId: string, title: string) => void;
  readonly onSetStatus: (workItemId: string, status: MissionWorkItemStatus) => void;
  readonly onMove: (workItemId: string, direction: "up" | "down") => void;
  readonly onRemove: (workItemId: string) => void;
}) {
  return (
    <section className="min-w-0 rounded-xl border border-border/55 bg-card/35 p-3">
      <div className="mb-2.5 flex items-center gap-2">
        <span className="text-muted-foreground">{icon}</span>
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {title}
        </h3>
        <Badge size="sm" variant="outline" className="ml-auto tabular-nums">
          {items.length}
        </Badge>
      </div>
      {children}
      <div className={cn("space-y-1.5", children && "mt-2")}>
        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border/55 px-3 py-4 text-center text-[11px] text-muted-foreground/70">
            {emptyMessage}
          </p>
        ) : (
          items.map((item) => (
            <WorkItemRow
              key={item.id}
              item={item}
              index={allItems.findIndex((candidate) => candidate.id === item.id)}
              totalCount={allItems.length}
              onRename={(titleValue) => onRename(item.id, titleValue)}
              onSetStatus={(status) => onSetStatus(item.id, status)}
              onMove={(direction) => onMove(item.id, direction)}
              onRemove={() => onRemove(item.id)}
            />
          ))
        )}
      </div>
    </section>
  );
}

function WorkItemComposer({ onAdd }: { readonly onAdd: (title: string) => void }) {
  const handleSubmit = (formData: FormData) => {
    const title = formData.get("workItemTitle");
    if (typeof title === "string" && title.trim().length > 0) {
      onAdd(title);
    }
  };

  return (
    <form action={handleSubmit} className="w-full" data-testid="mission-add-work-item-form">
      <InputGroup>
        <InputGroupInput
          name="workItemTitle"
          aria-label="Add a task"
          placeholder="Add the next useful task…"
          autoComplete="off"
        />
        <InputGroupAddon align="inline-end">
          <Button type="submit" size="icon-xs" variant="ghost" aria-label="Add task">
            <PlusIcon />
          </Button>
        </InputGroupAddon>
      </InputGroup>
    </form>
  );
}

function FocusDayView(props: MissionControlPanelViewProps) {
  const activeItems = statusItems(props.mission, "active");
  const queuedItems = statusItems(props.mission, "queued");
  const needsYouItems = props.mission.workItems.filter(
    (item) => item.status === "review" || item.status === "blocked",
  );

  const sharedSectionProps = {
    allItems: props.mission.workItems,
    onRename: props.onRenameWorkItem,
    onSetStatus: props.onSetWorkItemStatus,
    onMove: props.onMoveWorkItem,
    onRemove: props.onRemoveWorkItem,
  };

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 @3xl/mission:grid-cols-2">
      <MissionSection
        {...sharedSectionProps}
        title="Working now"
        icon={<Loader2Icon className="size-3.5" aria-hidden="true" />}
        items={activeItems}
        emptyMessage="Start one task when you are ready to focus."
      />
      <MissionSection
        {...sharedSectionProps}
        title="Next"
        icon={<ListTodoIcon className="size-3.5" aria-hidden="true" />}
        items={queuedItems}
        emptyMessage="Your queue is clear."
      />
      <MissionSection
        {...sharedSectionProps}
        title="Needs you"
        icon={<CircleAlertIcon className="size-3.5" aria-hidden="true" />}
        items={needsYouItems}
        emptyMessage="Nothing needs your decision."
      >
        <ApprovalCallout
          count={normalizeApprovalCount(props.pendingApprovalCount)}
          onOpen={props.onShowPendingApproval}
        />
      </MissionSection>
      <MissionSection
        {...sharedSectionProps}
        title="Done today"
        icon={<CheckCircle2Icon className="size-3.5" aria-hidden="true" />}
        items={props.completedToday}
        emptyMessage="Completed work will collect here."
      />
    </div>
  );
}

function FlowView(props: MissionControlPanelViewProps) {
  const approvalCount = normalizeApprovalCount(props.pendingApprovalCount);
  return (
    <div className="space-y-3">
      <ApprovalCallout count={approvalCount} onOpen={props.onShowPendingApproval} />
      <div className="grid min-w-0 grid-cols-1 gap-3 @3xl/mission:grid-cols-2 @5xl/mission:grid-cols-5">
        {WORK_ITEM_STATUSES.map((status) => {
          const config = STATUS_CONFIG[status];
          const StatusIcon = config.icon;
          const items = statusItems(props.mission, status);
          return (
            <MissionSection
              key={status}
              title={config.label}
              icon={<StatusIcon className="size-3.5" aria-hidden="true" />}
              items={items}
              allItems={props.mission.workItems}
              emptyMessage="No work here."
              onRename={props.onRenameWorkItem}
              onSetStatus={props.onSetWorkItemStatus}
              onMove={props.onMoveWorkItem}
              onRemove={props.onRemoveWorkItem}
            />
          );
        })}
      </div>
    </div>
  );
}

export function MissionControlPanelView(props: MissionControlPanelViewProps) {
  const isEmpty = props.mission.goal.trim().length === 0 && props.mission.workItems.length === 0;

  return (
    <div
      className="@container/mission flex h-full min-h-0 min-w-0 flex-col bg-background"
      data-mission-view={props.mission.viewMode}
      data-project-key={props.projectKey}
    >
      <header className="flex shrink-0 flex-col gap-3 border-b border-border/60 px-4 py-3 @2xl/mission:flex-row @2xl/mission:items-center">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <TargetIcon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">Mission Control</h2>
            <p className="truncate text-[11px] text-muted-foreground">{props.projectTitle}</p>
          </div>
        </div>
        <div
          className="grid grid-cols-2 gap-1 rounded-lg bg-muted/55 p-1 @2xl/mission:ml-auto"
          aria-label="Mission Control view"
        >
          <Button
            size="xs"
            variant={props.mission.viewMode === "focus" ? "secondary" : "ghost"}
            className="border-0 shadow-none"
            data-view-mode="focus"
            aria-pressed={props.mission.viewMode === "focus"}
            onClick={() => props.onSetViewMode("focus")}
          >
            Focus Day
          </Button>
          <Button
            size="xs"
            variant={props.mission.viewMode === "flow" ? "secondary" : "ghost"}
            className="border-0 shadow-none"
            data-view-mode="flow"
            aria-pressed={props.mission.viewMode === "flow"}
            onClick={() => props.onSetViewMode("flow")}
          >
            High Volume
          </Button>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <main className="mx-auto w-full max-w-7xl space-y-3 p-3 @2xl/mission:p-4">
          <Card className="overflow-hidden rounded-xl border-border/65 bg-card/45 shadow-none">
            <CardHeader className="gap-2 border-b border-border/45 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <CircleDotIcon className="size-3.5 text-primary" aria-hidden="true" />
                <CardTitle className="text-xs">Main goal</CardTitle>
              </div>
              <CardAction>
                <Badge size="sm" variant="outline">
                  {props.mission.viewMode === "focus" ? "Focus Day" : "High Volume"}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardPanel className="p-3">
              <Textarea
                size="sm"
                value={props.mission.goal}
                aria-label="Main project goal"
                data-testid="mission-goal"
                placeholder="What are we trying to accomplish?"
                className="bg-background/65"
                onChange={(event) => props.onSetGoal(event.currentTarget.value)}
              />
            </CardPanel>
          </Card>

          {isEmpty ? (
            <div
              className="flex items-start gap-3 rounded-xl border border-dashed border-primary/25 bg-primary/4 px-3 py-3"
              data-testid="mission-empty-onboarding"
            >
              <SparklesIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <div>
                <p className="text-xs font-medium">Give today a clear direction.</p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                  Set the goal, add the first useful task, then let SLATE keep the work visible.
                </p>
              </div>
            </div>
          ) : null}

          <WorkItemComposer onAdd={props.onAddWorkItem} />

          {props.agentTeam ? (
            <TeamSummary team={props.agentTeam} onOpen={props.onOpenAgentTeam} />
          ) : null}

          {props.mission.viewMode === "focus" ? (
            <FocusDayView {...props} />
          ) : (
            <FlowView {...props} />
          )}
        </main>
      </ScrollArea>
    </div>
  );
}

export function MissionControlPanel(props: MissionControlPanelProps) {
  const mission = useMissionControlStore((state) =>
    selectMissionProjectState(state.byProjectKey, props.projectKey),
  );
  const setGoal = useMissionControlStore((state) => state.setGoal);
  const setViewMode = useMissionControlStore((state) => state.setViewMode);
  const addWorkItem = useMissionControlStore((state) => state.addWorkItem);
  const renameWorkItem = useMissionControlStore((state) => state.renameWorkItem);
  const setWorkItemStatus = useMissionControlStore((state) => state.setWorkItemStatus);
  const moveWorkItem = useMissionControlStore((state) => state.moveWorkItem);
  const removeWorkItem = useMissionControlStore((state) => state.removeWorkItem);
  const completedToday = selectMissionCompletedToday(mission);

  return (
    <MissionControlPanelView
      {...props}
      mission={mission}
      completedToday={completedToday}
      onSetGoal={(goal) => setGoal(props.projectKey, goal)}
      onSetViewMode={(viewMode) => setViewMode(props.projectKey, viewMode)}
      onAddWorkItem={(title) => {
        addWorkItem(props.projectKey, title);
      }}
      onRenameWorkItem={(workItemId, title) => renameWorkItem(props.projectKey, workItemId, title)}
      onSetWorkItemStatus={(workItemId, status) =>
        setWorkItemStatus(props.projectKey, workItemId, status)
      }
      onMoveWorkItem={(workItemId, direction) =>
        moveWorkItem(props.projectKey, workItemId, direction)
      }
      onRemoveWorkItem={(workItemId) => removeWorkItem(props.projectKey, workItemId)}
    />
  );
}
