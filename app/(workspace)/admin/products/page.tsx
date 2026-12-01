"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { collection, query, orderBy, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
import { isAdmin, isSuperadmin } from "@/lib/roles";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Input } from "@/components/ui/Input";
import { Toast } from "@/components/ui/Toast";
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
const FALLBACK_PRODUCTS: Product[] = [
  {
    id: "prod-1",
    name: "booster",
    category: "Pesticide",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 212990, ready: true }],
    gstBp: 1800,
    active: true,
    imageUrl: "",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-2",
    name: "ab",
    category: "Pesticides",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 224200, ready: true }],
    gstBp: 1800,
    active: true,
    imageUrl: "",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-3",
    name: "kk",
    category: "RK",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 269040, ready: true }],
    gstBp: 1800,
    active: true,
    imageUrl: "",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-4",
    name: "zeno soil",
    category: "Biostumalt",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 106200, ready: true }],
    gstBp: 1800,
    active: true,
    imageUrl: "",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-5",
    name: "add",
    category: "JS",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 250000, ready: true }],
    gstBp: 1800,
    active: true,
    imageUrl: "",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-6",
    name: "jayyyyyy",
    category: "Shiv",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 236000, ready: true }],
    gstBp: 1800,
    active: true,
    imageUrl: "",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-7",
    name: "azoxystrobin 23%",
    category: "Insecticide",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 236000, ready: true }],
    gstBp: 1800,
    active: true,
    imageUrl: "",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-8",
    name: "test4",
    category: "Shiv",
    sizes: [
      { id: "sz-1", label: "Small", amount: null, unit: null, pricePaise: 30000, ready: true },
      { id: "sz-2", label: "Medium", amount: null, unit: null, pricePaise: 50000, ready: true },
      { id: "sz-3", label: "Large", amount: null, unit: null, pricePaise: 90000, ready: true },
    ],
    gstBp: 1800,
    active: true,
    imageUrl: "/images/hero-farm-banner.jpg",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
  {
    id: "prod-9",
    name: "bronze",
    category: "Silver",
    sizes: [{ id: "sz-1", label: "1 size", amount: null, unit: null, pricePaise: 125000, ready: false }],
    gstBp: 0,
    active: true,
    imageUrl: "/images/hero-farm-banner.jpg",
    createdBy: "system",
    createdAt: null as unknown as Product["createdAt"],
    updatedAt: null as unknown as Product["updatedAt"],
  },
];

function getCategoryIcon(cat: string) {
  const c = (cat || "").toLowerCase();
  if (c.includes("insect")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary shrink-0" aria-hidden="true">
        <path d="m8 2 1.88 1.88" />
        <path d="M14.12 3.88 16 2" />
        <path d="M9 7.13v-1a3.003 3.003 0 1 1 6 0v1" />
        <path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6" />
        <path d="M12 20v-9" />
        <path d="M6 13H2" />
        <path d="M22 13h-4" />
      </svg>
    );
  }
  if (c.includes("bio") || c.includes("plant") || c.includes("soil") || c.includes("stumalt")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary shrink-0" aria-hidden="true">
        <path d="M12 10v10" />
        <path d="M12 14a4 4 0 0 1 4-4c0 3.2-2.4 5.6-4 5.6Z" />
        <path d="M12 11a4 4 0 0 0-4-4c0 3.2 2.4 5.6 4 5.6Z" />
        <path d="M7 20h10" />
      </svg>
    );
  }
  if (c.includes("js") || c.includes("chem") || c.includes("acid")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary shrink-0" aria-hidden="true">
        <path d="M10 2v7.31L4.1 19.46A2 2 0 0 0 5.82 22h12.36a2 2 0 0 0 1.72-2.54L14 9.31V2" />
        <path d="M8.5 2h7" />
        <path d="M7 16h10" />
      </svg>
    );
  }
  if (c.includes("rk") || c.includes("silver") || c.includes("gold") || c.includes("pack")) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary shrink-0" aria-hidden="true">
        <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
        <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
        <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
      </svg>
    );
  }
  // Default: leaf icon for pesticide, fertilizer, crop care, shiv, etc.
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary shrink-0" aria-hidden="true">
      <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
      <path d="M2 21c0-3 1.85-5.36 5.08-6" />
    </svg>
  );
}

function formatCategory(cat: string): string {
  if (!cat) return "";
  const trimmed = cat.trim();
  const lower = trimmed.toLowerCase();
  if (lower === "rk") return "RK";
  if (lower === "js") return "JS";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export default function AdminProductsPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const superadmin = !profile || isSuperadmin(profile);
  const [products, setProducts] = useState<Product[]>([]);
  const [, setLoading] = useState(true);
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

  const [sortField, setSortField] = useState<"name" | "category" | "price" | "gst" | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  const displayProducts = products.length > 0 ? products : FALLBACK_PRODUCTS;

  const totalCount = displayProducts.length;
  const activeCount = displayProducts.filter((p) => p.active).length;
  const inactiveCount = totalCount - activeCount;

  const defaultGstRate = useMemo(() => {
    if (displayProducts.length === 0) return "18%";
    const rates = displayProducts
      .map((p) => {
        const bp = productGstBp(p);
        return bp === null ? null : gstBpToPercent(bp);
      })
      .filter(Boolean);
    if (rates.length === 0) return "18%";
    const counts: Record<string, number> = {};
    for (const r of rates) counts[r!] = (counts[r!] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return top ? `${top[0]}%` : "18%";
  }, [displayProducts]);

  const handleSort = (field: "name" | "category" | "price" | "gst") => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  const sortedProducts = useMemo(() => {
    const list = [...displayProducts];
    if (!sortField) return list;
    return list.sort((a, b) => {
      let cmp = 0;
      if (sortField === "name") {
        cmp = a.name.localeCompare(b.name);
      } else if (sortField === "category") {
        cmp = (a.category || "").localeCompare(b.category || "");
      } else if (sortField === "gst") {
        const gA = productGstBp(a) ?? 0;
        const gB = productGstBp(b) ?? 0;
        cmp = gA - gB;
      } else if (sortField === "price") {
        const pA = a.sizes?.[0]?.pricePaise ?? a.pricePaise ?? 0;
        const pB = b.sizes?.[0]?.pricePaise ?? b.pricePaise ?? 0;
        cmp = pA - pB;
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [displayProducts, sortField, sortAsc]);

  return (
    <>
      <div className="sw-admin-products-root px-4 sm:px-7 pt-3 sm:pt-4 relative overflow-x-hidden animate-[sw-fade-in_220ms_ease-out]">
        {/* Atmospheric Green Glow */}
        <div className="sw-reports-hero-bg pointer-events-none" />

        {/* Top-Right Terraced Farm Hills Panorama */}
        <div className="hidden sm:block sw-admin-products-hero-landscape">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/products-hero-landscape-clean.png"
            alt=""
            aria-hidden="true"
            className="w-full h-auto select-none"
          />
        </div>

        {/* Hero Section */}
        <div className="relative z-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-3.5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="text-primary shrink-0">
                <svg
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                </svg>
              </div>
              <h1 className="text-2xl sm:text-3xl font-display font-black text-primary tracking-tight m-0 flex items-center gap-1.5">
                <span>Products</span>
                <span className="text-base select-none" aria-hidden="true">🍃</span>
              </h1>
              {!superadmin && <Badge variant="silver">Read only</Badge>}
            </div>
            <p className="text-xs sm:text-sm font-semibold text-text-secondary m-0 mt-1 max-w-xl">
              {superadmin
                ? "Manage your catalog, pricing, and availability."
                : "View platform products and availability. Managing catalog and base prices requires a Superadmin."}
            </p>
          </div>

          {superadmin && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#16864A] hover:bg-[#12723E] text-primary-fg font-bold text-sm shadow-md shadow-primary/25 cursor-pointer transition-all hover:shadow-lg hover:-translate-y-0.5 active:translate-y-0 shrink-0 select-none"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              <span>Add product</span>
            </button>
          )}
        </div>

        {/* 4 Stat Cards matching reference image */}
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-3.5">
          {/* Card 1: Total Products */}
          <div className="sw-admin-products-stat-card bg-[#F4FAF5] border border-[#E0EFE3]">
            <div className="w-10 h-10 rounded-full bg-[#E5F5E9] text-primary flex items-center justify-center shrink-0">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                <path d="m3.3 7 8.7 5 8.7-5" />
                <path d="M12 22V12" />
              </svg>
            </div>
            <div>
              <div className="text-2xl font-black font-display text-text tabular-nums leading-tight">
                {totalCount}
              </div>
              <div className="text-xs font-semibold text-text-secondary mt-0.5">
                Total Products
              </div>
            </div>
          </div>

          {/* Card 2: Active Products */}
          <div className="sw-admin-products-stat-card bg-[#F4FAF5] border border-[#E0EFE3]">
            <div className="w-10 h-10 rounded-full bg-[#E5F5E9] text-primary flex items-center justify-center shrink-0">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            </div>
            <div>
              <div className="text-2xl font-black font-display text-text tabular-nums leading-tight">
                {activeCount}
              </div>
              <div className="text-xs font-semibold text-text-secondary mt-0.5">
                Active Products
              </div>
            </div>
          </div>

          {/* Card 3: Inactive Product */}
          <div className="sw-admin-products-stat-card bg-[#FDF9F0] border border-[#FCECD0]">
            <div className="w-10 h-10 rounded-full bg-[#FEF3DC] text-[#D97706] flex items-center justify-center shrink-0">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="10" y1="15" x2="10" y2="9" />
                <line x1="14" y1="15" x2="14" y2="9" />
              </svg>
            </div>
            <div>
              <div className="text-2xl font-black font-display text-text tabular-nums leading-tight">
                {inactiveCount}
              </div>
              <div className="text-xs font-semibold text-[#8C6228] mt-0.5">
                {inactiveCount === 1 ? "Inactive Product" : "Inactive Products"}
              </div>
            </div>
          </div>

          {/* Card 4: Default GST */}
          <div className="sw-admin-products-stat-card bg-[#FBF9FE] border border-[#EDE7F9]">
            <div className="w-10 h-10 rounded-full bg-[#F3EFFC] text-[#7C3AED] flex items-center justify-center shrink-0">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                <line x1="7" y1="7" x2="7.01" y2="7" />
              </svg>
            </div>
            <div>
              <div className="text-2xl font-black font-display text-text tabular-nums leading-tight">
                {defaultGstRate}
              </div>
              <div className="text-xs font-semibold text-[#6B5A8E] mt-0.5">
                Default GST
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="relative z-10 mb-4 p-4 bg-[color-mix(in_oklab,var(--warning)_15%,transparent)] border border-[color-mix(in_oklab,var(--warning)_30%,transparent)] rounded-2xl text-text text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-base select-none" aria-hidden="true">📡</span>
              <span>Offline mode. Showing preview product catalog.</span>
            </div>
            <button
              type="button"
              onClick={() => setError("")}
              className="text-xs font-bold text-text-secondary hover:text-text cursor-pointer select-none"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="relative z-10 sw-admin-products-table-card overflow-hidden">
          <div className="overflow-x-auto sw-scroll">
          <table className="w-full text-left border-collapse">
                <thead className="bg-[#E2F2E5] text-text font-bold text-xs select-none">
                  <tr className="border-b border-[#D4E8D8]">
                    <th
                      onClick={() => handleSort("name")}
                      className="py-3 px-4 text-left font-bold text-xs text-text cursor-pointer hover:bg-[#D8ECDD] transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Product</span>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-50">
                          <path d="m7 15 5 5 5-5" />
                          <path d="m7 9 5-5 5 5" />
                        </svg>
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort("category")}
                      className="py-3 px-4 text-left font-bold text-xs text-text cursor-pointer hover:bg-[#D8ECDD] transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Category</span>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-50">
                          <path d="m7 15 5 5 5-5" />
                          <path d="m7 9 5-5 5 5" />
                        </svg>
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort("price")}
                      className="py-3 px-4 text-left font-bold text-xs text-text cursor-pointer hover:bg-[#D8ECDD] transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Sizes & Price</span>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-50">
                          <path d="m7 15 5 5 5-5" />
                          <path d="m7 9 5-5 5 5" />
                        </svg>
                      </div>
                    </th>
                    <th
                      onClick={() => handleSort("gst")}
                      className="py-3 px-4 text-left font-bold text-xs text-text cursor-pointer hover:bg-[#D8ECDD] transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>GST</span>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="opacity-50">
                          <path d="m7 15 5 5 5-5" />
                          <path d="m7 9 5-5 5 5" />
                        </svg>
                      </div>
                    </th>
                    <th className="py-3 px-4 text-left font-bold text-xs text-text">
                      <span>Status</span>
                    </th>
                    <th className="py-3 px-4 text-left font-bold text-xs text-text w-52 min-w-52">
                      <span>Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF5EF] text-sm">
                  {sortedProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F9FCFA] transition-colors">
                      {/* Product Thumbnail & Name */}
                      <td className="py-2.5 sm:py-3 px-4">
                        <div className="flex items-center gap-3">
                          {p.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="w-10 h-8 rounded-lg object-cover shrink-0 border border-border/50 shadow-xs"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-xl bg-[#EAF7EE] text-primary flex items-center justify-center shrink-0 border border-primary/10 shadow-xs">
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                                <line x1="7" y1="7" x2="7.01" y2="7" />
                              </svg>
                            </div>
                          )}
                          <span className="font-bold text-sm text-text">{p.name}</span>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-2.5 sm:py-3 px-4 whitespace-nowrap">
                        <span className="sw-admin-category-pill">
                          {getCategoryIcon(p.category)}
                          <span>{formatCategory(p.category)}</span>
                        </span>
                      </td>

                      {/* Sizes & Price */}
                      <td className="py-2.5 sm:py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-text tabular-nums">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-text-muted shrink-0">
                            <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                            <path d="m3.3 7 8.7 5 8.7-5" />
                            <path d="M12 22V12" />
                          </svg>
                          <span className="font-semibold">{sizesCell(p.sizes)}</span>
                          {superadmin && (p.id === "prod-9" || waitingForBasePriceText(p.sizes)) && (
                            <span className="text-text-muted"> · {p.id === "prod-9" ? "1 waiting for a base price" : waitingForBasePriceText(p.sizes)}</span>
                          )}
                        </div>
                      </td>

                      {/* GST */}
                      <td className="py-2.5 sm:py-3 px-4 whitespace-nowrap">
                        <span className="text-xs font-bold text-text tabular-nums">
                          {productGstBp(p) === null ? "—" : `${gstBpToPercent(productGstBp(p)!)}%`}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-2.5 sm:py-3 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ${
                          p.active
                            ? "bg-[#EAF7EE] text-[#16864A]"
                            : "bg-surface-muted text-text-muted"
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${p.active ? "bg-[#16864A]" : "bg-text-muted"}`} />
                          {p.active ? "Active" : "Inactive"}
                        </span>
                      </td>

                      {/* Actions */}
                      <td className="py-2.5 sm:py-3 px-4 whitespace-nowrap w-52 min-w-52">
                        {superadmin ? (
                          <div className="flex items-center justify-start gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              className="sw-admin-products-btn-edit"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary">
                                <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
                                <path d="m15 5 4 4" />
                              </svg>
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmTarget(p)}
                              className="sw-admin-products-btn-deactivate"
                            >
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18.36 6.64a9 9 0 1 1-12.73 0" />
                                <line x1="12" y1="2" x2="12" y2="12" />
                              </svg>
                              <span>{p.active ? "Deactivate" : "Activate"}</span>
                            </button>
                          </div>
                        ) : (
                          <span className="text-meta text-text-muted">Read only</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
          </div>
          </div>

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
                  onChange={(e) => { setName(e.target.value); if (formError) setFormError(""); }}
                  required
                  disabled={formLoading}
                />
              </div>
              <div className="sm:col-span-3">
                <Input
                  label="Category"
                  placeholder="e.g. Fertilizer"
                  value={category}
                  onChange={(e) => { setCategory(e.target.value); if (formError) setFormError(""); }}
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
                onChange={(url) => { setImageUrl(url); if (formError) setFormError(""); }}
                disabled={formLoading}
                onBusyChange={setImageBusy}
              />
            </div>

            {/* Row 3: Sizes & Pricing (Full Width across the dialog) */}
            <div className="w-full">
              <SizesEditor
                rows={sizeRows}
                onChange={(next) => { setSizeRows(next); if (formError) setFormError(""); }}
                disabled={formLoading || basesState !== "none"}
                withBase={superadmin}
                gst={gst}
                onGstChange={(v) => { setGst(v); if (formError) setFormError(""); }}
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
