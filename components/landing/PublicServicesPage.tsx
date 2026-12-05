"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { ArrowRight, Check, CheckCircle2, Leaf, Send, X } from "./icons";
import { saveLocalEnquiry, SERVICES_DATA, type LandingServiceItem } from "./data";
import { ServiceIcon } from "./ServiceIcon";

function ServicesInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, profile } = useAuth();

  const slugParam = searchParams.get("service");
  const urlService = slugParam ? SERVICES_DATA.find((s) => s.slug === slugParam) ?? null : null;

  const [manualService, setManualService] = useState<LandingServiceItem | null>(null);
  const [closedSlug, setClosedSlug] = useState<string | null>(null);
  const selectedService =
    manualService ?? (urlService && urlService.slug !== closedSlug ? urlService : null);

  const [showEnquiryForm, setShowEnquiryForm] = useState(false);
  const [fullName, setFullName] = useState(profile?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState("");

  const openDetails = (service: LandingServiceItem, openEnquiry = false) => {
    setManualService(service);
    setClosedSlug(null);
    setShowEnquiryForm(openEnquiry);
    setSubmittedMsg("");
    router.replace(`/services?service=${service.slug}`, { scroll: false });
  };

  const closeDetails = () => {
    setClosedSlug(selectedService?.slug ?? null);
    setManualService(null);
    setShowEnquiryForm(false);
    setSubmittedMsg("");
    router.replace("/services", { scroll: false });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedService) return;
    setSubmitting(true);
    try {
      saveLocalEnquiry({
        userId: user?.uid,
        fullName,
        email,
        phone,
        subject: `Service Enquiry: ${selectedService.name}`,
        message,
        type: "Service",
        referenceId: selectedService.id,
        referenceName: selectedService.name,
      });
      setSubmittedMsg(
        `Thank you! Your enquiry for ${selectedService.name} has been saved. Our agronomy desk will reach out shortly.`
      );
      setMessage("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-gradient-to-b from-[#fafdfb] via-white to-[#f2faf0] min-h-screen">
      {/* Header */}
      <section className="pt-14 pb-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center">
          <div className="flex items-center justify-center gap-3 max-w-xs mx-auto">
            <span className="h-px flex-1 bg-emerald-700/35" />
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f4dd] border border-emerald-200/80 px-4 py-1 text-xs font-bold text-[#14532d]">
              <Leaf className="h-3.5 w-3.5 text-[#15803d]" />
              Our Services
            </span>
            <span className="h-px flex-1 bg-emerald-700/35" />
          </div>

          <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Our Agricultural <span className="text-[#166d27]">Services</span>
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm sm:text-base text-slate-600">
            Select any service to inspect full methodology, turnaround time, and submit a direct
            service enquiry to our agronomy team.
          </p>
        </div>
      </section>

      {/* Services Grid */}
      <section className="pt-6 pb-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-7 md:grid-cols-2 lg:grid-cols-3">
            {SERVICES_DATA.map((service, index) => {
              const isHighlighted = service.slug === "crop-scanner";

              return (
                <div
                  key={service.id}
                  style={{ animationDelay: `${index * 90}ms` }}
                  className={`animate-card-reveal group relative overflow-hidden rounded-3xl p-7 flex flex-col justify-between transition-all duration-300 hover:-translate-y-1.5 ${
                    isHighlighted
                      ? "border-[1.5px] border-[#38a136] bg-gradient-to-b from-white via-[#f9fdf8] to-[#edf8eb] shadow-[0_18px_40px_-14px_rgba(21,128,61,0.24)]"
                      : "border border-emerald-100/90 bg-white shadow-[0_14px_34px_-12px_rgba(22,101,52,0.14)] hover:border-[#38a136] hover:shadow-[0_20px_42px_-14px_rgba(21,128,61,0.22)]"
                  }`}
                >
                  <svg
                    viewBox="0 0 180 120"
                    fill="none"
                    className="pointer-events-none absolute top-0 right-0 w-40 h-28 opacity-85"
                  >
                    <path
                      d="M40,0 L180,0 L180,95 C145,75 110,48 40,0 Z"
                      fill="url(#srvCorner1)"
                    />
                    <path
                      d="M85,0 L180,0 L180,68 C148,50 118,28 85,0 Z"
                      fill="url(#srvCorner2)"
                    />
                    <defs>
                      <linearGradient id="srvCorner1" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#d9f4cf" stopOpacity="0.45" />
                        <stop offset="100%" stopColor="#84cc16" stopOpacity="0.25" />
                      </linearGradient>
                      <linearGradient id="srvCorner2" x1="0" y1="0" x2="1" y2="1">
                        <stop offset="0%" stopColor="#bbf7d0" stopOpacity="0.55" />
                        <stop offset="100%" stopColor="#22c55e" stopOpacity="0.45" />
                      </linearGradient>
                    </defs>
                  </svg>

                  <div className="relative z-10">
                    <div className="flex items-center">
                      <div
                        className={`flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl transition-all duration-300 ${
                          isHighlighted
                            ? "bg-gradient-to-br from-[#2fb336] to-[#157a21] text-white shadow-md shadow-emerald-700/25"
                            : "bg-[#e3f4df] text-[#157a21] group-hover:bg-gradient-to-br group-hover:from-[#2fb336] group-hover:to-[#157a21] group-hover:text-white"
                        }`}
                      >
                        <ServiceIcon name={service.iconName} className="h-6 w-6" />
                      </div>
                    </div>

                    <h2 className="mt-5 text-xl font-extrabold text-slate-900">{service.name}</h2>
                    <span className="mt-2 block h-[2.5px] w-10 rounded-full bg-[#15803d] group-hover:w-16 transition-all duration-300" />

                    <p className="mt-3 text-sm leading-relaxed text-slate-600">
                      {service.shortDescription}
                    </p>

                    <ul className="mt-4 space-y-2 list-none p-0 m-0">
                      {service.highlights.slice(0, 2).map((hl) => (
                        <li key={hl} className="flex items-start gap-2.5 text-xs text-slate-700">
                          <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#54b235] text-white">
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                          <span>{hl}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="relative z-10 mt-7 pt-4 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => openDetails(service, false)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-600/50 bg-white px-4 py-2.5 text-xs font-bold text-[#14532d] hover:bg-emerald-50 transition-colors cursor-pointer"
                    >
                      Learn More
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDetails(service, true)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#125d1d] px-4 py-2.5 text-xs font-bold text-white shadow-md shadow-emerald-950/15 hover:bg-[#0d4615] transition-colors cursor-pointer"
                    >
                      Enquiry
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Service Details + Enquiry Modal */}
      {selectedService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="relative my-8 w-full max-w-3xl rounded-3xl bg-white shadow-2xl border border-emerald-100 overflow-hidden">
            <div className="flex items-start justify-between gap-4 bg-gradient-to-r from-emerald-800 to-emerald-600 px-6 py-6 text-white">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15">
                  <ServiceIcon name={selectedService.iconName} className="h-6 w-6 text-white" />
                </div>
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
                    Service Details • {selectedService.turnaround}
                  </span>
                  <h3 className="text-2xl font-extrabold m-0">{selectedService.name}</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDetails}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/15 hover:text-white cursor-pointer border-none bg-transparent"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 sm:p-8 space-y-6 max-h-[80vh] overflow-y-auto">
              <div className="flex gap-2 border-b border-slate-100 pb-3">
                <button
                  type="button"
                  onClick={() => setShowEnquiryForm(false)}
                  className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors cursor-pointer border-none ${
                    !showEnquiryForm
                      ? "bg-emerald-600 text-white"
                      : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  }`}
                >
                  Service Overview
                </button>
                <button
                  type="button"
                  onClick={() => setShowEnquiryForm(true)}
                  className={`rounded-lg px-4 py-2 text-xs font-bold transition-colors cursor-pointer border-none ${
                    showEnquiryForm
                      ? "bg-emerald-600 text-white"
                      : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  }`}
                >
                  Submit Enquiry Form
                </button>
              </div>

              {!showEnquiryForm ? (
                <div className="space-y-6">
                  <div>
                    <h4 className="text-sm font-bold uppercase tracking-wider text-emerald-700 m-0">
                      About This Service
                    </h4>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {selectedService.fullDescription}
                    </p>
                  </div>

                  <div className="grid gap-6 sm:grid-cols-2">
                    <div className="rounded-2xl bg-emerald-50/50 border border-emerald-100 p-5">
                      <h5 className="text-sm font-bold text-slate-900 m-0">Key Benefits</h5>
                      <ul className="mt-3 space-y-2 list-none p-0 m-0">
                        {selectedService.highlights.map((h) => (
                          <li key={h} className="flex items-start gap-2 text-xs text-slate-700">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-5">
                      <h5 className="text-sm font-bold text-slate-900 m-0">How It Works</h5>
                      <ol className="mt-3 space-y-2.5 list-none p-0 m-0">
                        {selectedService.processSteps.map((step, i) => (
                          <li key={step} className="flex items-start gap-2.5 text-xs text-slate-700">
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                              {i + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => setShowEnquiryForm(true)}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer border-none"
                    >
                      Proceed to Service Enquiry
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {submittedMsg && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-medium text-emerald-800 flex items-start gap-2.5">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{submittedMsg}</span>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Enter your name"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Mobile Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98XXX XXXXX"
                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="farmer@example.com"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Crop Details &amp; Requirement *
                    </label>
                    <textarea
                      required
                      rows={4}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      placeholder={`Tell us about your crop, acreage, and what you need from ${selectedService.name}...`}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowEnquiryForm(false)}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Back to Details
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer border-none"
                    >
                      <Send className="h-4 w-4" />
                      {submitting ? "Submitting..." : "Submit Enquiry"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function PublicServicesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" />}>
      <ServicesInner />
    </Suspense>
  );
}
