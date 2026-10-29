"use client";

import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import { doc, setDoc, onSnapshot, serverTimestamp } from "firebase/firestore";
import type { Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { Cart, CartItem } from "@/lib/types";
import { mergeCartItem, sameLine } from "@/lib/cart-view";

/**
 * M6.4 E3b (UX §2.5): a cart line is a product, a seller and a size, in packs
 * (`lib/cart-view.ts`); `line` names one by those three. Adding the same line
 * with the same pack adds packs; with another pack it replaces the line.
 */
export type CartLineRef = Pick<CartItem, "productId" | "sellerId" | "sizeId">;

interface CartContextType {
  cart: Cart | null;
  loading: boolean;
  addItem: (item: CartItem) => Promise<void>;
  removeItem: (line: CartLineRef) => Promise<void>;
  updateQty: (line: CartLineRef, qty: number) => Promise<void>;
  clearCart: () => Promise<void>;
}

const CartContext = createContext<CartContextType | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [cart, setCart] = useState<Cart | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user || !db) {
      // Deferred to a microtask so the first state update is not synchronous
      // inside the effect, and cancelled on unmount so a signed-out reset can't
      // land on a gone component. Timing only: the same states, one tick later.
      let cancelled = false;
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setCart(null);
        setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }

    const cartRef = doc(db, "carts", user.uid);
    
    // Listen for realtime cart updates
    const unsubscribe = onSnapshot(
      cartRef,
      (docSnap) => {
        if (docSnap.exists()) {
          setCart({ id: docSnap.id, ...docSnap.data() } as Cart);
        } else {
          setCart({
            id: user.uid,
            buyerId: user.uid,
            items: [],
            // A FieldValue sentinel standing in for the server's Timestamp; it
            // resolves on write, and nothing reads it before then.
            updatedAt: serverTimestamp() as unknown as Timestamp
          });
        }
        setLoading(false);
      },
      (err) => {
        console.error("Cart subscription error:", err);
        setLoading(false);
      }
    );

    return () => unsubscribe();
  }, [user]);

  const syncCart = useCallback(async (newItems: CartItem[]) => {
    if (!user || !db) return;
    const cartRef = doc(db, "carts", user.uid);
    await setDoc(cartRef, {
      buyerId: user.uid,
      items: newItems,
      updatedAt: serverTimestamp()
    }, { merge: true }); // Merge ensures we don't break security rule if missing fields? Rule allows create and update.
    // Wait, the rule checks hasOnly(['buyerId', 'items', 'updatedAt']).
  }, [user]);

  const addItem = useCallback(async (item: CartItem) => {
    if (!cart) return;
    await syncCart(mergeCartItem(cart.items, item));
  }, [cart, syncCart]);

  const removeItem = useCallback(async (line: CartLineRef) => {
    if (!cart) return;
    const newItems = cart.items.filter((i) => !sameLine(i, line));
    await syncCart(newItems);
  }, [cart, syncCart]);

  const updateQty = useCallback(async (line: CartLineRef, qty: number) => {
    if (!cart) return;
    if (qty < 1) {
        await removeItem(line);
        return;
    }
    const newItems = cart.items.map(i => {
      if (sameLine(i, line)) {
        return { ...i, qty };
      }
      return i;
    });
    await syncCart(newItems);
  }, [cart, removeItem, syncCart]);

  const clearCart = useCallback(async () => {
    if (!cart) return;
    await syncCart([]);
  }, [cart, syncCart]);

  return (
    <CartContext.Provider value={{ cart, loading, addItem, removeItem, updateQty, clearCart }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
