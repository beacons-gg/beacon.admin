"use client";

import type { Wallet } from "@beaconsgg/identity";
import type { AdminReport } from "@beaconsgg/protocol-types";
import { useCallback } from "react";
import { useKeysetPages } from "@/lib/useKeysetPages";
import { fetchReports } from "./api";

/** Which reports the queue lists: the open ones, or the ones an admin resolved. */
export type ReportsView = "open" | "resolved";

const PAGE_SIZE = 50;

/**
 * One server's reports in pages, the latest filed first, over the shared keyset pager: the first
 * page loads whenever the server, the wallet or the view changes, and `loadMore` appends the next.
 * After a resolve the queue drops the reports it closed with `update`, so the operator keeps their
 * place. Then it reads the resolved target alone again and puts back any report still open there,
 * such as one refiled meanwhile (`afterResolve` in `logic.ts`).
 */
export function useReports(origin: string, wallet: Wallet, view: ReportsView) {
  const load = useCallback(
    async (signer: Wallet, cursor: string | undefined) => {
      const page = await fetchReports(origin, signer, {
        state: view,
        limit: PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      });
      return { items: page.reports, nextCursor: page.nextCursor };
    },
    [origin, view],
  );
  return useKeysetPages<AdminReport>(wallet, load);
}
