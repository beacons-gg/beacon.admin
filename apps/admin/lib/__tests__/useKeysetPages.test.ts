import { act, renderHook, waitFor } from "@testing-library/react";
import type { Wallet } from "@beaconsgg/identity";
import { describe, expect, it } from "vitest";
import { useKeysetPages, type KeysetPage } from "../useKeysetPages";

/*
 * The keyset pager the media browser and the report queue share: pages accumulate, a new list
 * starts again from its first page, and a reply a newer request replaced never lands.
 */

/** Stands in for an unlocked wallet: the pager hands it to `load` and reads its account. */
const WALLET = { account: { did: "did:key:z6MkOperator" } } as unknown as Wallet;
type Load<T> = (wallet: Wallet, cursor: string | undefined) => Promise<KeysetPage<T>>;

/** A page read the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("useKeysetPages", () => {
  it("loads the first page, appends the next and edits rows in place", async () => {
    const load: Load<number> = (_wallet, cursor) =>
      Promise.resolve(cursor ? { items: [3] } : { items: [1, 2], nextCursor: "p2" });
    const { result } = renderHook(() => useKeysetPages(WALLET, load));
    await waitFor(() => expect(result.current.items).toEqual([1, 2]));
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toEqual([1, 2, 3]));
    expect(result.current.hasMore).toBe(false);

    act(() => result.current.update((rows) => rows.filter((n) => n !== 2)));
    expect(result.current.items).toEqual([1, 3]);
  });

  it("drops a reply that a newer list replaced", async () => {
    const slow = deferred<KeysetPage<string>>();
    const fast = deferred<KeysetPage<string>>();
    const loadOld = () => slow.promise;
    const loadNew = () => fast.promise;
    const { result, rerender } = renderHook(({ load }) => useKeysetPages(WALLET, load), {
      initialProps: { load: loadOld as Load<string> },
    });
    rerender({ load: loadNew });

    await act(async () => fast.resolve({ items: ["new"] }));
    await act(async () => slow.resolve({ items: ["old"] }));
    expect(result.current.items).toEqual(["new"]);
    expect(result.current.loading).toBe(false);
  });

  it("reads nothing without a list or a wallet, and keeps a failed read's error", async () => {
    const failing: Load<number> = () => Promise.reject(new Error("down"));
    const { result, rerender } = renderHook(({ wallet, load }) => useKeysetPages(wallet, load), {
      initialProps: {
        wallet: WALLET as Wallet | undefined,
        load: undefined as Load<number> | undefined,
      },
    });
    expect(result.current.items).toEqual([]);
    expect(result.current.loaded).toBe(false);

    rerender({ wallet: undefined, load: failing });
    expect(result.current.error).toBeUndefined();

    rerender({ wallet: WALLET, load: failing });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error));
    expect(result.current.loading).toBe(false);
  });
});
