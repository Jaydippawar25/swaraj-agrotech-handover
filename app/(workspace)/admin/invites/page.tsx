"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";
import { useLanguage } from "@/components/LanguageProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Toast } from "@/components/ui/Toast";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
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

/**
 * Invites (M5.1b §7.8).
 *
 * The invite APIs, the invite document shape and the /invite/{token} signup flow
 * are unchanged. What changes here is UI only:
 *   - the role buttons come from `inviteRoleOptions(roles)`, so a plain Admin is
 *     never shown an "Admin invite" option;
 *   - "copied" is a Toast, and delete is a Modal — no alert()/confirm() (I-27).
 *
 * Hiding the Admin option is a convenience, not a control: the API independently
 * enforces SI-2 (never `superadmin`) and SI-3 (only a Superadmin may create an
 * `admin` invite), and still returns 403 if called directly.
 *
 * M6.1 B6c (plan R8, option C): a client invite opens a dialog with a Sponsor
 * field on the B6 user search (`role=client`). The default is "You" for a
 * client-capable creator, otherwise "Swaraj Agrotech (no sponsor)" — the D2
 * rule, applied by the server when no `sponsorId` is sent. The chosen name is
 * shown before creating; the server's INVALID_SPONSOR is shown inline. Admin
 * invites have no sponsor, so they keep the one-click button and no field.
 *
 * M6.4 E1 (decision 1, UX §2.1): an invite's `role: "admin"` now signs up as
 * Admin + client (`["admin","client"]`), still with no sponsor (plan §7 Q16).
 * The button, the toast and the list badge say "Admin + client"; the stored
 * invite is unchanged.
 */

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

type LoadState = "loading" | "ready" | "error";

interface ChosenSponsor {
  uid: string;
  label: string;
  status?: string | null;
}

function FieldSpinner() {
  return (
    <span
      aria-hidden="true"
      className="absolute right-3 bottom-3 w-4 h-4 rounded-full border-2 border-border border-t-primary animate-[sw-spin_700ms_linear_infinite]"
    />
  );
}

const ROLE_LABEL: Record<"client" | "admin", string> = {
  client: "Client invite",
  admin: "Admin + client invite",
};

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
  const loadState: LoadState = list.status;
  const error = list.error;
  const fetchInvites = list.reload;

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
    if (!user) return;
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
    if (!user || !deleteTarget) return;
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
    <div className="w-full">
      <PageHeader
        title="Invites"
        description="Invite links expire after 7 days and can only be used once."
        action={
          roleOptions.length > 0 ? (
            <div className="flex flex-col gap-1">
              <div className="flex gap-2 flex-wrap">
                {roleOptions.map((role, index) => {
                  const feeText = entryFees.enabled
                    ? role === "client"
                      ? ` (₹${entryFees.client})`
                      : ` (₹${entryFees.admin})`
                    : "";
                  return (
                    <Button
                      key={role}
                      variant={index === 0 ? "primary" : "outline"}
                      loading={role === "admin" && creating === role}
                      disabled={creating !== null && !(role === "admin" && creating === role)}
                      onClick={() => (role === "client" ? openClientDialog() : createInvite(role))}
                      aria-describedby={role === "admin" ? "admin-invite-helper" : undefined}
                    >
                      {ROLE_LABEL[role]}{feeText}
                    </Button>
                  );
                })}
              </div>
              <p id="admin-invite-helper" className="m-0 text-meta text-text-secondary">
                {entryFees.enabled
                  ? `Client entry fee: ₹${entryFees.client.toLocaleString("en-IN")} · Admin + client entry fee: ₹${entryFees.admin.toLocaleString("en-IN")}`
                  : "Entry fees are currently waived."}
              </p>
            </div>
          ) : undefined
        }
      />

      {toast && <Toast isOpen title={toast} onClose={() => setToast(null)} />}

      {loadState === "loading" && (
        <div className="flex flex-col gap-2" aria-busy="true">
          <span className="sr-only">Loading invites</span>
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      )}

      {loadState === "error" && (
        <ErrorState title="Couldn't load invites" message={error} onRetry={fetchInvites} />
      )}

      {loadState === "ready" && invites.length === 0 && (
        <EmptyState
          title="No invites yet"
          description="Create an invite link and send it to the person joining."
        />
      )}

      {loadState === "ready" && invites.length > 0 && (
        <Table>
          <Thead>
            <Tr>
              <Th>{t("Token")}</Th>
              <Th>{t("Role")}</Th>
              <Th>{t("Created by")}</Th>
              <Th>{t("Status & Member")}</Th>
              <Th>{t("Sponsor")}</Th>
              <Th align="right">{t("Actions")}</Th>
            </Tr>
          </Thead>
          <Tbody>
            {invites.map((i) => {
              const consumedMs = toMillis(i.consumedAt);
              const consumedDate = consumedMs ? inviteDateLabel(consumedMs) : null;
              const expiresMs = toMillis(i.expiresAt);
              const expiresDate = expiresMs ? inviteDateLabel(expiresMs) : null;

              return (
                <Tr key={i.token}>
                  <Td label={t("Token")}>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="font-mono text-meta font-medium text-text bg-surface-subtle px-2 py-0.5 rounded border border-border inline-block select-all"
                        title={`Full token: ${i.token}`}
                      >
                        {i.token.length > 12 ? `${i.token.slice(0, 8)}…` : i.token}
                      </span>
                    </div>
                  </Td>
                  <Td label={t("Role")}>
                    <div className="flex flex-col gap-0.5 items-start">
                      <Badge variant={i.role === "admin" ? "silver" : "success"}>
                        {INVITE_ROLE_NAME[i.role === "admin" ? "admin" : "client"]}
                      </Badge>
                      {entryFees.enabled && (
                        <span className="text-[11px] text-text-muted tabular-nums">
                          ₹{i.role === "admin" ? entryFees.admin.toLocaleString("en-IN") : entryFees.client.toLocaleString("en-IN")} {t("entry fee")}
                        </span>
                      )}
                    </div>
                  </Td>
                  <Td label={t("Created by")}>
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
                  </Td>
                  <Td label={t("Status & Member")}>
                    {i.status === "consumed" ? (
                      <div className="flex flex-col gap-1 items-start">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge variant="success">Joined</Badge>
                          {i.consumedByStatus ? (
                            <Badge variant={i.consumedByStatus === "suspended" ? "danger" : "success"} size="sm">
                              {i.consumedByStatus === "suspended" ? t("Suspended") : t("Active")}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex flex-col mt-0.5">
                          <span className="text-body font-medium text-text">
                            {i.consumedByName || "A member"}
                          </span>
                          {i.consumedByEmail && (
                            <span className="text-meta text-text-secondary truncate max-w-[200px]">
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
                      <div className="flex flex-col gap-1 items-start">
                        <div className="flex items-center gap-1.5">
                          <Badge variant={i.status === "pending" ? "warning" : "platinum"}>
                            {i.status ?? "unknown"}
                          </Badge>
                        </div>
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
                  </Td>
                  <Td label={t("Sponsor")}>
                    <div className="flex flex-col gap-0.5 items-start">
                      <span className="text-body font-medium text-text">{i.sponsorName || "—"}</span>
                      {i.sponsorStatus && i.sponsorName !== "Swaraj Agrotech" && (
                        <div className="mt-0.5">
                          <Badge variant={i.sponsorStatus === "suspended" ? "danger" : "platinum"} size="sm">
                            {i.sponsorStatus === "suspended" ? t("Suspended") : t("Active")}
                          </Badge>
                        </div>
                      )}
                    </div>
                  </Td>
                  <Td label={t("Actions")} align="right">
                    {i.status === "pending" ? (
                      <span className="flex gap-2 justify-end flex-wrap">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const ok = await copyLink(i.token);
                            setToast(ok ? "Invite link copied." : "Couldn't copy — copy it from the address bar instead.");
                          }}
                        >
                          Copy link
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setDeleteTarget(i)}>
                          Delete
                        </Button>
                      </span>
                    ) : (
                      <span className="flex gap-2 justify-end items-center">
                        {i.consumedByName ? (
                          <Link
                            href={`/admin/users?q=${encodeURIComponent(i.consumedByName)}`}
                            className="text-meta text-primary hover:underline font-medium"
                          >
                            View member
                          </Link>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </span>
                    )}
                  </Td>
                </Tr>
              );
            })}
          </Tbody>
        </Table>
      )}

      {loadState === "ready" && invites.length > 0 && (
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
