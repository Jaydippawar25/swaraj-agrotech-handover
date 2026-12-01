"use client";

import React, { useCallback, useEffect, useId, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { MAX_AUTO_CONFIRM_DAYS, MIN_AUTO_CONFIRM_DAYS, isValidAutoConfirmDays } from "@/lib/delivery-config";

/**
 * M5.2 P4 — `settings/delivery` on `/admin/commission` (Superadmin only).
 *
 * N is the number of days after shipping when a shipped order the buyer never
 * confirmed becomes due for "Release due deliveries". The API validates it (a
 * whole number 1–30 since v0.5.1); the form mirrors that so a bad value is
 * flagged inline.
 */
export function DeliverySettingsCard() {
  const { user } = useAuth();
  const errorId = useId();

  const [days, setDays] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/delivery-config", { headers: { Authorization: `Bearer ${token}` } });
      const text = await res.text();
      let body: Record<string, unknown> | null = null;
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        // Not JSON
      }
      if (!res.ok) throw new Error((body?.error as string) || "Couldn't load delivery settings.");
      const autoDays = body?.autoConfirmDays;
      setDays(autoDays === null ? "" : String(autoDays ?? 7));
      setLoadError(
        autoDays === null
          ? `The stored value is invalid (it must be ${MIN_AUTO_CONFIRM_DAYS} to ${MAX_AUTO_CONFIRM_DAYS} days). Releasing due deliveries is paused until you enter a new one and save.`
          : ""
      );
      setLoaded(true);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : "Couldn't load delivery settings.");
      setDays("7");
      setLoaded(true);
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await load();
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  const parsed = days.trim() === "" ? null : Number(days);
  const valid = isValidAutoConfirmDays(parsed);

  const save = async () => {
    if (!user || !valid) return;
    setSaving(true);
    setMessage(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/delivery-config", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ autoConfirmDays: parsed }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't save delivery settings.");
      setLoadError("");
      setMessage({ tone: "ok", text: "Saved." });
    } catch (err: unknown) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Couldn't save delivery settings." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="sw-delivery-heading" className="bg-surface border border-border p-6 rounded-xl mb-6">
      <h2 id="sw-delivery-heading" className="text-lg font-semibold mb-2">
        Delivery auto-confirm
      </h2>
      <p className="m-0 mb-4 text-meta text-text-secondary">
        A shipped order the buyer hasn&apos;t confirmed becomes due for release this many days after it shipped.
        An admin releases due orders from the overview.
      </p>

      {!loaded ? (
        <p className="m-0 text-meta text-text-muted" aria-busy="true">Loading…</p>
      ) : (
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-40">
            <Input
              label="Days after shipping"
              type="number"
              step="1"
              min={MIN_AUTO_CONFIRM_DAYS}
              max={MAX_AUTO_CONFIRM_DAYS}
              value={days}
              error={days.trim() !== "" && !valid}
              aria-describedby={days.trim() !== "" && !valid ? errorId : undefined}
              onChange={(e) => {
                setDays(e.target.value);
                setMessage(null);
              }}
            />
          </div>
          <Button variant="primary" onClick={save} loading={saving} disabled={!valid}>
            Save
          </Button>
        </div>
      )}

      {days.trim() !== "" && !valid && (
        <p id={errorId} className="m-0 mt-2 text-meta text-danger">
          Enter a whole number from {MIN_AUTO_CONFIRM_DAYS} to {MAX_AUTO_CONFIRM_DAYS}.
        </p>
      )}
      {loadError && (
        <p role="alert" className="m-0 mt-2 text-meta text-danger">
          {loadError}
        </p>
      )}
      {message && (
        <p role="status" className={`m-0 mt-2 text-meta ${message.tone === "ok" ? "text-success" : "text-danger"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
