"use client";

import type { AdminReport, ReportTarget } from "@beaconsgg/protocol-types";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { Did, ToneBadge } from "@/components/primitives";
import { OwnerLabel } from "@/features/media";
import { ACTION_LABEL } from "./logic";

/** What a report is about: its type, and the player by their profile or the id as a copyable chip. */
export function TargetLabel({ origin, target }: { origin: string; target: ReportTarget }) {
  let kind: string;
  let id: string;
  switch (target.type) {
    case "player":
      return (
        <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
          <span className="font-medium">Player</span>
          <OwnerLabel origin={origin} did={target.did} />
        </div>
      );
    case "room":
      [kind, id] = ["Room", target.room];
      break;
    case "item":
      [kind, id] = ["Item", target.unique];
      break;
    case "media":
      [kind, id] = ["Media", target.hash];
      break;
    case "scout":
      [kind, id] = ["Scout", target.unique];
      break;
  }
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
      <span className="font-medium">{kind}</span>
      <Did value={id} />
      {target.type === "item" ? (
        <>
          <span className="text-xs text-muted-foreground">in room</span>
          <Did value={target.room} />
        </>
      ) : null}
    </div>
  );
}

/** The resolved reports: each with its outcome, the action taken, the admin and the admin's note. */
export function ResolvedReports({ origin, reports }: { origin: string; reports: AdminReport[] }) {
  if (reports.length === 0) return null;
  return (
    <Table>
      <TableBody>
        {reports.map((r) => (
          <TableRow key={r.id} data-testid="resolved-report">
            <TableCell className="align-top whitespace-normal">
              <TargetLabel origin={origin} target={r.target} />
              <p className="text-xs text-muted-foreground">
                {r.reason} · {new Date(r.filedAt).toLocaleString()}
              </p>
            </TableCell>
            <TableCell className="align-top whitespace-normal">
              <ToneBadge tone={r.state === "actioned" ? "ok" : "neutral"}>{r.state}</ToneBadge>
              {r.resolution ? (
                <p className="mt-1 text-xs">{ACTION_LABEL[r.resolution.action]}</p>
              ) : null}
            </TableCell>
            <TableCell className="align-top whitespace-normal">
              {r.resolution ? (
                <>
                  <OwnerLabel origin={origin} did={r.resolution.by} />
                  <p className="text-xs text-muted-foreground">
                    {new Date(r.resolution.at).toLocaleString()}
                  </p>
                  {r.resolution.note ? (
                    <p className="mt-1 text-xs break-words whitespace-pre-wrap">
                      {r.resolution.note}
                    </p>
                  ) : null}
                </>
              ) : null}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
