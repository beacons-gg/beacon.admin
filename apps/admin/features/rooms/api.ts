import type { Room } from "@beaconsgg/protocol-types";
import { boundedClient } from "@/lib/api";
import { readRoom } from "./logic";

/** A room as the server sent it, and as the console reads it when it can. */
export interface RoomRecord {
  raw: unknown;
  room: Room | undefined;
}

/**
 * One room's whole record from the public `GET /rooms/:id`, or `null` when the server no longer has
 * it. The raw record is kept, so a room a newer server describes in ways this build can't read can
 * still be looked at. The read has a time limit because the screen repeats it.
 */
export async function fetchRoom(origin: string, id: string): Promise<RoomRecord | null> {
  const raw: unknown = await boundedClient.resolveRoom(origin, id);
  return raw === null ? null : { raw, room: readRoom(raw) };
}
