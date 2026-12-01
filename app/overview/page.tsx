"use client";

import React, { useState } from "react";
import { useTheme } from "@/components/ThemeProvider";
import Link from "next/link";
import { AdminUserMenu } from "@/components/layout/AdminUserMenu";
import { WorkspaceProvider } from "@/components/workspace/WorkspaceProvider";

export default function StandaloneOverviewPage() {
  const { theme, setTheme } = useTheme();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeNav, setActiveNav] = useState("Overview");

  return (
    <WorkspaceProvider>
    <div className="flex w-full min-h-screen bg-[#F8F7E9] font-sans text-[#19241d] overflow-x-auto select-none">
      <style jsx global>{`
        @keyframes floatLeaf {
          0%, 100% { transform: translateY(0px) rotate(0deg) scale(1); }
          50% { transform: translateY(-8px) rotate(7deg) scale(1.05); }
        }
        @keyframes floatLeafSlow {
          0%, 100% { transform: translateY(0px) rotate(0deg) scale(1); }
          50% { transform: translateY(-6px) rotate(-7deg) scale(0.96); }
        }
        @keyframes pulseGlow {
          0%, 100% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.2); opacity: 0.6; }
        }
        @keyframes seedlingGlow {
          0%, 100% {
            transform: translateY(0px) scale(1);
            filter: drop-shadow(0 8px 18px rgba(34, 197, 94, 0.4));
          }
          50% {
            transform: translateY(-6px) scale(1.03);
            filter: drop-shadow(0 14px 28px rgba(34, 197, 94, 0.65));
          }
        }
        @keyframes pulseLiveRing {
          0% {
            transform: scale(0.95);
            box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.7);
          }
          70% {
            transform: scale(1.1);
            box-shadow: 0 0 0 6px rgba(34, 197, 94, 0);
          }
          100% {
            transform: scale(0.95);
            box-shadow: 0 0 0 0 rgba(34, 197, 94, 0);
          }
        }
        @keyframes breezeSway {
          0%, 100% { transform: rotate(0deg) translateY(0px); }
          50% { transform: rotate(2deg) translateY(-2px); }
        }
        @keyframes bellJingle {
          0%, 100% { transform: rotate(0); }
          20% { transform: rotate(14deg); }
          40% { transform: rotate(-12deg); }
          60% { transform: rotate(8deg); }
          80% { transform: rotate(-4deg); }
        }
      `}</style>

      {/* ════════════════════════════════════════════════════════════════════════
          LEFT SIDEBAR (MATCHING IMAGE 1 EXACTLY)
          ════════════════════════════════════════════════════════════════════════ */}
      <aside className="sw-sidebar hidden md:flex w-[240px] shrink-0 h-screen sticky top-0 flex-col p-3.5 relative overflow-hidden select-none">
        {/* 3D Curved Light Ribbon Glow on Right Edge */}
        <div className="sw-sidebar-edge-glow" aria-hidden="true" />

        {/* Swaraj Agrotech Logo & Tagline */}
        <div className="sw-sidebar-brand shrink-0">
          <span className="inline-flex items-center justify-center w-10 h-10 shrink-0 rounded-full overflow-hidden shadow-sm sw-sidebar-brand-avatar">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/swaraj-logo-exact.png"
              alt="Swaraj Agrotech"
              className="w-full h-full object-contain"
            />
          </span>
          <div className="flex flex-col min-w-0">
            <span className="sw-sidebar-brand-title">
              Swaraj Agrotech
            </span>
            <span className="sw-sidebar-brand-sub">
              Growing Green... Growing Together...
            </span>
          </div>
        </div>

        {/* Navigation Items (Scrollable cleanly with sw-scroll) */}
        <div className="flex-1 min-h-0 overflow-y-auto sw-scroll flex flex-col gap-1 pr-0.5 relative z-10">
          <nav className="flex flex-col gap-1 text-xs">
            {/* Overview Button (Active 3D Lime-Emerald Glossy Pill) */}
            <Link
              href="/overview"
              onClick={() => setActiveNav("Overview")}
              className={activeNav === "Overview" ? "sw-sidebar-pill-active" : "sw-sidebar-pill-inactive group"}
            >
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className={activeNav === "Overview" ? "sw-sidebar-pill-iconbox" : "sw-sidebar-icon-wrap"}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 3 2 12h3v8h6v-6h2v6h6v-8h3z" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-bold">Overview</span>
              </span>
            </Link>

            {/* Reports */}
            <Link
              href="/admin/reports"
              onClick={() => setActiveNav("Reports")}
              className={activeNav === "Reports" ? "sw-sidebar-pill-active" : "sw-sidebar-pill-inactive group"}
            >
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className={activeNav === "Reports" ? "sw-sidebar-pill-iconbox" : "sw-sidebar-icon-wrap"}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="4" y="11" width="3.5" height="9" rx="1" />
                    <rect x="10.25" y="5" width="3.5" height="15" rx="1" />
                    <rect x="16.5" y="13" width="3.5" height="7" rx="1" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Reports</span>
              </span>
            </Link>

            {/* OPERATIONS Section */}
            <div className="mt-3 mb-1 px-3">
              <span className="sw-sidebar-section-heading">OPERATIONS</span>
            </div>
            <Link href="/admin/orders" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="9" cy="20" r="1.6" fill="currentColor" stroke="none" />
                    <circle cx="18" cy="20" r="1.6" fill="currentColor" stroke="none" />
                    <path d="M1 2h3.2l2.4 12.2a1.8 1.8 0 0 0 1.8 1.5h10.4a1.8 1.8 0 0 0 1.8-1.4l1.6-7.8H5.6" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Orders</span>
              </span>
            </Link>
            <Link href="/admin/rank-rewards" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Rank rewards</span>
              </span>
            </Link>
            <Link href="/admin/admin-pool" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Admin pool</span>
              </span>
            </Link>

            {/* CATALOG Section */}
            <div className="mt-3 mb-1 px-3">
              <span className="sw-sidebar-section-heading">CATALOG</span>
            </div>
            <Link href="/admin/products" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" fill="currentColor" fillOpacity="0.25" />
                    <path d="m3.3 7 8.7 5 8.7-5" />
                    <path d="M12 22V12" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Products</span>
              </span>
            </Link>

            {/* PEOPLE Section */}
            <div className="mt-3 mb-1 px-3">
              <span className="sw-sidebar-section-heading">PEOPLE</span>
            </div>
            <Link href="/admin/users" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Clients / Users</span>
              </span>
            </Link>
            <Link href="/admin/invites" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="4" width="20" height="16" rx="2" fill="currentColor" fillOpacity="0.2" />
                    <path d="m2 7 10 7 10-7" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Invites</span>
              </span>
            </Link>

            {/* CONFIGURATION Section */}
            <div className="mt-3 mb-1 px-3">
              <span className="sw-sidebar-section-heading">CONFIGURATION</span>
            </div>
            <Link href="/admin/commission" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <circle cx="7" cy="7" r="2.5" />
                    <circle cx="17" cy="17" r="2.5" />
                    <line x1="19" y1="5" x2="5" y2="19" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Commission</span>
              </span>
            </Link>
            <Link href="/admin/settings/ranks" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94A5.01 5.01 0 0 0 11 15.9V19H8v2h8v-2h-3v-3.1c1.76-.36 3.16-1.68 3.61-3.36C19.08 12.23 21 10.15 21 7.6V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Ranks</span>
              </span>
            </Link>
            <Link href="/admin/settings/intro" className="sw-sidebar-pill-inactive group">
              <span className="relative z-10 flex items-center gap-2.5 min-w-0">
                <span className="sw-sidebar-icon-wrap">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </span>
                <span className="whitespace-nowrap font-medium">Intro</span>
              </span>
            </Link>
          </nav>
        </div>
      </aside>

      {/* ════════════════════════════════════════════════════════════════════════
          MAIN CONTENT AREA (ZERO OVERLAP, EXACT IMAGE 1 ALIGNMENT)
          ════════════════════════════════════════════════════════════════════════ */}
      <main className="flex-1 min-w-[850px] relative overflow-hidden bg-[#F8F7E9] flex flex-col justify-between pb-6">
        {/* Top Photographic Hero Panorama Background (Matching Image 1 & 2) */}
        <div className="absolute top-0 left-0 right-0 h-[230px] pointer-events-none z-0 overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/overview-hero-clean-bg.jpg"
            alt="Agriculture farmland panorama"
            className="w-full h-full object-cover object-right"
          />
          {/* Natural soft gradient blend at the bottom */}
          <div className="sw-overview-hero-fade" />
        </div>

        <div className="relative z-10 px-4 sm:px-8 pt-2.5 pb-6 flex-1 flex flex-col gap-4 sm:gap-6">
          {/* ── TOP HEADER (Search, Cart, Bell, Super Admin) ── */}
          <header className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 sm:gap-4 py-1 relative z-40">
            {/* Search Pill */}
            <div className="relative flex items-center gap-2.5 h-10 px-4 rounded-full bg-white/90 backdrop-blur-md border border-white/80 shadow-xs max-w-full sm:max-w-sm w-full order-2 sm:order-1 transition-all focus-within:bg-white focus-within:shadow-md">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2e593e" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search category, orders..."
                className="w-full bg-transparent border-none outline-none text-xs text-[#19241d] font-medium placeholder:text-[#586b60]/75"
              />
            </div>

            {/* Right Controls: Cart (2), Notification Bell (2), Super Admin Profile (Matching Image 1) */}
            <div className="flex items-center gap-2 sm:gap-3 ml-auto order-1 sm:order-2">
              {/* Cart Button with Red Badge 2 */}
              <Link
                href="/admin/orders"
                aria-label="Orders cart"
                className="relative inline-flex items-center justify-center w-8.5 h-8.5 rounded-full bg-white/90 hover:bg-white text-[#19241d] hover:scale-105 transition-all no-underline shadow-2xs"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="9" cy="21" r="1" />
                  <circle cx="20" cy="21" r="1" />
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                </svg>
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#ef4444] text-white text-[10px] font-bold flex items-center justify-center shadow-xs ring-1 ring-white">
                  2
                </span>
              </Link>

              {/* Notification Bell Button with Red Badge 2 */}
              <div
                title="Notifications"
                className="relative inline-flex items-center justify-center w-8.5 h-8.5 rounded-full bg-white/90 hover:bg-white text-[#19241d] hover:scale-105 transition-all cursor-pointer shadow-2xs group"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="group-hover:animate-bellJingle"
                >
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#ef4444] text-white text-[10px] font-bold flex items-center justify-center shadow-xs ring-1 ring-white">
                  2
                </span>
              </div>

              {/* Super Admin Profile Pill */}
              <AdminUserMenu variant="overview" />
            </div>
          </header>

          {/* ── HERO BANNER: Overview Title + Manage Products Button ── */}
          <div className="flex items-center justify-between min-h-[85px] mt-1 mb-8">
            {/* Overview Heading */}
            <div className="flex items-center gap-3">
              {/* Sprout Icon */}
              <div className="w-11 h-11 shrink-0 filter drop-shadow-sm hover:scale-105 transition-transform">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/overview-sprout-3d.png"
                  alt="Overview sprout"
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <h1 className="m-0 text-3xl font-black text-[#0f3d20] tracking-tight leading-none font-display">
                  Overview
                </h1>
                <p className="m-0 mt-1 text-xs md:text-sm font-medium text-[#466952]">
                  What needs attention today.
                </p>
              </div>
            </div>

            {/* Animated floating leaves in center sky */}
            <div className="hidden lg:flex items-center gap-6 pointer-events-none select-none opacity-80 pl-16">
              <span
                style={{ animation: "floatLeaf 3.8s ease-in-out infinite" }}
                className="inline-block text-xl filter drop-shadow-sm"
              >
                🍃
              </span>
              <span
                style={{ animation: "floatLeafSlow 4.5s ease-in-out infinite 0.5s" }}
                className="inline-block text-base filter drop-shadow-sm -mt-3"
              >
                🌱
              </span>
            </div>

            {/* Manage Products Button (Top Right) */}
            <Link
              href="/admin/products"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-r from-[#38b000] to-[#1a7431] text-white text-xs font-bold shadow-md shadow-emerald-950/25 hover:brightness-110 hover:shadow-lg active:scale-95 transition-all no-underline"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
              <span>Manage Products</span>
            </Link>
          </div>

          {/* ── ROW 1: "Needs Attention" Card + 4 KPI Cards Grid ── */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Needs Attention Card (Span 5 on xl) */}
            <div className="lg:col-span-6 rounded-[26px] bg-white/85 backdrop-blur-xl border border-white/90 p-4 sm:p-5 shadow-[0_8px_30px_rgba(0,0,0,0.04)] flex flex-col justify-between min-h-[200px] relative overflow-hidden">
              <div className="flex items-center justify-between pb-3 border-b border-emerald-950/5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#dcfce7] text-[#16a34a]">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                    </svg>
                  </span>
                  <span className="font-bold text-[#143d22] text-sm">Needs Attention</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#dcfce7] text-[#15803d] text-[11px] font-bold">
                    <span style={{ animation: "pulseLiveRing 2s infinite" }} className="w-2 h-2 rounded-full bg-[#16a34a]" />
                    Live
                  </span>
                </div>
                <Link href="/admin/orders" className="text-xs font-bold text-[#16a34a] hover:text-[#0f6029] flex items-center gap-1 no-underline">
                  View All →
                </Link>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                {/* 3D Glowing Seedling Dome (Soft Feathered Circular Transparency) */}
                <div style={{ animation: "seedlingGlow 4s ease-in-out infinite" }} className="shrink-0 w-14 h-14 sm:w-16 sm:h-16 relative flex items-center justify-center cursor-pointer hover:scale-105 transition-transform">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/seedling-dome-transparent.png"
                    alt="Sprout seedling terrarium"
                    className="w-full h-full object-contain drop-shadow-md"
                  />
                </div>

                {/* 4 Notification Rows */}
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-1 w-full">
                  {/* 1. Rank reward */}
                  <Link href="/admin/rank-rewards" className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#ffedd5] text-[#ea580c] shrink-0">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                        </svg>
                      </span>
                      <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                        1 rank reward waiting for approval
                      </span>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#ffedd5] text-[#c2410c] text-micro font-bold whitespace-nowrap ml-2">
                      Pending
                    </span>
                  </Link>

                  {/* 2. Special admin pool */}
                  <Link href="/admin/admin-pool" className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-lg bg-[#dcfce7] text-[#16a34a] shrink-0">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                          <line x1="16" y1="2" x2="16" y2="6" />
                          <line x1="8" y1="2" x2="8" y2="6" />
                          <line x1="3" y1="10" x2="21" y2="10" />
                        </svg>
                      </span>
                      <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                        FY 2025-26 Admin pool
                      </span>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#fed7aa] text-[#9a3412] text-micro font-bold whitespace-nowrap ml-2">
                      Action Required
                    </span>
                  </Link>

                  {/* 3. Pending invites */}
                  <Link href="/admin/invites" className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#dbeafe] text-[#2563eb] shrink-0">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="2" y="4" width="20" height="16" rx="2" />
                          <path d="m2 7 10 6 10-6" />
                        </svg>
                      </span>
                      <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                        9 pending invites
                      </span>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#dbeafe] text-[#1d4ed8] text-micro font-bold whitespace-nowrap ml-2">
                      Pending
                    </span>
                  </Link>

                  {/* 4. Suspended account */}
                  <Link href="/admin/users" className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg hover:bg-emerald-50/50 transition-colors no-underline group">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#ffe4e6] text-[#e11d48] shrink-0">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                      </span>
                      <span className="block truncate min-w-0 text-micro sm:text-xs font-semibold text-[#1e2922] group-hover:text-emerald-800">
                        1 suspended account
                      </span>
                    </div>
                    <span className="shrink-0 px-2 py-0.5 rounded-full bg-[#ffe4e6] text-[#be123c] text-micro font-bold whitespace-nowrap ml-2">
                      Review
                    </span>
                  </Link>
                </div>
              </div>
            </div>

            {/* 4 Metric / KPI Cards (Span 7 on xl) */}
            <div className="lg:col-span-6 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              {/* KPI 1: Awaiting Dispatch */}
              <Link
                href="/admin/orders"
                className="rounded-[18px] bg-gradient-to-b from-[#eefaf3] via-[#e2f7eb] to-[#c8f5d8] border border-white/85 p-2 sm:p-2.5 shadow-[0_4px_16px_rgba(0,0,0,0.03)] flex flex-col justify-between items-center text-center relative overflow-hidden min-h-[125px] max-h-[148px] before:absolute before:inset-x-0 before:top-0 before:h-8 before:bg-gradient-to-b before:from-white/40 before:to-transparent before:rounded-t-[18px] before:pointer-events-none hover:shadow-xl hover:-translate-y-1 hover:scale-[1.01] transition-all duration-200 ease-out no-underline group"
              >
                <div className="w-full flex items-center justify-between">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-white/80 text-[#16a34a] shadow-xs">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </span>
                  <span className="text-[#16a34a] text-[11px] font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">→</span>
                </div>
                <div className="my-0.5">
                  <span className="block text-xl sm:text-2xl font-black text-[#143d22] leading-none">0</span>
                  <span className="block text-[10.5px] font-bold text-[#2a5037] mt-0.5 tracking-tight">Awaiting Dispatch</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/85 text-[#16a34a] text-[9.5px] font-bold shadow-2xs relative z-10">↑ 0%</span>
                <div className="absolute bottom-0 left-0 w-7 h-6 pointer-events-none select-none opacity-85">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/kpi1-leaves.png"
                    alt=""
                    className="w-full h-full object-contain object-bottom-left"
                  />
                </div>
              </Link>

              {/* KPI 2: In Transit */}
              <Link
                href="/admin/orders"
                className="rounded-[18px] bg-gradient-to-b from-[#f0f8ff] via-[#e4f2ff] to-[#cae8ff] border border-white/85 p-2 sm:p-2.5 shadow-[0_4px_16px_rgba(0,0,0,0.03)] flex flex-col justify-between items-center text-center relative overflow-hidden min-h-[125px] max-h-[148px] before:absolute before:inset-x-0 before:top-0 before:h-8 before:bg-gradient-to-b before:from-white/40 before:to-transparent before:rounded-t-[18px] before:pointer-events-none hover:shadow-xl hover:-translate-y-1 hover:scale-[1.01] transition-all duration-200 ease-out no-underline group"
              >
                <div className="w-full flex items-center justify-between">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-white/80 text-[#0284c7] shadow-xs">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="1" y="3" width="15" height="13" rx="2" />
                      <polygon points="16 8 20 8 23 11 23 16 16 16 8" />
                      <circle cx="5.5" cy="18.5" r="2.5" />
                      <circle cx="18.5" cy="18.5" r="2.5" />
                    </svg>
                  </span>
                  <span className="text-[#0284c7] text-[11px] font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">→</span>
                </div>
                <div className="my-0.5">
                  <span className="block text-xl sm:text-2xl font-black text-[#153e66] leading-none">0</span>
                  <span className="block text-[10.5px] font-bold text-[#204972] mt-0.5 tracking-tight">In Transit</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/85 text-[#0284c7] text-[9.5px] font-bold shadow-2xs relative z-10">↑ 0%</span>
                <div className="absolute bottom-0 left-0 right-0 h-3.5 pointer-events-none select-none opacity-80">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/kpi2-road.png"
                    alt=""
                    className="w-full h-full object-cover object-bottom"
                  />
                </div>
              </Link>

              {/* KPI 3: Active Clients */}
              <Link
                href="/admin/users"
                className="rounded-[18px] bg-gradient-to-b from-[#f8f2ff] via-[#f1e4ff] to-[#e4ceff] border border-white/85 p-2 sm:p-2.5 shadow-[0_4px_16px_rgba(0,0,0,0.03)] flex flex-col justify-between items-center text-center relative overflow-hidden min-h-[125px] max-h-[148px] before:absolute before:inset-x-0 before:top-0 before:h-8 before:bg-gradient-to-b before:from-white/40 before:to-transparent before:rounded-t-[18px] before:pointer-events-none hover:shadow-xl hover:-translate-y-1 hover:scale-[1.01] transition-all duration-200 ease-out no-underline group"
              >
                <div className="w-full flex items-center justify-between">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-white/80 text-[#9333ea] shadow-xs">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                      <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                    </svg>
                  </span>
                  <span className="text-[#9333ea] text-[11px] font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">→</span>
                </div>
                <div className="my-0.5">
                  <span className="block text-xl sm:text-2xl font-black text-[#491f73] leading-none">9</span>
                  <span className="block text-[10.5px] font-bold text-[#5c2a8f] mt-0.5 tracking-tight">Active Clients</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/85 text-[#9333ea] text-[9.5px] font-bold shadow-2xs relative z-10">↑ 12%</span>
                <div className="absolute bottom-0 left-0 right-0 h-3.5 pointer-events-none select-none opacity-75">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/kpi3-people.png"
                    alt=""
                    className="w-full h-full object-cover object-bottom"
                  />
                </div>
              </Link>

              {/* KPI 4: Products */}
              <Link
                href="/admin/products"
                className="rounded-[18px] bg-gradient-to-b from-[#fff8eb] via-[#ffeed4] to-[#feddb8] border border-white/85 p-2 sm:p-2.5 shadow-[0_4px_16px_rgba(0,0,0,0.03)] flex flex-col justify-between items-center text-center relative overflow-hidden min-h-[125px] max-h-[148px] before:absolute before:inset-x-0 before:top-0 before:h-8 before:bg-gradient-to-b before:from-white/40 before:to-transparent before:rounded-t-[18px] before:pointer-events-none hover:shadow-xl hover:-translate-y-1 hover:scale-[1.01] transition-all duration-200 ease-out no-underline group"
              >
                <div className="w-full flex items-center justify-between">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-white/80 text-[#d97706] shadow-xs">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                      <path d="m3.3 7 8.7 5 8.7-5" />
                      <path d="M12 22V12" />
                    </svg>
                  </span>
                  <span className="text-[#d97706] text-[11px] font-bold opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all">→</span>
                </div>
                <div className="my-0.5">
                  <span className="block text-xl sm:text-2xl font-black text-[#783d09] leading-none">10</span>
                  <span className="block text-[10.5px] font-bold text-[#924d10] mt-0.5 tracking-tight">Products</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/85 text-[#d97706] text-[9.5px] font-bold shadow-2xs relative z-10">↑ 8%</span>
                <div className="absolute bottom-0 right-0 w-7 h-8 pointer-events-none select-none opacity-85">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/kpi4-wheat.png"
                    alt=""
                    className="w-full h-full object-contain object-bottom-right"
                  />
                </div>
              </Link>
            </div>
          </div>

          {/* ── ROW 2: "Configuration Health" Card + "Quick Actions" Card ── */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Configuration Health Card (Span 7 cols) */}
            <div className="lg:col-span-7 rounded-[26px] bg-white/80 backdrop-blur-xl border border-white/90 p-5 shadow-[0_8px_30px_rgba(0,0,0,0.04)] flex flex-col justify-between relative overflow-hidden min-h-[245px]">
              <div className="flex items-center justify-between pb-3 border-b border-emerald-950/5">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-[#dcfce7] text-[#16a34a]">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </span>
                  <span className="font-bold text-sm text-[#064B2E] border-b-2 border-[#16A34A] pb-0.5">Configuration Health</span>
                </div>
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#dcfce7] text-[#15803d] text-xs font-bold">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  All Systems Running Smoothly
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center pt-3 relative z-10">
                {/* Circular 100% Progress Gauge */}
                <div className="sm:col-span-5 flex flex-col items-center justify-center">
                  <div className="relative w-28 h-28 flex items-center justify-center">
                    <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                      <circle cx="50" cy="50" r="40" fill="none" stroke="#e5f5eb" strokeWidth="8" />
                      <circle
                        cx="50"
                        cy="50"
                        r="40"
                        fill="none"
                        stroke="#22c55e"
                        strokeWidth="8"
                        strokeDasharray={2 * Math.PI * 40}
                        strokeDashoffset={0}
                        strokeLinecap="round"
                        className="drop-shadow-[0_2px_12px_rgba(34,197,94,0.55)] transition-all hover:scale-105"
                      />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                        <path d="M12 21V10" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" />
                        <path d="M12 11C12 7 16 6 20 6C20 10 17 12 12 12Z" fill="#22c55e" />
                        <path d="M12 15C12 12 9 11 5 11C5 15 8 16 12 16Z" fill="#16a34a" />
                      </svg>
                      <span className="text-xl font-black text-[#143d22] leading-none mt-0.5">100%</span>
                      <span className="text-[9px] font-bold text-[#456b54] tracking-tight uppercase mt-0.5">
                        System Health
                      </span>
                    </div>
                  </div>
                </div>

                {/* Checklist */}
                <div className="sm:col-span-7 flex flex-col gap-2">
                  {[
                    "Database Connected",
                    "Payment Gateway Ready",
                    "Notifications Active",
                    "Backup Completed",
                  ].map((item) => (
                    <div key={item} className="flex items-center gap-2">
                      <span className="inline-flex items-center justify-center w-4.5 h-4.5 rounded-full bg-[#16a34a] text-white shrink-0 shadow-xs">
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      </span>
                      <span className="text-xs font-semibold text-[#1e2e24]">{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Exact Green Landscape Horizon with Small Tractor (Seamless Integration) */}
              <div className="absolute bottom-0 right-0 w-48 sm:w-56 h-20 pointer-events-none select-none opacity-95">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/config-tractor-hill-exact.png"
                  alt=""
                  className="w-full h-full object-contain object-bottom-right"
                />
              </div>
            </div>

            {/* Quick Actions Card (Span 5 cols) */}
            <div className="lg:col-span-5 rounded-[26px] bg-white/80 backdrop-blur-xl border border-white/90 overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.04)] flex flex-col justify-between relative min-h-[245px]">
              {/* Glossy Dark Emerald Header Banner with Natural Tea Leaves */}
              <div className="relative w-full h-11 overflow-hidden select-none">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/quick-actions-header-exact.png"
                  alt="Quick Actions"
                  className="w-full h-full object-cover object-left"
                />
              </div>

              <div className="p-4 sm:p-5 flex-1 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 items-stretch">
                {/* Action 1: Add Product */}
                <Link
                  href="/admin/products"
                  className="rounded-2xl bg-gradient-to-b from-[#eefaf3] to-[#cbf2de] border border-white/90 shadow-2xs p-2.5 flex flex-col items-center justify-center text-center hover:scale-105 hover:-translate-y-1 hover:shadow-lg active:scale-95 transition-all duration-200 no-underline group cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-white/85 shadow-xs flex items-center justify-center text-[#16a34a] group-hover:scale-110 transition-transform">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                      <path d="m3.3 7 8.7 5 8.7-5" />
                      <path d="M12 22V12" />
                    </svg>
                  </div>
                  <span className="text-[11px] font-bold text-[#143d22] mt-1.5 leading-tight">Add<br />Product</span>
                </Link>

                {/* Action 2: Manage Orders */}
                <Link
                  href="/admin/orders"
                  className="rounded-2xl bg-gradient-to-b from-[#eef6ff] to-[#cae3ff] border border-white/90 shadow-2xs p-2.5 flex flex-col items-center justify-center text-center hover:scale-105 hover:-translate-y-1 hover:shadow-lg active:scale-95 transition-all duration-200 no-underline group cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-white/85 shadow-xs flex items-center justify-center text-[#0284c7] group-hover:scale-110 transition-transform">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="9" cy="21" r="1" />
                      <circle cx="20" cy="21" r="1" />
                      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                    </svg>
                  </div>
                  <span className="text-[11px] font-bold text-[#153e66] mt-1.5 leading-tight">Manage<br />Orders</span>
                </Link>

                {/* Action 3: View Reports */}
                <Link
                  href="/admin/reports"
                  className="rounded-2xl bg-gradient-to-b from-[#f6f0ff] to-[#e2cdfc] border border-white/90 shadow-2xs p-2.5 flex flex-col items-center justify-center text-center hover:scale-105 hover:-translate-y-1 hover:shadow-lg active:scale-95 transition-all duration-200 no-underline group cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-white/85 shadow-xs flex items-center justify-center text-[#9333ea] group-hover:scale-110 transition-transform">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="20" x2="18" y2="10" />
                      <line x1="12" y1="20" x2="12" y2="4" />
                      <line x1="6" y1="20" x2="6" y2="14" />
                    </svg>
                  </div>
                  <span className="text-[11px] font-bold text-[#491f73] mt-1.5 leading-tight">View<br />Reports</span>
                </Link>

                {/* Action 4: Admin Settings */}
                <Link
                  href="/admin/commission"
                  className="rounded-2xl bg-gradient-to-b from-[#fff6eb] to-[#fedbbd] border border-white/90 shadow-2xs p-2.5 flex flex-col items-center justify-center text-center hover:scale-105 hover:-translate-y-1 hover:shadow-lg active:scale-95 transition-all duration-200 no-underline group cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-white/85 shadow-xs flex items-center justify-center text-[#d97706] group-hover:scale-110 transition-transform">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </div>
                  <span className="text-[11px] font-bold text-[#783d09] mt-1.5 leading-tight">Admin<br />Settings</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
    </main>
    </div>
    </WorkspaceProvider>
  );
}
