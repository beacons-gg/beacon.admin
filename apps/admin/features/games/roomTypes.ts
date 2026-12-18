import type { RoomTypeName } from "@beaconsgg/admin-plugin";

/** How the console names a room's game and type. Pure: the plugins that give the names are `plugins.ts`. */

/** The game plugins' names for their room types: `game → type → label and colour`. */
export type RoomTypeLabels = ReadonlyMap<string, Readonly<Record<string, RoomTypeName>>>;

/** The label of the game of anything that lists none. */
export const NO_GAME = "None listed";

/** A game plugin's name for one of its room types, if it gives one. The type is a server's string. */
export function roomTypeName(
  game: string | undefined,
  type: string,
  labels: RoomTypeLabels,
): RoomTypeName | undefined {
  const names = game === undefined ? undefined : labels.get(game);
  return names && Object.hasOwn(names, type) ? names[type] : undefined;
}
