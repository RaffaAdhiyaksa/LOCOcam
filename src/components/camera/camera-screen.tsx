"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Camera, ChevronLeft, ImagePlus, Images, Loader2, RefreshCw, SwitchCamera } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { browser } from "react-dom";
import { useGuest } from "@/components/event/use-guest";
import { toast } from "@/components/ui/toast";
import { BUCKET_PENDING } from "@/lib/config";
import { api, ClientApiError } from "@/lib/client/api";
import { captureFrame, processFile, type ProcessedImage } from "@/lib/client/image";
import { publicSupabase } from "@/lib/client/supabase";
import { UploadQueue } from "@/lib/client/upload-queue";
import type { PrepareUploadResponse } from "@/lib/types";
import { UploadTray } from "./upload-tray";
import { CAMERA_ERROR_TEXT, useCamera } from "./use-camera";

interface Review {
  image: ProcessedImage;
  url: string;
}

export function CameraScreen({ slug }: { slug: string }) {
  use(browser("Camera, guest session and uploads exist only in the browser."));
  const { session, me, setMe, error: meError, reload, authLost } = useGuest(slug);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cam = useCamera(videoRef);
  const [review, setReview] = useState<Review | null>(null);
  const [processing, setProcessing] = useState(false);
  const [flash, setFlash] = useState(0);
  const galleryInput = useRef<HTMLInputElement>(null);
  const nativeCameraInput = useRef<HTMLInputElement>(null);

  const [queue] = useState(
    () =>
      new UploadQueue(
        {
          prepare: (key, image) =>
            api<PrepareUploadResponse>(`/api/events/${slug}/uploads`, {
              token: session?.token,
              body: {
                idempotencyKey: key,
                fileSize: image.blob.size,
                thumbSize: image.thumb.size,
                width: image.width,
                height: image.height,
                capturedAt: image.capturedAt,
              },
            }),
          upload: async (target, blob) => {
            const { error } = await publicSupabase()
              .storage.from(BUCKET_PENDING)
              .uploadToSignedUrl(target.path, target.token, blob, {
                contentType: "image/jpeg",
                cacheControl: "86400",
                upsert: true,
              });
            if (error) throw new ClientApiError("storage", "Foto gagal terunggah. Periksa koneksimu.", 0);
          },
          complete: async (photoId) => {
            await api(`/api/events/${slug}/uploads/${photoId}/complete`, { method: "POST", token: session?.token });
          },
        },
        { onRemove: (item) => item.preview && URL.revokeObjectURL(item.preview) },
      ),
  );

  useEffect(() => {
    const offDone = queue.on("done", () => {
      // Count the verified photo right away; the reload reconciles with the server.
      setMe((m) => ({ ...m, used: m.used + 1 }));
      void reload();
    });
    const offAuth = queue.on("authLost", authLost);
    return () => {
      offDone();
      offAuth();
    };
  }, [queue, setMe, reload, authLost]);
  const items = useSyncExternalStore(queue.subscribe, queue.getSnapshot, queue.getSnapshot);

  // Never lose captures silently: warn before leaving mid-upload, retry when back online.
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (queue.busy) e.preventDefault();
    };
    const online = () => queue.retryAllFailed();
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("online", online);
    };
  }, [queue]);

  useEffect(() => {
    if (!review) return;
    return () => URL.revokeObjectURL(review.url);
  }, [review]);

  if (!session) return null; // useGuest is redirecting to join

  const event = me?.event;
  const max = event?.max_photos_per_guest ?? 0;
  const remaining = me ? Math.max(0, max - me.used - queue.pendingCount) : null;
  const uploadsOpen = event?.uploads_open ?? false;
  const canShoot = cam.state.kind === "live" && !review && !processing && uploadsOpen && (remaining ?? 0) > 0;
  const lastThumb = items.at(-1)?.preview ?? me?.photos[0]?.thumbUrl ?? null;

  async function shoot() {
    const video = videoRef.current;
    if (!canShoot || !video) return;
    setFlash((f) => f + 1);
    navigator.vibrate?.(12);
    setProcessing(true);
    try {
      const image = await captureFrame(video, cam.facing === "user");
      setReview({ image, url: URL.createObjectURL(image.blob) });
    } catch {
      toast.error("Gagal mengambil gambar. Coba lagi.");
    } finally {
      setProcessing(false);
    }
  }

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!uploadsOpen || (remaining ?? 0) <= 0) return;
    setProcessing(true);
    try {
      const image = await processFile(file);
      setReview({ image, url: URL.createObjectURL(image.blob) });
    } catch {
      toast.error("File ini tidak bisa dibaca sebagai foto. Pilih foto JPEG/PNG/HEIC lain.");
    } finally {
      setProcessing(false);
    }
  }

  function confirm() {
    if (!review) return;
    queue.add(review.image, URL.createObjectURL(review.image.thumb));
    setReview(null); // effect cleanup revokes the review URL
  }

  const blocked = me && (!uploadsOpen || remaining === 0);

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-ink select-none">
      {/* Live viewfinder (always mounted so the stream has somewhere to go) */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        aria-label="Pratinjau kamera"
        className={`absolute inset-0 size-full object-cover transition-opacity duration-300 ${
          cam.state.kind === "live" && !review ? "opacity-100" : "opacity-0"
        } ${cam.facing === "user" ? "-scale-x-100" : ""}`}
      />

      {review && (
        // eslint-disable-next-line @next/next/no-img-element -- local object URL
        <img src={review.url} alt="Hasil jepretan" className="absolute inset-0 size-full bg-ink object-contain" />
      )}

      <AnimatePresence>
        {flash > 0 && (
          <motion.div
            key={flash}
            className="pointer-events-none absolute inset-0 bg-white"
            initial={{ opacity: 0.85 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
          />
        )}
      </AnimatePresence>

      {/* Top bar */}
      <div className="pt-safe relative z-10">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          <Link
            href={`/event/${slug}`}
            className="glass grid size-11 place-items-center rounded-full"
            aria-label="Kembali ke beranda acara"
          >
            <ChevronLeft className="size-5" aria-hidden />
          </Link>

          <div className="glass flex items-baseline gap-2 rounded-full px-4 py-2" aria-live="polite">
            {remaining === null ? (
              <span className="skeleton h-5 w-16 rounded" />
            ) : (
              <>
                <span className="display text-2xl text-festival tabular-nums">{String(remaining).padStart(2, "0")}</span>
                <span className="eyebrow text-white/70">/ {max} tersisa</span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={cam.flip}
            disabled={cam.state.kind !== "live" || !cam.canSwitch || !!review}
            className="glass grid size-11 place-items-center rounded-full disabled:opacity-35"
            aria-label="Ganti kamera depan/belakang"
          >
            <SwitchCamera className="size-5" aria-hidden />
          </button>
        </div>
      </div>

      {/* Centre: states other than a live viewfinder */}
      <div className="relative z-10 flex flex-1 items-center justify-center px-6">
        {meError && !me ? (
          <Panel title="Tidak bisa memuat data" body={meError}>
            <button type="button" className="btn btn-primary" onClick={() => void reload()}>
              <RefreshCw className="size-4" aria-hidden /> Coba lagi
            </button>
          </Panel>
        ) : blocked && !review ? (
          uploadsOpen ? (
            <Panel title="Rol filmmu sudah habis!" body="Semua jepretanmu sudah terpakai. Lihat hasilnya dan kenangan peserta lain di galeri.">
              <Link href={`/event/${slug}/gallery`} className="btn btn-primary">
                <Images className="size-4" aria-hidden /> Buka galeri
              </Link>
              <Link href={`/event/${slug}/my-photos`} className="btn btn-ghost">
                Foto saya
              </Link>
            </Panel>
          ) : (
            <Panel
              title={event?.event_status === "upcoming" ? "Kamera belum dibuka" : "Unggahan ditutup"}
              body={
                event?.event_status === "upcoming"
                  ? "Panitia akan membuka kamera saat acara dimulai. Simpan halaman ini dan kembali nanti."
                  : "Panitia sedang menutup unggahan. Terima kasih sudah ikut mengabadikan momen!"
              }
            >
              <Link href={`/event/${slug}/gallery`} className="btn btn-primary">
                <Images className="size-4" aria-hidden /> Buka galeri
              </Link>
            </Panel>
          )
        ) : review ? null : cam.state.kind === "idle" ? (
          <Panel title="Siap memotret?" body="Kami akan meminta izin kamera. Tidak ada mikrofon, tidak ada lokasi.">
            <button type="button" className="btn btn-primary min-h-14 px-7 text-base" onClick={() => void cam.start()}>
              <Camera className="size-5" aria-hidden /> Buka kamera
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => galleryInput.current?.click()}>
              <ImagePlus className="size-4" aria-hidden /> Pilih dari galeri
            </button>
          </Panel>
        ) : cam.state.kind === "starting" ? (
          <Loader2 className="size-8 animate-spin text-white/80" aria-label="Membuka kamera" />
        ) : cam.state.kind === "error" ? (
          <Panel title={CAMERA_ERROR_TEXT[cam.state.reason].title} body={CAMERA_ERROR_TEXT[cam.state.reason].body}>
            {cam.state.reason !== "unsupported" && cam.state.reason !== "not_found" && (
              <button type="button" className="btn btn-primary" onClick={() => void cam.start()}>
                <RefreshCw className="size-4" aria-hidden /> Coba lagi
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={() => nativeCameraInput.current?.click()}>
              <Camera className="size-4" aria-hidden /> Kamera bawaan HP
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => galleryInput.current?.click()}>
              <ImagePlus className="size-4" aria-hidden /> Pilih dari galeri
            </button>
          </Panel>
        ) : null}
        {processing && (
          <div className="absolute inset-0 grid place-items-center bg-ink/40">
            <Loader2 className="size-8 animate-spin" aria-label="Memproses foto" />
          </div>
        )}
      </div>

      {/* Upload status */}
      <div className="relative z-10 px-4 pb-3">
        <UploadTray items={items} queue={queue} />
      </div>

      {/* Bottom controls */}
      <div className="pb-safe relative z-10">
        {review ? (
          <div className="flex gap-3 px-4 pt-2 pb-5">
            <button type="button" className="btn glass min-h-14 flex-1 text-base" onClick={() => setReview(null)}>
              <RefreshCw className="size-5" aria-hidden /> Ulangi
            </button>
            <button type="button" className="btn btn-primary min-h-14 flex-1 text-base" onClick={confirm}>
              Kirim foto
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-[1fr_auto_1fr] items-center px-6 pt-2 pb-6">
            <Link
              href={`/event/${slug}/my-photos`}
              className="glass size-12 justify-self-start overflow-hidden rounded-xl"
              aria-label="Foto saya"
            >
              {lastThumb ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed or local URL
                <img src={lastThumb} alt="" className="size-full object-cover" />
              ) : (
                <Images className="m-auto mt-3 size-5 text-white/70" aria-hidden />
              )}
            </Link>

            <button
              type="button"
              onClick={() => void shoot()}
              disabled={!canShoot}
              aria-label="Ambil foto"
              className="group relative grid size-20 place-items-center rounded-full border-4 border-white/90 transition-transform active:scale-90 disabled:opacity-40"
            >
              <span className="size-[3.9rem] rounded-full bg-festival transition-transform group-active:scale-90" />
            </button>

            <button
              type="button"
              onClick={() => galleryInput.current?.click()}
              disabled={!!blocked || processing}
              className="glass grid size-12 place-items-center justify-self-end rounded-xl disabled:opacity-35"
              aria-label="Kirim dari galeri"
            >
              <ImagePlus className="size-5" aria-hidden />
            </button>
          </div>
        )}
      </div>

      <input ref={galleryInput} type="file" accept="image/*" className="hidden" onChange={pickFile} />
      <input ref={nativeCameraInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={pickFile} />
    </div>
  );
}

function Panel({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="glass w-full max-w-sm rounded-3xl p-6 text-center">
      <h1 className="display text-4xl">{title}</h1>
      <p className="mt-3 text-sm leading-relaxed text-white/75">{body}</p>
      <div className="mt-6 flex flex-col gap-3">{children}</div>
    </div>
  );
}
