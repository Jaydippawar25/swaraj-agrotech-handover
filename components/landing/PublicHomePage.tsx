"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  BarChart3,
  CheckCircle2,
  Cpu,
  Droplets,
  Handshake,
  Headphones,
  HeartHandshake,
  Leaf,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Recycle,
  ShieldCheck,
  Sprout,
  Star,
  Tractor,
  TrendingUp,
  Users,
} from "./icons";
import { LANDING_PRODUCTS, SERVICES_DATA, SITE_SETTINGS, TESTIMONIALS } from "./data";
import { ServiceIcon } from "./ServiceIcon";
import { BlogVideoCards } from "./BlogVideoCards";
import type { BlogPostItem } from "@/lib/content/blogs-videos";

const HOME_SERVICE_NAMES = [
  "Agricultural Advisory",
  "Crop Scanner",
  "Crop Management",
  "Product Guidance",
];

export function PublicHomePage() {
  const featuredProducts = LANDING_PRODUCTS.filter((p) => p.isActive && p.isFeatured);
  const settings = SITE_SETTINGS;

  const [productsVisible, setProductsVisible] = useState(false);
  const productsSectionRef = useRef<HTMLElement | null>(null);
  const [blogPosts, setBlogPosts] = useState<BlogPostItem[]>([]);
  const homeServices = SERVICES_DATA.filter((s) => HOME_SERVICE_NAMES.includes(s.name));

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/blogs", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { posts?: BlogPostItem[] };
        if (!cancelled && Array.isArray(body.posts)) {
          setBlogPosts(body.posts);
        }
      } catch {
        // Ignore if unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const el = productsSectionRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setProductsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="bg-white">
      {/* 2. Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[#eff9f1] via-white to-[#dff1da] lg:bg-none lg:bg-emerald-950">
        {/* Desktop Full-Bleed Background Photo */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/hero-bg.jpg"
          alt="Indian farmer looking toward modern agricultural spraying drone in sunlit green field"
          className="hidden lg:block absolute inset-0 h-full w-full object-cover object-right contrast-[1.04] saturate-[1.08]"
        />

        {/* Desktop Narrow soft white glow behind left text/logo */}
        <div
          className="pointer-events-none hidden lg:block absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 52% 92% at 16% 42%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.82) 42%, rgba(255,255,255,0.22) 66%, rgba(255,255,255,0) 82%)",
          }}
        />

        {/* Floating Agri-Tech Nodes on Right */}
        <div className="pointer-events-none hidden lg:block absolute inset-y-0 right-0 w-[56%]">
          <div className="animate-float-slow absolute left-[3%] top-[30%] flex h-13 w-13 items-center justify-center rounded-full border border-white/75 bg-emerald-700/45 backdrop-blur-md shadow-lg">
            <Sprout className="h-6 w-6 text-lime-200" />
          </div>

          <div className="animate-float-slow absolute left-[52%] top-[34%] flex h-14 w-14 items-center justify-center rounded-full border border-white/75 bg-white/25 backdrop-blur-md shadow-lg">
            <BarChart3 className="h-6 w-6 text-white" />
          </div>

          <div className="animate-float-slow absolute right-[13%] top-[49%] flex h-13 w-13 items-center justify-center rounded-full border border-white/75 bg-white/25 backdrop-blur-md shadow-lg">
            <Droplets className="h-6 w-6 text-white" />
          </div>

          <div className="animate-float-slow absolute left-[58%] bottom-[26%] flex h-13 w-13 items-center justify-center rounded-full border border-white/75 bg-emerald-800/45 backdrop-blur-md shadow-lg">
            <Tractor className="h-6 w-6 text-white" />
          </div>
        </div>

        {/* Main Hero Content */}
        <div className="relative z-10 mx-auto max-w-7xl px-4 pt-24 pb-12 sm:px-6 lg:px-8 lg:pt-32 lg:pb-24">
          <div className="max-w-xl space-y-4 sm:space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200/90 bg-white/95 px-4 py-1.5 text-xs font-bold text-[#146c2e] shadow-xs">
              <Leaf className="h-3.5 w-3.5 fill-emerald-600 text-emerald-600" />
              <span>Innovative Agri Solutions</span>
            </div>

            <h1 className="text-[2.1rem] font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.35rem] leading-[1.12]">
              Smart Agriculture
              <span className="block mt-1">
                for a{" "}
                <span className="relative inline-block text-[#146c2e]">
                  Greener
                  <svg
                    viewBox="0 0 210 18"
                    fill="none"
                    className="absolute -bottom-2 left-0 w-full h-3.5"
                    preserveAspectRatio="none"
                  >
                    <path
                      d="M3 13 C 55 3, 145 3, 207 11"
                      stroke="#f59e0b"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>{" "}
                Tomorrow
              </span>
            </h1>

            <p className="max-w-lg text-sm sm:text-base leading-relaxed text-slate-700 font-medium">
              Swaraj Agrotech empowers farmers with modern technology, expert guidance and
              sustainable solutions for higher productivity.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-1 sm:pt-2">
              <Link
                href="/services"
                className="inline-flex items-center gap-2.5 rounded-full bg-[#12682c] px-6 py-3.5 text-sm font-bold text-white shadow-lg shadow-emerald-950/25 hover:bg-[#0d5021] hover:-translate-y-0.5 transition-all"
              >
                Explore Our Solutions
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {/* Mobile Hero Photo */}
          <div className="lg:hidden mt-7 rounded-3xl overflow-hidden border-2 border-white shadow-xl bg-emerald-900">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/hero-bg.jpg"
              alt="Indian farmer and agricultural spraying drone in sunlit green field"
              className="h-60 sm:h-72 w-full object-cover object-[74%_24%] contrast-[1.04] saturate-[1.08]"
            />
          </div>

          {/* Bottom Dual Floating Cards */}
          <div className="mt-6 lg:mt-16 grid gap-4 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-7 rounded-2xl bg-white shadow-xl shadow-emerald-950/15 border border-white p-3 sm:px-4 sm:py-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-0 sm:divide-x divide-emerald-100">
              {[
                {
                  icon: Sprout,
                  title: "Smart Farming",
                  sub: "Modern tools for smarter farming",
                },
                {
                  icon: Headphones,
                  title: "Expert Advisory",
                  sub: "Get expert advice anytime, anywhere",
                },
                {
                  icon: TrendingUp,
                  title: "Higher Productivity",
                  sub: "Grow more with less effort",
                },
                {
                  icon: Recycle,
                  title: "Sustainable Growth",
                  sub: "For a greener and healthier planet",
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl sm:rounded-none bg-emerald-50/45 sm:bg-transparent p-3 sm:p-0 sm:px-3.5 text-center flex flex-col items-center"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-[#146c2e]">
                    <item.icon className="h-5 w-5" />
                  </div>
                  <div className="mt-2 text-xs font-extrabold text-slate-900">{item.title}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-500">{item.sub}</div>
                </div>
              ))}
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-[#0a381b]/88 shadow-xl shadow-emerald-950/25 border border-emerald-300/35 px-4 py-4 sm:py-5 text-white grid grid-cols-3 divide-x divide-white/15">
              {[
                { icon: Users, value: "15K+", label: "Happy Farmers" },
                { icon: Sprout, value: "50+", label: "Crops Supported" },
                { icon: ShieldCheck, value: "100%", label: "Trusted Platform" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="px-2 text-center flex flex-col items-center justify-center"
                >
                  <stat.icon className="h-5 w-5 text-emerald-300 mb-1" />
                  <div className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                    {stat.value}
                  </div>
                  <div className="text-[11px] text-emerald-100/85 font-medium">{stat.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Smooth Curved White Wave Divider at bottom of Hero */}
        <div className="relative z-10 -mb-px w-full overflow-hidden leading-none">
          <svg
            viewBox="0 0 1440 70"
            fill="none"
            preserveAspectRatio="none"
            className="w-full h-10 sm:h-14"
          >
            <path d="M0,18 C340,72 1080,68 1440,12 L1440,70 L0,70 Z" fill="#ffffff" />
          </svg>
        </div>
      </section>

      {/* Why Choose Swaraj Agro? Section */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[#eff8fd] via-[#f6fbf6] to-[#ddf0d7] pt-14 pb-20 sm:pt-16 sm:pb-24">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-emerald-200/45 via-emerald-100/20 to-transparent blur-xl" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            {/* Left Column */}
            <div className="lg:col-span-4 space-y-4">
              <div className="flex items-center gap-2.5 max-w-xs">
                <span className="h-px w-6 bg-emerald-600/60 shrink-0" />
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/80 bg-white/85 px-3 py-1 shadow-2xs">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 text-[#15803d]">
                    <Leaf className="h-3 w-3 fill-current" />
                  </span>
                  <span className="text-xs font-bold text-slate-800 whitespace-nowrap">
                    Why Choose Swaraj Agro?
                  </span>
                </div>
                <span className="h-px flex-1 bg-emerald-600/60" />
              </div>

              <h2 className="text-3xl sm:text-[2.15rem] font-extrabold tracking-tight text-slate-900 leading-[1.15]">
                Because Your Growth
                <span className="block mt-1">
                  is{" "}
                  <span className="relative inline-block text-[#2b8a2e]">
                    Our Mission
                    <svg
                      viewBox="0 0 210 14"
                      fill="none"
                      className="absolute -bottom-1.5 left-0 w-full h-2.5"
                      preserveAspectRatio="none"
                    >
                      <path
                        d="M2 10 C 65 2, 145 3, 208 8"
                        stroke="#22a538"
                        strokeWidth="4.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </span>
              </h2>

              <p className="text-sm leading-relaxed text-slate-700 max-w-sm">
                We are committed to providing innovative agri-tech solutions for a greener and
                healthier future.
              </p>

              <div className="pt-1">
                <Link
                  href="/about"
                  className="inline-flex items-center gap-2.5 rounded-full bg-[#0d621f] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-950/20 hover:bg-[#094a17] hover:-translate-y-0.5 transition-all"
                >
                  Learn More
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            {/* Center Column: 4 Vertical Feature Cards */}
            <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              {[
                {
                  icon: Tractor,
                  title: "Smart\nFarming",
                  sub: "Modern farming made easy",
                },
                {
                  icon: Sprout,
                  title: "Higher\nProductivity",
                  sub: "Grow more, worry less",
                },
                {
                  icon: ShieldCheck,
                  title: "Eco-Friendly\nSolutions",
                  sub: "For a sustainable tomorrow",
                },
                {
                  icon: Handshake,
                  title: "Farmer\nSupport",
                  sub: "Always with you",
                },
              ].map((card) => (
                <div
                  key={card.title}
                  className="group rounded-2xl bg-white/95 backdrop-blur-sm px-3 py-5 text-center shadow-[0_12px_30px_-10px_rgba(16,80,32,0.16)] border border-white flex flex-col items-center justify-between hover:-translate-y-1 transition-all"
                >
                  <div className="flex flex-col items-center">
                    <div className="flex h-13 w-13 items-center justify-center rounded-full bg-[#dcf5dc] text-[#0e6b21] group-hover:bg-[#0e6b21] group-hover:text-white transition-colors">
                      <card.icon className="h-6 w-6" />
                    </div>
                    <h3 className="mt-3.5 whitespace-pre-line text-[13px] font-extrabold text-slate-900 leading-tight">
                      {card.title}
                    </h3>
                    <p className="mt-1.5 text-[11px] leading-snug text-slate-500">{card.sub}</p>
                  </div>
                  <span className="mt-4 h-[2.5px] w-10 rounded-full bg-gradient-to-r from-emerald-300 via-emerald-600 to-emerald-300" />
                </div>
              ))}
            </div>

            {/* Right Column: Organic Curved Tractor-in-Field Visual */}
            <div className="lg:col-span-3 relative flex justify-center lg:justify-end">
              <div className="relative w-full max-w-[300px] sm:max-w-[330px]">
                <div className="absolute -inset-2 rounded-tl-[5.5rem] rounded-br-[5.5rem] rounded-tr-[2.25rem] rounded-bl-[2.25rem] bg-gradient-to-br from-[#16a34a] via-[#15803d] to-[#84cc16] rotate-[-2deg] opacity-90 shadow-lg" />

                <div className="relative h-56 sm:h-60 w-full overflow-hidden rounded-tl-[5.25rem] rounded-br-[5.25rem] rounded-tr-[2rem] rounded-bl-[2rem] border-[3px] border-white shadow-2xl bg-emerald-900">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/tractor-field.jpg"
                    alt="Modern green tractor working in sunlit crop rows"
                    className="h-full w-full object-cover object-center"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Layered Sweeping Green Waves */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-0 leading-none">
          <svg
            viewBox="0 0 1440 90"
            fill="none"
            preserveAspectRatio="none"
            className="w-full h-14 sm:h-20"
          >
            <path
              d="M0,45 C260,5 520,62 840,74 C1120,84 1300,45 1440,18 L1440,90 L0,90 Z"
              fill="#65b726"
              fillOpacity="0.65"
            />
            <path
              d="M0,22 C280,12 520,86 920,84 C1190,82 1340,56 1440,34 L1440,90 L0,90 Z"
              fill="#0c5e21"
            />
          </svg>
        </div>
      </section>

      {/* 3. Our Services */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[#f6fbf6] via-white to-[#e6f5e3] pt-16 pb-24">
        <div className="pointer-events-none hidden lg:block absolute right-0 top-0 h-[86%] w-[30%] overflow-hidden rounded-bl-[14rem] opacity-85">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/hero-bg.jpg"
            alt=""
            className="h-full w-full object-cover object-[96%_18%] scale-125"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#f8fcf7] via-[#f8fcf7]/35 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-b from-white/30 via-transparent to-[#e6f5e3]" />
        </div>

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="relative flex flex-col items-center text-center mb-12">
            <Link
              href="/services"
              className="md:absolute md:right-0 md:top-6 order-last md:order-none mt-4 md:mt-0 inline-flex items-center gap-2 rounded-full bg-[#0d4a1e] px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-emerald-950/20 hover:bg-[#093615] transition-all"
            >
              <span>View All 6 Services</span>
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-white/50">
                <ArrowRight className="h-3 w-3" />
              </span>
            </Link>

            <div className="flex items-center gap-3 w-full max-w-sm justify-center">
              <span className="h-px flex-1 bg-emerald-600/35" />
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e2f5dc] border border-emerald-200 px-4 py-1 text-xs font-bold text-[#14532d] shadow-2xs">
                <Sprout className="h-3.5 w-3.5 text-[#15803d]" />
                Our Services
              </span>
              <span className="h-px flex-1 bg-emerald-600/35" />
            </div>

            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[#124e23] sm:text-4xl lg:text-[2.6rem] leading-[1.15]">
              Complete Field-to-Harvest
              <span className="block relative text-[#3a9d35]">
                Agronomy Support
                <svg
                  viewBox="0 0 320 14"
                  fill="none"
                  className="mx-auto mt-0.5 w-64 sm:w-80 h-2.5"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M4 10 C 90 2, 230 2, 316 8"
                    stroke="#48a836"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h2>

            <p className="mt-2.5 max-w-xl text-sm text-slate-700 font-medium">
              Combining experienced agricultural scientists with digital diagnostics
              <span className="hidden sm:inline">
                <br />
              </span>{" "}
              so every acre performs at its best.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {homeServices.map((service) => {
              const cardImages: Record<string, string> = {
                "Agricultural Advisory":
                  "https://images.unsplash.com/photo-1592982537447-7440770cbfc9?auto=format&fit=crop&w=700&q=85",
                "Crop Scanner":
                  "https://images.unsplash.com/photo-1464226184884-fa280b87c399?auto=format&fit=crop&w=700&q=85",
                "Crop Management": "/tractor-field.jpg",
                "Product Guidance":
                  "https://images.unsplash.com/photo-1574943320219-553eb213f72d?auto=format&fit=crop&w=700&q=85",
              };
              const imgSrc = cardImages[service.name] || "/tractor-field.jpg";

              return (
                <div
                  key={service.id}
                  className="group relative rounded-3xl bg-white shadow-[0_16px_38px_-14px_rgba(12,74,28,0.2)] border border-emerald-100/90 overflow-hidden flex flex-col justify-between hover:-translate-y-1.5 transition-all duration-200"
                >
                  <div>
                    <div className="relative h-36 w-full overflow-hidden bg-emerald-100">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imgSrc}
                        alt={service.name}
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      {service.name === "Product Guidance" && (
                        <>
                          <div className="absolute left-5 top-5 flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/20 backdrop-blur-xs text-white">
                            <Droplets className="h-4 w-4" />
                          </div>
                          <div className="absolute right-5 top-5 flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-white/20 backdrop-blur-xs text-white">
                            <BarChart3 className="h-4 w-4" />
                          </div>
                        </>
                      )}
                      <svg
                        viewBox="0 0 400 40"
                        fill="none"
                        preserveAspectRatio="none"
                        className="absolute -bottom-px inset-x-0 w-full h-7"
                      >
                        <path d="M0,24 Q200,0 400,24 L400,40 L0,40 Z" fill="#ffffff" />
                      </svg>
                    </div>

                    <div className="relative z-10 -mt-8 mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#125d24] text-white ring-4 ring-white shadow-md group-hover:bg-[#0d4a1e] transition-colors">
                      <ServiceIcon name={service.iconName} className="h-6 w-6" />
                    </div>

                    <div className="px-5 pt-3 pb-4 text-center">
                      <h3 className="text-[17px] font-extrabold text-slate-900">{service.name}</h3>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        {service.shortDescription}
                      </p>
                    </div>
                  </div>

                  <div className="px-5 pb-5 pt-1 text-center">
                    <Link
                      href={`/services?service=${service.slug}`}
                      className="inline-flex items-center justify-center gap-2 text-xs font-bold text-slate-800 hover:text-[#125d24] transition-colors"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#5cb837] text-white">
                        <ArrowRight className="h-3 w-3" />
                      </span>
                      <span className="text-left leading-tight">Learn More</span>
                    </Link>
                  </div>
                  <div className="h-1.5 w-full bg-gradient-to-r from-[#84cc16] via-[#15803d] to-[#84cc16]" />
                </div>
              );
            })}
          </div>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-0 leading-none">
          <svg
            viewBox="0 0 1440 90"
            fill="none"
            preserveAspectRatio="none"
            className="w-full h-14 sm:h-20"
          >
            <path
              d="M0,45 C300,10 640,78 1020,62 C1240,52 1360,24 1440,12 L1440,90 L0,90 Z"
              fill="#65b726"
              fillOpacity="0.65"
            />
            <path
              d="M0,62 C360,82 720,24 1100,48 C1270,58 1370,34 1440,20 L1440,90 L0,90 Z"
              fill="#116b24"
            />
          </svg>
        </div>
      </section>

      {/* 4. Featured Products */}
      <section
        ref={productsSectionRef}
        className="relative overflow-hidden py-20 bg-gradient-to-b from-emerald-50/70 via-white to-emerald-50/50 border-y border-emerald-100"
      >
        <div className="pointer-events-none absolute -top-24 left-1/4 h-72 w-72 rounded-full bg-emerald-200/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-1/4 h-72 w-72 rounded-full bg-lime-200/25 blur-3xl" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-emerald-200 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-700 shadow-2xs">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Featured Products
              </span>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
                Trusted Agri-Inputs from Our Catalogue
              </h2>
              <p className="mt-2 max-w-2xl text-slate-600">
                Live active formulations synced directly with the Swaraj Agrotech product
                catalogue—quality tested and ready for dispatch.
              </p>
            </div>
            <Link
              href="/products"
              className="group inline-flex items-center gap-2 rounded-full bg-[#12682c] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-950/20 hover:bg-[#0d5021] hover:-translate-y-0.5 transition-all shrink-0"
            >
              Browse Full Catalogue
              <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {featuredProducts.slice(0, 4).map((product, index) => (
              <div
                key={product.id}
                style={{ animationDelay: `${index * 110}ms` }}
                className={`group relative rounded-3xl p-[2px] bg-gradient-to-br from-emerald-400 via-green-500 to-emerald-700 shadow-[0_12px_30px_-12px_rgba(16,80,32,0.22)] hover:from-emerald-500 hover:via-lime-400 hover:to-emerald-700 hover:-translate-y-2.5 hover:shadow-[0_24px_48px_-14px_rgba(22,163,74,0.38)] transition-all duration-300 ease-out flex flex-col ${
                  productsVisible ? "animate-card-reveal" : "opacity-0"
                }`}
              >
                <div className="rounded-[22px] bg-white overflow-hidden flex-1 flex flex-col">
                  <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-lime-400 to-emerald-600 scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300 ease-out" />

                  <div className="relative h-48 overflow-hidden bg-emerald-50">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={product.image}
                      alt={product.name}
                      className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-500 ease-out"
                    />

                    <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent -translate-x-full animate-card-shine" />

                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-emerald-950/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-3.5">
                      <span className="rounded-full bg-white/90 backdrop-blur-xs px-3 py-1 text-[10px] font-bold text-emerald-900 shadow-xs translate-y-2 group-hover:translate-y-0 transition-transform duration-300">
                        Click View Details for Dosage &amp; Order
                      </span>
                    </div>

                    <span className="absolute top-3 left-3 rounded-full bg-white/95 backdrop-blur-xs px-2.5 py-1 text-[11px] font-bold text-emerald-800 shadow-xs">
                      {product.category}
                    </span>
                    <span
                      className={`absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold shadow-xs ${
                        product.availability === "In Stock"
                          ? "bg-emerald-600 text-white"
                          : product.availability === "Low Stock"
                            ? "bg-amber-500 text-white"
                            : "bg-rose-600 text-white"
                      }`}
                    >
                      {product.availability === "In Stock" && (
                        <span className="relative flex h-2 w-2">
                          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-lime-200 opacity-75" />
                          <span className="relative inline-flex rounded-full h-2 w-2 bg-lime-300" />
                        </span>
                      )}
                      {product.availability}
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between bg-white">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 line-clamp-1 group-hover:text-emerald-700 transition-colors">
                        {product.name}
                      </h3>
                      <p className="mt-1.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {product.description}
                      </p>
                      <div className="mt-3.5 flex flex-wrap gap-1.5">
                        {product.sizes.slice(0, 3).map((size) => (
                          <span
                            key={size}
                            className="rounded-lg border border-emerald-100 bg-emerald-50/80 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 group-hover:border-emerald-200 transition-colors"
                          >
                            {size}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between">
                      <div>
                        <div className="text-xl font-extrabold text-emerald-800">
                          ₹{product.price.toLocaleString("en-IN")}
                        </div>
                        <div className="text-[11px] text-slate-500 font-medium">
                          + {product.gst}% GST
                        </div>
                      </div>
                      <Link
                        href={`/products?id=${product.id}`}
                        className="group/btn inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200/80 px-4 py-2 text-xs font-bold text-emerald-800 group-hover:bg-[#12682c] group-hover:text-white group-hover:border-[#12682c] shadow-2xs transition-all duration-200"
                      >
                        View Details
                        <ArrowRight className="h-3.5 w-3.5 group-hover/btn:translate-x-0.5 transition-transform" />
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Our Pillars */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[#fcfdf9] via-[#f7faf3] to-[#e6f0de] py-20">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-emerald-200/35 via-emerald-100/15 to-transparent" />

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <div className="flex items-center justify-center gap-3 max-w-xs mx-auto">
              <span className="h-px flex-1 bg-emerald-700/30" />
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f4dd] border border-emerald-200/80 px-4 py-1 text-xs font-extrabold uppercase tracking-wider text-[#14532d]">
                <Sprout className="h-3.5 w-3.5 text-[#15803d]" />
                OUR PILLARS
              </span>
              <span className="h-px flex-1 bg-emerald-700/30" />
            </div>

            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl lg:text-[2.5rem]">
              Built on Science, Trust &amp;{" "}
              <span className="relative inline-block font-serif italic text-[#156926]">
                Farmer Prosperity
                <svg
                  viewBox="0 0 280 14"
                  fill="none"
                  className="absolute -bottom-1.5 left-0 w-full h-3"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M3 10 C 90 3, 195 3, 275 8"
                    stroke="#1e7b2e"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h2>

            <p className="mt-4 text-sm sm:text-base text-slate-600 max-w-xl mx-auto">
              Every Swaraj Agrotech solution is engineered to protect your soil while delivering
              consistent field performance.
            </p>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                title: "Quality Products",
                desc: "Lab-tested bio-fertilizers, chelated micronutrients, and botanical inputs with transparent GST billing.",
                icon: Award,
                img: "/pillar-sprout.jpg",
                imgPos: "object-[70%_55%]",
              },
              {
                title: "Trusted Services",
                desc: "Proven seasonal crop schedules and field-verified recommendations trusted by thousands of growers.",
                icon: ShieldCheck,
                img: "/tractor-field.jpg",
                imgPos: "object-[12%_65%]",
              },
              {
                title: "Technology-Based Solutions",
                desc: "AI-assisted Crop Scanner, soil health mapping, and smart drip fertigation analytics.",
                icon: Cpu,
                img: "/pillar-drone.jpg",
                imgPos: "object-[68%_45%]",
              },
              {
                title: "Farmer Support",
                desc: "Dedicated WhatsApp, phone, and dashboard support from sowing all the way to harvest.",
                icon: HeartHandshake,
                img: "/pillar-farmer.jpg",
                imgPos: "object-[75%_18%]",
              },
            ].map((item) => (
              <div
                key={item.title}
                className="group relative rounded-3xl bg-gradient-to-b from-white via-[#fcfdf9] to-[#f8faf5] shadow-[0_14px_36px_-12px_rgba(16,70,28,0.16)] border border-white overflow-hidden flex flex-col justify-between min-h-[360px] hover:-translate-y-1.5 transition-all duration-200"
              >
                <div className="relative z-10 px-6 pt-8 pb-2 text-center flex flex-col items-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#e4f5cf] text-[#136522] ring-4 ring-[#f2fae8] shadow-inner group-hover:bg-[#136522] group-hover:text-white transition-colors">
                    <item.icon className="h-7 w-7" />
                  </div>

                  <h3 className="mt-5 text-[17px] font-extrabold text-slate-900 leading-snug">
                    {item.title}
                  </h3>

                  <span className="mt-2.5 h-[2.5px] w-10 rounded-full bg-gradient-to-r from-amber-300 via-amber-500 to-amber-300" />

                  <p className="mt-3.5 text-xs sm:text-[13px] leading-relaxed text-slate-600">
                    {item.desc}
                  </p>
                </div>

                <div className="relative h-32 w-full mt-1 overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.img}
                    alt={item.title}
                    className={`h-full w-full object-cover ${item.imgPos} group-hover:scale-105 transition-transform duration-300`}
                  />
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(180deg, #f8faf5 0%, rgba(248,250,245,0.82) 22%, rgba(248,250,245,0) 58%), radial-gradient(ellipse 68% 85% at 15% 18%, #f8faf5 0%, rgba(248,250,245,0.75) 48%, rgba(248,250,245,0) 85%)",
                    }}
                  />
                  <svg
                    viewBox="0 0 400 100"
                    fill="none"
                    preserveAspectRatio="none"
                    className="absolute inset-0 h-full w-full pointer-events-none"
                  >
                    <path
                      d="M0,96 C140,86 270,56 400,24"
                      stroke="#caa34b"
                      strokeWidth="2.5"
                      strokeOpacity="0.85"
                      fill="none"
                    />
                  </svg>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. About Swaraj Agrotech Preview */}
      <section className="py-20 bg-emerald-900 text-white relative overflow-hidden">
        <div className="pointer-events-none absolute right-0 top-0 h-full w-1/2 bg-gradient-to-l from-emerald-800/40 to-transparent" />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="https://images.unsplash.com/photo-1574943320219-553eb213f72d?auto=format&fit=crop&w=1000&q=85"
                alt="Green Sunrise over Farmland"
                className="rounded-3xl h-[340px] w-full object-cover border border-emerald-700/60 shadow-2xl"
              />
              <div className="mt-4 grid grid-cols-3 gap-3">
                {[
                  { label: "Residue-Free Focus", val: "Eco-Safe" },
                  { label: "Regional Hubs", val: "12+ Districts" },
                  { label: "FPO Network", val: "120+ Partners" },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl bg-emerald-800/80 border border-emerald-700/60 p-3 text-center"
                  >
                    <div className="text-sm font-bold text-emerald-300">{stat.val}</div>
                    <div className="text-[11px] text-emerald-100/80">{stat.label}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-5">
              <span className="inline-block rounded-full bg-emerald-800 border border-emerald-700 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300">
                About Swaraj Agrotech
              </span>
              <h2 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                Growing Green, Growing Together with Every Farmer
              </h2>
              <p className="text-emerald-100/90 leading-relaxed">
                Founded with a mission to make modern agronomy and sustainable bio-inputs accessible
                to every farm household, Swaraj Agrotech bridges laboratory innovation with
                real-world field conditions.
              </p>
              <ul className="space-y-2.5 text-sm text-emerald-100 list-none p-0 m-0">
                {[
                  "Soil-first nutrition programs that reduce long-term chemical fatigue",
                  "Digital customer & dealer portal for transparent order tracking",
                  "Continuous farmer education, field demos, and crop diagnostics",
                ].map((pt) => (
                  <li key={pt} className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
              <div className="pt-3 flex flex-wrap gap-3">
                <Link
                  href="/about"
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-bold text-emerald-900 hover:bg-emerald-50 transition-colors"
                >
                  Read Our Story
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/contact"
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
                >
                  <Users className="h-4 w-4" />
                  Join as Farmer Member
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Swaraj Agro Blogs & YouTube Videos */}
      <section className="py-20 bg-gradient-to-b from-emerald-50/60 via-white to-white border-t border-emerald-100">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-12">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-700">
                Swaraj Agro Media &amp; Insights
              </span>
              <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
                Agro Blogs &amp; YouTube Videos
              </h2>
              <p className="mt-2 max-w-2xl text-slate-600">
                Watch practical field demonstrations and read agronomy guides uploaded by the
                Swaraj Agrotech team.
              </p>
            </div>
            <Link
              href="/blogs"
              className="group inline-flex items-center gap-2 rounded-full bg-[#12682c] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-emerald-950/20 hover:bg-[#0d5021] hover:-translate-y-0.5 transition-all shrink-0"
            >
              View All Blogs &amp; Videos
              <ArrowRight className="h-4 w-4 group-hover:translate-x-1 transition-transform" />
            </Link>
          </div>

          {blogPosts.length === 0 ? (
            <div className="rounded-3xl border border-emerald-100 bg-emerald-50/30 p-10 text-center">
              <p className="text-sm font-semibold text-slate-700 m-0">
                New Swaraj Agro farming articles and YouTube videos will appear here once published.
              </p>
              <Link
                href="/blogs"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-bold text-[#12682c] hover:underline"
              >
                Explore Blogs &amp; Videos Page
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : (
            <BlogVideoCards posts={blogPosts.slice(0, 6)} columns={3} />
          )}
        </div>
      </section>

      {/* 8. Customer Testimonials */}
      <section className="py-20 bg-white">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="inline-block rounded-full bg-emerald-50 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-700">
              Customer Testimonials
            </span>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Voices from the Field
            </h2>
            <p className="mt-2 text-slate-600">
              Real experiences from progressive farmers and FPO clusters using Swaraj Agrotech.
            </p>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {TESTIMONIALS.map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-emerald-100 bg-emerald-50/30 p-7 flex flex-col justify-between hover:shadow-lg transition-shadow"
              >
                <div>
                  <div className="flex items-center gap-1 text-amber-500">
                    {Array.from({ length: t.rating }).map((_, idx) => (
                      <Star key={idx} className="h-4 w-4 fill-current" />
                    ))}
                  </div>
                  <p className="mt-4 text-sm leading-relaxed text-slate-700 italic">
                    &ldquo;{t.quote}&rdquo;
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-emerald-100 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-bold text-slate-900">{t.name}</div>
                    <div className="text-xs text-slate-500">{t.location}</div>
                  </div>
                  <span className="rounded-full bg-white border border-emerald-200 px-3 py-1 text-[11px] font-semibold text-emerald-700">
                    {t.crop}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. Contact Section */}
      <section className="py-20 bg-emerald-50/70 border-t border-emerald-100">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-white border border-emerald-100 shadow-xl shadow-emerald-900/5 p-8 sm:p-12">
            <div className="grid gap-10 lg:grid-cols-12 items-center">
              <div className="lg:col-span-7 space-y-4">
                <span className="inline-block rounded-full bg-emerald-50 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Contact Swaraj Agrotech
                </span>
                <h2 className="text-3xl font-extrabold text-slate-900 sm:text-4xl">
                  Need Crop Advice or Bulk Product Quotes?
                </h2>
                <p className="text-slate-600 max-w-xl">
                  Speak directly with our agronomy team or submit your enquiry online. We respond
                  within 24 hours across phone, email, and WhatsApp.
                </p>

                <div className="grid sm:grid-cols-3 gap-4 pt-2">
                  <a
                    href={`tel:${settings.phone.replace(/\s+/g, "")}`}
                    className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-4 hover:border-emerald-300 transition-colors"
                  >
                    <Phone className="h-5 w-5 text-emerald-600" />
                    <div className="mt-2 text-xs font-semibold text-slate-500">Phone</div>
                    <div className="text-sm font-bold text-slate-900">{settings.phone}</div>
                  </a>
                  <a
                    href={`mailto:${settings.email}`}
                    className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-4 hover:border-emerald-300 transition-colors"
                  >
                    <Mail className="h-5 w-5 text-emerald-600" />
                    <div className="mt-2 text-xs font-semibold text-slate-500">Email</div>
                    <div className="text-sm font-bold text-slate-900 truncate">{settings.email}</div>
                  </a>
                  <a
                    href={settings.mapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-4 hover:border-emerald-300 transition-colors"
                  >
                    <MapPin className="h-5 w-5 text-emerald-600" />
                    <div className="mt-2 text-xs font-semibold text-slate-500">Head Office</div>
                    <div className="text-xs font-bold text-slate-900 line-clamp-3">
                      {settings.address}
                    </div>
                  </a>
                </div>
              </div>

              <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col gap-3 justify-end">
                <Link
                  href="/contact"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-4 text-sm font-bold text-white shadow-md shadow-emerald-600/20 hover:bg-emerald-700 transition-colors"
                >
                  Open Contact &amp; Enquiry Form
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <a
                  href={`https://wa.me/${settings.whatsapp}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-6 py-4 text-sm font-bold text-emerald-800 hover:bg-emerald-100 transition-colors"
                >
                  <MessageCircle className="h-4 w-4" />
                  Chat on WhatsApp Now
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
