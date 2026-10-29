"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { imageUploadEnabled } from "@/lib/uploads/flags";
import type { UploadKind } from "@/lib/uploads/limits";
import {
  UPLOAD_ERROR_MESSAGE,
  canRetry,
  isBusy,
  isUploadedImageUrl,
  progressAnnouncement,
  switchesToUrlView,
} from "@/lib/uploads/upload-state";
import { useImageUpload } from "./useImageUpload";

/**
 * M6.2 CR-1 — the image field (UX spec §2.2, approved).
 *
 * Switch off (v0.4.1): a URL input with a live preview (400 ms after typing
 * stops, at once on paste or blur), a non-blocking warning when the link
 * doesn't load, and Remove.
 * Switch on: Upload a photo → preparing → uploading with progress and Cancel →
 * done, then Replace and Remove; "or paste an image URL" stays available.
 *
 * The form's value changes only when an upload finishes or the URL is edited.
 * Nothing is deleted here: the page sends the replaced image to DELETE only
 * after a successful Save (`cleanupAfterSave`).
 */

const PREVIEW_DEBOUNCE_MS = 400;

export interface ImageFieldProps {
  kind: UploadKind;
  label: string;
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  /** True while a photo is being prepared or uploaded; the form's Save waits. */
  onBusyChange?: (busy: boolean) => void;
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent opacity-75 animate-[sw-spin_700ms_linear_infinite]"
    />
  );
}

function InfoIcon() {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="shrink-0 mt-0.5">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.5v.01" />
    </svg>
  );
}

function PlaceholderIcon() {
  return (
    <svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="opacity-50">
      <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <line x1="7" y1="7" x2="7.01" y2="7" />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 16V4M7 9l5-5 5 5M5 20h14" />
    </svg>
  );
}

/**
 * Wording that depends on what the image belongs to (M6.2 D11, resolved in C6).
 * Product strings are the UX copy table's; the intro's say what an intro does
 * instead: a broken image is simply left out of the slide, intro links must be
 * https (plan Rev 5), and a replaced intro image is never deleted (the DELETE
 * route only removes product images).
 */
const KIND_COPY: Record<UploadKind, { urlHelper: string; loadWarning: string; newPhoto: string; deletesReplaced: boolean }> = {
  product: {
    urlHelper: "Paste a link to a JPG, PNG or WebP image.",
    loadWarning: "We couldn't load an image from this link. Check it, or save anyway — customers will see a placeholder.",
    newPhoto: "New photo — it's saved with the product when you press Save.",
    deletesReplaced: true,
  },
  intro: {
    urlHelper: "Paste an https:// link to a JPG, PNG or WebP image.",
    loadWarning: "We couldn't load an image from this link. Check it, or save anyway — the slide will show without an image.",
    newPhoto: "New photo — it's saved with the intro when you press Save.",
    deletesReplaced: false,
  },
};

/** A 4:3 frame, capped at 240px wide so the product dialog still fits a phone screen. */
const FRAME = "relative w-full max-w-60 aspect-[4/3] rounded-md overflow-hidden bg-surface-muted border border-border";

export function ImageField({ kind, label, value, onChange, disabled = false, onBusyChange }: ImageFieldProps) {
  const uploadsEnabled = imageUploadEnabled();
  const copy = KIND_COPY[kind];
  const id = useId();
  const helperId = `${id}-helper`;
  const warningId = `${id}-warning`;
  const disclosureId = `${id}-disclosure`;
  const urlPanelId = `${id}-url`;

  // The value when the field opened: what "replaced" and "new" are measured against.
  const [originalUrl] = useState(value);
  const [previewSrc, setPreviewSrc] = useState(value.trim());
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [urlOpen, setUrlOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pastedRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

  const clearDebounce = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = null;
  }, []);
  useEffect(() => clearDebounce, [clearDebounce]);

  const commitPreview = useCallback(
    (next: string) => {
      clearDebounce();
      setPreviewSrc(next.trim());
    },
    [clearDebounce]
  );

  const upload = useImageUpload(kind, (url) => {
    onChange(url);
    commitPreview(url);
    setFailedSrc(null);
    setAnnouncement("Photo uploaded.");
  });
  const { state } = upload;
  const busy = isBusy(state);

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  // A 503 upload_not_enabled switches the field to the paste-URL view (UX §2.2.3).
  const forcedUrlView = state.status === "error" && switchesToUrlView(state.reason);
  const urlViewOpen = urlOpen || forcedUrlView;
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
    upload.reset();
    onChange("");
    commitPreview("");
    setFailedSrc(null);
    setAnnouncement("");
  };

  const chooseFile = () => fileInputRef.current?.click();

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // so choosing the same file again still fires
    if (!file) return;
    setAnnouncement("");
    void upload.start(file);
  };

  const toggleUrlView = () => {
    if (forcedUrlView) {
      upload.reset();
      setUrlOpen(false);
    } else {
      setUrlOpen((open) => !open);
    }
  };

  const loadFailed = previewSrc.length > 0 && failedSrc === previewSrc;
  const hasValue = value.trim().length > 0;

  const preview = previewSrc ? (
    <div className={`${FRAME} animate-[sw-fade-in_150ms_ease-out]`}>
      {loadFailed ? (
        <div className="absolute inset-0 flex items-center justify-center text-text-muted">
          <PlaceholderIcon />
        </div>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={previewSrc}
          src={previewSrc}
          alt=""
          onError={() => setFailedSrc(previewSrc)}
          onLoad={() => setFailedSrc((current) => (current === previewSrc ? null : current))}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}
    </div>
  ) : null;

  const loadWarning = loadFailed ? (
    <p id={warningId} className="m-0 flex items-start gap-1.5 text-meta text-text-secondary">
      <InfoIcon />
      <span>
        {copy.loadWarning}
      </span>
    </p>
  ) : null;

  const urlInput = (labelText?: string) => (
    <Input
      ref={urlInputRef}
      label={labelText}
      aria-labelledby={labelText ? undefined : disclosureId}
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
      aria-describedby={[helperId, loadFailed ? warningId : ""].filter(Boolean).join(" ")}
      helperText={
        <span id={helperId} className="text-text-secondary">
          {copy.urlHelper}
        </span>
      }
    />
  );

  const removeButton = (
    <Button type="button" variant="ghost" onClick={remove} disabled={disabled || busy} className="min-h-11">
      Remove
    </Button>
  );

  // ── Switch off: paste a URL (v0.4.1) ──────────────────────────────────────
  if (!uploadsEnabled) {
    return (
      <div className="flex flex-col gap-2">
        {urlInput(label)}
        {preview}
        {loadWarning}
        {hasValue && <div className="flex justify-end">{removeButton}</div>}
      </div>
    );
  }

  // ── Switch on: upload, with paste-URL as the alternative ─────────────────
  const progress = state.status === "uploading" ? state.progress : 0;
  const preparing = state.status === "checking" || state.status === "preparing";
  const liveText =
    progressAnnouncement(state) || (state.status === "preparing" && upload.showPreparing ? "Preparing photo…" : "") || announcement;

  let helper: React.ReactNode = null;
  if (state.status === "error") {
    helper = (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-meta text-danger">
        <span>{UPLOAD_ERROR_MESSAGE[state.reason]}</span>
        {canRetry(state.reason) && (
          <Button type="button" variant="outline" size="sm" onClick={upload.retry} disabled={disabled} className="min-h-11">
            Try again
          </Button>
        )}
      </div>
    );
  } else if (!busy && hasValue) {
    const isNew = value !== originalUrl && isUploadedImageUrl(value);
    const replacedOurs = copy.deletesReplaced && originalUrl.trim().length > 0 && value !== originalUrl && isUploadedImageUrl(originalUrl);
    helper = (
      <>
        {isNew && (
          <p className="m-0 text-meta text-text-secondary">
            {copy.newPhoto}
          </p>
        )}
        {replacedOurs && (
          <p className="m-0 text-meta text-text-secondary">
            The old photo is deleted after you save. Cancel keeps everything as it was.
          </p>
        )}
      </>
    );
  } else if (!busy && !hasValue && copy.deletesReplaced && originalUrl.trim().length > 0 && isUploadedImageUrl(originalUrl)) {
    helper = (
      <p className="m-0 text-meta text-text-secondary">
        The old photo is deleted after you save. Cancel keeps everything as it was.
      </p>
    );
  }

  let area: React.ReactNode;
  if (state.status === "uploading") {
    area = (
      <div className="flex flex-col gap-2">
        {upload.previewUrl && (
          <div className={FRAME}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={upload.previewUrl} alt="" className="absolute inset-0 w-full h-full object-cover opacity-60" />
          </div>
        )}
        <ProgressBar value={progress} tone="primary" label="Uploading photo" />
        <div className="flex items-center justify-between gap-2">
          <span className="text-meta text-text-secondary tabular-nums">Uploading… {progress}%</span>
          <Button type="button" variant="ghost" size="sm" onClick={upload.cancel} className="min-h-11">
            Cancel upload
          </Button>
        </div>
      </div>
    );
  } else if (preparing) {
    area = (
      <div className="flex items-center justify-center gap-2 py-6 rounded-md border border-dashed border-border bg-surface-muted text-body text-text-secondary">
        {upload.showPreparing && (
          <>
            <Spinner />
            <span>Preparing photo…</span>
          </>
        )}
      </div>
    );
  } else if (hasValue) {
    area = (
      <div className="flex flex-col gap-2">
        {preview}
        {loadWarning}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={chooseFile} disabled={disabled} className="min-h-11">
            Replace
          </Button>
          {removeButton}
        </div>
      </div>
    );
  } else {
    area = (
      <div className="flex flex-col items-center justify-center gap-2 py-6 px-4 rounded-md border border-dashed border-border bg-surface-muted text-center">
        <span className="text-text-secondary">
          <UploadIcon />
        </span>
        <Button type="button" variant="outline" onClick={chooseFile} disabled={disabled} className="min-h-11">
          Upload a photo
        </Button>
        <span className="text-meta text-text-secondary">JPG, PNG or WebP, up to 20 MB</span>
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} className="flex flex-col gap-2">
      <span id={`${id}-label`} className={`text-label font-medium ${disabled ? "text-text-muted" : "text-text"}`}>
        {label}
      </span>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFile}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      />
      {area}
      {helper}
      <p aria-live="polite" className="sr-only">
        {liveText}
      </p>
      <button
        id={disclosureId}
        type="button"
        aria-expanded={urlViewOpen}
        aria-controls={urlPanelId}
        onClick={toggleUrlView}
        disabled={disabled || busy}
        className="self-start inline-flex items-center gap-1 min-h-11 px-1 rounded-sm text-label text-text-secondary hover:underline focus-visible:outline-none focus-visible:shadow-focus-ring disabled:opacity-60 disabled:no-underline"
      >
        or paste an image URL
        <svg
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`transition-transform duration-fast ease-out ${urlViewOpen ? "rotate-90" : ""}`}
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
      {urlViewOpen && (
        <div id={urlPanelId} className="flex flex-col gap-2">
          {urlInput()}
        </div>
      )}
    </div>
  );
}
