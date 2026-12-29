import { Inject, Injectable } from "@nestjs/common";
import {
  GAME_EVENT_MAP,
  GAME_TOPIC,
  type GameEvent,
  type PlayerProfile,
} from "../../domain/events/game-events.js";
import { EventBusService } from "../event-bus/event-bus.service.js";
import {
  inferProfileFor,
  observe,
  type ProfileResult,
} from "../../domain/profiler/infer-profile.js";
import {
  KNOWLEDGE_INDEX,
  type KnowledgeIndex,
} from "../../domain/knowledge/knowledge-index.js";

interface ProfileSnapshot {
  profile: PlayerProfile;
  confidence: number;
  signals: string[];
}

const TELEMETRY_TOPICS = [
  ...new Set(Object.values(GAME_EVENT_MAP).flat()),
] as const;

/**
 * Assina a telemetria no construtor, agrega os sinais por (sessionId, playerId)
 * e publica `game/profile_changed` — na primeira inferência (após o bootstrap)
 * e em mudanças. As regras de inferência são puras (`domain/profiler`).
 */
@Injectable()
export class PlayerProfilerService {
  private readonly sessions = new Map<string, GameEvent[]>();
  private readonly inferred = new Map<string, ProfileSnapshot>();
  private readonly specialSectors: readonly string[];

  constructor(
    @Inject(EventBusService) private readonly bus: EventBusService,
    @Inject(KNOWLEDGE_INDEX) index: KnowledgeIndex,
  ) {
    this.specialSectors = index.setores
      .filter((s) => s.kind === "especial")
      .map((s) => s.id);
    for (const topic of TELEMETRY_TOPICS) {
      this.bus.subscribe(topic, (e) => this.onTelemetry(e));
    }
  }

  private keyOf(event: GameEvent): string {
    return `${event.sessionId}::${event.playerId ?? ""}`;
  }

  private onTelemetry(event: GameEvent): void {
    const key = this.keyOf(event);
    const state = this.sessions.get(key) ?? [];
    const next = observe(state, event);
    this.sessions.set(key, next);

    const result: ProfileResult | undefined = inferProfileFor(
      event.gameSlug ?? "super-mario-world",
      next,
      { specialSectors: this.specialSectors },
    );
    if (!result) return;

    const previous = this.inferred.get(key);
    if (previous?.profile === result.profile) return;

    const snapshot: ProfileSnapshot = {
      profile: result.profile,
      confidence: result.confidence,
      signals: result.signals,
    };
    this.inferred.set(key, snapshot);
    this.bus.publish({
      type: GAME_TOPIC.profileChanged,
      sessionId: event.sessionId,
      gameSlug: event.gameSlug,
      playerId: event.playerId,
      ts: event.ts,
      data: snapshot,
    });
  }
}
