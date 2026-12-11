import { describe, expect, it } from "vitest";
import { smallSavesRoom, storageRoom } from "../storageRoom";

describe("storageRoom", () => {
  it("is undefined for a server without a limit", () => {
    expect(storageRoom({ mediaBytes: 10 })).toBeUndefined();
  });

  it("gives the room left, and says when 80% or more is used", () => {
    expect(storageRoom({ mediaBytes: 100, mediaLimitBytes: 500 })).toEqual({
      used: 100,
      limit: 500,
      room: 400,
      nearlyFull: false,
    });
    expect(storageRoom({ mediaBytes: 400, mediaLimitBytes: 500 })?.nearlyFull).toBe(true);
  });

  it("counts large and idle saves toward the limit", () => {
    expect(
      storageRoom({ mediaBytes: 100, appDataColdBytes: 300, mediaLimitBytes: 500 }),
    ).toMatchObject({ used: 400, room: 100, nearlyFull: true });
  });

  it("says nothing of a server that stores nothing, whose host gave it no room", () => {
    const none = { mediaBytes: 0, appDataColdBytes: 0, mediaLimitBytes: 0 };
    expect(storageRoom(none, ["mailbox"])).toBeUndefined();
    expect(storageRoom(none, ["media"])?.nearlyFull).toBe(true);
    expect(storageRoom(none, ["appdata"])).toBeUndefined();
    expect(storageRoom({ ...none, mediaLimitBytes: 10 }, ["appdata"])?.room).toBe(10);
  });

  it("never gives negative room, for a server past its limit", () => {
    expect(storageRoom({ mediaBytes: 600, mediaLimitBytes: 500 })).toMatchObject({
      room: 0,
      nearlyFull: true,
    });
  });
});

describe("smallSavesRoom", () => {
  it("is undefined without a limit, with a limit of 0, and for a server with app data off", () => {
    expect(smallSavesRoom({ appDataHotBytes: 10 }, ["appdata"])).toBeUndefined();
    expect(
      smallSavesRoom({ appDataHotBytes: 0, appDataHotLimitBytes: 0 }, ["appdata"]),
    ).toBeUndefined();
    expect(
      smallSavesRoom({ appDataHotBytes: 9, appDataHotLimitBytes: 10 }, ["media"]),
    ).toBeUndefined();
  });

  /* Between 80% and 90% is where a server that moves saves to its bucket normally stands. */
  it("says when 90% or more is used", () => {
    const at = (appDataHotBytes: number) =>
      smallSavesRoom({ appDataHotBytes, appDataHotLimitBytes: 500 }, ["appdata"]);
    expect(at(440)).toEqual({ used: 440, limit: 500, room: 60, nearlyFull: false });
    expect(at(450)?.nearlyFull).toBe(true);
  });
});
