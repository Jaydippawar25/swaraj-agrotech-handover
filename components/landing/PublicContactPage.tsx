"use client";

import React, { useState } from "react";
import { useAuth } from "@/components/AuthProvider";
import { CheckCircle2, Clock, Mail, MapPin, MessageCircle, Phone, Send } from "./icons";
import { saveLocalEnquiry, SITE_SETTINGS } from "./data";

export function PublicContactPage() {
  const settings = SITE_SETTINGS;
  const { user, profile } = useAuth();

  const [fullName, setFullName] = useState(profile?.name || "");
  const [email, setEmail] = useState(user?.email || "");
  const [phone, setPhone] = useState(profile?.phone || "");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      saveLocalEnquiry({
        userId: user?.uid,
        fullName,
        email,
        phone,
        subject,
        message,
        type: "Contact",
      });
      setSubmitted(true);
      setSubject("");
      setMessage("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white min-h-screen">
      {/* Header */}
      <section className="bg-gradient-to-br from-emerald-50 via-white to-emerald-50/70 border-b border-emerald-100 py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 text-center">
          <span className="inline-block rounded-full bg-white border border-emerald-200 px-4 py-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
            Contact Us
          </span>
          <h1 className="mt-4 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            We&apos;re Here to Help Your Farm Grow
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-slate-600">
            Reach out for product guidance, bulk dealership enquiries, soil testing bookings, or
            agronomist support.
          </p>
        </div>
      </section>

      <section className="py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 grid gap-10 lg:grid-cols-12">
          {/* Contact Info & Map */}
          <div className="lg:col-span-5 space-y-6">
            <div>
              <h2 className="text-2xl font-extrabold text-slate-900">Contact Information</h2>
              <p className="mt-1.5 text-sm text-slate-600">
                Connect directly with {settings.companyName} during business hours or message us
                anytime on WhatsApp.
              </p>
            </div>

            <div className="space-y-4">
              <a
                href={`tel:${settings.phone.replace(/\s+/g, "")}`}
                className="flex items-start gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-5 hover:border-emerald-300 transition-colors"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Phone className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Phone Number
                  </div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">{settings.phone}</div>
                  <div className="text-xs text-slate-500">Mon–Sat, 9:00 AM – 7:00 PM IST</div>
                </div>
              </a>

              <a
                href={`mailto:${settings.email}`}
                className="flex items-start gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-5 hover:border-emerald-300 transition-colors"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Email Address
                  </div>
                  <div className="mt-0.5 text-base font-bold text-slate-900">{settings.email}</div>
                  <div className="text-xs text-slate-500">Replies within 24 hours</div>
                </div>
              </a>

              <a
                href={settings.mapUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-start gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-5 hover:border-emerald-300 transition-colors"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Office Address
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-900 leading-relaxed">
                    {settings.address}
                  </div>
                  <div className="mt-1 text-xs font-semibold text-emerald-700">
                    Open in Google Maps →
                  </div>
                </div>
              </a>

              <a
                href={`https://wa.me/${settings.whatsapp}?text=${encodeURIComponent(
                  "Hello Swaraj Agrotech team, I would like to enquire about your products/services."
                )}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between rounded-2xl bg-emerald-700 p-5 text-white shadow-lg shadow-emerald-700/20 hover:bg-emerald-800 transition-colors"
              >
                <div className="flex items-center gap-3.5">
                  <MessageCircle className="h-7 w-7 text-emerald-200" />
                  <div>
                    <div className="text-sm font-bold">WhatsApp Agronomy Desk</div>
                    <div className="text-xs text-emerald-200">
                      Instant chat for crop photos &amp; quick orders
                    </div>
                  </div>
                </div>
                <span className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold">
                  Chat Now
                </span>
              </a>
            </div>

            <div className="overflow-hidden rounded-2xl border border-emerald-100 shadow-xs">
              <iframe
                title="Swaraj Agrotech Office Location"
                src={settings.mapEmbedUrl}
                className="h-56 w-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
              />
              <a
                href={settings.mapUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 bg-emerald-50/70 px-4 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition-colors border-t border-emerald-100"
              >
                <MapPin className="h-3.5 w-3.5" />
                View Exact Location on Google Maps
              </a>
            </div>
          </div>

          {/* Contact Form */}
          <div className="lg:col-span-7">
            <div className="rounded-3xl border border-emerald-100 bg-white p-7 sm:p-10 shadow-xl shadow-emerald-900/5">
              <div className="flex items-center justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-2xl font-extrabold text-slate-900">Send Us an Enquiry</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Fill out the form below and our team will respond promptly.
                  </p>
                </div>
                <div className="hidden sm:flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <Clock className="h-3.5 w-3.5" />
                  Fast Response
                </div>
              </div>

              {submitted && (
                <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="block">Enquiry Saved Successfully!</strong>
                    <span>
                      Your message has been logged in our Swaraj Enquiry Desk. Our specialist will
                      contact you shortly.
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ramesh Kulkarni"
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Phone Number *
                    </label>
                    <input
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98XXX XXXXX"
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Subject *
                    </label>
                    <input
                      type="text"
                      required
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g. Bulk bio-fertilizer quote"
                      className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Message *
                  </label>
                  <textarea
                    required
                    rows={5}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share details about your crops, acreage, location, or product requirements..."
                    className="w-full rounded-xl border border-slate-200 px-4 py-3 text-sm focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-8 py-3.5 text-sm font-bold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-700 disabled:opacity-60 transition-all cursor-pointer border-none"
                >
                  <Send className="h-4 w-4" />
                  {submitting ? "Submitting Enquiry..." : "Submit Enquiry"}
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
