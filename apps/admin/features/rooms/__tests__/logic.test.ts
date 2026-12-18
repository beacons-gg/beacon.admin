import { describe, expect, it } from "vitest";
import { roomHref } from "@/lib/rooms";
import {
  closingWords,
  holdingsOf,
  ofLimit,
  otherGames,
  playersOf,
  reactionsOf,
  readItem,
  readRoom,
  roleWords,
  timingOf,
} from "../logic";
import { item, MAPLE, PLACER, roomFixture, YARROW } from "./fixtures";

describe("readRoom", () => {
  it("drops what a newer server adds, and is undefined for what it can't read", () => {
    expect(readRoom({ ...roomFixture(), shiny: 1 })).toEqual(roomFixture());
    expect(readRoom({ ...roomFixture(), policy: { ops: { add: { role: "vip" } } } })).toBe(
      undefined,
    );
    expect(readRoom("no")).toBeUndefined();
  });
});

describe("readItem", () => {
  it("takes the title from the class, else the signed kind", () => {
    expect(readItem(item("a", { match: { class: "Map" } })).title).toBe("Map");
    expect(readItem(item("a")).title).toBe("postcard");
    expect(readItem(item("a", { birth: { kind: "notice" } })).title).toBe("notice");
  });

  it("lists each field once, and a later copy only where it changed", () => {
    const read = readItem(
      item("a", {
        birth: { class: "postcard", levels: { power: 1 }, media: [] },
        state: { levels: { power: 2 }, name: "Mine" },
        match: { class: "postcard", levels: { power: 2 } },
      }),
    );
    expect(read.fields).toEqual([
      ["class", "postcard"],
      ["levels", { power: 1 }],
      ["levels (now)", { power: 2 }],
      ["name", "Mine"],
      ["levels (match)", { power: 2 }],
    ]);
  });

  it("tells apart two unsigned copies of a field, and shows equal ones once", () => {
    const read = (match: object) =>
      readItem(item("a", { birth: {}, state: { levels: { a: 2 } }, match })).fields;
    expect(read({ levels: { a: 1 } })).toEqual([
      ["levels", { a: 2 }],
      ["levels (match)", { a: 1 }],
    ]);
    expect(read({ levels: { a: 2 } })).toEqual([["levels", { a: 2 }]]);
  });

  it("pairs a thumb with its full image, keeps sounds and lists any other media as a field", () => {
    const entry = (hash: string, type: string, role?: string) => ({
      type,
      hash,
      uris: [`${hash}@elsewhere.example`],
      ...(role ? { role } : {}),
    });
    const read = readItem(
      item("a", {
        birth: {
          media: [
            entry("t", "image", "thumb"),
            entry("f", "image", "full"),
            { hash: 3 },
            entry("s", "sound"),
            entry("v", "video"),
          ],
        },
      }),
    );
    expect(read.photos.map((p) => p.map((m) => m.hash))).toEqual([["t", "f"]]);
    expect(read.sounds.map((m) => m.hash)).toEqual(["s"]);
    expect(read.fields).toEqual([["other media", [{ hash: 3 }, entry("v", "video")]]]);
  });

  it("still reads an entry that is no item, with its raw value", () => {
    for (const raw of [null, "x", [], { birth: 3, match: "no", mintedBy: 1, owner: 5 }]) {
      const read = readItem(raw);
      expect(read).toMatchObject({ unique: undefined, title: "Unnamed item", owner: undefined });
      expect(read.raw).toBe(raw);
    }
  });
});

describe("a room's items and players", () => {
  const room = roomFixture({
    policy: {
      ops: { claim: { role: "contributor" } },
      grant: [
        { op: "claim", from: "gold", count: 1 },
        { op: "collect", from: "gold", count: 1 },
        { op: "collect", from: "none", count: 1 },
      ],
    },
    state: {
      contents: [item("a", { owner: MAPLE }), item("b", { owner: null })],
      gold: [item("g1", { owner: YARROW }), item("g2", { owner: null })],
      contributors: { [MAPLE]: ["a"] },
      claimed: [MAPLE],
    },
  });

  it("reads contents and each reward pool once, with what is left", () => {
    expect(holdingsOf(room).contents.map((i) => [i.unique, i.owner])).toEqual([
      ["a", MAPLE],
      ["b", undefined],
    ]);
    expect(holdingsOf(room).pools.map((p) => [p.key, p.items.length, p.left])).toEqual([
      ["gold", 2, 1],
      ["none", 0, 0],
    ]);
  });

  it("finds an item in the contents or in a pool", () => {
    const items = holdingsOf(room).byId;
    expect(items.get("b")?.unique).toBe("b");
    expect(items.get("g1")?.owner).toBe(YARROW);
    expect(items.get("gone")).toBeUndefined();
  });

  it("lists contributors, and a player who only got a reward", () => {
    expect(playersOf(room, holdingsOf(room).pools)).toEqual([
      { did: MAPLE, contributed: 1, claimed: true, received: 0 },
      { did: YARROW, contributed: 0, claimed: false, received: 1 },
    ]);
  });

  it("reads a state in no shape it knows as empty", () => {
    const odd = roomFixture({ state: { contents: "x", contributors: [], claimed: 3 } });
    expect(holdingsOf(odd).contents).toEqual([]);
    expect(playersOf(odd, [])).toEqual([]);
  });
});

describe("timingOf", () => {
  const room = roomFixture({
    policy: {
      ops: {},
      lifecycle: {
        phases: ["open", "locked", "unlocked"],
        transitions: { locked: "lockAt", unlocked: "unlockAt" },
      },
      derived: { lockAt: 1, unlockAt: 1, total: 1 },
    },
    state: { phase: "open", placedAt: 100, lockAt: 200, total: 7 },
  });

  it("goes by the clock, not the phase the server last stored", () => {
    const timing = timingOf(room, 250);
    expect(timing.phases).toEqual([
      { name: "open", current: false, reached: true, at: 100 },
      { name: "locked", current: true, reached: true, at: 200 },
      { name: "unlocked", current: false, reached: false, at: undefined },
    ]);
    expect(timing.derived).toEqual([["total", 7]]);
  });

  it("does not count a phase as reached while an earlier one waits", () => {
    const waiting = { ...room, state: { phase: "open", placedAt: 100, unlockAt: 150 } };
    expect(timingOf(waiting, 250).phases.map((p) => p.reached)).toEqual([true, false, false]);
  });

  it("has no phases for a room without a lifecycle", () => {
    expect(timingOf(roomFixture({ state: { phase: "lit" } }), 250)).toMatchObject({
      phases: [],
      phase: "lit",
    });
  });
});

describe("rules in words", () => {
  it("says who may act and from which other games", () => {
    expect(roleWords("public")).toBe("Anyone");
    expect(roleWords("owner")).toBe("The player who placed the room");
    expect(roleWords("contributor")).toBe("The room's contributors");
    expect(roleWords([])).toBe("Nobody");
    expect(roleWords([PLACER as never])).toEqual([PLACER]);
    expect(otherGames({ role: "public" }, "a")).toBe("None");
    expect(otherGames({ role: "public", games: ["*"] }, "a")).toBe("Any game");
    expect(otherGames({ role: "public", games: ["a", "b", "c"] }, "a")).toBe("b, c");
    expect(ofLimit(3, 10)).toBe("3 of 10");
    expect(ofLimit(3, undefined)).toBe("3");
  });

  it("says when the room closes by itself", () => {
    const lifecycle = { phases: ["open"], transitions: {} };
    const closes = (policy: object) =>
      closingWords(roomFixture({ policy: { ops: {}, ...policy } }));
    expect(closes({})).toMatch(/until an admin removes/);
    expect(closes({ onEmpty: "close" })).toMatch(/last item is taken/);
    expect(closes({ onEmpty: "close", lifecycle })).toMatch(/left to claim\. /);
    expect(closes({ onEmpty: "close", lifecycle, claimTtl: "7d" })).toMatch(/or 7d after/);
  });
});

describe("reactionsOf", () => {
  it("leaves expired reactions out, newest first, and counts each kind", () => {
    const at = (unique: string, time: number, kind: string) => ({
      unique,
      at: time,
      kind,
      by: MAPLE,
      target: "a",
    });
    const room = roomFixture({
      policy: { ops: { react: { role: "public", ttl: "1m" } } },
      state: {
        reactions: [
          at("1", 10, "love"),
          at("2", 100, "love"),
          at("3", 110, "wow"),
          at("4", 105, "love"),
        ],
      },
    });
    const { reactions, kinds } = reactionsOf(room, 120);
    expect(reactions.map((r) => r.unique)).toEqual(["3", "4", "2"]);
    expect(kinds).toEqual([
      ["love", 2],
      ["wow", 1],
    ]);
  });
});

describe("reactionsOf on odd entries", () => {
  it("leaves out an entry with a part that is no text", () => {
    const ok = { unique: "1", at: 5, kind: "love", by: MAPLE, target: "a" };
    const room = roomFixture({
      state: { reactions: [ok, { ...ok, target: {} }, { at: 5, kind: "love" }] },
    });
    expect(reactionsOf(room, 10).reactions).toEqual([ok]);
  });
});

describe("roomHref", () => {
  it("carries the server, the room and the item, encoded", () => {
    expect(roomHref("https://a.example", "r@a.example", "x&y")).toBe(
      "/room?server=https%3A%2F%2Fa.example&id=r%40a.example&item=x%26y",
    );
  });
});
