import React from "react";
import { PublicLayout } from "@/components/landing/PublicLayout";
import { PublicAboutPage } from "@/components/landing/PublicAboutPage";

export default function AboutPage() {
  return (
    <PublicLayout>
      <PublicAboutPage />
    </PublicLayout>
  );
}
