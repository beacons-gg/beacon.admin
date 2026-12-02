import type { AdminReport } from "@beaconsgg/protocol-types";

/**
 * Report fixtures for the moderation suites. Not collected by vitest, which globs `*.test.ts`.
 * Each report is valid against `adminReportSchema`, so a suite that reads it through the wire schema
 * and one that hands it to the screen hold the same shape.
 */

export const REPORTER = "did:key:z6MkReporterAAAAAAAAAAAAAAAAAAAAAAA";
export const OTHER_REPORTER = "did:key:z6MkReporterBBBBBBBBBBBBBBBBBBBBBBB";
export const PLAYER = "did:key:z6MkGamerCCCCCCCCCCCCCCCCCCCCCCCCCCC";
export const SCOUT_OWNER = "did:key:z6MkKeeperDDDDDDDDDDDDDDDDDDDDDDDDDD";
export const ADMIN = "did:key:z6MkAdminEEEEEEEEEEEEEEEEEEEEEEEEEEEE";
export const ROOM = "01JDROOM00000000000000000A@alpha.example";

let next = 0;
/** A distinct report ULID per call, so lists keyed by id never collide. */
const id = () => `01JD00000000000000000000${String(next++).padStart(2, "0")}`;

export function reportFixture(over: Partial<AdminReport> = {}): AdminReport {
  return {
    id: id(),
    target: { type: "room", room: ROOM },
    reason: "harassment",
    state: "open",
    filedAt: "2026-11-20T10:00:00.000Z",
    reporter: REPORTER,
    game: "scout",
    snapshot: { type: "quest", name: "Park quest", location: { lat: 51.5, lng: -0.12 } },
    ...over,
  } as AdminReport;
}
