"use client";

import type { Wallet } from "@beaconsgg/identity";
import type { AdminMediaListParams, MediaListItem } from "@beaconsgg/protocol-types";
import { useCallback, useMemo } from "react";
import { useKeysetPages } from "@/lib/useKeysetPages";
import { listMedia } from "./api";

/** The console-side filter shape (a subset of the wire params, sans paging). */
export interface MediaFilters {
  owner?: string;
  type?: string;
  reviewed?: "reviewed" | "unreviewed";
}

/**
 * The list ordering — derived from the wire `sort` so protocol-types stays the single source of truth
 * (`recent` = newest-first, `size` = largest-first).
 */
export type MediaSort = NonNullable<AdminMediaListParams["sort"]>;

const PAGE_SIZE = 30;

/**
 * The media browser's list over the shared keyset pager (`useKeysetPages`): page 1 loads, and the
 * list resets, whenever server, wallet or filters change; `loadMore` appends the next keyset page;
 * and `markReviewedLocally` / `removeLocally` mutate in place after a signed write, so the operator's
 * position in the queue is stable and no re-fetch fires.
 */
export function useMediaList(
  origin: string | undefined,
  wallet: Wallet | undefined,
  filters: MediaFilters,
  sort: MediaSort,
) {
  const { owner, type, reviewed } = filters; // primitive deps — no object-identity churn

  const load = useMemo(() => {
    if (!origin) return undefined;
    return (signer: Wallet, cursor: string | undefined) => {
      // A cursor is only valid for the sort that produced it; `sort` is a dependency, so any sort
      // change makes a new list that starts at page 1: no stale-sort cursor is ever reused.
      const params: AdminMediaListParams = {
        limit: PAGE_SIZE,
        sort,
        ...(cursor ? { cursor } : {}),
        ...(owner ? { owner } : {}),
        ...(type ? { type } : {}),
        ...(reviewed ? { reviewed } : {}),
      };
      return listMedia(origin, signer, params);
    };
  }, [origin, owner, type, reviewed, sort]);

  const {
    items,
    loading,
    error,
    hasMore,
    loadMore,
    update: setItems,
  } = useKeysetPages<MediaListItem>(wallet, load);

  /** After a review write: update the row in place, or drop it when it no longer matches the filter. */
  const markReviewedLocally = useCallback(
    (hash: string, reviewedAt: string | null, reviewedBy: string | null) => {
      setItems((prev) => {
        if (reviewed === "unreviewed" && reviewedAt !== null)
          return prev.filter((i) => i.hash !== hash);
        if (reviewed === "reviewed" && reviewedAt === null)
          return prev.filter((i) => i.hash !== hash);
        return prev.map((i) => (i.hash === hash ? { ...i, reviewedAt, reviewedBy } : i));
      });
    },
    [reviewed, setItems],
  );

  const removeLocally = useCallback(
    (hash: string) => {
      setItems((prev) => prev.filter((i) => i.hash !== hash));
    },
    [setItems],
  );

  return {
    items,
    loading,
    error,
    hasMore,
    loadMore,
    markReviewedLocally,
    removeLocally,
  };
}
