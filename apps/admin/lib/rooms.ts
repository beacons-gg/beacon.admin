import { ANY_GAME } from "@beaconsgg/protocol-types";

/** What screens outside the rooms feature share with it, apart so that none of them loads its screen. */

/** The address of a room's screen, with one of its items shown first when `item` names one. */
export function roomHref(origin: string, id: string, item?: string): string {
  return `/room?${new URLSearchParams({ server: origin, id, ...(item ? { item } : {}) })}`;
}

/**
 * The games an op's `games` list lets in besides the room's own, which may apply every op: every
 * game, or the ones named.
 */
export function otherGamesIn(
  games: readonly string[] | undefined,
  own: string | undefined,
): "any" | readonly string[] {
  return games?.includes(ANY_GAME) ? "any" : (games ?? []).filter((g) => g !== own);
}
