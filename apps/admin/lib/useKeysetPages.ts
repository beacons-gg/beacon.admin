"use client";

import type { Wallet } from "@beaconsgg/identity";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";

/** One page of a keyset-paged list, and the cursor of the next page when one follows. */
export interface KeysetPage<T> {
  items: T[];
  nextCursor?: string | undefined;
}

/**
 * Manual accumulate and keyset pagination over a signed list read, shared by the media browser and
 * the report queue. Deliberately not `useSWRInfinite`: a queue an operator works through must not
 * re-sign every page or reshuffle after each write, so a write updates the loaded rows in place with
 * `update` instead of reading the pages again. A caller that needs the server's word on the rows a
 * write touched reads just those and merges them with `update`, as the report queue does after a
 * resolve.
 *
 * `load` reads one page with the wallet it is handed. Its identity is the list's identity: a new
 * `load` (another server or filter) or another wallet account clears the rows and reads the first
 * page, and no `load` or no wallet clears them and reads nothing. The wallet is read through a ref,
 * so the context value's identity changing does not reload. A reply to a request a newer one
 * replaced is dropped, so a slow reply for the old filter never lands in the new list.
 */
export function useKeysetPages<T>(
  wallet: Wallet | undefined,
  load: ((wallet: Wallet, cursor: string | undefined) => Promise<KeysetPage<T>>) | undefined,
): {
  items: T[];
  loaded: boolean;
  loading: boolean;
  error: unknown;
  hasMore: boolean;
  loadMore: () => void;
  update: Dispatch<SetStateAction<T[]>>;
} {
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  const walletDid = wallet?.account.did;
  const [items, setItems] = useState<T[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const latest = useRef(0);

  const fetchPage = useCallback(
    async (cursor: string | undefined) => {
      const request = ++latest.current;
      const signer = walletRef.current;
      if (!load || !signer) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(undefined);
      try {
        const page = await load(signer, cursor);
        if (request !== latest.current) return;
        setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
        setLoaded(true);
      } catch (err) {
        if (request === latest.current) setError(err);
      } finally {
        if (request === latest.current) setLoading(false);
      }
    },
    // The wallet is read through its ref. Its account is the dependency, so a new account reloads.
    [load, walletDid],
  );

  // Clear and read the first page whenever the list changes.
  useEffect(() => {
    setItems([]);
    setNextCursor(undefined);
    setLoaded(false);
    void fetchPage(undefined);
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (nextCursor && !loading) void fetchPage(nextCursor);
  }, [fetchPage, nextCursor, loading]);

  return {
    items,
    loaded,
    loading,
    error,
    hasMore: nextCursor !== undefined,
    loadMore,
    update: setItems,
  };
}
