/** Human byte sizes for store/media counts — one formatter for every dashboard surface. */
export function formatBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(1)} GB`;
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

/** `4m02s` / `18s`, a background run's wall clock from its durable stamps. */
export function formatRunDuration(run: {
  startedAt?: string | undefined;
  finishedAt?: string | undefined;
}): string | undefined {
  if (!run.startedAt || !run.finishedAt) return undefined;
  const seconds = Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000);
  if (seconds < 0) return undefined;
  return seconds < 60
    ? `${seconds}s`
    : `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, "0")}s`;
}

/** Compact uptime from an ISO start, derived client-side (the descriptor's own rule). */
export function formatUptime(startedAt: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(startedAt)) / 1000));
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/**
 * The emoji of a profile's `avatar`, or `""`. An avatar names its scheme: `emoji:🦊`, or
 * `image:<hash>@host` for an uploaded picture (beacon.core's `doc/spec/identity.md` §6). Only the
 * emoji is drawn as text, so an image avatar or an unknown scheme shows no avatar rather than its
 * raw value.
 */
export function avatarEmoji(avatar: string | undefined): string {
  return avatar?.startsWith("emoji:") ? avatar.slice("emoji:".length) : "";
}

/** The longest a structured value is shown inline before it is cut short. */
const INLINE_MAX = 160;

/**
 * A value of unknown shape as one line of text: a string as it is, a number or a boolean as written, and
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

/** A Unix time in seconds, the clock a room's state is written in, in the operator's locale. */
export function formatEpoch(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString();
}
