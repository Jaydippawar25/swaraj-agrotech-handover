"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import Link from "next/link";
import { useLanguage } from "@/components/LanguageProvider";

export default function LoginPage() {
  const router = useRouter();
  const { user, profile, loading: authLoading, signOut } = useAuth();
  const { t } = useLanguage();

  // Email State
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Auto-redirect or handle missing profile if logged in
  useEffect(() => {
    // Wait until the AuthProvider finishes loading the profile
    if (authLoading) return;

    if (user) {
      if (profile) {
        const params = new URLSearchParams(window.location.search);
        const nextParam = params.get("next");
        const safeNext =
          nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") && !nextParam.startsWith("/login")
            ? nextParam
            : null;
        if (safeNext) {
          const isClient = profile.roles?.includes("client");
          const isSuperadmin = profile.roles?.includes("superadmin");
          if (safeNext.startsWith("/products") && isSuperadmin && !isClient) {
            router.replace("/admin/products");
          } else {
            router.replace(safeNext);
          }
          return;
        }
        // Return to the main landing page so the Navbar shows Dashboard + Logout
        router.replace("/");
      } else {
        // Authenticated, but no profile was found or permissions denied
        signOut().then(() => {
          setError("No account profile found or disabled. Ask your sponsor for an invite.");
          setLoading(false);
        });
      }
    }
  }, [user, profile, authLoading, router, signOut]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Email Flow
    if (!auth) {
      setError("Auth is not configured.");
      return;
    }

    setError("");
    setLoading(true);

    try {
      await signInWithEmailAndPassword(auth, email, password);
      // Wait for useEffect to detect user/profile and redirect or throw error
    } catch (err: unknown) {
      setLoading(false);
      const code = (err as { code?: string }).code;
      if (
        code === "auth/invalid-credential" ||
        code === "auth/user-not-found" ||
        code === "auth/wrong-password"
      ) {
        setError("That email and password don't match. Try again or reset your password.");
      } else {
        setError("Something went wrong. Please try again.");
      }
    }
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden flex items-center justify-center font-sans select-none bg-[#e8f4df]">
      {/* ── FULL-BLEED SUNLIT FARM BACKGROUND WITH SOIL SPROUT & HORIZON TRACTOR ── */}
      <div className="absolute inset-0 z-0 pointer-events-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/images/login-farm-bg.jpg"
          alt=""
          aria-hidden="true"
          className="w-full h-full object-cover object-center"
        />
        {/* Subtle daylight atmospheric wash on upper sky for logo crispness */}
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(circle at 26% 32%, rgba(255, 255, 255, 0.72) 0%, rgba(255, 255, 255, 0.25) 30%, transparent 56%)",
          }}
        />
      </div>

      {/* ── TOP-LEFT LAYERED GREEN WAVE RIBBON ── */}
      <svg
        viewBox="0 0 360 150"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 w-52 sm:w-72 md:w-84 h-auto z-10"
      >
        <defs>
          <linearGradient id="swLoginTopWaveDark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0b4e21" />
            <stop offset="100%" stopColor="#1b7a2c" />
          </linearGradient>
          <linearGradient id="swLoginTopWaveLime" x1="0" y1="0" x2="1" y2="0.5">
            <stop offset="0%" stopColor="#359c24" />
            <stop offset="100%" stopColor="#8ce024" />
          </linearGradient>
        </defs>
        <path d="M0 0 H355 C235 45 110 72 0 142 Z" fill="url(#swLoginTopWaveLime)" opacity="0.92" />
        <path d="M0 0 H290 C180 32 95 55 0 112 Z" fill="url(#swLoginTopWaveDark)" />
      </svg>

      {/* ── TOP-RIGHT CRISP GREEN LEAVES BRANCH ── */}
      <svg
        viewBox="0 0 220 190"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 w-36 sm:w-48 md:w-56 h-auto z-10 drop-shadow-md"
      >
        <defs>
          <linearGradient id="swLoginLeafMain" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#8ce527" />
            <stop offset="60%" stopColor="#3ba824" />
            <stop offset="100%" stopColor="#0f5e24" />
          </linearGradient>
          <linearGradient id="swLoginLeafDeep" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#65c91f" />
            <stop offset="100%" stopColor="#0a4a1c" />
          </linearGradient>
        </defs>
        {/* Stem */}
        <path d="M220 18 C178 44 135 80 86 112" stroke="#166b27" strokeWidth="3.5" strokeLinecap="round" />
        {/* Large Left Leaf */}
        <path
          d="M148 56 C105 26 52 28 24 38 C46 72 88 94 148 56 Z"
          fill="url(#swLoginLeafMain)"
        />
        <path d="M145 55 C106 48 68 45 30 39" stroke="#d8f99a" strokeWidth="1.3" strokeOpacity="0.7" />
        {/* Upper Small Leaf */}
        <path
          d="M188 32 C164 4 128 2 104 8 C126 32 152 44 188 32 Z"
          fill="url(#swLoginLeafDeep)"
        />
        {/* Lower Hanging Leaf */}
        <path
          d="M158 68 C172 108 156 146 124 168 C118 128 128 96 158 68 Z"
          fill="url(#swLoginLeafMain)"
        />
        <path d="M156 72 C146 105 138 134 126 162" stroke="#d8f99a" strokeWidth="1.2" strokeOpacity="0.65" />
      </svg>

      {/* ── BOTTOM-LEFT LAYERED GREEN WAVE RIBBON ── */}
      <svg
        viewBox="0 0 600 120"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 w-72 sm:w-96 md:w-[540px] h-auto z-10"
      >
        <defs>
          <linearGradient id="swLoginBotLeftDark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0b4e21" />
            <stop offset="100%" stopColor="#1b7a2c" />
          </linearGradient>
          <linearGradient id="swLoginBotLeftLime" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#5cc91e" />
            <stop offset="100%" stopColor="#94e629" />
          </linearGradient>
        </defs>
        <path d="M0 120 V14 C160 10 340 58 585 120 Z" fill="url(#swLoginBotLeftLime)" opacity="0.92" />
        <path d="M0 120 V38 C145 36 290 76 470 120 Z" fill="url(#swLoginBotLeftDark)" />
      </svg>

      {/* ── BOTTOM-RIGHT LAYERED GREEN WAVE RIBBON ── */}
      <svg
        viewBox="0 0 460 135"
        fill="none"
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 w-64 sm:w-84 md:w-[440px] h-auto z-10"
      >
        <defs>
          <linearGradient id="swLoginBotRightLime" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#8ce024" />
            <stop offset="100%" stopColor="#2c8f22" />
          </linearGradient>
          <linearGradient id="swLoginBotRightDark" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#146c27" />
            <stop offset="100%" stopColor="#08431b" />
          </linearGradient>
        </defs>
        <path d="M460 135 H45 C195 102 335 72 460 6 Z" fill="url(#swLoginBotRightLime)" opacity="0.92" />
        <path d="M460 135 H140 C265 110 365 88 460 36 Z" fill="url(#swLoginBotRightDark)" />
      </svg>

      {/* ── MAIN CONTENT GRID (LEFT BRAND LOGO + RIGHT LOGIN CARD) ── */}
      <div className="relative z-20 w-full max-w-6xl mx-auto px-5 sm:px-10 py-10 grid grid-cols-1 lg:grid-cols-12 items-center gap-8 lg:gap-6">
        {/* Left Column: Floating Brand Logo & Tagline over Morning Sky */}
        <div className="lg:col-span-6 flex flex-col items-center lg:items-start justify-center lg:pb-24">
          <div className="relative flex flex-col items-center">
            <div
              aria-hidden="true"
              className="absolute -inset-6 rounded-full blur-2xl pointer-events-none"
              style={{
                background:
                  "radial-gradient(circle, rgba(255,255,255,0.82) 0%, rgba(255,255,255,0.38) 55%, transparent 78%)",
              }}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/swaraj-logo-transparent.png"
              alt="Swaraj Agrotech — Growing Green... Growing Together..."
              className="relative w-64 sm:w-80 md:w-[390px] lg:w-[430px] h-auto object-contain drop-shadow-[0_4px_14px_rgba(255,255,255,0.85)]"
            />
          </div>
        </div>

        {/* Right Column: Pure White Login Card */}
        <div className="lg:col-span-6 flex justify-center lg:justify-center">
          <div className="relative w-full max-w-[430px] animate-[sw-dialog-in_320ms_cubic-bezier(0.2,0.6,0.2,1)_both]">
            {/* Top-center Floating Two-Leaf Sprout Crest */}
            <div
              aria-hidden="true"
              className="absolute -top-7 left-1/2 -translate-x-1/2 z-20 pointer-events-none drop-shadow-[0_3px_8px_rgba(12,74,35,0.25)]"
            >
              <svg width="62" height="52" viewBox="0 0 64 54" fill="none">
                <defs>
                  <linearGradient id="swCrestLeafL" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#93e82b" />
                    <stop offset="100%" stopColor="#1e8029" />
                  </linearGradient>
                  <linearGradient id="swCrestLeafR" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#7ed924" />
                    <stop offset="100%" stopColor="#0f5a21" />
                  </linearGradient>
                </defs>
                {/* White outer halo for crisp separation */}
                <path
                  d="M32 48 C30 33 17 20 5 16 C10 34 21 44 32 48 Z"
                  fill="#ffffff"
                  stroke="#ffffff"
                  strokeWidth="5"
                  strokeLinejoin="round"
                />
                <path
                  d="M32 48 C33 27 44 13 58 6 C56 26 45 41 32 48 Z"
                  fill="#ffffff"
                  stroke="#ffffff"
                  strokeWidth="5"
                  strokeLinejoin="round"
                />
                {/* Actual Left Leaf */}
                <path d="M32 47 C29 33 18 22 7 18 C11 34 21 43 32 47 Z" fill="url(#swCrestLeafL)" />
                <path d="M31 46 C24 36 16 27 10 21" stroke="#e4fcb8" strokeWidth="1.2" strokeLinecap="round" />
                {/* Actual Right Leaf */}
                <path d="M32 47 C33 28 43 15 56 8 C54 27 44 40 32 47 Z" fill="url(#swCrestLeafR)" />
                <path d="M33 45 C39 32 46 21 53 12" stroke="#d5f99d" strokeWidth="1.3" strokeLinecap="round" />
              </svg>
            </div>

            <form
              onSubmit={handleSubmit}
              className="relative w-full bg-[#ffffff] rounded-[28px] shadow-[0_24px_60px_-10px_rgba(8,46,21,0.32)] border border-[#ffffff]/90 pt-8 pb-7 px-6 sm:px-9 font-sans text-[#17281e]"
            >
              {/* Top-left Decorative Green Curve Wave clipped to card top */}
              <div aria-hidden="true" className="absolute top-0 left-0 right-0 h-8 rounded-t-[28px] overflow-hidden pointer-events-none">
                <svg viewBox="0 0 430 32" fill="none" preserveAspectRatio="none" className="w-full h-full">
                  <defs>
                    <linearGradient id="swCardTopAccent" x1="0" y1="0" x2="1" y2="0">
                      <stop offset="0%" stopColor="#0c5423" />
                      <stop offset="55%" stopColor="#268728" />
                      <stop offset="100%" stopColor="#8ce024" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path d="M0 0 H290 C215 11 105 16 0 11 Z" fill="url(#swCardTopAccent)" />
                </svg>
              </div>

              {/* Card Header */}
              <div className="text-center mb-6 pt-1">
                <h1 className="m-0 font-display text-[30px] sm:text-[32px] font-bold tracking-[-0.02em] text-[#0c4a23] leading-tight">
                  Swaraj Agrotech
                </h1>
                <p className="m-0 mt-1.5 text-[13.5px] font-medium text-[#526359]">
                  {t("Sign in to manage your orders and shipments.")}
                </p>
              </div>

              {/* Form Fields */}
              <div className="flex flex-col gap-4">
                {/* Email */}
                <div>
                  <label
                    htmlFor="login-email"
                    className="flex items-center gap-2 text-[13.5px] font-semibold text-[#163d24] mb-1.5"
                  >
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#145c2e"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="2" y="4" width="20" height="16" rx="3" />
                      <path d="m2 7 10 6 10-6" />
                    </svg>
                    <span>{t("Email")}</span>
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="w-full h-11.5 px-4 rounded-xl bg-[#e8effc] border border-[#d6e2f5] text-[14.5px] font-medium text-[#16241b] placeholder:text-[#6e7e74] outline-none transition-all focus:border-[#146c34] focus:bg-[#f2f6ff] focus:ring-2 focus:ring-[#146c34]/15"
                  />
                </div>

                {/* Password */}
                <div>
                  <label
                    htmlFor="login-password"
                    className="flex items-center gap-2 text-[13.5px] font-semibold text-[#163d24] mb-1.5"
                  >
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="#145c2e"
                      aria-hidden="true"
                    >
                      <path d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2Zm-6 7.73V18a1 1 0 0 0 2 0v-1.27a2 2 0 1 0-2 0ZM10 9V7a2 2 0 1 1 4 0v2h-4Z" />
                    </svg>
                    <span>{t("Password")}</span>
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      name="password"
                      autoComplete="current-password"
                      placeholder="••••••••••••"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="w-full h-11.5 pl-4 pr-10 rounded-xl bg-[#e8effc] border border-[#d6e2f5] text-[14.5px] font-medium text-[#16241b] placeholder:text-[#6e7e74] tracking-wide outline-none transition-all focus:border-[#146c34] focus:bg-[#f2f6ff] focus:ring-2 focus:ring-[#146c34]/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#486855] hover:text-[#0c4a23] hover:bg-[#dbe5f7] transition-colors cursor-pointer bg-transparent border-none"
                    >
                      {showPassword ? (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                  <div className="flex justify-end mt-1.5">
                    <Link
                      href="/forgot-password"
                      className="text-[12.5px] font-semibold text-[#145a2c] hover:text-[#093d1b] no-underline transition-colors"
                    >
                      {t("Forgot password?")}
                    </Link>
                  </div>
                </div>

                {/* Error Alert */}
                {error && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[13px] font-medium text-[#b91c1c]">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{error}</span>
                  </div>
                )}

                {/* Log in Submit Pill Button */}
                <button
                  type="submit"
                  disabled={loading || authLoading}
                  className="mt-1 w-full h-12 rounded-full border-none bg-gradient-to-r from-[#0a4f23] via-[#0e602b] to-[#0a4f23] text-[#ffffff] font-sans text-[15px] font-semibold shadow-[0_10px_24px_-4px_rgba(11,83,38,0.45)] flex items-center justify-center gap-2 cursor-pointer transition-all hover:brightness-110 hover:shadow-[0_12px_28px_-4px_rgba(11,83,38,0.55)] active:scale-[0.99] disabled:opacity-65 disabled:cursor-not-allowed"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                    <polyline points="10 17 15 12 10 7" />
                    <line x1="15" y1="12" x2="3" y2="12" />
                  </svg>
                  <span>{loading || (authLoading && user) ? t("Logging in...") : t("Log in")}</span>
                </button>
              </div>

              {/* Card Footer Divider + Tagline */}
              <div className="mt-6">
                <div className="relative flex items-center justify-center">
                  <div className="w-full h-px bg-[#e4ebe6]" />
                  <span aria-hidden="true" className="relative bg-[#ffffff] px-2.5 flex items-center justify-center">
                    <svg width="20" height="16" viewBox="0 0 28 22" fill="none">
                      <path d="M14 20 C13 13 8 8 2 6 C4 14 9 18 14 20 Z" fill="#7bd11b" />
                      <path d="M14 20 C15 11 20 5 26 2 C25 11 20 17 14 20 Z" fill="#177328" />
                    </svg>
                  </span>
                </div>
                <p className="m-0 mt-2.5 text-center text-[12.5px] italic font-medium text-[#1b472a]">
                  Together for a Greener Tomorrow
                </p>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
