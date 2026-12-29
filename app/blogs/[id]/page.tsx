import React from "react";
import { PublicLayout } from "@/components/landing/PublicLayout";
import { PublicBlogDetailPage } from "@/components/landing/PublicBlogDetailPage";

export default async function BlogDetailRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <PublicLayout>
      <PublicBlogDetailPage key={id} postId={id} />
    </PublicLayout>
  );
}
