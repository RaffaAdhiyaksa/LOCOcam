"use client";

import { ArrowRight, Download, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { StatusBadge } from "@/components/ui/status-badge";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useRemote } from "@/lib/client/use-remote";
import { exportZip, type ExportFile } from "@/lib/client/zip-export";
import { STORAGE_BUDGET_BYTES } from "@/lib/config";
import type { AdminActivity, AdminEvent, AdminStats, PhotoStatus } from "@/lib/types";
import { PageTitle, useAdmin } from "./admin-shell";

interface Overview {
  event: AdminEvent;
  stats: AdminStats;
  activity: AdminActivity[];
  recent: { id: string; status: PhotoStatus; guestName: string; createdAt: string; thumbUrl: string | null }[];
}

const ACTION_LABEL: Record<string, string> = {
  "photo.approve": "Menyetujui foto",
  "photo.reject": "Menolak foto",
  "photo.delete": "Menghapus foto",
  "event.update": "Mengubah pengaturan",
};

const STATUS_LABEL = { upcoming: "Belum mulai", live: "Berlangsung", ended: "Selesai" } as const;
const REVEAL_LABEL = { live: "Langsung", after_event: "Setelah acara", scheduled: "Terjadwal" } as const;

const relTime = new Intl.RelativeTimeFormat("id-ID", { numeric: "auto" });
function ago(iso: string) {
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (Math.abs(s) < 60) return relTime.format(s, "second");
  if (Math.abs(s) < 3600) return relTime.format(Math.round(s / 60), "minute");
  if (Math.abs(s) < 86400) return relTime.format(Math.round(s / 3600), "hour");
  return relTime.format(Math.round(s / 86400), "day");
}

export function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function Dashboard() {
  const { request } = useAdmin();
  const fetchOverview = useCallback(() => request<Overview>("/api/admin/overview"), [request]);
  const { data, error, reload: load } = useRemote("overview", fetchOverview);
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  async function runExport() {
    setExporting({ done: 0, total: 0 });
    try {
      const { files } = await request<{ files: ExportFile[] }>("/api/admin/export");
      if (files.length === 0) {
        toast.error("Belum ada foto tayang untuk diunduh.");
        return;
      }
      setExporting({ done: 0, total: files.length });
      await exportZip(files, (done, total) => setExporting({ done, total }));
      toast.success(`${files.length} foto berhasil diekspor.`);
    } catch (e) {
      toast.error(e instanceof Error && e.message.startsWith("download_failed") ? "Sebagian foto gagal diunduh. Coba lagi." : errorMessage(e));
    } finally {
      setExporting(null);
    }
  }

  if (error && !data) {
    return (
      <div role="alert" className="rounded-2xl border border-white/15 p-8 text-center">
        <p>{error}</p>
        <button type="button" className="btn btn-primary mt-4" onClick={() => void load()}>
          <RefreshCw className="size-4" aria-hidden /> Coba lagi
        </button>
      </div>
    );
  }
  if (!data) return <div className="skeleton h-96 rounded-3xl" aria-busy="true" />;

  const { stats, event } = data;
  const usage = stats.storage_bytes / STORAGE_BUDGET_BYTES;
  const meterColor = usage >= 0.9 ? "bg-hotpink" : usage >= 0.7 ? "bg-ember" : "bg-electric";

  return (
    <>
      <PageTitle eyebrow={event.name} title="Dashboard">
        <Link href="/admin/settings" className="text-sm text-white/70 underline underline-offset-4 hover:text-white">
          {STATUS_LABEL[event.event_status]} · Unggahan {event.guest_upload_enabled && event.event_status === "live" ? "dibuka" : "ditutup"} ·
          Reveal {REVEAL_LABEL[event.reveal_mode].toLowerCase()}
        </Link>
      </PageTitle>

      <dl className="grid grid-cols-2 border-y border-white/15 sm:grid-cols-3 lg:grid-cols-5">
        {(
          [
            ["Tamu", stats.guests, "text-white"],
            ["Total foto", stats.photos, "text-white"],
            ["Menunggu", stats.pending, "text-festival"],
            ["Tayang", stats.approved, "text-electric"],
            ["Ditolak", stats.rejected, "text-hotpink"],
          ] as const
        ).map(([label, value, color]) => (
          <div key={label} className="border-white/10 py-5 pr-4 sm:[&:not(:first-child)]:border-l sm:[&:not(:first-child)]:pl-5">
            <dt className="eyebrow text-white/50">{label}</dt>
            <dd className={`display mt-2 text-5xl tabular-nums ${color}`}>{value.toLocaleString("id-ID")}</dd>
          </div>
        ))}
      </dl>

      <section className="mt-10" aria-labelledby="storage-title">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="storage-title" className="font-bold">
            Penyimpanan
          </h2>
          <p className="text-sm text-white/70 tabular-nums">
            {formatBytes(stats.storage_bytes)} dari {formatBytes(STORAGE_BUDGET_BYTES)} (Supabase Free)
          </p>
        </div>
        <div
          className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/10"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(usage * 100)}
          aria-label="Pemakaian penyimpanan"
        >
          <div className={`h-full ${meterColor}`} style={{ width: `${Math.min(100, usage * 100)}%` }} />
        </div>
        {usage >= 0.7 && (
          <p className="mt-2 text-sm text-ember">
            Penyimpanan hampir penuh. Pertimbangkan menurunkan jatah foto per tamu atau menghapus foto yang ditolak.
          </p>
        )}
      </section>

      <div className="mt-12 grid gap-12 xl:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="recent-title">
          <div className="flex items-baseline justify-between">
            <h2 id="recent-title" className="font-bold">
              Unggahan terbaru
            </h2>
            <Link href="/admin/photos" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-festival">
              Moderasi <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          {data.recent.length === 0 ? (
            <p className="mt-4 text-sm text-white/60">Belum ada unggahan.</p>
          ) : (
            <ul className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-8 xl:grid-cols-4">
              {data.recent.map((p) => (
                <li key={p.id} className="relative overflow-hidden rounded-lg bg-white/5" title={`${p.guestName} · ${ago(p.createdAt)}`}>
                  {p.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- storage URL
                    <img src={p.thumbUrl} alt={`Foto oleh ${p.guestName}`} className="aspect-square w-full object-cover" />
                  ) : (
                    <div className="aspect-square" />
                  )}
                  <StatusBadge status={p.status} className="absolute bottom-1 left-1" />
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="activity-title">
          <h2 id="activity-title" className="font-bold">
            Aktivitas panitia
          </h2>
          {data.activity.length === 0 ? (
            <p className="mt-4 text-sm text-white/60">Belum ada aktivitas.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/10">
              {data.activity.map((a) => (
                <li key={a.id} className="flex justify-between gap-4 py-2.5 text-sm">
                  <span>{ACTION_LABEL[a.action] ?? a.action}</span>
                  <span className="shrink-0 text-white/50">{ago(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-12 border-t border-white/15 pt-8" aria-labelledby="export-title">
        <h2 id="export-title" className="font-bold">
          Unduh dokumentasi
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-white/60">
          Semua foto tayang diunduh langsung dari CDN dan dikemas menjadi ZIP di browser ini (dipecah per ±150 MB). Gunakan laptop dengan koneksi stabil;
          setiap ekspor memakai kuota egress sebesar total ukuran foto.
        </p>
        <button type="button" className="btn btn-primary mt-4" onClick={() => void runExport()} disabled={!!exporting || stats.approved === 0}>
          {exporting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
          {exporting ? (exporting.total ? `Mengunduh ${exporting.done}/${exporting.total}` : "Menyiapkan…") : `Ekspor ${stats.approved} foto (ZIP)`}
        </button>
      </section>
    </>
  );
}
