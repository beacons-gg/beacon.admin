"use client";

import type { Wallet } from "@beaconsgg/identity";
import type { BlockEntry, DidKey } from "@beaconsgg/protocol-types";
import { useCallback } from "react";
import { useSWRConfig } from "swr";
import { blocklistAdd, blocklistFetch, blocklistKey } from "./api";

/**
 * Block an account from the report queue unless the blocklist already holds it; the function
 * answers true when it blocked the account. The server's `admin.blocklist.add` replaces an entry,
 * so an account already blocked keeps its reason, its source and its time.
 *
 * The list is read fresh into the cache the Blocked accounts card shows, so the check and the card
 * agree, and a new entry is added to that cache without a second read.
 */
export function useBlockOnce(origin: string, wallet: Wallet) {
  const { mutate } = useSWRConfig();
  return useCallback(
    async (did: DidKey, reason: string | undefined): Promise<boolean> => {
      const key = blocklistKey(origin, wallet.account.did);
      const entries = await mutate<BlockEntry[]>(key, blocklistFetch(origin, wallet), {
        revalidate: false,
      });
      // Two admins can both read the account as not blocked and both add it, and the later add
      // then replaces the earlier entry. Only the server can close that gap.
      if (entries?.some((e) => e.did === did)) return false;
      await blocklistAdd(origin, wallet, did, reason);
      const entry: BlockEntry = {
        did,
        ...(reason ? { reason } : {}),
        addedBy: wallet.account.did,
        addedAt: new Date().toISOString(),
      };
      await mutate<BlockEntry[]>(key, (prev) => [...(prev ?? []), entry], { revalidate: false });
      return true;
    },
    [origin, wallet, mutate],
  );
}
