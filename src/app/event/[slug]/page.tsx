import { ArrowRight, Images } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Bloom, Sparkle } from "@/components/brand/ornaments";
import { Wordmark } from "@/components/brand/wordmark";
import { HowToJoin } from "@/components/event/how-to-join";
import { getPublicEvent } from "@/lib/server/photos";
import type { PublicEvent } from "@/lib/types";

export default async function EventLanding({ params }: PageProps<"/event/[slug]">) {
  const { slug } = await params;
  const base = `/event/${slug}`;

  // One screen, no scrolling: the page is exactly the viewport tall and the logo takes whatever height is left.
  return (
    <div className="relative isolate flex h-dvh flex-col overflow-hidden">
      <Backdrop />

      <header className="pt-safe relative z-10 mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between px-5 py-3 sm:px-8 sm:py-5">
        <Wordmark href={base} />
        <nav className="flex items-center gap-3 sm:gap-5">
          <HowToJoin />
          <Link href={`${base}/gallery`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold whitespace-nowrap text-white/80 hover:text-white">
            <Images className="size-4" aria-hidden />
            Galeri
          </Link>
        </nav>
      </header>

      <main className="relative z-10 mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-5 sm:px-8 md:grid md:grid-cols-[1.1fr_0.9fr] md:items-center md:gap-10">
        <AnimatedLogo />

        <section className="shrink-0 pb-4 md:order-first md:pb-0">
          <p className="eyebrow text-electric">Anniversary INSIGHT HIMA IF 2026</p>
          <h1 className="display mt-2 text-[clamp(2rem,min(11vw,6.5dvh),6.5rem)] md:mt-4">
            <span className="block text-festival">Chase your dreams!</span>
            <span className="block">
              Own your <span className="text-hotpink">story!</span>
            </span>
          </h1>

          <Link href={`${base}/join`} className="btn btn-primary mt-4 min-h-14 w-full px-7 text-base tracking-wide uppercase sm:w-auto md:mt-8">
            Start capturing
            <ArrowRight className="size-5" aria-hidden />
          </Link>

          <Suspense fallback={<LiveSkeleton />}>
            <LiveDetails slug={slug} />
          </Suspense>
        </section>
      </main>

      <footer className="pb-safe relative z-10 mx-auto flex w-full max-w-6xl shrink-0 items-center justify-between gap-3 px-5 pt-1 pb-3 text-xs text-white/50 sm:px-8 sm:pb-5">
        <span className="hidden items-center gap-2 sm:flex">
          <Bloom petal="#F04B9A" size={16} />
          Anniversary INSIGHT 2026
        </span>
        <span className="mx-auto sm:mx-0">Created by Damadz</span>
      </footer>
    </div>
  );
}

/** The event hourglass: floats, breathes a glow, and turns over once per cycle (motion is off under reduced-motion). */
function AnimatedLogo() {
  return (
    <div className="relative min-h-0 flex-1 md:h-[min(78%,40rem)] md:flex-none">
      <div aria-hidden className="logo-glow absolute inset-[12%] rounded-full bg-hotpink/30 blur-3xl" />
      <div className="logo-float absolute inset-0">
        <div className="logo-turn absolute inset-0">
          <Image
            src="/logo-hourglass.webp"
            alt="Logo jam pasir Anniversary INSIGHT 2026"
            fill
            priority
            unoptimized
            sizes="(min-width: 768px) 40vw, 80vw"
            className="object-contain"
          />
        </div>
      </div>
      <Sparkle className="twinkle absolute top-[10%] left-[18%]" size={22} />
      <Sparkle className="twinkle absolute top-[55%] right-[16%] [animation-delay:1.2s]" color="#FFD34F" size={18} />
      <Sparkle className="twinkle absolute bottom-[12%] left-[26%] [animation-delay:2s]" color="#F04B9A" size={14} />
    </div>
  );
}

async function LiveDetails({ slug }: { slug: string }) {
  await connection();
  let event: PublicEvent | null = null;
  try {
    event = await getPublicEvent(slug);
  } catch (e) {
    console.error("[landing] event unavailable", e);
  }
  if (!event) {
    return <p className="mt-4 text-sm text-white/60 md:mt-8">Info acara sedang tidak tersedia. Coba muat ulang sebentar lagi.</p>;
  }
  return (
    <div className="mt-4 max-w-xl md:mt-8">
      {event.description && <p className="mb-4 hidden leading-relaxed text-white/80 md:line-clamp-3">{event.description}</p>}
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/70">
        <StatusLabel status={event.event_status} />
        <span aria-hidden>·</span>
        <span className="tabular-nums">{event.approved_count.toLocaleString("id-ID")} foto tayang</span>
        <span aria-hidden>·</span>
        <span className="tabular-nums">{event.max_photos_per_guest} jepretan/orang</span>
      </p>
    </div>
  );
}

function StatusLabel({ status }: { status: PublicEvent["event_status"] }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-2 font-bold text-electric">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-electric opacity-70" />
          <span className="relative inline-flex size-2 rounded-full bg-electric" />
        </span>
        Sedang berlangsung
      </span>
    );
  }
  return <span className="font-bold">{status === "upcoming" ? "Segera dimulai" : "Telah usai"}</span>;
}

function LiveSkeleton() {
  return <div className="skeleton mt-4 h-5 w-3/4 max-w-sm rounded md:mt-8" aria-hidden />;
}

/** Deliberate, sparse composition: two soft spotlights and a scatter of blooms at the edges. */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      <div className="absolute -top-40 right-[-20%] h-[38rem] w-[38rem] rounded-full bg-royal opacity-80 blur-[120px]" />
      <div className="absolute top-[60%] left-[-30%] h-[28rem] w-[28rem] rounded-full bg-hotpink/20 blur-[120px]" />
      <Bloom petal="#48C8D8" size={56} className="absolute top-[38%] -left-5 opacity-80" />
      <Bloom petal="#F58B24" size={34} className="absolute top-24 right-[42%] hidden opacity-70 md:block" />
    </div>
  );
}
