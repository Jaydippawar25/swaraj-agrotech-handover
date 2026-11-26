"use client";

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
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
 * Invite members (M6.1 B6c, plan §5.1 R8; the owner approved the spec with the
 * B6c prompt).
 *
 * A client creates invite links for people joining their team: each link works
 * once, expires after 7 days, and makes the client the new member's sponsor
 * (SI-18). At most 20 are open at a time. The server decides all of it; the
 * page only reflects it — the button is disabled at the limit, and a 409 from
 * the server is shown inline as well.
 *
 * Who joined (v0.5.2, owner decision 1a, amending M6.1): a joined row shows
 * the member's name while they are still in your team, "Moved to another team"
 * once they have another sponsor, or "A new member" when no name is known.
 * Never their email, phone or id: the server sends none of them.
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

// `navigator.share` exists only in the browser, and only on some of them.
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
      // Closing the share sheet is not an error.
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
      // The server may know of more open invites than the page does.
      list.reload();
    } finally {
      setCreating(false);
    }
  };

  const closeRevoke = () => {
    if (revoking) return; // never abandon a revoke in flight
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
    <div className="w-full">
      <PageHeader
        title="Invite members"
        description="Each invite link works once and expires after 7 days. People who join through your link join your team."
      />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}
      <p className="sr-only" aria-live="polite">
        {liveMessage}
      </p>

      <Card className="mb-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {counts ? (
              <p className="m-0 text-body text-text">{openInvitesLabel(counts.openCount, counts.limit)}</p>
            ) : (
              <Skeleton className="h-5 w-40" />
            )}
            {clientEntryFee !== null && (
              <p className="m-0 mt-0.5 text-meta text-primary font-medium">
                New members pay ₹{clientEntryFee.toLocaleString("en-IN")} entry fee to join your team.
              </p>
            )}
            {atLimit && (
              <p id="sw-invite-limit" className="m-0 mt-1 text-meta text-text-secondary">
                {INVITE_LIMIT_HELP}
              </p>
            )}
          </div>
          <Button
            variant="primary"
            onClick={createInvite}
            loading={creating}
            disabled={atLimit || list.status !== "ready"}
            aria-describedby={atLimit ? "sw-invite-limit" : undefined}
            className="w-full min-h-11 sm:w-auto md:min-h-10"
          >
            Create invite link
          </Button>
        </div>
        {createError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {createError}
          </p>
        )}
      </Card>

      {list.status === "loading" && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading your invites</span>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      )}

      {list.status === "error" && <ErrorState title="Couldn't load your invites" message={list.error} onRetry={list.reload} />}

      {list.status === "ready" && list.items.length === 0 && (
        <EmptyState
          title="You haven't created any invites yet."
          description="Create an invite link and send it to someone who wants to join your team."
        />
      )}

      {list.status === "ready" && list.items.length > 0 && (
        <ul className="m-0 p-0 list-none flex flex-col gap-2" aria-label="Your invites">
          {list.items.map((row) => {
            const isNew = row.token === justCreated;
            return (
              <li
                key={row.token}
                className={`rounded-md border bg-surface p-4 ${isNew ? "border-primary" : "border-border"}`}
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Badge variant={STATUS_BADGE[row.status]}>{INVITE_STATUS_LABEL[row.status]}</Badge>
                  {isNew && <span className="text-meta text-primary">New</span>}
                  {row.status === "consumed" ? (
                    <JoinedLine row={row} />
                  ) : (
                    <span className="text-meta text-text-secondary">{inviteWhenLabel(row)}</span>
                  )}
                </div>

                {row.status === "pending" && (
                  <>
                    <p className="m-0 mt-2 font-mono text-meta text-text break-all">{linkOf(row)}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant={isNew ? "primary" : "outline"} onClick={() => copyLink(row)} className="min-h-11 md:min-h-0">
                        {copied === row.token ? "Copied" : "Copy link"}
                      </Button>
                      {canShare && (
                        <Button size="sm" variant="outline" onClick={() => shareLink(row)} className="min-h-11 md:min-h-0">
                          Share
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setRevokeTarget(row)} className="min-h-11 md:min-h-0">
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
    <>
      {who.kind === "name" ? (
        <span className="min-w-0 max-w-full truncate text-body font-medium text-text" title={who.text}>
          {who.text}
        </span>
      ) : (
        <span className="text-body text-text-secondary">{who.text}</span>
      )}
      <span className="text-meta text-text-secondary">· {inviteWhenLabel(row)}</span>
    </>
  );
}
