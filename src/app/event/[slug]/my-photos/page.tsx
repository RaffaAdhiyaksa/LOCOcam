import type { Metadata } from "next";
import { Suspense } from "react";
import { MyPhotos } from "@/components/event/my-photos";

export const metadata: Metadata = { title: "Foto saya" };

export default async function MyPhotosPage({ params }: PageProps<"/event/[slug]/my-photos">) {
  const { slug } = await params;
  return (
    <div className="pt-safe pb-safe mx-auto min-h-dvh max-w-3xl px-5 pb-12">
      <Suspense fallback={<div className="skeleton mt-24 h-80 rounded-3xl" />}>
        <MyPhotos slug={slug} />
      </Suspense>
    </div>
  );
}
