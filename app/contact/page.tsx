import React from "react";
import { PublicLayout } from "@/components/landing/PublicLayout";
import { PublicContactPage } from "@/components/landing/PublicContactPage";

export default function ContactPage() {
  return (
    <PublicLayout>
      <PublicContactPage />
    </PublicLayout>
  );
}
