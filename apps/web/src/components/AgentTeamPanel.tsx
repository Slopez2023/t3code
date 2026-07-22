import {
  BotIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  Clock3Icon,
  Loader2Icon,
  PauseCircleIcon,
  ShieldCheckIcon,
  SquareIcon,
  UsersIcon,
} from "lucide-react";

import { cn } from "~/lib/utils";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardAction, CardFooter, CardHeader, CardPanel, CardTitle } from "./ui/card";

export type AgentTeamRunStatus =
  | "queued"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled";

export type AgentTeamMemberStatus = AgentTeamRunStatus;

export interface AgentTeamLead {
  readonly id: string;
  readonly label: string;
  readonly model: string;
  readonly status: AgentTeamMemberStatus;
}

export interface AgentTeamWorker {
  readonly id: string;
  readonly role: string;
  readonly title: string;
  readonly provider: string;
  readonly model: string;
  readonly status: AgentTeamMemberStatus;
  readonly elapsedMs: number | null;
  readonly tokens: number | null;
}

export interface AgentTeamRun {
  readonly id: string;
  readonly status: AgentTeamRunStatus;
  readonly lead: AgentTeamLead;
  readonly workers: ReadonlyArray<AgentTeamWorker>;
}

export interface AgentTeamPanelProps {
  readonly run: AgentTeamRun;
  readonly onOpenAgent: (agentId: string) => void;
  readonly onCancel: () => void;
  readonly className?: string;
}

const STATUS_LABEL: Record<AgentTeamMemberStatus, string> = {
  queued: "Queued",
  running: "Running",
  waiting: "Waiting",
  completed: "Complete",
  failed: "Needs attention",
  cancelled: "Cancelled",
};

const STATUS_BADGE_VARIANT: Record<
  AgentTeamRunStatus,
  "secondary" | "info" | "warning" | "success" | "error" | "outline"
> = {
  queued: "secondary",
  running: "info",
  waiting: "warning",
  completed: "success",
  failed: "error",
  cancelled: "outline",
};

const CANCELLABLE_STATUSES = new Set<AgentTeamRunStatus>(["queued", "running", "waiting"]);

export function formatAgentElapsed(elapsedMs: number | null): string {
  if (elapsedMs === null) return "—";

  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1_000));
  if (totalSeconds < 60) return `${totalSeconds}s`;

  const totalMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (totalMinutes < 60) return seconds === 0 ? `${totalMinutes}m` : `${totalMinutes}m ${seconds}s`;

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

export function formatAgentTokens(tokens: number | null): string {
  if (tokens === null) return "—";

  const normalized = Math.max(0, Math.round(tokens));
  if (normalized < 1_000) return String(normalized);
  if (normalized < 1_000_000) {
    const compact = normalized / 1_000;
    return `${compact < 10 ? compact.toFixed(1).replace(/\.0$/, "") : Math.round(compact)}k`;
  }

  const compact = normalized / 1_000_000;
  return `${compact < 10 ? compact.toFixed(1).replace(/\.0$/, "") : Math.round(compact)}m`;
}

function MemberStatusIcon({ status }: { readonly status: AgentTeamMemberStatus }) {
  switch (status) {
    case "running":
      return <Loader2Icon aria-hidden="true" className="size-3.5 animate-spin text-info" />;
    case "completed":
      return <CircleCheckIcon aria-hidden="true" className="size-3.5 text-success" />;
    case "failed":
      return <CircleAlertIcon aria-hidden="true" className="size-3.5 text-destructive" />;
    case "waiting":
      return <PauseCircleIcon aria-hidden="true" className="size-3.5 text-warning" />;
    case "cancelled":
      return <SquareIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />;
    case "queued":
      return <Clock3Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />;
  }
}

function countStatuses(run: AgentTeamRun) {
  const statuses = [run.lead.status, ...run.workers.map((worker) => worker.status)];
  return {
    total: statuses.length,
    active: statuses.filter((status) => status === "running").length,
    complete: statuses.filter((status) => status === "completed").length,
    attention: statuses.filter((status) => status === "failed").length,
  };
}

export function AgentTeamPanel({ run, onOpenAgent, onCancel, className }: AgentTeamPanelProps) {
  const counts = countStatuses(run);

  return (
    <Card
      aria-label={`Agent team ${run.id}`}
      className={cn("overflow-hidden rounded-xl", className)}
      data-team-id={run.id}
      data-team-status={run.status}
    >
      <CardHeader className="gap-3 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <UsersIcon aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0">
            <CardTitle className="text-sm">Agent team</CardTitle>
            <p className="truncate font-mono text-[10px] text-muted-foreground">{run.id}</p>
          </div>
        </div>
        <CardAction>
          <Badge size="sm" variant={STATUS_BADGE_VARIANT[run.status]}>
            {STATUS_LABEL[run.status]}
          </Badge>
        </CardAction>

        <div
          aria-label={`Team summary: ${counts.total} agents, ${counts.active} active, ${counts.complete} complete, ${counts.attention} need attention`}
          className="col-span-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground"
        >
          <span>{counts.total} agents</span>
          <span>
            <strong className="font-medium text-foreground">{counts.active}</strong> active
          </span>
          <span>
            <strong className="font-medium text-foreground">{counts.complete}</strong> done
          </span>
          {counts.attention > 0 ? (
            <span className="text-destructive">
              <strong className="font-medium">{counts.attention}</strong> attention
            </span>
          ) : null}
        </div>
      </CardHeader>

      <CardPanel className="space-y-3 px-3 py-3">
        <section aria-labelledby={`agent-team-${run.id}-lead`}>
          <h3
            className="mb-1.5 px-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
            id={`agent-team-${run.id}-lead`}
          >
            Lead
          </h3>
          <button
            aria-label={`Open ${run.lead.label}`}
            className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border/70 bg-muted/25 px-3 py-2 text-left outline-none transition-colors hover:bg-muted/55 focus-visible:ring-2 focus-visible:ring-ring"
            data-agent-id={run.lead.id}
            data-testid={`agent-team-row-${run.lead.id}`}
            onClick={() => onOpenAgent(run.lead.id)}
            type="button"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-background text-primary shadow-xs">
              <BotIcon aria-hidden="true" className="size-3.5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <span className="truncate">{run.lead.label}</span>
                <MemberStatusIcon status={run.lead.status} />
              </span>
              <span className="block truncate font-mono text-[10px] text-muted-foreground">
                {run.lead.model}
              </span>
            </span>
            <span className="sr-only">{STATUS_LABEL[run.lead.status]}</span>
            <ChevronRightIcon aria-hidden="true" className="size-3.5 text-muted-foreground/70" />
          </button>
        </section>

        <section aria-labelledby={`agent-team-${run.id}-workers`}>
          <h3
            className="mb-1.5 px-1 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase"
            id={`agent-team-${run.id}-workers`}
          >
            Workers
          </h3>
          <div className="divide-y overflow-hidden rounded-lg border border-border/70">
            {run.workers.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                No workers assigned yet.
              </p>
            ) : (
              run.workers.map((worker) => (
                <button
                  aria-label={`Open ${worker.title}`}
                  className="group flex w-full cursor-pointer items-center gap-2.5 bg-card px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted/45 focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  data-agent-id={worker.id}
                  data-testid={`agent-team-row-${worker.id}`}
                  key={worker.id}
                  onClick={() => onOpenAgent(worker.id)}
                  type="button"
                >
                  <span className="mt-0.5 self-start">
                    <MemberStatusIcon status={worker.status} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-xs font-medium">{worker.title}</span>
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium tracking-wide text-muted-foreground uppercase">
                        {worker.role}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[10px] text-muted-foreground">
                      {worker.provider} · {worker.model}
                    </span>
                    <span className="mt-1 flex items-center gap-3 text-[10px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Clock3Icon aria-hidden="true" className="size-3" />
                        {formatAgentElapsed(worker.elapsedMs)}
                      </span>
                      <span>{formatAgentTokens(worker.tokens)} tokens</span>
                      <span className="sr-only">{STATUS_LABEL[worker.status]}</span>
                    </span>
                  </span>
                  <ChevronRightIcon
                    aria-hidden="true"
                    className="size-3.5 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5"
                  />
                </button>
              ))
            )}
          </div>
        </section>
      </CardPanel>

      <CardFooter className="justify-between gap-3 border-t bg-muted/20 px-4 py-2.5">
        <p
          className="flex min-w-0 items-start gap-1.5 text-[10px] leading-relaxed text-muted-foreground"
          role="note"
        >
          <ShieldCheckIcon aria-hidden="true" className="mt-0.5 size-3 shrink-0 text-primary" />
          <span>
            Agents stay isolated. SLATE asks before merge, push, deploy, or sensitive changes.
          </span>
        </p>
        {CANCELLABLE_STATUSES.has(run.status) ? (
          <Button
            aria-label="Cancel agent team"
            className="shrink-0"
            data-testid="agent-team-cancel"
            onClick={onCancel}
            size="xs"
            variant="outline"
          >
            <SquareIcon aria-hidden="true" />
            Cancel
          </Button>
        ) : null}
      </CardFooter>
    </Card>
  );
}
