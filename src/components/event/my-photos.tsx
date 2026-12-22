"use client";

import { Camera, ChevronLeft, ImageOff, Trash2 } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { browser } from "react-dom";
import { UploadTray, useUploads } from "@/components/camera/upload-tray";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { toast } from "@/components/ui/toast";
import { api, ClientApiError, errorMessage } from "@/lib/client/api";
import { guestUploads } from "@/lib/client/guest-uploads";
import type { GuestPhoto } from "@/lib/types";
import { useGuest } from "./use-guest";

const timeFmt = new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" });

export function MyPhotos({ slug }: { slug: string }) {
  use(browser("The guest session is stored in localStorage."));
  const { session, me, setMe, error, reload, authLost } = useGuest(slug);
  const [target, setTarget] = useState<GuestPhoto | null>(null);
  const [busy, setBusy] = useState(false);

  const queue = session ? guestUploads(slug, session) : null;
  const uploads = useUploads(queue);
  useEffect(() => {
    if (!queue) return;
    const offDone = queue.on("done", () => void reload());
    const offAuth = queue.on("authLost", authLost);
    return () => {
      offDone();
      offAuth();
    };
  }, [queue, reload, authLost]);

  async function remove() {
    if (!target || !session) return;
    setBusy(true);
    try {
      await api(`/api/events/${slug}/me/photos/${target.id}`, { method: "DELETE", token: session.token });
      setMe((m) => ({ ...m, used: Math.max(0, m.used - 1), photos: m.photos.filter((p) => p.id !== target.id) }));
      toast.success("Foto dihapus dari album.");
      setTarget(null);
    } catch (e) {
      if (e instanceof ClientApiError && e.code === "unauthorized") authLost();
      else toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!session || !queue) return null;

  return (
    <>
      <header className="flex items-center justify-between py-5">
        <Link href={`/event/${slug}/camera`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-white/80">
          <ChevronLeft className="size-4" aria-hidden /> Kamera
        </Link>
        <span className="text-sm text-white/60">{session.displayName}</span>
      </header>

      <h1 className="display text-6xl">Foto saya</h1>
      {me && (
        <p className="mt-3 text-white/70">
          {me.used} dari {me.event.max_photos_per_guest} jepretan terpakai. Foto berlabel <strong>Tayang</strong> sudah ada di galeri bersama.
        </p>
      )}

      {uploads.length > 0 && (
        <div className="mt-6">
          <UploadTray items={uploads} queue={queue} />
        </div>
      )}

      {error && !me ? (
        <div className="mt-10 text-center">
          <p className="text-white/80">{error}</p>
          <button type="button" className="btn btn-primary mt-4" onClick={() => void reload()}>
            Coba lagi
          </button>
        </div>
      ) : !me ? (
        <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="skeleton aspect-[3/4] rounded-2xl" />
          ))}
        </div>
      ) : me.photos.length === 0 ? (
        <div className="mt-12 rounded-3xl border border-dashed border-white/20 p-8 text-center">
          <p className="font-semibold">Belum ada foto.</p>
          <p className="mt-1 text-sm text-white/60">Jepretan yang berhasil terkirim akan muncul di sini.</p>
          <Link href={`/event/${slug}/camera`} className="btn btn-primary mt-6">
            <Camera className="size-4" aria-hidden /> Mulai memotret
          </Link>
        </div>
      ) : (
        <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {me.photos.map((p) => (
            <li key={p.id} className="relative overflow-hidden rounded-2xl bg-white/5">
              {p.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- storage URL
                <img src={p.thumbUrl} alt={`Foto ${timeFmt.format(new Date(p.capturedAt))}`} loading="lazy" className="aspect-[3/4] w-full object-cover" />
              ) : (
                <div className="grid aspect-[3/4] place-items-center text-white/40">
                  <ImageOff className="size-6" aria-hidden />
                </div>
              )}
              <div className="absolute inset-x-0 top-0 flex items-start justify-between p-2">
                <StatusBadge status={p.status} />
                <button
                  type="button"
                  onClick={() => setTarget(p)}
                  className="glass grid size-10 place-items-center rounded-full"
                  aria-label="Hapus foto ini"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-10 text-xs leading-relaxed text-white/50">
        Ingin fotomu dihapus tapi tidak bisa mengakses perangkat ini lagi? Hubungi panitia dokumentasi dengan menyebutkan nama tampilanmu.
      </p>

      <ConfirmDialog
        open={!!target}
        title="Hapus foto ini?"
        body="Foto akan dihapus permanen dari album dan penyimpanan. Jatah jepretanmu kembali bertambah satu."
        confirmLabel="Hapus"
        tone="danger"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setTarget(null)}
      />
    </>
  );
}
