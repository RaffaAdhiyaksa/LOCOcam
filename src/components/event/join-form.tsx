"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useState, type FormEvent } from "react";
import { browser } from "react-dom";
import { api, errorMessage } from "@/lib/client/api";
import { clearGuestSession, readGuestSession, saveGuestSession, type GuestSession } from "@/lib/client/guest-session";

const MAX_NAME = 40;

export function JoinForm({ slug }: { slug: string }) {
  use(browser("The guest session is stored in localStorage."));
  const router = useRouter();
  const [existing, setExisting] = useState<GuestSession | null>(() => readGuestSession(slug));
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = name.replace(/\s+/g, " ").trim();
  const length = [...trimmed].length;
  const valid = length > 0 && length <= MAX_NAME && consent;
  const camera = `/event/${slug}/camera`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ token: string; guest: { id: string; displayName: string } }>(`/api/events/${slug}/guests`, {
        body: { displayName: trimmed, consent: true },
      });
      const saved = saveGuestSession(slug, { token: res.token, guestId: res.guest.id, displayName: res.guest.displayName });
      if (!saved) {
        setError("Browser ini memblokir penyimpanan situs. Matikan mode privat/penyamaran lalu coba lagi.");
        return;
      }
      router.replace(camera);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (existing) {
    return (
      <section className="mt-10">
        <h1 className="display text-6xl break-words">Halo, {existing.displayName}</h1>
        <p className="mt-4 leading-relaxed text-white/70">Sesi kamu masih tersimpan di perangkat ini. Sisa jepretanmu tetap terhitung.</p>
        <div className="mt-8 flex flex-col gap-3">
          <Link href={camera} className="btn btn-primary min-h-14 text-base">
            Lanjut ke kamera
            <ArrowRight className="size-5" aria-hidden />
          </Link>
          <Link href={`/event/${slug}/my-photos`} className="btn btn-ghost min-h-14">
            Lihat foto saya
          </Link>
          <button
            type="button"
            className="mt-2 min-h-11 text-sm text-white/60 underline underline-offset-4 hover:text-white"
            onClick={() => {
              clearGuestSession(slug);
              setExisting(null);
            }}
          >
            Bukan {existing.displayName}? Gabung dengan nama lain
          </button>
        </div>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="mt-10" noValidate>
      <h1 className="display text-6xl">Siapa namamu?</h1>
      <p className="mt-3 text-white/70">Nama ini tampil bersama setiap foto yang kamu kirim.</p>

      <label htmlFor="displayName" className="mt-8 block text-sm font-semibold">
        Nama tampilan
      </label>
      <input
        id="displayName"
        className="field mt-2"
        autoComplete="nickname"
        autoCapitalize="words"
        enterKeyHint="go"
        placeholder="mis. Raka — Divisi Acara"
        value={name}
        maxLength={MAX_NAME + 10}
        onChange={(e) => setName(e.target.value)}
        aria-describedby="name-count"
        aria-invalid={length > MAX_NAME}
      />
      <p id="name-count" className={`mt-1.5 text-right text-xs tabular-nums ${length > MAX_NAME ? "text-hotpink" : "text-white/50"}`}>
        {length}/{MAX_NAME}
      </p>

      <section aria-labelledby="privacy-title" className="mt-6 rounded-2xl border border-white/15 p-5">
        <h2 id="privacy-title" className="text-sm font-bold">
          Sebelum mulai
        </h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-white/75 marker:text-white/40">
          <li>Foto yang kamu kirim tampil di album bersama dan bisa diunduh peserta lain.</li>
          <li>Hanya kamera yang dipakai. Tanpa mikrofon, tanpa lokasi.</li>
          <li>Fotomu bisa kamu hapus sendiri di &ldquo;Foto saya&rdquo;.</li>
        </ul>
        <label className="mt-4 flex min-h-11 cursor-pointer items-start gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-festival"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
          />
          Saya mengerti dan setuju fotoku ditampilkan di album bersama.
        </label>
      </section>

      {error && (
        <p role="alert" className="mt-4 text-sm font-medium text-hotpink">
          {error}
        </p>
      )}

      <button type="submit" className="btn btn-primary mt-6 min-h-14 w-full text-base" disabled={!valid || busy}>
        {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : null}
        Masuk ke kamera
      </button>
    </form>
  );
}
