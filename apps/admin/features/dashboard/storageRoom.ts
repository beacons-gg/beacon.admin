import { APP_DATA_CAPABILITY, type AdminStatusCounts } from "@beaconsgg/protocol-types";

/** The share of its storage limit a server may fill before the console says it is getting full. */
const STORAGE_NEARLY_FULL = 0.8;

/**
 * The same share for small saves. Above 90% the server moves small saves to its bucket until they
 * are down to 80%, so only a server that can't move them out stays above this share.
 */
const SMALL_SAVES_NEARLY_FULL = 0.9;

/** What is used of a limit, and the room left, never below zero. */
interface Room {
  used: number;
  limit: number;
  room: number;
  nearlyFull: boolean;
}

const roomOf = (used: number, limit: number, share: number): Room => ({
  used,
  limit,
  room: Math.max(0, limit - used),
  nearlyFull: limit === 0 || used / limit >= share,
});

/** What counts toward a server's storage limit: its media, and the saves that are large or idle. */
export function storageUsed(
  counts: Pick<AdminStatusCounts, "mediaBytes" | "appDataColdBytes">,
): number {
  return counts.mediaBytes + (counts.appDataColdBytes ?? 0);
}

/**
 * How a server's storage stands against the limit its host set (`mediaLimitBytes`), or `undefined`
 * for a server without one. Given `capabilities`, also `undefined` for a server that stores nothing:
 * media and app data are both off, or media is off and the limit is 0. A host gives a server with no
 * storage that limit, which is no news to its operator, and small saves still fit there.
 */
export function storageRoom(
  counts: Pick<AdminStatusCounts, "mediaBytes" | "mediaLimitBytes" | "appDataColdBytes">,
  capabilities?: readonly string[],
): Room | undefined {
  const limit = counts.mediaLimitBytes;
  if (limit === undefined) return undefined;
  const stores = (c: string) => c === "media" || (c === APP_DATA_CAPABILITY && limit > 0);
  if (capabilities && !capabilities.some(stores)) return undefined;
  return roomOf(storageUsed(counts), limit, STORAGE_NEARLY_FULL);
}

/**
 * How the small saves in a server's database stand against the limit its host set
 * (`appDataHotLimitBytes`), or `undefined` for a server without one or with app data off. Also for a
 * limit of 0, with which a host keeps saves out of the database.
 */
export function smallSavesRoom(
  counts: Pick<AdminStatusCounts, "appDataHotBytes" | "appDataHotLimitBytes">,
  capabilities: readonly string[],
): Room | undefined {
  const limit = counts.appDataHotLimitBytes;
  if (!limit || !capabilities.includes(APP_DATA_CAPABILITY)) return undefined;
  return roomOf(counts.appDataHotBytes ?? 0, limit, SMALL_SAVES_NEARLY_FULL);
}
