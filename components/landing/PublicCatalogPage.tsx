"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import type { PublicProductItem } from "@/app/api/products/public/route";
import { ArrowRight, Package, ShoppingBag, Tag } from "./icons";

function formatPricePaise(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PublicCatalogPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const router = useRouter();

  const [products, setProducts] = useState<PublicProductItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/products/public", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { products?: PublicProductItem[] };
        if (!cancelled && Array.isArray(body.products)) {
          setProducts(body.products);
        }
      } catch {
        // Keep empty list gracefully
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return ["all", ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.sizes.some((s) => s.label.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [products, categoryFilter, search]);

  const handleOpenProduct = (productId: string) => {
    if (authLoading) return;

    const targetPath = `/products/${encodeURIComponent(productId)}`;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(targetPath)}`);
      return;
    }

    const roles = profile?.roles ?? [];
    const isClient = roles.includes("client");
    const isSuperadmin = roles.includes("superadmin");

    if (isSuperadmin && !isClient) {
      router.push("/admin/products");
      return;
    }

    router.push(targetPath);
  };

  return (
    <div className="bg-gradient-to-b from-emerald-50/70 via-white to-emerald-50/30 min-h-[75vh]">
      {/* Public Header Banner */}
      <section className="border-b border-emerald-100 bg-gradient-to-br from-emerald-50 via-white to-lime-50/50 py-14 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white border border-emerald-200 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-700 shadow-2xs">
                <Package className="h-3.5 w-3.5" />
                Swaraj Agrotech Catalogue
              </span>
              <h1 className="mt-3 text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900">
                Our <span className="text-[#12682c]">Products</span>
              </h1>
              <p className="mt-2.5 max-w-2xl text-base text-slate-600">
                Explore quality-assured bio-fertilizers, soil conditioners, micronutrients, and
                crop protection. Click any product to view details and order in the dashboard.
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-emerald-100 px-5 py-3 shadow-xs text-sm shrink-0">
              <span className="text-slate-500">Available Products:</span>{" "}
              <span className="font-extrabold text-[#12682c] tabular-nums">{products.length}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Filters & Products Grid */}
      <section className="py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Category Pills & Search */}
          <div className="rounded-2xl bg-white border border-emerald-100 p-4 shadow-sm mb-8 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-4 py-2 rounded-full text-xs font-bold cursor-pointer transition-colors border ${
                    categoryFilter === cat
                      ? "bg-[#12682c] text-white border-[#12682c]"
                      : "bg-emerald-50/60 text-slate-700 border-emerald-100 hover:bg-emerald-100/70"
                  }`}
                >
                  {cat === "all" ? `All (${products.length})` : cat}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search products..."
              aria-label="Search products"
              className="h-10 px-4 rounded-full border border-emerald-200 bg-white text-sm text-slate-800 placeholder:text-slate-400 outline-none focus:border-emerald-600 min-w-60"
            />
          </div>

          {loading ? (
            <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-96 rounded-3xl bg-emerald-50/70 border border-emerald-100 animate-pulse" />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-3xl bg-white border border-emerald-100 p-12 text-center shadow-sm">
              <h2 className="text-xl font-bold text-slate-900 m-0">
                {products.length === 0 ? "No products published yet" : "No matching products"}
              </h2>
              <p className="text-sm text-slate-600 mt-2 mb-0">
                {products.length === 0
                  ? "Active products added from the admin dashboard will appear here automatically."
                  : "Try clearing your search or selecting a different category."}
              </p>
            </div>
          ) : (
            <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((product) => (
                <article
                  key={product.id}
                  onClick={() => handleOpenProduct(product.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleOpenProduct(product.id);
                    }
                  }}
                  className="group cursor-pointer relative rounded-3xl p-[2px] bg-gradient-to-br from-emerald-300 via-green-400 to-emerald-600 shadow-[0_12px_30px_-14px_rgba(16,80,32,0.22)] hover:from-emerald-500 hover:via-lime-400 hover:to-emerald-700 hover:-translate-y-1.5 hover:shadow-[0_24px_48px_-14px_rgba(22,163,74,0.34)] transition-all duration-300 flex flex-col"
                >
                  <div className="rounded-[22px] bg-white overflow-hidden flex-1 flex flex-col">
                    <div className="relative h-56 overflow-hidden bg-emerald-50">
                      {product.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                      ) : (
                        <div className="h-full w-full bg-gradient-to-br from-emerald-100 via-lime-50 to-emerald-50 flex items-center justify-center">
                          <Package className="h-12 w-12 text-emerald-700/40" />
                        </div>
                      )}

                      <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 backdrop-blur-xs px-3 py-1 text-[11px] font-bold text-emerald-800 shadow-xs">
                        <Tag className="h-3 w-3" />
                        {product.category}
                      </span>
                    </div>

                    <div className="p-6 flex-1 flex flex-col justify-between bg-white">
                      <div>
                        <h2 className="text-lg font-extrabold text-slate-900 group-hover:text-emerald-700 transition-colors m-0">
                          {product.name}
                        </h2>

                        {product.sizes.length > 0 && (
                          <div className="mt-4">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                              Available Sizes
                            </span>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {product.sizes.slice(0, 5).map((size) => (
                                <span
                                  key={size.id}
                                  className="rounded-lg border border-emerald-100 bg-emerald-50/80 px-2.5 py-1 text-xs font-semibold text-emerald-800"
                                >
                                  {size.label}
                                </span>
                              ))}
                              {product.sizes.length > 5 && (
                                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600">
                                  +{product.sizes.length - 5} more
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="mt-6 pt-4 border-t border-slate-100 space-y-4">
                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            {product.fromPricePaise !== null ? (
                              <>
                                <span className="text-xs font-medium text-slate-500 mr-1">
                                  {product.sizes.length > 1 ? "From" : "Price"}
                                </span>
                                <span className="text-2xl font-extrabold text-emerald-800 tabular-nums">
                                  {formatPricePaise(product.fromPricePaise)}
                                </span>
                              </>
                            ) : (
                              <span className="text-sm font-semibold text-slate-500">
                                View pricing in dashboard
                              </span>
                            )}
                          </div>
                          {product.gstPercent !== null && (
                            <span className="text-xs font-medium text-slate-500">
                              + {product.gstPercent}% GST
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenProduct(product.id);
                          }}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[#12682c] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#0d4e20] transition-all cursor-pointer border-none"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          <span>{user ? "Open in Dashboard" : "Login to Order"}</span>
                          <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-0.5 transition-transform" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
