import type { NewsPost } from "@beaconsgg/protocol-types";

/**
 * A stored post for the news suites, with every field the server sends. Not collected by vitest,
 * which globs `*.test.ts`.
 */
export const newsPostFixture = (over: Partial<NewsPost> = {}): NewsPost => ({
  id: "01JD0000000000000000000001",
  title: "Event weekend",
  summary: "Double drops all weekend.",
  body: "## Saturday\n\nCome along.",
  kind: "event",
  pinned: false,
  publishedAt: "2026-11-20T10:00:00.000Z",
  updatedAt: "2026-11-20T10:00:00.000Z",
  ...over,
});
