import type { Metadata } from "next";
import { Suspense } from "react";
import { Gallery } from "@/components/gallery/gallery";

export const metadata: Metadata = { title: "Album bersama" };

export default async function GalleryPage({ params }: PageProps<"/event/[slug]/gallery">) {
  const { slug } = await params;
  return (
    <div className="pt-safe pb-safe mx-auto min-h-dvh max-w-7xl px-3 pb-10 sm:px-6">
      <Suspense fallback={<div className="skeleton mt-28 h-96 rounded-3xl" />}>
        <Gallery slug={slug} />
      </Suspense>
    </div>
  );
}
