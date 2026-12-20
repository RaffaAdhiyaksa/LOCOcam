"use client";

import { Copy, Download, TriangleAlert } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "@/components/ui/toast";
import { EVENT_SLUG } from "@/lib/config";
import { PageTitle } from "./admin-shell";

const QR_OPTIONS = { margin: 2, errorCorrectionLevel: "M", color: { dark: "#210D35", light: "#FFFFFF" } } as const;

function download(href: string, filename: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.click();
}

/** Static QR to the permanent event URL. Generated locally; nothing expires. */
export function QrPanel() {
  const base = (process.env.NEXT_PUBLIC_APP_URL || window.location.origin).replace(/\/+$/, "");
  const url = `${base}/event/${EVENT_SLUG}`;
  const isLocal = /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(base);
  const [png, setPng] = useState<string | null>(null);
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([QRCode.toDataURL(url, { ...QR_OPTIONS, width: 1600 }), QRCode.toString(url, { ...QR_OPTIONS, type: "svg" })]).then(
      ([p, s]) => {
        if (cancelled) return;
        setPng(p);
        setSvg(s);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [url]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Tautan acara disalin.");
    } catch {
      toast.error("Tidak bisa menyalin otomatis. Salin tautan secara manual.");
    }
  }

  return (
    <>
      <PageTitle eyebrow="Akses peserta" title="QR acara" />
      {isLocal && (
        <p className="mb-6 flex items-start gap-2 rounded-xl border border-ember/50 px-4 py-3 text-sm text-ember">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          QR ini menunjuk ke alamat lokal. Set NEXT_PUBLIC_APP_URL ke domain produksi sebelum mencetak.
        </p>
      )}
      <div className="grid gap-8 md:grid-cols-[minmax(0,22rem)_1fr] md:items-start">
        <div className="rounded-3xl bg-white p-5">
          {png ? (
            // eslint-disable-next-line @next/next/no-img-element -- generated data URL
            <img src={png} alt={`Kode QR menuju ${url}`} className="aspect-square w-full" />
          ) : (
            <div className="aspect-square animate-pulse rounded-xl bg-midnight/10" />
          )}
        </div>
        <div>
          <p className="eyebrow text-white/50">Tautan permanen</p>
          <p className="mt-2 font-mono text-sm break-all">{url}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" disabled={!png} onClick={() => png && download(png, "insight-memory-qr.png")}>
              <Download className="size-4" aria-hidden /> PNG
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={!svg}
              onClick={() => {
                if (!svg) return;
                const href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
                download(href, "insight-memory-qr.svg");
                setTimeout(() => URL.revokeObjectURL(href), 5000);
              }}
            >
              <Download className="size-4" aria-hidden /> SVG
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => void copy()}>
              <Copy className="size-4" aria-hidden /> Salin tautan
            </button>
          </div>
          <p className="mt-6 max-w-md text-sm leading-relaxed text-white/60">
            Gunakan SVG untuk cetak besar (banner, standee). Uji pindai dari beberapa ponsel sebelum dicetak massal.
          </p>
        </div>
      </div>
    </>
  );
}
