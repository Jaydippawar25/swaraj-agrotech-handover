"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle2, Package, Send, ShoppingBag, Tag, X } from "./icons";
import { LANDING_PRODUCTS, saveLocalEnquiry, type LandingProduct } from "./data";

function ProductsInner() {
  const activeProducts = LANDING_PRODUCTS.filter((p) => p.isActive);
  const router = useRouter();
  const searchParams = useSearchParams();

  const idParam = searchParams.get("id");
  const urlProduct = idParam ? activeProducts.find((p) => p.id === idParam) ?? null : null;

  const [manualProduct, setManualProduct] = useState<LandingProduct | null>(null);
  const [closedId, setClosedId] = useState<string | null>(null);
  const selectedProduct =
    manualProduct ?? (urlProduct && urlProduct.id !== closedId ? urlProduct : null);

  const [actionMode, setActionMode] = useState<"details" | "enquire" | "order">("details");
  const [selectedSize, setSelectedSize] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [enquiryMsg, setEnquiryMsg] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  const effectiveSize = selectedSize || selectedProduct?.sizes[0] || "Standard";

  const openProduct = (product: LandingProduct, mode: "details" | "enquire" | "order" = "details") => {
    setManualProduct(product);
    setClosedId(null);
    setSelectedSize(product.sizes[0] || "Standard");
    setQuantity(1);
    setActionMode(mode);
    setFeedback("");
    router.replace(`/products?id=${product.id}`, { scroll: false });
  };

  const closeModal = () => {
    setClosedId(selectedProduct?.id ?? null);
    setManualProduct(null);
    setFeedback("");
    router.replace("/products", { scroll: false });
  };

  const handleEnquireSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setBusy(true);
    try {
      saveLocalEnquiry({
        fullName: customerName,
        email: customerEmail,
        phone: customerPhone,
        subject: `Product Enquiry: ${selectedProduct.name} (${effectiveSize})`,
        message: enquiryMsg,
        type: "Product",
        referenceId: selectedProduct.id,
        referenceName: selectedProduct.name,
      });
      setFeedback(
        `Enquiry submitted for ${selectedProduct.name}. Our agronomy team will contact you shortly.`
      );
      setEnquiryMsg("");
    } finally {
      setBusy(false);
    }
  };

  const handleOrderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) return;
    setBusy(true);
    try {
      const total = Math.round(selectedProduct.price * quantity * (1 + selectedProduct.gst / 100));
      saveLocalEnquiry({
        fullName: customerName,
        email: customerEmail,
        phone: customerPhone,
        subject: `Order Request: ${selectedProduct.name} (${effectiveSize} × ${quantity})`,
        message: `Delivery Address: ${shippingAddress}`,
        type: "Product",
        referenceId: selectedProduct.id,
        referenceName: selectedProduct.name,
      });
      setFeedback(
        `Order request received for ${selectedProduct.name}! Estimated total: ₹${total.toLocaleString(
          "en-IN"
        )} (incl. ${selectedProduct.gst}% GST). Members can also sign in for direct checkout.`
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white min-h-screen">
      {/* Header */}
      <section className="bg-gradient-to-br from-emerald-50 via-white to-emerald-50/70 border-b border-emerald-100 py-14">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white border border-emerald-200 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-emerald-700">
                <Package className="h-3.5 w-3.5" />
                Live Admin Product Catalogue
              </span>
              <h1 className="mt-3 text-4xl font-extrabold tracking-tight text-slate-900">
                All Swaraj Agrotech Products
              </h1>
              <p className="mt-2 max-w-2xl text-slate-600">
                Explore quality-assured bio-fertilizers, soil conditioners, micronutrients, and
                botanical protection—connected directly to our live inventory.
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-emerald-100 px-5 py-3 shadow-xs text-sm">
              <span className="text-slate-500">Active Products:</span>{" "}
              <span className="font-extrabold text-emerald-700">{activeProducts.length}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Product Listing */}
      <section className="py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid gap-7 sm:grid-cols-2 lg:grid-cols-3">
            {activeProducts.map((product, index) => (
              <div
                key={product.id}
                style={{ animationDelay: `${index * 90}ms` }}
                className="animate-card-reveal group relative rounded-3xl p-[2px] bg-gradient-to-br from-emerald-400 via-green-500 to-emerald-700 shadow-[0_12px_30px_-12px_rgba(16,80,32,0.22)] hover:from-emerald-500 hover:via-lime-400 hover:to-emerald-700 hover:-translate-y-2.5 hover:shadow-[0_24px_48px_-14px_rgba(22,163,74,0.36)] transition-all duration-300 ease-out flex flex-col"
              >
                <div className="rounded-[22px] bg-white overflow-hidden flex-1 flex flex-col">
                  <div className="h-1 w-full bg-gradient-to-r from-emerald-500 via-lime-400 to-emerald-600 scale-x-0 group-hover:scale-x-100 origin-left transition-transform duration-300 ease-out" />

                  <div className="relative h-56 overflow-hidden bg-emerald-50">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={product.image}
                      alt={product.name}
                      className="h-full w-full object-cover group-hover:scale-110 transition-transform duration-500 ease-out"
                    />

                    <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent -translate-x-full animate-card-shine" />

                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-emerald-950/65 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-4">
                      <span className="rounded-full bg-white/90 backdrop-blur-xs px-3 py-1 text-[11px] font-bold text-emerald-900 shadow-xs translate-y-2 group-hover:translate-y-0 transition-transform duration-300">
                        Click View Details for Dosage &amp; Order
                      </span>
                    </div>

                    <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 backdrop-blur-xs px-3 py-1 text-[11px] font-bold text-emerald-800 shadow-xs">
                      <Tag className="h-3 w-3" />
                      {product.category}
                    </span>
                    <span
                      className={`absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold shadow-xs ${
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

                  <div className="p-6 flex-1 flex flex-col justify-between bg-white">
                    <div>
                      <h2 className="text-lg font-extrabold text-slate-900 group-hover:text-emerald-700 transition-colors">
                        {product.name}
                      </h2>
                      <p className="mt-2 text-sm text-slate-600 line-clamp-2 leading-relaxed">
                        {product.description}
                      </p>

                      <div className="mt-4">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                          Available Sizes
                        </span>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {product.sizes.map((size) => (
                            <span
                              key={size}
                              className="rounded-lg border border-emerald-100 bg-emerald-50/80 px-2.5 py-1 text-xs font-semibold text-emerald-800 group-hover:border-emerald-200 transition-colors"
                            >
                              {size}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 pt-4 border-t border-slate-100 space-y-4">
                      <div className="flex items-baseline justify-between">
                        <div>
                          <span className="text-2xl font-extrabold text-emerald-800">
                            ₹{product.price.toLocaleString("en-IN")}
                          </span>
                          <span className="ml-1.5 text-xs text-slate-500">
                            + {product.gst}% GST
                          </span>
                        </div>
                        <span className="text-xs font-medium text-slate-500">
                          Stock: {product.stockCount} units
                        </span>
                      </div>

                      <div className="flex gap-2.5">
                        <button
                          type="button"
                          onClick={() => openProduct(product, "details")}
                          className="group/btn flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50/60 px-3.5 py-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition-all cursor-pointer"
                        >
                          View Details
                          <ArrowRight className="h-3.5 w-3.5 group-hover/btn:translate-x-0.5 transition-transform" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openProduct(product, "order")}
                          disabled={product.availability === "Out of Stock"}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#12682c] px-3.5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#0d4e20] disabled:opacity-50 transition-all cursor-pointer border-none"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          Order Now
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Product Modal */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="relative my-8 w-full max-w-4xl rounded-3xl bg-white shadow-2xl border border-emerald-100 overflow-hidden">
            <button
              type="button"
              onClick={closeModal}
              aria-label="Close product details"
              className="absolute right-4 top-4 z-10 rounded-full bg-white/90 p-2 text-slate-700 shadow hover:bg-emerald-50 cursor-pointer border-none"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="grid md:grid-cols-12 max-h-[85vh] overflow-y-auto">
              <div className="md:col-span-5 bg-emerald-50/60 p-6 flex flex-col justify-between border-b md:border-b-0 md:border-r border-emerald-100">
                <div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={selectedProduct.image}
                    alt={selectedProduct.name}
                    className="h-60 w-full rounded-2xl object-cover shadow-sm"
                  />
                  <div className="mt-4 flex flex-wrap gap-2">
                    <span className="rounded-full bg-white border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800">
                      {selectedProduct.category}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        selectedProduct.availability === "In Stock"
                          ? "bg-emerald-600 text-white"
                          : selectedProduct.availability === "Low Stock"
                            ? "bg-amber-500 text-white"
                            : "bg-rose-600 text-white"
                      }`}
                    >
                      {selectedProduct.availability}
                    </span>
                  </div>
                  <h2 className="mt-3 text-2xl font-extrabold text-slate-900">
                    {selectedProduct.name}
                  </h2>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold text-emerald-700">
                      ₹{selectedProduct.price.toLocaleString("en-IN")}
                    </span>
                    <span className="text-xs text-slate-500">
                      + {selectedProduct.gst}% GST
                    </span>
                  </div>
                </div>

                {selectedProduct.dosage && (
                  <div className="mt-5 rounded-xl bg-white border border-emerald-100 p-3.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Recommended Dosage
                    </div>
                    <p className="mt-1 text-xs text-slate-600">{selectedProduct.dosage}</p>
                  </div>
                )}
              </div>

              <div className="md:col-span-7 p-6 sm:p-8 space-y-5">
                <div className="flex flex-wrap gap-2 border-b border-slate-100 pb-3">
                  {[
                    { key: "details", label: "Product Details" },
                    { key: "enquire", label: "Enquire Now" },
                    { key: "order", label: "Order Now" },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setActionMode(tab.key as "details" | "enquire" | "order");
                        setFeedback("");
                      }}
                      className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer border-none ${
                        actionMode === tab.key
                          ? "bg-emerald-600 text-white"
                          : "bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {feedback && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 flex items-start gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium m-0">{feedback}</p>
                      <Link
                        href="/login"
                        className="mt-1.5 inline-block text-xs font-bold text-emerald-700 underline"
                      >
                        Member Login for Portal Checkout →
                      </Link>
                    </div>
                  </div>
                )}

                {actionMode === "details" && (
                  <div className="space-y-5">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 m-0">
                        Description
                      </h4>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                        {selectedProduct.description}
                      </p>
                    </div>

                    {selectedProduct.highlights && selectedProduct.highlights.length > 0 && (
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 m-0">
                          Key Benefits
                        </h4>
                        <ul className="mt-2 space-y-2 list-none p-0 m-0">
                          {selectedProduct.highlights.map((hl) => (
                            <li key={hl} className="flex items-start gap-2 text-sm text-slate-700">
                              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                              <span>{hl}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 m-0">
                        Available Sizes
                      </h4>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {selectedProduct.sizes.map((size) => (
                          <button
                            key={size}
                            type="button"
                            onClick={() => setSelectedSize(size)}
                            className={`rounded-xl border px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors ${
                              effectiveSize === size
                                ? "border-emerald-600 bg-emerald-600 text-white"
                                : "border-emerald-200 bg-emerald-50/50 text-emerald-800"
                            }`}
                          >
                            {size}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-4 text-xs">
                      <div>
                        <span className="text-slate-500">GST Rate:</span>{" "}
                        <strong className="text-slate-900">{selectedProduct.gst}%</strong>
                      </div>
                      <div>
                        <span className="text-slate-500">Availability:</span>{" "}
                        <strong className="text-emerald-700">{selectedProduct.availability}</strong>
                      </div>
                    </div>

                    <div className="flex gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setActionMode("enquire")}
                        className="flex-1 rounded-xl border border-emerald-600 bg-white px-4 py-3 text-xs font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                      >
                        Enquire Now
                      </button>
                      <button
                        type="button"
                        onClick={() => setActionMode("order")}
                        disabled={selectedProduct.availability === "Out of Stock"}
                        className="flex-1 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer border-none"
                      >
                        Order Now
                      </button>
                    </div>
                  </div>
                )}

                {actionMode === "enquire" && (
                  <form onSubmit={handleEnquireSubmit} className="space-y-3.5">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Full Name *"
                        className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Phone Number *"
                        className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <input
                      type="email"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="Email Address *"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                    <textarea
                      required
                      rows={3}
                      value={enquiryMsg}
                      onChange={(e) => setEnquiryMsg(e.target.value)}
                      placeholder={`Ask about bulk pricing, dosage, or availability for ${selectedProduct.name} (${effectiveSize})...`}
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 cursor-pointer border-none"
                    >
                      <Send className="h-4 w-4" />
                      {busy ? "Sending..." : "Submit Product Enquiry"}
                    </button>
                  </form>
                )}

                {actionMode === "order" && (
                  <form onSubmit={handleOrderSubmit} className="space-y-3.5">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Pack Size
                        </label>
                        <select
                          value={effectiveSize}
                          onChange={(e) => setSelectedSize(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                        >
                          {selectedProduct.sizes.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Quantity
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={quantity}
                          onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
                          className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Customer Full Name *"
                        className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                      <input
                        type="tel"
                        required
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Mobile Number *"
                        className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <input
                      type="email"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="Email Address *"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />
                    <textarea
                      required
                      rows={2}
                      value={shippingAddress}
                      onChange={(e) => setShippingAddress(e.target.value)}
                      placeholder="Delivery Village / Plot / Taluka / District & Pincode *"
                      className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-emerald-500 focus:outline-none"
                    />

                    <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3.5 text-xs space-y-1">
                      <div className="flex justify-between text-slate-600">
                        <span>
                          Subtotal ({quantity} × ₹{selectedProduct.price})
                        </span>
                        <span>₹{(selectedProduct.price * quantity).toLocaleString("en-IN")}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>GST ({selectedProduct.gst}%)</span>
                        <span>
                          ₹
                          {(
                            (selectedProduct.price * quantity * selectedProduct.gst) /
                            100
                          ).toLocaleString("en-IN")}
                        </span>
                      </div>
                      <div className="flex justify-between font-extrabold text-emerald-900 text-sm pt-1 border-t border-emerald-200">
                        <span>Total Amount</span>
                        <span>
                          ₹
                          {(
                            selectedProduct.price *
                            quantity *
                            (1 + selectedProduct.gst / 100)
                          ).toLocaleString("en-IN")}
                        </span>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 cursor-pointer border-none"
                    >
                      <ShoppingBag className="h-4 w-4" />
                      {busy ? "Placing Order..." : "Confirm & Place Order"}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function PublicProductsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" />}>
      <ProductsInner />
    </Suspense>
  );
}
