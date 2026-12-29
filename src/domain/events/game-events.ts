// Tipos canônicos de telemetria do jogo — a linguagem do glossário vivendo no código.
// Vocabulário: Super Mario World e Sobreviventes — *Avoid* "quest" e "batalha".

export const GAME_TOPIC = {
  areaEntered: "game/telemetry/area_entered",
  levelStarted: "game/telemetry/level_started",
  levelCompleted: "game/telemetry/level_completed",
  inventoryOpened: "game/telemetry/inventory_opened",
  bossEngaged: "game/telemetry/boss_engaged",
  moralChanged: "game/telemetry/moral_changed",
  allianceDeclared: "game/telemetry/alliance_declared",
  refugeVote: "game/telemetry/refuge_vote",
  profileChanged: "game/profile_changed",
  recommendations: "game/recommendations",
} as const;

export type GameTopic = (typeof GAME_TOPIC)[keyof typeof GAME_TOPIC];

export const GAME_EVENT_MAP = {
  "super-mario-world": [
    GAME_TOPIC.areaEntered,
    GAME_TOPIC.levelStarted,
    GAME_TOPIC.levelCompleted,
    GAME_TOPIC.inventoryOpened,
    GAME_TOPIC.bossEngaged,
  ],
  sobreviventes: [
    GAME_TOPIC.areaEntered,
    GAME_TOPIC.levelStarted,
    GAME_TOPIC.levelCompleted,
    GAME_TOPIC.inventoryOpened,
    GAME_TOPIC.bossEngaged,
    GAME_TOPIC.moralChanged,
    GAME_TOPIC.allianceDeclared,
    GAME_TOPIC.refugeVote,
  ],
} as const satisfies Record<string, readonly GameTopic[]>;

export type GameSlug = keyof typeof GAME_EVENT_MAP;

export const DEFAULT_GAME_SLUG: GameSlug = "super-mario-world";

export function isGameSlug(value: string): value is GameSlug {
  return Object.hasOwn(GAME_EVENT_MAP, value);
}

export function telemetryTopicsFor(gameSlug: GameSlug): readonly GameTopic[] {
  return GAME_EVENT_MAP[gameSlug];
}

export type AreaId =
  | "yoshis-island"
  | "donut-plains"
  | "forest-of-illusion"
  | "chocolate-island"
  | "valley-of-bowser"
  | "star-road";

export type ExitKind = "normal" | "secret" | "keyhole";

export type PlayerProfile = "casual" | "completionist" | "speedrunner";

export interface AreaEnteredData {
  area: string;
}

export interface LevelStartedData {
  level: string;
}

export interface LevelCompletedData {
  level: string;
  exit: string;
  durationMs: number;
}

export interface InventoryOpenedData {
  reason: string;
}

export interface BossEngagedData {
  boss: string;
  level: string;
  combined?: boolean;
}

export interface MoralChangedData {
  delta?: number;
  moral?: number;
  reason: string;
}

export interface AllianceDeclaredData {
  allies: string[];
  broken?: boolean;
}

export interface RefugeVoteData {
  votedFor: string;
}

export interface ProfileChangedData {
  profile: PlayerProfile;
  confidence: number;
  signals: string[];
}

export interface RecommendationData {
  source: "progression-advisor" | "world-advisor";
  profile: PlayerProfile;
  message: string;
  evidence: { wikiPage: string; events?: string[] };
}

export interface GameEventBase<T extends GameTopic> {
  sessionId: string;
  gameSlug?: string | undefined;
  playerId?: string | undefined;
  ts: number;
}

export type EventPayload<T extends GameTopic> = T extends typeof GAME_TOPIC.areaEntered
  ? AreaEnteredData
  : T extends typeof GAME_TOPIC.levelStarted
    ? LevelStartedData
    : T extends typeof GAME_TOPIC.levelCompleted
      ? LevelCompletedData
      : T extends typeof GAME_TOPIC.inventoryOpened
        ? InventoryOpenedData
        : T extends typeof GAME_TOPIC.bossEngaged
          ? BossEngagedData
          : T extends typeof GAME_TOPIC.moralChanged
            ? MoralChangedData
            : T extends typeof GAME_TOPIC.allianceDeclared
              ? AllianceDeclaredData
              : T extends typeof GAME_TOPIC.refugeVote
                ? RefugeVoteData
                : T extends typeof GAME_TOPIC.profileChanged
                  ? ProfileChangedData
                  : T extends typeof GAME_TOPIC.recommendations
                    ? RecommendationData
                    : never;

export type GameEvent<T extends GameTopic = GameTopic> = T extends GameTopic
  ? {
      type: T;
      sessionId: string;
      gameSlug?: string | undefined;
      playerId?: string | undefined;
      ts: number;
      data: EventPayload<T>;
    }
  : never;
