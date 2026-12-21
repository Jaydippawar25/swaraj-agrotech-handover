"use client";

import React, { useState, useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { doc, getDoc, runTransaction, serverTimestamp, Timestamp } from "firebase/firestore";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { Invite } from "@/lib/types";
import { useTheme } from "@/components/ThemeProvider";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import { BankDetailsForm } from "@/components/bank/BankDetailsForm";
import {
  EntryFeeConfig,
  resolveEntryAmount,
  formatIndianRupees,
  DEFAULT_ENTRY_FEE_CONFIG,
} from "@/lib/entry-fee/config";

type InviteStatus = "loading" | "valid" | "invalid" | "expired" | "consumed" | "error";

export default function InviteLandingPage() {
  const params = useParams();
  const router = useRouter();
  const token = params.token as string;

  const { theme, setTheme } = useTheme();
  const { t } = useLanguage();

  const [inviteStatus, setInviteStatus] = useState<InviteStatus>(token ? "loading" : "invalid");
  const [inviteData, setInviteData] = useState<Invite | null>(null);
  const [entryFeeConfig, setEntryFeeConfig] = useState<EntryFeeConfig | null>(null);

  // Flow step: "form" (filling info) -> "payment" (entry amount page) -> "bank" (bank details) -> "success"
  const [step, setStep] = useState<"form" | "payment" | "bank" | "success">("form");
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "netbanking" | "simulated">("upi");
  const [paying, setPaying] = useState(false);
  const [paymentReceipt, setPaymentReceipt] = useState<{
    transactionRef: string;
    amountRupees: number;
    role: string;
  } | null>(null);

  // Registration state
  const [activeTab, setActiveTab] = useState<"register" | "login">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Login state for existing users
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState("");

  const formSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) return;

    if (!db || !auth) {
      Promise.resolve().then(() => setInviteStatus("error"));
      return;
    }

    async function checkInvite() {
      try {
        const docRef = doc(db!, "invites", token);
        const docSnap = await getDoc(docRef);

        if (!docSnap.exists()) {
          setInviteStatus("invalid");
          return;
        }

        const data = docSnap.data() as Invite;
        if (data.status === "consumed") {
          setInviteStatus("consumed");
          return;
        }

        if (Timestamp.now().seconds >= data.expiresAt.seconds) {
          setInviteStatus("expired");
          return;
        }

        setInviteData(data);
        setInviteStatus("valid");
      } catch {
        setInviteStatus("error");
      }
    }

    async function loadEntryFee() {
      try {
        const res = await fetch("/api/entry-fee");
        if (res.ok) {
          const cfg = await res.json();
          setEntryFeeConfig(cfg);
        }
      } catch (err) {
        console.error("Failed to load entry fee config:", err);
      }
    }

    checkInvite();
    loadEntryFee();
  }, [token]);

  const scrollToForm = () => {
    formSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const resolvedFee = resolveEntryAmount(entryFeeConfig, inviteData?.role);

  const handleProceedToPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(t("Please enter your name."));
      return;
    }
    if (!email.trim()) {
      setError(t("Please enter your email."));
      return;
    }
    if (password.length < 8) {
      setError(t("Password must be at least 8 characters."));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("Passwords don't match."));
      return;
    }

    setError("");

    if (resolvedFee.enabled && resolvedFee.rupees > 0) {
      setStep("payment");
      scrollToForm();
    } else {
      executeAccountCreation();
    }
  };

  const executeAccountCreation = async () => {
    if (!auth || !db || !inviteData) return;

    setError("");
    setPaying(true);
    setLoading(true);

    try {
      // 1. Create Auth Account
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const uid = userCredential.user.uid;

      // 2. Normalize Phone
      const e164 = phone ? `+91${phone.replace(/\D/g, "").slice(0, 10)}` : "";

      const firestore = db;
      // 3. Run Transaction
      await runTransaction(firestore, async (transaction) => {
        const inviteRef = doc(firestore, "invites", token);
        const inviteSnap = await transaction.get(inviteRef);

        if (!inviteSnap.exists()) {
          throw new Error("Invite not found.");
        }

        const currentInvite = inviteSnap.data() as Invite;
        if (currentInvite.status !== "pending") {
          throw new Error("Invite is no longer pending.");
        }
        if (Timestamp.now().seconds >= currentInvite.expiresAt.seconds) {
          throw new Error("Invite has expired.");
        }

        const userRef = doc(firestore, "users", uid);

        // Update invite
        transaction.update(inviteRef, {
          status: "consumed",
          consumedBy: uid,
          consumedAt: serverTimestamp(),
        });

        // Set user profile
        transaction.set(userRef, {
          uid,
          name,
          email,
          phone: e164,
          roles: currentInvite.role === "admin" ? ["admin", "client"] : ["client"],
          sponsorId: currentInvite.sponsorId ?? null,
          status: "active",
          createdBy: currentInvite.createdBy ?? "",
          createdAt: serverTimestamp(),
          sponsorInviteToken: token,
        });
      });

      // 4. Record entry payment receipt via server API
      const refNum = `SWAR_PAY_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
      if (resolvedFee.enabled && resolvedFee.rupees > 0) {
        try {
          await fetch(`/api/invite/${token}/pay`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              uid,
              paymentMethod,
              transactionRef: refNum,
            }),
          });
        } catch (payErr) {
          console.error("Payment recording note:", payErr);
        }
      }

      setPaymentReceipt({
        transactionRef: refNum,
        amountRupees: resolvedFee.enabled ? resolvedFee.rupees : 0,
        role: inviteData.role === "admin" ? "Admin + Client" : "Client Member",
      });
      setPaying(false);
      setLoading(false);
      setStep("bank");
      scrollToForm();
    } catch (err: unknown) {
      setPaying(false);
      setLoading(false);

      const code = (err as { code?: string }).code;
      if (code === "auth/email-already-in-use") {
        setError("That email is already in use. Please log in or use a different email.");
        setStep("form");
        return;
      } else if (code === "auth/weak-password") {
        setError("Please choose a stronger password.");
        setStep("form");
        return;
      }

      const msg = (err as { message?: string }).message;
      if (
        msg === "Invite is no longer pending." ||
        msg === "Invite has expired." ||
        msg === "Invite not found."
      ) {
        setError(msg);
      } else {
        setError(
          "We couldn't finish setting up your account. Please try again or ask your sponsor for help."
        );
      }

      // If we created the auth account but transaction failed, sign them out immediately
      if (auth.currentUser) {
        await firebaseSignOut(auth).catch(() => {});
      }
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth) return;

    setLoginError("");
    setLoginLoading(true);

    try {
      await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
      router.push("/");
    } catch (err: unknown) {
      setLoginLoading(false);
      const code = (err as { code?: string }).code;
      if (
        code === "auth/invalid-credential" ||
        code === "auth/user-not-found" ||
        code === "auth/wrong-password"
      ) {
        setLoginError("That email and password don't match. Try again or reset your password.");
      } else {
        setLoginError("Something went wrong. Please try again.");
      }
    }
  };

  const getInitials = (n: string) => {
    const parts = n.trim().split(/\s+/);
    if (!parts.length || !parts[0]) return "?";
    if (parts.length >= 2 && parts[1]) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return parts[0].substring(0, 2).toUpperCase();
  };

  return (
    <div className="min-h-screen bg-bg text-text font-sans relative selection:bg-primary selection:text-primary-fg">
      {/* Ambient background glows */}
      <div
        aria-hidden="true"
        className="fixed left-1/2 top-0 w-[min(1000px,160vw)] h-[600px] -translate-x-1/2 pointer-events-none blur-[90px] opacity-40 dark:opacity-20 z-0"
        style={{
          background: "radial-gradient(ellipse at top, var(--glow) 0%, transparent 70%)",
        }}
      />
      <div
        aria-hidden="true"
        className="fixed right-0 bottom-0 w-[600px] h-[600px] pointer-events-none blur-[120px] opacity-25 dark:opacity-10 z-0"
        style={{
          background: "radial-gradient(circle at bottom right, var(--terracotta) 0%, transparent 60%)",
        }}
      />

      {/* ── Top Navigation Bar ── */}
      <header className="sticky top-0 z-40 w-full glass border-b border-border transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Brand Logo */}
          <Link href="/" className="flex items-center gap-2.5 no-underline group">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-primary text-primary-fg shadow-sm transition-transform duration-fast group-hover:scale-105">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle cx="12" cy="7" r="3" stroke="currentColor" strokeWidth="1.5" />
                <path d="M12 21V10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <path
                  d="M12 11C12 7 16 6 20 6C20 10 17 12 12 12Z"
                  fill="currentColor"
                  fillOpacity="0.4"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
                <path
                  d="M12 15C12 12 9 11 5 11C5 15 8 16 12 16Z"
                  fill="currentColor"
                  fillOpacity="0.4"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="font-display text-xl font-bold tracking-tight text-text">
              Swaraj Agrotech
            </span>
          </Link>

          {/* Quick Nav Links (desktop) */}
          <nav className="hidden md:flex items-center gap-7 text-meta font-medium text-text-secondary">
            <a href="#benefits" className="hover:text-text transition-colors no-underline">
              {t("Why Join Swaraj Agrotech?")}
            </a>
            <a href="#how-it-works" className="hover:text-text transition-colors no-underline">
              {t("How It Works")}
            </a>
            <a href="#stats" className="hover:text-text transition-colors no-underline">
              {t("At a glance")}
            </a>
          </nav>

          {/* Action Cluster */}
          <div className="flex items-center gap-2.5">
            <LanguageSwitch />

            {/* Theme switcher */}
            <div
              role="group"
              aria-label="Theme"
              className="flex items-center gap-0.5 p-0.75 border border-border rounded-md bg-surface"
            >
              <button
                type="button"
                onClick={() => setTheme("light")}
                aria-pressed={theme === "light"}
                title="Light"
                className={`inline-flex items-center justify-center w-7.5 h-6.5 border-none rounded-sm cursor-pointer transition-colors duration-fast ${
                  theme === "light" ? "bg-surface-muted text-text" : "bg-transparent text-text-muted"
                }`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setTheme("system")}
                aria-pressed={theme === "system"}
                title="System"
                className={`inline-flex items-center justify-center w-7.5 h-6.5 border-none rounded-sm cursor-pointer transition-colors duration-fast ${
                  theme === "system" ? "bg-surface-muted text-text" : "bg-transparent text-text-muted"
                }`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="12" rx="2" />
                  <path d="M9 20h6" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                aria-pressed={theme === "dark"}
                title="Dark"
                className={`inline-flex items-center justify-center w-7.5 h-6.5 border-none rounded-sm cursor-pointer transition-colors duration-fast ${
                  theme === "dark" ? "bg-surface-muted text-text" : "bg-transparent text-text-muted"
                }`}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
              </button>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setActiveTab("login");
                scrollToForm();
              }}
              className="hidden sm:inline-flex"
            >
              {t("Log in")}
            </Button>

            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setActiveTab("register");
                scrollToForm();
              }}
            >
              {t("Accept Invitation & Join")}
            </Button>
          </div>
        </div>
      </header>

      {/* ── Main Content Container ── */}
      <main className="relative z-10">
        {/* ── Hero Section ── */}
        <section className="relative pt-12 pb-16 md:pt-20 md:pb-24 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto text-center">
          {/* Verified Invitation Pill */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary-soft border border-primary/20 text-primary text-meta font-semibold mb-6 animate-[sw-fade-in_300ms_ease-out]">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span>{t("Exclusive Partner Invitation")}</span>
          </div>

          {/* Display Heading */}
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-text max-w-4xl mx-auto leading-[1.15]">
            {t("Empowering India's Farmers & Rural Agri-Entrepreneurs")}
          </h1>

          {/* Subheading */}
          <p className="mt-5 text-base sm:text-lg text-text-secondary max-w-2xl mx-auto leading-relaxed">
            {t(
              "Join our fast-growing agricultural network. Access certified bio-fertilizers & crop care, earn generous multi-level team commissions, and build a lasting business."
            )}
          </p>

          {/* Membership & Entry Fee Banner */}
          <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 px-4 py-2 rounded-xl bg-surface border border-border shadow-xs text-meta">
            <span className="text-text-secondary">{t("Membership Tier:")}</span>
            <span className="font-semibold text-text">
              {inviteData?.role === "admin" ? t("Admin + Client Role") : t("Client Member Role")}
            </span>
            <span className="text-border">|</span>
            <span className="text-text-secondary">{t("Required Entry Fee:")}</span>
            <span className="font-bold text-primary text-body">
              {resolvedFee.enabled ? formatIndianRupees(resolvedFee.rupees) : t("Waived / Free")}
            </span>
          </div>

          {/* Sponsor Card (Dynamic from invite link) */}
          <div className="mt-8 max-w-lg mx-auto p-4 sm:p-5 rounded-2xl glass border border-border/80 shadow-sm flex items-center justify-between gap-4 text-left">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-full bg-primary-soft border border-primary/20 text-primary flex items-center justify-center font-bold text-lg shrink-0">
                {inviteStatus === "loading" ? (
                  <span className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                ) : (
                  getInitials(inviteData?.sponsorName || "Swaraj")
                )}
              </div>
              <div className="min-w-0 flex flex-col">
                <span className="text-meta text-text-muted">{t("You're invited by")}</span>
                <span className="text-body font-semibold text-text truncate">
                  {inviteData?.sponsorName || "Swaraj Agrotech"}
                </span>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  <span className="text-meta text-text-secondary flex items-center gap-1">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-primary">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    {t("Verified Sponsor")}
                  </span>
                  <span className="text-meta text-primary font-medium">
                    · {resolvedFee.enabled ? `${formatIndianRupees(resolvedFee.rupees)} ${t("Entry Fee")}` : t("Free Entry")}
                  </span>
                </div>
              </div>
            </div>

            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setActiveTab("register");
                scrollToForm();
              }}
              className="shrink-0"
            >
              {t("Accept & Register")}
            </Button>
          </div>

          {/* Action CTAs */}
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
            <Button
              variant="primary"
              size="default"
              onClick={() => {
                setActiveTab("register");
                scrollToForm();
              }}
              className="h-12 px-6 text-base font-semibold shadow-md"
            >
              <span>{t("Accept Invitation & Join")}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ml-2">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </Button>

            <a
              href="#benefits"
              className="inline-flex items-center justify-center h-12 px-6 rounded-md border border-border bg-surface text-text font-medium text-base hover:bg-surface-muted transition-colors no-underline"
            >
              {t("Why Join Swaraj Agrotech?")}
            </a>
          </div>
        </section>

        {/* ── Key Highlights / Trust Strip ── */}
        <section id="stats" className="border-y border-border bg-surface/50 py-10 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
            <div className="flex flex-col gap-1">
              <span className="font-display text-3xl sm:text-4xl font-bold text-primary tracking-tight">10,000+</span>
              <span className="text-meta text-text-secondary font-medium">{t("Active Partners & Farmers")}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-display text-3xl sm:text-4xl font-bold text-terracotta tracking-tight">100%</span>
              <span className="text-meta text-text-secondary font-medium">{t("Certified Quality Products")}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-display text-3xl sm:text-4xl font-bold text-primary tracking-tight">Multi-Tier</span>
              <span className="text-meta text-text-secondary font-medium">{t("Partner Commission Payouts")}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span className="font-display text-3xl sm:text-4xl font-bold text-terracotta tracking-tight">24-48 hrs</span>
              <span className="text-meta text-text-secondary font-medium">{t("Delivery Coverage")}</span>
            </div>
          </div>
        </section>

        {/* ── Value Pillars Section ── */}
        <section id="benefits" className="py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-meta font-semibold text-terracotta uppercase tracking-wider">
              {t("Overview")}
            </span>
            <h2 className="font-display text-3xl sm:text-4xl font-bold text-text mt-2">
              {t("Why Join Swaraj Agrotech?")}
            </h2>
            <p className="mt-3 text-text-secondary text-base">
              {t("A modern, transparent ecosystem built specifically to support local agribusiness and farming communities.")}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {/* Feature 1 */}
            <div className="p-6 rounded-2xl bg-surface border border-border shadow-xs hover:border-primary/40 transition-[border-color,box-shadow] flex flex-col gap-3">
              <div className="w-11 h-11 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                </svg>
              </div>
              <h3 className="font-display text-lg font-bold text-text m-0">
                {t("Wholesale Direct Products")}
              </h3>
              <p className="text-meta text-text-secondary leading-relaxed m-0">
                {t(
                  "Direct access to certified bio-stimulants, fertilizers, and crop protection products with high retailer margins."
                )}
              </p>
            </div>

            {/* Feature 2 */}
            <div className="p-6 rounded-2xl bg-surface border border-border shadow-xs hover:border-primary/40 transition-[border-color,box-shadow] flex flex-col gap-3">
              <div className="w-11 h-11 rounded-xl bg-terracotta-soft text-terracotta flex items-center justify-center shrink-0">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </div>
              <h3 className="font-display text-lg font-bold text-text m-0">
                {t("Multi-Tier Team Commission")}
              </h3>
              <p className="text-meta text-text-secondary leading-relaxed m-0">
                {t(
                  "Earn lucrative commissions from your own product sales plus recurring income from your partner network downline."
                )}
              </p>
            </div>

            {/* Feature 3 */}
            <div className="p-6 rounded-2xl bg-surface border border-border shadow-xs hover:border-primary/40 transition-[border-color,box-shadow] flex flex-col gap-3">
              <div className="w-11 h-11 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="8" r="6" />
                  <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
                </svg>
              </div>
              <h3 className="font-display text-lg font-bold text-text m-0">
                {t("Profit Pool & Rank Rewards")}
              </h3>
              <p className="text-meta text-text-secondary leading-relaxed m-0">
                {t(
                  "Unlock annual Special Admin net profit pools, performance milestone rewards, and rank bonuses as you grow."
                )}
              </p>
            </div>

            {/* Feature 4 */}
            <div className="p-6 rounded-2xl bg-surface border border-border shadow-xs hover:border-primary/40 transition-[border-color,box-shadow] flex flex-col gap-3">
              <div className="w-11 h-11 rounded-xl bg-terracotta-soft text-terracotta flex items-center justify-center shrink-0">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                  <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                  <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                  <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                  <circle cx="12" cy="12" r="3" />
                  <path d="m16 16-1.5-1.5" />
                </svg>
              </div>
              <h3 className="font-display text-lg font-bold text-text m-0">
                {t("AI Crop Disease Scanner")}
              </h3>
              <p className="text-meta text-text-secondary leading-relaxed m-0">
                {t(
                  "Equip yourself with smart AI diagnostics. Help farmers identify crop leaf diseases instantly with smartphone camera."
                )}
              </p>
            </div>

            {/* Feature 5 */}
            <div className="p-6 rounded-2xl bg-surface border border-border shadow-xs hover:border-primary/40 transition-[border-color,box-shadow] flex flex-col gap-3">
              <div className="w-11 h-11 rounded-xl bg-primary-soft text-primary flex items-center justify-center shrink-0">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2" />
                  <line x1="2" y1="10" x2="22" y2="10" />
                </svg>
              </div>
              <h3 className="font-display text-lg font-bold text-text m-0">
                {t("Instant Bank Payouts")}
              </h3>
              <p className="text-meta text-text-secondary leading-relaxed m-0">
                {t(
                  "Withdraw your hard-earned commissions directly into your bank account with complete transparency."
                )}
              </p>
            </div>

            {/* Feature 6 */}
            <div className="p-6 rounded-2xl bg-surface border border-border shadow-xs hover:border-primary/40 transition-[border-color,box-shadow] flex flex-col gap-3">
              <div className="w-11 h-11 rounded-xl bg-terracotta-soft text-terracotta flex items-center justify-center shrink-0">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="1" y="3" width="15" height="13" />
                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </svg>
              </div>
              <h3 className="font-display text-lg font-bold text-text m-0">
                {t("Reliable Logistics")}
              </h3>
              <p className="text-meta text-text-secondary leading-relaxed m-0">
                {t(
                  "Speedy dispatch and dependable delivery across rural & urban pin codes straight to your destination."
                )}
              </p>
            </div>
          </div>
        </section>

        {/* ── How It Works (3 Steps) ── */}
        <section id="how-it-works" className="py-16 bg-surface-muted/50 border-y border-border px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-12">
              <span className="text-meta font-semibold text-primary uppercase tracking-wider">
                {t("How It Works")}
              </span>
              <h2 className="font-display text-3xl sm:text-4xl font-bold text-text mt-2">
                {t("Start in 3 Simple Steps")}
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">
              {/* Step 1 */}
              <div className="flex flex-col items-center text-center p-6 rounded-xl bg-surface border border-border">
                <span className="w-10 h-10 rounded-full bg-primary text-primary-fg font-bold text-base flex items-center justify-center mb-4">
                  1
                </span>
                <h3 className="font-display text-lg font-bold text-text m-0 mb-2">
                  {t("Accept & Register")}
                </h3>
                <p className="text-meta text-text-secondary leading-relaxed m-0">
                  {t("Sign up with this invite link in under 1 minute.")}
                </p>
              </div>

              {/* Step 2 */}
              <div className="flex flex-col items-center text-center p-6 rounded-xl bg-surface border border-border">
                <span className="w-10 h-10 rounded-full bg-terracotta text-primary-fg font-bold text-base flex items-center justify-center mb-4">
                  2
                </span>
                <h3 className="font-display text-lg font-bold text-text m-0 mb-2">
                  {t("Explore Wholesale Catalogue")}
                </h3>
                <p className="text-meta text-text-secondary leading-relaxed m-0">
                  {t("Browse certified products at direct partner pricing.")}
                </p>
              </div>

              {/* Step 3 */}
              <div className="flex flex-col items-center text-center p-6 rounded-xl bg-surface border border-border">
                <span className="w-10 h-10 rounded-full bg-primary text-primary-fg font-bold text-base flex items-center justify-center mb-4">
                  3
                </span>
                <h3 className="font-display text-lg font-bold text-text m-0 mb-2">
                  {t("Sell, Grow & Earn")}
                </h3>
                <p className="text-meta text-text-secondary leading-relaxed m-0">
                  {t("Supply local farmers, build your downline & withdraw anytime.")}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── Interactive Onboarding Form Section (#join) ── */}
        <section ref={formSectionRef} id="join" className="py-20 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto scroll-mt-12">
          <div className="text-center mb-8">
            <span className="text-meta font-semibold text-primary uppercase tracking-wider">
              {t("Official Invitation")}
            </span>
            <h2 className="font-display text-3xl font-bold text-text mt-1">
              {t("Ready to Start? Complete Your Registration Below")}
            </h2>
          </div>

          <div className="glass border border-border rounded-2xl p-6 sm:p-9 shadow-lg">
            {inviteStatus === "loading" && (
              <div className="flex flex-col items-center justify-center py-12 gap-3">
                <div className="w-9 h-9 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                <span className="text-meta text-text-secondary">{t("Checking your invite…")}</span>
              </div>
            )}

            {inviteStatus !== "loading" && inviteStatus !== "valid" && (
              <div className="flex flex-col items-center text-center py-6 gap-4">
                <div className="w-14 h-14 rounded-full bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] text-danger flex items-center justify-center">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                </div>
                <h3 className="text-xl font-display font-bold text-text m-0">
                  {inviteStatus === "invalid" && t("This invite link isn't valid")}
                  {inviteStatus === "expired" && t("This invite has expired")}
                  {inviteStatus === "consumed" && t("This invite has already been used")}
                  {inviteStatus === "error" && t("Sign-up isn't available right now")}
                </h3>
                <p className="text-meta text-text-secondary max-w-md m-0">
                  {inviteStatus === "consumed"
                    ? t("Each invite works once. Ask your sponsor for a new one.")
                    : t("Ask your sponsor to send you a new invite.")}
                </p>
                <div className="pt-4 flex gap-3">
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center h-10 px-5 rounded-md bg-primary text-primary-fg font-semibold text-meta no-underline shadow-xs hover:bg-primary-hover transition-colors"
                  >
                    {t("Back to log in")}
                  </Link>
                </div>
              </div>
            )}

            {inviteStatus === "valid" && (
              <div className="flex flex-col gap-6">
                {/* ── STEP 1: Registration / Login Form ── */}
                {step === "form" && (
                  <>
                    {/* Sponsor Confirmation Banner */}
                    <div className="flex items-center gap-3 p-3.5 bg-surface rounded-xl border border-border">
                      <div className="w-11 h-11 rounded-full bg-primary-soft text-primary font-bold text-base flex items-center justify-center shrink-0">
                        {getInitials(inviteData?.sponsorName || "")}
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="text-body font-semibold text-text truncate">
                          {t("You're joining")} {inviteData?.sponsorName}&apos;s {t("team")}
                        </span>
                        <div className="flex items-center gap-2 text-meta">
                          <span className="text-text-muted">{t("Swaraj Agrotech Partner")}</span>
                          <span>·</span>
                          <span className="text-primary font-medium">
                            {inviteData?.role === "admin" ? t("Admin + Client Role") : t("Client Role")}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Form Mode Toggle */}
                    <div className="grid grid-cols-2 p-1 bg-surface-muted rounded-lg border border-border">
                      <button
                        type="button"
                        onClick={() => setActiveTab("register")}
                        className={`py-2 text-meta font-semibold rounded-md border-none cursor-pointer transition-colors ${
                          activeTab === "register" ? "bg-surface text-text shadow-xs" : "bg-transparent text-text-muted hover:text-text"
                        }`}
                      >
                        {t("Create Account & Join")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab("login")}
                        className={`py-2 text-meta font-semibold rounded-md border-none cursor-pointer transition-colors ${
                          activeTab === "login" ? "bg-surface text-text shadow-xs" : "bg-transparent text-text-muted hover:text-text"
                        }`}
                      >
                        {t("Log In to Existing Account")}
                      </button>
                    </div>

                    {/* Registration Form */}
                    {activeTab === "register" && (
                      <form onSubmit={handleProceedToPayment} className="flex flex-col gap-4 animate-[sw-fade-in_200ms_ease-out]">
                        <Input
                          label={t("Full name")}
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          maxLength={80}
                          required
                          placeholder="e.g. Ramesh Patil"
                        />

                        <Input
                          label={t("Email")}
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          required
                          placeholder="you@example.com"
                        />

                        <PhoneInput
                          label={t("Phone number")}
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="9876543210"
                        />

                        <div className="relative">
                          <Input
                            label={t("Password")}
                            type={showPassword ? "text" : "password"}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (error) setError("");
                            }}
                            required
                            placeholder="••••••••"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-[32px] border-none bg-transparent text-text-muted hover:text-text cursor-pointer text-xs font-medium"
                          >
                            {showPassword ? t("Hide") : t("Show")}
                          </button>
                          <span className="text-meta text-text-muted mt-1 block">
                            {t("At least 8 characters")}
                          </span>
                        </div>

                        <Input
                          label={t("Confirm password")}
                          type={showPassword ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (error) setError("");
                          }}
                          required
                          placeholder="••••••••"
                        />

                        {/* Entry Fee Notice */}
                        {resolvedFee.enabled && resolvedFee.rupees > 0 && (
                          <div className="p-3.5 rounded-xl bg-surface-muted border border-border flex items-center justify-between text-meta">
                            <div className="flex flex-col">
                              <span className="font-semibold text-text">{t("Organization Entry Amount:")}</span>
                              <span className="text-text-secondary">
                                {inviteData?.role === "admin" ? t("Admin + Client Membership") : t("Client Membership")}
                              </span>
                            </div>
                            <span className="text-xl font-display font-bold text-primary">
                              {formatIndianRupees(resolvedFee.rupees)}
                            </span>
                          </div>
                        )}

                        {error && (
                          <div className="flex items-start gap-2 p-3 rounded-md bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] text-meta text-danger">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0">
                              <circle cx="12" cy="12" r="10" />
                              <line x1="12" y1="8" x2="12" y2="12" />
                              <line x1="12" y1="16" x2="12.01" y2="16" />
                            </svg>
                            <span>{error}</span>
                          </div>
                        )}

                        <Button type="submit" variant="primary" className="w-full mt-2 h-11 text-base font-semibold" disabled={loading}>
                          {resolvedFee.enabled && resolvedFee.rupees > 0
                            ? `${t("Proceed to Entry Payment")} (${formatIndianRupees(resolvedFee.rupees)}) →`
                            : t("Create account & Join")}
                        </Button>
                      </form>
                    )}

                    {/* Inline Login Form (for existing users who clicked the link) */}
                    {activeTab === "login" && (
                      <form onSubmit={handleLogin} className="flex flex-col gap-4 animate-[sw-fade-in_200ms_ease-out]">
                        <Input
                          label={t("Email")}
                          type="email"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          required
                          placeholder="you@example.com"
                        />

                        <div className="flex flex-col gap-1">
                          <Input
                            label={t("Password")}
                            type="password"
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            required
                            placeholder="••••••••"
                          />
                          <div className="flex justify-end">
                            <Link href="/forgot-password" className="text-meta text-text-muted hover:text-text no-underline">
                              {t("Forgot password?")}
                            </Link>
                          </div>
                        </div>

                        {loginError && (
                          <div className="flex items-start gap-2 p-3 rounded-md bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] text-meta text-danger">
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0">
                              <circle cx="12" cy="12" r="10" />
                              <line x1="12" y1="8" x2="12" y2="12" />
                              <line x1="12" y1="16" x2="12.01" y2="16" />
                            </svg>
                            <span>{loginError}</span>
                          </div>
                        )}

                        <Button type="submit" variant="primary" className="w-full mt-2 h-11 text-base font-semibold" disabled={loginLoading}>
                          {loginLoading ? t("Logging in...") : t("Log in")}
                        </Button>
                      </form>
                    )}
                  </>
                )}

                {/* ── STEP 2: The Entry Amount Page & Payment ── */}
                {step === "payment" && (
                  <div className="flex flex-col gap-6 animate-[sw-fade-in_220ms_ease-out]">
                    <div className="flex items-center justify-between pb-3 border-b border-border">
                      <button
                        type="button"
                        onClick={() => setStep("form")}
                        className="text-meta text-text-secondary hover:text-text border-none bg-transparent cursor-pointer flex items-center gap-1.5 p-0"
                      >
                        ← {t("Back to details")}
                      </button>
                      <span className="text-meta text-text-muted">
                        {t("Step 2 of 2: Entry Payment")}
                      </span>
                    </div>

                    {/* Organization Bill Card */}
                    <div className="rounded-2xl bg-surface border border-border p-5 sm:p-6 flex flex-col gap-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex flex-col">
                          <span className="text-meta uppercase font-semibold text-text-secondary tracking-wider">
                            {t("Swaraj Agrotech Organization Entry")}
                          </span>
                          <h3 className="font-display text-2xl font-bold text-text m-0 mt-0.5">
                            {inviteData?.role === "admin" ? t("Admin + Client Membership") : t("Client Membership")}
                          </h3>
                        </div>
                        <span className="font-display text-3xl sm:text-4xl font-bold text-primary tabular-nums">
                          {formatIndianRupees(resolvedFee.rupees)}
                        </span>
                      </div>

                      {/* Member Info Review */}
                      <div className="p-3.5 rounded-xl bg-surface-muted border border-border grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-meta">
                        <div>
                          <span className="text-text-muted block text-xs">{t("Member Name")}</span>
                          <span className="font-semibold text-text truncate block">{name}</span>
                        </div>
                        <div>
                          <span className="text-text-muted block text-xs">{t("Email Address")}</span>
                          <span className="font-semibold text-text truncate block">{email}</span>
                        </div>
                        <div>
                          <span className="text-text-muted block text-xs">{t("Invited By (Sponsor)")}</span>
                          <span className="font-semibold text-text truncate block">{inviteData?.sponsorName}</span>
                        </div>
                      </div>

                      {/* Benefits Included */}
                      <div className="flex flex-col gap-1.5 pt-1">
                        <span className="text-meta font-semibold text-text">{t("Included with Entry Fee:")}</span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-meta text-text-secondary">
                          {(entryFeeConfig?.perks || DEFAULT_ENTRY_FEE_CONFIG.perks || []).map((perk, i) => (
                            <div key={i} className="flex items-center gap-2">
                              <span className="text-primary font-bold">✓</span>
                              <span>{perk}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Payment Method Selector */}
                    <div className="flex flex-col gap-3">
                      <span className="text-label font-semibold text-text">{t("Select Payment Method")}</span>
                      
                      <div className="grid grid-cols-3 gap-2.5">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod("upi")}
                          className={`p-3 rounded-xl border text-center cursor-pointer transition-colors flex flex-col items-center gap-1.5 ${
                            paymentMethod === "upi"
                              ? "border-primary bg-primary-soft text-primary font-semibold shadow-xs"
                              : "border-border bg-surface text-text hover:bg-surface-muted"
                          }`}
                        >
                          <span className="text-lg">📱</span>
                          <span className="text-meta">{t("UPI / QR")}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPaymentMethod("card")}
                          className={`p-3 rounded-xl border text-center cursor-pointer transition-colors flex flex-col items-center gap-1.5 ${
                            paymentMethod === "card"
                              ? "border-primary bg-primary-soft text-primary font-semibold shadow-xs"
                              : "border-border bg-surface text-text hover:bg-surface-muted"
                          }`}
                        >
                          <span className="text-lg">💳</span>
                          <span className="text-meta">{t("Card / NetBanking")}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setPaymentMethod("simulated")}
                          className={`p-3 rounded-xl border text-center cursor-pointer transition-colors flex flex-col items-center gap-1.5 ${
                            paymentMethod === "simulated"
                              ? "border-primary bg-primary-soft text-primary font-semibold shadow-xs"
                              : "border-border bg-surface text-text hover:bg-surface-muted"
                          }`}
                        >
                          <span className="text-lg">⚡</span>
                          <span className="text-meta">{t("Instant Test Pay")}</span>
                        </button>
                      </div>

                      {/* Payment Method Content */}
                      {paymentMethod === "upi" && (
                        <div className="p-4 rounded-xl bg-surface border border-border flex flex-col items-center text-center gap-3 animate-[sw-fade-in_150ms_ease-out]">
                          <span className="text-meta text-text-secondary font-medium">
                            {t("Scan QR Code or pay directly via any Indian UPI App")}
                          </span>
                          <div className="w-36 h-36 bg-surface-muted border-2 border-dashed border-primary/40 rounded-xl flex flex-col items-center justify-center p-2">
                            <span className="text-3xl">🏁</span>
                            <span className="text-xs font-mono font-semibold text-text mt-1">UPI QR</span>
                            <span className="text-[10px] text-text-muted">swaraj@bank</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-text-muted">
                            <span className="px-2 py-1 rounded bg-surface-muted border border-border">Google Pay</span>
                            <span className="px-2 py-1 rounded bg-surface-muted border border-border">PhonePe</span>
                            <span className="px-2 py-1 rounded bg-surface-muted border border-border">Paytm</span>
                            <span className="px-2 py-1 rounded bg-surface-muted border border-border">BHIM UPI</span>
                          </div>
                        </div>
                      )}

                      {paymentMethod === "card" && (
                        <div className="p-4 rounded-xl bg-surface border border-border flex flex-col gap-3 animate-[sw-fade-in_150ms_ease-out]">
                          <Input label={t("Card Number")} placeholder="4532 •••• •••• 8890" disabled />
                          <div className="grid grid-cols-2 gap-3">
                            <Input label={t("Expiry")} placeholder="MM/YY" disabled />
                            <Input label={t("CVV")} placeholder="•••" disabled />
                          </div>
                          <span className="text-meta text-text-muted flex items-center gap-1.5">
                            <span className="text-primary">🔒</span>
                            {t("256-bit encrypted bank checkout")}
                          </span>
                        </div>
                      )}

                      {paymentMethod === "simulated" && (
                        <div className="p-4 rounded-xl bg-primary-soft/40 border border-primary/30 text-center flex flex-col items-center gap-1 animate-[sw-fade-in_150ms_ease-out]">
                          <span className="font-semibold text-text">{t("One-Click Test Simulation")}</span>
                          <span className="text-meta text-text-secondary">
                            {t("Simulates instant payment verification and sets up your account immediately.")}
                          </span>
                        </div>
                      )}
                    </div>

                    {error && (
                      <div className="flex items-start gap-2 p-3 rounded-md bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] text-meta text-danger">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0">
                          <circle cx="12" cy="12" r="10" />
                          <line x1="12" y1="8" x2="12" y2="12" />
                          <line x1="12" y1="16" x2="12.01" y2="16" />
                        </svg>
                        <span>{error}</span>
                      </div>
                    )}

                    <Button
                      type="button"
                      variant="primary"
                      onClick={executeAccountCreation}
                      disabled={paying}
                      className="w-full h-12 text-base font-semibold shadow-md"
                    >
                      {paying
                        ? t("Processing Payment & Activating Account...")
                        : `${t("Pay")} ${formatIndianRupees(resolvedFee.rupees)} & ${t("Join Swaraj Agrotech")}`}
                    </Button>
                  </div>
                )}

                {/* ── STEP 3: Bank Details Form ── */}
                {step === "bank" && (
                  <div className="flex flex-col gap-5 animate-[sw-fade-in_220ms_ease-out]">
                    <div className="flex items-center justify-between pb-3 border-b border-border">
                      <div>
                        <h3 className="text-xl font-display font-bold text-text m-0">
                          {t("Complete Your Bank Details")}
                        </h3>
                        <p className="text-meta text-text-secondary m-0 mt-1">
                          {t("Your account is created. Fill in all bank details to receive payouts and continue to your dashboard.")}
                        </p>
                      </div>
                      <span className="text-meta font-semibold text-primary shrink-0">
                        {t("Bank Verification")}
                      </span>
                    </div>

                    <BankDetailsForm
                      initialHolderName={name.trim()}
                      submitLabel={t("Save Bank Details & Continue →")}
                      onSaved={() => {
                        setStep("success");
                        scrollToForm();
                      }}
                    />
                  </div>
                )}

                {/* ── STEP 4: Payment & Registration Success Celebration ── */}
                {step === "success" && (
                  <div className="flex flex-col items-center text-center py-6 gap-6 animate-[sw-fade-in_220ms_ease-out]">
                    <div className="w-16 h-16 rounded-full bg-primary-soft text-primary border-2 border-primary/40 flex items-center justify-center">
                      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </div>

                    <div>
                      <h3 className="text-2xl font-display font-bold text-text m-0">
                        {t("Welcome to Swaraj Agrotech!")}
                      </h3>
                      <p className="text-body text-text-secondary mt-1 m-0">
                        {t("Your entry fee has been paid and your account is now fully active.")}
                      </p>
                    </div>

                    {/* Receipt Card */}
                    <div className="w-full max-w-md p-5 rounded-2xl bg-surface border border-border flex flex-col gap-3 text-left">
                      <div className="flex items-center justify-between pb-2 border-b border-border">
                        <span className="text-meta text-text-muted">{t("Payment Status")}</span>
                        <span className="px-2.5 py-0.5 rounded-full bg-primary-soft text-primary font-semibold text-xs">
                          {t("Completed / Active")}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-body">
                        <span className="text-text-secondary">{t("Amount Paid")}</span>
                        <span className="font-display font-bold text-text">
                          {formatIndianRupees(paymentReceipt?.amountRupees ?? resolvedFee.rupees)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-meta">
                        <span className="text-text-muted">{t("Transaction Ref")}</span>
                        <span className="font-mono text-text">{paymentReceipt?.transactionRef}</span>
                      </div>

                      <div className="flex items-center justify-between text-meta">
                        <span className="text-text-muted">{t("Membership Tier")}</span>
                        <span className="font-semibold text-text">{paymentReceipt?.role}</span>
                      </div>

                      <div className="flex items-center justify-between text-meta">
                        <span className="text-text-muted">{t("Sponsor")}</span>
                        <span className="font-semibold text-text">{inviteData?.sponsorName}</span>
                      </div>
                    </div>

                    <Button
                      type="button"
                      variant="primary"
                      onClick={() => router.push("/dashboard")}
                      className="w-full max-w-md h-12 text-base font-semibold shadow-md"
                    >
                      {t("Continue to Your Dashboard")} →
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      {/* ── Footer ── */}
      <footer className="border-t border-border bg-surface py-12 px-4 sm:px-6 lg:px-8 text-center relative z-10">
        <div className="max-w-7xl mx-auto flex flex-col items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-lg bg-primary text-primary-fg inline-flex items-center justify-center font-bold text-xs">
              S
            </span>
            <span className="font-display font-semibold text-text text-base">Swaraj Agrotech</span>
          </div>
          <p className="text-meta text-text-muted max-w-md m-0">
            {t("Modern agricultural commerce, empowering Indian farmers and rural partners with quality products and technology.")}
          </p>
          <span className="text-meta text-text-muted">
            &copy; {new Date().getFullYear()} Swaraj Agrotech. All rights reserved.
          </span>
        </div>
      </footer>
    </div>
  );
}
