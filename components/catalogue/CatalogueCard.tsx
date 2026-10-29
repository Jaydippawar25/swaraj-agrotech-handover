"use client";

import React, { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { LinkButton } from "@/components/ui/LinkButton";
import { ProductImage } from "@/components/ProductImage";
import { formatSizesPrice } from "@/lib/catalogue-price";
import { sizesOnSale, type BadgeKey, type CatalogueProduct, type ListingState } from "@/lib/catalogue/view";

/**
 * M6.2 CR-2 — one catalogue card (UX spec §2.3.5–§2.3.6).
 *
 * Not a link and no hover lift: its only interactive parts are its action(s).
 * States: not listed → "Add to my store"; listed → "Listed · n in stock" and
 * "Edit quantity"; paused → "In your store (paused)" and "Manage in My store";
 * no valid price → "Not available yet". Badges are outline (`silver`) with a
 * coloured icon: the gold and green badge text is under 4.5:1 in the light
 * theme (UX §2.3.5, approved).
 *
 * M6.4 E3b (UX §2.3–§2.4, Q24): the price is "from {lowest size price}" (one
 * size: its price); a listed product reads "Listed · {n} sizes on sale" with
 * "Edit offers", which opens the offers dialog.
 */

function StarIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className="text-gold">
      <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
    </svg>
  );
}

function RepeatIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-primary">
      <path d="M17 2l3 3-3 3" />
      <path d="M4 11V9a4 4 0 0 1 4-4h12" />
      <path d="M7 22l-3-3 3-3" />
      <path d="M20 13v2a4 4 0 0 1-4 4H4" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="currentColor" className="text-text-secondary">
      <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8z" />
    </svg>
  );
}

const BADGE: Record<BadgeKey, { label: string; icon: React.ReactNode }> = {
  best: { label: "Best seller", icon: <StarIcon /> },
  reordered: { label: "Reordered often", icon: <RepeatIcon /> },
  new: { label: "New", icon: <SparkleIcon /> },
};

export interface CatalogueCardProps {
  product: CatalogueProduct;
  listing: ListingState;
  badges: readonly BadgeKey[];
  onAdd: (product: CatalogueProduct) => void;
  onEditOffers: (product: CatalogueProduct, listing: Extract<ListingState, { kind: "listed" }>) => void;
  /** Move focus to "Edit offers" once the card shows it (after an add from this card). */
  focusAction?: boolean;
  onFocused?: () => void;
}

export function CatalogueCard({ product, listing, badges, onAdd, onEditOffers, focusAction = false, onFocused }: CatalogueCardProps) {
  const editRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (focusAction && listing.kind === "listed" && editRef.current) {
      editRef.current.focus();
      onFocused?.();
    }
  }, [focusAction, listing.kind, onFocused]);

  const sellable = product.fromPricePaise !== null;

  let action: React.ReactNode;
  if (!sellable) {
    action = (
      <Button variant="primary" disabled className="w-full min-h-11">
        Not available yet
      </Button>
    );
  } else if (listing.kind === "listed") {
    const onSale = sizesOnSale(product, listing.offers);
    action = (
      <div key="listed" className="flex flex-col gap-2 animate-[sw-fade-in_150ms_ease-out]">
        <p className="m-0 flex items-start gap-1.5 text-meta text-text-secondary">
          <motion.span
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.15 }}
            aria-hidden="true"
            className="text-success font-semibold"
          >
            ✓
          </motion.span>
          <span>
            Listed · {onSale} {onSale === 1 ? "size" : "sizes"} on sale
            {onSale === 0 && " — buyers can't order it yet"}
          </span>
        </p>
        <Button ref={editRef} variant="outline" onClick={() => onEditOffers(product, listing)} className="w-full min-h-11">
          Edit offers
        </Button>
      </div>
    );
  } else if (listing.kind === "paused") {
    action = (
      <div key="paused" className="flex flex-col gap-2 animate-[sw-fade-in_150ms_ease-out]">
        <p className="m-0 text-meta text-text-secondary">In your store (paused)</p>
        <LinkButton href="/store" variant="outline" className="w-full min-h-11">
          Manage in My store
        </LinkButton>
      </div>
    );
  } else {
    action = (
      <Button variant="primary" onClick={() => onAdd(product)} className="w-full min-h-11">
        Add to my store
      </Button>
    );
  }

  return (
    <div className="flex flex-col h-full gap-2 p-3 border border-border rounded-xl bg-surface">
      <ProductImage src={product.imageUrl} alt={product.name} className="w-full aspect-[4/3] rounded-md bg-surface-muted" />
      <div className="flex flex-col gap-1 flex-1">
        <h3 className="m-0 text-title text-text line-clamp-2">{product.name}</h3>
        <p className="m-0 text-meta text-text-secondary">{product.category}</p>
        <p className="m-0 font-display font-semibold text-text tabular-nums">
          {formatSizesPrice(product)}
        </p>
        {badges.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-1">
            {badges.map((key) => (
              <Badge key={key} variant="silver" size="sm" icon={BADGE[key].icon}>
                {BADGE[key].label}
              </Badge>
            ))}
          </div>
        )}
      </div>
      {action}
    </div>
  );
}
