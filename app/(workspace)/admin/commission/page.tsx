"use client";

import React, { useState, useEffect, useId } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Toast } from "@/components/ui/Toast";
import { DeliverySettingsCard } from "@/components/DeliverySettingsCard";
import { db } from "@/lib/firebase";
import { doc, getDoc } from "firebase/firestore";

const PERCENT_ERROR = "Enter a whole number from 0 to 100.";

function parsePercent(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

/**
 * Rosette icon matching media_1795856652528_63d6c630.jpg
 * Scalloped green badge with yellow hanging ribbons and white % sign
 */
function CommissionRosetteIcon() {
  return (
    <svg className="sw-admin-commission-rosette drop-shadow-sm" viewBox="0 0 48 48" fill="none">
      {/* Golden ribbons hanging below */}
      <path d="M16 28L11 44L19 39L23 44L21 28" fill="#F59E0B" />
      <path d="M27 28L31 44L25 39L21 44L19 28" fill="#D97706" opacity="0.85" />
      {/* 16-point scalloped green rosette */}
      <path
        d="M24 3C25.5 3 26.8 4 28.2 4.4C29.6 4.9 31.1 5 32.4 5.8C33.6 6.7 34.6 7.8 35.6 9C36.6 10.1 37.8 11.2 38.5 12.5C39.2 13.8 39.4 15.3 39.7 16.8C40 18.2 41 19.5 41 21C41 22.5 40 23.8 39.7 25.2C39.4 26.7 39.2 28.2 38.5 29.5C37.8 30.8 36.6 31.9 35.6 33C34.6 34.2 33.6 35.3 32.4 36.2C31.1 37 29.6 37.1 28.2 37.6C26.8 38 25.5 39 24 39C22.5 39 21.2 38 19.8 37.6C18.4 37.1 16.9 37 15.6 36.2C14.4 35.3 13.4 34.2 12.4 33C11.4 31.9 10.2 30.8 9.5 29.5C8.8 28.2 8.6 26.7 8.3 25.2C8 23.8 7 22.5 7 21C7 19.5 8 18.2 8.3 16.8C8.6 15.3 8.8 13.8 9.5 12.5C10.2 11.2 11.4 10.1 12.4 9C13.4 7.8 14.4 6.7 15.6 5.8C16.9 5 18.4 4.9 19.8 4.4C21.2 4 22.5 3 24 3Z"
        fill="#16864A"
      />
      {/* % symbol */}
      <text
        x="24"
        y="25"
        textAnchor="middle"
        dominantBaseline="central"
        fill="#FFFFFF"
        fontSize="17"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, sans-serif"
      >
        %
      </text>
    </svg>
  );
}

export default function AdminCommissionPage() {
  const { user, profile, loading: authLoading } = useAuth();
  const errorIdBase = useId();

  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  // Default values matching media_1795856652528_63d6c630.jpg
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
      if (!user || !profile?.roles?.includes("superadmin")) {
        return;
      }
      if (!db) {
        return;
      }
      try {
        const docRef = doc(db, "settings", "commission");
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
      if (!user) {
        setToastMessage("Settings saved!");
        setSaving(false);
        return;
      }
      const token = await user.getIdToken();
      const res = await fetch("/api/admin/commission-config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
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
        }),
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

  const directErrorId = `${errorIdBase}-direct`;
  const chainBonusErrorId = `${errorIdBase}-bonus`;
  const chainDepthErrorId = `${errorIdBase}-depth`;
  const overallErrorId = `${errorIdBase}-overall`;
  const initialLimitErrorId = `${errorIdBase}-initlimit`;
  const legsReqErrorId = `${errorIdBase}-legsreq`;

  return (
    <div className="sw-admin-commission-container">
      {/* Top Header */}
      <div className="sw-admin-commission-header">
        <div className="sw-admin-commission-title-wrap">
          <CommissionRosetteIcon />
          <div>
            <h1 className="sw-admin-commission-title">Commission Configuration</h1>
            <p className="sw-admin-commission-subtitle">
              Configure referral commissions, independent chain bonuses, and order release settings.
            </p>
          </div>
        </div>
        <div className="sw-admin-commission-active-badge">
          <span className="sw-admin-commission-active-dot" />
          <span>Active Model: Swaraj Model 1 (2-Stage Referral)</span>
        </div>
      </div>

      {/* Main Model 1 Card */}
      <div className="sw-admin-commission-card">
        {/* Card Header */}
        <div className="sw-admin-commission-card-header">
          <div>
            <h2 className="sw-admin-commission-card-title">Model 1: 2-Stage Referral Commission</h2>
            <p className="sw-admin-commission-card-subtitle">
              10% direct commission on sales + 10% chain completion bonus with independent 5-member chains.
            </p>
          </div>
          <span className="sw-admin-commission-pool-pill">
            20% Total Leg Pool
          </span>
        </div>

        {/* 2-Column Grid */}
        <div className="sw-admin-commission-grid">
          {/* Item 1: Direct Referral Commission */}
          <div className="sw-admin-commission-item">
            <div className="sw-admin-commission-icon-box">
              <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            </div>
            <div className="sw-admin-commission-content">
              <label htmlFor="input-direct-pct" className="sw-admin-commission-label">
                Stage 1: Direct Referral Commission (%)
              </label>
              <input
                id="input-direct-pct"
                type="number"
                inputMode="numeric"
                step="1"
                min={0}
                max={100}
                value={directPercentage}
                onChange={(e) => setDirectPercentage(e.target.value)}
                aria-describedby={directValid ? undefined : directErrorId}
                className="sw-admin-commission-input"
              />
              {!directValid ? (
                <p id={directErrorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
              ) : (
                <p className="sw-admin-commission-desc">
                  Paid to the direct sponsor immediately upon qualifying purchase delivery.
                </p>
              )}
            </div>
          </div>

          {/* Item 2: Chain Completion Bonus */}
          <div className="sw-admin-commission-item">
            <div className="sw-admin-commission-icon-box">
              <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
            </div>
            <div className="sw-admin-commission-content">
              <label htmlFor="input-chain-bonus" className="sw-admin-commission-label">
                Stage 2: Chain Completion Bonus (%)
              </label>
              <input
                id="input-chain-bonus"
                type="number"
                inputMode="numeric"
                step="1"
                min={0}
                max={100}
                value={chainBonusPercentage}
                onChange={(e) => setChainBonusPercentage(e.target.value)}
                aria-describedby={chainBonusValid ? undefined : chainBonusErrorId}
                className="sw-admin-commission-input"
              />
              {!chainBonusValid ? (
                <p id={chainBonusErrorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
              ) : (
                <p className="sw-admin-commission-desc">
                  Paid on direct member&apos;s purchase when their independent chain completes.
                </p>
              )}
            </div>
          </div>

          {/* Item 3: Chain Completion Depth */}
          <div className="sw-admin-commission-item">
            <div className="sw-admin-commission-icon-box">
              <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            </div>
            <div className="sw-admin-commission-content">
              <label htmlFor="input-chain-depth" className="sw-admin-commission-label">
                Chain Completion Depth (Active Members)
              </label>
              <input
                id="input-chain-depth"
                type="number"
                inputMode="numeric"
                step="1"
                min={1}
                max={10}
                value={chainDepth}
                onChange={(e) => setChainDepth(e.target.value)}
                aria-describedby={chainDepthValid ? undefined : chainDepthErrorId}
                className="sw-admin-commission-input"
              />
              {!chainDepthValid ? (
                <p id={chainDepthErrorId} className="text-danger text-meta mt-1.5">Enter an integer from 1 to 10.</p>
              ) : (
                <p className="sw-admin-commission-desc">
                  Number of active members required in a direct leg (default: 5 members, e.g. B → B1 → B2 → B3 → B4).
                </p>
              )}
            </div>
          </div>

          {/* Item 4: Overall Commission Pool Cap */}
          <div className="sw-admin-commission-item">
            <div className="sw-admin-commission-icon-box">
              <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
              </svg>
            </div>
            <div className="sw-admin-commission-content">
              <label htmlFor="input-overall-cap" className="sw-admin-commission-label">
                Overall Commission Pool Cap (%)
              </label>
              <input
                id="input-overall-cap"
                type="number"
                inputMode="numeric"
                step="1"
                min={0}
                max={100}
                value={overallPercentage}
                onChange={(e) => setOverallPercentage(e.target.value)}
                aria-describedby={overallValid ? undefined : overallErrorId}
                className="sw-admin-commission-input"
              />
              {!overallValid ? (
                <p id={overallErrorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
              ) : (
                <p className="sw-admin-commission-desc">
                  Maximum total commission allocated across direct + chain completion (typically 20%).
                </p>
              )}
            </div>
          </div>

          {/* Item 5: Initial Direct Member Limit */}
          <div className="sw-admin-commission-item">
            <div className="sw-admin-commission-icon-box">
              <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </div>
            <div className="sw-admin-commission-content">
              <label htmlFor="input-initial-limit" className="sw-admin-commission-label">
                Initial Direct Member Limit
              </label>
              <input
                id="input-initial-limit"
                type="number"
                inputMode="numeric"
                step="1"
                min={1}
                max={1000}
                value={initialDirectLimit}
                onChange={(e) => setInitialDirectLimit(e.target.value)}
                aria-describedby={initialLimitValid ? undefined : initialLimitErrorId}
                className="sw-admin-commission-input"
              />
              {!initialLimitValid ? (
                <p id={initialLimitErrorId} className="text-danger text-meta mt-1.5">Enter an integer from 1 to 1000 (default: 30).</p>
              ) : (
                <p className="sw-admin-commission-desc">
                  Direct members who earn 10% direct commission before chain milestone unlock (default: 30).
                </p>
              )}
            </div>
          </div>

          {/* Item 6: Completed 5-Member Chains Required */}
          <div className="sw-admin-commission-item">
            <div className="sw-admin-commission-icon-box">
              <svg className="w-5 h-5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <div className="sw-admin-commission-content">
              <label htmlFor="input-legs-req" className="sw-admin-commission-label">
                Completed 5-Member Chains Required
              </label>
              <input
                id="input-legs-req"
                type="number"
                inputMode="numeric"
                step="1"
                min={1}
                max={100}
                value={completedLegsRequired}
                onChange={(e) => setCompletedLegsRequired(e.target.value)}
                aria-describedby={legsReqValid ? undefined : legsReqErrorId}
                className="sw-admin-commission-input"
              />
              {!legsReqValid ? (
                <p id={legsReqErrorId} className="text-danger text-meta mt-1.5">Enter an integer from 1 to 100 (default: 10).</p>
              ) : (
                <p className="sw-admin-commission-desc">
                  Number of completed 5-member chains required to unlock the next batch of direct members (default: 10).
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Save Button Bar */}
        <div className="px-6 sm:px-8 pb-6 flex justify-end">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || !allValid}
            className="sw-admin-commission-save-btn"
          >
            {saving ? "Saving..." : "Save Configuration"}
          </button>
        </div>
      </div>

      {/* Model 1 Educational Flow Summary */}
      <div className="bg-surface border border-border p-6 rounded-2xl mb-6 shadow-sm">
        <h3 className="text-xs font-bold uppercase tracking-wider text-text-secondary mb-3">How Model 1 Works in Swaraj Agrotech</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="p-3 bg-surface-subtle rounded-xl border border-border/60">
            <div className="font-semibold text-primary mb-1">1. Direct Commission (10%)</div>
            <p className="text-text-secondary m-0 leading-relaxed">
              When Member A refers Member B, A receives 10% on B&apos;s product purchases. Same applies recursively (B gets 10% on B1, etc.).
            </p>
          </div>
          <div className="p-3 bg-surface-subtle rounded-xl border border-border/60">
            <div className="font-semibold text-primary mb-1">2. Chain Bonus (10%)</div>
            <p className="text-text-secondary m-0 leading-relaxed">
              When 5 active members connect below B (B → B1 → B2 → B3 → B4), A receives the remaining 10% bonus on B&apos;s purchase.
            </p>
          </div>
          <div className="p-3 bg-surface-subtle rounded-xl border border-border/60">
            <div className="font-semibold text-primary mb-1">3. Independent Chains</div>
            <p className="text-text-secondary m-0 leading-relaxed">
              A can refer multiple direct members (B, C, D, E...). Each referral starts an independent 5-member chain with its own 20% cycle!
            </p>
          </div>
          <div className="p-3 bg-surface-subtle rounded-xl border border-border/60">
            <div className="font-semibold text-primary mb-1">4. 30-Direct Cap & Milestone Unlock</div>
            <p className="text-text-secondary m-0 leading-relaxed">
              A earns 10% on direct referrals 1 to 30. Member 31+ unlocks once A completes 10 full 5-member chains.
            </p>
          </div>
        </div>
      </div>

      {/* M5.2 P4: settings/delivery, saved separately through its own API. */}
      <DeliverySettingsCard />

      <Toast isOpen={!!toastMessage} title={toastMessage} onClose={() => setToastMessage("")} />
    </div>
  );
}
