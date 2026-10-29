"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { ref as storageRef, uploadBytesResumable, type UploadTask } from "firebase/storage";
import { storage } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { imageUploadEnabled } from "@/lib/uploads/flags";
import { checkVideoFile, introVideoPath } from "@/lib/uploads/video-client";
import { isVideoPageLink, INTRO_MESSAGES } from "@/lib/intro/content";

/**
 * M6.2 C6b — the intro's video field (plan §2A).
 *
 * Switch off (v0.4.1): paste a direct video link (MP4 or WebM, https), with a
 * preview player 400 ms after typing stops (at once on paste or blur), the
 * "web page, not a video file" message for YouTube/Vimeo links, a
 * non-blocking "couldn't play" warning, and Remove.
 * Switch on: "Upload a video" → a resumable upload straight to Storage
 * (`intros/videos/{uuid}.{ext}`, the client SDK from `lib/firebase.ts`) with
 * progress and Cancel → `POST /api/admin/intro/video` checks its bytes → a
 * preview player with Replace and Remove; pasting a link stays available.
 *
 * The form's value changes only when a link is edited or an upload is
 * registered. Copy is the plan §2A table's.
 */

const PREVIEW_DEBOUNCE_MS = 400;

type Upload =
  | { status: "idle" }
  | { status: "uploading"; progress: number }
  | { status: "checking" }
  | { status: "error"; message: string; retry: boolean; switchToUrl: boolean };

const MESSAGES = {
  tooBig: "This video is over 50 MB. Export a shorter or smaller version.",
  wrongType: "Use an MP4 or WebM video.",
  refused: "This file isn't a usable video. Try a different one.",
  failed: "Upload failed. Check your connection and try again.",
  notEnabled: "Video upload isn't available yet. Paste a video link instead.",
  session: "Your session has ended. Sign in again to upload a video.",
} as const;

export interface VideoFieldProps {
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

const FRAME = "w-full max-w-sm rounded-md overflow-hidden bg-surface-muted border border-border";

export function VideoField({ value, onChange, disabled = false, onBusyChange }: VideoFieldProps) {
  const { user } = useAuth();
  const uploadsEnabled = imageUploadEnabled();
  const id = useId();
  const helperId = `${id}-helper`;
  const disclosureId = `${id}-disclosure`;

  const [previewSrc, setPreviewSrc] = useState(value.trim());
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [urlOpen, setUrlOpen] = useState(false);
  const [upload, setUpload] = useState<Upload>({ status: "idle" });
  const [announcement, setAnnouncement] = useState("");

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pastedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const taskRef = useRef<UploadTask | null>(null);
  const lastFileRef = useRef<File | null>(null);
  const runRef = useRef(0);

  const busy = upload.status === "uploading" || upload.status === "checking";
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  const clearDebounce = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
  }, []);
  useEffect(
    () => () => {
      clearDebounce();
      runRef.current += 1;
      taskRef.current?.cancel();
    },
    [clearDebounce]
  );

  const commitPreview = (next: string) => {
    clearDebounce();
    setPreviewSrc(next.trim());
  };

  const forcedUrlView = upload.status === "error" && upload.switchToUrl;
  const urlViewOpen = !uploadsEnabled || urlOpen || forcedUrlView;
  useEffect(() => {
    if (forcedUrlView) urlInputRef.current?.focus();
  }, [forcedUrlView]);

  const handleUrlChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    onChange(next);
    if (pastedRef.current) {
      pastedRef.current = false;
      commitPreview(next);
      return;
    }
    clearDebounce();
    debounceRef.current = setTimeout(() => setPreviewSrc(next.trim()), PREVIEW_DEBOUNCE_MS);
  };

  const remove = () => {
    onChange("");
    commitPreview("");
    setFailedSrc(null);
    setUpload({ status: "idle" });
    setAnnouncement("");
  };

  const start = async (file: File) => {
    const run = ++runRef.current;
    lastFileRef.current = file;
    setAnnouncement("");
    const checked = checkVideoFile(file);
    if (!checked.ok) {
      setUpload({ status: "error", message: checked.reason === "too_large" ? MESSAGES.tooBig : MESSAGES.wrongType, retry: false, switchToUrl: false });
      return;
    }
    if (!storage || !user) {
      setUpload({ status: "error", message: user ? MESSAGES.failed : MESSAGES.session, retry: Boolean(user), switchToUrl: false });
      return;
    }

    const path = introVideoPath(crypto.randomUUID(), checked.type);
    setUpload({ status: "uploading", progress: 0 });
    const task = uploadBytesResumable(storageRef(storage, path), file, { contentType: checked.type });
    taskRef.current = task;
    try {
      await new Promise<void>((resolve, reject) => {
        task.on(
          "state_changed",
          (snap) => {
            if (runRef.current !== run || snap.totalBytes <= 0) return;
            setUpload({ status: "uploading", progress: Math.min(100, Math.floor((snap.bytesTransferred / snap.totalBytes) * 100)) });
          },
          reject,
          () => resolve()
        );
      });
    } catch (error: unknown) {
      if (runRef.current !== run) return;
      taskRef.current = null;
      const code = (error as { code?: string } | null)?.code;
      if (code === "storage/canceled") return;
      setUpload({
        status: "error",
        message: code === "storage/unauthorized" || code === "storage/unauthenticated" ? MESSAGES.session : MESSAGES.failed,
        retry: code !== "storage/unauthorized" && code !== "storage/unauthenticated",
        switchToUrl: false,
      });
      return;
    }
    if (runRef.current !== run) return;
    taskRef.current = null;
    setUpload({ status: "checking" });

    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/intro/video", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ path }),
      });
      const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string; code?: string };
      if (runRef.current !== run) return;
      if (res.ok && typeof body.url === "string") {
        onChange(body.url);
        commitPreview(body.url);
        setFailedSrc(null);
        setUpload({ status: "idle" });
        setAnnouncement("Video uploaded.");
        return;
      }
      const code = body.error ?? body.code;
      if (code === "upload_not_enabled") {
        setUpload({ status: "error", message: MESSAGES.notEnabled, retry: false, switchToUrl: true });
      } else if (res.status === 401 || res.status === 403) {
        setUpload({ status: "error", message: MESSAGES.session, retry: false, switchToUrl: false });
      } else if (res.status === 400 || res.status === 413) {
        setUpload({ status: "error", message: MESSAGES.refused, retry: false, switchToUrl: false });
      } else {
        setUpload({ status: "error", message: MESSAGES.failed, retry: true, switchToUrl: false });
      }
    } catch {
      if (runRef.current === run) setUpload({ status: "error", message: MESSAGES.failed, retry: true, switchToUrl: false });
    }
  };

  const cancel = () => {
    runRef.current += 1;
    taskRef.current?.cancel();
    taskRef.current = null;
    setUpload({ status: "idle" });
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void start(file);
  };

  const hasValue = value.trim().length > 0;
  const pageLink = hasValue && isVideoPageLink(value.trim());
  const loadFailed = previewSrc.length > 0 && failedSrc === previewSrc;
  const progress = upload.status === "uploading" ? upload.progress : 0;
  const quarter = Math.floor(progress / 25) * 25;
  const liveText =
    upload.status === "uploading" && quarter >= 25 && quarter <= 75 ? `Uploading video, ${quarter}%` : upload.status === "checking" ? "Checking the video…" : announcement;

  const preview =
    previewSrc && !pageLink ? (
      <div className={`${FRAME} animate-[sw-fade-in_150ms_ease-out]`}>
        {!loadFailed && (
          <video
            key={previewSrc}
            src={previewSrc}
            controls
            muted
            playsInline
            preload="metadata"
            onError={() => setFailedSrc(previewSrc)}
            onLoadedMetadata={() => setFailedSrc((current) => (current === previewSrc ? null : current))}
            className="block w-full max-h-64 bg-surface-muted"
          />
        )}
      </div>
    ) : null;

  const warning =
    loadFailed && !pageLink ? (
      <p className="m-0 flex items-start gap-1.5 text-meta text-text-secondary">
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="shrink-0 mt-0.5">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 7.5v.01" />
        </svg>
        <span>We couldn&apos;t play a video from this link. Check it, or save anyway — members will see the text without the video.</span>
      </p>
    ) : null;

  const urlInput = (
    <div className="flex flex-col gap-1.5">
      <Input
        ref={urlInputRef}
        label={uploadsEnabled ? undefined : "Video (optional)"}
        aria-labelledby={uploadsEnabled ? disclosureId : undefined}
        type="url"
        inputMode="url"
        value={value}
        onChange={handleUrlChange}
        onPaste={() => {
          pastedRef.current = true;
        }}
        onBlur={() => commitPreview(value)}
        placeholder="https://…"
        disabled={disabled || busy}
        error={pageLink}
        aria-describedby={[helperId, pageLink ? `${id}-page` : ""].filter(Boolean).join(" ")}
        helperText={
          <span id={helperId} className="text-text-secondary">
            {uploadsEnabled ? "MP4 or WebM, up to 50 MB. A short 720p video loads fastest on phones." : "Paste a link to an MP4 or WebM video file."}
          </span>
        }
      />
      {pageLink && (
        <span id={`${id}-page`} role="alert" className="text-meta text-danger">
          {INTRO_MESSAGES.videoPage}
        </span>
      )}
    </div>
  );

  const removeButton = (
    <Button type="button" variant="ghost" onClick={remove} disabled={disabled || busy} className="min-h-11">
      Remove
    </Button>
  );

  if (!uploadsEnabled) {
    return (
      <div className="flex flex-col gap-2">
        {urlInput}
        {preview}
        {warning}
        {hasValue && <div className="flex justify-end">{removeButton}</div>}
      </div>
    );
  }

  let area: React.ReactNode;
  if (upload.status === "uploading" || upload.status === "checking") {
    area = (
      <div className="flex flex-col gap-2">
        <ProgressBar value={upload.status === "checking" ? 100 : progress} tone="primary" label="Uploading video" />
        <div className="flex items-center justify-between gap-2">
          <span className="text-meta text-text-secondary tabular-nums">
            {upload.status === "checking" ? "Checking the video…" : `Uploading video… ${progress}%`}
          </span>
          {upload.status === "uploading" && (
            <Button type="button" variant="ghost" size="sm" onClick={cancel} className="min-h-11">
              Cancel upload
            </Button>
          )}
        </div>
      </div>
    );
  } else if (hasValue) {
    area = (
      <div className="flex flex-col gap-2">
        {preview}
        {warning}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={disabled} className="min-h-11">
            Replace
          </Button>
          {removeButton}
        </div>
      </div>
    );
  } else {
    area = (
      <div className="flex flex-col items-center justify-center gap-2 py-6 px-4 rounded-md border border-dashed border-border bg-surface-muted text-center">
        <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()} disabled={disabled} className="min-h-11">
          Upload a video
        </Button>
        <span className="text-meta text-text-secondary">MP4 or WebM, up to 50 MB. A short 720p video loads fastest on phones.</span>
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex flex-col gap-2">
      <span id={`${id}-label`} className={`text-label font-medium ${disabled ? "text-text-muted" : "text-text"}`}>
        Video (optional)
      </span>
      <input ref={fileInputRef} type="file" accept="video/mp4,video/webm" onChange={handleFile} tabIndex={-1} aria-hidden="true" className="sr-only" />
      {area}
      {upload.status === "error" && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-meta text-danger">
          <span>{upload.message}</span>
          {upload.retry && (
            <Button type="button" variant="outline" size="sm" onClick={() => lastFileRef.current && void start(lastFileRef.current)} className="min-h-11">
              Try again
            </Button>
          )}
        </div>
      )}
      <p aria-live="polite" className="sr-only">
        {liveText}
      </p>
      <button
        id={disclosureId}
        type="button"
        aria-expanded={urlViewOpen}
        onClick={() => (forcedUrlView ? setUpload({ status: "idle" }) : setUrlOpen((open) => !open))}
        disabled={disabled || busy}
        className="self-start inline-flex items-center gap-1 min-h-11 px-1 rounded-sm text-label text-text-secondary hover:underline focus-visible:outline-none focus-visible:shadow-focus-ring disabled:opacity-60 disabled:no-underline"
      >
        or paste a video link
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-fast ease-out ${urlViewOpen ? "rotate-90" : ""}`}>
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
      {urlViewOpen && urlInput}
    </div>
  );
}
