export interface LandingProduct {
  id: string;
  name: string;
  category: string;
  description: string;
  sizes: string[];
  price: number;
  gst: number;
  availability: "In Stock" | "Low Stock" | "Out of Stock";
  stockCount: number;
  isActive: boolean;
  isFeatured: boolean;
  image: string;
  highlights?: string[];
  dosage?: string;
}

export interface LandingServiceItem {
  id: string;
  slug: string;
  name: string;
  shortDescription: string;
  fullDescription: string;
  iconName: "Sprout" | "ScanLine" | "Tractor" | "FlaskConical" | "Cpu" | "ShieldCheck";
  highlights: string[];
  processSteps: string[];
  turnaround: string;
  featuredOnHome?: boolean;
}

export interface LandingSiteSettings {
  companyName: string;
  tagline: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  mapUrl: string;
  mapEmbedUrl: string;
}

export const SITE_SETTINGS: LandingSiteSettings = {
  companyName: "Swaraj Agrotech",
  tagline: "Growing Green... Growing Together...",
  phone: "+91 72192 33739",
  whatsapp: "917219233739",
  email: "swarajagro3435@gmail.com",
  address:
    "Nandani Naka, Nandani Rd, in front of Anant Automobiles, Jayshingpur Rural, Balaji Park, Jaysingpur, Sambhajipur, Maharashtra 416101",
  mapUrl: "https://share.google/LxkLRuGTgdGUuAn2l",
  mapEmbedUrl:
    "https://www.google.com/maps?q=Nandani+Naka,+Nandani+Rd,+in+front+of+Anant+automobiles,+Jayshingpur+Rural,+Balaji+Park,+Jaysingpur,+Sambhajipur,+Maharashtra+416101&output=embed",
};

export const LANDING_PRODUCTS: LandingProduct[] = [
  {
    id: "prod-1",
    name: "Swaraj Humic Gold Plus",
    category: "Soil Conditioners",
    description:
      "Concentrated potassium humate and fulvic acid formula designed to restore soil fertility, improve root branching, and boost nutrient uptake across all field and horticultural crops.",
    sizes: ["500 ml", "1 Litre", "5 Litres"],
    price: 780,
    gst: 5,
    availability: "In Stock",
    stockCount: 145,
    isActive: true,
    isFeatured: true,
    image:
      "https://images.unsplash.com/photo-1592982537447-7440770cbfc9?auto=format&fit=crop&w=800&q=80",
    highlights: [
      "Enhances white root development within 7 days",
      "Improves soil water-holding capacity & microbial life",
      "Compatible with drip irrigation and foliar sprays",
    ],
    dosage: "2–3 ml per Litre of water for foliar spray; 1 Litre/acre via drip.",
  },
  {
    id: "prod-2",
    name: "Harit Shakti Bio-NPK",
    category: "Bio-Fertilizers",
    description:
      "Synergistic consortium of nitrogen-fixing, phosphate-solubilizing, and potash-mobilizing beneficial microbes that reduce chemical fertilizer dependency by up to 30%.",
    sizes: ["1 Litre", "5 Litres", "20 Litres"],
    price: 640,
    gst: 5,
    availability: "In Stock",
    stockCount: 210,
    isActive: true,
    isFeatured: true,
    image:
      "https://images.unsplash.com/photo-1574943320219-553eb213f72d?auto=format&fit=crop&w=800&q=80",
    highlights: [
      "100% residue-free organic microbial formulation",
      "Balanced N-P-K mobilization across crop stages",
      "Improves long-term soil organic carbon",
    ],
    dosage: "1 Litre per acre mixed with FYM or applied through drip.",
  },
  {
    id: "prod-3",
    name: "Kisan Bloom Amino Booster",
    category: "Growth Boosters",
    description:
      "Bio-available L-amino acids enriched with seaweed extract and cytokinins to stimulate vigorous flowering, reduce flower drop, and improve fruit weight and shine.",
    sizes: ["250 ml", "500 ml", "1 Litre"],
    price: 920,
    gst: 12,
    availability: "In Stock",
    stockCount: 95,
    isActive: true,
    isFeatured: true,
    image:
      "https://images.unsplash.com/photo-1500382017468-9049fed747ef?auto=format&fit=crop&w=800&q=80",
    highlights: [
      "Minimizes flower & fruit shedding during heat stress",
      "Uniform fruit sizing, color, and brix improvement",
      "Rapid foliar absorption within 3 hours",
    ],
    dosage: "1.5–2 ml per Litre during pre-flowering and fruit setting.",
  },
  {
    id: "prod-4",
    name: "NeemShield Botanical Guard",
    category: "Crop Protection",
    description:
      "Cold-pressed neem azadirachtin formulation with natural botanical emulsifiers for broad-spectrum protection against sucking pests, aphids, whiteflies, and thrips.",
    sizes: ["500 ml", "1 Litre", "5 Litres"],
    price: 850,
    gst: 18,
    availability: "In Stock",
    stockCount: 78,
    isActive: true,
    isFeatured: true,
    image:
      "https://images.unsplash.com/photo-1625246333195-78d9c38ad449?auto=format&fit=crop&w=800&q=80",
    highlights: [
      "Safe for pollinators and beneficial insects",
      "Zero toxic chemical residues at harvest",
      "Effective antifeedant and growth disruptor for pests",
    ],
    dosage: "2.5 ml per Litre of water sprayed evenly on foliage.",
  },
  {
    id: "prod-5",
    name: "ChelaMix Multi-Micronutrient",
    category: "Micronutrients",
    description:
      "EDTA-chelated Zinc, Boron, Iron, Manganese, and Copper blend engineered to instantly correct hidden nutrient deficiencies and yellowing leaves.",
    sizes: ["500 gm", "1 kg", "5 kg"],
    price: 560,
    gst: 12,
    availability: "Low Stock",
    stockCount: 18,
    isActive: true,
    isFeatured: false,
    image:
      "https://images.unsplash.com/photo-1464226184884-fa280b87c399?auto=format&fit=crop&w=800&q=80",
    highlights: [
      "100% water-soluble EDTA chelated formula",
      "Prevents chlorosis and stunted shoot growth",
      "Ideal for vegetables, cotton, sugarcane, and orchards",
    ],
    dosage: "1 gm per Litre foliar spray or 1 kg/acre drip application.",
  },
  {
    id: "prod-6",
    name: "DripFlow 19:19:19 + TE",
    category: "Drip Nutrition",
    description:
      "Ultra-pure 100% water-soluble crystalline NPK fertilizer fortified with chelated trace elements for precision fertigation without clogging drippers.",
    sizes: ["1 kg", "5 kg", "25 kg"],
    price: 1150,
    gst: 5,
    availability: "In Stock",
    stockCount: 160,
    isActive: true,
    isFeatured: false,
    image:
      "https://images.unsplash.com/photo-1523348837708-15d4a09cfac2?auto=format&fit=crop&w=800&q=80",
    highlights: [
      "Zero insoluble residue—safe for micro-drip lines",
      "Low salt index protects tender feeder roots",
      "Balanced vegetative and reproductive nutrition",
    ],
    dosage: "3–5 kg per acre weekly through fertigation tank.",
  },
];

export const SERVICES_DATA: LandingServiceItem[] = [
  {
    id: "srv-advisory",
    slug: "agricultural-advisory",
    name: "Agricultural Advisory",
    shortDescription:
      "Season-long personalized guidance from certified agronomists tailored to your soil, weather, and crop variety.",
    fullDescription:
      "Our Agricultural Advisory service connects farmers directly with experienced field agronomists. From seed selection and basal nutrient planning to weather-responsive pest alerts and harvest timing, we deliver actionable schedules that maximize yield and lower input waste.",
    iconName: "Sprout",
    highlights: [
      "Stage-wise crop nutrition & irrigation calendar",
      "Dedicated WhatsApp & phone agronomist helpline",
      "Regional mandi & climate risk advisories",
      "Cost-benefit optimization per acre",
    ],
    processSteps: [
      "Share crop, acreage, and sowing date",
      "Agronomist reviews local climate & soil profile",
      "Receive custom 120-day crop action calendar",
      "Bi-weekly check-ins until harvest",
    ],
    turnaround: "24 Hours Onboarding",
    featuredOnHome: true,
  },
  {
    id: "srv-scanner",
    slug: "crop-scanner",
    name: "Crop Scanner",
    shortDescription:
      "AI-assisted leaf and pest diagnostics to spot fungal stress, nutrient deficiency, and insect damage early.",
    fullDescription:
      "Swaraj Crop Scanner helps farmers identify crop diseases, micronutrient deficiencies, and pest infestations from high-resolution leaf photos before damage spreads across the field. Every scan is verified against our agronomy knowledge base with exact dosage recommendations.",
    iconName: "ScanLine",
    highlights: [
      "Instant identification of 40+ common crop diseases",
      "Early warning for Nitrogen, Zinc, and Iron deficiency",
      "Safe biological & targeted treatment dosage guide",
      "Scan history tracked inside your dashboard",
    ],
    processSteps: [
      "Capture clear photo of affected leaf or stem",
      "Submit via Crop Scanner or enquiry flow",
      "AI + agronomist identifies root cause & severity",
      "Receive treatment protocol & product guidance",
    ],
    turnaround: "Instant / < 2 Hours Expert Review",
    featuredOnHome: true,
  },
  {
    id: "srv-management",
    slug: "crop-management",
    name: "Crop Management",
    shortDescription:
      "End-to-end field execution covering seed treatment, fertigation scheduling, canopy management, and IPM.",
    fullDescription:
      "Built for progressive farmers and FPOs aiming for export-grade harvests, our Crop Management program monitors every phase from pre-sowing land prep to post-harvest grading, ensuring consistent crop vigor and sustainable soil health.",
    iconName: "Tractor",
    highlights: [
      "Integrated Pest & Disease Management (IPM)",
      "Drip fertigation & moisture scheduling",
      "Canopy & flowering stage intervention plans",
      "Field visit & yield benchmarking support",
    ],
    processSteps: [
      "Baseline farm audit & target yield setting",
      "Weekly crop stage milestone tracking",
      "Timely preventive nutrition & bio-protection",
      "Harvest quality evaluation & next-season plan",
    ],
    turnaround: "Full Crop Cycle Support",
    featuredOnHome: true,
  },
  {
    id: "srv-guidance",
    slug: "product-guidance",
    name: "Product Guidance",
    shortDescription:
      "Exact dosage, tank-mix compatibility, and application timing recommendations for every Swaraj Agrotech input.",
    fullDescription:
      "Using the right product at the wrong stage wastes money. Our Product Guidance specialists help you pick the precise bio-fertilizer, soil conditioner, or foliar spray—complete with safe mixing order, spray volume per acre, and GST billing support.",
    iconName: "ShieldCheck",
    highlights: [
      "Accurate ml/litre and per-acre dosage charts",
      "Tank-mix compatibility & pH checks",
      "Stage-matched organic + mineral combinations",
      "Bulk & dealer order guidance",
    ],
    processSteps: [
      "Select your crop & growth stage",
      "Consult on current field symptoms or goals",
      "Get exact product + dosage prescription",
      "Order directly or connect with nearby dealer",
    ],
    turnaround: "Same-Day Consultation",
    featuredOnHome: true,
  },
  {
    id: "srv-soil",
    slug: "soil-crop-analysis",
    name: "Soil & Crop Analysis",
    shortDescription:
      "Comprehensive N-P-K, pH, EC, organic carbon, and micronutrient soil testing with corrective soil health cards.",
    fullDescription:
      "Healthy harvests begin beneath the surface. Our Soil & Crop Analysis service evaluates 12 vital soil parameters—including pH, electrical conductivity, organic carbon, macro and micro nutrients—and translates lab readings into simple, affordable soil correction plans.",
    iconName: "FlaskConical",
    highlights: [
      "12-parameter laboratory soil & water testing",
      "Easy-to-read Swaraj Soil Health Card",
      "Salinity & pH reclamation recommendations",
      "20–30% savings on excess basal fertilizers",
    ],
    processSteps: [
      "Collect representative zig-zag soil sample",
      "Lab analysis of macro, micro & pH metrics",
      "Generate custom Soil Health Card",
      "Review correction plan with agronomist",
    ],
    turnaround: "3–5 Working Days",
    featuredOnHome: false,
  },
  {
    id: "srv-smart",
    slug: "smart-farming",
    name: "Smart Farming",
    shortDescription:
      "Modern precision agriculture tools including weather-linked irrigation advisory, drone spray readiness, and digital farm logs.",
    fullDescription:
      "Swaraj Smart Farming brings accessible agri-tech to Indian farms—integrating micro-weather forecasting, automated fertigation schedules, drone-compatible foliar formulations, and digital input/yield tracking in one simple farmer-friendly workflow.",
    iconName: "Cpu",
    highlights: [
      "Hyper-local 7-day spray & rain window alerts",
      "Drone-compatible ultra-soluble formulation support",
      "Digital farm expense & yield logbook",
      "Water & energy saving drip schedules",
    ],
    processSteps: [
      "Register farm location & irrigation setup",
      "Connect crop calendar to local weather feed",
      "Adopt precision fertigation & spray alerts",
      "Compare season-over-season ROI",
    ],
    turnaround: "48 Hours Setup",
    featuredOnHome: false,
  },
];

export const TESTIMONIALS = [
  {
    id: "t1",
    name: "Rajendra Patil",
    location: "Nashik, Maharashtra",
    crop: "Grapes & Onion",
    quote:
      "Swaraj Humic Gold Plus and the advisory team helped me improve root density after heavy rains. My onion bulb size and storage life increased noticeably this season.",
    rating: 5,
  },
  {
    id: "t2",
    name: "Suresh Deshmukh",
    location: "Indore, Madhya Pradesh",
    crop: "Soybean & Wheat",
    quote:
      "The Crop Scanner flagged early yellow mosaic stress in my soybean plot. With their timely micronutrient and NeemShield schedule, we saved almost the entire 12-acre yield.",
    rating: 5,
  },
  {
    id: "t3",
    name: "Maheshwari FPO Group",
    location: "Sangli, Maharashtra",
    crop: "Sugarcane & Turmeric",
    quote:
      "Transparent GST billing, genuine bio-fertilizers, and fast delivery. Our 85 member farmers now rely on Swaraj Agrotech for both soil conditioning and drip nutrition.",
    rating: 5,
  },
];

export function saveLocalEnquiry(entry: {
  userId?: string;
  fullName: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  type: "Contact" | "Service" | "Product" | "Support";
  referenceId?: string;
  referenceName?: string;
}) {
  try {
    const key = "swaraj_enquiries_v1";
    const raw = localStorage.getItem(key);
    const list = raw ? (JSON.parse(raw) as unknown[]) : [];
    list.unshift({
      id: `enq-${Date.now()}`,
      ...entry,
      status: "New",
      createdAt: new Date().toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}
