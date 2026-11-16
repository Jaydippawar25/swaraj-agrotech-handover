"use client";

import React, { useState, useEffect, useId } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Toast } from "@/components/ui/Toast";
import { DeliverySettingsCard } from "@/components/DeliverySettingsCard";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";

const PERCENT_ERROR = "Enter a whole number from 0 to 100.";

/**
 * I-39: percentages are whole numbers from 0 to 100. The API enforces this;
 * the form mirrors it so a decimal is flagged instead of silently truncated.
 */
function parsePercent(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

export default function AdminCommissionPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const errorIdBase = useId();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  // Raw input text, so an invalid value stays visible until it is fixed.
  const [model, setModel] = useState<"model1" | "legacy">("model1");
  const [directPercentage, setDirectPercentage] = useState("10");
  const [chainBonusPercentage, setChainBonusPercentage] = useState("10");
  const [chainDepth, setChainDepth] = useState("5");
  const [initialDirectLimit, setInitialDirectLimit] = useState("30");
  const [completedLegsRequired, setCompletedLegsRequired] = useState("10");
  const [slotsUnlockedPerMilestone, setSlotsUnlockedPerMilestone] = useState("10");
  const [overallPercentage, setOverallPercentage] = useState("20");
  const [distributions, setDistributions] = useState<Record<string, string[]>>({
    length1: ["100"],
    length2: ["60", "40"],
    length3: ["50", "30", "20"],
    length4: ["40", "30", "20", "10"],
    length5: ["40", "25", "20", "10", "5"],
  });

  useEffect(() => {
    async function fetchConfig() {
      if (!user || !profile?.roles.includes('superadmin')) return;
      if (!db) return;
      try {
        const docRef = doc(db, 'settings', 'commission');
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data.model) setModel(data.model);
          if (data.directPercentage !== undefined) setDirectPercentage(String(data.directPercentage));
          if (data.chainBonusPercentage !== undefined) setChainBonusPercentage(String(data.chainBonusPercentage));
          if (data.chainDepth !== undefined) setChainDepth(String(data.chainDepth));
          if (data.initialDirectLimit !== undefined) setInitialDirectLimit(String(data.initialDirectLimit));
          if (data.completedLegsRequired !== undefined) setCompletedLegsRequired(String(data.completedLegsRequired));
          if (data.slotsUnlockedPerMilestone !== undefined) setSlotsUnlockedPerMilestone(String(data.slotsUnlockedPerMilestone));
          if (data.overallPercentage !== undefined) setOverallPercentage(String(data.overallPercentage));
          if (data.distributions) {
            const loaded: Record<string, string[]> = {};
            for (const [key, arr] of Object.entries(data.distributions as Record<string, number[]>)) {
              loaded[key] = arr.map(String);
            }
            setDistributions(loaded);
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    if (!authLoading) fetchConfig();
  }, [authLoading, user, profile]);

  const overallValid = parsePercent(overallPercentage) !== null;
  const directValid = parsePercent(directPercentage) !== null;
  const chainBonusValid = parsePercent(chainBonusPercentage) !== null;
  const parsedDepth = Number(chainDepth);
  const chainDepthValid = Number.isInteger(parsedDepth) && parsedDepth >= 1 && parsedDepth <= 10;
  
  const parsedInitialLimit = Number(initialDirectLimit);
  const initialLimitValid = Number.isInteger(parsedInitialLimit) && parsedInitialLimit >= 1 && parsedInitialLimit <= 1000;
  
  const parsedLegsReq = Number(completedLegsRequired);
  const legsReqValid = Number.isInteger(parsedLegsReq) && parsedLegsReq >= 1 && parsedLegsReq <= 100;
  
  const parsedSlotsUnlocked = Number(slotsUnlockedPerMilestone);
  const slotsUnlockedValid = Number.isInteger(parsedSlotsUnlocked) && parsedSlotsUnlocked >= 1 && parsedSlotsUnlocked <= 100;

  const allValid =
    overallValid &&
    directValid &&
    chainBonusValid &&
    chainDepthValid &&
    initialLimitValid &&
    legsReqValid &&
    slotsUnlockedValid;

  const handleSave = async () => {
    if (!allValid) return;
    setSaving(true);
    try {
      const token = await user?.getIdToken();
      const res = await fetch("/api/admin/commission-config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          model,
          directPercentage: Number(directPercentage),
          chainBonusPercentage: Number(chainBonusPercentage),
          chainDepth: Number(chainDepth),
          initialDirectLimit: Number(initialDirectLimit),
          completedLegsRequired: Number(completedLegsRequired),
          slotsUnlockedPerMilestone: Number(slotsUnlockedPerMilestone),
          overallPercentage: Number(overallPercentage),
          distributions: Object.fromEntries(
            Object.entries(distributions).map(([key, arr]) => [key, arr.map(Number)])
          ),
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save");
      setToastMessage("Saved successfully!");
    } catch (err: unknown) {
      console.error(err);
      setToastMessage(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || loading) return <><div className="p-8">Loading...</div></>;

  const overallErrorId = `${errorIdBase}-overall`;
  const directErrorId = `${errorIdBase}-direct`;
  const chainBonusErrorId = `${errorIdBase}-bonus`;
  const chainDepthErrorId = `${errorIdBase}-depth`;
  const initialLimitErrorId = `${errorIdBase}-initlimit`;
  const legsReqErrorId = `${errorIdBase}-legsreq`;
  const slotsUnlockedErrorId = `${errorIdBase}-slotsunlocked`;

  return (
    <>
      <div className="max-w-4xl mx-auto py-8 animate-[sw-fade-in_220ms_ease-out]">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold">Commission Configuration</h1>
            <p className="text-text-secondary text-sm mt-1">
              Configure referral commissions, independent chain bonuses, and order release settings.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 text-primary border border-primary/20 text-xs font-semibold self-start">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            Active Model: Swaraj Model 1 (2-Stage Referral)
          </div>
        </div>

        {/* Model 1: Core Distribution Settings Card */}
        <div className="bg-surface border border-border p-6 rounded-xl mb-6 shadow-sm">
          <div className="flex items-center justify-between mb-4 border-b border-border/50 pb-3">
            <div>
              <h2 className="text-lg font-bold">Model 1: 2-Stage Referral Commission</h2>
              <p className="text-text-secondary text-xs mt-0.5">
                10% direct commission on sales + 10% chain completion bonus with independent 5-member chains.
              </p>
            </div>
            <span className="px-2.5 py-1 bg-success/15 text-success border border-success/30 rounded-md text-xs font-bold">
              20% Total Leg Pool
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
            <div>
              <Input
                label="Stage 1: Direct Referral Commission (%)"
                type="number"
                inputMode="numeric"
                step="1"
                min={0}
                max={100}
                value={directPercentage}
                error={!directValid}
                aria-describedby={directValid ? undefined : directErrorId}
                onChange={e => setDirectPercentage(e.target.value)}
              />
              {!directValid ? (
                <p id={directErrorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
              ) : (
                <p className="text-text-secondary text-xs mt-1.5">
                  Paid to the direct sponsor immediately upon qualifying purchase delivery.
                </p>
              )}
            </div>

            <div>
              <Input
                label="Stage 2: Chain Completion Bonus (%)"
                type="number"
                inputMode="numeric"
                step="1"
                min={0}
                max={100}
                value={chainBonusPercentage}
                error={!chainBonusValid}
                aria-describedby={chainBonusValid ? undefined : chainBonusErrorId}
                onChange={e => setChainBonusPercentage(e.target.value)}
              />
              {!chainBonusValid ? (
                <p id={chainBonusErrorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
              ) : (
                <p className="text-text-secondary text-xs mt-1.5">
                  Paid on direct member&apos;s purchase when their independent chain completes.
                </p>
              )}
            </div>

            <div>
              <Input
                label="Chain Completion Depth (Active Members)"
                type="number"
                inputMode="numeric"
                step="1"
                min={1}
                max={10}
                value={chainDepth}
                error={!chainDepthValid}
                aria-describedby={chainDepthValid ? undefined : chainDepthErrorId}
                onChange={e => setChainDepth(e.target.value)}
              />
              {!chainDepthValid ? (
                <p id={chainDepthErrorId} className="text-danger text-meta mt-1.5">Enter an integer from 1 to 10.</p>
              ) : (
                <p className="text-text-secondary text-xs mt-1.5">
                  Number of active members required in a direct leg (default: 5 members, e.g. B → B1 → B2 → B3 → B4).
                </p>
              )}
            </div>

            <div>
              <Input
                label="Overall Commission Pool Cap (%)"
                type="number"
                inputMode="numeric"
                step="1"
                min={0}
                max={100}
                value={overallPercentage}
                error={!overallValid}
                aria-describedby={overallValid ? undefined : overallErrorId}
                onChange={e => setOverallPercentage(e.target.value)}
              />
              {!overallValid ? (
                <p id={overallErrorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
              ) : (
                <p className="text-text-secondary text-xs mt-1.5">
                  Maximum total commission allocated across direct + chain completion (typically 20%).
                </p>
              )}
            </div>

            <div>
              <Input
                label="Initial Direct Member Limit"
                type="number"
                inputMode="numeric"
                step="1"
                min={1}
                max={1000}
                value={initialDirectLimit}
                error={!initialLimitValid}
                aria-describedby={initialLimitValid ? undefined : initialLimitErrorId}
                onChange={e => setInitialDirectLimit(e.target.value)}
              />
              {!initialLimitValid ? (
                <p id={initialLimitErrorId} className="text-danger text-meta mt-1.5">Enter an integer from 1 to 1000 (default: 30).</p>
              ) : (
                <p className="text-text-secondary text-xs mt-1.5">
                  Direct members who earn 10% direct commission before chain milestone unlock (default: 30).
                </p>
              )}
            </div>

            <div>
              <Input
                label="Completed 5-Member Chains Required"
                type="number"
                inputMode="numeric"
                step="1"
                min={1}
                max={100}
                value={completedLegsRequired}
                error={!legsReqValid}
                aria-describedby={legsReqValid ? undefined : legsReqErrorId}
                onChange={e => setCompletedLegsRequired(e.target.value)}
              />
              {!legsReqValid ? (
                <p id={legsReqErrorId} className="text-danger text-meta mt-1.5">Enter an integer from 1 to 100 (default: 10).</p>
              ) : (
                <p className="text-text-secondary text-xs mt-1.5">
                  Number of completed 5-member chains required to unlock the next batch of direct members (default: 10).
                </p>
              )}
            </div>

            <div>
              <Input
                label="Direct Member Slots Unlocked per Milestone"
                type="number"
                inputMode="numeric"
                step="1"
                min={1}
                max={100}
                value={slotsUnlockedPerMilestone}
                error={!slotsUnlockedValid}
                aria-describedby={slotsUnlockedValid ? undefined : slotsUnlockedErrorId}
                onChange={e => setSlotsUnlockedPerMilestone(e.target.value)}
              />
              {!slotsUnlockedValid ? (
                <p id={slotsUnlockedErrorId} className="text-danger text-meta mt-1.5">Enter an integer from 1 to 100 (default: 10).</p>
              ) : (
                <p className="text-text-secondary text-xs mt-1.5">
                  Additional direct members unlocked for each milestone of completed chains achieved (default: 10).
                </p>
              )}
            </div>
          </div>

          {/* Model 1 Educational Flow Summary */}
          <div className="bg-surface-secondary/60 rounded-lg p-4 border border-border/60">
            <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary mb-2">How Model 1 Works in Swaraj Agrotech</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3 bg-surface rounded-md border border-border/40">
                <div className="font-semibold text-primary mb-1">1. Direct Commission (10%)</div>
                <p className="text-text-secondary">
                  When Member A refers Member B, A receives 10% on B&apos;s product purchases. Same applies recursively (B gets 10% on B1, etc.).
                </p>
              </div>
              <div className="p-3 bg-surface rounded-md border border-border/40">
                <div className="font-semibold text-primary mb-1">2. Chain Bonus (10%)</div>
                <p className="text-text-secondary">
                  When 5 active members connect below B (B → B1 → B2 → B3 → B4), A receives the remaining 10% bonus on B&apos;s purchase. A&apos;s leg B concludes.
                </p>
              </div>
              <div className="p-3 bg-surface rounded-md border border-border/40">
                <div className="font-semibold text-primary mb-1">3. Independent Chains</div>
                <p className="text-text-secondary">
                  A can refer multiple direct members (B, C, D, E, F...). Each referral starts an independent 5-member chain with its own 20% cycle!
                </p>
              </div>
              <div className="p-3 bg-surface rounded-md border border-border/40">
                <div className="font-semibold text-primary mb-1">4. 30-Direct Cap & Milestone Unlock</div>
                <p className="text-text-secondary">
                  A earns 10% on direct referrals 1 to 30. Member 31+ is locked until A completes 10 full 5-member chains, which unlocks the next 10 members (31 to 40).
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end mb-6">
          <Button variant="primary" onClick={handleSave} loading={saving} disabled={!allValid}>
            Save Configuration
          </Button>
        </div>

        {/* M5.2 P4: settings/delivery, saved separately through its own API. */}
        <DeliverySettingsCard />
      </div>
      <Toast isOpen={!!toastMessage} title={toastMessage} onClose={() => setToastMessage("")} />
    </>
  );
}
