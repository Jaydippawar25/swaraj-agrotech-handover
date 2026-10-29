"use client";

import React, { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { Toast } from "@/components/ui/Toast";
import { IntroDialog } from "@/components/intro/IntroDialog";
import { ImageField } from "@/components/uploads/ImageField";
import { VideoField } from "@/components/uploads/VideoField";
import {
  DEFAULT_INTRO_CONTENT,
  INTRO_LIMITS,
  INTRO_MESSAGES,
  charCount,
  validateIntroContent,
  type IntroDisplay,
  type IntroFieldErrors,
} from "@/lib/intro/content";

/**
 * M6.2 CR-3 — `/admin/settings/intro`, the superadmin intro editor (plan §2A,
 * Rev 6: one form, no slides; UX spec §2.6 where it still applies).
 *
 * Loads `GET /api/admin/intro`; until a load succeeds, Save stays disabled, so a
 * failed load can never be saved over real content (the I-12 rule). Fields:
 * Enabled; Title (/80); Text (/600, optional); Video (`VideoField`); Cover image
 * (optional, `ImageField kind="intro"`, shown once there is a video); Button
 * label (/24). Validation is the API's own (`validateIntroContent`): an empty
 * required field says so once it has been left, everything else at once. A
 * live preview uses the real dialog; Full view opens it as the modal (never
 * recording "seen"). Unsaved edits show a marker beside Save and a browser
 * prompt on reload or close.
 */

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
    buttonLabel: value.buttonLabel,
  };
}

/** What is saved — also what "unsaved" compares. A cover without a video is dropped. */
function payload(draft: Draft) {
  const url = draft.videoUrl.trim();
  return {
    enabled: draft.enabled,
    title: draft.title,
    body: draft.body,
    video: url ? { url, posterUrl: draft.posterUrl } : null,
    buttonLabel: draft.buttonLabel,
  };
}

function previewContent(draft: Draft): IntroDisplay {
  const url = draft.videoUrl.trim();
  const posterUrl = draft.posterUrl.trim();
  return {
    title: draft.title.trim(),
    body: draft.body.trim(),
    video: url ? (posterUrl ? { url, posterUrl } : { url }) : null,
    buttonLabel: draft.buttonLabel.trim(),
  };
}

const isEmptyMessage = (message: string) => message === INTRO_MESSAGES.titleEmpty || message === INTRO_MESSAGES.buttonLabelEmpty;

function Counter({ id, used, limit }: { id: string; used: number; limit: number }) {
  return (
    <span id={id} className={`text-meta tabular-nums ${used >= limit ? "text-danger" : "text-text-secondary"}`}>
      {used} / {limit}
    </span>
  );
}

export default function IntroEditorPage() {
  const { user } = useAuth();
  const id = useId();

  const [load, setLoad] = useState<LoadState>({ status: "loading" });
  const [draft, setDraft] = useState<Draft>(() => toDraft(null));
  const [saved, setSaved] = useState<string>(() => JSON.stringify(payload(toDraft(null))));
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [serverErrors, setServerErrors] = useState<IntroFieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [fullView, setFullView] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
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

  // The video field shows its own "web page" message; the other video errors are shown here.
  const videoError = (() => {
    const message = shown("video.url");
    return message === INTRO_MESSAGES.videoPage ? undefined : message;
  })();
  const posterError = shown("video.posterUrl");

  const canSave = load.status === "ready" && dirty && validation.ok && !saving && !videoBusy && !posterBusy;

  const save = async () => {
    if (!user || !canSave) return;
    setSaving(true);
    setSaveError("");
    try {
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

  const saveButton = (
    <Button onClick={save} loading={saving} disabled={!canSave} className="min-h-11">
      {saving ? "Saving…" : "Save intro"}
    </Button>
  );
  const unsavedMarker = dirty ? (
    <span className="inline-flex items-center gap-1.5 text-meta text-text-secondary">
      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-warning" />
      Unsaved changes
    </span>
  ) : null;

  const formDisabled = load.status !== "ready" || saving;
  const titleError = shown("title");
  const bodyError = shown("body");
  const buttonLabelError = shown("buttonLabel");
  const preview = previewContent(draft);

  const describedBy = (...ids: Array<string | false | undefined>) => ids.filter(Boolean).join(" ");

  return (
    <div className="w-full">
      <PageHeader
        title="Intro for new members"
        description="A short welcome video shown once to each member when they first sign in."
        action={
          <div className="flex items-center gap-3 justify-end">
            {unsavedMarker}
            {saveButton}
          </div>
        }
      />

      {load.status === "loading" && (
        <div aria-busy="true" className="flex flex-col gap-4">
          <span className="sr-only">Loading the intro settings</span>
          <Skeleton className="h-96 rounded-xl" />
        </div>
      )}

      {load.status === "error" && (
        <ErrorState title="Couldn't load the intro settings" message={load.message} onRetry={() => setAttempt((n) => n + 1)} />
      )}

      {load.status === "ready" && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,32rem)] gap-6 items-start">
          <div className="flex flex-col gap-6 min-w-0">
            <Card>
              <div className="flex flex-col gap-5">
                <div className="flex flex-col gap-1">
                  <label htmlFor={`${id}-enabled`} className="inline-flex items-center gap-2 min-h-11 cursor-pointer text-label font-medium text-text">
                    <input
                      id={`${id}-enabled`}
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) => edit({ enabled: e.target.checked }, ["enabled"])}
                      disabled={formDisabled}
                      aria-describedby={`${id}-enabled-help`}
                      className="w-4 h-4 rounded border-border text-primary cursor-pointer"
                    />
                    Show the intro to members
                  </label>
                  <p id={`${id}-enabled-help`} className="m-0 text-meta text-text-secondary">
                    Shown once to each member the next time they sign in. Members who have already seen the intro won&apos;t see it again after you edit it.
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor={`${id}-title`} className="text-label font-medium text-text">
                      Title
                    </label>
                    <Counter id={`${id}-title-count`} used={charCount(draft.title.trim())} limit={INTRO_LIMITS.title} />
                  </div>
                  <Input
                    id={`${id}-title`}
                    value={draft.title}
                    onChange={(e) => edit({ title: e.target.value }, ["title"])}
                    onBlur={() => touch("title")}
                    disabled={formDisabled}
                    error={Boolean(titleError)}
                    aria-describedby={describedBy(`${id}-title-count`, titleError && `${id}-title-error`)}
                  />
                  {titleError && (
                    <span id={`${id}-title-error`} role="alert" className="text-meta text-danger">
                      {titleError}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor={`${id}-body`} className="text-label font-medium text-text">
                      Text (optional)
                    </label>
                    <Counter id={`${id}-body-count`} used={charCount(draft.body.trim())} limit={INTRO_LIMITS.body} />
                  </div>
                  <Textarea
                    id={`${id}-body`}
                    value={draft.body}
                    onChange={(e) => edit({ body: e.target.value }, ["body"])}
                    disabled={formDisabled}
                    aria-invalid={bodyError ? true : undefined}
                    aria-describedby={describedBy(`${id}-body-count`, bodyError && `${id}-body-error`)}
                    rows={5}
                  />
                  {bodyError && (
                    <span id={`${id}-body-error`} role="alert" className="text-meta text-danger">
                      {bodyError}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1.5">
                  <VideoField
                    value={draft.videoUrl}
                    onChange={(url) => edit({ videoUrl: url }, ["video.url", "video"])}
                    disabled={formDisabled}
                    onBusyChange={setVideoBusy}
                  />
                  {videoError && (
                    <span role="alert" className="text-meta text-danger">
                      {videoError}
                    </span>
                  )}
                </div>

                {draft.videoUrl.trim() && (
                  <div className="flex flex-col gap-1.5">
                    <ImageField
                      kind="intro"
                      label="Cover image (optional)"
                      value={draft.posterUrl}
                      onChange={(url) => edit({ posterUrl: url }, ["video.posterUrl"])}
                      disabled={formDisabled}
                      onBusyChange={setPosterBusy}
                    />
                    {posterError && (
                      <span role="alert" className="text-meta text-danger">
                        {posterError}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <label htmlFor={`${id}-label`} className="text-label font-medium text-text">
                      Button label
                    </label>
                    <Counter id={`${id}-label-count`} used={charCount(draft.buttonLabel.trim())} limit={INTRO_LIMITS.buttonLabel} />
                  </div>
                  <Input
                    id={`${id}-label`}
                    value={draft.buttonLabel}
                    onChange={(e) => edit({ buttonLabel: e.target.value }, ["buttonLabel"])}
                    onBlur={() => touch("buttonLabel")}
                    disabled={formDisabled}
                    error={Boolean(buttonLabelError)}
                    aria-describedby={describedBy(`${id}-label-count`, buttonLabelError && `${id}-label-error`)}
                  />
                  {buttonLabelError && (
                    <span id={`${id}-label-error`} role="alert" className="text-meta text-danger">
                      {buttonLabelError}
                    </span>
                  )}
                </div>
              </div>
            </Card>

            {saveError && (
              <p role="alert" className="m-0 text-body text-danger p-3 rounded-sm bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]">
                {saveError}
              </p>
            )}
            <div className="flex items-center gap-3 justify-end">
              {unsavedMarker}
              {saveButton}
            </div>
          </div>

          <section aria-labelledby={`${id}-preview`} className="flex flex-col gap-3 lg:sticky lg:top-24 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h2 id={`${id}-preview`} className="m-0 text-title text-text">
                Preview
              </h2>
              <Button variant="outline" onClick={() => setFullView(true)} className="min-h-11">
                Full view
              </Button>
            </div>
            <IntroDialog mode="preview" content={preview} />
          </section>
        </div>
      )}

      {fullView && <IntroDialog mode="modal" content={preview} onDone={closeFullView} />}

      <Toast isOpen={!!toast} title={toast ?? ""} onClose={closeToast} />
    </div>
  );
}
