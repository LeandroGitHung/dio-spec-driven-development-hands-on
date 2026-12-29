import { type EventBusService } from "../application/event-bus/event-bus.service.js";
import {
  DEFAULT_GAME_SLUG,
  GAME_EVENT_MAP,
  isGameSlug,
  type GameEvent,
  type GameSlug,
  type GameTopic,
} from "../domain/events/game-events.js";

export interface TimedEvent {
  event: GameEvent;
  delayMs: number;
}

export interface Fita {
  sessionId: string;
  gameSlug: GameSlug;
  timed: TimedEvent[];
}

/**
 * Valida a fita JSON e monta os eventos tipados — a fronteira entre o dado
 * (a fita gravada da sessão) e o sistema. O `gameSlug` escolhe quais tópicos
 * de telemetria são válidos e é propagado em cada evento publicado.
 */
export function parseFita(json: string, gameSlug = DEFAULT_GAME_SLUG): Fita {
  const raw = JSON.parse(json) as {
    sessionId?: unknown;
    gameSlug?: unknown;
    entries?: unknown;
  };
  const resolvedGame =
    typeof raw.gameSlug === "string" && isGameSlug(raw.gameSlug)
      ? raw.gameSlug
      : gameSlug;
  if (!isGameSlug(resolvedGame)) {
    throw new Error(`fita: gameSlug desconhecido "${resolvedGame}"`);
  }
  if (typeof raw.sessionId !== "string" || raw.sessionId.length === 0) {
    throw new Error("fita: sessionId ausente");
  }
  if (!Array.isArray(raw.entries)) {
    throw new Error("fita: entries deve ser uma lista");
  }
  const allowed: readonly string[] = GAME_EVENT_MAP[resolvedGame];
  const timed: TimedEvent[] = raw.entries.map((entry, i) => {
    const record = entry as {
      topic?: unknown;
      data?: unknown;
      playerId?: unknown;
    };
    if (typeof record.topic !== "string" || !allowed.includes(record.topic)) {
      throw new Error(
        `fita: tópico desconhecido na entrada ${i} para "${resolvedGame}"`,
      );
    }
    const topic = record.topic as GameTopic;
    const playerId =
      typeof record.playerId === "string" && record.playerId.length > 0
        ? record.playerId
        : (raw.sessionId as string);
    return {
      event: {
        type: topic,
        sessionId: raw.sessionId as string,
        gameSlug: resolvedGame,
        playerId,
        ts: 0,
        data: (record.data ?? {}) as Record<string, unknown>,
      } as unknown as GameEvent,
      delayMs: typeof (entry as { delayMs?: unknown }).delayMs === "number"
        ? (entry as { delayMs: number }).delayMs
        : 0,
    };
  });
  return { sessionId: raw.sessionId as string, gameSlug: resolvedGame, timed };
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Publica os eventos da fita no barramento, respeitando o pacing
 * (`delayMs` ÷ speed entre eventos). O `ts` de cada evento é o tempo
 * acumulado da sessão — determinístico nos testes com `--speed 0`.
 * Cada publicação é drenada antes da próxima: o ack MQTT e a entrega aos
 * consumidores preservam a ordem observável da fita.
 */
export async function runPlaythrough(
  fita: Fita,
  bus: EventBusService,
  options: { speed?: number } = {},
): Promise<GameEvent[]> {
  const speed = options.speed ?? 1;
  const published: GameEvent[] = [];
  let elapsed = 0;
  for (const { event, delayMs } of fita.timed) {
    elapsed += delayMs;
    const wait = speed > 0 ? delayMs / speed : 0;
    if (wait > 0) await sleep(wait);
    bus.publish({
      type: event.type,
      sessionId: fita.sessionId,
      gameSlug: event.gameSlug,
      playerId: event.playerId,
      ts: elapsed,
      data: event.data,
    } as unknown as GameEvent);
    await bus.drain();
    published.push({ ...event, ts: elapsed });
  }
  return published;
}
