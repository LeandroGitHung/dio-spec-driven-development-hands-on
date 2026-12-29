import { type PlayerProfile } from "../events/game-events.js";
import { type KnowledgeIndex } from "../knowledge/knowledge-index.js";
import {
  emptyWorldState,
  observeWorld,
  progressionRecommendation,
  type PlayerWorldState,
  type ProgressionRecommendation,
} from "./progression-rules.js";
import { type ProgressionStrategy, type TelemetryInput } from "./progression-strategy.js";

export const smwStrategy: ProgressionStrategy = {
  game: "super-mario-world",
  emptyState(sessionId, profile: PlayerProfile, playerId?: string): PlayerWorldState {
    return { ...emptyWorldState(sessionId, profile), playerId, gameSlug: this.game };
  },
  observe(
    _index: KnowledgeIndex,
    state: PlayerWorldState,
    event: TelemetryInput,
  ): PlayerWorldState {
    return observeWorld(state, event);
  },
  recommend(
    index: KnowledgeIndex,
    state: PlayerWorldState,
  ): ProgressionRecommendation | undefined {
    return progressionRecommendation(index, state);
  },
};
