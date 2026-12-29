"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Home, LayoutDashboard, LogIn, LogOut, Menu, X } from "./icons";

const navLinks = [
  { label: "Home", href: "/", hasHomeIcon: true },
  { label: "About Us", href: "/about" },
  { label: "Services", href: "/services" },
  { label: "Products", href: "/our-products" },
  { label: "Blogs & Videos", href: "/blogs" },
  { label: "Contact", href: "/contact" },
];

export function PublicNavbar() {
  const [open, setOpen] = useState(false);
  const { user, profile, signOut } = useAuth();
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const isHome = pathname === "/";

  const isSuperadmin = Boolean(profile?.roles?.includes("superadmin"));
  const dashboardPath = isSuperadmin ? "/admin" : "/dashboard";

  const handleLogout = async () => {
    await signOut();
    setOpen(false);
    router.push("/");
  };

  return (
    <header
      className={
        isHome
          ? "absolute top-0 inset-x-0 z-50 bg-transparent"
          : "sticky top-0 z-50 border-b border-emerald-100/90 bg-white/95 backdrop-blur-md shadow-xs"
      }
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Swaraj Agrotech Logo + Vertical Tagline */}
        <Link
          href="/"
          className="flex items-center gap-3 group focus:outline-none shrink-0"
          onClick={() => setOpen(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.jpg"
            alt="Swaraj Agrotech Logo"
            className="h-11 w-auto rounded-xl object-contain bg-white/90 p-0.5 shadow-xs transition-transform duration-200 group-hover:scale-[1.03]"
          />
          <div className="flex items-center gap-3">
            <div className="leading-tight">
              <span className="block text-[15px] sm:text-[17px] font-extrabold tracking-tight text-emerald-950">
                Swaraj
              </span>
              <span className="block text-[15px] sm:text-[17px] font-extrabold tracking-tight text-[#146c2e] -mt-1">
                Agrotech
              </span>
            </div>
            <div className="hidden xl:block h-8 w-px bg-emerald-900/20" />
            <div className="hidden xl:block text-[11px] font-medium leading-snug text-slate-700">
              <span className="block">Growing Green...</span>
              <span className="block">Growing Together...</span>
            </div>
          </div>
        </Link>

        {/* Center Nav Links */}
        <nav className="hidden md:flex items-center gap-1 lg:gap-2">
          {navLinks.map((item) => {
            const isActive =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-sm font-semibold transition-all ${
                  isActive
                    ? "bg-[#12682c] text-white shadow-xs"
                    : "text-slate-800 hover:text-[#12682c] hover:bg-white/60"
                }`}
              >
                {item.hasHomeIcon && <Home className="h-3.5 w-3.5" />}
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Right Login / Dashboard Pill */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          {user ? (
            <>
              <Link
                href={dashboardPath}
                className="inline-flex items-center gap-2 rounded-full bg-[#0e4e23] px-5 py-2.5 text-[13px] font-bold text-white shadow-md shadow-emerald-950/20 hover:bg-[#093818] transition-all"
              >
                <LayoutDashboard className="h-4 w-4" />
                Dashboard
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                title="Logout"
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white/90 px-3.5 py-2 text-[13px] font-semibold text-emerald-900 hover:bg-emerald-50 transition-colors cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Logout
              </button>
            </>
          ) : (
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-full bg-[#0e4e23] px-6 py-2.5 text-[13px] font-bold text-white shadow-md shadow-emerald-950/20 hover:bg-[#093818] hover:shadow-lg transition-all"
            >
              <LogIn className="h-4 w-4" />
              Login
            </Link>
          )}
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-label="Toggle Menu"
          className="md:hidden inline-flex items-center justify-center rounded-full bg-white/90 p-2.5 text-emerald-900 shadow-xs border border-emerald-100 hover:bg-emerald-50 transition-colors cursor-pointer"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile Dropdown */}
      {open && (
        <div className="md:hidden mx-4 mt-1 rounded-2xl border border-emerald-100 bg-white/95 backdrop-blur-md px-4 pb-5 pt-3 shadow-xl">
          <nav className="flex flex-col gap-1">
            {navLinks.map((item) => {
              const isActive =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold ${
                    isActive
                      ? "bg-[#12682c] text-white"
                      : "text-slate-700 hover:bg-emerald-50"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <div className="mt-3 pt-3 border-t border-emerald-100 flex flex-col gap-2">
              {user ? (
                <>
                  <Link
                    href={dashboardPath}
                    onClick={() => setOpen(false)}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[#0e4e23] px-4 py-2.5 text-sm font-bold text-white"
                  >
                    <LayoutDashboard className="h-4 w-4" />
                    Dashboard
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center justify-center gap-2 rounded-full border border-emerald-200 px-4 py-2.5 text-sm font-semibold text-emerald-900"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout
                  </button>
                </>
              ) : (
                <Link
                  href="/login"
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#0e4e23] px-4 py-2.5 text-sm font-bold text-white"
                >
                  <LogIn className="h-4 w-4" />
                  Login
                </Link>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
