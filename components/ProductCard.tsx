import React from "react";
import Link from "next/link";
import { Product } from "@/lib/types";
import { formatSizesPrice } from "@/lib/catalogue-price";
import { ProductImage } from "@/components/ProductImage";

/** M6.4 E3b (UX §2.4, Q24): the price is "from {lowest size price}", or the one size's price. */
export function ProductCard({ product }: { product: Product }) {
  return (
    <Link
      href={`/products/${product.id}`}
      className="group block outline-none rounded-2xl focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-transform duration-200 hover:-translate-y-1 no-underline"
    >
      <div className="sw-product-card flex flex-col">
        {/* Top-left organic emerald & lime curved ribbon accent */}
        <svg
          className="sw-product-corner-tl"
          viewBox="0 0 120 88"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="swProdTlLime" x1="0" y1="80" x2="112" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9CE24E" />
              <stop offset="100%" stopColor="#C4F075" />
            </linearGradient>
            <linearGradient id="swProdTlDark" x1="0" y1="54" x2="88" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#166E24" />
              <stop offset="100%" stopColor="#45AA38" />
            </linearGradient>
          </defs>
          <path
            d="M0 0 H108 C64 8 24 34 0 82 Z"
            fill="url(#swProdTlLime)"
          />
          <path
            d="M0 0 H84 C46 7 17 29 0 64 Z"
            fill="url(#swProdTlDark)"
          />
        </svg>

        {/* Bottom-right organic emerald & lime curved ribbon accent */}
        <svg
          className="sw-product-corner-br"
          viewBox="0 0 130 76"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="swProdBrLime" x1="12" y1="76" x2="130" y2="10" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#C8F17B" />
              <stop offset="100%" stopColor="#85D744" />
            </linearGradient>
            <linearGradient id="swProdBrDark" x1="36" y1="76" x2="130" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#3DA436" />
              <stop offset="100%" stopColor="#166D24" />
            </linearGradient>
          </defs>
          <path
            d="M12 76 C56 71 102 45 130 4 V76 Z"
            fill="url(#swProdBrLime)"
          />
          <path
            d="M36 76 C74 71 109 49 130 18 V76 Z"
            fill="url(#swProdBrDark)"
          />
        </svg>

        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          className="sw-product-image-frame mb-3.5 relative z-10"
        />

        <div className="relative z-10 flex flex-col px-2.5 pt-0.5 pb-1">
          <h3 className="text-text font-semibold text-base truncate m-0">
            {product.name}
          </h3>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-display font-extrabold text-text text-xl tracking-tight tabular-nums">
              {formatSizesPrice(product)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
