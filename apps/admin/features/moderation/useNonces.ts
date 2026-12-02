"use client";

import { canonicalJson, type AdminReportsResolveParams } from "@beaconsgg/protocol-types";
import { useMemo, useRef } from "react";
import { ulid } from "ulid";

/**
 * One nonce per resolve, kept until that resolve succeeds, as the news editor keeps a draft's: the
 * same resolve sent again after a lost reply answers what the server already did. A resolve with
 * other params takes a new nonce.
 */
export function useNonces() {
  const nonces = useRef(new Map<string, string>());
  return useMemo(
    () => ({
      /** The nonce for `params`: the one an earlier attempt used, or a new one. */
      nonceFor(params: AdminReportsResolveParams): string {
        const key = canonicalJson(params);
        let nonce = nonces.current.get(key);
        if (nonce === undefined) {
          nonce = ulid();
          nonces.current.set(key, nonce);
        }
        return nonce;
      },
      /** Forget the nonce of a resolve that succeeded. */
      settled(params: AdminReportsResolveParams): void {
        nonces.current.delete(canonicalJson(params));
      },
    }),
    [],
  );
}
