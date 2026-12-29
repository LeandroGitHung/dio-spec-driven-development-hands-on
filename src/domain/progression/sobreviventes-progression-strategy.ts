import { type PlayerProfile } from "../events/game-events.js";
import { type KnowledgeIndex } from "../knowledge/knowledge-index.js";
import {
  type PlayerWorldState,
  type ProgressionRecommendation,
} from "./progression-rules.js";
import { type ProgressionStrategy, type TelemetryInput } from "./progression-strategy.js";

const INITIAL_MORAL = 3;
const INITIAL_CHARACTERS = 2;
const MAX_MORAL = 10;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const sobreviventesStrategy: ProgressionStrategy = {
  game: "sobreviventes",

  emptyState(
    sessionId: string,
    profile: PlayerProfile,
    playerId?: string,
  ): PlayerWorldState {
    return {
      sessionId,
      playerId,
      gameSlug: this.game,
      profile,
      completedLevels: [],
      secretExitsTaken: [],
      bossesDefeated: [],
      currentArea: "",
      round: 0,
      moral: INITIAL_MORAL,
      recursos: 0,
      personagensVivos: INITIAL_CHARACTERS,
      specialLootedSectors: [],
      allianceBroken: false,
      eliminated: false,
      refugeReached: false,
    };
  },

  observe(
    index: KnowledgeIndex,
    state: PlayerWorldState,
    event: TelemetryInput,
  ): PlayerWorldState {
    const next: PlayerWorldState = {
      ...state,
      specialLootedSectors: [...(state.specialLootedSectors ?? [])],
    };
    const data = event.data;

    if (event.type === "game/telemetry/level_started") {
      next.round = (state.round ?? 0) + 1;
      next.specialLootedSectors = [];
    }
    if (event.type === "game/telemetry/area_entered" && data.area) {
      next.currentArea = data.area;
      if (index.refugios.some((r) => r.id === data.area)) {
        next.refugeReached = true;
      }
    }
    if (event.type === "game/telemetry/level_completed") {
      if (data.exit === "refugio") next.refugeReached = true;
      if (data.exit === "eliminado") {
        next.eliminated = true;
        next.personagensVivos = 0;
      }
    }
    if (event.type === "game/telemetry/inventory_opened") {
      if (data.reason === "saqueio" || data.reason === "comercio") {
        next.recursos = (state.recursos ?? 0) + 1;
      }
      if (data.reason === "saqueio" && data.area) {
        const special = index.setores.find(
          (s) => s.id === data.area && s.kind === "especial",
        );
        if (special && !next.specialLootedSectors?.includes(special.id)) {
          next.specialLootedSectors?.push(special.id);
        }
      }
    }
    if (event.type === "game/telemetry/moral_changed") {
      const moral =
        data.moral ?? clamp((state.moral ?? INITIAL_MORAL) + (data.delta ?? 0), 0, MAX_MORAL);
      next.moral = moral;
      if (moral <= 0 || data.reason === "eliminado") {
        next.eliminated = true;
        next.personagensVivos = 0;
      }
    }
    if (event.type === "game/telemetry/alliance_declared") {
      next.allianceBroken = Boolean(data.broken);
    }
    if (event.type === "game/telemetry/boss_engaged" && data.boss) {
      next.bossEngaged = {
        boss: data.boss,
        level: data.level ?? "",
        combined: data.combined,
      };
    }
    if (event.type === "game/telemetry/refuge_vote" && data.votedFor) {
      next.refugeVote = data.votedFor;
    }
    return next;
  },

  recommend(
    index: KnowledgeIndex,
    state: PlayerWorldState,
  ): ProgressionRecommendation | undefined {
    const base = "progression-advisor" as const;
    const refugio = index.refugios[0];
    const refugioPage = `openwiki/${index.game}/refugio/${refugio?.id ?? "refugio-final"}.md`;

    if (state.eliminated) {
      return {
        source: base,
        profile: state.profile,
        message:
          "Narrador fantasma: sem personagens vivos, participe apenas da votação no Refúgio Final.",
        evidence: { wikiPage: refugioPage },
      };
    }

    const moral = state.moral ?? INITIAL_MORAL;
    const recursos = state.recursos ?? 0;
    const vivos = state.personagensVivos ?? INITIAL_CHARACTERS;
    const minimoMoral = refugio?.moralMinima ?? 4;
    const minimoRecursos = refugio?.recursosMinimos ?? 3;

    if (
      refugio !== undefined &&
      (state.refugeReached || state.currentArea === refugio.id) &&
      moral >= minimoMoral &&
      recursos >= minimoRecursos &&
      vivos >= 1
    ) {
      return {
        source: base,
        profile: state.profile,
        message: `Requisitos do ${refugio.name} atendidos (moral ${moral}, ${recursos} recursos, ${vivos} personagens vivos) — vote na entrada conforme a capacidade ${refugio.vagas}.`,
        evidence: { wikiPage: refugioPage },
      };
    }

    if (state.bossEngaged !== undefined && !state.bossEngaged.combined) {
      const ameaca =
        index.ameacas.find((a) => a.id === state.bossEngaged?.boss) ??
        index.ameacas.find((a) => a.ataqueCombinado);
      if (ameaca !== undefined) {
        return {
          source: base,
          profile: state.profile,
          message: `${ameaca.name} exige ataque combinado de 2+ jogadores no mesmo turno — declare aliança antes de atacar.`,
          evidence: { wikiPage: `openwiki/${index.game}/ameacas/${ameaca.id}.md` },
        };
      }
    }

    const setor = index.setores.find(
      (s) =>
        s.kind === "especial" &&
        !(state.specialLootedSectors ?? []).includes(s.id),
    );
    if (setor !== undefined) {
      return {
        source: base,
        profile: state.profile,
        message: `Saqueie ${setor.name}: setor especial com ${setor.saqueioPorRodada} jogador por rodada.`,
        evidence: { wikiPage: `openwiki/${index.game}/setores/${setor.id}.md` },
      };
    }

    if (moral < minimoMoral || state.allianceBroken) {
      const recurso =
        index.recursos.find((r) => r.id === "medicamento") ?? index.recursos[0];
      if (recurso !== undefined) {
        return {
          source: base,
          profile: state.profile,
          message: `Moral baixa${state.allianceBroken ? " e aliança quebrada" : ""}: recomponha com ${recurso.name} (${recurso.efeito}) antes do gating do Refúgio.`,
          evidence: { wikiPage: `openwiki/${index.game}/recursos/${recurso.id}.md` },
        };
      }
    }
    return undefined;
  },
};
