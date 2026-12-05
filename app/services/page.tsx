import React from "react";
import { PublicLayout } from "@/components/landing/PublicLayout";
import { PublicServicesPage } from "@/components/landing/PublicServicesPage";

export default function ServicesPage() {
  return (
    <PublicLayout>
      <PublicServicesPage />
    </PublicLayout>
  );
}
