"use client";

import { pickMedia, type Reaction, type Room } from "@beaconsgg/protocol-types";
import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import useSWR from "swr";
import { Did, ErrorText, Facts, Panel, RawJson, ToneBadge } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ROOM_TYPE_LABELS } from "@/features/games/plugins";
import { NO_GAME, roomTypeName } from "@/features/games/roomTypes";
import { OwnerLabel } from "@/features/media";
import { ActiveServerLine, AdminOnly, GateNotice, type SavedServer } from "@/features/servers";
import { describeApiError } from "@/lib/api";
import { formatEpoch, formatLatLng, inline } from "@/lib/format";
import { fetchRoom } from "./api";
import { ItemCard } from "./ItemCard";
import {
  closingWords,
  contributorCount,
  holdingsOf,
  ofLimit,
  otherGames,
  playersOf,
  reactionsOf,
  roleWords,
  timingOf,
  type RoomItem,
  type RoomPlayer,
} from "./logic";
import { Photo } from "./RoomMedia";

/** How often the room is read again while its screen is open, as Explore's card does. */
const REFRESH_MS = 20_000;

/** How often the phases and reactions are judged by the clock again. */
const CLOCK_MS = 5_000;

/** How many rows or cards a list starts with, and adds at a time: a room may hold hundreds. */
const STEP = 48;

/**
 * One room in depth, read-only: its items, players, timing, rules and reactions. The address names
 * the server, so the screen needs no scope chosen. Only a saved server is ever asked, and nothing is
 * read or shown until that server has confirmed the wallet is one of its admins. The room itself is
 * a public read; the gate is this console's choice of who the screen is for.
 */
export function RoomPanel({
  origin,
  id,
  item,
}: {
  origin: string | undefined;
  id: string | undefined;
  /** The `unique` of an item to show first, such as a reported one. */
  item?: string | undefined;
}) {
  if (origin === undefined || id === undefined) {
    return (
      <GateNotice>
        This address names no room. Open a room from Explore or from a report in Moderation.
      </GateNotice>
    );
  }
  return (
    <AdminOnly origin={origin}>
      {(server) => <RoomScreen key={`${origin} ${id}`} server={server} id={id} item={item} />}
    </AdminOnly>
  );
}

function RoomScreen({
  server,
  id,
  item,
}: {
  server: SavedServer;
  id: string;
  item: string | undefined;
}) {
  const { origin } = server;
  const read = useSWR(["room", origin, id], () => fetchRoom(origin, id), {
    refreshInterval: REFRESH_MS,
    revalidateOnFocus: false,
  });
  const record = read.data;
  return (
    <div className="space-y-4">
      <ActiveServerLine server={server}>A room on</ActiveServerLine>
      <ErrorText>{read.error ? describeApiError(read.error) : undefined}</ErrorText>
      {record === undefined ? (
        read.error ? null : (
          <p className="text-sm text-muted-foreground">Loading the room…</p>
        )
      ) : record === null ? (
        <p className="text-sm text-muted-foreground">
          The server doesn&apos;t have the room <span className="font-mono break-all">{id}</span>.
          The room may have closed or been removed.
        </p>
      ) : record.room === undefined ? (
        <Panel title="Room">
          <p className="mb-2 text-sm text-muted-foreground">
            This console can&apos;t read the room&apos;s record. The server may run a newer version
            of Beacon.
          </p>
          <RawJson summary="Raw room" value={record.raw} />
        </Panel>
      ) : (
        <RoomDetails origin={origin} room={record.room} raw={record.raw} item={item} />
      )}
    </div>
  );
}

function RoomDetails({
  origin,
  room,
  raw,
  item,
}: {
  origin: string;
  room: Room;
  raw: unknown;
  item: string | undefined;
}) {
  const { contents, pools, byId } = useMemo(() => holdingsOf(room), [room]);
  const linked = item === undefined ? undefined : byId.get(item);
  return (
    <>
      {item === undefined ? null : (
        <Panel title="Linked item">
          {linked ? (
            <div className="max-w-md">
              <ItemCard origin={origin} item={linked} holder={["Holder", "Nobody"]} />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              The room no longer holds the item <Did value={item} />.
            </p>
          )}
        </Panel>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Summary origin={origin} room={room} raw={raw} />
        <Timing room={room} />
      </div>
      <Panel title={`Contents: ${ofLimit(contents.length, room.policy.accept?.capacity)}`}>
        {contents.some((i) => i.owner === undefined) ? (
          <p className="mb-3 text-xs text-muted-foreground">
            The server doesn&apos;t record who put in an item that is free to take. The player who
            made the item may be someone else.
          </p>
        ) : null}
        <Items
          origin={origin}
          items={contents}
          holder={["From", "Not recorded"]}
          empty="The room holds no items."
        />
      </Panel>
      {pools.map(({ key, items, left }) => (
        <Panel key={key} title={`Reward pool ${key}: ${left} of ${items.length} left`}>
          <Items
            origin={origin}
            items={items}
            holder={["Given to", "Nobody yet"]}
            empty="The pool holds no items."
          />
        </Panel>
      ))}
      <Players origin={origin} room={room} players={playersOf(room, pools)} />
      <Rules origin={origin} room={room} />
      <Reactions origin={origin} room={room} items={byId} />
    </>
  );
}

function Summary({ origin, room, raw }: { origin: string; room: Room; raw: unknown }) {
  const { policy } = room;
  const thumb = pickMedia(room.media, "thumb");
  const label = roomTypeName(room.game, room.type, ROOM_TYPE_LABELS)?.label;
  return (
    <Panel title="Room">
      <div className="space-y-3">
        {thumb ? (
          <div className="max-w-xs">
            <Photo
              key={thumb.hash}
              origin={origin}
              thumb={thumb}
              full={pickMedia(room.media, "full")}
              of="The room's picture"
            />
          </div>
        ) : null}
        <Facts
          rows={[
            ["Name", room.name],
            ["Type", label ? `${label} (${room.type})` : room.type],
            ["Game", room.game ?? NO_GAME],
            ["ID", <Did key="id" value={room.id} />],
            ["Location", formatLatLng(room.location)],
            ["Placed by", <OwnerLabel key="placer" origin={origin} did={room.placedBy} />],
            [
              "Made by",
              room.mintedBy && room.mintedBy.id !== room.placedBy ? (
                <OwnerLabel origin={origin} did={room.mintedBy.id} />
              ) : undefined,
            ],
            [
              "Contributors",
              policy.ops.contribute
                ? ofLimit(contributorCount(room), policy.maxContributors)
                : undefined,
            ],
            ["Version", room.version],
          ]}
        />
        <RawJson summary="Raw room" value={raw} />
      </div>
    </Panel>
  );
}

function Timing({ room }: { room: Room }) {
  const nowSec = useNowSec();
  const timing = timingOf(room, nowSec);
  const time = (at: number | undefined) => (at === undefined ? undefined : formatEpoch(at));
  return (
    <Panel title="Timing">
      <div className="space-y-3">
        {timing.phases.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {timing.phase ? `The room is in the phase ${timing.phase}.` : "The room has no phases."}
          </p>
        ) : (
          <ol className="space-y-1.5 text-sm">
            {timing.phases.map(({ name, current, reached, at }) => (
              <li key={name} className="flex flex-wrap items-center gap-x-2">
                <span className={current ? "font-medium" : "text-muted-foreground"}>{name}</span>
                {current ? <ToneBadge tone="ok">now</ToneBadge> : null}
                <span className="text-xs text-muted-foreground">
                  {at === undefined
                    ? "No start time set"
                    : `${reached ? "Started" : at > nowSec ? "Starts" : "Start time"} ${formatEpoch(at)}`}
                </span>
              </li>
            ))}
          </ol>
        )}
        <Facts
          rows={[
            ["Placed", time(timing.placedAt)],
            ["Last phase began", time(timing.settledAt)],
            ...timing.derived.map(([key, value]): [string, ReactNode] => [key, inline(value)]),
          ]}
        />
        <p className="text-xs text-muted-foreground">{closingWords(room)}</p>
      </div>
    </Panel>
  );
}

function Items({
  origin,
  items,
  holder,
  empty,
}: {
  origin: string;
  items: readonly RoomItem[];
  holder: [string, string];
  /** What to say when there are none. */
  empty: string;
}) {
  const { shown, more } = useSteps(items);
  if (items.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <>
      <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((item, i) => (
          <ItemCard key={item.unique ?? `entry ${i}`} origin={origin} item={item} holder={holder} />
        ))}
      </div>
      {more}
    </>
  );
}

function Players({
  origin,
  room,
  players,
}: {
  origin: string;
  room: Room;
  players: readonly RoomPlayer[];
}) {
  const { shown, more } = useSteps(players);
  const claims = room.policy.ops.claim !== undefined;
  const rewards = room.policy.grant !== undefined;
  return (
    <Panel title={`Players: ${players.length}`}>
      {players.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          The room records no contributors, claims or rewards.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Player</TableHead>
              <TableHead>Items contributed</TableHead>
              {claims ? <TableHead>Claimed</TableHead> : null}
              {rewards ? <TableHead>Rewards received</TableHead> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((p) => (
              <TableRow key={p.did}>
                <TableCell>
                  <OwnerLabel origin={origin} did={p.did} />
                </TableCell>
                <TableCell>{p.contributed}</TableCell>
                {claims ? <TableCell>{p.claimed ? "Yes" : "No"}</TableCell> : null}
                {rewards ? <TableCell>{p.received}</TableCell> : null}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {more}
    </Panel>
  );
}

/** Accounts by name, one to a line. */
function Accounts({ origin, dids }: { origin: string; dids: readonly string[] }) {
  return (
    <ul>
      {dids.map((did) => (
        <li key={did}>
          <OwnerLabel origin={origin} did={did} />
        </li>
      ))}
    </ul>
  );
}

function Rules({ origin, room }: { origin: string; room: Room }) {
  const { ops, accept } = room.policy;
  return (
    <Panel title="Rules">
      <div className="space-y-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Action</TableHead>
              <TableHead>Who may</TableHead>
              <TableHead>In phase</TableHead>
              <TableHead>Other games</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Object.entries(ops).map(([op, rule]) => {
              const who = roleWords(rule.role);
              return (
                <TableRow key={op}>
                  <TableCell className="font-mono text-xs">{op}</TableCell>
                  <TableCell>
                    {typeof who === "string" ? who : <Accounts origin={origin} dids={who} />}
                  </TableCell>
                  <TableCell>{rule.phase ?? "Any"}</TableCell>
                  <TableCell>{otherGames(rule, room.game)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {accept ? (
          <Facts
            title="Items the room accepts"
            rows={[
              ["Class", accept.class?.join(", ")],
              ["Tags", inline(accept.tags)],
              ["Lowest levels", inline(accept.minLevels)],
              [
                "Made by",
                accept.mintedBy ? <Accounts origin={origin} dids={accept.mintedBy} /> : undefined,
              ],
            ]}
          />
        ) : null}
      </div>
    </Panel>
  );
}

function Reactions({
  origin,
  room,
  items,
}: {
  origin: string;
  room: Room;
  items: ReadonlyMap<string, RoomItem>;
}) {
  const nowSec = useNowSec();
  const { reactions, kinds } = reactionsOf(room, nowSec);
  const { shown, more } = useSteps(reactions);
  if (reactions.length === 0 && !room.policy.ops.react) return null;
  return (
    <Panel title={`Reactions: ${reactions.length}`}>
      {reactions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody has reacted yet.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">{kinds.map(([kind, n]) => `${kind} ${n}`).join(" · ")}</p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reaction</TableHead>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((r) => (
                <ReactionRow
                  key={r.unique}
                  origin={origin}
                  reaction={r}
                  item={items.get(r.target)?.title}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {more}
    </Panel>
  );
}

/** One reaction. Memoized, since the clock redraws the list every few seconds and few rows change. */
const ReactionRow = memo(function ReactionRow({
  origin,
  reaction,
  item,
}: {
  origin: string;
  reaction: Reaction;
  /** The title of the item reacted to, while the room holds it. */
  item: string | undefined;
}) {
  const { kind, by, target, at } = reaction;
  return (
    <TableRow>
      <TableCell>{kind}</TableCell>
      <TableCell>
        <OwnerLabel origin={origin} did={by} />
      </TableCell>
      <TableCell>
        {target.startsWith("did:") ? (
          <OwnerLabel origin={origin} did={target} />
        ) : (
          <span>
            {item ?? "An item that left"} <Did value={target} />
          </span>
        )}
      </TableCell>
      <TableCell>{formatEpoch(at)}</TableCell>
    </TableRow>
  );
});

/**
 * The time in Unix seconds, kept moving. A read that finds the room unchanged redraws nothing, and a
 * phase or a reaction's end comes with the clock alone.
 */
function useNowSec(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const tick = setInterval(() => setNow(Math.floor(Date.now() / 1000)), CLOCK_MS);
    return () => clearInterval(tick);
  }, []);
  return now;
}

/** The first {@link STEP} of a list, and the button that shows more of it while there is more. */
function useSteps<T>(list: readonly T[]): { shown: readonly T[]; more: ReactNode } {
  const [count, setCount] = useState(STEP);
  const left = list.length - count;
  return {
    shown: list.slice(0, count),
    more:
      left > 0 ? (
        <Button variant="ghost" size="sm" className="mt-3" onClick={() => setCount(count + STEP)}>
          Show {Math.min(left, STEP)} more ({left} left)
        </Button>
      ) : null,
  };
}
