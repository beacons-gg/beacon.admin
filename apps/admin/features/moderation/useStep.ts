"use client";

import { useCallback, useState } from "react";
import { describeApiError } from "@/lib/api";

/**
 * One signed step at a time, with the server's refusal as a sentence: `busy` while a step runs, and
 * `error` from the last step that failed, cleared when the next one starts.
 */
export function useStep() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const step = useCallback(async (fn: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(describeApiError(err));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, step };
}
