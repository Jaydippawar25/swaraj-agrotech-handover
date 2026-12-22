"use client";

import React from "react";

/**
 * Bright, sunlit hero banner designed as an exact visual twin of the public
 * Swaraj Agrotech homepage hero (white left glow fading into sunlit sky & green
 * farmland photo on the right, floating frosted-glass icon bubbles, dark navy
 * heading + green accent word + curved golden underline, and solid emerald pill CTAs).
 */
export function AdminHeroBanner({
  eyebrow,
  title,
  accentWord,
  description,
  actions,
  showLogoMark = false,
  showBubbles = true,
  bgImage = "/hero-bg.jpg",
  bgPosition = "object-center",
  bgFrameClass = "w-[64%] sm:w-[54%] md:w-[48%] lg:w-[44%]",
}: {
  eyebrow?: string;
  title: React.ReactNode;
  accentWord?: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  showLogoMark?: boolean;
  showBubbles?: boolean;
  bgImage?: string;
  bgPosition?: string;
  bgFrameClass?: string;
}) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-emerald-200/80 dark:border-border bg-surface shadow-[0_14px_38px_-14px_rgba(18,104,44,0.18)] dark:shadow-[0_18px_42px_-16px_rgba(0,0,0,0.55)] min-h-[208px] flex items-center print:hidden">
      {/* Right-anchored photo frame keeps natural landscape aspect ratio (no extreme zoom/cropping) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 right-0 overflow-hidden ${bgFrameClass}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={bgImage}
          alt=""
          className={`h-full w-full object-cover ${bgPosition} contrast-[1.03] saturate-[1.08] dark:brightness-[0.82]`}
        />
        {/* Seamless feather along the left edge matching light or dark surface */}
        <div className="sw-admin-hero-fade absolute inset-0" />
      </div>

      {/* Subtle glow behind left text/logo matching light or dark surface */}
      <div
        aria-hidden="true"
        className="sw-admin-hero-glow pointer-events-none absolute inset-0"
      />

      {/* Floating frosted-glass agri-tech icon circles — positioned safely left of actions */}
      {showBubbles && (
        <div
          className={`pointer-events-none hidden lg:block absolute inset-y-0 ${
            actions ? "right-[18%] w-[28%]" : "right-0 w-[40%]"
          }`}
          aria-hidden="true"
        >
          <div className="animate-float-slow absolute left-[6%] top-[20%] flex h-10 w-10 items-center justify-center rounded-full border border-white/80 bg-emerald-600/55 backdrop-blur-md shadow-md">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#d9f99d" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M7 20h10" />
              <path d="M10 20c5.5-2.5.8-6.4 3-10" />
              <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z" />
              <path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z" />
            </svg>
          </div>

          <div className="animate-float-slow absolute right-[12%] bottom-[16%] flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-lime-600/45 backdrop-blur-md shadow-md">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z" />
            </svg>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="relative z-10 w-full px-6 py-6 sm:px-8 sm:py-7 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-4 sm:gap-5 min-w-0 max-w-2xl">
          {showLogoMark && (
            <div className="hidden sm:flex h-20 w-28 shrink-0 items-center justify-center rounded-2xl bg-white p-2 shadow-lg shadow-emerald-950/10 border border-emerald-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.jpg"
                alt="Swaraj Agrotech"
                className="h-full w-full object-contain"
              />
            </div>
          )}

          <div className="min-w-0">
            {eyebrow && (
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 dark:border-emerald-500/30 bg-surface/95 px-3.5 py-1 text-xs font-bold text-[#146c2e] dark:text-emerald-400 shadow-2xs mb-2.5">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="#16a34a" stroke="#16a34a" strokeWidth="1.5">
                  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" fill="none" stroke="#ffffff" />
                </svg>
                <span>{eyebrow}</span>
              </div>
            )}

            <h1 className="m-0 text-2xl sm:text-[34px] font-extrabold tracking-tight text-text leading-[1.14]">
              {title}
              {accentWord && (
                <>
                  {" "}
                  <span className="relative inline-block text-[#146c2e] dark:text-emerald-400">
                    {accentWord}
                    <svg
                      viewBox="0 0 190 16"
                      fill="none"
                      aria-hidden="true"
                      className="absolute -bottom-1.5 left-0 w-full h-3"
                      preserveAspectRatio="none"
                    >
                      <path
                        d="M3 12 C 55 3, 135 3, 187 10"
                        stroke="#f59e0b"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </>
              )}
            </h1>

            {description && (
              <p className="m-0 mt-2.5 text-sm text-text-secondary font-medium max-w-lg leading-relaxed">
                {description}
              </p>
            )}
          </div>
        </div>

        {actions && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {actions}
          </div>
        )}
      </div>
    </section>
  );
}
