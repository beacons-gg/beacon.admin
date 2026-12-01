import {
  adminNewsPostParamsSchema,
  gameSlugSchema,
  MAX_NEWS_BODY,
  MAX_NEWS_IMAGES,
  MAX_NEWS_SUMMARY,
  MAX_NEWS_TITLE,
  MAX_GAME_SLUG_LEN,
  MAX_RULE_GAMES,
  newsProblems,
  type AdminNewsPostParams,
  type NewsBlock,
  type NewsKind,
  type NewsPost,
} from "@beaconsgg/protocol-types";
import { toggled } from "@/lib/utils";
import { mediaUrl } from "@/features/media";

/**
 * The news screen's pure half: the order of the list, the editor's draft and how it becomes the
 * params of `admin.news.post`, the image line the editor inserts and the warnings under the editor.
 */

/** The editor's fields as the operator types them. */
export interface NewsDraft {
  title: string;
  summary: string;
  kind: NewsKind;
  pinned: boolean;
  /** A `datetime-local` value in the operator's time zone, or `""` for a post that stays. */
  until: string;
  /**
   * Whether the end time field holds a date and time typed only in part. Such a field reports
   * `""` like an empty one, so without this flag a half-typed end time would clear `until`.
   */
  untilIncomplete: boolean;
  /** The games as the operator types them: slugs separated by commas, or `""` for every game. */
  games: string;
  body: string;
}

export const EMPTY_DRAFT: NewsDraft = {
  title: "",
  summary: "",
  kind: "news",
  pinned: false,
  until: "",
  untilIncomplete: false,
  games: "",
  body: "",
};

/** The draft that edits `post`. */
export function draftFromPost(post: NewsPost): NewsDraft {
  return {
    title: post.title,
    summary: post.summary,
    kind: post.kind,
    pinned: post.pinned,
    until: post.until ? toLocalInput(post.until) : "",
    untilIncomplete: false,
    games: post.games?.join(", ") ?? "",
    body: post.body,
  };
}

/** Whether `post` has left the feed at `now` (ms): its `until` has passed. */
export function isExpired(post: NewsPost, now: number): boolean {
  return post.until !== undefined && Date.parse(post.until) <= now;
}

/** The posts as the feed orders them: pinned first, then the newest. */
export function orderPosts(posts: readonly NewsPost[]): NewsPost[] {
  return [...posts].sort(
    (a, b) =>
      Number(b.pinned) - Number(a.pinned) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt),
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

/** An ISO time as a `datetime-local` value in the browser's time zone, to the minute. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return (
    `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

/** The games a comma list names, trimmed, without empties or repeats. */
export function parseGames(text: string): string[] {
  return [
    ...new Set(
      text
        .split(",")
        .map((s) => s.trim())
        .filter((s) => s !== ""),
    ),
  ];
}

/** `text` with `slug` added to its games, or taken out when it is there. */
export function toggleGame(text: string, slug: string): string {
  return [...toggled(new Set(parseGames(text)), slug)].join(", ");
}

const tooLong = (what: string, length: number, max: number) =>
  `The ${what} is ${length.toLocaleString()} characters long. The limit is ${max.toLocaleString()}.`;

/** Why an end time can't be saved: typed in part. */
export const END_INCOMPLETE =
  "The end time is incomplete. Finish the date and time or clear the field.";
/** Why an end time can't be saved: the post would be out of the feed as soon as it is saved. */
export const END_PASSED =
  "The end time has passed, so the post would leave the feed at once. Pick a later time or clear the field.";

/**
 * What is wrong with the draft's end time at `now` (ms), if anything. An edit that keeps
 * `original`'s end time is fine even when that time has passed: the post is already expired, and
 * the operator may still fix its text.
 */
export function endTimeIssue(
  draft: Pick<NewsDraft, "until" | "untilIncomplete">,
  original: NewsPost | undefined,
  now: number,
): string | undefined {
  if (draft.untilIncomplete) return END_INCOMPLETE;
  if (draft.until === "" || keptUntil(draft, original) !== undefined) return undefined;
  const ms = new Date(draft.until).getTime();
  if (Number.isNaN(ms)) return "The end time is not a date and time.";
  return ms <= now ? END_PASSED : undefined;
}

/**
 * `original`'s exact end time when the draft's end time is still that one, or `undefined` when
 * there is no original end time or the operator changed it.
 */
function keptUntil(draft: Pick<NewsDraft, "until">, original: NewsPost | undefined) {
  return original?.until !== undefined && toLocalInput(original.until) === draft.until
    ? original.until
    : undefined;
}

export type DraftReading =
  { ok: true; params: AdminNewsPostParams } | { ok: false; issues: string[] };

/**
 * The params of `admin.news.post` for `draft`, or the sentences that say what to fix first. The
 * checks are the server's bounds, so a draft that passes is refused only for what the server alone
 * knows, such as an image its media store doesn't hold.
 *
 * `until` is stored in UTC. A `datetime-local` value holds minutes only, so an edit whose end time
 * the operator left alone keeps `original`'s exact time rather than losing its seconds. A new or
 * changed end time at or before `now` (ms) is refused ({@link endTimeIssue}).
 */
export function readDraft(
  draft: NewsDraft,
  original?: NewsPost,
  now: number = Date.now(),
): DraftReading {
  const issues: string[] = [];
  const title = draft.title.trim();
  const summary = draft.summary.trim();
  if (title === "") issues.push("Write a title.");
  if (title.length > MAX_NEWS_TITLE) issues.push(tooLong("title", title.length, MAX_NEWS_TITLE));
  if (summary === "") issues.push("Write a summary.");
  if (summary.length > MAX_NEWS_SUMMARY) {
    issues.push(tooLong("summary", summary.length, MAX_NEWS_SUMMARY));
  }
  if (draft.body.length > MAX_NEWS_BODY) {
    issues.push(tooLong("body", draft.body.length, MAX_NEWS_BODY));
  }

  let until: string | undefined;
  const endIssue = endTimeIssue(draft, original, now);
  if (endIssue !== undefined) issues.push(endIssue);
  else if (draft.until !== "") {
    until = keptUntil(draft, original) ?? new Date(draft.until).toISOString();
  }

  const games = parseGames(draft.games);
  const bad = games.filter((g) => !gameSlugSchema.safeParse(g).success);
  if (bad.length > 0) {
    issues.push(
      `${bad.map((g) => `"${g}"`).join(", ")} ${bad.length === 1 ? "is not a game slug" : "are not game slugs"}. ` +
        "A slug holds lowercase letters, digits, dots, underscores, slashes and hyphens. " +
        `A slug starts with a letter or a digit and is at most ${String(MAX_GAME_SLUG_LEN)} characters long.`,
    );
  }
  if (games.length > MAX_RULE_GAMES) {
    issues.push(`A post names at most ${String(MAX_RULE_GAMES)} games.`);
  }
  if (issues.length > 0) return { ok: false, issues };

  const params: AdminNewsPostParams = {
    title,
    summary,
    kind: draft.kind,
    pinned: draft.pinned,
    body: draft.body,
    ...(until !== undefined ? { until } : {}),
    ...(games.length > 0 ? { games } : {}),
  };
  // The wire schema has the last word, so a bound this file has not heard of still stops here.
  const parsed = adminNewsPostParamsSchema.safeParse(params);
  if (!parsed.success) {
    return { ok: false, issues: [parsed.error.issues[0]?.message ?? "The post is not valid."] };
  }
  return { ok: true, params: parsed.data };
}

/**
 * An alt text as an image line can hold it: without `]` or a line break. A run of them and the
 * spaces around it become one space. An empty result is no alt text at all.
 */
export function cleanAlt(alt: string): string {
  return alt.replace(/\s*[\]\r\n][\s\]]*/g, " ").trim();
}

/** The image line the editor inserts, with the alt text cleaned ({@link cleanAlt}). */
export function imageLine(alt: string, hash: string): string {
  return `![${cleanAlt(alt)}](media:${hash})`;
}

/**
 * `text` with `line` on a line of its own at offset `at`, which the parser needs for an image. The
 * cursor lands at the end of the inserted line.
 */
export function insertLine(
  text: string,
  at: number,
  line: string,
): { text: string; cursor: number } {
  const pos = Math.max(0, Math.min(at, text.length));
  const before = text.slice(0, pos);
  const after = text.slice(pos);
  const lead = before === "" || before.endsWith("\n") ? "" : "\n";
  const trail = after === "" || after.startsWith("\n") ? "" : "\n";
  const head = `${before}${lead}${line}`;
  return { text: `${head}${trail}${after}`, cursor: head.length };
}

/**
 * What to tell the operator about `body` before publishing: what the Markdown subset drops, by
 * line, and a body that shows more images than a post may. `blocks` is `parseNews(body)`, which the
 * editor already holds for the preview. Images count without repeats, as the server counts them.
 */
export function bodyWarnings(body: string, blocks: readonly NewsBlock[]): string[] {
  const warnings = newsProblems(body);
  const images = new Set(blocks.flatMap((b) => (b.type === "image" ? [b.hash] : []))).size;
  if (images > MAX_NEWS_IMAGES) {
    warnings.push(
      `The body shows ${String(images)} images and a post shows at most ${String(MAX_NEWS_IMAGES)}. The server will refuse it.`,
    );
  }
  return warnings;
}

/**
 * Whether `post` as stored already holds the content of `params`. A publish retried after a lost
 * reply answers the post the first attempt stored, which may predate an edit made since.
 */
export function holdsContent(post: NewsPost, params: AdminNewsPostParams): boolean {
  return (
    post.title === params.title &&
    post.summary === params.summary &&
    post.body === params.body &&
    post.kind === params.kind &&
    post.pinned === params.pinned &&
    (post.until === undefined
      ? params.until === undefined
      : params.until !== undefined && Date.parse(post.until) === Date.parse(params.until)) &&
    (post.games ?? []).join(",") === (params.games ?? []).join(",")
  );
}

/**
 * Where the preview finds an image: the media route on the server, as its feed and home page show
 * it. A server without media serves no image, so the preview shows each image's alt text.
 */
export function newsMediaUrl(
  origin: string,
  hasMedia: boolean,
): (hash: string) => string | undefined {
  return (hash) => (hasMedia ? mediaUrl(origin, hash) : undefined);
}
