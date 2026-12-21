import React from "react";
import { PublicLayout } from "@/components/landing/PublicLayout";
import { PublicBlogsPage } from "@/components/landing/PublicBlogsPage";

export default function BlogsPage() {
  return (
    <PublicLayout>
      <PublicBlogsPage />
    </PublicLayout>
  );
}
