"use client";

import { CircleHelp, X } from "lucide-react";
import { useEffect, useRef } from "react";

const SEEN_KEY = "insight-memory:how-to-seen";

const STEPS = [
  { title: "Scan & masukkan nama", body: "Tanpa aplikasi, tanpa akun. Cukup nama yang akan tampil di foto kamu." },
  {
    title: "Potret dari sudut pandangmu",
    body: "Mode BeReal memotret depan dan belakang sekaligus, Mode Biasa satu kamera. Jatahnya terbatas, jadi pilih momen terbaikmu.",
  },
  {
    title: "Temukan kenangan bersama",
    body: "Fotomu masuk ke album bersama yang bisa dilihat dan diunduh semua peserta.",
  },
];

/** "Cara ikut" popup: opens by itself on the first visit, and from the header button afterwards. */
export function HowToJoin() {
  const ref = useRef<HTMLDialogElement>(null);

  const open = () => {
    if (!ref.current?.open) ref.current?.showModal();
  };

  const dismiss = () => {
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      // storage blocked: the popup just shows again next visit
    }
    ref.current?.close();
  };

  useEffect(() => {
    const dialog = ref.current;
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      // ignore
    }
    if (!seen) open();
    return () => dialog?.close();
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold whitespace-nowrap text-white/80 hover:text-white"
      >
        <CircleHelp className="size-5 min-[360px]:size-4" aria-hidden />
        <span className="max-[359px]:sr-only">Cara ikut</span>
      </button>

      {/* Native <dialog>: focus trapping and Escape come with it. */}
      <dialog
        ref={ref}
        aria-labelledby="how-to-title"
        onCancel={dismiss}
        onClick={(e) => e.target === ref.current && dismiss()}
        className="m-auto max-h-[85dvh] w-[min(92vw,28rem)] rounded-3xl border border-white/15 bg-midnight p-0 text-white backdrop:bg-ink/80 backdrop:backdrop-blur-sm"
      >
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <p className="eyebrow pt-3 text-white/55">Cara ikut</p>
            <button
              type="button"
              onClick={dismiss}
              className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10 hover:bg-white/20"
              aria-label="Tutup"
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <h2 id="how-to-title" className="display mt-1 text-4xl">
            Satu acara, ratusan sudut pandang.
          </h2>
          <ol className="mt-5 divide-y divide-white/15 border-y border-white/15">
            {STEPS.map((step, i) => (
              <li key={step.title} className="grid grid-cols-[3rem_1fr] gap-3 py-4">
                <span className="display text-3xl text-festival">{String(i + 1).padStart(2, "0")}</span>
                <div>
                  <h3 className="font-bold">{step.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-white/70">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-5 text-center text-xs text-white/50">Created by Damadz</p>
        </div>
      </dialog>
    </>
  );
}
