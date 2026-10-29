"use client";

import React, { useState, useEffect } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useTheme } from "@/components/ThemeProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import Link from "next/link";

type Step = "init" | "success";

export default function ForgotPasswordPage() {
  const { theme, setTheme } = useTheme();
  
  const [step, setStep] = useState<Step>("init");
  const [loading, setLoading] = useState(false);
  
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  
  const [countdown, setCountdown] = useState(0);

  // Timer for resend
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth) {
      setEmailError("Something went wrong. Please try again.");
      return;
    }
    setEmailError("");
    setLoading(true);
    try {
      await sendPasswordResetEmail(auth, email);
      setStep("success");
      setCountdown(60);
    } catch (err: unknown) {
      const code = (err as { code?: string }).code;
      if (code === "auth/user-not-found") {
        setStep("success");
        setCountdown(60);
      } else if (code === "auth/invalid-email") {
        setEmailError("Enter a valid email address.");
      } else if (code === "auth/too-many-requests") {
        setEmailError("Too many attempts. Please wait a few minutes and try again.");
      } else {
        setEmailError("Something went wrong. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendLink = async () => {
    if (countdown > 0) return;
    if (!auth) {
      setCountdown(60);
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
    } catch {
      // silent
    }
    setCountdown(60);
  };

  return (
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

      <div
        role="group"
        aria-label="Theme"
        className="absolute top-5 right-5 flex items-center gap-0.5 p-0.75 border border-border rounded-md bg-surface"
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

      <div className="w-full max-w-100 flex z-10">
        <div className="w-full max-w-100 flex flex-col gap-6 glass rounded-xl py-8 px-7 font-sans text-text relative animate-[sw-dialog-in_320ms_cubic-bezier(0.2,0.6,0.2,1)_both]">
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
          </div>

          {step === "init" && (
            <div className="flex flex-col gap-5 animate-[sw-fade-in_220ms_ease-out]">
              <div>
                <h2 className="m-0 text-[19px] font-display font-semibold text-text">Reset your password</h2>
                <p className="mt-1 mb-0 text-[13px] leading-normal text-text-secondary">
                  {"We'll email you a reset link."}
                </p>
              </div>

                <form onSubmit={handleSendLink} className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1">
                    <Input 
                      label="Email"
                      type="email" 
                      name="email"
                      autoComplete="email" 
                      placeholder="you@example.com" 
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (emailError) setEmailError("");
                      }}
                      required
                    />
                    {emailError && (
                      <span className="text-[12px] text-danger mt-1">{emailError}</span>
                    )}
                  </div>
                  <Button type="submit" variant="primary" className="w-full" disabled={loading}>
                    {loading ? "Sending..." : "Send reset link"}
                  </Button>
                </form>
            </div>
          )}

          {step === "success" && (
            <div className="flex flex-col gap-5 text-center animate-[sw-fade-in_220ms_ease-out]">
              <div className="flex flex-col items-center gap-3">
                <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-primary-soft text-primary">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <path d="M22 4L12 14.01l-3-3" />
                  </svg>
                </span>
                <h2 className="m-0 text-[19px] font-display font-semibold text-text">
                  Check your inbox
                </h2>
                <p className="mt-1 mb-0 text-[13px] leading-normal text-text-secondary text-balance">
                  {"If an account exists for that email, we've sent a reset link to it."}
                </p>
              </div>

                <div className="text-[13px] text-text-secondary mt-2">
                  {countdown > 0 ? (
                    `Resend link in ${countdown}s`
                  ) : (
                    <button type="button" onClick={handleResendLink} className="border-none bg-transparent text-primary font-medium cursor-pointer hover:underline p-0">
                      Resend link
                    </button>
                  )}
                </div>

              <Link href="/login" className="mt-2 text-[14px] font-semibold text-text hover:text-primary no-underline">
                Back to log in
              </Link>
            </div>
          )}

          {step !== "success" && (
            <div className="text-center mt-2 border-t border-border pt-5">
              <Link href="/login" className="text-[14px] font-semibold text-text hover:text-primary no-underline">
                Back to log in
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
