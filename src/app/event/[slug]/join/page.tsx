import type { Metadata } from "next";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { JoinForm } from "@/components/event/join-form";

export const metadata: Metadata = { title: "Gabung" };

export default async function JoinPage({ params }: PageProps<"/event/[slug]/join">) {
  const { slug } = await params;
  return (
    <div className="pt-safe pb-safe mx-auto flex min-h-dvh max-w-md flex-col px-5">
      <header className="py-5">
        <Wordmark href={`/event/${slug}`} />
      </header>
      <main className="flex-1 pb-10">
        <Suspense fallback={<div className="skeleton mt-10 h-72 rounded-3xl" />}>
          <JoinForm slug={slug} />
        </Suspense>
      </main>
    </div>
  );
}
