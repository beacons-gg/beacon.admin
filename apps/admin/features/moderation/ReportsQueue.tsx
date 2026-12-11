"use client";

import type { Wallet } from "@beaconsgg/identity";
import {
  REPORTS_MARKER,
  type AdminReportsResolveParams,
  type DidKey,
} from "@beaconsgg/protocol-types";
import { useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Did, ErrorText } from "@/components/primitives";
import { describeApiError } from "@/lib/api";
import { adminStatusKey, type SavedServer } from "@/features/servers";
import { resolveReports, wholeCase } from "./api";
import { CaseCard, type QueueContext } from "./CaseCard";
import {
  afterResolve,
  blockExceptions,
  casesOnlyFrom,
  countOf,
  groupByTarget,
  latestBy,
  resolveParams,
  targetKey,
  type ReportCase,
} from "./logic";
import { ResolvedReports } from "./ResolvedReports";
import { useBlockOnce } from "./useBlockOnce";
import { useNonces } from "./useNonces";
import { useReports, type ReportsView } from "./useReports";
import { useStep } from "./useStep";

/** The release that brought reports to the server, for a server that doesn't advertise them. */
export const REPORTS_NEEDS =
  "Reports need Beacon server 1.5.0 or later. Update the server to read players' reports here.";

/**
 * The report queue (the server's admin API spec, beacon.server `doc/spec/admin-api.md` §8): the open
 * reports grouped by target, each case with the one action its target takes, and the resolved
 * reports with how they were resolved. Only on a server that advertises reports.
 */
export function Reports({ server, wallet }: { server: SavedServer; wallet: Wallet }) {
  if (!server.capabilities.includes(REPORTS_MARKER)) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Reports</CardTitle>
          <CardDescription>{REPORTS_NEEDS}</CardDescription>
        </CardHeader>
      </Card>
    );
  }
  // Keyed on the server and the account, so a view or a notice never carries over to another one.
  return (
    <ReportsQueue
      key={`${server.origin} ${wallet.account.did}`}
      origin={server.origin}
      wallet={wallet}
      exceptions={blockExceptions(server.capabilities)}
    />
  );
}

function ReportsQueue({
  origin,
  wallet,
  exceptions,
}: {
  origin: string;
  wallet: Wallet;
  exceptions: string;
}) {
  const [view, setView] = useState<ReportsView>("open");
  const list = useReports(origin, wallet, view);
  const { mutate } = useSWRConfig();
  const did = wallet.account.did;
  const [abuser, setAbuser] = useState<DidKey | undefined>(undefined);
  const block = useBlockOnce(origin, wallet);
  /**
   * Which list a reply belongs to. A switch of view or an unmount moves it on, so a resolve whose
   * reply lands afterwards leaves the new list alone and a dismissal loop stops.
   */
  const generation = useRef(0);
  useEffect(() => () => void generation.current++, []);
  const switchView = (next: ReportsView) => {
    if (next === view) return;
    generation.current++;
    setView(next);
  };

  /** How many resolves each target has had, so a re-read a later resolve overtook is dropped. */
  const resolves = useRef(new Map<string, number>());

  /**
   * After a resolve: read the resolved target's open reports again and put back what the server
   * still holds, such as a report refiled after `filedBefore`, whose loaded copy still carries its
   * old time. The read runs after the resolve has answered, and its result lands only while the list
   * and the target's latest resolve are still the ones it read for. A failed read leaves the
   * removal alone.
   *
   * Only the resolved target is read. A report on a room's item or a blocked player's scout that was
   * refiled after the queue loaded leaves with the cascade and shows again after a reload. Only a
   * resolve reply that says which reports stayed open could keep those right.
   */
  const reread = async (
    params: AdminReportsResolveParams,
    current: () => boolean,
    key: string,
    turn: number,
  ) => {
    const latest = () => current() && resolves.current.get(key) === turn;
    if (!latest()) return;
    try {
      const open = await wholeCase(origin, wallet, params.target);
      if (latest()) list.update((prev) => afterResolve(prev, params, open));
    } catch {
      // The resolve went through, and the removal stands until the next read of the queue.
    }
  };

  const ctx: QueueContext = {
    origin,
    wallet,
    exceptions,
    loadedNewest: latestBy(list.items, (r) => r.filedAt)?.filedAt,
    block,
    current: () => {
      const at = generation.current;
      return () => at === generation.current;
    },
    resolve: async (params, nonce, stillOpen) => {
      const current = ctx.current();
      const key = targetKey(params.target);
      const turn = (resolves.current.get(key) ?? 0) + 1;
      resolves.current.set(key, turn);
      const resolved = await resolveReports(origin, wallet, params, nonce);
      // The operator keeps their place: the loaded pages change in place, not from page 1.
      if (current()) list.update((prev) => afterResolve(prev, params, stillOpen ?? []));
      if (stillOpen === undefined) void reread(params, current, key, turn);
      return resolved;
    },
    resolved: (total, targets = 1) => {
      if (total > 0) toast.success(`${countOf(total, "report")} resolved`);
      else if (targets === 1)
        toast.info("Nothing was open on this target. Another admin may have resolved it.");
      else toast.info("Nothing was open on these targets. Another admin may have resolved them.");
      void mutate(adminStatusKey(origin, did));
    },
    onReporterBlocked: setAbuser,
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reports</CardTitle>
        <CardDescription>
          What players reported on this server, the latest first. Acting on a target resolves its
          open reports. A player sees whether a report was actioned or dismissed and never sees your
          note.
        </CardDescription>
        <div role="group" aria-label="Which reports" className="flex gap-1 pt-1">
          {(["open", "resolved"] as const).map((v) => (
            <Button
              key={v}
              size="sm"
              variant={view === v ? "secondary" : "ghost"}
              aria-pressed={view === v}
              onClick={() => switchView(v)}
            >
              {v === "open" ? "Open" : "Resolved"}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <ErrorText>{list.error ? describeApiError(list.error) : undefined}</ErrorText>
        {view === "open" && abuser ? (
          <BlockedReporter
            ctx={ctx}
            reporter={abuser}
            cases={casesOnlyFrom(list.items, abuser)}
            onDone={() => setAbuser(undefined)}
          />
        ) : null}
        {list.loaded && list.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {view !== "open"
              ? list.hasMore
                ? "No resolved reports on this page. Load more to read the older ones."
                : "No resolved reports."
              : list.hasMore
                ? "Every loaded report is resolved. Load more to read the older ones."
                : "No open reports."}
          </p>
        ) : null}
        {view === "open" ? (
          groupByTarget(list.items).map((c) => <CaseCard key={c.key} ctx={ctx} group={c} />)
        ) : (
          <ResolvedReports origin={origin} reports={list.items} />
        )}
        {list.hasMore ? (
          <Button variant="outline" size="sm" disabled={list.loading} onClick={list.loadMore}>
            {list.loading ? "Loading…" : "Load more"}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * After a reporter is blocked: the loaded cases only that reporter filed, offered for dismissal
 * together. Each case is read whole first and dismissed only when every open report in it is that
 * reporter's, since a resolve closes every report on its target, those on pages not loaded too.
 */
function BlockedReporter({
  ctx,
  reporter,
  cases,
  onDone,
}: {
  ctx: QueueContext;
  reporter: DidKey;
  cases: ReportCase[];
  onDone: () => void;
}) {
  const { busy, error, step } = useStep();
  const { nonceFor, settled } = useNonces();
  const n = cases.length;
  const dismissAll = () =>
    step(async () => {
      const current = ctx.current();
      let total = 0;
      let dismissed = 0;
      let kept = 0;
      try {
        for (const c of cases) {
          if (!current()) return;
          const reports = await wholeCase(ctx.origin, ctx.wallet, c.target);
          if (reports.length === 0) continue;
          if (!reports.every((r) => r.reporter === reporter)) {
            kept++;
            continue;
          }
          const params = resolveParams({
            target: c.target,
            outcome: "dismissed",
            filedBefore: latestBy(reports, (r) => r.filedAt)?.filedAt,
          });
          if (!current()) return;
          // The whole case was just read and its newest report is `filedBefore`, so nothing in it
          // stays open, and the queue needs no second read.
          total += await ctx.resolve(params, nonceFor(params), []);
          settled(params);
          dismissed++;
        }
        if (kept > 0) {
          toast.info(
            `The console left ${countOf(kept, "case")} open because other players reported the same targets.`,
          );
        }
        onDone();
      } finally {
        // One toast and one status read for the lot, also when a later case was refused.
        if (dismissed > 0) ctx.resolved(total, dismissed);
      }
    });
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm" data-testid="blocked-reporter">
      <p className="flex flex-wrap items-baseline gap-x-1">
        <span>The reporter</span>
        <Did value={reporter} />
        <span>
          is blocked.{" "}
          {n === 0
            ? "No loaded case comes from this reporter alone, so every case stays open."
            : `This reporter alone filed ${countOf(n, "loaded case")}.`}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        {n > 0 ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void dismissAll()}>
            {n === 1 ? "Dismiss the case" : "Dismiss the cases"}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDone}>
          {n > 0 ? "Leave them open" : "Close"}
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
