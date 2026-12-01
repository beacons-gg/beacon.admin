"use client";

import type { Wallet } from "@beaconsgg/identity";
import type { NewsPost } from "@beaconsgg/protocol-types";
import useSWR from "swr";
import { newsFetch } from "./api";

/** The news list's cache key, keyed `[resource, origin, account]` like every other read. */
export const newsKey = (origin: string, did: string) => ["admin.news", origin, did];

/**
 * SWR over the signed `admin.news.fetch` read. No poll and no refetch on focus: the posts change
 * only when an operator writes one, and each write here refreshes the list itself.
 */
export function useNews(origin: string, wallet: Wallet) {
  return useSWR<NewsPost[]>(newsKey(origin, wallet.account.did), () => newsFetch(origin, wallet), {
    revalidateOnFocus: false,
  });
}
