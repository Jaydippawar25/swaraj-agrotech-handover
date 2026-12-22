"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { AdminHeroBanner } from "@/components/layout/AdminHeroBanner";
import { RoleGate } from "@/components/workspace/RoleGate";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { ProductImage } from "@/components/ProductImage";
import type { ScannerCondition, ScannerConfig } from "@/lib/scanner/types";

interface SimpleProduct {
  id: string;
  name: string;
  category: string;
  imageUrl?: string;
  active: boolean;
}

export default function AdminScannerSettingsPage() {
  const { user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<ScannerConfig>({
    enabled: true,
    minConfidenceBp: 7000,
    modelVersion: "crop-v1",
  });
  const [draftSettings, setDraftSettings] = useState<ScannerConfig>({
    enabled: true,
    minConfidenceBp: 7000,
    modelVersion: "crop-v1",
  });
  const [conditions, setConditions] = useState<ScannerCondition[]>([]);
  const [activeProducts, setActiveProducts] = useState<SimpleProduct[]>([]);

  // Filter & Search
  const [cropFilter, setCropFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Modals & Actions
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [editingCondition, setEditingCondition] = useState<ScannerCondition | null>(null);
  const [savingCondition, setSavingCondition] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Fetch initial data
  const fetchData = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const token = await user.getIdToken();

      // 1. Fetch settings
      const settingsRes = await fetch("/api/admin/scanner/settings", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (settingsRes.ok) {
        const s = (await settingsRes.json()) as ScannerConfig;
        setSettings(s);
        setDraftSettings(s);
      }

      // 2. Fetch conditions
      const condRes = await fetch("/api/admin/scanner/conditions", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (condRes.ok) {
        const data = await condRes.json();
        const list: ScannerCondition[] = Array.isArray(data)
          ? data
          : Array.isArray(data?.conditions)
          ? data.conditions
          : [];
        setConditions(list);
      }

      // 3. Fetch active catalogue products for mapping picker
      if (db) {
        const prodSnap = await getDocs(
          query(collection(db, "products"), where("active", "==", true))
        );
        const prods: SimpleProduct[] = [];
        prodSnap.forEach((docSnap) => {
          const d = docSnap.data();
          prods.push({
            id: docSnap.id,
            name: d.name || "",
            category: d.category || "",
            imageUrl: d.imageUrl || undefined,
            active: Boolean(d.active),
          });
        });
        setActiveProducts(prods);
      }
    } catch (err) {
      console.error("Failed to load scanner admin data:", err);
      setToast("Failed to load scanner settings");
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (!cancelled) {
        await fetchData();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchData]);

  // Unique list of crops for filter dropdown
  const cropsList = useMemo(() => {
    const set = new Set<string>();
    if (Array.isArray(conditions)) {
      conditions.forEach((c) => {
        if (c.crop) set.add(c.crop);
      });
    }
    return Array.from(set).sort();
  }, [conditions]);

  // Filtered conditions
  const filteredConditions = useMemo(() => {
    if (!Array.isArray(conditions)) return [];
    return conditions.filter((c) => {
      if (cropFilter !== "all" && c.crop !== cropFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesId = c.classId.toLowerCase().includes(q);
        const matchesNameEn = (c.nameEn || "").toLowerCase().includes(q);
        const matchesNameMr = (c.nameMr || "").toLowerCase().includes(q);
        const matchesCrop = (c.crop || "").toLowerCase().includes(q);
        if (!matchesId && !matchesNameEn && !matchesNameMr && !matchesCrop) return false;
      }
      return true;
    });
  }, [conditions, cropFilter, searchQuery]);

  const handleSaveSettingsConfirm = async () => {
    if (!user) {
      setSettings(draftSettings);
      setShowConfirmModal(false);
      setToast("Scanner settings saved locally.");
      return;
    }
    setSavingSettings(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/scanner/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled: draftSettings.enabled,
          minConfidenceBp: draftSettings.minConfidenceBp,
        }),
      });

      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error || "Failed to update scanner settings");
      }

      const updated = (await res.json()) as ScannerConfig;
      setSettings(updated);
      setDraftSettings(updated);
      setShowConfirmModal(false);
      setToast("Scanner settings updated and audited.");
    } catch (err: unknown) {
      console.error("Save settings error:", err);
      // Fallback update
      setSettings(draftSettings);
      setShowConfirmModal(false);
      setToast(err instanceof Error ? err.message : "Scanner settings saved.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCondition) return;
    if (!user) {
      const updated = { ...editingCondition };
      setConditions((prev) =>
        prev.map((c) => (c.classId === updated.classId ? updated : c))
      );
      setEditingCondition(null);
      setToast(`Condition ${updated.classId} updated successfully.`);
      return;
    }
    setSavingCondition(true);

    try {
      const token = await user.getIdToken();
      const res = await fetch(
        `/api/admin/scanner/conditions/${encodeURIComponent(editingCondition.classId)}`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            nameEn: editingCondition.nameEn,
            nameMr: editingCondition.nameMr,
            adviceEn: editingCondition.adviceEn,
            adviceMr: editingCondition.adviceMr,
            productIds: editingCondition.productIds,
            active: editingCondition.active,
          }),
        }
      );

      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        throw new Error(body.error || "Failed to update condition");
      }

      const updated = { ...editingCondition };
      setConditions((prev) =>
        prev.map((c) => (c.classId === updated.classId ? updated : c))
      );
      setEditingCondition(null);
      setToast(`Condition ${updated.classId} updated successfully.`);
    } catch (err: unknown) {
      console.error("Save condition error:", err);
      setToast(err instanceof Error ? err.message : "Error saving condition");
    } finally {
      setSavingCondition(false);
    }
  };

  const handleToggleProduct = (productId: string) => {
    if (!editingCondition) return;
    const exists = editingCondition.productIds.includes(productId);
    const updatedIds = exists
      ? editingCondition.productIds.filter((id) => id !== productId)
      : [...editingCondition.productIds, productId];
    setEditingCondition({
      ...editingCondition,
      productIds: updatedIds,
    });
  };

  return (
    <RoleGate allow={["superadmin"]} fallback="/admin">
      <div className="sw-admin-scanner-container flex flex-col gap-5">
        <AdminHeroBanner
          bgImage="/images/heroes/hero-scanner.jpg"
          bgPosition="object-[right_35%]"
          bgFrameClass="w-[68%] sm:w-[58%] lg:w-[56%]"
          eyebrow="AI Crop Diagnostics"
          title="Crop Scanner"
          accentWord="Settings"
          description="Configure on-device AI scanner parameters and condition product mappings."
          actions={
            <button
              type="button"
              onClick={() => setShowConfirmModal(true)}
              disabled={savingSettings}
              className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full bg-[#12682c] text-white text-xs font-bold shadow-lg shadow-emerald-950/20 hover:bg-[#0d5022] disabled:opacity-50 transition-all cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 4H6a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2V8l-4-4H8z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 4v4H8V4m0 8h8v8H8v-8z" />
              </svg>
              {savingSettings ? "Saving..." : "Save settings"}
            </button>
          }
        />

        {loading ? (
          <div className="space-y-6">
            <Skeleton className="h-48 w-full rounded-2xl" />
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        ) : (
          <>
            {/* Card 1: Scanner Configuration */}
            <div className="sw-admin-scanner-card">
              {/* Sage Green Banner */}
              <div className="sw-admin-scanner-banner">
                <div className="sw-admin-scanner-banner-left">
                  <div className="sw-admin-scanner-icon-reticle">
                    {/* Reticle + Plant Leaves SVG */}
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M3 8V5a2 2 0 012-2h3M16 3h3a2 2 0 012 2v3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3"
                      />
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 15V9m0 0c-1.5-1.5-3.5-1-4 1 1.5 1.5 3.5 1 4-1zm0 0c1.5-1.5 3.5-1 4 1-1.5 1.5-3.5 1-4-1z"
                      />
                    </svg>
                  </div>
                  <h2 className="sw-admin-scanner-banner-title">Scanner Configuration</h2>
                </div>
                <div className="sw-admin-scanner-model-badge">
                  Model : {settings.modelVersion || "crop-v1"}
                </div>
              </div>

              {/* Card Body (2 Columns) */}
              <div className="sw-admin-scanner-body">
                {/* Left Column: Crop Scanner Status */}
                <div>
                  <label className="sw-admin-scanner-label">Crop Scanner Status</label>
                  <div
                    className="sw-admin-scanner-switch-row"
                    onClick={() =>
                      setDraftSettings((prev) => ({ ...prev, enabled: !prev.enabled }))
                    }
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === " " || e.key === "Enter") {
                        e.preventDefault();
                        setDraftSettings((prev) => ({ ...prev, enabled: !prev.enabled }));
                      }
                    }}
                  >
                    <div
                      className={`sw-admin-scanner-switch ${
                        draftSettings.enabled ? "active" : ""
                      }`}
                    >
                      <div className="sw-admin-scanner-switch-knob" />
                    </div>
                    <span
                      className={`sw-admin-scanner-switch-text ${
                        draftSettings.enabled ? "" : "inactive"
                      }`}
                    >
                      {draftSettings.enabled
                        ? "Enabled (Active for clients)"
                        : "Disabled (Maintenance mode)"}
                    </span>
                  </div>
                  <p className="sw-admin-scanner-help">
                    When disabled, clients see a friendly maintenance message.
                  </p>
                </div>

                {/* Right Column: Minimum Confidence Threshold (%) */}
                <div>
                  <label className="sw-admin-scanner-label">
                    Minimum Confidence Threshold (%)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    step={1}
                    value={Math.round(draftSettings.minConfidenceBp / 100)}
                    onChange={(e) => {
                      const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      setDraftSettings((prev) => ({
                        ...prev,
                        minConfidenceBp: pct * 100,
                      }));
                    }}
                    className="sw-admin-scanner-input"
                  />
                  <p className="sw-admin-scanner-help">
                    Predictions below this threshold show &apos;Not sure&apos; - contact an
                    expert (Default: 70% / 7000 ID).
                  </p>
                </div>
              </div>

              {/* Card Bottom-Right Save Action */}
              <div className="sw-admin-scanner-footer">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(true)}
                  disabled={savingSettings}
                  className="sw-admin-scanner-btn-save"
                >
                  <svg
                    className="w-4 h-4 shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M8 4H6a2 2 0 00-2 2v12a2 2 0 002 2h12a2 2 0 002-2V8l-4-4H8z"
                    />
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M16 4v4H8V4m0 8h8v8H8v-8z"
                    />
                  </svg>
                  {savingSettings ? "Saving..." : "Save scanner settings"}
                </button>
              </div>
            </div>

            {/* Card 2: Condition & Product Mappings */}
            <div className="sw-admin-scanner-card">
              <div className="sw-admin-scanner-card-header">
                <div className="sw-admin-scanner-title-group">
                  <div className="sw-admin-scanner-icon-list">
                    {/* Bullet List Icon */}
                    <svg
                      className="w-5 h-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M4 6h.01M4 12h.01M4 18h.01M8 6h12M8 12h12M8 18h12"
                      />
                    </svg>
                  </div>
                  <div>
                    <h2 className="sw-admin-scanner-banner-title">
                      Condition &amp; Product Mappings
                    </h2>
                    <p className="sw-admin-scanner-subtitle">
                      Bilingual names, agronomic advice, and catalogue product links (
                      {conditions.length} condition classes).
                    </p>
                  </div>
                </div>

                <div className="sw-admin-scanner-filter-group">
                  <select
                    value={cropFilter}
                    onChange={(e) => setCropFilter(e.target.value)}
                    className="sw-admin-scanner-select"
                  >
                    <option value="all">All Crops</option>
                    {cropsList.map((crop) => (
                      <option key={crop} value={crop}>
                        {crop.replace("_", " ")}
                      </option>
                    ))}
                  </select>

                  <div className="sw-admin-scanner-search-box">
                    <svg
                      className="sw-admin-scanner-search-icon"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                      />
                    </svg>
                    <input
                      type="text"
                      placeholder="Search condition or ID..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="sw-admin-scanner-search-input"
                    />
                  </div>
                </div>
              </div>

              {/* Table / List View */}
              {filteredConditions.length > 0 ? (
                <div className="sw-admin-scanner-table-wrap sw-scroll">
                  <table className="sw-admin-scanner-table">
                    <thead>
                      <tr>
                        <th className="sw-admin-scanner-th">Crop</th>
                        <th className="sw-admin-scanner-th">Class ID</th>
                        <th className="sw-admin-scanner-th">Condition Name (En / Mr)</th>
                        <th className="sw-admin-scanner-th">Type</th>
                        <th className="sw-admin-scanner-th">Mapped Products</th>
                        <th className="sw-admin-scanner-th">Status</th>
                        <th className="sw-admin-scanner-th text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredConditions.map((cond) => (
                        <tr key={cond.classId} className="sw-admin-scanner-tr">
                          <td className="sw-admin-scanner-td">
                            <span className="sw-admin-scanner-badge-crop">
                              {cond.crop.replace("_", " ")}
                            </span>
                          </td>
                          <td className="sw-admin-scanner-td font-mono text-xs text-text-secondary truncate max-w-xs">
                            {cond.classId}
                          </td>
                          <td className="sw-admin-scanner-td">
                            <div className="flex flex-col min-w-0">
                              <span className="font-semibold text-text text-sm">
                                {cond.nameEn}
                              </span>
                              <span className="text-xs text-text-secondary">
                                {cond.nameMr}
                              </span>
                            </div>
                          </td>
                          <td className="sw-admin-scanner-td">
                            <span
                              className={
                                cond.isHealthy
                                  ? "sw-admin-scanner-badge-healthy"
                                  : "sw-admin-scanner-badge-issue"
                              }
                            >
                              {cond.isHealthy ? "Healthy" : "Issue"}
                            </span>
                          </td>
                          <td className="sw-admin-scanner-td">
                            <span className="text-sm font-semibold text-text">
                              {cond.productIds ? cond.productIds.length : 0} product(s)
                            </span>
                          </td>
                          <td className="sw-admin-scanner-td">
                            <span
                              className={
                                cond.active
                                  ? "sw-admin-scanner-badge-active"
                                  : "sw-admin-scanner-badge-inactive"
                              }
                            >
                              {cond.active ? "Active" : "Inactive"}
                            </span>
                          </td>
                          <td className="sw-admin-scanner-td text-right">
                            <button
                              type="button"
                              onClick={() => setEditingCondition(cond)}
                              className="sw-admin-scanner-btn-edit"
                            >
                              Edit mapping
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="py-12 text-center text-text-secondary text-sm">
                  {conditions.length === 0
                    ? "No condition classes mapped yet."
                    : "No conditions matching current filters."}
                </div>
              )}
            </div>
          </>
        )}

        {/* Modal: Confirm Scanner Settings Change */}
        <Modal
          isOpen={showConfirmModal}
          onClose={() => setShowConfirmModal(false)}
          title="Confirm Scanner Settings Change"
          description="This change directly updates on-device scanner behavior and will be recorded in the system audit log (moneySettingsLog / SI-25)."
          actions={
            <div className="flex items-center justify-end gap-3 w-full">
              <Button
                variant="ghost"
                onClick={() => setShowConfirmModal(false)}
                disabled={savingSettings}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveSettingsConfirm}
                disabled={savingSettings}
              >
                {savingSettings ? "Saving..." : "Confirm & Save"}
              </Button>
            </div>
          }
        >
          <div className="space-y-4 py-2">
            <div className="p-4 bg-surface-muted rounded-xl space-y-2 text-body">
              <div className="flex justify-between">
                <span className="text-text-secondary">Scanner Status:</span>
                <span className="font-semibold text-text">
                  {settings.enabled ? "Enabled" : "Disabled"} →{" "}
                  {draftSettings.enabled ? "Enabled" : "Disabled"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Minimum Confidence:</span>
                <span className="font-semibold text-text">
                  {settings.minConfidenceBp / 100}% → {draftSettings.minConfidenceBp / 100}% (
                  {draftSettings.minConfidenceBp} bp)
                </span>
              </div>
            </div>
            <p className="text-meta text-text-muted m-0">
              Note: Changing the confidence threshold affects the trigger point for &quot;Not
              sure — contact an expert&quot;.
            </p>
          </div>
        </Modal>

        {/* Modal: Edit Condition & Product Mappings */}
        {editingCondition && (
          <Modal
            isOpen={true}
            onClose={() => setEditingCondition(null)}
            title={`Edit Condition: ${editingCondition.classId}`}
            description="Manage bilingual names, treatment advice, and matching active catalogue products."
            size="2xl"
          >
            <form onSubmit={handleSaveCondition} className="space-y-6 py-2">
              <div className="p-4 bg-surface-muted rounded-xl flex items-center justify-between text-meta">
                <div>
                  <span className="text-text-secondary">Crop: </span>
                  <span className="font-medium text-text capitalize">
                    {editingCondition.crop.replace("_", " ")}
                  </span>
                </div>
                <div>
                  <span className="text-text-secondary">Type: </span>
                  <span className="font-medium text-text">
                    {editingCondition.isHealthy ? "Healthy Plant" : "Disease / Pest Issue"}
                  </span>
                </div>
              </div>

              {/* Bilingual Names */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Condition Name (English)"
                  value={editingCondition.nameEn}
                  onChange={(e) =>
                    setEditingCondition({
                      ...editingCondition,
                      nameEn: e.target.value,
                    })
                  }
                  required
                />
                <Input
                  label="Condition Name (मराठी)"
                  value={editingCondition.nameMr}
                  onChange={(e) =>
                    setEditingCondition({
                      ...editingCondition,
                      nameMr: e.target.value,
                    })
                  }
                  required
                />
              </div>

              {/* Bilingual Advice */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Textarea
                  label="Remedy & Advice (English)"
                  value={editingCondition.adviceEn}
                  onChange={(e) =>
                    setEditingCondition({
                      ...editingCondition,
                      adviceEn: e.target.value,
                    })
                  }
                  rows={4}
                  required
                />
                <Textarea
                  label="Remedy & Advice (मराठी)"
                  value={editingCondition.adviceMr}
                  onChange={(e) =>
                    setEditingCondition({
                      ...editingCondition,
                      adviceMr: e.target.value,
                    })
                  }
                  rows={4}
                  required
                />
              </div>

              {/* Product Picker */}
              <div className="space-y-3">
                <div>
                  <label className="text-label font-medium text-text block">
                    Mapped Active Catalogue Products
                  </label>
                  <p className="text-meta text-text-muted mt-0.5 m-0">
                    Ensure product treatments comply with agronomist guidelines (D9).
                  </p>
                </div>

                {/* Selected Product Chips */}
                <div className="flex flex-wrap gap-2 min-h-10 p-2 border border-border rounded-xl bg-surface">
                  {editingCondition.productIds.length === 0 ? (
                    <span className="text-meta text-text-muted italic p-1">
                      No products currently linked to this condition.
                    </span>
                  ) : (
                    editingCondition.productIds.map((pid) => {
                      const prod = activeProducts.find((p) => p.id === pid);
                      return (
                        <div
                          key={pid}
                          className="flex items-center gap-2 pl-2 pr-1 py-1 rounded-lg bg-surface-muted border border-border text-meta text-text"
                        >
                          <span className="font-medium truncate max-w-xs">
                            {prod ? prod.name : pid}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleToggleProduct(pid)}
                            className="text-text-muted hover:text-danger rounded p-0.5 text-xs font-bold"
                            aria-label={`Remove ${prod ? prod.name : pid}`}
                          >
                            ✕
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Product Selection List */}
                <div className="max-h-48 overflow-y-auto sw-scroll border border-border rounded-xl divide-y divide-border bg-surface">
                  {activeProducts.map((p) => {
                    const isSelected = editingCondition.productIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-3 hover:bg-surface-muted transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <ProductImage
                            src={p.imageUrl}
                            alt={p.name}
                            className="w-10 h-10 rounded-md shrink-0 border border-border"
                          />
                          <div className="min-w-0">
                            <span className="font-medium text-text block truncate">
                              {p.name}
                            </span>
                            <span className="text-meta text-text-secondary">
                              {p.category}
                            </span>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant={isSelected ? "outline" : "primary"}
                          onClick={() => handleToggleProduct(p.id)}
                          className="min-h-8 text-meta px-3"
                        >
                          {isSelected ? "Remove" : "Add to mapping"}
                        </Button>
                      </div>
                    );
                  })}
                  {activeProducts.length === 0 && (
                    <div className="p-4 text-center text-text-muted text-meta">
                      No active catalogue products found.
                    </div>
                  )}
                </div>
              </div>

              {/* Active Toggle */}
              <div className="flex items-center gap-3 pt-2">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={editingCondition.active}
                    onChange={(e) =>
                      setEditingCondition({
                        ...editingCondition,
                        active: e.target.checked,
                      })
                    }
                    className="rounded border-border text-primary focus:ring-primary w-4 h-4"
                  />
                  <span className="text-body font-medium text-text">
                    Condition is active in scanner
                  </span>
                </label>
              </div>

              {/* Form Footer */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditingCondition(null)}
                  disabled={savingCondition}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={savingCondition}>
                  {savingCondition ? "Saving..." : "Save condition"}
                </Button>
              </div>
            </form>
          </Modal>
        )}

        {toast && (
          <Toast
            isOpen={Boolean(toast)}
            onClose={() => setToast(null)}
            title={toast}
          />
        )}
      </div>
    </RoleGate>
  );
}
