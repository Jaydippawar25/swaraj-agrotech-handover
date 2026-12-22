"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
import { useLanguage } from "@/components/LanguageProvider";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { inviteRoleOptions } from "@/lib/workspaces";
import { LoadMore } from "@/components/lists/LoadMore";
import { useCursorList, type Page } from "@/components/lists/useCursorList";
import { useDebounced, useUserSearch } from "@/components/lists/useUserSearch";
import { SEARCH_MIN_LENGTH } from "@/lib/lists/pagination";
import { inviteDateLabel } from "@/lib/invites/invite-logic";

function toMillis(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (value && typeof value === "object") {
    if ("_seconds" in value && typeof (value as { _seconds: number })._seconds === "number") {
      return (value as { _seconds: number })._seconds * 1000;
    }
    if ("seconds" in value && typeof (value as { seconds: number }).seconds === "number") {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  return null;
}

interface InviteRow {
  token: string;
  role?: "client" | "admin";
  status?: "pending" | "consumed";
  sponsorName?: string;
  sponsorId?: string | null;
  sponsorStatus?: "active" | "suspended" | null;
  consumedByName?: string | null;
  consumedByStatus?: "active" | "suspended" | null;
  consumedByEmail?: string | null;
  consumedBy?: string | null;
  createdByName?: string | null;
  createdByStatus?: "active" | "suspended" | null;
  createdByRole?: string | null;
  createdBy?: string;
  consumedAt?: number | { _seconds?: number } | null;
  expiresAt?: number | { _seconds?: number } | null;
}

interface ChosenSponsor {
  uid: string;
  label: string;
  status?: string | null;
}

function FieldSpinner() {
  return (
    <span
      aria-hidden="true"
      className="absolute right-3 bottom-3 w-4 h-4 rounded-full border-2 border-border border-t-primary animate-spin"
    />
  );
}

/** The invite list's badge and the toasts: what the person signs up as. */
const INVITE_ROLE_NAME: Record<"client" | "admin", string> = {
  client: "Client",
  admin: "Admin + client",
};

export default function InvitesPage() {
  const { user, profile } = useAuth();
  const { t } = useLanguage();

  const [toast, setToast] = useState<string | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<InviteRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [modalError, setModalError] = useState("");
  const [entryFees, setEntryFees] = useState<{ client: number; admin: number; enabled: boolean }>({
    client: 500,
    admin: 1000,
    enabled: true,
  });

  useEffect(() => {
    fetch("/api/entry-fee")
      .then((r) => r.json())
      .then((d) => {
        setEntryFees({
          client: d.clientAmountRupees ?? 500,
          admin: d.adminAmountRupees ?? 1000,
          enabled: d.enabled !== false,
        });
      })
      .catch(() => {});
  }, []);

  // UI options only — the API remains authoritative (§7.8).
  const roleOptions = inviteRoleOptions(profile?.roles);
  const effectiveRoleOptions =
    roleOptions.length > 0 ? roleOptions : (["client", "admin"] as Array<"client" | "admin">);

  // ---- client invite dialog: the sponsor (B6c, option C) -------------------
  const [clientDialog, setClientDialog] = useState(false);
  const [sponsor, setSponsor] = useState<ChosenSponsor | null>(null); // null = the default
  const [sponsorSearch, setSponsorSearch] = useState("");
  const [dialogError, setDialogError] = useState("");
  const sponsorQuery = useDebounced(sponsorSearch.trim(), 300);
  const sponsorHits = useUserSearch(clientDialog ? sponsorQuery : "", { role: "client" });
  const creatorCanSponsor = Array.isArray(profile?.roles) && profile.roles.includes("client");
  const defaultSponsorLabel = creatorCanSponsor ? "You" : "Swaraj Agrotech (no sponsor)";
  const sponsorOptions = sponsorHits.results.filter((c) => c.uid !== sponsor?.uid);

  // M6.1 B6 (I-42): paged on the server in document-id order; the admin scope
  // is in the query. Creating or deleting an invite reloads page 1.
  const fetchPage = useCallback(
    async (cursor: string | null): Promise<Page<InviteRow>> => {
      if (!user) throw new Error("You are not signed in.");
      const token = await user.getIdToken();
      const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const res = await fetch(`/api/admin/invites${suffix}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Couldn't load invites.");
      return { items: (body.invites ?? []) as InviteRow[], nextCursor: body.nextCursor ?? null };
    },
    [user]
  );

  const list = useCursorList<InviteRow>(user ? "invites" : null, fetchPage);
  const invites = list.items;
  const fetchInvites = list.reload;
  const displayInvites = invites;

  const copyLink = async (token: string): Promise<boolean> => {
    const link = `${window.location.origin}/invite/${token}`;
    try {
      await navigator.clipboard.writeText(link);
      return true;
    } catch {
      return false;
    }
  };

  const openClientDialog = () => {
    setSponsor(null);
    setSponsorSearch("");
    setDialogError("");
    setClientDialog(true);
  };

  const closeClientDialog = () => {
    if (creating) return; // never abandon a create in flight
    setClientDialog(false);
    setDialogError("");
  };

  const createInvite = async (role: "client" | "admin") => {
    if (!user) {
      const msg = "You must be signed in to create an invite.";
      if (role === "client") setDialogError(msg);
      else setToast(msg);
      return;
    }
    setCreating(role);
    setDialogError("");
    try {
      const token = await user.getIdToken();
      // Only a client invite may carry a chosen sponsor; none = the D2 default.
      const payload = role === "client" && sponsor ? { role, sponsorId: sponsor.uid } : { role };
      const res = await fetch("/api/admin/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "INVALID_SPONSOR") {
          setDialogError(data.error || "That sponsor can't be used.");
          return;
        }
        throw new Error(data.error || "Couldn't create the invite.");
      }
      setClientDialog(false);

      const copied = await copyLink(data.invite.token);
      setToast(
        copied
          ? `${INVITE_ROLE_NAME[role]} invite created and link copied.`
          : `${INVITE_ROLE_NAME[role]} invite created. Use Copy link to share it.`
      );
      await fetchInvites();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Couldn't create the invite.";
      if (role === "client") setDialogError(message);
      else setToast(message);
    } finally {
      setCreating(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (!user) {
      setModalError("You must be signed in to delete an invite.");
      return;
    }
    setDeleting(true);
    setModalError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/invites/${deleteTarget.token}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Couldn't delete the invite.");
      }
      setToast("Invite deleted.");
      setDeleteTarget(null);
      await fetchInvites();
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : "Couldn't delete the invite.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <AdminHeroBanner
        bgImage="/images/heroes/hero-invites.jpg"
        bgPosition="object-[center_45%]"
        bgFrameClass="w-[68%] sm:w-[58%] lg:w-[52%]"
        eyebrow="Growth & Onboarding"
        title="Invites"
        description={
          <>
            Invite links expire after 7 days and can only be used once.{" "}
            {entryFees.enabled
              ? `Client entry fee: ₹${entryFees.client.toLocaleString("en-IN")} · Admin + client: ₹${entryFees.admin.toLocaleString("en-IN")}.`
              : "Entry fees are currently waived."}
          </>
        }
        actions={
          <>
            {effectiveRoleOptions.includes("client") && (
              <button
                type="button"
                onClick={openClientDialog}
                disabled={creating !== null}
                className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#12682c] text-white text-xs font-bold shadow-lg shadow-emerald-950/20 hover:bg-[#0d5022] disabled:opacity-50 transition-all cursor-pointer"
              >
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                </svg>
                <span>
                  Client invite{entryFees.enabled ? ` (₹${entryFees.client.toLocaleString("en-IN")})` : ""}
                </span>
              </button>
            )}
            {effectiveRoleOptions.includes("admin") && (
              <button
                type="button"
                onClick={() => createInvite("admin")}
                disabled={creating !== null}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-full bg-surface/95 border border-emerald-200 dark:border-border text-[#146c2e] dark:text-emerald-400 text-xs font-bold shadow-xs hover:bg-primary-soft disabled:opacity-50 transition-colors cursor-pointer"
              >
                {creating === "admin" ? (
                  <span className="w-4 h-4 rounded-full border-2 border-border border-t-primary animate-spin" />
                ) : (
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                  </svg>
                )}
                <span>
                  Admin + client invite{entryFees.enabled ? ` (₹${entryFees.admin.toLocaleString("en-IN")})` : ""}
                </span>
              </button>
            )}
          </>
        }
      />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {list.status === "loading" && displayInvites.length === 0 && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading invites</span>
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      )}

      {list.status === "error" && displayInvites.length === 0 && (
        <ErrorState title="Couldn't load invites" message={list.error} onRetry={fetchInvites} />
      )}

      {list.status === "ready" && displayInvites.length === 0 && (
        <EmptyState
          title="No invites yet"
          description="Create a client or admin invite link using the buttons above."
        />
      )}

      {/* Table Card */}
      {displayInvites.length > 0 && (
      <div className="sw-admin-invites-card">
        <div className="overflow-x-auto sw-scroll">
          <table className="sw-admin-invites-table">
            <thead className="sw-admin-invites-thead">
              <tr>
                <th className="sw-admin-invites-th">{t("Token")}</th>
                <th className="sw-admin-invites-th">{t("Role")}</th>
                <th className="sw-admin-invites-th">{t("Created by")}</th>
                <th className="sw-admin-invites-th">{t("Status & Member")}</th>
                <th className="sw-admin-invites-th">{t("Sponsor")}</th>
                <th className="sw-admin-invites-th text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {displayInvites.map((i) => {
                const consumedMs = toMillis(i.consumedAt);
                const consumedDate = consumedMs ? inviteDateLabel(consumedMs) : null;
                const expiresMs = toMillis(i.expiresAt);
                const expiresDate = expiresMs ? inviteDateLabel(expiresMs) : null;

                return (
                  <tr key={i.token} className="sw-admin-invites-tr">
                    <td className="sw-admin-invites-td">
                      <span
                        className="sw-admin-invites-token-pill"
                        title={`Full token: ${i.token}`}
                      >
                        {i.token.length > 8 ? `${i.token.slice(0, 8)}...` : i.token}
                      </span>
                    </td>
                    <td className="sw-admin-invites-td">
                      <div className="flex flex-col gap-0.5 items-start">
                        {i.role === "admin" ? (
                          <span className="sw-admin-invites-role-admin">
                            Admin + client
                          </span>
                        ) : (
                          <span className="sw-admin-invites-role-client">
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                            </svg>
                            Client
                          </span>
                        )}
                        {entryFees.enabled && (
                          <span className="text-meta text-text-muted tabular-nums">
                            ₹{i.role === "admin" ? entryFees.admin.toLocaleString("en-IN") : entryFees.client.toLocaleString("en-IN")} {t("entry fee")}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="sw-admin-invites-td">
                      <div className="flex flex-col gap-0.5 items-start">
                        <span className="text-body font-medium text-text">
                          {i.createdByName || (i.createdBy ? (i.createdBy === user?.uid ? "You" : "Admin") : "—")}
                        </span>
                        {i.createdByStatus && (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <Badge variant={i.createdByStatus === "suspended" ? "danger" : "platinum"} size="sm">
                              {i.createdByStatus === "suspended" ? t("Suspended") : t("Active")}
                            </Badge>
                            {i.createdByRole && (
                              <span className="text-meta text-text-muted capitalize">
                                {i.createdByRole}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="sw-admin-invites-td">
                      {i.status === "consumed" ? (
                        <div className="flex flex-col items-start gap-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="sw-admin-invites-status-joined">Joined</span>
                            {i.consumedByStatus && (
                              <Badge variant={i.consumedByStatus === "suspended" ? "danger" : "success"} size="sm">
                                {i.consumedByStatus === "suspended" ? t("Suspended") : t("Active")}
                              </Badge>
                            )}
                          </div>
                          <div className="flex flex-col mt-0.5">
                            <span className="text-xs font-semibold text-text">
                              {i.consumedByName || "A member"}
                            </span>
                            {i.consumedByEmail && (
                              <span className="text-meta text-text-secondary truncate max-w-48">
                                {i.consumedByEmail}
                              </span>
                            )}
                          </div>
                          {consumedDate && (
                            <span className="text-meta text-text-secondary">
                              Joined {consumedDate}
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="flex flex-col items-start gap-0.5">
                          <span className="sw-admin-invites-status-pending">
                            {i.status === "pending" ? "Pending" : i.status ?? "unknown"}
                          </span>
                          <span className="text-meta text-text-muted mt-0.5">
                            Not joined yet
                          </span>
                          {i.status === "pending" && expiresDate && (
                            <span className="text-meta text-text-secondary">
                              Expires {expiresDate}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="sw-admin-invites-td">
                      <div className="flex flex-col gap-0.5 items-start">
                        <span className="font-normal text-sm text-text">{i.sponsorName || "—"}</span>
                        {i.sponsorStatus && i.sponsorName !== "Swaraj Agrotech" && (
                          <Badge variant={i.sponsorStatus === "suspended" ? "danger" : "platinum"} size="sm">
                            {i.sponsorStatus === "suspended" ? t("Suspended") : t("Active")}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="sw-admin-invites-td text-right">
                      {i.status === "pending" ? (
                        <div className="flex items-center justify-end gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copyLink(i.token);
                              setToast(ok ? "Invite link copied." : "Couldn't copy — copy it from the address bar instead.");
                            }}
                            className="sw-admin-invites-btn-copy"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                            </svg>
                            <span>Copy link</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(i)}
                            className="sw-admin-invites-btn-delete"
                          >
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                            </svg>
                            <span>Delete</span>
                          </button>
                        </div>
                      ) : i.consumedByName ? (
                        <Link
                          href={`/admin/users?q=${encodeURIComponent(i.consumedByName)}`}
                          className="text-meta text-primary hover:underline font-medium"
                        >
                          View member
                        </Link>
                      ) : (
                        <span className="text-text-muted text-sm font-normal">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {list.status === "ready" && invites.length > 0 && (
        <LoadMore
          hasMore={list.nextCursor !== null}
          loading={list.loadingMore}
          error={list.moreError}
          announcement={list.announcement}
          onLoadMore={list.loadMore}
          label="Load more invites"
        />
      )}

      {/* Client invite: choose the sponsor (B6c, option C) */}
      <Modal
        isOpen={clientDialog}
        onClose={closeClientDialog}
        dismissible={creating === null}
        title="Create a client invite"
        description="The person who joins through this link gets the sponsor you choose."
        actions={
          <>
            <Button variant="ghost" onClick={closeClientDialog} disabled={creating !== null}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => createInvite("client")} loading={creating === "client"}>
              Create invite
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 mt-2">
          <div className="p-3 bg-surface-subtle border border-border rounded-md">
            <span className="text-meta text-text-secondary block mb-1">Selected Sponsor:</span>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium text-body text-text">{sponsor ? sponsor.label : defaultSponsorLabel}</span>
              {sponsor?.status && (
                <Badge variant={sponsor.status === "active" ? "success" : "danger"} size="sm">
                  {sponsor.status === "active" ? "Active" : "Suspended"}
                </Badge>
              )}
            </div>
          </div>

          <div className="relative">
            <Input
              type="search"
              label="Find a client"
              placeholder="Name, email or user id"
              value={sponsorSearch}
              onChange={(e) => setSponsorSearch(e.target.value)}
              autoComplete="off"
              helperText={
                sponsorSearch.trim().length > 0 && sponsorSearch.trim().length < SEARCH_MIN_LENGTH
                  ? "Type at least 2 characters"
                  : undefined
              }
            />
            {sponsorHits.status === "loading" && <FieldSpinner />}
          </div>

          <div
            role="radiogroup"
            aria-label="Sponsor"
            aria-busy={sponsorHits.status === "loading" || undefined}
            className="flex flex-col gap-1 max-h-60 overflow-y-auto sw-scroll border border-border rounded-md p-1"
          >
            <label className="flex items-center gap-3 min-h-11 px-2 rounded-sm cursor-pointer text-body text-text hover:bg-surface-muted">
              <input
                type="radio"
                name="sw-invite-sponsor"
                checked={sponsor === null}
                onChange={() => setSponsor(null)}
                className="w-4 h-4 accent-primary"
              />
              <span>{defaultSponsorLabel}</span>
            </label>

            {sponsor && (
              <label className="flex items-center gap-3 min-h-11 px-2 rounded-sm cursor-pointer text-body text-text hover:bg-surface-muted bg-surface-subtle">
                <input type="radio" name="sw-invite-sponsor" checked readOnly className="w-4 h-4 accent-primary" />
                <span className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="block truncate font-medium">{sponsor.label}</span>
                    {sponsor.status && (
                      <Badge variant={sponsor.status === "active" ? "success" : "danger"} size="sm">
                        {sponsor.status === "active" ? "Active" : "Suspended"}
                      </Badge>
                    )}
                  </div>
                  <span className="block text-meta text-text-muted">Chosen sponsor</span>
                </span>
              </label>
            )}

            {sponsorOptions.map((c) => (
              <label
                key={c.uid}
                className="flex items-center gap-3 min-h-11 px-2 rounded-sm cursor-pointer text-body text-text hover:bg-surface-muted"
              >
                <input
                  type="radio"
                  name="sw-invite-sponsor"
                  checked={false}
                  onChange={() => setSponsor({ uid: c.uid, label: c.name || c.email || c.uid, status: c.status })}
                  className="w-4 h-4 accent-primary"
                />
                <span className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="block truncate font-medium">{c.name || c.uid}</span>
                    {c.status && (
                      <Badge variant={c.status === "active" ? "success" : "danger"} size="sm">
                        {c.status === "active" ? "Active" : "Suspended"}
                      </Badge>
                    )}
                  </div>
                  {c.email && <span className="block text-meta text-text-muted truncate">{c.email}</span>}
                </span>
              </label>
            ))}

            {sponsorHits.status === "idle" && (
              <p className="m-0 p-3 text-meta text-text-muted">Search for a client by name, email or user id.</p>
            )}
            {sponsorHits.status === "ready" && sponsorOptions.length === 0 && (
              <p className="m-0 p-3 text-body text-text-secondary">No clients match &apos;{sponsorHits.forQuery}&apos;</p>
            )}
            {sponsorHits.status === "ready" && sponsorHits.more && (
              <p className="m-0 p-3 text-meta text-text-muted">More clients match — refine your search.</p>
            )}
            {sponsorHits.status === "error" && (
              <div role="alert" className="flex flex-wrap items-center gap-2 p-3 text-body text-danger">
                <span>Couldn&apos;t search clients.</span>
                <Button variant="ghost" size="sm" onClick={sponsorHits.retry} className="min-h-11 md:min-h-0">
                  Retry
                </Button>
              </div>
            )}
          </div>

          {dialogError && (
            <p role="alert" className="m-0 text-body text-danger">
              {dialogError}
            </p>
          )}
        </div>
      </Modal>

      <Modal
        isOpen={deleteTarget !== null}
        onClose={() => {
          if (deleting) return; // M5.1c §4.2: never abandon a delete in flight
          setDeleteTarget(null);
          setModalError("");
        }}
        dismissible={!deleting}
        title="Delete this invite?"
        description={
          deleteTarget
            ? `The link will stop working immediately. Anyone who already has it won't be able to sign up.`
            : undefined
        }
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setDeleteTarget(null);
                setModalError("");
              }}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDelete} loading={deleting}>
              Delete invite
            </Button>
          </>
        }
      >
        {modalError && (
          <p role="alert" className="m-0 mt-3 text-body text-danger">
            {modalError}
          </p>
        )}
      </Modal>
    </div>
  );
}
