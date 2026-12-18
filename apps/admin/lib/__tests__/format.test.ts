import { describe, expect, it } from "vitest";
import { avatarEmoji, formatRunDuration, inline } from "../format";

describe("formatRunDuration", () => {
  const startedAt = "2026-11-08T10:00:01.000Z";

  it("reads the durable stamps", () => {
    expect(formatRunDuration({ startedAt, finishedAt: "2026-11-08T10:00:19.000Z" })).toBe("18s");
    expect(formatRunDuration({ startedAt, finishedAt: "2026-11-08T10:04:03.000Z" })).toBe("4m02s");
  });

  it("is nothing for a run that has not finished, or whose clock went backwards", () => {
    expect(formatRunDuration({ startedAt })).toBeUndefined();
    expect(
      formatRunDuration({ startedAt, finishedAt: "2026-11-08T09:00:00.000Z" }),
    ).toBeUndefined();
  });
});

describe("avatarEmoji", () => {
  it("takes the emoji out of an emoji avatar", () => {
    expect(avatarEmoji("emoji:🦊")).toBe("🦊");
  });

  it("draws nothing for an image avatar, an unknown scheme or no avatar", () => {
    expect(avatarEmoji("image:abc123@beacon.example")).toBe("");
    expect(avatarEmoji("🦊")).toBe("");
    expect(avatarEmoji("")).toBe("");
    expect(avatarEmoji(undefined)).toBe("");
  });
});

describe("inline", () => {
  it("shows a value as one line of text, cutting long JSON short", () => {
    expect(inline("<b>hi</b>")).toBe("<b>hi</b>");
    expect(inline(3)).toBe("3");
    expect(inline(false)).toBe("false");
    expect(inline(null)).toBeUndefined();
    expect(inline({ a: 1 })).toBe('{"a":1}');
    const long = inline({ text: "x".repeat(500) });
    expect(long?.length).toBe(160);
    expect(long?.endsWith("…")).toBe(true);
  });
});
