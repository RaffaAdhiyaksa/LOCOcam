"use client";

import { RefreshCw } from "lucide-react";
import { useEffect } from "react";

/** Last resort for guests: a way back instead of a blank page. A full reload also picks up a newer deployment. */
export default function ErrorPage({ error }: { error: unknown }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div className="max-w-sm">
        <h1 className="display text-5xl">Ada yang tersendat</h1>
        <p className="mt-4 leading-relaxed text-white/70">Halaman ini gagal dimuat. Muat ulang sebentar, fotomu yang sudah terkirim tetap aman.</p>
        <button type="button" className="btn btn-primary mt-6" onClick={() => window.location.reload()}>
          <RefreshCw className="size-4" aria-hidden /> Muat ulang
        </button>
      </div>
    </main>
  );
}
