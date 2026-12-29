import {
  DEFAULT_GAME_SLUG,
  isGameSlug,
  type GameSlug,
} from "../../domain/events/game-events.js";

export function currentGameSlug(): GameSlug {
  const slug = process.env.GAME_SLUG ?? DEFAULT_GAME_SLUG;
  if (!isGameSlug(slug)) {
    throw new Error(`GAME_SLUG desconhecido "${slug}"`);
  }
  return slug;
}
