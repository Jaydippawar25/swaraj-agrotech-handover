"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";

/**
 * One report section, one request (UX approval change 2, plan R2 Rev 5).
 *
 * Each section fetches on its own, so a slow or failed section never blocks
 * another. On a refetch the previous data stays (`refreshing: true`) until the
 * new response arrives — the section shows it at 50% opacity, never a skeleton
 * flash (UX §4.8). A failure is never turned into zeros (I-30).
 */

export type SectionStatus =
  | "idle" // not requested (e.g. a superadmin section on an admin's page)
  | "loading"
  | "ready"
  | "error" // 500 or a network failure: ErrorState with Retry
  | "capped" // 422 RANGE_TOO_LARGE
  | "rangeError" // 400 with a range code: the range bar says why
  | "forbidden"; // 403: the section is not shown at all

export interface SectionState<T> {
  status: SectionStatus;
  data: T | null;
  refreshing: boolean;
  error: string;
  code: string | null;
  needsIndex: boolean;
  retry: () => void;
}

interface Snapshot<T> {
  status: SectionStatus;
  data: T | null;
  refreshing: boolean;
  error: string;
  code: string | null;
  needsIndex: boolean;
}

const initial = <T,>(enabled: boolean): Snapshot<T> => ({
  status: enabled ? "loading" : "idle",
  data: null,
  refreshing: false,
  error: "",
  code: null,
  needsIndex: false,
});

/**
 * Fetches `/api/admin/reports?<query>` (or another report endpoint) and keeps
 * the section's state. `query` null disables the section.
 */
export function useReportSection<T>(endpoint: string, query: string | null): SectionState<T> {
  const { user } = useAuth();
  const [nonce, setNonce] = useState(0);
  const [snap, setSnap] = useState<Snapshot<T>>(() => initial<T>(query !== null));

  useEffect(() => {
    if (query === null || !user) return;
    let cancelled = false;
    const controller = new AbortController();

    // Deferred to a microtask so no state update is synchronous inside the
    // effect (the same pattern as the admin list pages).
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setSnap((prev) => ({
        ...prev,
        status: prev.data === null ? "loading" : "ready",
        refreshing: prev.data !== null,
      }));

      try {
        const token = await user.getIdToken();
        const res = await fetch(`${endpoint}?${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => ({}))) as { data?: T; error?: string; code?: string; needsIndex?: boolean };
        if (cancelled) return;

        if (res.ok && body.data !== undefined) {
          setSnap({ status: "ready", data: body.data, refreshing: false, error: "", code: null, needsIndex: false });
          return;
        }
        const status: SectionStatus =
          res.status === 422 ? "capped" : res.status === 400 ? "rangeError" : res.status === 403 ? "forbidden" : "error";
        setSnap((prev) => ({
          status,
          // A range error keeps the last good report on screen; anything else replaces it.
          data: status === "rangeError" ? prev.data : null,
          refreshing: false,
          error: body.error || `The report could not be loaded (HTTP ${res.status}).`,
          code: body.code ?? null,
          needsIndex: body.needsIndex === true,
        }));
      } catch (err: unknown) {
        if (cancelled || (err instanceof DOMException && err.name === "AbortError")) return;
        setSnap({
          status: "error",
          data: null,
          refreshing: false,
          error: err instanceof Error ? err.message : "The report could not be loaded.",
          code: null,
          needsIndex: false,
        });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [endpoint, query, user, nonce]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  const disabled = query === null;
  return disabled ? { ...initial<T>(false), retry } : { ...snap, retry };
}
