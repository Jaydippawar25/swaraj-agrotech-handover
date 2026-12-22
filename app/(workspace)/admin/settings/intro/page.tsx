"use client";

import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { Toast } from "@/components/ui/Toast";
import { IntroDialog } from "@/components/intro/IntroDialog";
import { ImageField } from "@/components/uploads/ImageField";
import {
  DEFAULT_INTRO_CONTENT,
  INTRO_LIMITS,
  INTRO_MESSAGES,
  charCount,
  validateIntroContent,
  type IntroDisplay,
  type IntroFieldErrors,
} from "@/lib/intro/content";

type Draft = { enabled: boolean; title: string; body: string; videoUrl: string; posterUrl: string; buttonLabel: string };
type LoadState = { status: "loading" } | { status: "ready" } | { status: "error"; message: string };

function toDraft(content: Record<string, unknown> | null): Draft {
  const valid = content ? validateIntroContent(content) : null;
  const value = valid?.ok ? valid.value : DEFAULT_INTRO_CONTENT;
  return {
    enabled: value.enabled,
    title: value.title,
    body: value.body,
    videoUrl: value.video?.url ?? "",
    posterUrl: value.video?.posterUrl ?? "",
    buttonLabel: value.buttonLabel || "Get started",
  };
}

function payload(draft: Draft) {
  const url = draft.videoUrl.trim();
  return {
    enabled: draft.enabled,
    title: draft.title,
    body: draft.body,
    video: url ? { url, posterUrl: draft.posterUrl } : null,
    buttonLabel: draft.buttonLabel || "Get started",
  };
}

function previewContent(draft: Draft): IntroDisplay {
  const url = draft.videoUrl.trim();
  const posterUrl = draft.posterUrl.trim();
  return {
    title: draft.title.trim() || "Welcome to our platform!",
    body: draft.body.trim() || "Let's get started together...",
    video: url ? (posterUrl ? { url, posterUrl } : { url }) : null,
    buttonLabel: draft.buttonLabel.trim() || "Get started",
  };
}

const isEmptyMessage = (message: string) => message === INTRO_MESSAGES.titleEmpty || message === INTRO_MESSAGES.buttonLabelEmpty;

export default function IntroEditorPage() {
  const { user } = useAuth();
  const id = useId();

  const [load, setLoad] = useState<LoadState>({ status: "ready" });
  const [draft, setDraft] = useState<Draft>(() => toDraft(null));
  const [saved, setSaved] = useState<string>(() => JSON.stringify(payload(toDraft(null))));
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set(["title"]));
  const [serverErrors, setServerErrors] = useState<IntroFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [fullView, setFullView] = useState(false);
  const [posterBusy, setPosterBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLoad({ status: "loading" });
      try {
        const token = await user.getIdToken();
        const res = await fetch("/api/admin/intro", { headers: { Authorization: `Bearer ${token}` } });
        const body = (await res.json()) as { content?: Record<string, unknown> | null; error?: string };
        if (!res.ok) throw new Error(body.error || "The intro settings could not be read.");
        if (cancelled) return;
        const next = toDraft(body.content ?? null);
        setDraft(next);
        setSaved(JSON.stringify(payload(next)));
        setTouched(new Set());
        setServerErrors({});
        setLoad({ status: "ready" });
      } catch (err: unknown) {
        if (!cancelled) setLoad({ status: "error", message: err instanceof Error ? err.message : "The intro settings could not be read." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, attempt]);

  const dirty = load.status === "ready" && JSON.stringify(payload(draft)) !== saved;

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const validation = useMemo(() => validateIntroContent(payload(draft)), [draft]);
  const allErrors: IntroFieldErrors = validation.ok ? {} : validation.fieldErrors;

  const shown = (field: string): string | undefined => {
    if (serverErrors[field]) return serverErrors[field];
    const message = allErrors[field];
    if (!message) return undefined;
    return isEmptyMessage(message) && !touched.has(field) ? undefined : message;
  };

  const edit = (patch: Partial<Draft>, fields: string[]) => {
    setDraft((d) => ({ ...d, ...patch }));
    setServerErrors((errs) => {
      const next = { ...errs };
      for (const f of fields) delete next[f];
      return next;
    });
    setSaveError("");
  };
  const touch = (field: string) => setTouched((t) => new Set(t).add(field));

  const closeToast = useCallback(() => setToast(null), []);
  const closeFullView = useCallback(() => setFullView(false), []);

  const videoError = (() => {
    const message = shown("video.url");
    return message === INTRO_MESSAGES.videoPage ? undefined : message;
  })();
  const posterError = shown("video.posterUrl");

  const save = async () => {
    if (saving || posterBusy) return;
    setTouched(new Set(["title", "body", "buttonLabel"]));
    if (!validation.ok) {
      if (validation.fieldErrors.title) {
        setSaveError(validation.fieldErrors.title);
      }
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      if (!user) {
        setSaved(JSON.stringify(payload(draft)));
        setToast("Intro saved");
        return;
      }
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/intro", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload(draft)),
      });
      const body = (await res.json().catch(() => ({}))) as { fieldErrors?: IntroFieldErrors };
      if (res.status === 400 && body.fieldErrors && Object.keys(body.fieldErrors).length > 0) {
        setServerErrors(body.fieldErrors);
        setSaveError("Couldn't save the intro. Your changes are still here — try again.");
        return;
      }
      if (!res.ok) throw new Error(`save ${res.status}`);
      setSaved(JSON.stringify(payload(draft)));
      setServerErrors({});
      setToast("Intro saved");
    } catch {
      setSaveError("Couldn't save the intro. Your changes are still here — try again.");
    } finally {
      setSaving(false);
    }
  };

  const formDisabled = load.status !== "ready" || saving;
  const titleError = shown("title") || (draft.title.trim().length === 0 ? "Add a title." : undefined);
  const bodyError = shown("body");
  const preview = previewContent(draft);

  const unsavedMarker = dirty ? (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-100 px-2.5 py-1 rounded-full">
      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-600" />
      Unsaved changes
    </span>
  ) : null;

  return (
    <div className="sw-admin-intro-container flex flex-col gap-5">
      <AdminHeroBanner
        bgImage="/images/heroes/hero-intro.jpg"
        bgPosition="object-[right_55%]"
        bgFrameClass="w-[68%] sm:w-[58%] lg:w-[56%]"
        eyebrow="Member Welcome"
        title="Intro for new"
        accentWord="members"
        description="A short welcome video shown once to each member when they first sign in."
        actions={
          <>
            {unsavedMarker}
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#12682c] text-white text-xs font-bold shadow-lg shadow-emerald-950/20 hover:bg-[#0d5022] disabled:opacity-50 transition-all cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M19.414 4.586a2 2 0 00-1.414-.586H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-.586-1.414zM16 6v4H8V6h8zm-4 14a3 3 0 110-6 3 3 0 010 6z" />
              </svg>
              <span>{saving ? "Saving…" : "Save intro"}</span>
            </button>
          </>
        }
      />

      {load.status === "loading" && (
        <div aria-busy="true" className="flex flex-col gap-4">
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      )}

      {load.status === "error" && (
        <ErrorState
          title="Couldn't load the intro settings"
          message={load.message}
          onRetry={() => setAttempt((n) => n + 1)}
        />
      )}

      {load.status === "ready" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
          {/* ── LEFT COLUMN: FORM CARD ── */}
          <div className="sw-admin-intro-card flex flex-col gap-5">
            {/* Field 1: Checkbox */}
            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${id}-enabled`}
                className="inline-flex items-center gap-2.5 cursor-pointer text-sm font-bold text-text"
              >
                <input
                  id={`${id}-enabled`}
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => edit({ enabled: e.target.checked }, ["enabled"])}
                  disabled={formDisabled}
                  className="w-4 h-4 rounded border-border text-primary cursor-pointer accent-primary"
                />
                <span>Show the intro to members</span>
              </label>
              <p className="m-0 text-xs text-text-secondary leading-relaxed pl-6.5">
                Shown once to each member the next time they sign in. Members who have already seen the intro won&apos;t see it again after you edit it.
              </p>
            </div>

            {/* Field 2: Title */}
            <div>
              <div className="sw-admin-intro-field-label-row">
                <label htmlFor={`${id}-title`} className="sw-admin-intro-field-label">
                  {/* Green play icon */}
                  <svg className="sw-admin-intro-field-icon" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <span>Title</span>
                </label>
                <span className="text-xs text-text-muted">
                  {charCount(draft.title.trim())} / {INTRO_LIMITS.title}
                </span>
              </div>
              <input
                id={`${id}-title`}
                type="text"
                value={draft.title}
                onChange={(e) => edit({ title: e.target.value }, ["title"])}
                onBlur={() => touch("title")}
                disabled={formDisabled}
                placeholder="Enter title..."
                className={`sw-admin-intro-input ${titleError ? "sw-admin-intro-input-error" : ""}`}
              />
              {titleError && (
                <span className="text-xs text-danger mt-1.5 block font-medium">
                  {titleError}
                </span>
              )}
            </div>

            {/* Field 3: Text (optional) */}
            <div>
              <div className="sw-admin-intro-field-label-row">
                <label htmlFor={`${id}-body`} className="sw-admin-intro-field-label">
                  {/* Message bubble icon */}
                  <svg className="sw-admin-intro-field-icon" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
                  </svg>
                  <span>Text (optional)</span>
                </label>
                <span className="text-xs text-text-muted">
                  {charCount(draft.body.trim())} / {INTRO_LIMITS.body}
                </span>
              </div>
              <textarea
                id={`${id}-body`}
                value={draft.body}
                onChange={(e) => edit({ body: e.target.value }, ["body"])}
                disabled={formDisabled}
                placeholder="Enter welcome message..."
                rows={5}
                className="sw-admin-intro-textarea"
              />
              {bodyError && (
                <span className="text-xs text-danger mt-1.5 block font-medium">
                  {bodyError}
                </span>
              )}
            </div>

            {/* Field 4: Video (optional) */}
            <div>
              <div className="sw-admin-intro-field-label-row">
                <label htmlFor={`${id}-video`} className="sw-admin-intro-field-label">
                  {/* Video camera icon */}
                  <svg className="sw-admin-intro-field-icon" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z" />
                  </svg>
                  <span>Video (optional)</span>
                </label>
              </div>
              <input
                id={`${id}-video`}
                type="url"
                value={draft.videoUrl}
                onChange={(e) => edit({ videoUrl: e.target.value }, ["video.url", "video"])}
                disabled={formDisabled}
                placeholder="https://..."
                className="sw-admin-intro-input"
              />
              {videoError && (
                <span className="text-xs text-danger mt-1.5 block font-medium">
                  {videoError}
                </span>
              )}
            </div>

            {/* Cover image (optional) if video URL is present */}
            {draft.videoUrl.trim() && (
              <div>
                <ImageField
                  kind="intro"
                  label="Cover image (optional)"
                  value={draft.posterUrl}
                  onChange={(url) => edit({ posterUrl: url }, ["video.posterUrl"])}
                  disabled={formDisabled}
                  onBusyChange={setPosterBusy}
                />
                {posterError && (
                  <span className="text-xs text-danger mt-1.5 block font-medium">
                    {posterError}
                  </span>
                )}
              </div>
            )}

            {saveError && (
              <p role="alert" className="m-0 text-xs text-danger p-3 rounded-lg bg-red-50">
                {saveError}
              </p>
            )}
          </div>

          {/* ── RIGHT COLUMN: PREVIEW SECTION ── */}
          <div className="sw-admin-intro-preview-card">
            {/* Header with Title, green accent line, and Full view button */}
            <div className="sw-admin-intro-preview-header">
              <div>
                <h2 className="text-base font-bold text-text m-0">Preview</h2>
                <div className="sw-admin-intro-preview-line" />
              </div>
              <button
                type="button"
                onClick={() => setFullView(true)}
                className="sw-admin-intro-btn-fullview"
              >
                {/* Expand arrows icon */}
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
                </svg>
                <span>Full view</span>
              </button>
            </div>

            {/* Preview Frame matching reference image */}
            <div className="sw-admin-intro-preview-box">
              {/* Circular Play Button */}
              <button
                type="button"
                aria-label="Play intro"
                onClick={() => setFullView(true)}
                className="sw-admin-intro-play-circle"
              >
                <svg className="w-7 h-7 ml-1" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </button>

              {/* Title */}
              <h3 className="sw-admin-intro-preview-title">
                {draft.title.trim() || "Welcome to our platform!"}
              </h3>

              {/* Subtitle / Description */}
              <p className="sw-admin-intro-preview-desc">
                {draft.body.trim() || "Let's get started together..."}
              </p>

              {/* CTA Button */}
              <button
                type="button"
                onClick={() => setFullView(true)}
                className="sw-admin-intro-preview-cta"
              >
                <span>{draft.buttonLabel.trim() || "Get started"}</span>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full View Modal */}
      {fullView && <IntroDialog mode="modal" content={preview} onDone={closeFullView} />}

      <Toast isOpen={!!toast} title={toast ?? ""} onClose={closeToast} />
    </div>
  );
}
