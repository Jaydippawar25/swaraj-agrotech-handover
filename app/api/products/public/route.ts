import { NextResponse } from "next/server";
import { db } from "@/lib/firebase-admin";
import { gstBpToPercent, productGstBp } from "@/lib/gst";
import { sizeLabel, type SizeUnit } from "@/lib/catalogue/sizes";

export interface PublicProductSize {
  id: string;
  label: string;
  pricePaise: number;
}

export interface PublicProductItem {
  id: string;
  name: string;
  category: string;
  imageUrl: string;
  fromPricePaise: number | null;
  gstPercent: string | null;
  sizes: PublicProductSize[];
}

function mapPublicProduct(id: string, data: FirebaseFirestore.DocumentData): PublicProductItem {
  const rawSizes = Array.isArray(data.sizes) ? data.sizes : [];
  const sizes: PublicProductSize[] = rawSizes
    .filter((s): s is Record<string, unknown> => typeof s === "object" && s !== null)
    .map((s, idx) => {
      const amount = typeof s.amount === "number" ? s.amount : null;
      const unit = typeof s.unit === "string" ? (s.unit as SizeUnit) : null;
      const pricePaise = typeof s.pricePaise === "number" && Number.isFinite(s.pricePaise) ? s.pricePaise : 0;
      const label =
        typeof s.label === "string" && s.label.trim()
          ? s.label.trim()
          : sizeLabel(amount, unit);
      return {
        id: typeof s.id === "string" && s.id ? s.id : `sz_${idx}`,
        label,
        pricePaise,
      };
    });

  const validPrices = sizes.map((s) => s.pricePaise).filter((p) => p > 0);
  const fromPricePaise =
    typeof data.fromPricePaise === "number" && data.fromPricePaise > 0
      ? data.fromPricePaise
      : validPrices.length > 0
        ? Math.min(...validPrices)
        : null;

  const gstBp = productGstBp(data);

  return {
    id,
    name: typeof data.name === "string" ? data.name : "Product",
    category: typeof data.category === "string" && data.category.trim() ? data.category.trim() : "Agri Input",
    imageUrl: typeof data.imageUrl === "string" ? data.imageUrl : "",
    fromPricePaise,
    gstPercent: gstBp === null ? null : gstBpToPercent(gstBp),
    sizes,
  };
}

/**
 * Public read endpoint for active Swaraj Agrotech catalog products.
 * Never exposes company base prices or internal cost fields.
 */
export async function GET() {
  try {
    const snap = await db.collection("products").where("active", "==", true).get();
    const products = snap.docs
      .map((d) => mapPublicProduct(d.id, d.data()))
      .sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({ products });
  } catch (error: unknown) {
    console.error("GET /api/products/public error:", error);
    return NextResponse.json({ products: [] }, { status: 200 });
  }
}
