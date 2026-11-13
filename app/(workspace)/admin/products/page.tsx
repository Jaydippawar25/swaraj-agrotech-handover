"use client";

import React, { useState, useEffect, useRef } from "react";
import { collection, query, orderBy, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
import { isAdmin, isSuperadmin } from "@/lib/roles";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Toast } from "@/components/ui/Toast";
import { ProductImage } from "@/components/ProductImage";
import { ImageField } from "@/components/uploads/ImageField";
import { imageUploadEnabled } from "@/lib/uploads/flags";
import { cleanupAfterSave } from "@/lib/uploads/upload-state";
import { gstBpToPercent, percentToGstBp, productGstBp } from "@/lib/gst";
import { SizesEditor } from "@/components/catalogue/SizesEditor";
import { newSizeRow, rowsFromSizes, sizesCell, sizesToSave, type SizeRow } from "@/lib/catalogue/sizes-form";
import { waitingForBasePriceText } from "@/lib/catalogue/base-prices";

/**
 * M6.4 E2 (plan §2.2, UX §2.2): products are saved through
 * `POST /api/admin/products` and `PATCH /api/admin/products/[id]`, which
 * validate every field on the server; the rules no longer let the browser
 * write a product. The form adds the GST rate (quick picks or a typed rate)
 * and the table a GST column.
 *
 * M6.4 E3b (UX §2.2): one price became the product's sizes (1–10, each with
 * its own price), edited in `SizesEditor`; the table's Price column became
 * Sizes ("3 sizes · from ₹45"). The dialog is wider (`max-w-2xl`).
 *
 * v0.7.0 (SI-35): the superadmin also sees and edits each size's base price,
 * loaded from `GET /api/admin/products/[id]/base-prices` when a product is
 * opened; an admin's form has no base price and never loads one. The Sizes
 * cell adds "· {n} waiting for a base price" (a count, never a value).
 */
export default function AdminProductsPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const superadmin = isSuperadmin(profile);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  
  // Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  
  // Form states
  const [name, setName] = useState("");
  const [sizeRows, setSizeRows] = useState<SizeRow[]>([]);
  const [imageUrl, setImageUrl] = useState("");
  // M6.2 CR-1: the image when the dialog opened (what a save replaces), and
  // whether a photo is still being prepared or uploaded (Save waits for it).
  const [originalImageUrl, setOriginalImageUrl] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [category, setCategory] = useState("");
  const [gst, setGst] = useState("0");
  const [active, setActive] = useState(true);
  const [formLoading, setFormLoading] = useState(false);
  // v0.7.0: the superadmin's base prices for the product being edited: loading, failed, or loaded.
  const [basesState, setBasesState] = useState<"none" | "loading" | "failed">("none");
  // The product whose base prices are loading; an answer for any other is ignored.
  const basesFor = useRef<string | null>(null);
  // The sizes' rules live in a pure helper, so the editor, the Save button and
  // the tests all agree on what is valid (M6.4 E3b).
  const sizesCheck = sizesToSave(sizeRows, superadmin);
  const gstCheck = percentToGstBp(gst);
  const [formError, setFormError] = useState("");

  // Toast
  const [toastMessage, setToastMessage] = useState("");

  // Confirm Modal state
  const [confirmTarget, setConfirmTarget] = useState<Product | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && isAdmin(profile)) {
      if (!db) {
        Promise.resolve().then(() => {
          setError("Database not connected.");
          setLoading(false);
        });
        return;
      }
      
      const q = query(collection(db, "products"), orderBy("createdAt", "desc"));
      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const docs: Product[] = [];
          snapshot.forEach((d) => {
            docs.push({ id: d.id, ...d.data() } as Product);
          });
          setProducts(docs);
          setLoading(false);
          setError("");
        },
        (err) => {
          console.error("Products snapshot error:", err);
          setError("Couldn't load products. Please refresh or check your access.");
          setLoading(false);
        }
      );
      return () => unsubscribe();
    }
  }, [authLoading, profile]);

  const openCreateModal = () => {
    if (!superadmin) return;
    setEditingProduct(null);
    setName("");
    // UX §2.2: a new product starts with one empty size row.
    setSizeRows([newSizeRow()]);
    setImageUrl("");
    setOriginalImageUrl("");
    setImageBusy(false);
    setCategory("");
    // UX §2.2: a new product starts at 0%.
    setGst("0");
    setActive(true);
    setFormError("");
    setBasesState("none");
    basesFor.current = null;
    setIsModalOpen(true);
  };

  /** v0.7.0: the superadmin's base prices for `p`, filled into its rows. */
  const loadBasePrices = async (p: Product) => {
    basesFor.current = p.id;
    setBasesState("loading");
    try {
      const token = await user?.getIdToken();
      if (!token) throw new Error("not signed in");
      const res = await fetch(`/api/admin/products/${encodeURIComponent(p.id)}/base-prices`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = (await res.json()) as { sizes?: Record<string, number> };
      if (basesFor.current !== p.id) return;
      setSizeRows(rowsFromSizes(p.sizes, data.sizes ?? {}));
      setBasesState("none");
    } catch (err) {
      console.error("Base prices load error", err);
      if (basesFor.current === p.id) setBasesState("failed");
    }
  };

  const openEditModal = (p: Product) => {
    if (!superadmin) return;
    setEditingProduct(p);
    setName(p.name);
    setSizeRows(rowsFromSizes(p.sizes));
    setImageUrl(p.imageUrl || "");
    setOriginalImageUrl(p.imageUrl || "");
    setImageBusy(false);
    setCategory(p.category);
    // A product without a valid rate (only before the GST migration) starts empty.
    const gstBp = productGstBp(p);
    setGst(gstBp === null ? "" : gstBpToPercent(gstBp));
    setActive(p.active);
    setFormError("");
    setBasesState("none");
    setIsModalOpen(true);
    if (superadmin) void loadBasePrices(p);
  };

  /** Calls a product route; throws with the server's message on a refusal. */
  const sendProduct = async (method: "POST" | "PATCH", url: string, body: Record<string, unknown>) => {
    const token = await user?.getIdToken();
    if (!token) throw new Error("You are not signed in.");
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(typeof data.error === "string" ? data.error : "Couldn't save. Please try again.");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !superadmin) return;
    if (imageBusy || basesState !== "none") return;

    if (name.trim().length === 0) {
      setFormError("Name is required.");
      return;
    }
    const parsedSizes = sizesToSave(sizeRows, superadmin);
    if (!parsedSizes.ok) {
      setFormError(parsedSizes.error);
      return;
    }
    if (category.trim().length === 0) {
      setFormError("Category is required.");
      return;
    }
    const parsedGst = percentToGstBp(gst);
    if (!parsedGst.ok) {
      setFormError(parsedGst.error);
      return;
    }

    setFormError("");
    setFormLoading(true);

    try {
      const fields = {
        name: name.trim(),
        sizes: parsedSizes.sizes,
        gstBp: parsedGst.gstBp,
        imageUrl: imageUrl.trim(),
        category: category.trim(),
        active,
      };
      if (editingProduct) {
        await sendProduct("PATCH", `/api/admin/products/${encodeURIComponent(editingProduct.id)}`, fields);
      } else {
        await sendProduct("POST", "/api/admin/products", fields);
      }
      setToastMessage("Product saved");
      setIsModalOpen(false);
      // M6.2 CR-1: only after a successful save, the replaced photo is offered for
      // deletion; the server deletes it only if it is ours and no product uses it.
      // The result is ignored and nothing is shown (UX spec §2.2.2).
      const replaced = cleanupAfterSave({
        uploadsEnabled: imageUploadEnabled(),
        originalUrl: originalImageUrl,
        savedUrl: imageUrl.trim(),
      });
      if (replaced) void deleteReplacedImage(replaced);
    } catch (err: unknown) {
      console.error(err);
      setFormError(err instanceof Error ? err.message : "Couldn't save. Please try again.");
    } finally {
      setFormLoading(false);
    }
  };

  const deleteReplacedImage = async (url: string) => {
    try {
      const token = await user?.getIdToken();
      if (!token) return;
      await fetch("/api/admin/images", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ url }),
      });
    } catch {
      // Ignored: an unused file is harmless, and the product is already saved.
    }
  };

  const handleConfirmToggle = async () => {
    if (!confirmTarget || !superadmin) return;
    setConfirmLoading(true);
    try {
      await sendProduct("PATCH", `/api/admin/products/${encodeURIComponent(confirmTarget.id)}`, {
        active: !confirmTarget.active,
      });
      setToastMessage(`Product ${confirmTarget.active ? "deactivated" : "reactivated"}`);
      setConfirmTarget(null);
    } catch (err) {
      console.error("Error toggling product status", err);
      setToastMessage("Couldn't update product status. Please try again.");
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <>
      <div className="w-full animate-[sw-fade-in_220ms_ease-out]">
        
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-display font-semibold text-text m-0">Products</h1>
              {!superadmin && <Badge variant="silver">Read only</Badge>}
            </div>
            <p className="text-body text-text-secondary m-0 mt-1">
              {superadmin
                ? "Manage your catalog, pricing, and availability."
                : "View platform products and availability. Managing catalog and base prices requires a Superadmin."}
            </p>
          </div>
          {superadmin && (
            <Button variant="primary" onClick={openCreateModal}>
              Add product
            </Button>
          )}
        </div>

        {error ? (
          <div className="p-6 bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] border border-[color-mix(in_oklab,var(--danger)_20%,transparent)] rounded-lg text-danger text-body">
            {error}
          </div>
        ) : loading ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-12 w-full rounded-md" />
            <Skeleton className="h-12 w-full rounded-md" />
            <Skeleton className="h-12 w-full rounded-md" />
          </div>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 bg-surface border border-border rounded-lg text-center">
            <div className="w-12 h-12 rounded-full bg-surface-muted flex items-center justify-center mb-4 text-text-muted">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                <line x1="7" y1="7" x2="7.01" y2="7" />
              </svg>
            </div>
            <h3 className="text-base font-semibold text-text m-0">No products yet</h3>
            <p className="text-body text-text-secondary mt-1 mb-5">
              {superadmin ? "Add your first product to get started." : "No products have been added yet."}
            </p>
            {superadmin && (
              <Button variant="primary" onClick={openCreateModal}>
                Add product
              </Button>
            )}
          </div>
        ) : (
          <Table className="w-full">
            <Thead>
              <Tr>
                <Th className="w-16"><span className="sr-only">Image</span></Th>
                <Th>Name</Th>
                <Th>Category</Th>
                <Th>Sizes</Th>
                <Th align="right">GST</Th>
                <Th className="w-28">Status</Th>
                {superadmin && <Th align="right">Actions</Th>}
              </Tr>
            </Thead>
            <Tbody>
              {products.map((p) => (
                <Tr key={p.id}>
                  <Td label="Image">
                    <ProductImage src={p.imageUrl} alt={p.name} className="w-12 h-12 rounded-sm shrink-0" />
                  </Td>
                  <Td label="Name">
                    <span className="font-medium text-text">{p.name}</span>
                  </Td>
                  <Td label="Category">
                    <span className="text-text-secondary">{p.category}</span>
                  </Td>
                  <Td label="Sizes">
                    <span className="font-medium text-text tabular-nums">{sizesCell(p.sizes)}</span>
                    {superadmin && waitingForBasePriceText(p.sizes) && (
                      <span className="text-text-secondary"> · {waitingForBasePriceText(p.sizes)}</span>
                    )}
                  </Td>
                  <Td label="GST" align="right">
                    {/* M6.4 E2 (UX §2.2): "{gst}%"; "—" for a product without a valid rate. */}
                    <span className="tabular-nums text-text-secondary">
                      {productGstBp(p) === null ? "—" : `${gstBpToPercent(productGstBp(p)!)}%`}
                    </span>
                  </Td>
                  <Td label="Status">
                    {p.active ? (
                      <Badge variant="success">Active</Badge>
                    ) : (
                      <Badge variant="silver">Inactive</Badge>
                    )}
                  </Td>
                  {superadmin && (
                    <Td label="Actions" align="right" className="whitespace-nowrap">
                      <Button variant="ghost" onClick={() => openEditModal(p)} className="mr-2 text-primary hover:text-primary hover:bg-primary-soft">
                        Edit
                      </Button>
                      <Button 
                        variant="ghost" 
                        onClick={() => setConfirmTarget(p)} 
                        className={p.active ? "text-danger hover:text-danger hover:bg-[color-mix(in_oklab,var(--danger)_10%,transparent)]" : "text-text-secondary hover:text-text"}
                      >
                        {p.active ? "Deactivate" : "Reactivate"}
                      </Button>
                    </Td>
                  )}
                </Tr>
              ))}
            </Tbody>
          </Table>
        )}

      </div>
      
      {/* Create/Edit Modal - Superadmin only */}
      {superadmin && (
        <Modal
          isOpen={isModalOpen}
          onClose={() => { if (!formLoading) setIsModalOpen(false); }}
          dismissible={!formLoading}
          title={editingProduct ? "Edit Product" : "Add Product"}
          size="2xl"
        >
          <form onSubmit={handleSave} className="flex flex-col gap-4 mt-1">
            {/* Row 1: Product Name, Category & Active Status */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
              <div className="sm:col-span-6">
                <Input
                  label="Product name"
                  placeholder="e.g. Organic Crop Booster"
                  value={name}
                  onChange={(e) => { setName(e.target.value); if(formError) setFormError(""); }}
                  required
                  disabled={formLoading}
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  label="Category"
                  placeholder="e.g. Fertilizer"
                  value={category}
                  onChange={(e) => { setCategory(e.target.value); if(formError) setFormError(""); }}
                  required
                  disabled={formLoading}
                />
              </div>
              <div className="sm:col-span-3 pb-2.5">
                <label className="text-label font-medium text-text cursor-pointer flex items-center gap-2 select-none">
                  <input 
                    type="checkbox" 
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    disabled={formLoading}
                    className="w-4 h-4 rounded border-border text-primary focus:ring-primary/20 cursor-pointer"
                  />
                  <span>Product is active</span>
                </label>
              </div>
            </div>

            {/* Row 2: Product photo (optional) - individual row */}
            <div className="w-full">
              <ImageField
                kind="product"
                label="Product photo (optional)"
                value={imageUrl}
                onChange={(url) => { setImageUrl(url); if(formError) setFormError(""); }}
                disabled={formLoading}
                onBusyChange={setImageBusy}
              />
            </div>

            {/* Row 3: Sizes & Pricing (Full Width across the dialog) */}
            <div className="w-full">
              <SizesEditor
                rows={sizeRows}
                onChange={(next) => { setSizeRows(next); if(formError) setFormError(""); }}
                disabled={formLoading || basesState !== "none"}
                withBase={superadmin}
                gst={gst}
                onGstChange={(v) => { setGst(v); if(formError) setFormError(""); }}
              />
            </div>

            {basesState === "failed" && (
              <div role="alert" className="text-body text-danger mt-1 p-3 bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] rounded-sm">
                Couldn&apos;t load the base prices. Close and try again.
              </div>
            )}

            {formError && (
              <div role="alert" className="text-body text-danger mt-1 p-3 bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] rounded-sm">
                {formError}
              </div>
            )}

            {imageBusy && (
              <p id="sw-product-image-wait" className="m-0 text-meta text-text-secondary text-right">
                Wait for the photo to finish uploading.
              </p>
            )}

            <div className="flex justify-end gap-3 mt-2 pt-3 border-t border-border">
              <Button type="button" variant="ghost" onClick={() => setIsModalOpen(false)} disabled={formLoading}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={formLoading || imageBusy || basesState !== "none" || name.trim().length === 0 || !sizesCheck.ok || !gstCheck.ok || category.trim().length === 0}
                aria-describedby={imageBusy ? "sw-product-image-wait" : undefined}
              >
                {formLoading ? "Saving..." : (editingProduct ? "Save changes" : "Add product")}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Confirm Deactivate/Reactivate Modal - Superadmin only */}
      {superadmin && (
        <Modal 
          isOpen={!!confirmTarget}
          onClose={() => { if (!confirmLoading) setConfirmTarget(null); }}
          dismissible={!confirmLoading}
          title={confirmTarget?.active ? "Deactivate product" : "Reactivate product"}
        >
          <div className="flex flex-col gap-4 mt-2">
            <p className="text-body text-text-secondary m-0 leading-relaxed">
              {confirmTarget?.active 
                ? `Deactivate "${confirmTarget.name}"? Customers won't see it until you reactivate it.` 
                : `Reactivate "${confirmTarget?.name}"? It will become visible to customers again.`}
            </p>
            <div className="flex justify-end gap-3 mt-4 pt-4 border-t border-border">
              <Button type="button" variant="ghost" onClick={() => setConfirmTarget(null)} disabled={confirmLoading}>
                Cancel
              </Button>
              <Button type="button" variant="primary" onClick={handleConfirmToggle} disabled={confirmLoading}>
                {confirmLoading ? "Working..." : (confirmTarget?.active ? "Deactivate" : "Reactivate")}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <Toast isOpen={!!toastMessage} title={toastMessage} onClose={() => setToastMessage("")} />
    </>
  );
}
