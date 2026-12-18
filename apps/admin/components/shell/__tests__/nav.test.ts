import { describe, expect, it } from "vitest";
import { activeHref, followsScope, isScreen, titleForPath } from "../nav";

describe("the console's screens", () => {
  it("lights a screen for its own path and those under it, and for no longer word", () => {
    expect(activeHref("/")).toBe("/");
    expect(activeHref("/places/x")).toBe("/places");
    expect(isScreen("/room")).toBe(true);
    expect(isScreen("/rooms")).toBe(false);
    expect(titleForPath("/room")).toBe("Room");
  });

  it("knows the screens that name their own server", () => {
    expect(followsScope("/room")).toBe(false);
    expect(followsScope("/moderation")).toBe(true);
  });
});
