"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { ProductImage } from "@/components/ProductImage";
import { formatPaise } from "@/lib/money";
import { checkImageFile, diagnoseLeafImage } from "@/lib/scanner/infer";
import type { ScannerConditionResponse, ScannerInferenceResult } from "@/lib/scanner/types";
import { pageVariants, fadeVariants, staggerContainer, staggerItem } from "@/lib/motion";
import { SITE_SETTINGS } from "@/components/landing/data";

interface ScannerConfigState {
  enabled: boolean;
  minConfidenceBp: number;
  modelVersion: string;
  supportedCrops: string[];
}

const CROPS_META: Record<string, { en: string; mr: string; icon: string }> = {
  apple: { en: "Apple", mr: "सफरचंद", icon: "🍎" },
  blueberry: { en: "Blueberry", mr: "ब्लूबेरी", icon: "🫐" },
  cherry: { en: "Cherry", mr: "चेरी", icon: "🍒" },
  corn: { en: "Corn (Maize)", mr: "मका", icon: "🌽" },
  grape: { en: "Grape", mr: "द्राक्षे", icon: "🍇" },
  orange: { en: "Orange", mr: "संत्री", icon: "🍊" },
  peach: { en: "Peach", mr: "पीच", icon: "🍑" },
  bell_pepper: { en: "Bell Pepper", mr: "शिमला मिरची", icon: "🫑" },
  potato: { en: "Potato", mr: "बटाटा", icon: "🥔" },
  raspberry: { en: "Raspberry", mr: "रास्पबेरी", icon: "🍓" },
  soybean: { en: "Soybean", mr: "सोयाबीन", icon: "🌱" },
  squash: { en: "Squash", mr: "भोपळा", icon: "🎃" },
  strawberry: { en: "Strawberry", mr: "स्ट्रॉबेरी", icon: "🍓" },
  tomato: { en: "Tomato", mr: "टोमॅटो", icon: "🍅" },
};

export default function CropScannerPage() {
  const { user } = useAuth();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const previewImgRef = useRef<HTMLImageElement>(null);

  const [config, setConfig] = useState<ScannerConfigState | null>(null);
  const [configLoading, setConfigLoading] = useState(true);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [analyzing, setAnalyzing] = useState(false);
  const [inferenceResult, setInferenceResult] = useState<ScannerInferenceResult | null>(null);
  const [conditionData, setConditionData] = useState<ScannerConditionResponse | null>(null);
  const [conditionLoading, setConditionLoading] = useState(false);

  const [showCropsList, setShowCropsList] = useState(false);
  const [showTips, setShowTips] = useState(false);
  const [language, setLanguage] = useState<"en" | "mr">("en");

  // Fetch scanner config on mount
  useEffect(() => {
    let cancelled = false;
    async function loadConfig() {
      try {
        if (!user) return;
        const token = await user.getIdToken();
        const res = await fetch("/api/scanner/config", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error("Failed to load scanner settings");
        const data = (await res.json()) as ScannerConfigState;
        if (!cancelled) {
          setConfig(data);
          setConfigLoading(false);
        }
      } catch (err) {
        console.error("Config fetch error:", err);
        if (!cancelled) setConfigLoading(false);
      }
    }
    loadConfig();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Clean up object URL when file changes
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleFileSelect = (file: File | null) => {
    setFileError(null);
    setInferenceResult(null);
    setConditionData(null);

    if (!file) {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      return;
    }

    const check = checkImageFile(file);
    if (!check.ok) {
      if (check.reason === "too_large") {
        setFileError("Image must be under 10 MB.");
      } else if (check.reason === "heic") {
        setFileError("Live iPhone HEIC photos are not directly supported. Please select a JPG or take a standard photo.");
      } else {
        setFileError("Please upload a JPG, PNG, or WebP photo.");
      }
      setPreviewUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleReset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setFileError(null);
    setInferenceResult(null);
    setConditionData(null);
    setAnalyzing(false);
  };

  const handleDiagnose = async () => {
    if (!previewImgRef.current || !config || analyzing) return;
    setAnalyzing(true);
    setFileError(null);

    try {
      // 1. Run local on-device inference with TensorFlow.js
      const result = await diagnoseLeafImage(previewImgRef.current, config.minConfidenceBp);
      setInferenceResult(result);

      // 2. Telemetry logging (SI-36: zero image data logged)
      if (user) {
        try {
          const token = await user.getIdToken();
          await fetch("/api/scanner/log", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              classId: result.topClassId,
              confidenceBp: result.topConfidenceBp,
              modelVersion: config.modelVersion || "crop-v1",
            }),
          });
        } catch (logErr) {
          console.warn("Scan log error (ignored):", logErr);
        }
      }

      // 3. If confident & recognized, fetch condition details and catalogue products
      if (!result.uncertain && result.topClassId !== "unknown" && user) {
        setConditionLoading(true);
        try {
          const token = await user.getIdToken();
          const condRes = await fetch(`/api/scanner/conditions/${encodeURIComponent(result.topClassId)}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (condRes.ok) {
            const data = (await condRes.json()) as ScannerConditionResponse;
            setConditionData(data);
          }
        } finally {
          setConditionLoading(false);
        }
      }
    } catch (err) {
      console.error("Diagnosis error:", err);
      setFileError("An error occurred during diagnosis. Please try another photo.");
    } finally {
      setAnalyzing(false);
    }
  };

  if (configLoading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        <PageHeader
          title="Crop Scanner"
          description="Photograph a plant leaf to identify issues and get tailored remedies."
        />
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  // Scanner Disabled State
  if (config && !config.enabled) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        <PageHeader
          title="Crop Scanner"
          description="Photograph a plant leaf to identify issues and get tailored remedies."
        />
        <Card className="p-8 text-center space-y-4 border-border">
          <div className="w-16 h-16 mx-auto rounded-full bg-surface-muted flex items-center justify-center text-3xl">
            🔒
          </div>
          <h2 className="text-display font-display text-text m-0">Crop Scanner is currently offline</h2>
          <p className="text-body text-text-secondary max-w-md mx-auto m-0">
            Our diagnostic service is undergoing scheduled maintenance. Please check back shortly or contact support.
          </p>
        </Card>
      </div>
    );
  }

  const confidencePct = inferenceResult ? Math.round(inferenceResult.topConfidenceBp / 100) : 0;
  const isHighConfidence = inferenceResult ? inferenceResult.topConfidenceBp >= 8000 : false;

  return (
    <div className="sw-scanner-page">
      <div className="sw-scanner-top-glow" aria-hidden="true" />

      <motion.div
        variants={pageVariants}
        initial="hidden"
        animate="visible"
        className="relative z-10 max-w-3xl mx-auto px-4 md:px-6 pt-7 pb-12 space-y-4"
      >
        {/* Centered Header */}
        <header className="text-center pb-1">
          <h1 className="sw-scanner-title">Crop Scanner</h1>
          <p className="m-0 mt-1.5 text-body text-text-secondary">
            Photograph a plant leaf to identify issues and get tailored remedies.
          </p>
        </header>

        {/* Advisory Banner (Warm Amber Pill) */}
        <div className="sw-scanner-advisory">
          <div className="flex items-start gap-3">
            <span className="text-warning shrink-0 mt-0.5" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 3 2 20h20L12 3Zm0 6c.55 0 1 .45 1 1v4a1 1 0 1 1-2 0v-4c0-.55.45-1 1-1Zm0 8a1.15 1.15 0 1 1 0 2.3A1.15 1.15 0 0 1 12 17Z" />
              </svg>
            </span>
            <p className="m-0 text-meta text-text leading-relaxed">
              <strong>Advisory only:</strong> This AI scanner is a preliminary diagnostic aid. Always verify with an
              agronomist before applying major chemical treatments.
            </p>
          </div>
        </div>

        {/* Supported Crops Collapsible Bar */}
        <div className="sw-scanner-bar">
          <button
            type="button"
            onClick={() => setShowCropsList((v) => !v)}
            className="w-full flex items-center justify-between text-left border-none bg-transparent p-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
            aria-expanded={showCropsList}
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="sw-scanner-beta-badge shrink-0">Beta</span>
              <span className="font-semibold text-text text-label sm:text-body truncate">
                Supported crops (14 crops)
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 text-meta font-medium text-text-secondary shrink-0 ml-2">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`transition-transform duration-150 ${showCropsList ? "rotate-180" : ""}`}
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
              <span>{showCropsList ? "Hide" : "Show list"}</span>
            </span>
          </button>

          {showCropsList && (
            <div className="mt-4 pt-3 border-t border-border grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.entries(CROPS_META).map(([key, meta]) => (
                <div
                  key={key}
                  className="flex items-center gap-2 p-2 rounded-lg bg-surface-muted text-meta text-text"
                >
                  <span>{meta.icon}</span>
                  <span className="font-medium">{meta.en}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Hidden file inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0]) handleFileSelect(e.target.files[0]);
          }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0]) handleFileSelect(e.target.files[0]);
          }}
        />

        {/* Step 1: Capture or Upload (when no preview) */}
        {!previewUrl && (
          <>
            <div onDrop={handleDrop} onDragOver={handleDragOver}>
              <div className="sw-scanner-dropzone space-y-4">
                <div className="sw-scanner-cam-circle" aria-hidden="true">
                  <svg
                    width="26"
                    height="26"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                    <circle cx="12" cy="13" r="3.5" />
                  </svg>
                </div>

                <div>
                  <h2 className="font-sans text-heading font-bold text-text m-0">
                    Take or upload a leaf photo
                  </h2>
                  <p className="text-meta text-text-secondary mt-1 m-0">
                    Drag and drop an image here, or select an option below
                  </p>
                </div>

                {fileError && (
                  <div
                    role="alert"
                    className="p-3 bg-danger/10 text-danger text-meta rounded-xl border border-danger/30 text-left"
                  >
                    {fileError}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="sw-scanner-btn-primary w-full sm:w-auto"
                  >
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z" />
                      <circle cx="12" cy="13" r="3" />
                    </svg>
                    <span>Take leaf photo</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="sw-scanner-btn-outline w-full sm:w-auto"
                  >
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="text-primary"
                      aria-hidden="true"
                    >
                      <rect x="3" y="4" width="18" height="16" rx="2" />
                      <circle cx="8.5" cy="9.5" r="1.5" />
                      <path d="m21 15-5-5L5 20" />
                    </svg>
                    <span>Choose from gallery</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Collapsible Tips for an accurate diagnosis */}
            <div className="sw-scanner-tips-card">
              <button
                type="button"
                onClick={() => setShowTips((v) => !v)}
                className="w-full flex items-center justify-between text-left border-none bg-transparent p-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
                aria-expanded={showTips}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-primary shrink-0" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
                      <path d="M9 18h6M10 22h4" />
                    </svg>
                  </span>
                  <span className="font-semibold text-text text-label sm:text-body">
                    Tips for an accurate diagnosis
                  </span>
                </div>
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`text-text-secondary shrink-0 transition-transform duration-150 ${showTips ? "rotate-180" : ""}`}
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              {showTips && (
                <ul className="text-meta text-text-secondary space-y-1.5 pl-6 mt-3 mb-0 list-disc border-t border-border/70 pt-3">
                  <li>Focus closely on a single infected or healthy leaf.</li>
                  <li>Ensure natural daylight without deep shadows or glare.</li>
                  <li>Avoid capturing soil, weeds, or multiple overlapping leaves.</li>
                </ul>
              )}
            </div>
          </>
        )}

      {/* Step 2: Image Preview & Trigger Diagnosis */}
      {previewUrl && !inferenceResult && (
        <Card className="p-6 border-border rounded-2xl space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-heading font-medium text-text m-0">Preview Leaf Photo</h3>
            <Button variant="ghost" onClick={handleReset} disabled={analyzing} className="text-meta text-danger">
              Cancel
            </Button>
          </div>

          <div className="relative aspect-square max-h-80 mx-auto overflow-hidden rounded-xl border border-border bg-black/5 flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={previewImgRef}
              src={previewUrl}
              alt="Selected crop leaf for diagnosis"
              className="object-cover w-full h-full"
            />
          </div>

          {fileError && (
            <div
              role="alert"
              className="p-3 bg-danger/10 text-danger text-meta rounded-xl border border-danger/30"
            >
              {fileError}
            </div>
          )}

          {analyzing ? (
            <div className="p-6 text-center space-y-3 bg-surface-muted rounded-xl" aria-live="polite">
              <div className="inline-block animate-spin text-2xl" aria-hidden="true">
                ⏳
              </div>
              <h4 className="font-medium text-text m-0">Analyzing leaf on device...</h4>
              <p className="text-meta text-text-secondary m-0">
                Complete privacy: your photo never leaves your phone.
              </p>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
              <Button
                variant="outline"
                onClick={handleReset}
                className="w-full sm:w-1/2 min-h-12"
              >
                Retake photo
              </Button>
              <Button
                variant="primary"
                onClick={handleDiagnose}
                className="w-full sm:w-1/2 min-h-12"
              >
                Diagnose leaf
              </Button>
            </div>
          )}
        </Card>
      )}

      {/* Step 3: Diagnosis Results */}
      {inferenceResult && (
        <motion.div variants={fadeVariants} initial="hidden" animate="visible" className="space-y-6">
          {/* Case 1: Confident Diagnosis */}
          {!inferenceResult.uncertain && inferenceResult.topClassId !== "unknown" && (
            <Card className="p-6 border-border rounded-2xl space-y-6">
              {/* Header Badge & Confidence */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
                <div className="flex items-center gap-2">
                  <Badge
                    variant={conditionData?.isHealthy ? "success" : "warning"}
                  >
                    {conditionData?.isHealthy ? "✓ Healthy plant" : "⚠️ Issue detected"}
                  </Badge>
                  {conditionData?.crop && (
                    <span className="text-meta font-medium text-text-secondary uppercase tracking-wider">
                      {conditionData.crop.replace("_", " ")}
                    </span>
                  )}
                </div>
                <div className="text-meta text-text-secondary flex items-center gap-2">
                  <span>{isHighConfidence ? "High confidence" : "Likely match"}</span>
                  <span className="font-bold text-text">{confidencePct}%</span>
                </div>
              </div>

              {/* Confidence Progress Bar */}
              <div className="space-y-1">
                <ProgressBar
                  value={confidencePct}
                  tone="primary"
                  label="Model diagnosis confidence"
                />
              </div>

              {/* Condition Title (Bilingual) */}
              <div>
                <h3 className="text-display font-display text-text m-0">
                  {conditionData?.nameEn || inferenceResult.topClassId.replace(/___/g, " — ").replace(/_/g, " ")}
                </h3>
                {conditionData?.nameMr && (
                  <p className="text-heading font-medium text-text-secondary mt-1 m-0">
                    {conditionData.nameMr}
                  </p>
                )}
              </div>

              {/* Language Tabs for Remedies */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-meta font-semibold uppercase tracking-wider text-text-muted m-0">
                    Recommended Remedies & Advice
                  </h4>
                  <div className="flex items-center gap-1 bg-surface-muted p-1 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setLanguage("en")}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        language === "en" ? "bg-surface text-text shadow-sm" : "text-text-secondary hover:text-text"
                      }`}
                    >
                      English
                    </button>
                    <button
                      type="button"
                      onClick={() => setLanguage("mr")}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        language === "mr" ? "bg-surface text-text shadow-sm" : "text-text-secondary hover:text-text"
                      }`}
                    >
                      मराठी
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-surface-muted rounded-xl text-body text-text leading-relaxed whitespace-pre-wrap">
                  {conditionLoading ? (
                    <Skeleton className="h-20 w-full" />
                  ) : language === "en" ? (
                    conditionData?.adviceEn || "Maintain good soil aeration, balanced irrigation, and avoid overhead watering."
                  ) : (
                    conditionData?.adviceMr || "योग्य हवा खेळती ठेवा, संतुलित पाणी द्या आणि पानांवर थेट पाणी फवारणे टाळा."
                  )}
                </div>
              </div>

              {/* Recommended Catalogue Products */}
              {conditionData && conditionData.products.length > 0 && (
                <div className="space-y-4 pt-4 border-t border-border">
                  <h4 className="text-heading font-medium text-text m-0">Recommended Catalogue Products</h4>
                  <motion.div
                    variants={staggerContainer}
                    initial="hidden"
                    animate="visible"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-4"
                  >
                    {conditionData.products.map((p) => (
                      <motion.div
                        key={p.id}
                        variants={staggerItem}
                        className="p-4 rounded-xl border border-border bg-surface hover:border-text-muted transition-all flex flex-col justify-between space-y-3"
                      >
                        <div className="flex gap-3">
                          <ProductImage
                            src={p.imageUrl}
                            alt={p.name}
                            className="w-16 h-16 rounded-lg shrink-0 border border-border"
                          />
                          <div className="min-w-0">
                            <h5 className="text-body font-medium text-text truncate m-0">{p.name}</h5>
                            <span className="text-meta text-text-secondary">{p.category}</span>
                            <div className="text-body font-bold text-primary mt-1">
                              From {formatPaise(p.sellingPriceFromPaise)}
                            </div>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-border">
                          <Link
                            href={`/products/${p.id}`}
                            className="w-full text-center py-2 px-3 text-meta font-medium border border-border rounded-lg hover:bg-surface-muted transition-colors flex items-center justify-center gap-1"
                          >
                            View product & order →
                          </Link>
                        </div>
                      </motion.div>
                    ))}
                  </motion.div>
                </div>
              )}

              {/* Scan Another Button */}
              <div className="pt-4 border-t border-border flex justify-end">
                <Button variant="outline" onClick={handleReset} className="w-full sm:w-auto min-h-12 px-6">
                  Scan another leaf
                </Button>
              </div>
            </Card>
          )}

          {/* Case 2: Low Confidence (< threshold) */}
          {inferenceResult.uncertain && inferenceResult.reason === "low_confidence" && (
            <Card className="p-6 border-2 border-warning/60 bg-surface rounded-2xl space-y-5">
              <div className="flex items-start gap-3">
                <span className="text-warning text-3xl shrink-0" aria-hidden="true">
                  ⚠️
                </span>
                <div>
                  <h3 className="text-heading font-medium text-text m-0">Not sure — contact an expert</h3>
                </div>
              </div>

              <p className="text-body text-text-secondary leading-relaxed m-0">
                The model detected symptoms possibly matching{" "}
                <strong>{inferenceResult.topClassId.replace(/___/g, " — ").replace(/_/g, " ")}</strong> (
                {confidencePct}%), but confidence is below our safety standard of 70%.
              </p>

              <div className="p-4 bg-surface-muted rounded-xl space-y-2">
                <h4 className="text-meta font-semibold text-text uppercase tracking-wider m-0">
                  How to get an accurate scan
                </h4>
                <ul className="text-meta text-text-secondary space-y-1 pl-4 list-disc m-0">
                  <li>Ensure the leaf fills most of the frame without blurry background.</li>
                  <li>Avoid shadows, direct sun glare, or overlapping leaves.</li>
                  <li>Verify that your crop is in the 14 supported crops list.</li>
                </ul>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                <Button variant="primary" onClick={handleReset} className="w-full sm:w-1/2 min-h-12">
                  Try another photo
                </Button>
                <a
                  href={`tel:${SITE_SETTINGS.phone.replace(/\s+/g, "")}`}
                  className="w-full sm:w-1/2 min-h-12 flex items-center justify-center font-medium border border-border rounded-lg hover:bg-surface-muted transition-colors text-text text-body"
                >
                  Contact Agronomist Helpline
                </a>
              </div>
            </Card>
          )}

          {/* Case 3: Unknown / Non-crop Leaf */}
          {inferenceResult.uncertain && inferenceResult.reason === "unknown_class" && (
            <Card className="p-6 border border-border bg-surface rounded-2xl space-y-5 text-center">
              <div className="w-16 h-16 mx-auto rounded-full bg-surface-muted flex items-center justify-center text-3xl">
                🍃
              </div>
              <div>
                <h3 className="text-heading font-medium text-text m-0">Unrecognized leaf or image</h3>
              </div>

              <p className="text-body text-text-secondary max-w-md mx-auto m-0">
                We could not identify this leaf as one of our 14 supported crops. Please verify the crop type and try
                again with a clear photo of a single leaf.
              </p>

              <Button variant="primary" onClick={handleReset} className="min-h-12 px-8">
                Try again
              </Button>
            </Card>
          )}
        </motion.div>
      )}
    </motion.div>
    </div>
  );
}
