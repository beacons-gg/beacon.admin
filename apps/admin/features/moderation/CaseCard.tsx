"use client";

import type { Wallet } from "@beaconsgg/identity";
import {
  REPORT_ACTION_FOR,
  type AdminReport,
  type AdminReportsResolveParams,
  type DidKey,
  type ReportTarget,
} from "@beaconsgg/protocol-types";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Confirm, ErrorText, Field, ToneBadge } from "@/components/primitives";
import { OwnerLabel, removeMedia } from "@/features/media";
import { roomHref } from "@/lib/rooms";
import { removeRoom, wholeCase } from "./api";
import { accountToBlock, countOf, latestBy, resolveParams, type ReportCase } from "./logic";
import { ReportSnapshot } from "./ReportSnapshot";
import { TargetLabel } from "./ResolvedReports";
import { useNonces } from "./useNonces";
import { useStep } from "./useStep";

/** The longest private note a resolve takes, as the server's `reason` bound sets it. */
const NOTE_MAX = 500;

/** What the queue's cases need from it: the server, the signer and how to report back. */
export interface QueueContext {
  origin: string;
  wallet: Wallet;
  /** What a block doesn't stop on this server (`blockExceptions`). */
  exceptions: string;
  /** The newest `filedAt` of every report the queue has loaded. */
  loadedNewest: string | undefined;
  /** Block an account once; true when this call blocked it, false when it was blocked already. */
  block: (did: DidKey, reason: string | undefined) => Promise<boolean>;
  /**
   * A check that answers true while the list the queue shows now is still the one shown. A switch
   * of view or an unmount ends it.
   */
  current: () => () => boolean;
  /**
   * Resolve with `params` and answer how many reports it closed, as soon as the server answers. The
   * loaded reports it closed leave the list unless the list changed meanwhile. `stillOpen` is what
   * the caller already knows the target holds open after the resolve. Without it the queue reads the
   * target again afterwards and puts back what is still open.
   */
  resolve: (
    params: AdminReportsResolveParams,
    nonce: string,
    stillOpen?: readonly AdminReport[],
  ) => Promise<number>;
  /**
   * Tell the operator how many reports the resolves of `targets` targets closed, and refresh the
   * open count. A total of 0 says another admin may have resolved them.
   */
  resolved: (total: number, targets?: number) => void;
  /** A reporter was blocked from one of the cases. */
  onReporterBlocked: (did: DidKey) => void;
}

/** What the action on each target type says on its button, in its confirmation and once done. */
const ACTION_COPY: Record<
  ReportTarget["type"],
  { trigger: string; title: string; confirm: string; done: string }
> = {
  room: {
    trigger: "Remove room",
    title: "Remove this room?",
    confirm: "Remove",
    done: "The room is removed",
  },
  item: {
    trigger: "Remove room",
    title: "Remove this item's room?",
    confirm: "Remove",
    done: "The room is removed",
  },
  media: {
    trigger: "Remove media",
    title: "Remove this media file?",
    confirm: "Remove",
    done: "The media file is removed",
  },
  player: {
    trigger: "Block player",
    title: "Block this player?",
    confirm: "Block",
    done: "The player is blocked",
  },
  scout: {
    trigger: "Block owner",
    title: "Block this scout's owner?",
    confirm: "Block",
    done: "The scout's owner is blocked",
  },
};

/** What a block does to `did`, as a confirmation says it. */
function BlockEffect({ did, exceptions }: { did: DidKey | undefined; exceptions: string }) {
  return (
    <>
      The server refuses signed requests from <span className="font-mono break-all">{did}</span>{" "}
      until an admin unblocks the account. {exceptions}
    </>
  );
}

/** The consequence a confirmation names for the action on `target`. */
function consequence(target: ReportTarget, blockee: DidKey | undefined, exceptions: string) {
  switch (target.type) {
    case "room":
    case "item":
      return (
        <>
          The server closes <span className="font-mono break-all">{target.room}</span> for every
          player and removes it. The open reports on the room and on its items are then resolved.
        </>
      );
    case "media":
      return "The server deletes the media file. The open reports on the file are then resolved.";
    case "player":
    case "scout":
      return (
        <>
          <BlockEffect did={blockee} exceptions={exceptions} /> The open reports on the player and
          on the player&apos;s scouts are then resolved.
        </>
      );
  }
}

/** A resolve that failed after its action went through, kept so it can be sent again alone. */
interface PendingResolve {
  params: AdminReportsResolveParams;
  nonce: string;
}

/**
 * One case: the target, its reports and the newest snapshot, with Dismiss and the one action the
 * target takes. A resolve's `filedBefore` is the newest report the queue and the case have loaded,
 * so a report filed after the operator read them stays open.
 */
export function CaseCard({ ctx, group }: { ctx: QueueContext; group: ReportCase }) {
  const { origin, wallet, exceptions } = ctx;
  const { target } = group;
  const [whole, setWhole] = useState<AdminReport[] | undefined>(undefined);
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<PendingResolve | undefined>(undefined);
  const { busy, error, step } = useStep();
  const { nonceFor, settled } = useNonces();

  const shown = whole ?? group.reports;
  const newest = latestBy(shown, (r) => r.filedAt);
  const copy = ACTION_COPY[target.type];
  const blockee =
    REPORT_ACTION_FOR[target.type] === "playerBlocked"
      ? shown.map((r) => accountToBlock(target, r.snapshot)).find((d) => d !== undefined)
      : undefined;
  const noOwner = target.type === "scout" && blockee === undefined;
  const locked = busy || pending !== undefined;
  const reason = () => note.trim() || undefined;

  const openCase = () =>
    step(async () => {
      setWhole(await wholeCase(origin, wallet, target));
    });

  /**
   * Send the resolve, then start the case afresh: the card stays when a report filed after
   * `filedBefore` keeps the target open, and that report is not one the loaded case holds.
   */
  const resolve = async (params: AdminReportsResolveParams, nonce: string) => {
    ctx.resolved(await ctx.resolve(params, nonce));
    settled(params);
    setPending(undefined);
    setWhole(undefined);
    setNote("");
  };

  /** The admin op the action names. A target already gone still resolves: it is gone either way. */
  const act = async (text: string | undefined) => {
    if (target.type === "room" || target.type === "item") {
      if (!(await removeRoom(origin, wallet, target.room, text)))
        toast.warning("The room was already gone.");
    } else if (target.type === "media") {
      if (!(await removeMedia(origin, wallet, target.hash, text)))
        toast.warning("The media file was already gone.");
    } else if (blockee && !(await ctx.block(blockee, text))) {
      toast.info("The account was already blocked, so its block entry is unchanged.");
    }
  };

  const run = (outcome: "dismissed" | "actioned") =>
    step(async () => {
      const text = reason();
      const params = resolveParams({
        target,
        outcome,
        filedBefore: latestBy([ctx.loadedNewest, newest?.filedAt], (t) => t),
        note: text,
        blocked: blockee,
      });
      const nonce = nonceFor(params);
      if (outcome === "actioned") await act(text);
      try {
        await resolve(params, nonce);
      } catch (err) {
        // The action went through, so a retry sends the resolve alone and never acts twice.
        if (outcome === "actioned") setPending({ params, nonce });
        throw err;
      }
    });

  const retry = () =>
    step(async () => {
      if (pending) await resolve(pending.params, pending.nonce);
    });

  const blockReporter = (reporter: DidKey) =>
    step(async () => {
      if (await ctx.block(reporter, reason())) toast.success("Reporter blocked");
      else toast.info("The reporter was already blocked, so the block entry is unchanged.");
      ctx.onReporterBlocked(reporter);
    });

  return (
    <section className="space-y-3 rounded-lg border p-3" data-testid="report-case">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <TargetLabel origin={origin} target={target} />
          <p className="text-xs text-muted-foreground">
            {countOf(shown.length, "report")}
            {whole ? ", every open report on this target" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {target.type === "room" || target.type === "item" ? (
            <Button asChild size="sm" variant="outline">
              <Link
                href={roomHref(
                  origin,
                  target.room,
                  target.type === "item" ? target.unique : undefined,
                )}
              >
                View room
              </Link>
            </Button>
          ) : null}
          {whole ? null : (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void openCase()}>
              Load every report
            </Button>
          )}
        </div>
      </header>

      {newest === undefined ? (
        <p className="text-sm text-muted-foreground">No open reports are left on this target.</p>
      ) : (
        <>
          <ul className="divide-y text-sm">
            {shown.map((r) => (
              <li key={r.id} className="py-2" data-testid="report">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <ToneBadge tone="warn">{r.reason}</ToneBadge>
                  <span className="text-xs text-muted-foreground">by</span>
                  <OwnerLabel origin={origin} did={r.reporter} />
                  <span className="text-xs text-muted-foreground">
                    {r.game ? `in ${r.game}` : "no game"} · {new Date(r.filedAt).toLocaleString()}
                  </span>
                  <span className="ml-auto">
                    <Confirm
                      trigger="Block reporter"
                      title="Block this reporter?"
                      confirm="Block"
                      variant="ghost"
                      busy={busy}
                      onConfirm={() => void blockReporter(r.reporter)}
                    >
                      <BlockEffect did={r.reporter} exceptions={exceptions} /> The private note
                      below becomes the block&apos;s reason. The reporter&apos;s reports stay open
                      until you dismiss them.
                    </Confirm>
                  </span>
                </div>
                {r.note ? <p className="mt-1 break-words whitespace-pre-wrap">{r.note}</p> : null}
              </li>
            ))}
          </ul>
          <ReportSnapshot origin={origin} target={target} snapshot={newest.snapshot} />

          <Field
            label="Private note"
            help="The server keeps the note with the resolution and records the note as the action's reason. Players never see the note."
            count={note.length}
            max={NOTE_MAX}
          >
            {/* Locked while a resolve waits to be sent again: the retry sends the note shown. */}
            <Input
              value={pending ? (pending.params.note ?? "") : note}
              disabled={pending !== undefined}
              maxLength={NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={locked}
              onClick={() => void run("dismissed")}
            >
              Dismiss
            </Button>
            <Confirm
              trigger={copy.trigger}
              title={copy.title}
              confirm={copy.confirm}
              busy={locked || noOwner}
              onConfirm={() => void run("actioned")}
            >
              {consequence(target, blockee, exceptions)}
            </Confirm>
          </div>
          {noOwner ? (
            <p className="text-xs text-muted-foreground">
              The snapshot names no owner for this scout, so the console can&apos;t block the owner
              from here.
            </p>
          ) : null}
        </>
      )}

      {pending ? (
        <div className="space-y-2 rounded-md border border-destructive/40 p-3 text-sm">
          <p>
            {copy.done}, but the reports are still open. {error}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void retry()}>
              Resolve the reports
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setPending(undefined)}>
              Leave it open
            </Button>
          </div>
        </div>
      ) : (
        <ErrorText>{error}</ErrorText>
      )}
    </section>
  );
}
