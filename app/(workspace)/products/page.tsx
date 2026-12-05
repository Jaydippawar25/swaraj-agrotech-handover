"use client";

import React, { useEffect, useState } from "react";
import { collection, query, where, orderBy, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
import { ProductCard } from "@/components/ProductCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { Card } from "@/components/ui/Card";
import { useLanguage } from "@/components/LanguageProvider";
import { PublicLayout } from "@/components/landing/PublicLayout";
import { PublicProductsPage } from "@/components/landing/PublicProductsPage";

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const { user, profile, loading: authLoading } = useAuth();
  const [error, setError] = useState("");
  const { t } = useLanguage();

  useEffect(() => {
    if (authLoading) return;

    if (!user || !profile) {
      return;
    }

    if (!db) {
      Promise.resolve().then(() => {
        setError("Database not connected.");
        setLoading(false);
      });
      return;
    }

    const q = query(
      collection(db, "products"),
      where("active", "==", true),
      orderBy("createdAt", "desc")
    );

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
        setError("Couldn't load products. Please refresh and try again.");
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user, profile, authLoading]);

  if (!user || !profile) {
    return (
      <PublicLayout>
        <PublicProductsPage />
      </PublicLayout>
    );
  }

  return (
    <div className="sw-products-page animate-[sw-fade-in_220ms_ease-out]">
      {/* Sunlit green farm panorama hero behind Products header */}
      <div className="sw-products-hero-bg" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/client-home-hero.jpg"
          alt=""
          className="sw-home-hero-img"
        />
        <div className="sw-home-hero-fade" />
        <svg
          className="sw-products-hero-wave"
          viewBox="0 0 1200 48"
          preserveAspectRatio="none"
        >
          <path
            className="sw-products-hero-wave-fill"
            d="M0,48 L0,36 C320,44 620,10 880,14 C1040,16 1130,30 1200,34 L1200,48 Z"
          />
        </svg>
      </div>

      <div className="relative z-10 w-full max-w-290 mx-auto px-4 md:px-[clamp(16px,3vw,32px)] pt-7 md:pt-9 pb-12">
        <div className="mb-8">
          <h1 className="sw-home-welcome-title">
            {t("Products")}
          </h1>
          <p className="sw-home-welcome-sub max-w-2xl">
            {t("Browse our catalog of available products.")}
          </p>
          <div className="sw-products-accent-bar" aria-hidden="true" />
        </div>

        {error ? (
          <div
            role="alert"
            className="p-6 bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] border border-[color-mix(in_oklab,var(--danger)_20%,transparent)] rounded-lg text-danger text-body"
          >
            {error}
          </div>
        ) : loading ? (
          <div
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5"
            aria-busy="true"
            aria-label="Loading products"
          >
            {[...Array(8)].map((_, i) => (
              <Card key={i} padding="p-3" className="border-border rounded-2xl">
                <Skeleton className="w-full aspect-[4/3] rounded-xl mb-4" />
                <div className="px-1 pb-1">
                  <Skeleton className="w-3/4 h-5 rounded-xs mb-3" />
                  <Skeleton className="w-1/3 h-6 rounded-xs" />
                </div>
              </Card>
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 bg-surface border border-border rounded-2xl text-center">
            <div className="w-12 h-12 rounded-full bg-surface-muted flex items-center justify-center mb-4 text-text-muted">
              <svg
                aria-hidden="true"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                <line x1="7" y1="7" x2="7.01" y2="7" />
              </svg>
            </div>
            <h2 className="text-base font-semibold text-text m-0">No products available yet.</h2>
            <p className="text-body text-text-secondary mt-1">Check back later for new additions.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
