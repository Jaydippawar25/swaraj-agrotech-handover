"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { SEARCH_MIN_LENGTH } from "@/lib/lists/pagination";

/**
 * Debounces a value (M6.1 B6: the search fields wait 300 ms after the last
 * keystroke before asking the server).
 */
export function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export interface UserHit {
  uid: string;
  name: string | null;
  email: string | null;
  roles: string[];
  sponsorId: string | null;
  status: string | null;
  sponsorName: string | null;
}

/**
 * Server-side user search (`GET /api/admin/users/search`): never a filter on
 * the loaded page. Idle below 2 characters. `retry()` repeats the last search;
 * `refresh()` re-runs it after an action on a row.
 */
export function useUserSearch(query: string, opts: { role?: string; exclude?: string } = {}) {
  const { user } = useAuth();
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<{
    status: "idle" | "loading" | "ready" | "error";
    results: UserHit[];
    more: boolean;
    error: string;
    forQuery: string;
  }>({ status: "idle", results: [], more: false, error: "", forQuery: "" });

  const active = query.length >= SEARCH_MIN_LENGTH;
  const { role, exclude } = opts;

  useEffect(() => {
    if (!active || !user) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setState((s) => ({ ...s, status: "loading", error: "" }));
      try {
        const token = await user.getIdToken();
        const params = new URLSearchParams({ q: query });
        if (role) params.set("role", role);
        if (exclude) params.set("exclude", exclude);
        const res = await fetch(`/api/admin/users/search?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const body = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(body.error || "Couldn't search users.");
        setState({ status: "ready", results: (body.users ?? []) as UserHit[], more: body.more === true, error: "", forQuery: query });
      } catch (err: unknown) {
        if (cancelled) return;
        setState({ status: "error", results: [], more: false, error: err instanceof Error ? err.message : "Couldn't search users.", forQuery: query });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active, query, role, exclude, user, nonce]);

  const retry = useCallback(() => setNonce((n) => n + 1), []);
  return active ? { ...state, active, retry } : { status: "idle" as const, results: [], more: false, error: "", forQuery: "", active, retry };
}
