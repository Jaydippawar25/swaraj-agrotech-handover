"use client";

import React, { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LinkButton } from "@/components/ui/LinkButton";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { Toast } from "@/components/ui/Toast";
import { saveListingOffers } from "@/lib/listings-client";
import { savedToast } from "@/lib/catalogue/offers-form";
import type { OfferInput } from "@/lib/catalogue/sizes";
import type { ListingOffer } from "@/lib/types";
import {
  NO_FILTERS,
  PRODUCT_CAP,
  allTiesNote,
  badgesFor,
  categoryGroups,
  defaultSort,
  filterProducts,
  freshnessLabel,
  recommendationRows,
  rowsVisible,
  sortProducts,
  type CatalogueFilters,
  type CatalogueProduct,
  type ListingState,
  type RowKey,
  type SortKey,
} from "@/lib/catalogue/view";
import { useCatalogueData } from "@/components/catalogue/useCatalogueData";
import { CatalogueToolbar } from "@/components/catalogue/CatalogueToolbar";
import { RecommendationRow, RowItem } from "@/components/catalogue/RecommendationRow";
import { CatalogueGrid, GridList } from "@/components/catalogue/CatalogueGrid";
import { CatalogueCard } from "@/components/catalogue/CatalogueCard";
import { ListingOffersDialog } from "@/components/catalogue/ListingOffersDialog";

/**
 * M6.2 CR-2 — `/store/catalogue` (UX spec §2.3, approved with changes 1 and 2).
 *
 * Recommendation rows (default view only), then the full grid with search,
 * categories, sort and "Not listed yet". Adding is one listing create with the
 * chosen quantity (plan F8); "Edit quantity" is the existing update. The grid
 * renders only once stats have settled, so its order never jumps; the default
 * sort is fixed at that moment (Best selling with stats, otherwise Newest).
 *
 * M6.4 E3b (UX §2.3): Add to my store and Edit offers open the offers dialog
 * (sizes, pack of N, packs in stock); it saves through
 * `PUT /api/me/listings/[productId]`. Prices are never entered.
 */

const SEARCH_DEBOUNCE_MS = 150;

type DialogTarget =
  | { mode: "add"; product: CatalogueProduct; context: RowKey | "grid" }
  | { mode: "edit"; product: CatalogueProduct; offers: Record<string, ListingOffer>; context: RowKey | "grid" };

function SkeletonCards({ count, row = false }: { count: number; row?: boolean }) {
  return (
    <div className={row ? "flex gap-3 overflow-hidden" : "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4"}>
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className={`${row ? "w-40 md:w-48 shrink-0" : ""} h-72 rounded-xl`} />
      ))}
    </div>
  );
}

export default function CataloguePage() {
  const data = useCatalogueData();
  const { stats, statsSettled } = data;

  const [searchText, setSearchText] = useState("");
  const [filters, setFilters] = useState<CatalogueFilters>(NO_FILTERS);
  const [sortChoice, setSortChoice] = useState<SortKey | null>(null);
  const [dialog, setDialog] = useState<DialogTarget | null>(null);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const [toast, setToast] = useState<{ title: string; description?: string } | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The default sort is decided once, when stats first settle, so a late
  // arrival never reorders a grid the user is already reading.
  const [settledDefault, setSettledDefault] = useState<SortKey | null>(null);
  const statsAvailable = stats.status === "ready";
  // "Now" for New arrivals and the freshness line, taken once when the page opens.
  const [nowMillis] = useState(() => Date.now());

  if (statsSettled && settledDefault === null) setSettledDefault(defaultSort(statsAvailable));
  const pageDefaultSort: SortKey = settledDefault ?? defaultSort(statsAvailable);
  const sort: SortKey = sortChoice ?? pageDefaultSort;

  const onSearchText = (text: string) => {
    setSearchText(text);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => setFilters((f) => ({ ...f, query: text })), SEARCH_DEBOUNCE_MS);
  };
  const clearFilters = () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setSearchText("");
    setFilters(NO_FILTERS);
  };

  const products = useMemo(() => (data.products.status === "ready" ? data.products.value.products : []), [data.products]);
  const statsProducts = stats.status === "ready" ? stats.products : null;

  const rows = useMemo(() => recommendationRows(products, statsProducts, nowMillis), [products, statsProducts, nowMillis]);
  const categories = useMemo(() => categoryGroups(products), [products]);
  const filtered = useMemo(
    () => sortProducts(filterProducts(products, filters, data.listingOf), sort, statsProducts),
    [products, filters, data.listingOf, sort, statsProducts]
  );
  // v0.4.2: any sort but the page's default hides the rows, so the re-ordered grid
  // sits right under the toolbar (UX §2.3.3, approval row 6).
  const showRows = rowsVisible(filters, sort, pageDefaultSort);
  const tiesNote = statsSettled ? allTiesNote(filtered, sort, statsProducts) : null;

  const handleFocused = useCallback(() => setFocusTarget(null), []);
  const closeToast = useCallback(() => setToast(null), []);

  const openAdd = (product: CatalogueProduct, context: RowKey | "grid") => setDialog({ mode: "add", product, context });
  const openEdit = (product: CatalogueProduct, listing: Extract<ListingState, { kind: "listed" }>, context: RowKey | "grid") =>
    setDialog({ mode: "edit", product, offers: listing.offers, context });

  /** Saves the offers; the dialog shows the server's message if it throws. */
  const submitDialog = async (offers: OfferInput[]) => {
    if (!dialog || !data.uid) throw new Error("You are not signed in.");
    const target = dialog;
    await saveListingOffers(target.product.id, offers);
    setDialog(null);
    if (target.mode === "add") setFocusTarget(`${target.context}:${target.product.id}`);
    setToast({ title: savedToast(target.product.name, offers) });
  };

  const card = (product: CatalogueProduct, context: RowKey | "grid") => (
    <CatalogueCard
      product={product}
      listing={data.listingOf(product.id)}
      badges={badgesFor(product.id, rows, context)}
      onAdd={(p) => openAdd(p, context)}
      onEditOffers={(p, l) => openEdit(p, l, context)}
      focusAction={focusTarget === `${context}:${product.id}`}
      onFocused={handleFocused}
    />
  );

  const loadError =
    data.products.status === "error" ? data.products.message : data.listings.status === "error" ? data.listings.message : null;
  const loading = data.products.status === "loading" || data.listings.status === "loading";
  const liveText = showRows ? "" : filtered.length === 0 ? "No products match" : `${filtered.length} ${filtered.length === 1 ? "product" : "products"}`;

  let body: React.ReactNode;
  if (loadError) {
    body = <ErrorState title="Couldn't load the catalogue" message={loadError} onRetry={data.retry} />;
  } else if (loading) {
    body = (
      <div aria-busy="true" className="flex flex-col gap-8">
        <span className="sr-only">Loading the catalogue</span>
        <Skeleton className="h-11 w-full rounded-md" />
        <SkeletonCards count={3} row />
        <SkeletonCards count={4} />
      </div>
    );
  } else if (products.length === 0) {
    body = (
      <EmptyState
        title="No products in the catalogue yet"
        description="Products added by the Swaraj Agrotech team will appear here."
        action={<LinkButton href="/store" variant="outline" className="min-h-11">Back to My store</LinkButton>}
      />
    );
  } else {
    let gridContent: React.ReactNode;
    if (!statsSettled) {
      gridContent = (
        <div aria-busy="true">
          <span className="sr-only">Loading the catalogue</span>
          <SkeletonCards count={4} />
        </div>
      );
    } else if (filtered.length > 0) {
      gridContent = (
        <GridList>
          {filtered.map((p) => (
            <li key={p.id}>{card(p, "grid")}</li>
          ))}
        </GridList>
      );
    } else if (filters.notListedOnly && filters.query.trim() === "" && filters.category === null) {
      gridContent = (
        <EmptyState
          title="You've added every product in the catalogue."
          action={
            <Button variant="outline" onClick={() => setFilters((f) => ({ ...f, notListedOnly: false }))} className="min-h-11">
              Show all products
            </Button>
          }
        />
      );
    } else {
      const categoryLabel = categories.find((c) => c.key === filters.category)?.label;
      gridContent = (
        <EmptyState
          title={filters.query.trim() ? `No products match "${filters.query.trim()}"` : `No products in ${categoryLabel ?? "this category"}`}
          description="Try another word or category."
          action={
            <Button variant="ghost" onClick={clearFilters} className="min-h-11">
              Clear filters
            </Button>
          }
        />
      );
    }

    body = (
      <div className="flex flex-col gap-8">
        <CatalogueToolbar
          searchText={searchText}
          onSearchText={onSearchText}
          categories={categories}
          category={filters.category}
          onCategory={(key) => setFilters((f) => ({ ...f, category: key }))}
          sort={sort}
          onSort={setSortChoice}
          statsAvailable={statsAvailable}
          notListedOnly={filters.notListedOnly}
          onNotListedOnly={(on) => setFilters((f) => ({ ...f, notListedOnly: on }))}
        />

        {showRows && (
          <div className="flex flex-col gap-8">
            {stats.status === "loading" && <SkeletonCards count={3} row />}
            {stats.status === "failed" && (
              <p role="status" className="m-0 flex items-start gap-1.5 text-body text-text-secondary">
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="shrink-0 mt-0.5">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5M12 7.5v.01" />
                </svg>
                Recommendations aren&apos;t available right now. You can still browse and add every product below.
              </p>
            )}
            {rows.map((row) => (
              <RecommendationRow key={row.key} rowKey={row.key}>
                {row.products.map((p) => (
                  <RowItem key={p.id}>{card(p, row.key)}</RowItem>
                ))}
              </RecommendationRow>
            ))}
            {stats.status === "ready" && rows.length > 0 && (
              <p className="m-0 -mt-4 text-meta text-text-secondary">
                Based on sales in the last 30 and 90 days · {freshnessLabel(stats.computedAtMillis, nowMillis)}
              </p>
            )}
          </div>
        )}

        <CatalogueGrid
          count={statsSettled ? filtered.length : products.length}
          notice={
            <>
              {tiesNote && (
                <p role="status" className="m-0 text-meta text-text-secondary">
                  {tiesNote}
                </p>
              )}
              {data.products.status === "ready" && data.products.value.capped && (
                <p className="m-0 text-meta text-text-secondary">
                  Showing the newest {PRODUCT_CAP} products. Search to find others in this list.
                </p>
              )}
            </>
          }
        >
          {gridContent}
        </CatalogueGrid>
      </div>
    );
  }

  return (
    <div className="w-full">
      <Link
        href="/store"
        className="inline-flex items-center gap-1 min-h-11 mb-2 rounded-sm text-label text-text-secondary no-underline hover:text-text focus-visible:outline-none focus-visible:shadow-focus-ring"
      >
        <span aria-hidden="true">‹</span> My store
      </Link>
      <PageHeader title="Catalogue" description="Pick products to sell. Choose the sizes, the pack and your stock, and it's in your store." />

      {body}

      <p aria-live="polite" className="sr-only">
        {liveText}
      </p>

      {dialog && (
        <ListingOffersDialog
          productName={dialog.product.name}
          sizes={dialog.product.sizes}
          saved={dialog.mode === "edit" ? dialog.offers : null}
          onSubmit={submitDialog}
          onClose={() => setDialog(null)}
        />
      )}

      <Toast isOpen={!!toast} title={toast?.title ?? ""} description={toast?.description} onClose={closeToast} />
    </div>
  );
}
