"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { checkImageFile, ImageDecodeError, resizeImage } from "@/lib/uploads/image-client";
import { IMAGE_EXTENSION, type ImageType, type UploadKind } from "@/lib/uploads/limits";
import { IDLE, PREPARING_DELAY_MS, uploadReducer } from "@/lib/uploads/upload-state";

/**
 * M6.2 CR-1 — one photo upload for the image field (UX spec §2.2.2).
 *
 * check → resize in the browser → `XMLHttpRequest` POST to
 * `/api/admin/images?kind=…` with the ID token (XHR because `fetch` reports no
 * upload progress). "Preparing photo…" shows only after 150 ms. `cancel()`
 * aborts; unmounting (the dialog closing) aborts too, and a stale run never
 * updates the state. On success `onUploaded(url)` is called once; the form's
 * value changes only then.
 */
export function useImageUpload(kind: UploadKind, onUploaded: (url: string) => void) {
  const { user } = useAuth();
  const [state, dispatch] = useReducer(uploadReducer, IDLE);
  const [showPreparing, setShowPreparing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const runRef = useRef(0);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewRef = useRef<string | null>(null);
  const lastFileRef = useRef<File | null>(null);
  const onUploadedRef = useRef(onUploaded);
  useEffect(() => {
    onUploadedRef.current = onUploaded;
  }, [onUploaded]);

  const clearPreparingTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    setShowPreparing(false);
  }, []);

  const setLocalPreview = useCallback((blob: Blob | null) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = blob ? URL.createObjectURL(blob) : null;
    setPreviewUrl(previewRef.current);
  }, []);

  /** Stops whatever is running: later results of that run are ignored. */
  const stop = useCallback(() => {
    runRef.current += 1;
    xhrRef.current?.abort();
    xhrRef.current = null;
    clearPreparingTimer();
    setLocalPreview(null);
  }, [clearPreparingTimer, setLocalPreview]);

  useEffect(() => stop, [stop]);

  const start = useCallback(
    async (file: File) => {
      stop();
      const run = runRef.current;
      lastFileRef.current = file;
      dispatch({ type: "choose" });

      const checked = checkImageFile(file);
      if (!checked.ok) {
        dispatch({ type: "check_failed", reason: checked.reason });
        return;
      }
      dispatch({ type: "check_passed" });
      timerRef.current = setTimeout(() => {
        if (runRef.current === run) setShowPreparing(true);
      }, PREPARING_DELAY_MS);

      let blob: Blob;
      try {
        blob = await resizeImage(file);
      } catch (error) {
        if (runRef.current !== run) return;
        clearPreparingTimer();
        dispatch({ type: "prepare_failed", reason: error instanceof ImageDecodeError ? "heic" : "refused" });
        return;
      }
      if (runRef.current !== run) return;
      clearPreparingTimer();

      let token: string;
      try {
        if (!user) throw new Error("signed out");
        token = await user.getIdToken();
      } catch {
        if (runRef.current === run) dispatch({ type: "signed_out" });
        return;
      }
      if (runRef.current !== run) return;

      setLocalPreview(blob);
      dispatch({ type: "prepared" });

      const form = new FormData();
      const ext = IMAGE_EXTENSION[blob.type as ImageType] ?? "jpg";
      form.append("file", blob, `photo.${ext}`);

      const xhr = new XMLHttpRequest();
      xhrRef.current = xhr;
      xhr.open("POST", `/api/admin/images?kind=${kind}`);
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (e) => {
        if (runRef.current === run && e.lengthComputable) dispatch({ type: "progress", loaded: e.loaded, total: e.total });
      };
      xhr.onload = () => {
        if (runRef.current !== run) return;
        xhrRef.current = null;
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          body = null;
        }
        dispatch({ type: "response", status: xhr.status, body });
        const url = (body as { url?: unknown } | null)?.url;
        if (xhr.status === 201 && typeof url === "string" && url.length > 0) {
          setLocalPreview(null);
          onUploadedRef.current(url);
        }
      };
      xhr.onerror = () => {
        if (runRef.current !== run) return;
        xhrRef.current = null;
        dispatch({ type: "network_error" });
      };
      xhr.send(form);
    },
    [kind, user, stop, clearPreparingTimer, setLocalPreview]
  );

  /** "Cancel upload": the form keeps its previous value. */
  const cancel = useCallback(() => {
    stop();
    dispatch({ type: "cancel" });
  }, [stop]);

  /** "Try again" with the same photo after a failed upload. */
  const retry = useCallback(() => {
    if (lastFileRef.current) void start(lastFileRef.current);
  }, [start]);

  const reset = useCallback(() => {
    stop();
    dispatch({ type: "reset" });
  }, [stop]);

  return { state, showPreparing, previewUrl, start, cancel, retry, reset };
}
