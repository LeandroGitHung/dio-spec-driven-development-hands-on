import { beforeEach, describe, expect, it } from "vitest";
import {
  GAME_TOPIC,
  type GameEvent,
  type GameTopic,
  type PlayerProfile,
} from "../src/domain/events/game-events.js";
import {
  type KnowledgeIndex,
  type KnowledgeLevel,
} from "../src/domain/knowledge/knowledge-index.js";
import { EventBusService } from "../src/application/event-bus/event-bus.service.js";
import { ProgressionAdvisorService } from "../src/application/advisor/progression-advisor.service.js";
import { EventBusDouble } from "./helpers/event-bus-double.js";
import { loadKnowledge } from "../src/infrastructure/knowledge/knowledge-loader.js";

interface RecommendationView {
  source: string;
  profile: string;
  message: string;
  evidence: { wikiPage: string };
  sessionId: string;
}

function level(
  id: string,
  area: string,
  kind: "main" | "side",
  boss: boolean,
  exits: { kind: string; goesTo: string }[],
): KnowledgeLevel {
  return {
    id,
    name: id,
    area,
    kind,
    exits: exits.map((e) => ({
      kind: e.kind as "normal" | "secret" | "keyhole",
      goesTo: e.goesTo,
    })),
    prerequisites: [],
    rewards: [],
    boss,
  };
}

const FIXTURE_INDEX: KnowledgeIndex = {
  game: "super-mario-world",
  areas: [
    { id: "yoshis-island", name: "Yoshi's Island", order: 1, unlocks: ["donut-plains"] },
    { id: "forest-of-illusion", name: "Forest of Illusion", order: 3, unlocks: ["chocolate-island"] },
  ],
  levels: [
    level("yoshis-island-1", "yoshis-island", "main", false, [{ kind: "normal", goesTo: "yoshis-island-2" }]),
    level("iggys-castle", "yoshis-island", "main", true, [{ kind: "normal", goesTo: "donut-plains-1" }]),
    level("forest-of-illusion-4", "forest-of-illusion", "main", false, [
      { kind: "normal", goesTo: "forest-of-illusion-4" },
      { kind: "secret", goesTo: "forest-secret-area" },
    ]),
    level("wendys-castle", "forest-of-illusion", "main", true, [{ kind: "normal", goesTo: "chocolate-island-1" }]),
  ],
  switchPalaces: [],
  powerUps: [
    { id: "cape-feather", name: "Cape Feather", effect: "voo planado", recommendedFor: ["castelos"] },
  ],
  bosses: [
    { id: "iggy", name: "Iggy", castle: "iggys-castle", defeatedUnlocks: ["donut-plains"] },
    { id: "wendy", name: "Wendy", castle: "wendys-castle", defeatedUnlocks: ["chocolate-island-1"] },
  ],
  setores: [],
  recursos: [],
  ameacas: [],
  refugios: [],
  entities: {},
};

describe("ProgressionAdvisor (pela seam do barramento)", () => {
  let bus: EventBusService;
  let recommendations: RecommendationView[];

  beforeEach(() => {
    recommendations = [];
    bus = new EventBusDouble();
    new ProgressionAdvisorService(bus, FIXTURE_INDEX);
    bus.subscribe("game/recommendations", (e) => {
      const data = e.data as unknown as Omit<RecommendationView, "sessionId">;
      recommendations.push({ ...data, sessionId: e.sessionId });
    });
  });

  it("detecta o gating: o loop da Forest of Illusion aponta a saída secreta", () => {
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 1, { area: "forest-of-illusion" }),
    );
    bus.publish(
      makeEvent(GAME_TOPIC.levelCompleted, "s1", 2, {
        level: "forest-of-illusion-4",
        exit: "normal",
        durationMs: 60_000,
      }),
    );

    const gating = recommendations.at(-1);
    expect(gating?.source).toBe("progression-advisor");
    expect(gating?.message).toContain("não progride");
    expect(gating?.evidence.wikiPage).toContain(
      "forest-of-illusion-4",
    );
  });

  it("sugere o power-up do contexto: boss_engaged em castelo pede a Cape", () => {
    bus.publish(
      makeEvent(GAME_TOPIC.bossEngaged, "s1", 2, {
        boss: "wendy",
        level: "wendys-castle",
      }),
    );

    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]?.message).toContain("Cape Feather");
    expect(recommendations[0]?.evidence.wikiPage).toContain("cape-feather");
  });

  it("emite no máximo 1 recomendação por gatilho (sem duplicação)", () => {
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 1, { area: "yoshis-island" }),
    );
    bus.publish(
      makeEvent(GAME_TOPIC.areaEntered, "s1", 2, { area: "yoshis-island" }),
    );

    const objetivos = recommendations.filter((r) =>
      r.message.includes("objetivo"),
    );
    expect(objetivos.length).toBeLessThanOrEqual(1);
  });
});

function makeEvent<T extends GameTopic>(
  topic: T,
  sessionId: string,
  ts: number,
  data: Record<string, unknown> = {},
  playerId?: string,
  gameSlug?: string,
): GameEvent<T> {
  return { type: topic, sessionId, playerId, gameSlug, ts, data } as unknown as GameEvent<T>;
}

describe("ProgressionAdvisor — Sobreviventes (estratégia injetada pelo jogo)", () => {
  let bus: EventBusService;
  let recommendations: RecommendationView[];

  beforeEach(() => {
    recommendations = [];
    bus = new EventBusDouble();
    new ProgressionAdvisorService(bus, loadKnowledge("sobreviventes", "openwiki"));
    bus.subscribe("game/recommendations", (e) => {
      const data = e.data as unknown as Omit<RecommendationView, "sessionId">;
      recommendations.push({ ...data, sessionId: e.sessionId });
    });
  });

  const send = (
    topic: GameTopic,
    ts: number,
    data: Record<string, unknown>,
    playerId = "jogador-1",
  ) =>
    bus.publish(makeEvent(topic, "s1", ts, data, playerId, "sobreviventes"));

  it("prioriza o gating do Refúgio com evidência na página do refúgio", () => {
    send(GAME_TOPIC.areaEntered, 1, { area: "refugio-final" });
    send(GAME_TOPIC.inventoryOpened, 2, { reason: "saqueio", area: "fazenda" });
    send(GAME_TOPIC.inventoryOpened, 3, { reason: "comercio", area: "estrada" });
    send(GAME_TOPIC.inventoryOpened, 4, { reason: "saqueio", area: "farmacia" });
    send(GAME_TOPIC.moralChanged, 5, { delta: 1, moral: 4, reason: "saqueio" });

    const last = recommendations.at(-1);
    expect(last?.message).toContain("Refúgio Final");
    expect(last?.evidence.wikiPage).toBe(
      "openwiki/sobreviventes/refugio/refugio-final.md",
    );
  });

  it("pede ataque combinado quando o zumbi alfa chega sem 2+ jogadores", () => {
    send(GAME_TOPIC.bossEngaged, 1, {
      boss: "zumbi-alfa",
      level: "cidade-abandonada",
      combined: false,
    });

    const last = recommendations.at(-1);
    expect(last?.message).toContain("ataque combinado");
    expect(last?.evidence.wikiPage).toBe(
      "openwiki/sobreviventes/ameacas/zumbi-alfa.md",
    );
  });

  it("aponta o próximo setor especial disponível na rodada", () => {
    send(GAME_TOPIC.levelStarted, 1, { level: "rodada-1" });
    send(GAME_TOPIC.areaEntered, 2, { area: "fazenda" });
    send(GAME_TOPIC.inventoryOpened, 3, { reason: "saqueio", area: "fazenda" });

    const last = recommendations.at(-1);
    expect(last?.message).toContain("Farmácia");
    expect(last?.evidence.wikiPage).toBe(
      "openwiki/sobreviventes/setores/farmacia.md",
    );
  });

  it("recomenda recurso quando a moral cai e limita o narrador fantasma ao voto", () => {
    for (const [i, setor] of ["fazenda", "farmacia", "posto-de-gasolina", "quartel"].entries()) {
      send(GAME_TOPIC.inventoryOpened, i, { reason: "saqueio", area: setor });
    }
    send(GAME_TOPIC.moralChanged, 10, { delta: -2, moral: 1, reason: "roubo" });
    const baixa = recommendations.at(-1);
    expect(baixa?.evidence.wikiPage).toContain("openwiki/sobreviventes/recursos/");

    send(GAME_TOPIC.moralChanged, 11, { delta: -1, moral: 0, reason: "eliminado" });
    const fantasma = recommendations.at(-1);
    expect(fantasma?.message).toContain("Narrador fantasma");
    expect(fantasma?.evidence.wikiPage).toBe(
      "openwiki/sobreviventes/refugio/refugio-final.md",
    );
  });
});

export type { PlayerProfile };
