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
        setFileError("Image must be under 10 MB. (फोटो १० MB पेक्षा कमी असावा.)");
      } else if (check.reason === "heic") {
        setFileError(
          "Live iPhone HEIC photos are not directly supported. Please select a JPG or take a standard photo. (आयफोन HEIC फोटो चालत नाही. कृपया JPG फोटो निवडा.)"
        );
      } else {
        setFileError("Please upload a JPG, PNG, or WebP photo. (कृपया JPG, PNG किंवा WebP स्वरूपात फोटो निवडा.)");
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
          <p className="text-meta text-text-muted m-0">
            आमची स्कॅनर सेवा सध्या देखभालीसाठी बंद आहे. कृपया थोड्या वेळाने प्रयत्न करा.
          </p>
        </Card>
      </div>
    );
  }

  const confidencePct = inferenceResult ? Math.round(inferenceResult.topConfidenceBp / 100) : 0;
  const isHighConfidence = inferenceResult ? inferenceResult.topConfidenceBp >= 8000 : false;

  return (
    <motion.div
      variants={pageVariants}
      initial="hidden"
      animate="visible"
      className="max-w-2xl mx-auto px-4 py-6 space-y-6"
    >
      <PageHeader
        title="Crop Scanner"
        description="Photograph a plant leaf to identify issues and get tailored remedies."
      />

      {/* Advisory Banner (Permanent legal & agronomic disclaimer) */}
      <Card className="p-4 bg-surface border border-warning/40 rounded-xl">
        <div className="flex items-start gap-3">
          <span className="text-warning text-xl shrink-0 leading-none mt-0.5" aria-hidden="true">
            ⚠️
          </span>
          <div className="text-meta text-text-secondary space-y-1">
            <p className="m-0 font-medium text-text">
              <strong>Advisory only:</strong> This AI scanner is a preliminary diagnostic aid. Always verify with an
              agronomist before applying major chemical treatments.
            </p>
            <p className="m-0 text-text-muted">
              <strong>केवळ मार्गदर्शनासाठी:</strong> हा AI स्कॅनर प्राथमिक मार्गदर्शनासाठी आहे. कोणतीही रासायनिक फवारणी
              करण्यापूर्वी कृषी तज्ञांचा सल्ला अवश्य घ्या.
            </p>
          </div>
        </div>
      </Card>

      {/* Supported Crops Collapsible Pill List */}
      <Card className="p-4 border-border rounded-xl">
        <button
          type="button"
          onClick={() => setShowCropsList((v) => !v)}
          className="w-full flex items-center justify-between text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg py-1"
          aria-expanded={showCropsList}
        >
          <div className="flex items-center gap-2">
            <Badge variant="gold">
              Beta
            </Badge>
            <span className="font-medium text-text text-body">
              Supported crops (14 crops / १४ पिके)
            </span>
          </div>
          <span className="text-text-muted text-sm">{showCropsList ? "▲ Hide" : "▼ Show list"}</span>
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
                <span className="text-text-muted text-xs">({meta.mr})</span>
              </div>
            ))}
          </div>
        )}
      </Card>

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
        <div
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          className="rounded-2xl"
        >
          <Card className="p-8 border-2 border-dashed border-border rounded-2xl text-center space-y-4 hover:border-primary/50 transition-colors">
            <div className="w-16 h-16 mx-auto rounded-full bg-primary/10 flex items-center justify-center text-primary text-3xl">
              📷
            </div>
            <div>
              <h3 className="text-heading font-medium text-text m-0">Take or upload a leaf photo</h3>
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

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <Button
                variant="primary"
                onClick={() => fileInputRef.current?.click()}
                className="w-full sm:w-auto min-h-12 px-6"
              >
                Take leaf photo
              </Button>
              <Button
                variant="outline"
                onClick={() => galleryInputRef.current?.click()}
                className="w-full sm:w-auto min-h-12 px-6"
              >
                Choose from gallery
              </Button>
            </div>

            {/* Photo Tips */}
            <div className="pt-6 border-t border-border text-left">
              <h4 className="text-meta font-semibold text-text uppercase tracking-wider mb-2">
                Tips for an accurate diagnosis
              </h4>
              <ul className="text-meta text-text-secondary space-y-1.5 pl-4 list-disc">
                <li>Focus closely on a single infected or healthy leaf.</li>
                <li>Ensure natural daylight without deep shadows or glare.</li>
                <li>Avoid capturing soil, weeds, or multiple overlapping leaves.</li>
              </ul>
            </div>
          </Card>
        </div>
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
              <p className="text-xs text-text-muted m-0">
                आपल्या मोबाईलवर फोटो तपासत आहे... संपूर्ण गोपनीयता.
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
                  <p className="text-meta text-text-muted mt-0.5 m-0">खात्रीशीर निदान नाही — तज्ञांशी संपर्क साधा</p>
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
                  href="tel:1800123456"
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
                <p className="text-meta text-text-muted mt-0.5 m-0">अनोळखी पान किंवा फोटो</p>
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
  );
}
