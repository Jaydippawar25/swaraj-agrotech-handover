"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { RoleGate } from "@/components/workspace/RoleGate";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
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
    if (!user) return;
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

  const isSettingsDirty =
    settings.enabled !== draftSettings.enabled ||
    settings.minConfidenceBp !== draftSettings.minConfidenceBp;

  const handleSaveSettingsConfirm = async () => {
    if (!user) return;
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
      setToast(err instanceof Error ? err.message : "Error saving settings");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCondition || !user) return;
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
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-8">
        <PageHeader
          title="Crop Scanner settings"
          description="Configure on-device AI scanner parameters and condition product mappings."
        />

        {loading ? (
          <div className="space-y-6">
            <Skeleton className="h-40 w-full rounded-2xl" />
            <Skeleton className="h-96 w-full rounded-2xl" />
          </div>
        ) : (
          <>
            {/* Master Settings Card */}
            <Card className="p-6 border-border rounded-2xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
                <div>
                  <h2 className="text-heading font-medium text-text m-0">Scanner Configuration</h2>
                  <p className="text-meta text-text-secondary mt-1 m-0">
                    Master kill-switch and agronomic safety confidence thresholds.
                  </p>
                </div>
                <span className="font-mono text-xs">
                  <Badge variant="silver">
                    Model: {settings.modelVersion}
                  </Badge>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {/* On/Off Switch */}
                <div className="flex flex-col gap-2">
                  <span className="text-label font-medium text-text">Crop Scanner Status</span>
                  <label className="flex items-center gap-3 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={draftSettings.enabled}
                      onChange={(e) =>
                        setDraftSettings({ ...draftSettings, enabled: e.target.checked })
                      }
                      className="sr-only peer"
                    />
                    <div className="w-12 h-6.5 bg-surface-muted peer-checked:bg-primary rounded-full transition-colors relative border border-border">
                      <div className="w-5 h-5 bg-surface rounded-full transition-transform peer-checked:translate-x-5.5 absolute top-0.5 left-0.5 shadow-sm" />
                    </div>
                    <span className="text-body font-medium text-text">
                      {draftSettings.enabled ? "Enabled (Active for clients)" : "Disabled (Maintenance mode)"}
                    </span>
                  </label>
                  <span className="text-meta text-text-muted">
                    When disabled, clients see a friendly maintenance message.
                  </span>
                </div>

                {/* Confidence Threshold */}
                <div className="flex flex-col gap-2">
                  <Input
                    label="Minimum Confidence Threshold (%)"
                    type="number"
                    min={10}
                    max={100}
                    step={1}
                    value={Math.round(draftSettings.minConfidenceBp / 100)}
                    onChange={(e) => {
                      const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      setDraftSettings({ ...draftSettings, minConfidenceBp: pct * 100 });
                    }}
                    helperText="Predictions below this threshold show 'Not sure — contact an expert' (Default: 70% / 7000 bp)."
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-border">
                <span className="text-meta text-text-muted">
                  {isSettingsDirty ? "⚠️ You have unsaved configuration changes." : "Configuration is up to date."}
                </span>
                <Button
                  variant="primary"
                  disabled={!isSettingsDirty}
                  onClick={() => setShowConfirmModal(true)}
                  className="min-h-10 px-6"
                >
                  Save scanner settings
                </Button>
              </div>
            </Card>

            {/* Condition & Product Mappings Card */}
            <Card className="p-6 border-border rounded-2xl space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-heading font-medium text-text m-0">Condition & Product Mappings</h2>
                  <p className="text-meta text-text-secondary mt-1 m-0">
                    Bilingual names, agronomic advice, and catalogue product links ({conditions.length} condition classes).
                  </p>
                </div>
                <div className="flex flex-col sm:flex-row items-center gap-3">
                  <Select
                    value={cropFilter}
                    onChange={(e) => setCropFilter(e.target.value)}
                    className="w-full sm:w-44"
                  >
                    <option value="all">All Crops</option>
                    {cropsList.map((crop) => (
                      <option key={crop} value={crop}>
                        {crop.replace("_", " ")}
                      </option>
                    ))}
                  </Select>
                  <Input
                    placeholder="Search condition or ID..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full sm:w-56"
                  />
                </div>
              </div>

              <Table>
                <Thead>
                  <Tr>
                    <Th>Crop</Th>
                    <Th>Class ID</Th>
                    <Th>Condition Name (En / Mr)</Th>
                    <Th>Type</Th>
                    <Th>Mapped Products</Th>
                    <Th>Status</Th>
                    <Th align="right">Action</Th>
                  </Tr>
                </Thead>
                <Tbody>
                  {filteredConditions.map((cond) => (
                    <Tr key={cond.classId}>
                      <Td label="Crop">
                        <Badge variant="silver">
                          {cond.crop.replace("_", " ")}
                        </Badge>
                      </Td>
                      <Td label="Class ID">
                        <span className="font-mono text-meta text-text-muted truncate max-w-xs block">
                          {cond.classId}
                        </span>
                      </Td>
                      <Td label="Name">
                        <div className="flex flex-col min-w-0">
                          <span className="font-medium text-text text-body">{cond.nameEn}</span>
                          <span className="text-meta text-text-secondary">{cond.nameMr}</span>
                        </div>
                      </Td>
                      <Td label="Type">
                        <Badge
                          variant={cond.isHealthy ? "success" : "warning"}
                        >
                          {cond.isHealthy ? "Healthy" : "Issue"}
                        </Badge>
                      </Td>
                      <Td label="Products">
                        <span className="text-body font-medium">
                          {cond.productIds ? cond.productIds.length : 0} product(s)
                        </span>
                      </Td>
                      <Td label="Status">
                        <Badge variant={cond.active ? "success" : "silver"}>
                          {cond.active ? "Active" : "Inactive"}
                        </Badge>
                      </Td>
                      <Td align="right">
                        <Button
                          variant="outline"
                          onClick={() => setEditingCondition(cond)}
                          className="min-h-9 text-meta px-3"
                        >
                          Edit mapping
                        </Button>
                      </Td>
                    </Tr>
                  ))}
                  {filteredConditions.length === 0 && (
                    <Tr>
                      <Td className="text-center py-8 text-text-muted" align="center">
                        No conditions matching current filters.
                      </Td>
                    </Tr>
                  )}
                </Tbody>
              </Table>
            </Card>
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
              Note: Changing the confidence threshold affects the trigger point for &quot;Not sure — contact an expert&quot;.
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
                    setEditingCondition({ ...editingCondition, nameEn: e.target.value })
                  }
                  required
                />
                <Input
                  label="Condition Name (मराठी)"
                  value={editingCondition.nameMr}
                  onChange={(e) =>
                    setEditingCondition({ ...editingCondition, nameMr: e.target.value })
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
                    setEditingCondition({ ...editingCondition, adviceEn: e.target.value })
                  }
                  rows={4}
                  required
                />
                <Textarea
                  label="Remedy & Advice (मराठी)"
                  value={editingCondition.adviceMr}
                  onChange={(e) =>
                    setEditingCondition({ ...editingCondition, adviceMr: e.target.value })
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
                          <span className="font-medium truncate max-w-xs">{prod ? prod.name : pid}</span>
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
                            <span className="font-medium text-text block truncate">{p.name}</span>
                            <span className="text-meta text-text-secondary">{p.category}</span>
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
                  <span className="text-body font-medium text-text">Condition is active in scanner</span>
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
