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
  const [overallPercentage, setOverallPercentage] = useState("10");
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
          setOverallPercentage(String(data.overallPercentage));
          const loaded: Record<string, string[]> = {};
          for (const [key, arr] of Object.entries(data.distributions as Record<string, number[]>)) {
            loaded[key] = arr.map(String);
          }
          setDistributions(loaded);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    if (!authLoading) fetchConfig();
  }, [authLoading, user, profile]);

  const handleDistributionChange = (lengthKey: string, index: number, value: string) => {
    setDistributions((prev: Record<string, string[]>) => {
      const newArr = [...prev[lengthKey]];
      newArr[index] = value;
      return { ...prev, [lengthKey]: newArr };
    });
  };

  const overallValid = parsePercent(overallPercentage) !== null;
  const allValid =
    overallValid &&
    Object.values(distributions).every((arr) => arr.every((v) => parsePercent(v) !== null));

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

  return (
    <>
      <div className="max-w-3xl mx-auto py-8 animate-[sw-fade-in_220ms_ease-out]">
        <h1 className="text-2xl font-bold mb-6">Commission Configuration</h1>

        <div className="bg-surface border border-border p-6 rounded-xl mb-6">
          <h2 className="text-lg font-semibold mb-4">Overall Commission Pool</h2>
          <Input
            label="Commission Percentage (%)"
            type="number"
            step="1"
            min={0}
            max={100}
            value={overallPercentage}
            error={!overallValid}
            aria-describedby={overallValid ? undefined : overallErrorId}
            onChange={e => setOverallPercentage(e.target.value)}
          />
          {!overallValid && (
            <p id={overallErrorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
          )}
        </div>

        {[1, 2, 3, 4, 5].map(len => {
          const key = `length${len}`;
          const arr = distributions[key] || [];
          const parsed = arr.map(parsePercent);
          const valuesValid = parsed.every((v) => v !== null);
          const sum = parsed.reduce((a: number, b) => a + (b ?? 0), 0);
          const showSumError = valuesValid && sum !== 100;
          return (
            <div key={key} className={`bg-surface border ${!valuesValid || sum !== 100 ? 'border-danger' : 'border-border'} p-6 rounded-xl mb-6`}>
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">{len} Person Chain Distribution</h2>
                <span className={`text-sm font-medium ${!valuesValid || sum !== 100 ? 'text-danger' : 'text-success'}`}>
                  Total: {valuesValid ? `${sum}%` : '—'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                {arr.map((val: string, i: number) => {
                  const invalid = parsed[i] === null;
                  const errorId = `${errorIdBase}-${key}-${i}`;
                  return (
                    <div key={i}>
                      <Input
                        label={i === 0 ? "Seller (%)" : `Sponsor ${i} (%)`}
                        type="number"
                        step="1"
                        min={0}
                        max={100}
                        value={val}
                        error={invalid}
                        aria-describedby={invalid ? errorId : undefined}
                        onChange={e => handleDistributionChange(key, i, e.target.value)}
                      />
                      {invalid && (
                        <p id={errorId} className="text-danger text-meta mt-1.5">{PERCENT_ERROR}</p>
                      )}
                    </div>
                  );
                })}
              </div>
              {showSumError && <p className="text-danger text-sm mt-3">Distribution must total exactly 100%.</p>}
            </div>
          );
        })}

        <div className="flex justify-end mb-6">
          <Button variant="primary" onClick={handleSave} loading={saving} disabled={!allValid}>Save Configuration</Button>
        </div>

        {/* M5.2 P4: settings/delivery, saved separately through its own API. */}
        <DeliverySettingsCard />
      </div>
      <Toast isOpen={!!toastMessage} title={toastMessage} onClose={() => setToastMessage("")} />
    </>
  );
}
