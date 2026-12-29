import { Module } from "@nestjs/common";
import { EventBusModule } from "../event-bus/event-bus.module.js";
import { GameModule } from "../game/game.module.js";
import { ProgressionAdvisorService } from "./progression-advisor.service.js";

/**
 * O advisor de progressão: assina a telemetria e o perfil, consulta o
 * KnowledgeIndex (carregado da wiki no boot) e publica recomendações.
 */
@Module({
  imports: [EventBusModule, GameModule],
  providers: [ProgressionAdvisorService],
  exports: [ProgressionAdvisorService],
})
export class AdvisorModule {}
