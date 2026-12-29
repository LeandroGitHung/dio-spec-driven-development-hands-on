import { Inject, Injectable, Optional } from "@nestjs/common";
import {
  GAME_EVENT_MAP,
  GAME_TOPIC,
  type GameEvent,
  type PlayerProfile,
} from "../../domain/events/game-events.js";
import { EventBusService } from "../event-bus/event-bus.service.js";
import {
  type PlayerWorldState,
  type ProgressionRecommendation,
  nextGoalArea,
} from "../../domain/progression/progression-rules.js";
import {
  PROGRESSION_STRATEGY,
  type ProgressionStrategy,
  type TelemetryInput,
} from "../../domain/progression/progression-strategy.js";
import { strategyForIndex } from "../../domain/progression/progression-strategies.js";
import {
  KNOWLEDGE_INDEX,
  type KnowledgeIndex,
} from "../../domain/knowledge/knowledge-index.js";

const TELEMETRY_TOPICS = [
  ...new Set(Object.values(GAME_EVENT_MAP).flat()),
] as const;

/**
 * Assina a telemetria e o perfil, consulta o `KnowledgeIndex` (in-memory,
 * carregado no boot) e publica `game/recommendations` via uma
 * `ProgressionStrategy` escolhida pelo jogo.
 */
@Injectable()
export class ProgressionAdvisorService {
  private readonly states = new Map<string, PlayerWorldState>();
  private readonly lastMessage = new Map<string, string>();
  private readonly strategy: ProgressionStrategy;

  constructor(
    @Inject(EventBusService) private readonly bus: EventBusService,
    @Inject(KNOWLEDGE_INDEX) private readonly index: KnowledgeIndex,
    @Optional()
    @Inject(PROGRESSION_STRATEGY)
    strategy?: ProgressionStrategy,
  ) {
    this.strategy = strategy ?? strategyForIndex(index);
    for (const topic of TELEMETRY_TOPICS) {
      this.bus.subscribe(topic, (e) => this.onTelemetry(e));
    }
    this.bus.subscribe(GAME_TOPIC.profileChanged, (e) => this.onProfile(e));
  }

  private keyOf(sessionId: string, playerId?: string): string {
    return `${sessionId}::${playerId ?? ""}`;
  }

  private stateOf(sessionId: string, playerId?: string): PlayerWorldState {
    const key = this.keyOf(sessionId, playerId);
    let state = this.states.get(key);
    if (state === undefined) {
      state = this.strategy.emptyState(sessionId, "casual", playerId);
      this.states.set(key, state);
    }
    return state;
  }

  private onTelemetry(event: GameEvent): void {
    const key = this.keyOf(event.sessionId, event.playerId);
    const next = this.strategy.observe(this.index, this.stateOf(event.sessionId, event.playerId), {
      type: event.type,
      sessionId: event.sessionId,
      playerId: event.playerId,
      gameSlug: event.gameSlug,
      ts: event.ts,
      data: event.data as TelemetryInput["data"],
    });
    this.states.set(key, next);
    this.publishIfNew(next, this.strategy.recommend(this.index, next), event.ts);
  }

  private onProfile(event: GameEvent): void {
    const key = this.keyOf(event.sessionId, event.playerId);
    const profile = (event.data as { profile: PlayerProfile }).profile;
    const updated: PlayerWorldState = {
      ...this.stateOf(event.sessionId, event.playerId),
      profile,
    };
    this.states.set(key, updated);
    this.publishIfNew(updated, this.strategy.recommend(this.index, updated), event.ts);
  }

  private publishIfNew(
    state: PlayerWorldState,
    recommendation: ProgressionRecommendation | undefined,
    ts: number,
  ): void {
    if (recommendation === undefined) return;
    const key = this.keyOf(state.sessionId, state.playerId);
    const messageKey = `${recommendation.profile}:${recommendation.message}`;
    if (this.lastMessage.get(key) === messageKey) return;
    this.lastMessage.set(key, messageKey);
    this.bus.publish({
      type: GAME_TOPIC.recommendations,
      sessionId: state.sessionId,
      gameSlug: state.gameSlug,
      playerId: state.playerId,
      ts,
      data: {
        source: recommendation.source,
        profile: recommendation.profile,
        message: recommendation.message,
        evidence: recommendation.evidence,
      },
    });
  }
}

export { nextGoalArea };
