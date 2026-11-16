"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Table, Thead, Tbody, Tr, Th, Td } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import type { CommissionRecord } from "@/lib/types";
import { formatCataloguePaise } from "@/lib/catalogue-price";
import { db } from "@/lib/firebase";
import { collection, query, where, getDocs } from "firebase/firestore";

export default function StoreCommissionsPage() {
  const { user, loading: authLoading } = useAuth();

  const [loading, setLoading] = useState(true);
  const [commissions, setCommissions] = useState<CommissionRecord[]>([]);

  useEffect(() => {
    async function fetchCommissions() {
      if (!user || !db) return;
      try {
        const q = query(
          collection(db, 'commissions'),
          where('recipientId', '==', user.uid)
        );
        const snap = await getDocs(q);
        const data: CommissionRecord[] = [];
        snap.forEach(d => {
          data.push({ id: d.id, ...d.data() } as CommissionRecord);
        });
        // Sort in memory since we might not have a composite index for recipientId + createdAt.
        // `createdAt` is a Firestore Timestamp in practice, but the stored type
        // allows a string or millis too, so read it defensively.
        const millis = (v: CommissionRecord["createdAt"]): number => {
          const ts = v as { toMillis?: () => number } | undefined;
          if (typeof ts?.toMillis === "function") return ts.toMillis();
          if (typeof v === "number") return v;
          if (typeof v === "string") return new Date(v).getTime();
          return 0;
        };
        data.sort((a, b) => millis(b.createdAt) - millis(a.createdAt));
        setCommissions(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    if (!authLoading) fetchCommissions();
  }, [authLoading, user]);

  return (
    <>
      <div className="max-w-5xl mx-auto py-8 animate-[sw-fade-in_220ms_ease-out]">
        <h1 className="text-2xl font-bold mb-2">My Commissions</h1>
        <p className="text-text-secondary mb-8">View your earned commissions from your sales and your network.</p>

        {loading ? (
          <div>Loading...</div>
        ) : commissions.length === 0 ? (
          <div className="bg-surface border border-border p-8 rounded-xl text-center text-text-secondary">
            No commissions found.
          </div>
        ) : (
          <div className="overflow-x-auto bg-surface border border-border rounded-xl">
            <Table>
              <Thead>
                <Tr>
                  <Th>Order ID</Th>
                  <Th>Status</Th>
                  <Th>Position</Th>
                  <Th align="right">Order Total</Th>
                  <Th align="right">Commission</Th>
                </Tr>
              </Thead>
              <Tbody>
                {commissions.map(c => (
                  <Tr key={c.id}>
                    <Td><span className="text-sm font-mono text-text-secondary">{c.orderId}</span></Td>
                    <Td>
                      {c.status === 'available' ? <Badge variant="success">Available</Badge> : 
                       c.status === 'pending' ? <Badge variant="warning">Pending Delivery</Badge> : 
                       <Badge variant="danger">Reversed</Badge>}
                    </Td>
                    <Td>
                      <span className="text-sm font-medium">
                        {c.commissionType === "chain_completion"
                          ? "10% Chain Bonus (5-Level)"
                          : c.commissionType === "direct"
                          ? "10% Direct Referral"
                          : c.sponsorPosition === 1
                          ? "Seller"
                          : `Sponsor L${c.sponsorPosition - 1}`}
                      </span>
                    </Td>
                    <Td align="right">
                      {formatCataloguePaise(c.orderTotalPaise)}
                    </Td>
                    <Td align="right">
                      {/* M5.2 P5: a reversed commission was never paid; show it struck through, not as earnings. */}
                      <span className={c.status === 'reversed' ? 'text-text-muted line-through' : 'font-bold text-success'}>
                        {formatCataloguePaise(c.amountPaise)}
                      </span>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </div>
        )}
      </div>
    </>
  );
}
