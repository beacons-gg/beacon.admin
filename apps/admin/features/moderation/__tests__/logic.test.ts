import type { ReportTarget } from "@beaconsgg/protocol-types";
import { describe, expect, it } from "vitest";
import {
  accountToBlock,
  afterResolve,
  blockExceptions,
  casesOnlyFrom,
  closedBy,
  countOf,
  groupByTarget,
  latestBy,
  inline,
  omittedFields,
  policySummary,
  resolveParams,
  snapshotFields,
  targetKey,
} from "../logic";
import { OTHER_REPORTER, PLAYER, reportFixture, ROOM, SCOUT_OWNER } from "./fixtures";

describe("blockExceptions", () => {
  it("names what a block doesn't stop, only on a server that keeps saves", () => {
    expect(blockExceptions(["media", "appdata"])).toMatch(/can still .* read and delete/);
    expect(blockExceptions(["media"])).toBe("");
  });
});

describe("grouping reports by target", () => {
  it("keys a target by its fields, whatever order they arrived in", () => {
    const a = { type: "item", room: ROOM, unique: "sword" } as const;
    const b = JSON.parse('{"unique":"sword","room":"' + ROOM + '","type":"item"}') as ReportTarget;
    expect(targetKey(a)).toBe(targetKey(b));
    expect(targetKey(a)).not.toBe(targetKey({ type: "room", room: ROOM }));
  });

  it("puts each target's reports in one case, where its latest report sits", () => {
    const room = { type: "room", room: ROOM } as const;
    const player = { type: "player", did: PLAYER } as const;
    const r1 = reportFixture({ target: room, filedAt: "2026-11-20T12:00:00Z" });
    const p1 = reportFixture({ target: player, filedAt: "2026-11-20T11:00:00Z" });
    const r2 = reportFixture({
      target: { room: ROOM, type: "room" },
      filedAt: "2026-11-20T10:00:00Z",
    });

    const cases = groupByTarget([r1, p1, r2]);
    expect(cases.map((c) => c.target)).toEqual([room, player]);
    expect(cases[0]?.reports).toEqual([r1, r2]);
    expect(cases[1]?.reports).toEqual([p1]);
  });

  it("finds the newest report by its time, not its place in the list", () => {
    const older = reportFixture({ filedAt: "2026-11-20T10:00:00Z" });
    const newer = reportFixture({ filedAt: "2026-11-20T10:00:00.500+00:00" });
    const newest = (reports: (typeof older)[]) => latestBy(reports, (r) => r.filedAt);
    expect(newest([older, newer])).toBe(newer);
    expect(newest([])).toBeUndefined();
  });
});

describe("the action a case takes", () => {
  it("blocks the player, or a scout's owner as its snapshot names it", () => {
    expect(accountToBlock({ type: "player", did: PLAYER }, {})).toBe(PLAYER);
    expect(accountToBlock({ type: "scout", unique: "s1" }, { owner: SCOUT_OWNER })).toBe(
      SCOUT_OWNER,
    );
    expect(accountToBlock({ type: "scout", unique: "s1" }, { owner: "nobody" })).toBeUndefined();
    expect(accountToBlock({ type: "scout", unique: "s1" }, {})).toBeUndefined();
    expect(accountToBlock({ type: "room", room: ROOM }, { placedBy: PLAYER })).toBeUndefined();
  });
});

describe("reading a snapshot", () => {
  it("names the fields the server left out, and keeps them apart from the snapshot's own", () => {
    const snapshot = { type: "quest", _omitted: ["policy", 3, "name"] };
    expect(omittedFields(snapshot)).toEqual(["policy", "name"]);
    expect(omittedFields({ type: "quest" })).toEqual([]);
    expect(snapshotFields(snapshot)).toEqual({ type: "quest" });
  });

  it("shows a value as one line of text, cutting long JSON short", () => {
    expect(inline("<b>hi</b>")).toBe("<b>hi</b>");
    expect(inline(3)).toBe("3");
    expect(inline(false)).toBe("false");
    expect(inline(null)).toBeUndefined();
    expect(inline({ a: 1 })).toBe('{"a":1}');
    const long = inline({ text: "x".repeat(500) });
    expect(long?.length).toBe(160);
    expect(long?.endsWith("…")).toBe(true);
  });

  it("sums a room policy up as its type and its ops", () => {
    expect(policySummary({ type: "quest", ops: { claim: {}, drop: {} } })).toBe(
      "type quest; ops claim, drop",
    );
    expect(policySummary({ ops: {} })).toBe("no ops");
    expect(policySummary("odd")).toBeUndefined();
  });
});

describe("what a resolve closes", () => {
  const item = { type: "item", room: ROOM, unique: "sword" } as const;
  const scout = { type: "scout", unique: "s1" } as const;

  it("resolves the room for an item's removal and the owner for a scout's block", () => {
    const at = "2026-11-20T10:00:00.000Z";
    expect(
      resolveParams({ target: item, outcome: "actioned", filedBefore: at, note: "gone" }),
    ).toEqual({
      target: { type: "room", room: ROOM },
      outcome: "actioned",
      action: "roomRemoved",
      filedBefore: at,
      note: "gone",
    });
    expect(
      resolveParams({ target: scout, outcome: "actioned", filedBefore: at, blocked: SCOUT_OWNER }),
    ).toEqual({
      target: { type: "player", did: SCOUT_OWNER },
      outcome: "actioned",
      action: "playerBlocked",
      filedBefore: at,
    });
    // A dismissal resolves the case's own target with no action, and leaves out what is absent.
    expect(
      resolveParams({
        target: scout,
        outcome: "dismissed",
        filedBefore: undefined,
        blocked: SCOUT_OWNER,
      }),
    ).toEqual({ target: scout, outcome: "dismissed" });
    expect(resolveParams({ target: item, outcome: "dismissed", filedBefore: at })).toEqual({
      target: item,
      outcome: "dismissed",
      filedBefore: at,
    });
  });

  it("closes the target's reports up to filedBefore, and the cascades the server runs", () => {
    const before = "2026-11-20T10:00:00.000Z";
    const room = { type: "room", room: ROOM } as const;
    const params = {
      target: room,
      outcome: "actioned",
      action: "roomRemoved",
      filedBefore: before,
    } as const;
    expect(closedBy(params, reportFixture({ target: room, filedAt: before }))).toBe(true);
    expect(closedBy(params, reportFixture({ target: item, filedAt: before }))).toBe(true);
    expect(closedBy(params, reportFixture({ target: room, filedAt: "2026-11-20T10:00:01Z" }))).toBe(
      false,
    );
    expect(closedBy(params, reportFixture({ target: { type: "player", did: PLAYER } }))).toBe(
      false,
    );

    const block = {
      target: { type: "player", did: SCOUT_OWNER },
      outcome: "actioned",
      action: "playerBlocked",
    } as const;
    expect(
      closedBy(block, reportFixture({ target: scout, snapshot: { owner: SCOUT_OWNER } })),
    ).toBe(true);
    expect(closedBy(block, reportFixture({ target: scout, snapshot: { owner: PLAYER } }))).toBe(
      false,
    );
    const dismissal = {
      target: { type: "player", did: SCOUT_OWNER },
      outcome: "dismissed",
    } as const;
    expect(
      closedBy(dismissal, reportFixture({ target: scout, snapshot: { owner: SCOUT_OWNER } })),
    ).toBe(false);
  });

  it("takes the latest of the loaded times, skipping an absent one", () => {
    const latest = (times: (string | undefined)[]) => latestBy(times, (t) => t);
    expect(latest([undefined, "2026-11-20T10:00:00Z", "2026-11-20T09:00:00Z"])).toBe(
      "2026-11-20T10:00:00Z",
    );
    expect(latest([undefined])).toBeUndefined();
  });

  it("counts a noun", () => {
    expect(countOf(1, "report")).toBe("1 report");
    expect(countOf(1200, "loaded case")).toBe("1,200 loaded cases");
  });

  it("finds the cases one reporter filed alone", () => {
    const room = { type: "room", room: ROOM } as const;
    const reports = [
      reportFixture({ target: room, reporter: OTHER_REPORTER }),
      reportFixture({ target: room }),
      reportFixture({ target: item, reporter: OTHER_REPORTER }),
    ];
    expect(casesOnlyFrom(reports, OTHER_REPORTER).map((c) => c.target)).toEqual([item]);
  });
});

describe("the loaded reports after a resolve", () => {
  const room = { type: "room", room: ROOM } as const;
  const item = { type: "item", room: ROOM, unique: "sword" } as const;
  const params = {
    target: room,
    outcome: "actioned",
    action: "roomRemoved",
    filedBefore: "2026-11-20T12:00:00.000Z",
  } as const;
  const onRoom = reportFixture({ target: room, filedAt: "2026-11-20T11:00:00.000Z" });
  const onItem = reportFixture({ target: item, filedAt: "2026-11-20T10:00:00.000Z" });
  const onPlayer = reportFixture({
    target: { type: "player", did: PLAYER },
    filedAt: "2026-11-20T09:00:00.000Z",
  });

  it("drops what the resolve closed and puts back what the server still holds open", () => {
    const refiled = { ...onRoom, filedAt: "2026-11-20T12:30:00.000Z" };
    expect(afterResolve([onRoom, onItem, onPlayer], params, [refiled])).toEqual([
      refiled,
      onPlayer,
    ]);
    expect(afterResolve([onRoom, onItem, onPlayer], params, [])).toEqual([onPlayer]);
  });

  it("takes each report once, in its place by time, and reads a bad time as the oldest", () => {
    const newer = reportFixture({ target: room, filedAt: "2026-11-20T12:30:00.000Z" });
    const between = reportFixture({ target: room, filedAt: "2026-11-20T09:30:00.000Z" });
    const odd = { ...reportFixture({ target: room }), filedAt: "not a time" };
    const later = reportFixture({
      target: { type: "player", did: PLAYER },
      filedAt: "2026-11-20T08:00:00.000Z",
    });
    // The bad time reads as the oldest, so a loaded copy of it stays last.
    expect(
      afterResolve([onPlayer, later, odd], params, [odd, between, newer, { ...newer }]),
    ).toEqual([newer, between, onPlayer, later, odd]);
  });

  it("leaves a still-open report older than every loaded row for Load more", () => {
    const older = reportFixture({ target: room, filedAt: "2026-11-20T07:00:00.000Z" });
    const refiled = { ...onRoom, filedAt: "2026-11-20T12:30:00.000Z" };
    expect(afterResolve([onRoom, onPlayer], params, [refiled, older])).toEqual([refiled, onPlayer]);
  });
});
