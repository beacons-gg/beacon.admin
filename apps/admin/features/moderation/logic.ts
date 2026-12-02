import {
  canonicalJson,
  didKeySchema,
  REPORT_ACTION_FOR,
  type AdminReport,
  type AdminReportsResolveParams,
  type DidKey,
  type ReportAction,
  type ReportSnapshot,
  type ReportTarget,
} from "@beaconsgg/protocol-types";

/**
 * The pure half of the report queue (the server's admin API spec, beacon.server
 * `doc/spec/admin-api.md` §8): grouping a page of reports into cases, the one action each target
 * takes, and reading the parts of a snapshot the queue acts on.
 */

/**
 * A stable key for a target: two targets are the same when their fields are equal, which the
 * canonical JSON of each shows whatever order the fields arrived in.
 */
export function targetKey(target: ReportTarget): string {
  return canonicalJson(target);
}

/** The reports on one target: a case. */
export interface ReportCase {
  key: string;
  target: ReportTarget;
  /** In the order the server listed them, the latest filed first. */
  reports: AdminReport[];
}

/**
 * Group reports by target, keeping the server's order: a case sits where its latest report does.
 * A case built from one page may miss reports on later pages, so the queue loads a case whole on
 * request.
 */
export function groupByTarget(reports: readonly AdminReport[]): ReportCase[] {
  const cases = new Map<string, ReportCase>();
  for (const report of reports) {
    const key = targetKey(report.target);
    const found = cases.get(key);
    if (found) found.reports.push(report);
    else cases.set(key, { key, target: report.target, reports: [report] });
  }
  return [...cases.values()];
}

/**
 * The item of `items` with the latest ISO time, skipping one without a time. The queue takes the
 * newest report's `filedAt` as a resolve's `filedBefore`, so a report filed after the admin read the
 * queue stays open, and the newest report's snapshot is the one a case shows.
 */
export function latestBy<T>(
  items: readonly T[],
  time: (item: T) => string | undefined,
): T | undefined {
  let latest: T | undefined;
  let latestMs = -Infinity;
  for (const item of items) {
    const t = time(item);
    if (t === undefined) continue;
    const ms = Date.parse(t);
    if (latest === undefined || ms > latestMs) {
      latest = item;
      latestMs = ms;
    }
  }
  return latest;
}

/** `1 report`, `3 reports`: a count and its noun. */
export function countOf(n: number, noun: string): string {
  return `${n.toLocaleString()} ${noun}${n === 1 ? "" : "s"}`;
}

/** What a resolved report's action reads as in the resolved list. */
export const ACTION_LABEL: Record<ReportAction, string> = {
  none: "No action",
  roomRemoved: "Room removed",
  mediaRemoved: "Media removed",
  playerBlocked: "Player blocked",
};

/**
 * The account a block acts on: the player for a player target, and the scout's owner from the
 * snapshot for a scout target. Undefined for any other target, and for a scout whose snapshot holds
 * no owner.
 */
export function accountToBlock(target: ReportTarget, snapshot: ReportSnapshot): DidKey | undefined {
  if (target.type === "player") return target.did;
  if (target.type !== "scout") return undefined;
  const owner = didKeySchema.safeParse(snapshot.owner);
  return owner.success ? owner.data : undefined;
}

/** The fields a server left out of a snapshot to make it fit, from its `_omitted` list. */
export function omittedFields(snapshot: ReportSnapshot): string[] {
  const omitted = snapshot._omitted;
  return Array.isArray(omitted) ? omitted.filter((f): f is string => typeof f === "string") : [];
}

/** The snapshot's own fields, without the `_omitted` list the server adds. */
export function snapshotFields(snapshot: ReportSnapshot): ReportSnapshot {
  return Object.fromEntries(Object.entries(snapshot).filter(([key]) => key !== "_omitted"));
}

/** The longest a snapshot value is shown inline before it is cut short. */
const INLINE_MAX = 160;

/**
 * A snapshot value as one line of text: a string as it is, a number or a boolean as written, and
 * anything else as its JSON cut to a readable length. Undefined for an absent value.
 */
export function inline(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  const json = JSON.stringify(value) ?? "";
  return json.length > INLINE_MAX ? `${json.slice(0, INLINE_MAX - 1)}…` : json;
}

/** A `{ lat, lng }` as `lat, lng` to five places, or undefined for anything else. */
export function formatLatLng(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { lat, lng } = value as { lat?: unknown; lng?: unknown };
  if (typeof lat !== "number" || typeof lng !== "number") return undefined;
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/** A room policy in a line: its type tag and the ops it allows. */
export function policySummary(policy: unknown): string | undefined {
  if (typeof policy !== "object" || policy === null) return undefined;
  const { type, ops } = policy as { type?: unknown; ops?: unknown };
  const parts: string[] = [];
  if (typeof type === "string") parts.push(`type ${type}`);
  if (typeof ops === "object" && ops !== null) {
    const names = Object.keys(ops);
    parts.push(names.length > 0 ? `ops ${names.join(", ")}` : "no ops");
  }
  return parts.length > 0 ? parts.join("; ") : undefined;
}

/**
 * The params of a resolve on a case. An action resolves the target that makes the server's cascade
 * close every report the action answers: removing the room of an item resolves the room, which
 * closes the reports on its items too, and a block resolves the blocked player, which closes the
 * reports on the player's scouts too. The action is the one `REPORT_ACTION_FOR` names. A dismissal
 * resolves the case's own target with no action.
 */
export function resolveParams({
  target,
  outcome,
  filedBefore,
  note,
  blocked,
}: {
  target: ReportTarget;
  outcome: "dismissed" | "actioned";
  filedBefore: string | undefined;
  note?: string | undefined;
  blocked?: DidKey | undefined;
}): AdminReportsResolveParams {
  const resolved: ReportTarget =
    outcome === "dismissed"
      ? target
      : target.type === "item"
        ? { type: "room", room: target.room }
        : target.type === "scout" && blocked
          ? { type: "player", did: blocked }
          : target;
  return {
    target: resolved,
    outcome,
    ...(outcome === "actioned" ? { action: REPORT_ACTION_FOR[target.type] } : {}),
    ...(filedBefore ? { filedBefore } : {}),
    ...(note ? { note } : {}),
  };
}

/**
 * Whether a loaded open report is one a resolve closed, as the server's spec says it does: the
 * reports on the target filed at or before `filedBefore`, the reports on a resolved room's items,
 * and, after a block, the reports on the blocked player's scouts. A scout's owner is read from the
 * report's snapshot, so a scout report whose snapshot names none stays until the queue reads again.
 */
export function closedBy(params: AdminReportsResolveParams, report: AdminReport): boolean {
  if (params.filedBefore && Date.parse(report.filedAt) > Date.parse(params.filedBefore)) {
    return false;
  }
  const { target } = params;
  if (targetKey(report.target) === targetKey(target)) return true;
  if (target.type === "room" && report.target.type === "item") {
    return report.target.room === target.room;
  }
  if (target.type === "player" && params.action === "playerBlocked") {
    return (
      report.target.type === "scout" &&
      accountToBlock(report.target, report.snapshot) === target.did
    );
  }
  return false;
}

/** The cases every loaded report of which `reporter` filed: the ones a dismissal of theirs ends. */
export function casesOnlyFrom(reports: readonly AdminReport[], reporter: string): ReportCase[] {
  return groupByTarget(reports).filter((c) => c.reports.every((r) => r.reporter === reporter));
}
