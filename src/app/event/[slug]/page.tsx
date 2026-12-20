import { ArrowRight, Images } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Bloom, Hourglass, Sparkle } from "@/components/brand/ornaments";
import { Wordmark } from "@/components/brand/wordmark";
import { getPublicEvent } from "@/lib/server/photos";
import type { PublicEvent } from "@/lib/types";

export default async function EventLanding({ params }: PageProps<"/event/[slug]">) {
  const { slug } = await params;
  const base = `/event/${slug}`;

  return (
    <div className="relative isolate min-h-dvh overflow-hidden">
      <Backdrop />

      <header className="pt-safe relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Wordmark href={base} />
        <Link href={`${base}/gallery`} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white/80 hover:text-white">
          <Images className="size-4" aria-hidden />
          Galeri
        </Link>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8">
        <section className="grid items-center gap-6 pt-4 pb-14 md:grid-cols-[1.15fr_0.85fr] md:pt-10 md:pb-24">
          <div>
            <p className="eyebrow text-electric">Anniversary INSIGHT HIMA IF 2026</p>
            <h1 className="display mt-4 text-[clamp(3.6rem,17vw,8.5rem)]">
              <span className="block text-festival">Chase your</span>
              <span className="block text-festival">dreams!</span>
              <span className="block">
                Own your <span className="text-hotpink">story!</span>
              </span>
            </h1>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href={`${base}/join`} className="btn btn-primary min-h-14 px-7 text-base tracking-wide uppercase">
                Start capturing
                <ArrowRight className="size-5" aria-hidden />
              </Link>
              <Link href={`${base}/gallery`} className="btn btn-ghost min-h-14 px-7 text-base">
                Lihat galeri
              </Link>
            </div>

            <Suspense fallback={<LiveSkeleton />}>
              <LiveDetails slug={slug} />
            </Suspense>
          </div>

          <div className="relative mx-auto w-[min(78vw,22rem)] md:w-full md:max-w-sm">
            <Hourglass className="h-auto w-full drop-shadow-[0_30px_60px_rgba(240,75,154,0.25)]" />
            <Sparkle className="absolute top-[8%] -left-[6%]" size={26} />
            <Sparkle className="absolute top-[46%] -right-[4%]" color="#FFD34F" size={20} />
          </div>
        </section>

        <div className="rule" />

        <section className="grid gap-10 py-14 md:grid-cols-[0.8fr_1.2fr] md:py-20">
          <div>
            <p className="eyebrow text-hotpink">Cara ikut</p>
            <h2 className="display mt-3 text-5xl sm:text-6xl">Satu acara, ratusan sudut pandang.</h2>
          </div>
          <ol className="divide-y divide-white/15 border-y border-white/15">
            {STEPS.map((step, i) => (
              <li key={step.title} className="grid grid-cols-[3.5rem_1fr] gap-4 py-6">
                <span className="display text-4xl text-festival">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h3 className="text-lg font-bold">{step.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-white/70">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="pb-safe relative z-10 mx-auto flex max-w-6xl flex-col gap-2 px-5 pt-6 pb-10 text-sm text-white/55 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <span className="flex items-center gap-2">
          <Bloom petal="#F04B9A" size={18} />
          INSIGHT MEMORY — Every Moment, Every Perspective.
        </span>
        <span>HIMA Informatika · 2026</span>
      </footer>
    </div>
  );
}

const STEPS = [
  { title: "Scan & masukkan nama", body: "Tanpa aplikasi, tanpa akun. Cukup nama yang akan tampil di foto kamu." },
  {
    title: "Potret dari sudut pandangmu",
    body: "Seperti kamera sekali pakai: jumlah jepretan terbatas, jadi pilih momen terbaikmu.",
  },
  {
    title: "Temukan kenangan bersama",
    body: "Setelah dikurasi panitia, foto masuk ke album bersama yang bisa dilihat dan diunduh semua peserta.",
  },
];

async function LiveDetails({ slug }: { slug: string }) {
  await connection();
  let event: PublicEvent | null = null;
  try {
    event = await getPublicEvent(slug);
  } catch (e) {
    console.error("[landing] event unavailable", e);
  }
  if (!event) {
    return <p className="mt-8 text-sm text-white/60">Info acara sedang tidak tersedia. Coba muat ulang sebentar lagi.</p>;
  }
  return (
    <div className="mt-8 max-w-xl">
      {event.description && <p className="leading-relaxed text-white/80">{event.description}</p>}
      <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3 text-sm">
        <div>
          <dt className="eyebrow text-white/50">Status</dt>
          <dd className="mt-1">
            <StatusLabel status={event.event_status} />
          </dd>
        </div>
        <div>
          <dt className="eyebrow text-white/50">Kenangan tayang</dt>
          <dd className="mt-1 font-bold tabular-nums">{event.approved_count.toLocaleString("id-ID")} foto</dd>
        </div>
        <div>
          <dt className="eyebrow text-white/50">Jatah per orang</dt>
          <dd className="mt-1 font-bold tabular-nums">{event.max_photos_per_guest} jepretan</dd>
        </div>
      </dl>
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
  return (
    <div className="mt-8 max-w-xl space-y-3" aria-hidden>
      <div className="skeleton h-4 w-full rounded" />
      <div className="skeleton h-4 w-4/5 rounded" />
      <div className="skeleton mt-6 h-10 w-2/3 rounded" />
    </div>
  );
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
