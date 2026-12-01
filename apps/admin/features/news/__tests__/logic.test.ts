import {
  MAX_GAME_SLUG_LEN,
  MAX_NEWS_IMAGES,
  MAX_NEWS_TITLE,
  MAX_RULE_GAMES,
  parseNews,
} from "@beaconsgg/protocol-types";
import { describe, expect, it } from "vitest";
import {
  bodyWarnings,
  cleanAlt,
  draftFromPost,
  EMPTY_DRAFT,
  END_INCOMPLETE,
  holdsContent,
  END_PASSED,
  endTimeIssue,
  imageLine,
  insertLine,
  isExpired,
  newsMediaUrl,
  orderPosts,
  parseGames,
  readDraft,
  toggleGame,
  toLocalInput,
} from "../logic";
import { newsPostFixture } from "./fixtures";

const HASH = "A".repeat(43);
const draft = { ...EMPTY_DRAFT, title: "Maintenance", summary: "Down for an hour." };
/** The warnings for `body`, from its blocks as the editor parses them. */
const warningsOf = (body: string) => bodyWarnings(body, parseNews(body));
const NOW = Date.parse("2026-12-01T12:00:00Z");

describe("orderPosts and isExpired", () => {
  it("puts pinned posts first and then the newest", () => {
    const old = newsPostFixture({
      id: "01JD0000000000000000000001",
      publishedAt: "2026-11-01T00:00:00Z",
    });
    const pinnedOld = newsPostFixture({
      id: "01JD0000000000000000000002",
      pinned: true,
      publishedAt: "2026-10-01T00:00:00Z",
    });
    const recent = newsPostFixture({
      id: "01JD0000000000000000000003",
      publishedAt: "2026-11-25T00:00:00Z",
    });
    expect(orderPosts([old, recent, pinnedOld]).map((p) => p.id)).toEqual([
      pinnedOld.id,
      recent.id,
      old.id,
    ]);
  });

  it("marks a post expired once its until has passed", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(isExpired(newsPostFixture(), now)).toBe(false);
    expect(isExpired(newsPostFixture({ until: "2026-12-02T00:00:00Z" }), now)).toBe(false);
    expect(isExpired(newsPostFixture({ until: "2026-12-01T00:00:00Z" }), now)).toBe(true);
  });
});

describe("readDraft", () => {
  it("builds the params, trimming the title and summary and leaving out empty fields", () => {
    expect(readDraft({ ...draft, title: "  Maintenance ", body: "Back soon." })).toEqual({
      ok: true,
      params: {
        title: "Maintenance",
        summary: "Down for an hour.",
        kind: "news",
        pinned: false,
        body: "Back soon.",
      },
    });
  });

  it("asks for a title and a summary", () => {
    expect(readDraft(EMPTY_DRAFT)).toEqual({
      ok: false,
      issues: ["Write a title.", "Write a summary."],
    });
  });

  it("enforces the server's bounds", () => {
    const reading = readDraft({ ...draft, title: "x".repeat(MAX_NEWS_TITLE + 1) });
    expect(reading).toEqual({
      ok: false,
      issues: [`The title is 121 characters long. The limit is ${String(MAX_NEWS_TITLE)}.`],
    });
  });

  it("stores until in UTC", () => {
    const local = "2026-12-24T18:30";
    const reading = readDraft({ ...draft, until: local }, undefined, NOW);
    expect(reading.ok && reading.params.until).toBe(new Date(local).toISOString());
  });

  it("refuses a new end time that has already passed", () => {
    const past = toLocalInput("2026-11-30T12:00:00Z");
    expect(readDraft({ ...draft, until: past }, undefined, NOW)).toEqual({
      ok: false,
      issues: [END_PASSED],
    });
    // Now itself has passed too: the post would leave the feed as it is saved.
    expect(
      endTimeIssue(
        { until: toLocalInput(new Date(NOW).toISOString()), untilIncomplete: false },
        undefined,
        NOW,
      ),
    ).toBe(END_PASSED);
  });

  it("refuses a changed end time that has passed, and keeps an expired post's own", () => {
    const expired = newsPostFixture({ until: "2026-11-15T00:00:00.000Z" });
    const kept = readDraft(draftFromPost(expired), expired, NOW);
    expect(kept.ok && kept.params.until).toBe(expired.until);
    const changed = { ...draftFromPost(expired), until: toLocalInput("2026-11-20T00:00:00Z") };
    expect(readDraft(changed, expired, NOW)).toEqual({ ok: false, issues: [END_PASSED] });
  });

  it("refuses an end time typed only in part rather than dropping it", () => {
    const post = newsPostFixture({ until: "2026-12-24T18:30:00.000Z" });
    const half = { ...draftFromPost(post), until: "", untilIncomplete: true };
    expect(readDraft(half, post, NOW)).toEqual({ ok: false, issues: [END_INCOMPLETE] });
  });

  it("keeps an unchanged until to the second on an edit", () => {
    const post = newsPostFixture({ until: "2026-12-24T18:30:45.000Z" });
    const reading = readDraft(draftFromPost(post), post);
    expect(reading.ok && reading.params.until).toBe(post.until);
  });

  it("validates the games and reads them without repeats", () => {
    const reading = readDraft({ ...draft, games: "scout, , acme-quest, scout" });
    expect(reading.ok && reading.params.games).toEqual(["scout", "acme-quest"]);

    const bad = readDraft({ ...draft, games: "scout, Bad Slug" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.issues[0]).toMatch(/^"Bad Slug" is not a game slug\./);
      expect(bad.issues[0]).toContain(`at most ${String(MAX_GAME_SLUG_LEN)} characters long`);
    }
    const long = readDraft({ ...draft, games: "a".repeat(MAX_GAME_SLUG_LEN + 1) });
    expect(long.ok).toBe(false);

    const many = Array.from({ length: MAX_RULE_GAMES + 1 }, (_, i) => `g${String(i)}`).join(",");
    const tooMany = readDraft({ ...draft, games: many });
    expect(tooMany.ok).toBe(false);
  });
});

describe("draftFromPost", () => {
  it("fills the editor from a post", () => {
    const post = newsPostFixture({ games: ["scout", "acme"], until: "2026-12-24T18:30:00.000Z" });
    expect(draftFromPost(post)).toEqual({
      title: post.title,
      summary: post.summary,
      kind: post.kind,
      pinned: false,
      until: toLocalInput(post.until ?? ""),
      untilIncomplete: false,
      games: "scout, acme",
      body: post.body,
    });
  });
});

describe("parseGames and toggleGame", () => {
  it("toggles a slug in and out of the list", () => {
    expect(parseGames(" a ,b,, a")).toEqual(["a", "b"]);
    expect(toggleGame("a, b", "c")).toBe("a, b, c");
    expect(toggleGame("a, b, c", "b")).toBe("a, c");
  });
});

describe("imageLine and insertLine", () => {
  it("cleans an alt text, which may leave nothing", () => {
    expect(cleanAlt("  a ]\n b ")).toBe("a b");
    expect(cleanAlt("]]")).toBe("");
    expect(cleanAlt(" \n ")).toBe("");
  });

  it("writes the image line, keeping the alt text to one line without a bracket", () => {
    expect(imageLine("A fox", HASH)).toBe(`![A fox](media:${HASH})`);
    expect(imageLine("a ] b\nc", HASH)).toBe(`![a b c](media:${HASH})`);
  });

  it("puts the line on its own line at the cursor", () => {
    const line = "![x](media:h)";
    expect(insertLine("", 0, line)).toEqual({ text: line, cursor: line.length });
    expect(insertLine("ab", 2, line)).toEqual({ text: `ab\n${line}`, cursor: 3 + line.length });
    expect(insertLine("ab\ncd", 3, line).text).toBe(`ab\n${line}\ncd`);
    expect(insertLine("abcd", 2, line).text).toBe(`ab\n${line}\ncd`);
  });
});

describe("bodyWarnings", () => {
  it("names what the subset drops, by line", () => {
    expect(warningsOf("Hi\n\n[x](javascript:alert(1))")).toEqual([
      "Line 3: a link must start with https:// or mailto:, so javascript:alert(1) shows as text.",
    ]);
    expect(warningsOf("Fine.")).toEqual([]);
  });

  it("warns when the body shows more images than a post may", () => {
    const hashes = Array.from({ length: MAX_NEWS_IMAGES + 1 }, (_, i) => `h${String(i)}`);
    const body = hashes.map((h) => `![x](media:${h})`).join("\n");
    expect(warningsOf(body)).toEqual([
      `The body shows ${String(MAX_NEWS_IMAGES + 1)} images and a post shows at most ${String(MAX_NEWS_IMAGES)}. The server will refuse it.`,
    ]);
  });
  it("counts an image shown twice once, as the server counts it", () => {
    const body = Array.from({ length: MAX_NEWS_IMAGES + 1 }, () => "![x](media:same)").join("\n");
    expect(warningsOf(body)).toEqual([]);
  });
});

describe("holdsContent", () => {
  it("tells whether a stored post already holds the params", () => {
    const post = newsPostFixture({ until: "2026-12-24T18:30:00.000Z", games: ["scout"] });
    const params = {
      title: post.title,
      summary: post.summary,
      body: post.body,
      kind: post.kind,
      pinned: post.pinned,
      until: "2026-12-24T18:30:00Z",
      games: ["scout"],
    };
    expect(holdsContent(post, params)).toBe(true);
    expect(holdsContent(post, { ...params, body: "Edited" })).toBe(false);
    expect(holdsContent(post, { ...params, games: undefined })).toBe(false);
  });
});

describe("newsMediaUrl", () => {
  it("points at the server's media route, or nowhere without media", () => {
    expect(newsMediaUrl("https://s.example", true)(HASH)).toBe(`https://s.example/media/${HASH}`);
    expect(newsMediaUrl("https://s.example", false)(HASH)).toBeUndefined();
  });
});
