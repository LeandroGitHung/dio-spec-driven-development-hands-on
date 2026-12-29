import { type GameSlug, isGameSlug } from "../events/game-events.js";
import { type KnowledgeIndex } from "../knowledge/knowledge-index.js";
import { type ProgressionStrategy } from "./progression-strategy.js";
import { smwStrategy } from "./smw-progression-strategy.js";
import { sobreviventesStrategy } from "./sobreviventes-progression-strategy.js";

export const PROGRESSION_STRATEGIES: Record<GameSlug, ProgressionStrategy> = {
  "super-mario-world": smwStrategy,
  sobreviventes: sobreviventesStrategy,
};

export function strategyFor(gameSlug: GameSlug): ProgressionStrategy {
  return PROGRESSION_STRATEGIES[gameSlug];
}

export function strategyForIndex(index: KnowledgeIndex): ProgressionStrategy {
  return isGameSlug(index.game) ? PROGRESSION_STRATEGIES[index.game] : smwStrategy;
}
