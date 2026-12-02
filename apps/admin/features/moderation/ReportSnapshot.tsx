"use client";

import type { ReportSnapshot as Snapshot, ReportTarget } from "@beaconsgg/protocol-types";
import { useState, type ReactNode } from "react";
import { Facts } from "@/components/primitives";
import { formatBytes } from "@/lib/format";
import { mediaUrl, OwnerLabel } from "@/features/media";
import { formatLatLng, inline, omittedFields, policySummary, snapshotFields } from "./logic";

type Rows = [string, ReactNode | undefined][];

/**
 * What an empty snapshot means. A player's is empty when the player had no profile on the server.
 * Every other target exists when it is reported, so its snapshot is empty only when the server could
 * not fit even the list of fields it left out in `MAX_REPORT_SNAPSHOT_BYTES` and kept nothing
 * (`fitSnapshot` in beacon.server).
 */
const EMPTY = {
  player:
    "The player had no profile on this server when the report was filed, so the snapshot is empty.",
  other:
    "The target was too large to keep in a snapshot, so the server kept none of the target's fields.",
} as const;

/** An account from the snapshot by its profile on the server, or as text when it is no string. */
const person = (origin: string, value: unknown): ReactNode =>
  typeof value === "string" ? <OwnerLabel origin={origin} did={value} /> : inline(value);

/** A time from the snapshot in the operator's locale, or the raw value when it doesn't parse. */
const time = (value: unknown): string | undefined =>
  typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? new Date(value).toLocaleString()
    : inline(value);

/** Each field of a nested object as a row named `prefix.field`. */
function nested(prefix: string, value: unknown): Rows {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).map(([key, v]) => [`${prefix}.${key}`, inline(v)]);
}

/**
 * The facts a target type's snapshot holds, as the server's spec lists them: a room's name, type,
 * place and policy, an item's match and birth fields, a player's display name, a media file's type
 * and size, and a scout's last report. Every value is shown as text.
 */
function rows(origin: string, target: ReportTarget, s: Snapshot): Rows {
  switch (target.type) {
    case "room":
      return [
        ["Name", inline(s.name)],
        ["Type", inline(s.type)],
        ["Game", inline(s.game)],
        ["Location", formatLatLng(s.location)],
        ["Placed by", person(origin, s.placedBy)],
        ["Policy", policySummary(s.policy)],
      ];
    case "item":
      return [
        ["Owner", person(origin, s.owner)],
        ...nested("match", s.match),
        ...nested("birth", s.birth),
      ];
    case "player":
      return [["Display name", inline(s.displayName)]];
    case "media":
      return [
        ["Type", inline(s.type)],
        ["Size", typeof s.size === "number" ? formatBytes(s.size) : inline(s.size)],
      ];
    case "scout": {
      const movement = s.movement as { lastKnownLocation?: unknown } | undefined;
      return [
        ["Name", inline(s.name)],
        ["Owner", person(origin, s.owner)],
        ["Game", inline(s.game)],
        ["Reported", time(s.reportedAt)],
        ["Last known location", formatLatLng(movement?.lastKnownLocation)],
      ];
    }
  }
}

/**
 * A report's snapshot: the target as the server held it when the report was first filed. A media
 * file shows its image from the server, and the fields the server left out to fit the snapshot are
 * named. The whole object is there too, since its fields may grow.
 */
export function ReportSnapshot({
  origin,
  target,
  snapshot,
}: {
  origin: string;
  target: ReportTarget;
  snapshot: Snapshot;
}) {
  const fields = snapshotFields(snapshot);
  const omitted = omittedFields(snapshot);
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      {target.type === "media" ? (
        <img
          src={mediaUrl(origin, target.hash)}
          alt="The reported media file"
          loading="lazy"
          className="max-h-48 rounded-md border bg-muted object-contain"
        />
      ) : null}
      {Object.keys(fields).length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {EMPTY[target.type === "player" ? "player" : "other"]}
        </p>
      ) : (
        <>
          <Facts title="Snapshot" rows={rows(origin, target, fields)} />
          <details className="text-xs" onToggle={(e) => setOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer text-muted-foreground">Whole snapshot</summary>
            {/* Only while open: a snapshot holds up to 64 KB, and most cases are never expanded. */}
            {open ? (
              <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-muted p-2 font-mono text-[11px] break-all whitespace-pre-wrap">
                {JSON.stringify(fields, null, 2)}
              </pre>
            ) : null}
          </details>
        </>
      )}
      {omitted.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Left out of the snapshot: {omitted.join(", ")}.
        </p>
      ) : null}
    </div>
  );
}
