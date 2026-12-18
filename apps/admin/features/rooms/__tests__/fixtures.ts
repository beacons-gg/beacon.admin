import type { Room } from "@beaconsgg/protocol-types";

/** Shared test fixtures for the rooms feature. Not collected by vitest, which globs `*.test.ts`. */

export const PLACER = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
export const MAPLE = "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH";
export const YARROW = "did:key:z6MkjchhfUsD6mmvni8mCdXHw216Xrm9bQe2mBH1P5RDjVJG";
export const ID = "01JDROOM00000000000000000A@alpha.example";
const sig = "c2ln";

export const item = (unique: string, over: Record<string, unknown> = {}) => ({
  unique,
  birth: { class: "postcard", text: `words of ${unique}` },
  mintedBy: { id: MAPLE, sig },
  ...over,
});

/** A room as `GET /rooms/:id` answers it: untimed, public and holding nothing. */
export const roomFixture = (over: Partial<Room> = {}): Room => ({
  id: ID as Room["id"],
  type: "wall",
  version: 3,
  location: { lat: 1, lng: 2 },
  state: { contents: [] },
  policy: { ops: { add: { role: "public" } } },
  placedBy: PLACER as Room["placedBy"],
  game: "game-a",
  ...over,
});
