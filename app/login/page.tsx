"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { useTheme } from "@/components/ThemeProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import Link from "next/link";
import { useLanguage } from "@/components/LanguageProvider";
import { LanguageSwitch } from "@/components/LanguageSwitch";

export default function LoginPage() {
  const router = useRouter();
  const { user, profile, loading: authLoading, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const { t } = useLanguage();

  // Email State
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Auto-redirect or handle missing profile if logged in
  useEffect(() => {
    // Wait until the AuthProvider finishes loading the profile
    if (authLoading) return;

    if (user) {
      if (profile) {
        // We have a fully validated user + profile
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
    <>
      <div className="relative flex items-center justify-center min-h-screen p-6 overflow-hidden bg-bg text-text font-sans">
        <div 
          aria-hidden="true" 
          className="absolute left-1/2 top-1/2 w-[min(760px,140vw)] h-[min(760px,140vw)] -translate-x-1/2 translate-y-[-58%] pointer-events-none blur-[28px]"
          style={{ background: "radial-gradient(circle at center, var(--glow) 0%, transparent 68%)" }}
        />
        <div 
          aria-hidden="true" 
          className="absolute left-1/2 top-1/2 w-[min(1180px,190vw)] h-[min(900px,150vw)] -translate-x-1/2 translate-y-[-12%] pointer-events-none blur-[48px]"
          style={{ background: "radial-gradient(ellipse at center, var(--glow-soft) 0%, transparent 70%)" }}
        />

        <div className="absolute top-5 right-5 flex items-center gap-2">
          <LanguageSwitch />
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
        </div>

        <div className="w-full max-w-100 flex z-10">
          <form onSubmit={handleSubmit} className="w-full max-w-100 flex flex-col gap-6 glass rounded-xl py-8 px-4 sm:px-7 font-sans text-text relative animate-[sw-dialog-in_320ms_cubic-bezier(0.2,0.6,0.2,1)_both]">
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center justify-center w-8 h-8 flex-none border border-border rounded-[10px] text-primary bg-surface">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M12 22V8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <path d="M12 8C12 4 15 2 19 2C19 6 16 8 12 8Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                    <path d="M12 14C12 11 9 9 5 9C5 13 8 14 12 14Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="font-display text-[19px] font-semibold tracking-[-0.01em] text-text">Swaraj Agrotech</span>
              </div>
              <p className="m-0 text-[13px] leading-normal text-text-secondary">{t("Sign in to manage your orders and shipments.")}</p>
            </div>

              <div className="flex flex-col gap-4 animate-[sw-fade-in_220ms_ease-out]">
                <Input 
                  label={t("Email")}
                  type="email" 
                  name="email"
                  autoComplete="email" 
                  placeholder="you@example.com" 
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <div className="flex flex-col gap-1">
                  <Input 
                    label={t("Password")}
                    type="password" 
                    name="password"
                    autoComplete="current-password" 
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <div className="flex justify-end">
                    <Link href="/forgot-password" className="text-[12px] font-medium text-text-secondary hover:text-text no-underline">
                      {t("Forgot password?")}
                    </Link>
                  </div>
                </div>
                
                {error && (
                  <div className="flex items-start gap-2 p-3 rounded-md bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] text-[13px] text-danger">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="mt-0.5 shrink-0">
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>{error}</span>
                  </div>
                )}

                <Button type="submit" variant="primary" className="w-full mt-2" disabled={loading || authLoading}>
                  {loading || (authLoading && user) ? t("Logging in...") : t("Log in")}
                </Button>
              </div>
          </form>
        </div>
      </div>
    </>
  );
}
