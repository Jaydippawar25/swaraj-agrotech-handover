"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadedMessage } from "@/lib/lists/pagination";

/**
 * A cursor-paged list (M6.1 B6, plan R6 "B6 UI spec").
 *
 * - The first page loads when `key` changes (a new filter, tab or search).
 * - `loadMore()` appends the next page. A failure keeps the rows already
 *   loaded and sets `moreError`, so the page can offer Retry.
 * - `reload()` fetches page 1 again with the same key — used after any action
 *   on a row, so the view is never patched on the loaded page only. The rows
 *   on screen stay until page 1 arrives (no skeleton flash).
 * - `announcement` is the polite "25 more loaded" text.
 */

export interface Page<T, X = undefined> {
  items: T[];
  nextCursor: string | null;
  /** Anything else the endpoint returns with a page (e.g. payout counts). */
  extra?: X;
}

export function useCursorList<T, X = undefined>(key: string | null, fetchPage: (cursor: string | null) => Promise<Page<T, X>>) {
  const [items, setItems] = useState<T[]>([]);
  const [extra, setExtra] = useState<X | undefined>(undefined);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [nonce, setNonce] = useState(0);
  // The latest request wins: a slow earlier page never overwrites a newer one.
  const runId = useRef(0);
  const fetchRef = useRef(fetchPage);
  // Declared before the load effect, so it runs first in the same commit.
  useEffect(() => {
    fetchRef.current = fetchPage;
  }, [fetchPage]);

  useEffect(() => {
    if (key === null) return;
    const id = ++runId.current;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setStatus((s) => (s === "ready" ? "ready" : "loading"));
      setError("");
      setMoreError("");
      try {
        const page = await fetchRef.current(null);
        if (cancelled || id !== runId.current) return;
        setItems(page.items);
        setExtra(page.extra);
        setNextCursor(page.nextCursor);
        setStatus("ready");
      } catch (err: unknown) {
        if (cancelled || id !== runId.current) return;
        setItems([]);
        setNextCursor(null);
        setError(err instanceof Error ? err.message : "Couldn't load the list.");
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [key, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    const id = runId.current;
    setLoadingMore(true);
    setMoreError("");
    try {
      const page = await fetchRef.current(nextCursor);
      if (id !== runId.current) return;
      setItems((prev) => [...prev, ...page.items]);
      setExtra(page.extra);
      setNextCursor(page.nextCursor);
      setAnnouncement(loadedMessage(page.items.length));
    } catch (err: unknown) {
      if (id !== runId.current) return;
      setMoreError(err instanceof Error ? err.message : "Couldn't load more.");
    } finally {
      if (id === runId.current) setLoadingMore(false);
    }
  }, [nextCursor, loadingMore]);

  return { items, extra, nextCursor, status, error, loadingMore, moreError, announcement, reload, loadMore };
}
