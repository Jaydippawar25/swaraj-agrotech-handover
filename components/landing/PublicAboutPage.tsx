"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Cpu,
  Eye,
  FlaskConical,
  Handshake,
  HeartHandshake,
  Leaf,
  ShieldCheck,
  Sprout,
  Target,
} from "./icons";

export function PublicAboutPage() {
  const [purposeVisible, setPurposeVisible] = useState(false);
  const [valuesVisible, setValuesVisible] = useState(false);
  const purposeSectionRef = useRef<HTMLElement | null>(null);
  const valuesSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const observe = (el: HTMLElement | null, setter: (v: boolean) => void) => {
      if (!el) return undefined;
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            setter(true);
            observer.disconnect();
          }
        },
        { threshold: 0.15 }
      );
      observer.observe(el);
      return () => observer.disconnect();
    };

    const cleanupPurpose = observe(purposeSectionRef.current, setPurposeVisible);
    const cleanupValues = observe(valuesSectionRef.current, setValuesVisible);
    return () => {
      cleanupPurpose?.();
      cleanupValues?.();
    };
  }, []);

  return (
    <div className="bg-white">
      {/* 1. About Swaraj Agrotech Banner */}
      <section className="bg-gradient-to-br from-emerald-50 via-white to-emerald-50/70 border-b border-emerald-100 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-white border border-emerald-200 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
            <Sprout className="h-3.5 w-3.5" />
            About Swaraj Agrotech
          </span>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Growing Green... Growing Together...
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base sm:text-lg text-slate-600">
            Dedicated to strengthening Indian agriculture with science-backed bio-inputs, digital
            crop diagnostics, and lifelong farmer partnerships.
          </p>
        </div>
      </section>

      {/* 2. Company Introduction & 3. Our Story */}
      <section className="py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid gap-12 lg:grid-cols-2 items-center">
          <div className="space-y-6">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-600">
                Company Introduction
              </span>
              <h2 className="mt-2 text-3xl font-extrabold text-slate-900">
                Modern Agri-Science Rooted in Soil Stewardship
              </h2>
              <p className="mt-3 text-slate-600 leading-relaxed">
                Swaraj Agrotech is an integrated agricultural solutions enterprise offering
                bio-fertilizers, chelated micronutrients, botanical crop protection, soil health
                analytics, and AI-assisted crop scanning. We serve individual farmers, FPOs, and
                agri-dealers with reliable products and field-tested agronomy.
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-6">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                Our Story
              </span>
              <h3 className="mt-1 text-xl font-bold text-slate-900">
                From Local Field Trials to a Connected Agri Ecosystem
              </h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">
                Born in Maharashtra&apos;s progressive farming belt, Swaraj Agrotech started by
                helping smallholders restore depleted soils after decades of excessive synthetic
                fertilizer use. Seeing remarkable recoveries in root vitality and yield resilience,
                we expanded into a complete technology-backed platform combining physical inputs
                with instant advisory and digital order tracking.
              </p>
            </div>
          </div>

          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="https://images.unsplash.com/photo-1574943320219-553eb213f72d?auto=format&fit=crop&w=1000&q=85"
              alt="Swaraj Agrotech Field Agronomy"
              className="rounded-3xl h-[400px] w-full object-cover shadow-xl border border-emerald-100"
            />
            <div className="mt-4 grid grid-cols-2 gap-4">
              <div className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-xs">
                <div className="text-2xl font-extrabold text-emerald-700">15,000+</div>
                <div className="text-xs text-slate-600">Farmers Guided Across Seasons</div>
              </div>
              <div className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-xs">
                <div className="text-2xl font-extrabold text-emerald-700">100%</div>
                <div className="text-xs text-slate-600">Batch Quality Verified</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Our Mission & 5. Our Vision */}
      <section
        ref={purposeSectionRef}
        className="relative overflow-hidden py-20 bg-gradient-to-b from-[#fbfdfb] via-[#f6fbf4] to-[#eaf6e6] border-y border-emerald-100"
      >
        <svg
          viewBox="0 0 1440 70"
          fill="none"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-12 opacity-65"
        >
          <path
            d="M0,40 C360,5 720,65 1080,35 C1260,20 1380,35 1440,45 L1440,70 L0,70 Z"
            fill="#d9efd1"
          />
        </svg>

        <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="flex items-center justify-center gap-3 max-w-xs mx-auto">
              <span className="h-px flex-1 bg-emerald-700/35" />
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f4dd] border border-emerald-200/80 px-4 py-1 text-xs font-extrabold uppercase tracking-wider text-[#14532d]">
                <Leaf className="h-3.5 w-3.5 fill-emerald-700 text-emerald-700" />
                OUR PURPOSE
              </span>
              <span className="h-px flex-1 bg-emerald-700/35" />
            </div>

            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl lg:text-[2.5rem]">
              Our{" "}
              <span className="relative inline-block font-serif italic text-[#17722b]">
                Mission &amp; Vision
                <svg
                  viewBox="0 0 260 16"
                  fill="none"
                  className="absolute -bottom-2 left-0 w-full h-3.5"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M4 12 C 85 2, 185 3, 254 10"
                    stroke="#389c32"
                    strokeWidth="3.2"
                    strokeLinecap="round"
                  />
                </svg>
              </span>
            </h2>
          </div>

          <div className="grid gap-8 md:grid-cols-2">
            <div
              style={{ animationDelay: "0ms" }}
              className={`group relative overflow-hidden rounded-3xl bg-white border border-emerald-200/80 p-7 sm:p-9 shadow-[0_14px_34px_-12px_rgba(22,101,52,0.14)] hover:border-emerald-400 hover:-translate-y-1.5 hover:shadow-[0_22px_44px_-14px_rgba(21,128,61,0.24)] transition-all duration-300 ${
                purposeVisible ? "animate-card-reveal" : "opacity-0"
              }`}
            >
              <div className="relative z-10 flex items-start gap-5 sm:gap-6">
                <div className="mt-2 flex h-15 w-15 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1d7a2f] to-[#0f511c] text-white shadow-md shadow-emerald-900/20 group-hover:scale-105 transition-transform duration-300">
                  <Target className="h-7 w-7" />
                </div>

                <div className="w-px self-stretch bg-emerald-200/80 shrink-0" />

                <div className="flex-1">
                  <h3 className="text-2xl font-extrabold text-slate-900">Our Mission</h3>
                  <span className="mt-2.5 block h-[2.5px] w-10 rounded-full bg-[#17722b] group-hover:w-16 transition-all duration-300" />
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600">
                    To empower every farmer with affordable, eco-friendly agri-inputs and real-time
                    scientific crop advisory that boost harvest profitability while regenerating soil
                    biodiversity for future generations.
                  </p>
                </div>
              </div>

              <svg
                viewBox="0 0 180 60"
                className="pointer-events-none absolute bottom-0 right-0 w-44 h-14 opacity-75"
                fill="none"
              >
                <path d="M10 60 Q95 36 180 48 L180 60 Z" fill="#dff2d8" />
                <path d="M85 60 Q140 28 180 26 L180 60 Z" fill="#bde3ae" />
                <path d="M142 46 L142 26" stroke="#166534" strokeWidth="2" strokeLinecap="round" />
                <path d="M142 32 C132 24, 126 26, 128 34 C134 36, 140 35, 142 32 Z" fill="#3a9d35" />
                <path d="M142 30 C152 20, 160 22, 158 31 C152 34, 145 33, 142 30 Z" fill="#15803d" />
              </svg>
            </div>

            <div
              style={{ animationDelay: "130ms" }}
              className={`group relative overflow-hidden rounded-3xl bg-white border border-emerald-200/80 p-7 sm:p-9 shadow-[0_14px_34px_-12px_rgba(22,101,52,0.14)] hover:border-emerald-400 hover:-translate-y-1.5 hover:shadow-[0_22px_44px_-14px_rgba(21,128,61,0.24)] transition-all duration-300 ${
                purposeVisible ? "animate-card-reveal" : "opacity-0"
              }`}
            >
              <div className="relative z-10 flex items-start gap-5 sm:gap-6">
                <div className="mt-2 flex h-15 w-15 sm:h-16 sm:w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#1d7a2f] to-[#0f511c] text-white shadow-md shadow-emerald-900/20 group-hover:scale-105 transition-transform duration-300">
                  <Eye className="h-7 w-7" />
                </div>

                <div className="w-px self-stretch bg-emerald-200/80 shrink-0" />

                <div className="flex-1">
                  <h3 className="text-2xl font-extrabold text-slate-900">Our Vision</h3>
                  <span className="mt-2.5 block h-[2.5px] w-10 rounded-full bg-[#17722b] group-hover:w-16 transition-all duration-300" />
                  <p className="mt-3.5 text-sm leading-relaxed text-slate-600">
                    To become India&apos;s most trusted green agri-tech ecosystem—where precision
                    crop diagnostics, sustainable nutrition, and transparent rural commerce help
                    farming communities thrive together.
                  </p>
                </div>
              </div>

              <svg
                viewBox="0 0 180 60"
                className="pointer-events-none absolute bottom-0 right-0 w-44 h-14 opacity-75"
                fill="none"
              >
                <path d="M10 60 Q95 36 180 48 L180 60 Z" fill="#dff2d8" />
                <path d="M75 60 Q132 24 180 34 L180 60 Z" fill="#9bd284" />
                <path d="M98 58 Q138 38 178 44" stroke="#15803d" strokeWidth="1.6" strokeOpacity="0.45" />
                <path d="M115 58 Q145 45 178 50" stroke="#15803d" strokeWidth="1.6" strokeOpacity="0.45" />
              </svg>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Our Values */}
      <section ref={valuesSectionRef} className="py-20 bg-[#fcfefd]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <div className="flex items-center justify-center gap-3 max-w-xs mx-auto">
              <span className="h-px flex-1 bg-gradient-to-r from-transparent to-emerald-600/60" />
              <span className="text-xs font-extrabold uppercase tracking-widest text-[#146c2e]">
                OUR VALUES
              </span>
              <span className="h-px flex-1 bg-gradient-to-l from-transparent to-emerald-600/60" />
            </div>
            <h2 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Principles That Guide{" "}
              <span className="font-serif italic text-[#15722d]">Every Decision</span>
            </h2>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                title: "Farmer First",
                desc: "Every formulation and advisory plan is measured by real field ROI for the grower.",
                icon: Handshake,
              },
              {
                title: "Soil Integrity",
                desc: "We prioritize biological and low-residue nutrition that restores living soils.",
                icon: Sprout,
              },
              {
                title: "Scientific Rigor",
                desc: "Data-driven soil testing, crop scanning, and verified agronomy protocols.",
                icon: FlaskConical,
              },
              {
                title: "Radical Transparency",
                desc: "Clear GST invoicing, honest dosage guidance, and trackable doorstep delivery.",
                icon: ShieldCheck,
              },
            ].map((val, index) => (
              <div
                key={val.title}
                style={{ animationDelay: `${index * 110}ms` }}
                className={`group relative overflow-hidden rounded-2xl border border-emerald-200/80 bg-gradient-to-b from-white to-[#f2fbf2] p-7 text-center shadow-[0_10px_28px_-14px_rgba(22,101,52,0.16)] hover:border-emerald-500 hover:-translate-y-2 hover:shadow-[0_22px_44px_-14px_rgba(21,128,61,0.28)] transition-all duration-300 ease-out ${
                  valuesVisible ? "animate-card-reveal" : "opacity-0"
                }`}
              >
                <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-400 via-green-600 to-lime-400 scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300" />

                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#e3f4df] text-[#146c2e] ring-4 ring-emerald-50 group-hover:bg-[#146c2e] group-hover:text-white group-hover:scale-110 transition-all duration-300">
                  <val.icon className="h-7 w-7" />
                </div>

                <h3 className="mt-5 text-lg font-extrabold text-slate-900 group-hover:text-[#146c2e] transition-colors">
                  {val.title}
                </h3>

                <span className="mx-auto mt-3 block h-[2.5px] w-9 rounded-full bg-[#15803d] group-hover:w-16 transition-all duration-300" />

                <p className="mt-4 text-sm leading-relaxed text-slate-600">{val.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. Why Choose Us? */}
      <section className="py-16 bg-emerald-50/40 border-t border-emerald-100">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-600">
              Why Choose Us?
            </span>
            <h2 className="mt-2 text-3xl font-extrabold text-slate-900">
              The Swaraj Agrotech Advantage
            </h2>
          </div>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Award, title: "Quality Products", text: "Consistent, certified agri-inputs." },
              { icon: ShieldCheck, title: "Trusted Services", text: "Field-proven crop advisory." },
              { icon: Cpu, title: "Tech-Based Solutions", text: "AI Crop Scanner & smart farming." },
              { icon: HeartHandshake, title: "Farmer Support", text: "Direct agronomist assistance." },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-2xl bg-white border border-emerald-100 p-6 text-center shadow-xs"
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                  <item.icon className="h-6 w-6" />
                </div>
                <h3 className="mt-4 font-bold text-slate-900">{item.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. Our Commitment & Contact CTA */}
      <section className="py-16 bg-emerald-900 text-white">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <span className="inline-block rounded-full bg-emerald-800 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-300">
            Our Commitment
          </span>
          <h2 className="text-3xl font-extrabold sm:text-4xl">
            Standing Beside You Through Every Season
          </h2>
          <p className="mx-auto max-w-2xl text-emerald-100 leading-relaxed">
            From pre-sowing soil preparation to harvest grading, we commit to delivering genuine
            products, timely crop alerts, and responsive human support whenever your fields need it.
          </p>
          <div className="flex flex-wrap justify-center gap-4 text-sm text-emerald-200 pt-2">
            {["24-Hour Enquiry Response", "Genuine Batch Guarantee", "Dedicated Agronomist Desk"].map(
              (c) => (
                <span key={c} className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  {c}
                </span>
              )
            )}
          </div>
          <div className="pt-4">
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-7 py-3.5 text-sm font-bold text-emerald-900 hover:bg-emerald-50 shadow-lg transition-all"
            >
              Contact Us
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
