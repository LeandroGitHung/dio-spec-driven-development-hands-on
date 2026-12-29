import { Module } from "@nestjs/common";
import { KNOWLEDGE_INDEX } from "../../domain/knowledge/knowledge-index.js";
import { PROGRESSION_STRATEGY } from "../../domain/progression/progression-strategy.js";
import { strategyFor } from "../../domain/progression/progression-strategies.js";
import { loadKnowledge } from "../../infrastructure/knowledge/knowledge-loader.js";
import { currentGameSlug } from "./game-config.js";

/**
 * Fronteira entre jogos: um único `GAME_SLUG` decide a wiki carregada no boot
 * (`KNOWLEDGE_INDEX`) e a estratégia de progressão (`PROGRESSION_STRATEGY`).
 */
@Module({
  providers: [
    {
      provide: KNOWLEDGE_INDEX,
      useFactory: () => loadKnowledge(currentGameSlug()),
    },
    {
      provide: PROGRESSION_STRATEGY,
      useFactory: () => strategyFor(currentGameSlug()),
    },
  ],
  exports: [KNOWLEDGE_INDEX, PROGRESSION_STRATEGY],
})
export class GameModule {}
