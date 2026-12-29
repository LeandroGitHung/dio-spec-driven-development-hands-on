import { type PlayerProfile } from "../events/game-events.js";
import { type KnowledgeIndex } from "../knowledge/knowledge-index.js";
import {
  type PlayerWorldState,
  type ProgressionRecommendation,
} from "./progression-rules.js";

export interface TelemetryInput {
  type: string;
  sessionId: string;
  playerId?: string | undefined;
  gameSlug?: string | undefined;
  ts: number;
  data: {
    area?: string;
    level?: string;
    exit?: string;
    boss?: string;
    reason?: string;
    combined?: boolean;
    delta?: number;
    moral?: number;
    allies?: string[];
    broken?: boolean;
    votedFor?: string;
  };
}

export const PROGRESSION_STRATEGY = Symbol("ProgressionStrategy");

export interface ProgressionStrategy {
  readonly game: string;
  emptyState(
    sessionId: string,
    profile: PlayerProfile,
    playerId?: string,
  ): PlayerWorldState;
  observe(
    index: KnowledgeIndex,
    state: PlayerWorldState,
    event: TelemetryInput,
  ): PlayerWorldState;
  recommend(
    index: KnowledgeIndex,
    state: PlayerWorldState,
  ): ProgressionRecommendation | undefined;
}
