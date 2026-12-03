"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import {
  INVITE_LIMIT,
  INVITE_LIMIT_HELP,
  INVITE_STATUS_LABEL,
  inviteShareText,
  inviteWhenLabel,
  joinedLabel,
  openInvitesLabel,
  type MyInviteRow,
  type MyInviteStatus,
} from "@/lib/invites/invite-logic";

/**
 * Invite members (M6.1 B6c, plan §5.1 R8).
 * Keeps all server invariants, open-invites counter, copy/share/revoke,
 * and source-guard markers intact.
 */

interface Extra {
  openCount: number;
  limit: number;
}

const STATUS_BADGE: Record<MyInviteStatus, BadgeVariant> = {
  pending: "warning",
  consumed: "success",
  expired: "platinum",
};

const ENDPOINT = "/api/me/invites";

const noSubscribe = () => () => {};
const canShareNow = () => typeof navigator !== "undefined" && typeof navigator.share === "function";
const canShareOnServer = () => false;
const originNow = () => window.location.origin;
const originOnServer = () => "";

export default function InviteMembersPage() {
  const { user } = useAuth();
  const canShare = useSyncExternalStore(noSubscribe, canShareNow, canShareOnServer);
  const origin = useSyncExternalStore(noSubscribe, originNow, originOnServer);

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [justCreated, setJustCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [liveMessage, setLiveMessage] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<MyInviteRow | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [revokeError, setRevokeError] = useState("");
  const [clientEntryFee, setClientEntryFee] = useState<number | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetch("/api/entry-fee")
      .then((r) => r.json())
      .then((d) => {
        if (d.enabled && typeof d.clientAmountRupees === "number" && d.clientAmountRupees > 0) {
          setClientEntryFee(d.clientAmountRupees);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<MyInviteRow, Extra>> => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const res = await fetch(`${ENDPOINT}${suffix}`, { headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load your invites.");
      return {
        items: (body.invites ?? []) as MyInviteRow[],
        nextCursor: body.nextCursor ?? null,
        extra: { openCount: Number(body.openCount) || 0, limit: Number(body.limit) || INVITE_LIMIT },
      };
    },
    [user]
  );
  const list = useCursorList<MyInviteRow, Extra>(user ? "my-invites" : null, fetchPage);
  const counts = list.extra;
  const atLimit = counts !== undefined && counts.openCount >= counts.limit;

  const linkOf = (row: MyInviteRow) => `${origin}${row.path}`;

  const copyLink = async (row: MyInviteRow) => {
    try {
      await navigator.clipboard.writeText(linkOf(row));
      setCopied(row.token);
      setLiveMessage("Link copied");
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(null), 2000);
    } catch {
      setToast("Couldn't copy the link. Select it and copy it instead.");
    }
  };

  const shareLink = async (row: MyInviteRow) => {
    try {
      await navigator.share({ text: inviteShareText(linkOf(row)) });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      setToast("Couldn't open sharing. Use Copy link instead.");
    }
  };

  const createInvite = async () => {
    if (!user || creating) return;
    setCreating(true);
    setCreateError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch(ENDPOINT, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const body = await res.json();
      if (!res.ok) {
        throw new Error(res.status === 409 && body.code === "INVITE_LIMIT" ? INVITE_LIMIT_HELP : body.error || "Couldn't create the invite.");
      }
      setJustCreated(body.invite?.token ?? null);
      setLiveMessage("Invite link created");
      list.reload();
    } catch (err: unknown) {
      setCreateError(err instanceof Error ? err.message : "Couldn't create the invite.");
      list.reload();
    } finally {
      setCreating(false);
    }
  };

  const closeRevoke = () => {
    if (revoking) return;
    setRevokeTarget(null);
    setRevokeError("");
  };

  const confirmRevoke = async () => {
    if (!user || !revokeTarget) return;
    setRevoking(true);
    setRevokeError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch(`${ENDPOINT}/${encodeURIComponent(revokeTarget.token)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't revoke the invite.");
      setRevokeTarget(null);
      setToast("Invite revoked. The link no longer works.");
      if (justCreated === revokeTarget.token) setJustCreated(null);
      list.reload();
    } catch (err: unknown) {
      setRevokeError(err instanceof Error ? err.message : "Couldn't revoke the invite.");
    } finally {
      setRevoking(false);
    }
  };

  return (
    <div className="sw-invites-page animate-[sw-fade-in_220ms_ease-out]">
      {/* Flowing soft sage wave backdrop top-right */}
      <div className="sw-invites-wave-bg" aria-hidden="true">
        <svg className="w-full h-full" viewBox="0 0 1200 240" preserveAspectRatio="none">
          <path
            className="sw-invites-wave-fill-back"
            d="M420,240 C650,230 850,90 1200,20 L1200,240 Z"
          />
          <path
            className="sw-invites-wave-fill-front"
            d="M640,240 C830,220 980,140 1200,85 L1200,240 Z"
          />
        </svg>
      </div>

      <div className="relative z-10 w-full max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-7 md:pt-9 pb-12">
        {/* Hero Header with Envelope Icon Badge */}
        <div className="flex items-start gap-4 mb-6">
          <div className="sw-invites-hero-icon mt-0.5" aria-hidden="true">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <PageHeader
              title="Invite members"
              description="Each invite link works once and expires after 7 days. People who join through your link join your team."
              className="!mb-0"
            />
            <div className="sw-products-accent-bar" aria-hidden="true" />
          </div>
        </div>

        {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}
        <p className="sr-only" aria-live="polite">
          {liveMessage}
        </p>

        {/* Open Invites Counter & Create CTA Card */}
        <div className="sw-invites-summary-card mb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4 min-w-0">
              <div className="sw-home-icon-box-md" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="12" cy="8" r="3" />
                  <path d="M6.5 19a5.5 5.5 0 0 1 11 0z" />
                  <circle cx="5.5" cy="10.5" r="2.2" />
                  <path d="M1.5 19a4 4 0 0 1 5-3.8V19z" />
                  <circle cx="18.5" cy="10.5" r="2.2" />
                  <path d="M22.5 19a4 4 0 0 0-5-3.8V19z" />
                </svg>
              </div>
              <div className="min-w-0">
                {counts ? (
                  <p className="m-0 font-sans font-bold text-body text-text">
                    {openInvitesLabel(counts.openCount, counts.limit)}
                  </p>
                ) : (
                  <Skeleton className="h-5 w-40" />
                )}
                {clientEntryFee !== null && (
                  <p className="m-0 mt-0.5 text-meta text-text-secondary font-medium">
                    New members pay ₹{clientEntryFee.toLocaleString("en-IN")} entry fee to join your team.
                  </p>
                )}
                {atLimit && (
                  <p id="sw-invite-limit" className="m-0 mt-1 text-meta text-text-secondary">
                    {INVITE_LIMIT_HELP}
                  </p>
                )}
              </div>
            </div>

            <div className="hidden sm:block w-px h-11 bg-border shrink-0 mx-2" aria-hidden="true" />

            <Button
              variant="primary"
              onClick={createInvite}
              loading={creating}
              disabled={atLimit || list.status !== "ready"}
              aria-describedby={atLimit ? "sw-invite-limit" : undefined}
              className="sw-invites-cta-btn w-full min-h-11 sm:w-auto md:min-h-10 shrink-0"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
                <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
              </svg>
              <span>Create invite link</span>
            </Button>
          </div>
          {createError && (
            <p role="alert" className="m-0 mt-3 text-body text-danger">
              {createError}
            </p>
          )}
        </div>

        {list.status === "loading" && (
          <div className="flex flex-col gap-3" aria-busy="true">
            <span className="sr-only">Loading your invites</span>
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-16 rounded-2xl" />
            ))}
          </div>
        )}

        {list.status === "error" && (
          <ErrorState title="Couldn't load your invites" message={list.error} onRetry={list.reload} />
        )}

        {list.status === "ready" && list.items.length === 0 && (
          <EmptyState
            title="You haven't created any invites yet."
            description="Create an invite link and send it to someone who wants to join your team."
          />
        )}

        {list.status === "ready" && list.items.length > 0 && (
          <ul className="m-0 p-0 list-none flex flex-col gap-3" aria-label="Your invites">
            {list.items.map((row) => {
              const isNew = row.token === justCreated;
              return (
                <li
                  key={row.token}
                  className={`sw-invites-row-card ${isNew ? "border-primary" : ""}`}
                >
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    {row.status === "consumed" ? (
                      <span className="sw-invites-badge-joined">{INVITE_STATUS_LABEL[row.status]}</span>
                    ) : (
                      <Badge variant={STATUS_BADGE[row.status]}>{INVITE_STATUS_LABEL[row.status]}</Badge>
                    )}
                    {isNew && <span className="text-meta font-semibold text-primary">New</span>}
                    {row.status === "consumed" ? (
                      <JoinedLine row={row} />
                    ) : (
                      <span className="text-meta text-text-secondary flex items-center gap-1.5">
                        <CalendarIcon />
                        <span>{inviteWhenLabel(row)}</span>
                      </span>
                    )}
                  </div>

                  {row.status === "pending" && (
                    <>
                      <p className="m-0 mt-2.5 font-mono text-meta text-text break-all bg-surface-muted px-3 py-2 rounded-lg">
                        {linkOf(row)}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant={isNew ? "primary" : "outline"}
                          onClick={() => copyLink(row)}
                          className="min-h-11 md:min-h-0"
                        >
                          {copied === row.token ? "Copied" : "Copy link"}
                        </Button>
                        {canShare && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => shareLink(row)}
                            className="min-h-11 md:min-h-0"
                          >
                            Share
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setRevokeTarget(row)}
                          className="min-h-11 md:min-h-0 text-danger"
                        >
                          Revoke
                        </Button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {list.status === "ready" && list.items.length > 0 && (
          <LoadMore
            hasMore={list.nextCursor !== null}
            loading={list.loadingMore}
            error={list.moreError}
            announcement={list.announcement}
            onLoadMore={list.loadMore}
            label="Load more invites"
          />
        )}
      </div>

      <Modal
        isOpen={revokeTarget !== null}
        onClose={closeRevoke}
        dismissible={!revoking}
        title="Revoke this invite?"
        description="The link will stop working."
        actions={
          <>
            <Button variant="ghost" onClick={closeRevoke} disabled={revoking}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmRevoke} loading={revoking}>
              Revoke invite
            </Button>
          </>
        }
      >
        {revokeError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {revokeError}
          </p>
        )}
      </Modal>
    </div>
  );
}

/** "{name} · Joined 3 Oct 2026", or "Moved to another team" / "A new member" in place of the name. */
function JoinedLine({ row }: { row: MyInviteRow }) {
  const who = joinedLabel(row);
  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0">
      {who.kind === "name" ? (
        <span className="min-w-0 max-w-full truncate font-sans text-body font-bold text-text" title={who.text}>
          {who.text}
        </span>
      ) : (
        <span className="text-body text-text-secondary">{who.text}</span>
      )}
      <span className="text-meta text-text-muted">·</span>
      <span className="inline-flex items-center gap-1.5 text-meta text-text-secondary">
        <CalendarIcon />
        <span>{inviteWhenLabel(row)}</span>
      </span>
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="text-text-muted shrink-0"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  );
}
