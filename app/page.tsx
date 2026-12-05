import React from "react";
import { PublicLayout } from "@/components/landing/PublicLayout";
import { PublicHomePage } from "@/components/landing/PublicHomePage";

export default function LandingPage() {
  return (
    <PublicLayout>
      <PublicHomePage />
    </PublicLayout>
  );
}
