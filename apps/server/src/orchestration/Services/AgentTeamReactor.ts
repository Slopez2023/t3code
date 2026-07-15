import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";

export interface AgentTeamReactorShape {
  readonly start: () => Effect.Effect<void, never, Scope.Scope>;
  readonly drain: Effect.Effect<void>;
}

export class AgentTeamReactor extends Context.Service<AgentTeamReactor, AgentTeamReactorShape>()(
  "t3/orchestration/Services/AgentTeamReactor",
) {}
