import {
  activeReactions,
  mediaPairs,
  mediaReadSchema,
  roomPhase,
  roomReadSchema,
  type Media,
  type OpRule,
  type Reaction,
  type Room,
} from "@beaconsgg/protocol-types";
import { otherGamesIn } from "@/lib/rooms";

/**
 * What the room screen shows, read out of a room's record. Pure, and for any game: the console knows
 * the platform's own parts of a room (the item lists, the ledgers, the phases, the rules) and shows
 * a game's fields as they are.
 */

/** A room's record as this build reads it, or undefined when it can't. Unknown fields are dropped. */
export function readRoom(raw: unknown): Room | undefined {
  const parsed = roomReadSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;
const numberOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** One item in a room, with every part checked apart, so one bad field doesn't hide the item. */
export interface RoomItem {
  /** The item's id, or undefined for an entry that has none and so can't be read as an item. */
  unique: string | undefined;
  /** What the item calls itself: its class, or the kind its game signed. */
  title: string;
  /** The account the server holds the item for, if it records one. */
  owner: string | undefined;
  /** The key that signed the item when it was made. */
  minter: string | undefined;
  /** The game's own fields, each once, with any media that is no photo or sound. */
  fields: [string, unknown][];
  photos: Media[][];
  sounds: Media[];
  raw: unknown;
}

export function readItem(raw: unknown): RoomItem {
  const entry = isFields(raw) ? raw : {};
  const birth = isFields(entry.birth) ? entry.birth : {};
  const match = isFields(entry.match) ? entry.match : {};
  const state = isFields(entry.state) ? entry.state : {};
  const media: Media[] = [];
  const otherMedia: unknown[] = []; // a kind this screen can't show, or an entry it can't read
  for (const m of listOf(birth.media)) {
    const parsed = mediaReadSchema.safeParse(m);
    if (parsed.success && ["image", "sound"].includes(parsed.data.type)) media.push(parsed.data);
    else otherMedia.push(m);
  }
  const fields: [string, unknown][] = Object.entries(birth).filter(([key]) => key !== "media");
  // The signed fields come first. A later copy of a field shows only where it says something else.
  const shown = new Map(fields.map(([key, value]) => [key, JSON.stringify(value)]));
  for (const [from, part] of [["now", state] as const, ["match", match] as const])
    for (const [key, value] of Object.entries(part)) {
      const before = shown.get(key);
      const json = JSON.stringify(value);
      if (before === json) continue;
      fields.push([before === undefined ? key : `${key} (${from})`, value]);
      if (before === undefined) shown.set(key, json);
    }
  if (otherMedia.length > 0) fields.push(["other media", otherMedia]);
  return {
    unique: stringOf(entry.unique),
    title: stringOf(match.class) ?? stringOf(birth.class) ?? stringOf(birth.kind) ?? "Unnamed item",
    owner: stringOf(entry.owner),
    minter: isFields(entry.mintedBy) ? stringOf(entry.mintedBy.id) : undefined,
    fields,
    photos: mediaPairs(media),
    sounds: media.filter((m) => m.type === "sound"),
    raw,
  };
}

/** The items in the room's contents, in the order the room took them. */
function contentsOf(room: Room): RoomItem[] {
  return listOf(room.state.contents).map(readItem);
}

/** A reward pool: the items a grant rule hands out. An item with an owner has been handed out. */
export interface RewardPool {
  key: string;
  items: RoomItem[];
  left: number;
}

/** The room's reward pools, each once, in the order its grant rules name them. */
function poolsOf(room: Room): RewardPool[] {
  const rules = room.policy.grant === undefined ? [] : [room.policy.grant].flat();
  return [...new Set(rules.map((rule) => rule.from))].map((key) => {
    const items = listOf(room.state[key]).map(readItem);
    return { key, items, left: items.filter((i) => i.owner === undefined).length };
  });
}

function itemsById(items: readonly RoomItem[]): ReadonlyMap<string, RoomItem> {
  return new Map(items.flatMap((i) => (i.unique === undefined ? [] : [[i.unique, i] as const])));
}

/** A room's items, read once for every section that shows or names them. */
export interface RoomHoldings {
  contents: RoomItem[];
  pools: RewardPool[];
  byId: ReadonlyMap<string, RoomItem>;
}

export function holdingsOf(room: Room): RoomHoldings {
  const contents = contentsOf(room);
  const pools = poolsOf(room);
  return { contents, pools, byId: itemsById([...pools.flatMap((p) => p.items), ...contents]) };
}

/** One player the room's state names. */
export interface RoomPlayer {
  did: string;
  /** How many items the contributor ledger lists for the player. */
  contributed: number;
  claimed: boolean;
  /** How many reward pool items the player holds. */
  received: number;
}

const contributorsOf = (room: Room): Fields =>
  isFields(room.state.contributors) ? room.state.contributors : {};

/** The players the room records: its contributors, then anyone else who claimed or got a reward. */
export function playersOf(room: Room, pools: readonly RewardPool[]): RoomPlayer[] {
  const contributors = contributorsOf(room);
  const claimed = new Set(
    listOf(room.state.claimed).filter((d): d is string => typeof d === "string"),
  );
  const received = new Map<string, number>();
  for (const { owner } of pools.flatMap((p) => p.items))
    if (owner !== undefined) received.set(owner, (received.get(owner) ?? 0) + 1);
  const dids = new Set([...Object.keys(contributors), ...claimed, ...received.keys()]);
  return [...dids].map((did) => ({
    did,
    contributed: Object.hasOwn(contributors, did) ? listOf(contributors[did]).length : 0,
    claimed: claimed.has(did),
    received: received.get(did) ?? 0,
  }));
}

/** How full something is: `3 of 10`, or `3` with no limit. */
export function ofLimit(count: number, limit: number | undefined): string {
  return limit === undefined ? String(count) : `${count} of ${limit}`;
}

export const contributorCount = (room: Room): number => Object.keys(contributorsOf(room)).length;

/** One phase of a room's lifecycle. */
export interface RoomPhase {
  name: string;
  current: boolean;
  /** Whether the room has reached the phase. A later phase can hold a past time and still wait. */
  reached: boolean;
  /** When the phase starts or started, in Unix seconds; undefined while the state has no time for it. */
  at: number | undefined;
}

/** When a room was placed and settled, its phases by the clock, and its other derived values. */
export interface RoomTiming {
  phases: RoomPhase[];
  /** The phase a room with no lifecycle stores, if any. */
  phase: string | undefined;
  placedAt: number | undefined;
  settledAt: number | undefined;
  /** The policy's derived values that aren't a phase's start time. */
  derived: [string, unknown][];
}

/** The room's timing at `nowSec`, by the rule the server gates ops with. */
export function timingOf(room: Room, nowSec: number): RoomTiming {
  const { lifecycle, derived = {} } = room.policy;
  const current = roomPhase(room, nowSec);
  const placedAt = numberOf(room.state.placedAt);
  const starts = lifecycle?.transitions ?? {};
  const startKeys = new Set(Object.values(starts));
  const names = lifecycle?.phases ?? [];
  const at = current === undefined ? -1 : names.indexOf(current);
  return {
    phases: names.map((name, i) => {
      const key = Object.hasOwn(starts, name) ? starts[name] : undefined;
      return {
        name,
        current: i === at,
        reached: i <= at,
        at: i === 0 ? placedAt : key === undefined ? undefined : numberOf(room.state[key]),
      };
    }),
    phase: lifecycle ? undefined : current,
    placedAt,
    settledAt: numberOf(room.state.settledAt),
    derived: Object.keys(derived)
      .filter((key) => !startKeys.has(key))
      .map((key) => [key, room.state[key]]),
  };
}

/** What a role means, in words, or the accounts it lists. */
export function roleWords(role: OpRule["role"]): string | readonly string[] {
  switch (role) {
    case "public":
      return "Anyone";
    case "owner":
      return "The player who placed the room";
    case "contributor":
      return "The room's contributors";
    default:
      return role.length === 0 ? "Nobody" : role;
  }
}

/** The games besides the room's own that a rule lets in, in words. */
export function otherGames(rule: OpRule, game: string | undefined): string {
  const games = otherGamesIn(rule.games, game);
  return games === "any" ? "Any game" : games.join(", ") || "None";
}

/** When the server closes the room by itself, in a sentence. */
export function closingWords({ policy }: Room): string {
  if (policy.onEmpty !== "close") return "The room stays until an admin removes the room.";
  if (!policy.lifecycle) return "The room closes when its last item is taken.";
  const window =
    policy.claimTtl === undefined ? "" : `, or ${policy.claimTtl} after that phase starts`;
  return `In the last phase the room closes once nobody has anything left to claim${window}. A room that can't reach its last phase may close sooner.`;
}

/** The reactions that count at `nowSec`, the newest first, and how many there are of each kind. */
export function reactionsOf(
  room: Room,
  nowSec: number,
): { reactions: Reaction[]; kinds: [string, number][] } {
  // `activeReactions` checks only the time, and one odd entry must not take the screen down.
  const reactions = activeReactions(room, nowSec)
    .filter((r) => [r.unique, r.by, r.target, r.kind].every((v) => typeof v === "string"))
    .sort((a, b) => b.at - a.at);
  const kinds = new Map<string, number>();
  for (const { kind } of reactions) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  return { reactions, kinds: [...kinds].sort((a, b) => b[1] - a[1]) };
}
