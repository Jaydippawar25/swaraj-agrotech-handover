"use client";

import React, { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { canOpenIntro, type IntroDisplay } from "@/lib/intro/content";
import { IntroDialog } from "./IntroDialog";

/**
 * M6.2 CR-3 — decides whether to show the intro, and records "seen" (UX spec
 * §2.5.1–§2.5.2).
 *
 * Mounted once inside the shell's signed-in, not-suspended branch
 * (`app/(workspace)/layout.tsx` passes it to `AppShell` as part of its
 * children), so it persists across navigation: one `GET /api/me/intro` per
 * page load. If that fails or times out (8 s), nothing appears and no error is
 * shown. When the server says `show`, it waits for a free moment
 * (`canOpenIntro`: not on /checkout, no other dialog open), then opens once.
 *
 * Skip, Escape and finishing close it at once and send one
 * `POST /api/me/intro-seen` in the background, retried once; closing never
 * waits for it. If the browser closes first, nothing was recorded, and the
 * intro shows again next time.
 */

const FETCH_TIMEOUT_MS = 8000;
const RETRY_DELAY_MS = 2000;
const OTHER_DIALOG = '[role="dialog"][aria-modal="true"]:not([data-intro-dialog])';

function subscribeDialogs(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

/** True while any other modal dialog (a `Modal`, the mobile "More" sheet) is open. */
function useOtherDialogOpen(): boolean {
  return useSyncExternalStore(subscribeDialogs, () => document.querySelector(OTHER_DIALOG) !== null, () => false);
}

export function IntroGate() {
  const { user } = useAuth();
  const pathname = usePathname() ?? "/";
  const dialogOpen = useOtherDialogOpen();

  const [content, setContent] = useState<IntroDisplay | null>(null);
  const [opened, setOpened] = useState(false);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/me/intro", { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal });
        if (!res.ok) return;
        const body = (await res.json()) as { show?: boolean; content?: IntroDisplay | null };
        if (body.show && body.content && typeof body.content.title === "string" && body.content.title.length > 0) {
          setContent(body.content);
        }
      } catch {
        // Silent by design: a failed check simply means no intro this time.
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [user]);

  const markSeen = useCallback(async () => {
    if (!user) return;
    const send = async () => {
      const token = await user.getIdToken();
      const res = await fetch("/api/me/intro-seen", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`intro-seen ${res.status}`);
    };
    try {
      await send();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      try {
        await send();
      } catch {
        // Not recorded: the intro will show once more on the next visit.
      }
    }
  }, [user]);

  const handleDone = useCallback(() => {
    setClosed(true);
    void markSeen();
  }, [markSeen]);

  // Opens at the first free moment, then stays open until closed.
  if (content && !opened && !closed && canOpenIntro({ pathname, dialogOpen })) setOpened(true);

  if (!content || !opened || closed) return null;
  return <IntroDialog mode="modal" content={content} onDone={handleDone} />;
}
