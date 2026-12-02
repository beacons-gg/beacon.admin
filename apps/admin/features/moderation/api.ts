import type { Wallet } from "@beaconsgg/identity";
import {
  adminBlocklistFetchResultReadSchema,
  adminReportsFetchResultReadSchema,
  adminReportsResolveResultReadSchema,
  type AdminBlocklistAddParams,
  type AdminBlocklistRemoveParams,
  type AdminReport,
  type AdminReportsFetchParams,
  type AdminReportsResolveParams,
  type AdminRoomRemoveParams,
  type BlockEntry,
  type DidKey,
  type ReportTarget,
} from "@beaconsgg/protocol-types";
import { parseRemoved, signedPost } from "@/lib/api";

/**
 * Typed wrappers over the moderation routes (the server's admin API spec, beacon.server
 * `doc/spec/admin-api.md` §3 and §8): remove a room (rides the engine's normal close path
 * server-side), manage the durable blocklist, and read and resolve players' reports. Media moderation (remove/list/review) lives in `@/features/media`.
 * Every call is a signed admin op; responses are wire-parsed.
 */

export function removeRoom(
  origin: string,
  wallet: Wallet,
  id: string,
  reason?: string,
): Promise<boolean> {
  // Typed literals: params shape drift against the wire schema fails at compile time.
  const params: AdminRoomRemoveParams = { id, ...(reason ? { reason } : {}) };
  return signedPost(origin, "/admin/rooms/remove", wallet, "admin.room.remove", params).then(
    parseRemoved,
  );
}

/**
 * The blocklist's cache key, keyed `[resource, origin, account]` like every other read, so blocking a
 * reported player from the report queue refreshes the list beside it.
 */
export const blocklistKey = (origin: string, did: string) => ["blocklist", origin, did];

export function blocklistFetch(origin: string, wallet: Wallet): Promise<BlockEntry[]> {
  return signedPost(origin, "/admin/blocklist/fetch", wallet, "admin.blocklist.fetch", {}).then(
    (r) => adminBlocklistFetchResultReadSchema.parse(r).entries,
  );
}

export function blocklistAdd(
  origin: string,
  wallet: Wallet,
  did: DidKey,
  reason?: string,
): Promise<void> {
  const params: AdminBlocklistAddParams = { did, ...(reason ? { reason } : {}) };
  return signedPost<{ ok: true }>(
    origin,
    "/admin/blocklist/add",
    wallet,
    "admin.blocklist.add",
    params,
  ).then(() => undefined);
}

export function blocklistRemove(origin: string, wallet: Wallet, did: DidKey): Promise<boolean> {
  const params: AdminBlocklistRemoveParams = { did };
  return signedPost(
    origin,
    "/admin/blocklist/remove",
    wallet,
    "admin.blocklist.remove",
    params,
  ).then(parseRemoved);
}

/** One page of reports, the latest filed first, and the cursor of the next page when one follows. */
export interface ReportsPage {
  reports: AdminReport[];
  nextCursor?: string | undefined;
}

/**
 * One page of the server's reports: `state` picks the open or the resolved ones, and `target` one
 * target's case. Read with the schema that never degrades, so a report this build can't show fails
 * the read rather than showing as something else.
 */
export function fetchReports(
  origin: string,
  wallet: Wallet,
  { state, target, cursor, limit }: AdminReportsFetchParams = {},
): Promise<ReportsPage> {
  const params: AdminReportsFetchParams = {
    ...(state ? { state } : {}),
    ...(target ? { target } : {}),
    ...(cursor ? { cursor } : {}),
    ...(limit !== undefined ? { limit } : {}),
  };
  return signedPost(origin, "/admin/reports/fetch", wallet, "admin.reports.fetch", params).then(
    (r) => {
      const page = adminReportsFetchResultReadSchema.parse(r);
      return { reports: page.reports, nextCursor: page.nextCursor };
    },
  );
}

/** The most pages a whole case is read in. A server keeps at most 100 open reports per target. */
const CASE_PAGES = 10;

/** Every open report on `target`, read with the target filter: one case, whole. */
export async function wholeCase(
  origin: string,
  wallet: Wallet,
  target: ReportTarget,
): Promise<AdminReport[]> {
  const reports: AdminReport[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < CASE_PAGES; page++) {
    const next = await fetchReports(origin, wallet, {
      state: "open",
      target,
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    reports.push(...next.reports);
    cursor = next.nextCursor;
    if (!cursor) break;
  }
  return reports;
}

/**
 * Resolve the open reports on `params.target`; how many the server resolved. A retry passes the
 * first attempt's `nonce`, so a resolve whose reply was lost answers what it already did.
 */
export function resolveReports(
  origin: string,
  wallet: Wallet,
  params: AdminReportsResolveParams,
  nonce?: string,
): Promise<number> {
  return signedPost(
    origin,
    "/admin/reports/resolve",
    wallet,
    "admin.reports.resolve",
    params,
    undefined,
    nonce,
  ).then((r) => adminReportsResolveResultReadSchema.parse(r).resolved);
}
