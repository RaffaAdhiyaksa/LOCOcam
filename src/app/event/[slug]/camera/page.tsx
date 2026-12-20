import { Loader2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { CameraScreen } from "@/components/camera/camera-screen";

export const metadata: Metadata = { title: "Kamera" };

export default async function CameraPage({ params }: PageProps<"/event/[slug]/camera">) {
  const { slug } = await params;
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 grid place-items-center bg-ink">
          <Loader2 className="size-8 animate-spin text-white/70" aria-label="Memuat kamera" />
        </div>
      }
    >
      <CameraScreen slug={slug} />
    </Suspense>
  );
}
