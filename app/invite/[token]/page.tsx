"use client";

import React, { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { doc, getDoc, runTransaction, serverTimestamp, Timestamp } from "firebase/firestore";
import { createUserWithEmailAndPassword, signOut as firebaseSignOut } from "firebase/auth";
import { auth, db } from "@/lib/firebase";
import { Invite } from "@/lib/types";
import { useTheme } from "@/components/ThemeProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PhoneInput } from "@/components/ui/PhoneInput";
import Link from "next/link";

type InviteStatus = "loading" | "valid" | "invalid" | "expired" | "consumed" | "error";

function InviteForm() {
  const params = useParams();
  const token = params.token as string;

  const [inviteStatus, setInviteStatus] = useState<InviteStatus>(token ? "loading" : "invalid");
  const [inviteData, setInviteData] = useState<Invite | null>(null);

  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) return;

    if (!db || !auth) {
      // Defer state update to avoid cascading render warning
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

    checkInvite();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth || !db || !inviteData) return;

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords don't match.");
      return;
    }

    setError("");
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
          consumedAt: serverTimestamp()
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
          sponsorInviteToken: token
        });
      });

      // Transaction succeeded, profile is written
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/");
    } catch (err: unknown) {
      setLoading(false);
      
      const code = (err as { code?: string }).code;
      if (code === "auth/email-already-in-use") {
        setError("That email is already in use. Please log in or use a different email.");
        return;
      } else if (code === "auth/weak-password") {
        setError("Please choose a stronger password.");
        return;
      }

      const msg = (err as { message?: string }).message;
      if (msg === "Invite is no longer pending." || msg === "Invite has expired." || msg === "Invite not found.") {
        setError(msg);
      } else {
        // Transaction failed or some other error (orphaned auth account case)
        setError("We created your login but couldn't finish setting up your account. Please try again or ask your sponsor for help.");
      }

      // If we created the auth account but transaction failed, sign them out immediately
      if (auth.currentUser) {
        await firebaseSignOut(auth).catch(() => {});
      }
    }
  };

  const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/);
    if (!parts.length || !parts[0]) return "?";
    if (parts.length >= 2 && parts[1]) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return parts[0].substring(0, 2).toUpperCase();
  };

  if (inviteStatus === "loading") {
    return (
      <div className="flex items-center justify-center py-10 animate-[sw-fade-in_220ms_ease-out]">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 rounded-full border-2 border-border border-t-primary animate-spin"></div>
          <span className="text-[13px] text-text-secondary">Checking your invite…</span>
        </div>
      </div>
    );
  }

  if (inviteStatus !== "valid") {
    let heading = "Sign-up isn't available right now";
    let body = "Please try again later.";
    
    if (inviteStatus === "invalid") {
      heading = "This invite link isn't valid";
      body = "Ask your sponsor to send you a new invite.";
    } else if (inviteStatus === "expired") {
      heading = "This invite has expired";
      body = "Ask your sponsor to send you a new invite.";
    } else if (inviteStatus === "consumed") {
      heading = "This invite has already been used";
      body = "Each invite works once. Ask your sponsor for a new one.";
    }

    return (
      <div className="flex flex-col gap-6 text-center animate-[sw-fade-in_220ms_ease-out]">
        <div className="flex flex-col items-center gap-3">
          <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[color-mix(in_oklab,var(--danger)_10%,transparent)] text-danger">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          </span>
          <h2 className="m-0 text-[19px] font-display font-semibold text-text">
            {heading}
          </h2>
          <p className="m-0 text-[13px] leading-[1.5] text-text-secondary text-balance">
            {body}
          </p>
        </div>

        <Link href="/login" className="mt-2 inline-flex items-center justify-center h-10 px-4 rounded-[11px] bg-surface border border-border text-text font-semibold text-[14px] no-underline hover:bg-surface-muted transition-colors">
          Back to log in
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 animate-[sw-fade-in_220ms_ease-out]">
      <div className="flex items-center gap-3 p-3 bg-surface border border-border rounded-[14px]">
        <div className="w-10 h-10 rounded-full bg-primary-soft text-primary flex items-center justify-center font-bold text-[14px] shrink-0">
          {getInitials(inviteData?.sponsorName || "")}
        </div>
        <div className="flex flex-col">
          <span className="text-[13px] font-medium text-text">You&apos;re joining {inviteData?.sponsorName}&apos;s team</span>
          <span className="text-[12px] text-text-secondary">Swaraj Agrotech Partner</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input 
          label="Full name" 
          value={name} 
          onChange={(e) => setName(e.target.value)} 
          maxLength={80}
          required 
        />
        <Input 
          label="Email" 
          type="email" 
          value={email} 
          onChange={(e) => setEmail(e.target.value)} 
          required 
        />
        <PhoneInput 
          label="Phone number" 
          value={phone} 
          onChange={(e) => setPhone(e.target.value)} 
        />

        <div className="flex flex-col gap-4 pt-2">
          <div className="relative">
            <Input 
              label="Password"
              type={showPassword ? "text" : "password"} 
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError("");
              }}
              required
            />
            <button 
              type="button" 
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-[34px] border-none bg-transparent text-text-muted hover:text-text cursor-pointer"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
            <span className="text-[11px] text-text-muted mt-1 block">At least 8 characters</span>
          </div>

          <div className="relative">
            <Input 
              label="Confirm password"
              type={showPassword ? "text" : "password"} 
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (error) setError("");
              }}
              required
            />
            {error && (
              <span className="text-[12px] text-danger mt-1 block">{error}</span>
            )}
          </div>
        </div>

        <Button type="submit" variant="primary" className="w-full mt-2" disabled={loading}>
          {loading ? "Creating account..." : "Create account"}
        </Button>
      </form>

      <div className="text-center mt-2 border-t border-border pt-5">
        <span className="text-[13px] text-text-secondary">Already have an account? </span>
        <Link href="/login" className="text-[14px] font-semibold text-text hover:text-primary no-underline">
          Log in.
        </Link>
      </div>
    </div>
  );
}

export default function InvitePage() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="relative flex items-center justify-center min-h-screen p-6 overflow-hidden bg-bg text-text font-sans">
      <div 
        aria-hidden="true" 
        className="absolute left-1/2 top-1/2 w-[min(760px,140vw)] h-[min(760px,140vw)] -translate-x-1/2 -translate-y-[58%] pointer-events-none blur-[28px]"
        style={{ background: "radial-gradient(circle at center, var(--glow) 0%, transparent 68%)" }}
      />
      <div 
        aria-hidden="true" 
        className="absolute left-1/2 top-1/2 w-[min(1180px,190vw)] h-[min(900px,150vw)] -translate-x-1/2 -translate-y-[12%] pointer-events-none blur-[48px]"
        style={{ background: "radial-gradient(ellipse at center, var(--glow-soft) 0%, transparent 70%)" }}
      />

      <div
        role="group"
        aria-label="Theme"
        className="absolute top-5 right-5 flex items-center gap-[2px] p-[3px] border border-border rounded-[11px] bg-surface"
      >
        <button
          type="button"
          onClick={() => setTheme("light")}
          aria-pressed={theme === "light"}
          title="Light"
          className={`inline-flex items-center justify-center w-[30px] h-[26px] border-none rounded-[8px] cursor-pointer transition-colors duration-fast ${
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
          className={`inline-flex items-center justify-center w-[30px] h-[26px] border-none rounded-[8px] cursor-pointer transition-colors duration-fast ${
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
          className={`inline-flex items-center justify-center w-[30px] h-[26px] border-none rounded-[8px] cursor-pointer transition-colors duration-fast ${
            theme === "dark" ? "bg-surface-muted text-text" : "bg-transparent text-text-muted"
          }`}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
          </svg>
        </button>
      </div>

      <div className="w-full max-w-[400px] flex z-10 py-10">
        <div className="w-full flex flex-col gap-6 glass rounded-[18px] py-8 px-7 font-sans text-text relative animate-[sw-dialog-in_320ms_cubic-bezier(0.2,0.6,0.2,1)_both]">
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-[10px]">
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
          
          <InviteForm />
        </div>
      </div>
    </div>
  );
}

