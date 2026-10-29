import React from "react";
import Link from "next/link";
import { Product } from "@/lib/types";
import { formatSizesPrice } from "@/lib/catalogue-price";
import { Card } from "@/components/ui/Card";
import { ProductImage } from "@/components/ProductImage";
import { Badge } from "@/components/ui/Badge";

/** M6.4 E3b (UX §2.4, Q24): the price is "from {lowest size price}", or the one size's price. */
export function ProductCard({ product }: { product: Product }) {
  return (
    <Link
      href={`/products/${product.id}`}
      className="group block outline-none rounded-xl focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-transform duration-200 hover:-translate-y-1"
    >
      <Card
        padding="p-3"
        className="h-full border border-border group-hover:border-text-muted transition-colors duration-200"
      >
        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          className="aspect-[4/3] w-full rounded-md mb-4 bg-surface-muted"
        />
        <div className="flex flex-col px-1 pb-1">
          <h3 className="text-text font-medium text-base truncate m-0">
            {product.name}
          </h3>
          <div className="flex items-center justify-between mt-2 gap-2">
            <span className="font-display font-semibold text-text text-lg">
              {formatSizesPrice(product)}
            </span>
            <Badge variant="silver">{product.category}</Badge>
          </div>
        </div>
      </Card>
    </Link>
  );
}
