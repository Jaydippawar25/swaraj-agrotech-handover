"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import {
  DEFAULT_LEAD_SOURCES,
  LEAD_TIME_RANGES,
  channelBreakdown,
  filterLeadRecords,
  isDefaultSource,
  summarizeLeadRecords,
  todayDateString,
  type LeadRecord,
  type LeadTimeRange,
} from "@/lib/leads/lead-records";

function formatINR(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateDisplay(dateStr: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || "—";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function sourceBadgeClass(source: string): string {
  const s = source.toLowerCase();
  if (s === "indiamart") return "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-300/70 dark:border-amber-500/30";
  if (s === "instagram") return "bg-pink-500/15 text-pink-800 dark:text-pink-300 border-pink-300/70 dark:border-pink-500/30";
  if (s === "youtube") return "bg-red-500/15 text-red-800 dark:text-red-300 border-red-300/70 dark:border-red-500/30";
  if (s === "facebook") return "bg-sky-500/15 text-sky-800 dark:text-sky-300 border-sky-300/70 dark:border-sky-500/30";
  if (s === "whatsapp") return "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300/70 dark:border-emerald-500/30";
  return "bg-indigo-500/15 text-indigo-800 dark:text-indigo-300 border-indigo-300/70 dark:border-indigo-500/30";
}

function csvCell(val: string | number): string {
  const s = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export default function AdminLeadsPage() {
  const { user } = useAuth();

  const [sources, setSources] = useState<string[]>([...DEFAULT_LEAD_SOURCES]);
  const [records, setRecords] = useState<LeadRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Active filters
  const [selectedSource, setSelectedSource] = useState<string>("All");
  const [timeRange, setTimeRange] = useState<LeadTimeRange>("last_month");
  const [search, setSearch] = useState("");

  // Quick Entry Form state
  const [formSource, setFormSource] = useState<string>(DEFAULT_LEAD_SOURCES[0]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pincode, setPincode] = useState("");
  const [purchaseAmount, setPurchaseAmount] = useState("");
  const [leadDate, setLeadDate] = useState(() => todayDateString());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Inline custom source creator
  const [addingSource, setAddingSource] = useState(false);
  const [newSourceName, setNewSourceName] = useState("");
  const [savingSource, setSavingSource] = useState(false);
  const [sourceError, setSourceError] = useState("");

  // Inline quick purchase amount editor
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [quickEditAmount, setQuickEditAmount] = useState("");
  const [quickSaving, setQuickSaving] = useState(false);

  // Edit full record modal
  const [editing, setEditing] = useState<LeadRecord | null>(null);
  const [editSource, setEditSource] = useState("");
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPincode, setEditPincode] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<LeadRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/leads", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const body = (await res.json().catch(() => ({}))) as {
        sources?: string[];
        records?: LeadRecord[];
        error?: string;
      };
      if (!res.ok) throw new Error(body.error || "Couldn't load lead records.");
      const loadedSources = body.sources && body.sources.length > 0 ? body.sources : [...DEFAULT_LEAD_SOURCES];
      setSources(loadedSources);
      setRecords(body.records ?? []);
      setFormSource((prev) => (loadedSources.includes(prev) ? prev : loadedSources[0]));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Couldn't load lead records.");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) await loadData();
    })();
    return () => {
      cancelled = true;
    };
  }, [user, loadData]);

  // Records filtered only by time range (used for per-source badge counts & breakdown strip)
  const timeFilteredAll = useMemo(
    () => filterLeadRecords(records, { source: "All", range: timeRange }),
    [records, timeRange]
  );

  // Records filtered by source + time range + search (used for KPI totals & table)
  const filteredRecords = useMemo(
    () => filterLeadRecords(records, { source: selectedSource, range: timeRange, search }),
    [records, selectedSource, timeRange, search]
  );

  const summary = useMemo(() => summarizeLeadRecords(filteredRecords), [filteredRecords]);
  const breakdown = useMemo(() => channelBreakdown(timeFilteredAll, sources), [timeFilteredAll, sources]);

  const sourceCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of timeFilteredAll) {
      const k = r.source.toLowerCase();
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [timeFilteredAll]);

  const activeRangeLabel = LEAD_TIME_RANGES.find((t) => t.key === timeRange)?.label ?? "All Time";

  const handleAddSource = async () => {
    if (!user) return;
    const trimmed = newSourceName.trim();
    if (!trimmed) {
      setSourceError("Enter a source name.");
      return;
    }
    setSavingSource(true);
    setSourceError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/leads/sources", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: trimmed }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        sources?: string[];
        source?: string;
        added?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(body.error || "Couldn't add lead source.");
      if (body.sources) setSources(body.sources);
      if (body.source) setFormSource(body.source);
      setNewSourceName("");
      setAddingSource(false);
      setToast(body.added ? `Added source "${body.source}".` : `Selected "${body.source}".`);
    } catch (err: unknown) {
      setSourceError(err instanceof Error ? err.message : "Couldn't add lead source.");
    } finally {
      setSavingSource(false);
    }
  };

  const handleRemoveSource = async (src: string) => {
    if (!user || isDefaultSource(src)) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/leads/sources", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: src }),
      });
      const body = (await res.json().catch(() => ({}))) as { sources?: string[]; error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't remove source.");
      const next = body.sources ?? sources.filter((s) => s !== src);
      setSources(next);
      if (selectedSource.toLowerCase() === src.toLowerCase()) setSelectedSource("All");
      if (formSource.toLowerCase() === src.toLowerCase()) setFormSource(next[0] ?? DEFAULT_LEAD_SOURCES[0]);
      setToast(`Removed source "${src}".`);
    } catch (err: unknown) {
      setToast(err instanceof Error ? err.message : "Couldn't remove source.");
    }
  };

  const handleCreateRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setFormError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          source: formSource,
          name,
          phone,
          pincode,
          purchaseAmount,
          leadDate,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        record?: LeadRecord;
        sources?: string[];
        error?: string;
      };
      if (!res.ok || !body.record) throw new Error(body.error || "Couldn't save lead record.");
      setRecords((prev) =>
        [body.record!, ...prev].sort((a, b) => b.leadDateMs - a.leadDateMs || b.createdAtMs - a.createdAtMs)
      );
      if (body.sources) setSources(body.sources);
      setName("");
      setPhone("");
      setPincode("");
      setPurchaseAmount("");
      setToast(`Saved ${body.record.source} record for ${body.record.name}.`);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Couldn't save lead record.");
    } finally {
      setSaving(false);
    }
  };

  const saveQuickAmount = async (id: string) => {
    if (!user) return;
    setQuickSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/leads/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ purchaseAmount: quickEditAmount }),
      });
      const body = (await res.json().catch(() => ({}))) as { record?: LeadRecord; error?: string };
      if (!res.ok || !body.record) throw new Error(body.error || "Couldn't update amount.");
      setRecords((prev) => prev.map((r) => (r.id === id ? body.record! : r)));
      setQuickEditId(null);
      setToast("Purchase amount updated.");
    } catch (err: unknown) {
      setToast(err instanceof Error ? err.message : "Couldn't update amount.");
    } finally {
      setQuickSaving(false);
    }
  };

  const openEdit = (rec: LeadRecord) => {
    setEditing(rec);
    setEditSource(rec.source);
    setEditName(rec.name);
    setEditPhone(rec.phone);
    setEditPincode(rec.pincode);
    setEditAmount(rec.purchaseAmount > 0 ? String(rec.purchaseAmount) : "");
    setEditDate(rec.leadDate);
    setEditError("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !editing) return;
    setEditSaving(true);
    setEditError("");
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/leads/${encodeURIComponent(editing.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          source: editSource,
          name: editName,
          phone: editPhone,
          pincode: editPincode,
          purchaseAmount: editAmount,
          leadDate: editDate,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        record?: LeadRecord;
        sources?: string[];
        error?: string;
      };
      if (!res.ok || !body.record) throw new Error(body.error || "Couldn't update record.");
      setRecords((prev) =>
        prev
          .map((r) => (r.id === editing.id ? body.record! : r))
          .sort((a, b) => b.leadDateMs - a.leadDateMs || b.createdAtMs - a.createdAtMs)
      );
      if (body.sources) setSources(body.sources);
      setEditing(null);
      setToast("Record updated.");
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : "Couldn't update record.");
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!user || !deleteTarget) return;
    setDeleting(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/admin/leads/${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't delete record.");
      setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setDeleteTarget(null);
      setToast("Record deleted.");
    } catch (err: unknown) {
      setToast(err instanceof Error ? err.message : "Couldn't delete record.");
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ["Source", "Name", "Phone Number", "Pincode", "Purchase Amount (INR)", "Date"];
    const lines = [
      headers.map(csvCell).join(","),
      ...filteredRecords.map((r) =>
        [r.source, r.name, r.phone, r.pincode, r.purchaseAmount, r.leadDate].map(csvCell).join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeSrc = selectedSource.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.download = `swaraj-leads-${safeSrc}-${timeRange}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const editSourceOptions = useMemo(() => {
    if (!editing || sources.some((s) => s.toLowerCase() === editing.source.toLowerCase())) return sources;
    return [...sources, editing.source];
  }, [sources, editing]);

  return (
    <div className="w-full flex flex-col gap-5 pb-12 animate-[sw-fade-in_220ms_ease-out]">
      <AdminHeroBanner
        bgImage="/images/heroes/hero-leads.jpg"
        bgPosition="object-center"
        bgFrameClass="w-[64%] sm:w-[54%] lg:w-[46%]"
        eyebrow="Internal Record-Keeping"
        title="Lead Source &"
        accentWord="Sales Record"
        description="Log daily inquiries, calls, and purchases by channel. Compare revenue across IndiaMART, Instagram, YouTube, Facebook, and custom sources."
        actions={
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredRecords.length === 0}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-full bg-surface/95 border border-emerald-200 dark:border-border text-[#146c2e] dark:text-emerald-400 text-xs font-bold shadow-xs hover:bg-primary-soft disabled:opacity-50 cursor-pointer transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export CSV
          </button>
        }
      />

      {/* Horizontal KPI Summary Cards — dynamic for selected Source + Time Range */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight">
              {summary.totalLeads.toLocaleString("en-IN")}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">
              Total Leads ({selectedSource})
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight truncate">
              {formatINR(summary.totalRevenue)}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5 truncate">
              Total Purchase · {activeRangeLabel}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-400">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight">
              {summary.buyersCount.toLocaleString("en-IN")}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">Converted Buyers</div>
          </div>
        </div>

        <div className="flex items-center gap-3.5 rounded-2xl border border-border bg-surface px-5 py-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)]">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-text tabular-nums leading-tight">
              {summary.pendingCount.toLocaleString("en-IN")}
            </div>
            <div className="text-xs font-medium text-text-secondary mt-0.5">No Purchase Yet</div>
          </div>
        </div>
      </div>

      {/* Fast Daily Data Entry Form */}
      <section className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_10px_28px_-14px_rgba(18,104,44,0.14)]">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#12682c] via-emerald-400 to-lime-400" aria-hidden="true" />
        <div className="px-5 py-4 border-b border-border bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-sm font-extrabold text-text">Record a Lead / Purchase</h2>
            <p className="m-0 mt-0.5 text-xs text-text-secondary">
              Fast entry for daily calls &amp; inquiries. Leave Purchase Amount blank or 0 if not purchased yet.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              setAddingSource((v) => !v);
              setSourceError("");
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full border border-emerald-300 dark:border-emerald-500/30 bg-surface text-xs font-bold text-[#146c2e] dark:text-emerald-400 hover:bg-primary-soft cursor-pointer transition-colors"
          >
            {addingSource ? "Close" : "+ Add Custom Source"}
          </button>
        </div>

        {/* Inline Add Custom Source Bar */}
        {addingSource && (
          <div className="px-5 py-3.5 border-b border-border bg-primary-soft/45 flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[200px] max-w-sm">
              <Input
                label="New custom source name"
                placeholder="e.g. WhatsApp, Walk-in, Referral"
                value={newSourceName}
                onChange={(e) => {
                  setNewSourceName(e.target.value);
                  if (sourceError) setSourceError("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleAddSource();
                  }
                }}
                disabled={savingSource}
              />
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void handleAddSource()}
              disabled={savingSource || !newSourceName.trim()}
              className="rounded-full! px-5! h-10! bg-[#12682c]! hover:bg-[#0d5022]! text-white!"
            >
              {savingSource ? "Adding..." : "Add Source"}
            </Button>
            {sourceError && <span className="text-xs font-medium text-danger">{sourceError}</span>}
          </div>
        )}

        <form onSubmit={handleCreateRecord} className="p-5 flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3.5 items-end">
            <Select
              label="Lead Source *"
              value={formSource}
              onChange={(e) => setFormSource(e.target.value)}
              disabled={saving}
            >
              {sources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </Select>

            <Input
              label="Name *"
              placeholder="Customer name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (formError) setFormError("");
              }}
              required
              disabled={saving}
            />

            <Input
              label="Phone Number *"
              placeholder="e.g. 9876543210"
              inputMode="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                if (formError) setFormError("");
              }}
              required
              disabled={saving}
            />

            <Input
              label="Pincode"
              placeholder="e.g. 416101"
              inputMode="numeric"
              value={pincode}
              onChange={(e) => {
                setPincode(e.target.value);
                if (formError) setFormError("");
              }}
              disabled={saving}
            />

            <Input
              label="Purchase Amount (₹)"
              placeholder="0 if pending"
              inputMode="decimal"
              value={purchaseAmount}
              onChange={(e) => {
                setPurchaseAmount(e.target.value);
                if (formError) setFormError("");
              }}
              disabled={saving}
              className="tabular-nums"
            />

            <Input
              label="Date"
              type="date"
              value={leadDate}
              onChange={(e) => setLeadDate(e.target.value)}
              disabled={saving}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {formError ? (
              <span role="alert" className="text-xs font-semibold text-danger">
                {formError}
              </span>
            ) : (
              <span className="text-xs text-text-secondary">
                Tip: Selected source and date stay ready so you can log back-to-back calls quickly.
              </span>
            )}

            <Button
              type="submit"
              variant="primary"
              disabled={saving || !name.trim() || !phone.trim()}
              className="rounded-full! px-6! bg-[#12682c]! hover:bg-[#0d5022]! text-white! font-bold! shadow-md shadow-emerald-950/20"
            >
              {saving ? "Saving..." : "+ Save Record"}
            </Button>
          </div>
        </form>
      </section>

      {/* Filters Toolbar: Source Pills + Time-Range Segmented Control + Search */}
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-[0_6px_22px_-12px_rgba(18,104,44,0.10)] flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Source Filter Pills */}
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Filter by lead source">
            <button
              type="button"
              role="tab"
              aria-selected={selectedSource === "All"}
              onClick={() => setSelectedSource("All")}
              className={`inline-flex items-center gap-2 h-9 px-4 rounded-full text-xs font-bold border cursor-pointer transition-all ${
                selectedSource === "All"
                  ? "bg-[#12682c] text-white border-[#12682c] shadow-sm"
                  : "bg-surface text-text-secondary border-border hover:bg-surface-muted hover:text-text"
              }`}
            >
              <span>All</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                  selectedSource === "All" ? "bg-white/20 text-white" : "bg-surface-muted text-text-secondary"
                }`}
              >
                {timeFilteredAll.length}
              </span>
            </button>

            {sources.map((src) => {
              const active = selectedSource.toLowerCase() === src.toLowerCase();
              const count = sourceCounts.get(src.toLowerCase()) ?? 0;
              const custom = !isDefaultSource(src);
              return (
                <div
                  key={src}
                  className={`inline-flex items-center h-9 rounded-full border transition-all ${
                    active
                      ? "bg-[#12682c] text-white border-[#12682c] shadow-sm"
                      : "bg-surface text-text-secondary border-border hover:bg-surface-muted hover:text-text"
                  }`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedSource(src)}
                    className="inline-flex items-center gap-2 h-full px-3.5 text-xs font-bold bg-transparent border-none text-inherit cursor-pointer"
                  >
                    <span>{src}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                        active ? "bg-white/20 text-white" : "bg-surface-muted text-text-secondary"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                  {custom && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveSource(src)}
                      title={`Remove custom source "${src}"`}
                      aria-label={`Remove custom source ${src}`}
                      className={`mr-1.5 h-5 w-5 rounded-full inline-flex items-center justify-center text-xs bg-transparent border-none cursor-pointer transition-colors ${
                        active ? "text-white/80 hover:bg-white/20 hover:text-white" : "text-text-muted hover:bg-danger/15 hover:text-danger"
                      }`}
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Time-Range Segmented Filter */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-full border border-border bg-surface-muted p-1">
            {LEAD_TIME_RANGES.map((tr) => {
              const active = timeRange === tr.key;
              return (
                <button
                  key={tr.key}
                  type="button"
                  onClick={() => setTimeRange(tr.key)}
                  className={`h-8 px-3.5 rounded-full text-xs font-bold border-none cursor-pointer transition-all whitespace-nowrap ${
                    active
                      ? "bg-[#12682c] text-white shadow-xs"
                      : "bg-transparent text-text-secondary hover:text-text hover:bg-surface/70"
                  }`}
                >
                  {tr.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search & Channel Revenue Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="relative w-full sm:w-80">
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              placeholder="Search name, phone, pincode..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9.5 pl-9.5 pr-3.5 rounded-full border border-border bg-surface-muted/40 text-xs font-medium text-text placeholder:text-text-muted outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="text-xs font-medium text-text-secondary tabular-nums">
            Showing <strong className="text-text">{filteredRecords.length}</strong>{" "}
            {filteredRecords.length === 1 ? "record" : "records"} ·{" "}
            <strong className="text-primary">{formatINR(summary.totalRevenue)}</strong> total revenue
          </div>
        </div>
      </div>

      {/* Channel Revenue Comparison Strip (shown when viewing "All") */}
      {selectedSource === "All" && breakdown.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
          {breakdown.map((ch) => (
            <button
              key={ch.source}
              type="button"
              onClick={() => setSelectedSource(ch.source)}
              className="text-left rounded-2xl border border-border bg-surface p-3.5 shadow-[0_4px_14px_-10px_rgba(18,104,44,0.12)] hover:border-primary/45 hover:-translate-y-0.5 transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${sourceBadgeClass(ch.source)}`}>
                  {ch.source}
                </span>
                <span className="text-[11px] font-semibold text-text-muted tabular-nums">
                  {ch.leads} {ch.leads === 1 ? "lead" : "leads"}
                </span>
              </div>
              <div className="mt-2.5 text-base font-extrabold text-text tabular-nums">
                {formatINR(ch.revenue)}
              </div>
              <div className="text-[11px] text-text-secondary tabular-nums">
                {ch.buyers} {ch.buyers === 1 ? "buyer" : "buyers"} · {activeRangeLabel}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Records Table */}
      {loading ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-14 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </div>
      ) : error ? (
        <div role="alert" className="rounded-2xl border border-danger/30 bg-surface p-6 text-center">
          <p className="m-0 text-sm font-semibold text-danger">{error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void loadData()} className="mt-3 rounded-full!">
            Retry
          </Button>
        </div>
      ) : filteredRecords.length === 0 ? (
        <EmptyState
          title="No records found"
          description={
            records.length === 0
              ? "Use the form above to log your first lead or purchase."
              : `No leads match "${selectedSource}" for ${activeRangeLabel}${search ? ` and "${search}"` : ""}.`
          }
        />
      ) : (
        <div className="rounded-2xl border border-border bg-surface shadow-[0_8px_28px_-14px_rgba(18,104,44,0.12)] overflow-x-auto sw-scroll">
          <table className="w-full border-collapse text-left">
            <thead className="bg-gradient-to-r from-[#eef8ff] via-[#f6fcf8] to-[#e6f6ea] dark:from-surface-muted dark:via-surface-muted dark:to-surface-muted">
              <tr className="text-[11px] font-bold uppercase tracking-wider text-text-secondary border-b border-border">
                <th className="py-3.5 px-5">Source</th>
                <th className="py-3.5 px-4">Name</th>
                <th className="py-3.5 px-4">Phone Number</th>
                <th className="py-3.5 px-4">Pincode</th>
                <th className="py-3.5 px-4">Purchase Amount</th>
                <th className="py-3.5 px-4">Date</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {filteredRecords.map((rec) => {
                const isQuickEditing = quickEditId === rec.id;
                return (
                  <tr key={rec.id} className="hover:bg-primary-soft/30 transition-colors">
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${sourceBadgeClass(rec.source)}`}>
                        {rec.source}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-bold text-text whitespace-nowrap">
                      {rec.name}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap tabular-nums">
                      <a href={`tel:${rec.phone.replace(/[^+\d]/g, "")}`} className="text-text hover:text-primary no-underline font-medium">
                        {rec.phone}
                      </a>
                    </td>
                    <td className="py-3.5 px-4 text-text-secondary whitespace-nowrap tabular-nums">
                      {rec.pincode || "—"}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {isQuickEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={quickEditAmount}
                            onChange={(e) => setQuickEditAmount(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void saveQuickAmount(rec.id);
                              } else if (e.key === "Escape") {
                                setQuickEditId(null);
                              }
                            }}
                            autoFocus
                            className="w-24 h-8 px-2.5 rounded-lg border border-primary bg-surface text-xs font-bold text-text tabular-nums outline-none"
                          />
                          <button
                            type="button"
                            disabled={quickSaving}
                            onClick={() => void saveQuickAmount(rec.id)}
                            className="h-8 px-2.5 rounded-full bg-[#12682c] text-white text-[11px] font-bold border-none cursor-pointer disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setQuickEditId(null)}
                            className="h-8 px-2 rounded-full bg-surface-muted text-text-secondary text-[11px] font-bold border-none cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setQuickEditId(rec.id);
                            setQuickEditAmount(rec.purchaseAmount > 0 ? String(rec.purchaseAmount) : "");
                          }}
                          title="Click to update purchase amount"
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer tabular-nums transition-colors ${
                            rec.purchaseAmount > 0
                              ? "bg-primary-soft text-primary border-primary/25 hover:border-primary"
                              : "bg-surface-muted text-text-secondary border-border hover:border-primary/40 hover:text-text"
                          }`}
                        >
                          <span>{rec.purchaseAmount > 0 ? formatINR(rec.purchaseAmount) : "₹0 · Add"}</span>
                        </button>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-text-secondary whitespace-nowrap tabular-nums">
                      {formatDateDisplay(rec.leadDate)}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(rec)}
                          className="h-8 px-3 rounded-full border border-border bg-surface text-xs font-bold text-primary hover:bg-primary-soft cursor-pointer transition-colors"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rec)}
                          className="h-8 px-3 rounded-full border border-border bg-surface text-xs font-bold text-danger hover:bg-danger/10 cursor-pointer transition-colors"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit Record Modal */}
      <Modal
        isOpen={!!editing}
        onClose={() => { if (!editSaving) setEditing(null); }}
        dismissible={!editSaving}
        title="Edit Lead Record"
        description="Update contact details, lead source, or purchase amount."
        size="lg"
      >
        <form onSubmit={handleSaveEdit} className="flex flex-col gap-4 mt-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Lead Source *"
              value={editSource}
              onChange={(e) => setEditSource(e.target.value)}
              disabled={editSaving}
            >
              {editSourceOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <Input
              label="Date"
              type="date"
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
              disabled={editSaving}
            />
            <Input
              label="Name *"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
              disabled={editSaving}
            />
            <Input
              label="Phone Number *"
              inputMode="tel"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              required
              disabled={editSaving}
            />
            <Input
              label="Pincode"
              inputMode="numeric"
              value={editPincode}
              onChange={(e) => setEditPincode(e.target.value)}
              disabled={editSaving}
            />
            <Input
              label="Purchase Amount (₹)"
              inputMode="decimal"
              placeholder="0 if no purchase yet"
              value={editAmount}
              onChange={(e) => setEditAmount(e.target.value)}
              disabled={editSaving}
              className="tabular-nums"
            />
          </div>

          {editError && (
            <div role="alert" className="text-xs font-semibold text-danger p-3 rounded-xl border border-danger/30 bg-danger/10">
              {editError}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-3 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={editSaving} className="rounded-full! px-5!">
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={editSaving || !editName.trim() || !editPhone.trim()}
              className="rounded-full! px-6! bg-[#12682c]! hover:bg-[#0d5022]! text-white!"
            >
              {editSaving ? "Saving..." : "Save changes"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={!!deleteTarget}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        dismissible={!deleting}
        title="Delete record?"
      >
        <div className="flex flex-col gap-4 mt-1">
          <p className="m-0 text-sm text-text-secondary">
            Remove <strong className="text-text">{deleteTarget?.name}</strong> ({deleteTarget?.source}) from Lead Source &amp; Sales Record? This cannot be undone.
          </p>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-border">
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting} className="rounded-full! px-5!">
              Cancel
            </Button>
            <Button type="button" variant="danger" onClick={() => void handleDelete()} disabled={deleting} className="rounded-full! px-5!">
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </div>
      </Modal>

      <Toast isOpen={!!toast} title={toast} onClose={() => setToast("")} />
    </div>
  );
}
