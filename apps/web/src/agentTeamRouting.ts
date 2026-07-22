import type {
  ModelSelection,
  ProviderDriverKind,
  ProviderInstanceId,
  ServerProvider,
  ServerProviderModel,
} from "@t3tools/contracts";

export type AgentTeamWorkerRole = "scout" | "reviewer";

interface ReadOnlyWorkerAssignmentBase {
  readonly providerDriver: ProviderDriverKind;
  readonly modelSelection: ModelSelection;
  readonly sandboxMode: "read-only";
}

export interface ScoutWorkerAssignment extends ReadOnlyWorkerAssignmentBase {
  readonly role: "scout";
  readonly displayName: "Scout";
}

export interface ReviewerWorkerAssignment extends ReadOnlyWorkerAssignmentBase {
  readonly role: "reviewer";
  readonly displayName: "Reviewer";
}

export type AgentTeamWorkerAssignment = ScoutWorkerAssignment | ReviewerWorkerAssignment;

export type AgentTeamWorkerAssignments = readonly [ScoutWorkerAssignment, ReviewerWorkerAssignment];

export function describeAgentTeamDestinations(
  lead: ModelSelection,
  workers: AgentTeamWorkerAssignments,
): string {
  return [
    `Lead: ${lead.instanceId}/${lead.model}`,
    ...workers.map(
      (worker) =>
        `${worker.displayName}: ${worker.modelSelection.instanceId}/${worker.modelSelection.model}`,
    ),
  ].join(" · ");
}

export function isAgentTeamToggleAvailable(input: {
  readonly enabled: boolean;
  readonly taskAvailable: boolean;
  readonly hasUnsupportedContent: boolean;
  readonly routesAvailable: boolean;
}): boolean {
  return (
    input.enabled || (input.taskAvailable && !input.hasUnsupportedContent && input.routesAvailable)
  );
}

interface ModelCandidate {
  readonly key: string;
  readonly providerDriver: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
  readonly model: ServerProviderModel;
  readonly scoutScore: number;
  readonly reviewerScore: number;
}

const FAST_MODEL_TOKEN_WEIGHTS: Readonly<Record<string, number>> = {
  nano: 12,
  mini: 11,
  flash: 10,
  haiku: 10,
  fast: 9,
  instant: 8,
  lite: 8,
  small: 7,
  spark: 7,
  economy: 6,
  cheap: 6,
  turbo: 5,
};

const STRONG_MODEL_TOKEN_WEIGHTS: Readonly<Record<string, number>> = {
  flagship: 12,
  opus: 11,
  ultra: 10,
  max: 9,
  pro: 8,
  reasoning: 7,
  thinking: 7,
  advanced: 6,
  large: 6,
  sonnet: 5,
};

function modelKey(instanceId: ProviderInstanceId, model: string): string {
  return `${instanceId}:${model}`;
}

function modelTokens(model: ServerProviderModel): ReadonlySet<string> {
  const text = [model.slug, model.name, model.shortName, model.subProvider]
    .filter((value): value is string => typeof value === "string")
    .join(" ")
    .toLowerCase();
  return new Set(text.split(/[^a-z0-9]+/u).filter(Boolean));
}

function weightedTokenScore(
  tokens: ReadonlySet<string>,
  weights: Readonly<Record<string, number>>,
): number {
  let score = 0;
  for (const token of tokens) {
    score += weights[token] ?? 0;
  }
  return score;
}

function toCandidate(provider: ServerProvider, model: ServerProviderModel): ModelCandidate {
  const tokens = modelTokens(model);
  const fastScore = weightedTokenScore(tokens, FAST_MODEL_TOKEN_WEIGHTS);
  const strongScore = weightedTokenScore(tokens, STRONG_MODEL_TOKEN_WEIGHTS);
  return {
    key: modelKey(provider.instanceId, model.slug),
    providerDriver: provider.driver,
    instanceId: provider.instanceId,
    model,
    scoutScore: fastScore - strongScore,
    reviewerScore: strongScore - fastScore,
  };
}

function isEligibleProvider(provider: ServerProvider): boolean {
  return (
    provider.enabled &&
    provider.installed &&
    provider.availability !== "unavailable" &&
    provider.status === "ready" &&
    provider.auth.status === "authenticated"
  );
}

function collectCandidates(
  providers: ReadonlyArray<ServerProvider>,
): ReadonlyArray<ModelCandidate> {
  const candidates = new Map<string, ModelCandidate>();
  for (const provider of providers) {
    if (!isEligibleProvider(provider)) continue;
    for (const model of provider.models) {
      const candidate = toCandidate(provider, model);
      if (!candidates.has(candidate.key)) {
        candidates.set(candidate.key, candidate);
      }
    }
  }
  return [...candidates.values()];
}

function compareCandidateKeys(left: ModelCandidate, right: ModelCandidate): number {
  return left.key.localeCompare(right.key);
}

function selectScout(
  candidates: ReadonlyArray<ModelCandidate>,
  leadDriver: ProviderDriverKind | null,
  leadModelKey: string,
): ModelCandidate {
  return candidates.toSorted((left, right) => {
    const scoreDifference = right.scoutScore - left.scoutScore;
    if (scoreDifference !== 0) return scoreDifference;

    const leftIsNotLeadPair = left.key !== leadModelKey;
    const rightIsNotLeadPair = right.key !== leadModelKey;
    if (leftIsNotLeadPair !== rightIsNotLeadPair) return leftIsNotLeadPair ? -1 : 1;

    const leftDiffersFromLead = leadDriver !== null && left.providerDriver !== leadDriver;
    const rightDiffersFromLead = leadDriver !== null && right.providerDriver !== leadDriver;
    if (leftDiffersFromLead !== rightDiffersFromLead) return leftDiffersFromLead ? -1 : 1;

    return compareCandidateKeys(left, right);
  })[0]!;
}

function selectReviewer(
  candidates: ReadonlyArray<ModelCandidate>,
  leadDriver: ProviderDriverKind | null,
  scout: ModelCandidate,
  leadModelKey: string,
): ModelCandidate {
  const remaining = candidates.filter((candidate) => candidate.key !== scout.key);
  const diversityPools = [
    remaining.filter(
      (candidate) =>
        candidate.providerDriver !== scout.providerDriver &&
        (leadDriver === null || candidate.providerDriver !== leadDriver),
    ),
    remaining.filter((candidate) => candidate.providerDriver !== scout.providerDriver),
    remaining.filter((candidate) => leadDriver !== null && candidate.providerDriver !== leadDriver),
    remaining,
  ];
  const pool = diversityPools.find((candidatesInPool) => candidatesInPool.length > 0)!;

  return pool.toSorted((left, right) => {
    const scoreDifference = right.reviewerScore - left.reviewerScore;
    if (scoreDifference !== 0) return scoreDifference;

    const leftIsNotLeadPair = left.key !== leadModelKey;
    const rightIsNotLeadPair = right.key !== leadModelKey;
    if (leftIsNotLeadPair !== rightIsNotLeadPair) return leftIsNotLeadPair ? -1 : 1;

    return compareCandidateKeys(left, right);
  })[0]!;
}

function workerModelSelection(candidate: ModelCandidate): ModelSelection {
  return {
    instanceId: candidate.instanceId,
    model: candidate.model.slug,
  };
}

/**
 * Select a small read-only worker team from the currently live provider catalog.
 * Returns null unless two distinct instance/model pairs are available.
 */
export function routeAgentTeamWorkers(
  providers: ReadonlyArray<ServerProvider>,
  activeModelSelection: ModelSelection,
): AgentTeamWorkerAssignments | null {
  const leadModelKey = modelKey(activeModelSelection.instanceId, activeModelSelection.model);
  const candidates = collectCandidates(providers).filter(
    (candidate) => candidate.key !== leadModelKey,
  );
  if (candidates.length < 2) return null;

  const leadProvider = providers.find(
    (provider) => provider.instanceId === activeModelSelection.instanceId,
  );
  const leadDriver = leadProvider?.driver ?? null;
  const scout = selectScout(candidates, leadDriver, leadModelKey);
  const reviewer = selectReviewer(candidates, leadDriver, scout, leadModelKey);

  return [
    {
      role: "scout",
      displayName: "Scout",
      providerDriver: scout.providerDriver,
      modelSelection: workerModelSelection(scout),
      sandboxMode: "read-only",
    },
    {
      role: "reviewer",
      displayName: "Reviewer",
      providerDriver: reviewer.providerDriver,
      modelSelection: workerModelSelection(reviewer),
      sandboxMode: "read-only",
    },
  ];
}
