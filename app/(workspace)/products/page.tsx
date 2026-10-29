"use client";

import React, { useEffect, useState } from "react";
import { collection, query, where, orderBy, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Product } from "@/lib/types";
import { useAuth } from "@/components/AuthProvider";
import { ProductCard } from "@/components/ProductCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { Card } from "@/components/ui/Card";

export default function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const { user, loading: authLoading } = useAuth();
  const [error, setError] = useState("");

  useEffect(() => {
    if (authLoading) return;
    
    if (!user) {
      // Optional: handle unauthenticated state if needed, or just let it redirect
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
  }, [user, authLoading]);

  return (
    <>
      <div className="w-full animate-[sw-fade-in_220ms_ease-out]">
        <div className="mb-8">
          <h1 className="text-display font-display font-semibold text-text m-0">
            Products
          </h1>
          <p className="text-body text-text-secondary m-0 mt-2 max-w-2xl">
            Browse our catalog of available products.
          </p>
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
              <Card key={i} padding="p-3" className="border-border">
                <Skeleton className="w-full aspect-[4/3] rounded-md mb-4" />
                <div className="px-1 pb-1">
                  <Skeleton className="w-3/4 h-5 rounded-xs mb-3" />
                  <div className="flex justify-between items-center">
                    <Skeleton className="w-1/3 h-6 rounded-xs" />
                    <Skeleton className="w-1/4 h-6 rounded-full" />
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 bg-surface border border-border rounded-lg text-center">
            <div className="w-12 h-12 rounded-full bg-surface-muted flex items-center justify-center mb-4 text-text-muted">
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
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
    </>
  );
}
