"use client";

import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { useFocusTrap } from "@/components/hooks/useFocusTrap";
import { sheetVariants } from "@/lib/motion";
import { shouldAutoplay, type IntroDisplay } from "@/lib/intro/content";

/**
 * M6.2 CR-3 — the intro (plan §2A, Rev 6: one screen with a video).
 *
 * `mode="modal"`: a full-screen sheet on phones and a centred dialog (max
 * 640px) from `sm`, over the scrim, with `role="dialog"`, a focus trap that
 * starts on the title, and the rest of the page inert. Skip, Escape and the
 * button call `onDone`; a backdrop click does nothing. `mode="preview"`: the
 * same card, inline, for the editor — no portal and no trap.
 *
 * The video: `autoplay muted playsinline controls preload="metadata"` with the
 * cover as `poster` and a "Tap for sound" button until it is unmuted. With
 * reduced motion or Data Saver it doesn't autoplay: the cover and "Play video"
 * show instead. It pauses when the dialog closes; if it fails to load, the
 * video area is hidden and the title, text and button remain.
 *
 * This component never calls an API: `IntroGate` records "seen"; the editor's
 * preview records nothing.
 */

export type IntroDoneReason = "skip" | "escape" | "finish";

export interface IntroDialogProps {
  content: IntroDisplay;
  mode: "modal" | "preview";
  onDone?: (reason: IntroDoneReason) => void;
}

const SM_QUERY = "(min-width: 640px)";

function subscribeSm(onChange: () => void) {
  const media = window.matchMedia(SM_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** True from the `sm` breakpoint up (the centred dialog); false on phones (the sheet). */
function useIsSmUp(): boolean {
  return useSyncExternalStore(subscribeSm, () => window.matchMedia(SM_QUERY).matches, () => true);
}

function readSaveData(): boolean {
  if (typeof navigator === "undefined") return false;
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

function IntroVideo({ url, posterUrl, autoplay }: { url: string; posterUrl?: string; autoplay: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(true);
  const [started, setStarted] = useState(autoplay);

  // Pause when the dialog closes (the video unmounts with it).
  useEffect(() => {
    const video = videoRef.current;
    return () => video?.pause();
  }, []);

  if (failed) return null;

  const playWithSound = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    setMuted(false);
    setStarted(true);
    void video.play().catch(() => undefined);
  };

  return (
    <div className="relative w-full overflow-hidden rounded-md bg-surface-muted">
      <video
        ref={videoRef}
        src={url}
        poster={posterUrl}
        autoPlay={autoplay}
        muted={muted}
        playsInline
        controls
        preload="metadata"
        onError={() => setFailed(true)}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        onPlay={() => setStarted(true)}
        className="block w-full max-h-[60vh] object-contain"
      />
      {!started && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Button variant="primary" onClick={playWithSound} className="min-h-11">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
            Play video
          </Button>
        </div>
      )}
      {started && muted && (
        <div className="absolute top-2 left-2">
          <Button variant="outline" size="sm" onClick={playWithSound} className="min-h-11 shadow-sm">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H2v6h4l5 4z" />
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
            </svg>
            Tap for sound
          </Button>
        </div>
      )}
    </div>
  );
}

export function IntroDialog({ content, mode, onDone }: IntroDialogProps) {
  const isModal = mode === "modal";
  const isSmUp = useIsSmUp();
  const reduceMotion = useReducedMotion();
  const [saveData] = useState(readSaveData);
  const baseId = useId();
  const overlayRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  const titleId = `${baseId}-title`;
  const bodyId = `${baseId}-body`;
  const done = useCallback((reason: IntroDoneReason) => onDone?.(reason), [onDone]);

  useFocusTrap({
    active: isModal,
    containerRef: panelRef,
    overlayRef,
    onEscape: () => done("escape"),
    initialFocusRef: titleRef,
  });

  const autoplay = shouldAutoplay({ reducedMotion: Boolean(reduceMotion), saveData });
  const sheet = isModal && !isSmUp;

  const skip = (
    <div className="flex justify-end">
      <Button variant="ghost" onClick={() => done("skip")} className="min-h-11">
        Skip
      </Button>
    </div>
  );

  const main = (
    <div className="flex flex-col gap-4 min-h-0">
      {content.video && (
        <IntroVideo key={content.video.url} url={content.video.url} posterUrl={content.video.posterUrl} autoplay={autoplay} />
      )}
      <h2 id={titleId} ref={titleRef} tabIndex={-1} className="m-0 font-display text-2xl font-semibold text-text focus:outline-none">
        {content.title}
      </h2>
      {content.body && (
        <p id={bodyId} className="m-0 text-body text-text-secondary whitespace-pre-line">
          {content.body}
        </p>
      )}
    </div>
  );

  const button = (
    <div className="flex justify-end">
      <Button variant="primary" onClick={() => done("finish")} className="min-h-11">
        {content.buttonLabel}
      </Button>
    </div>
  );

  if (!isModal) {
    return (
      <div className="w-full max-w-160 glass rounded-xl p-6 flex flex-col gap-4" aria-label="Intro preview">
        {skip}
        {main}
        {button}
      </div>
    );
  }

  const dialogProps = {
    role: "dialog" as const,
    "aria-modal": true,
    "aria-labelledby": titleId,
    "aria-describedby": content.body ? bodyId : undefined,
    "data-intro-dialog": "",
  };

  const panel = sheet ? (
    <motion.div
      ref={panelRef}
      {...dialogProps}
      variants={reduceMotion ? undefined : sheetVariants}
      initial={reduceMotion ? false : "hidden"}
      animate="visible"
      className="fixed inset-0 flex flex-col bg-surface pt-[env(safe-area-inset-top)] focus:outline-none"
    >
      <div className="flex-1 min-h-0 overflow-y-auto sw-scroll px-4 pt-2 pb-4 flex flex-col gap-4">
        {skip}
        {main}
      </div>
      <div className="border-t border-border bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{button}</div>
    </motion.div>
  ) : (
    <div
      ref={panelRef}
      {...dialogProps}
      className="w-full max-w-160 max-h-[calc(100vh-3rem)] overflow-y-auto sw-scroll glass rounded-xl p-6 flex flex-col gap-4 animate-[sw-dialog-in_220ms_cubic-bezier(0.2,0.6,0.2,1)] focus:outline-none"
    >
      {skip}
      {main}
      {button}
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={overlayRef}
      data-intro-dialog=""
      className="fixed inset-0 z-60 flex items-center justify-center sm:p-6 bg-scrim animate-[sw-fade-in_150ms_ease-out]"
    >
      {panel}
    </div>,
    document.body
  );
}
