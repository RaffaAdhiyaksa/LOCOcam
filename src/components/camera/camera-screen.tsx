"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeftRight, Camera, ChevronLeft, Images, Layers, Loader2, RefreshCw, SwitchCamera } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from "react";
import { browser } from "react-dom";
import { useGuest } from "@/components/event/use-guest";
import { toast } from "@/components/ui/toast";
import { BUCKET_PENDING } from "@/lib/config";
import { api, ClientApiError } from "@/lib/client/api";
import { encodePicture, fileToCanvas, grabFrame, release, type ProcessedImage } from "@/lib/client/image";
import { composeMemory } from "@/lib/client/memory-frame";
import { publicSupabase } from "@/lib/client/supabase";
import { UploadQueue } from "@/lib/client/upload-queue";
import type { PrepareUploadResponse } from "@/lib/types";
import { UploadTray } from "./upload-tray";
import { CAMERA_ERROR_TEXT, useCamera } from "./use-camera";

interface Review {
  image: ProcessedImage;
  url: string;
  /** The raw shots, kept so the guest can swap which one is big before sending. */
  main: HTMLCanvasElement;
  inset: HTMLCanvasElement | null;
  swapped: boolean;
  at: Date;
}

type ShotMode = "bereal" | "normal";
const MODE_KEY = "insight-camera-mode";

/** The guest's own last choice, or null if they never picked one. This screen renders in the browser only. */
function readSavedMode(): ShotMode | null {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === "bereal" || v === "normal" ? v : null;
  } catch {
    return null;
  }
}

const MODE_TEXT: Record<ShotMode, string> = {
  bereal: "Foto depan + belakang dalam satu momen",
  normal: "Ambil satu foto dari kamera aktif",
};

/** Resolves once the video has painted a fresh frame (or after a short timeout where that is not observable). */
function nextFrame(video: HTMLVideoElement) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 500);
    video.requestVideoFrameCallback?.(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Time for the newly opened camera to settle its exposure and focus before the second shot. */
const SECOND_SHOT_DELAY_MS = 900;

export function CameraScreen({ slug }: { slug: string }) {
  use(browser("Camera, guest session and uploads exist only in the browser."));
  const { session, me, setMe, error: meError, reload, authLost } = useGuest(slug);

  const videoRef = useRef<HTMLVideoElement>(null);
  const cam = useCamera(videoRef);
  const [review, setReview] = useState<Review | null>(null);
  const [processing, setProcessing] = useState(false);
  const [secondShot, setSecondShot] = useState(false);
  const [savedMode, setSavedMode] = useState<ShotMode | null>(readSavedMode);
  const [flash, setFlash] = useState(0);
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
            await api(`/api/events/${slug}/uploads/${photoId}/complete`, {
              method: "POST",
              token: session?.token,
            });
          },
        },
        {
          onRemove: (item) => item.preview && URL.revokeObjectURL(item.preview),
        },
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

  // Free the raw shots once this capture is sent or retaken (a swap keeps the same shots).
  const shotMain = review?.main;
  const shotInset = review?.inset;
  useEffect(() => {
    return () => {
      if (shotMain) release(shotMain);
      if (shotInset) release(shotInset);
    };
  }, [shotMain, shotInset]);

  if (!session) return null; // useGuest is redirecting to join

  const event = me?.event;
  const max = event?.max_photos_per_guest ?? 0;
  const remaining = me ? Math.max(0, max - me.used - queue.pendingCount) : null;
  const uploadsOpen = event?.uploads_open ?? false;
  // Before the event (or after uploads close) the camera still works as a try-out; only sending is locked.
  const canShoot = cam.state.kind === "live" && !review && !processing && (remaining ?? 0) > 0;
  const lastThumb = items.at(-1)?.preview ?? me?.photos[0]?.thumbUrl ?? null;

  // The number of cameras is only known once one has been opened; until then the saved choice stands.
  const cameraKnown = cam.state.kind === "live" || cam.state.kind === "covered";
  const dualCapable = cam.cameraCount() > 1;
  const mode: ShotMode = cameraKnown && !dualCapable ? "normal" : (savedMode ?? "bereal");

  function chooseMode(next: ShotMode) {
    setSavedMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // storage blocked: the choice still applies for this visit
    }
  }

  /** Bakes the shots into the watermarked memory picture and shows it for review. */
  async function showReview(main: HTMLCanvasElement, inset: HTMLCanvasElement | null, at: Date, swapped = false) {
    const [big, small] = swapped && inset ? [inset, main] : [main, inset];
    const composed = await composeMemory(big, small, {
      name: session?.displayName ?? "",
      at,
    });
    try {
      const image = await encodePicture(composed);
      setReview({
        image,
        url: URL.createObjectURL(image.blob),
        main,
        inset,
        swapped,
        at,
      });
    } finally {
      release(composed);
    }
  }

  /**
   * One tap, two cameras: the camera in view shoots first, then the other one (if the device has
   * two) shoots a moment later. The back camera becomes the big picture and the selfie the inset.
   */
  async function shoot() {
    const video = videoRef.current;
    if (!canShoot || !video) return;
    setFlash((f) => f + 1);
    navigator.vibrate?.(12);
    setProcessing(true);
    const at = new Date();
    const firstFacing = cam.facingNow();
    let first: HTMLCanvasElement | null = null;
    let second: HTMLCanvasElement | null = null;
    try {
      first = grabFrame(video, firstFacing === "user");
      if (mode === "bereal" && cam.cameraCount() > 1) {
        const other = firstFacing === "user" ? "environment" : "user";
        setSecondShot(true);
        if (await cam.switchTo(other)) {
          await new Promise((r) => setTimeout(r, SECOND_SHOT_DELAY_MS));
          await nextFrame(video);
          setFlash((f) => f + 1);
          navigator.vibrate?.(12);
          try {
            second = grabFrame(video, other === "user");
          } catch {
            second = null; // keep the first shot on its own
          }
        }
        setSecondShot(false);
        void cam.start(firstFacing); // back to where the guest was aiming
      }
      const [main, inset] = second && firstFacing === "user" ? [second, first] : [first, second];
      await showReview(main, inset, at);
    } catch {
      if (first) release(first);
      if (second) release(second);
      toast.error("Gagal mengambil gambar. Coba lagi.");
    } finally {
      setSecondShot(false);
      setProcessing(false);
    }
  }

  async function swapShots() {
    if (!review?.inset || processing) return;
    setProcessing(true);
    try {
      await showReview(review.main, review.inset, review.at, !review.swapped);
    } catch {
      toast.error("Gagal menukar foto. Coba lagi.");
    } finally {
      setProcessing(false);
    }
  }

  async function pickFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if ((remaining ?? 0) <= 0) return;
    setProcessing(true);
    try {
      await showReview(await fileToCanvas(file), null, new Date());
    } catch {
      toast.error("File ini tidak bisa dibaca sebagai foto. Pilih foto JPEG/PNG/HEIC lain.");
    } finally {
      setProcessing(false);
    }
  }

  function confirm() {
    if (!review || !uploadsOpen) return;
    queue.add(review.image, URL.createObjectURL(review.image.thumb));
    setReview(null); // effect cleanup revokes the review URL
  }

  const quotaDone = !!me && uploadsOpen && remaining === 0;
  const tryOut = !!me && !uploadsOpen;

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
                <span className="display text-2xl text-festival tabular-nums">
                  {String(remaining).padStart(2, "0")}
                </span>
                <span className="eyebrow text-white/70">/ {max} tersisa</span>
              </>
            )}
          </div>

          {review?.inset ? (
            <button
              type="button"
              onClick={() => void swapShots()}
              disabled={processing}
              className="glass grid size-11 place-items-center rounded-full disabled:opacity-35"
              aria-label="Tukar foto besar dan kecil"
            >
              <ArrowLeftRight className="size-5" aria-hidden />
            </button>
          ) : (
            <span className="size-11" aria-hidden />
          )}
        </div>
      </div>

      {tryOut && (
        <p
          className="glass relative z-10 mx-4 rounded-2xl px-4 py-2 text-center text-xs leading-relaxed text-white/85"
          role="status"
        >
          {event?.event_status === "upcoming"
            ? "Mode coba: silakan jepret, tapi foto baru bisa dikirim saat acara dimulai."
            : "Unggahan sudah ditutup panitia. Kamera tetap bisa dicoba, tapi foto tidak bisa dikirim."}
        </p>
      )}

      {/* Centre: states other than a live viewfinder */}
      <div className="relative z-10 flex flex-1 items-center justify-center px-6">
        {meError && !me ? (
          <Panel title="Tidak bisa memuat data" body={meError}>
            <button type="button" className="btn btn-primary" onClick={() => void reload()}>
              <RefreshCw className="size-4" aria-hidden /> Coba lagi
            </button>
          </Panel>
        ) : quotaDone && !review ? (
          <Panel
            title="Rol filmmu sudah habis!"
            body="Semua jepretanmu sudah terpakai. Lihat hasilnya dan kenangan peserta lain di galeri."
          >
            <Link href={`/event/${slug}/gallery`} className="btn btn-primary">
              <Images className="size-4" aria-hidden /> Buka galeri
            </Link>
            <Link href={`/event/${slug}/my-photos`} className="btn btn-ghost">
              Foto saya
            </Link>
          </Panel>
        ) : review ? null : cam.state.kind === "idle" ? (
          <Panel title="Siap memotret?" body="Kami akan meminta izin kamera. Tidak ada mikrofon, tidak ada lokasi.">
            <button type="button" className="btn btn-primary min-h-14 px-7 text-base" onClick={() => void cam.start()}>
              <Camera className="size-5" aria-hidden /> Buka kamera
            </button>
          </Panel>
        ) : cam.state.kind === "covered" ? (
          <p className="text-center text-sm text-white/45">Ketuk ikon ganti kamera untuk membuka kamera lagi.</p>
        ) : cam.state.kind === "starting" ? (
          <Loader2 className="size-8 animate-spin text-white/80" aria-label="Membuka kamera" />
        ) : cam.state.kind === "error" ? (
          <Panel title={CAMERA_ERROR_TEXT[cam.state.reason].title} body={CAMERA_ERROR_TEXT[cam.state.reason].body}>
            {cam.state.reason !== "unsupported" && cam.state.reason !== "not_found" && (
              <button type="button" className="btn btn-primary" onClick={() => void cam.start()}>
                <RefreshCw className="size-4" aria-hidden /> Coba lagi
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost [@media(pointer:fine)]:hidden"
              onClick={() => nativeCameraInput.current?.click()}
            >
              <Camera className="size-4" aria-hidden /> Kamera bawaan HP
            </button>
          </Panel>
        ) : null}
        {secondShot ? (
          <p className="glass absolute top-4 rounded-full px-5 py-2 text-sm font-bold" role="status">
            Tahan… kamera satunya juga memotret!
          </p>
        ) : (
          processing && (
            <div className="absolute inset-0 grid place-items-center bg-ink/40">
              <Loader2 className="size-8 animate-spin" aria-label="Memproses foto" />
            </div>
          )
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
            <button
              type="button"
              className="btn btn-primary min-h-14 flex-1 text-base"
              onClick={confirm}
              disabled={!uploadsOpen}
            >
              {uploadsOpen ? "Kirim foto" : "Belum bisa dikirim"}
            </button>
          </div>
        ) : (
          <>
            {cameraKnown && (
              <div className="flex flex-col items-center gap-1.5 px-4 pt-1">
                <div role="radiogroup" aria-label="Mode foto" className="glass flex rounded-full p-1">
                  {(["bereal", "normal"] as const).map((m) => {
                    const disabled = m === "bereal" && !dualCapable;
                    const active = mode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={disabled || processing}
                        onClick={() => chooseMode(m)}
                        className={`inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold transition-colors disabled:opacity-40 ${
                          active ? "bg-festival text-ink" : "text-white/80 hover:text-white"
                        }`}
                      >
                        {m === "bereal" ? (
                          <Layers className="size-4" aria-hidden />
                        ) : (
                          <Camera className="size-4" aria-hidden />
                        )}
                        {m === "bereal" ? "Mode BeReal" : "Mode Biasa"}
                      </button>
                    );
                  })}
                </div>
                <p className="text-center text-xs text-white/65" aria-live="polite">
                  {dualCapable ? MODE_TEXT[mode] : "Perangkat ini hanya punya satu kamera, jadi memakai Mode Biasa."}
                </p>
              </div>
            )}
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
                onClick={() => void cam.flip()}
                disabled={cam.state.kind !== "live" && cam.state.kind !== "covered"}
                className="glass grid size-12 place-items-center justify-self-end rounded-full disabled:opacity-35"
                aria-label="Ganti kamera depan/belakang"
              >
                <SwitchCamera className="size-5" aria-hidden />
              </button>
            </div>
          </>
        )}
      </div>

      <input
        ref={nativeCameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={pickFile}
      />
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
