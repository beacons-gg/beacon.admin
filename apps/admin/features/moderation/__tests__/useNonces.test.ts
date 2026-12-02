import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useNonces } from "../useNonces";
import { PLAYER } from "./fixtures";

describe("useNonces", () => {
  it("keeps one nonce per resolve until it settles, and gives other params their own", () => {
    const { result } = renderHook(() => useNonces());
    const dismiss = { target: { type: "player", did: PLAYER }, outcome: "dismissed" } as const;
    const first = result.current.nonceFor(dismiss);
    expect(result.current.nonceFor({ ...dismiss })).toBe(first);
    expect(result.current.nonceFor({ ...dismiss, note: "spam" })).not.toBe(first);

    result.current.settled(dismiss);
    expect(result.current.nonceFor(dismiss)).not.toBe(first);
  });
});
