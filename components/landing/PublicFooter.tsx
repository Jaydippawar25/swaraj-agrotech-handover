import React from "react";
import Link from "next/link";
import { ArrowRight, Mail, MapPin, Phone, Sprout } from "./icons";
import { SITE_SETTINGS } from "./data";

export function PublicFooter() {
  const settings = SITE_SETTINGS;

  return (
    <footer className="bg-emerald-950 text-emerald-100">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-4">
          {/* Brand Column */}
          <div className="space-y-4">
            <Link href="/" className="inline-flex items-center gap-3 rounded-xl bg-white p-2.5 pr-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo.jpg"
                alt="Swaraj Agrotech"
                className="h-11 w-auto rounded object-contain"
              />
              <div>
                <div className="text-sm font-bold text-emerald-900">{settings.companyName}</div>
                <div className="text-[11px] font-medium text-emerald-600">
                  {settings.tagline}
                </div>
              </div>
            </Link>
            <p className="text-sm leading-relaxed text-emerald-200/80">
              Delivering trusted bio-fertilizers, AI-assisted crop scanning, and personalized
              agronomy advisory to empower modern Indian farmers.
            </p>
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-800 bg-emerald-900/60 px-3.5 py-1.5 text-xs font-medium text-emerald-300">
              <Sprout className="h-3.5 w-3.5 text-emerald-400" />
              Sustainable &amp; Farmer-First Agri Solutions
            </div>
          </div>

          {/* Quick Links */}
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">Quick Links</h3>
            <ul className="mt-4 space-y-2.5 text-sm list-none p-0 m-0">
              {[
                { label: "Home", href: "/" },
                { label: "About Us", href: "/about" },
                { label: "Our Services", href: "/services" },
                { label: "Product Catalogue", href: "/our-products" },
                { label: "Blogs & Videos", href: "/blogs" },
                { label: "Contact Us", href: "/contact" },
                { label: "Member Login", href: "/login" },
                { label: "Farmer Registration", href: "/contact" },
              ].map((link) => (
                <li key={link.label}>
                  <Link
                    href={link.href}
                    className="inline-flex items-center gap-1.5 text-emerald-200/85 hover:text-white transition-colors"
                  >
                    <ArrowRight className="h-3.5 w-3.5 text-emerald-400" />
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Core Services */}
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">Key Services</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-emerald-200/85 list-none p-0 m-0">
              <li>
                <Link href="/services" className="hover:text-white transition-colors">
                  Agricultural Advisory
                </Link>
              </li>
              <li>
                <Link href="/services" className="hover:text-white transition-colors">
                  Crop Scanner &amp; Diagnostics
                </Link>
              </li>
              <li>
                <Link href="/services" className="hover:text-white transition-colors">
                  Soil &amp; Crop Analysis
                </Link>
              </li>
              <li>
                <Link href="/services" className="hover:text-white transition-colors">
                  Crop Management &amp; IPM
                </Link>
              </li>
              <li>
                <Link href="/services" className="hover:text-white transition-colors">
                  Smart Farming Solutions
                </Link>
              </li>
              <li>
                <Link href="/services" className="hover:text-white transition-colors">
                  Product Guidance
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact Info */}
          <div className="space-y-3.5">
            <h3 className="text-sm font-bold uppercase tracking-wider text-white">Get In Touch</h3>
            <div className="space-y-3 text-sm text-emerald-200/85">
              <a
                href={settings.mapUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-start gap-2.5 hover:text-white transition-colors"
              >
                <MapPin className="h-4 w-4 text-emerald-400 mt-1 shrink-0" />
                <span>{settings.address}</span>
              </a>
              <a
                href={`tel:${settings.phone.replace(/\s+/g, "")}`}
                className="flex items-center gap-2.5 hover:text-white transition-colors"
              >
                <Phone className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>{settings.phone}</span>
              </a>
              <a
                href={`mailto:${settings.email}`}
                className="flex items-center gap-2.5 hover:text-white transition-colors"
              >
                <Mail className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>{settings.email}</span>
              </a>
            </div>
          </div>
        </div>

        <div className="mt-12 border-t border-emerald-900 pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-emerald-300/75">
          <p className="m-0">© {new Date().getFullYear()} {settings.companyName}. All rights reserved.</p>
          <p className="m-0">Growing Green... Growing Together... • Modern Agricultural Solutions</p>
        </div>
      </div>
    </footer>
  );
}
