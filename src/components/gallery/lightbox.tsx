"use client";

import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import type { GalleryPhoto } from "@/lib/types";

const timeFmt = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" });

/** Phones that can hand an image file to the system share sheet ("Simpan Gambar" puts it straight in the photo gallery). */
function canShareImages() {
  if (typeof navigator === "undefined" || !navigator.canShare || !window.matchMedia("(pointer: coarse)").matches) return false;
  try {
    return navigator.canShare({ files: [new File([""], "x.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}

function fileName(photo: GalleryPhoto) {
  try {
    return new URL(photo.downloadUrl).searchParams.get("download") || `insight-memory-${photo.id.slice(0, 8)}.jpg`;
  } catch {
    return `insight-memory-${photo.id.slice(0, 8)}.jpg`;
  }
}

interface LightboxProps {
  photos: GalleryPhoto[];
  index: number | null;
  onIndex: (index: number | null) => void;
}

export function Lightbox({ photos, index, onIndex }: LightboxProps) {
  const photo = index === null ? null : photos[index];
  const hasPrev = index !== null && index > 0;
  const hasNext = index !== null && index < photos.length - 1;

  // On phones, prepare the open photo as a file so the share sheet can open within the tap
  // (iOS refuses a share started after a slow download). The image is already in the browser cache.
  const [shareable, setShareable] = useState<{ id: string; file: File } | null>(null);
  const photoId = photo?.id;
  const photoUrl = photo?.url;
  useEffect(() => {
    if (!photoId || !photoUrl || !photo || !canShareImages()) return;
    let alive = true;
    const name = fileName(photo);
    fetch(photoUrl)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error("fetch_failed"))))
      .then((blob) => alive && setShareable({ id: photoId, file: new File([blob], name, { type: "image/jpeg" }) }))
      .catch(() => undefined); // the plain download link still works
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the photo's identity
  }, [photoId, photoUrl]);

  function download(e: MouseEvent<HTMLAnchorElement>) {
    const file = shareable && photo && shareable.id === photo.id ? shareable.file : null;
    if (!file || !navigator.canShare?.({ files: [file] })) return; // desktop: the link downloads the JPG
    e.preventDefault();
    const fallback = photo!.downloadUrl;
    navigator.share({ files: [file] }).catch((err: unknown) => {
      if ((err as Error | undefined)?.name !== "AbortError") window.location.href = fallback;
    });
  }

  useEffect(() => {
    if (index === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onIndex(null);
      if (e.key === "ArrowLeft" && index > 0) onIndex(index - 1);
      if (e.key === "ArrowRight" && index < photos.length - 1) onIndex(index + 1);
    };
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [index, photos.length, onIndex]);

  function onDragEnd(_: unknown, info: PanInfo) {
    if (index === null) return;
    if (info.offset.x < -60 && hasNext) onIndex(index + 1);
    else if (info.offset.x > 60 && hasPrev) onIndex(index - 1);
    else if (info.offset.y > 120) onIndex(null);
  }

  return (
    <AnimatePresence>
      {photo && index !== null && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={`Foto oleh ${photo.guestName}`}
          className="fixed inset-0 z-50 flex flex-col bg-ink/95"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="pt-safe flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-bold">{photo.guestName}</p>
              <p className="text-xs text-white/60">{timeFmt.format(new Date(photo.capturedAt))}</p>
            </div>
            <div className="flex gap-2">
              <a href={photo.downloadUrl} download={fileName(photo)} onClick={download} className="glass grid size-11 place-items-center rounded-full" aria-label="Unduh foto">
                <Download className="size-5" aria-hidden />
              </a>
              <button type="button" onClick={() => onIndex(null)} className="glass grid size-11 place-items-center rounded-full" aria-label="Tutup">
                <X className="size-5" aria-hidden />
              </button>
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-2">
            <motion.div
              key={photo.id}
              className="relative flex size-full items-center justify-center"
              drag
              dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
              dragElastic={0.6}
              onDragEnd={onDragEnd}
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2 }}
            >
              {/* Thumbnail paints instantly (already cached from the grid); the full image loads over it. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- storage URL */}
              <img
                src={photo.url}
                crossOrigin="anonymous"
                alt={`Foto oleh ${photo.guestName}`}
                draggable={false}
                width={photo.width}
                height={photo.height}
                className="max-h-full max-w-full rounded-lg bg-contain bg-center bg-no-repeat object-contain"
                style={{ backgroundImage: `url("${photo.thumbUrl}")` }}
              />
            </motion.div>

            {hasPrev && (
              <button
                type="button"
                onClick={() => onIndex(index - 1)}
                className="glass absolute left-3 hidden size-12 place-items-center rounded-full sm:grid"
                aria-label="Foto sebelumnya"
              >
                <ChevronLeft className="size-6" aria-hidden />
              </button>
            )}
            {hasNext && (
              <button
                type="button"
                onClick={() => onIndex(index + 1)}
                className="glass absolute right-3 hidden size-12 place-items-center rounded-full sm:grid"
                aria-label="Foto berikutnya"
              >
                <ChevronRight className="size-6" aria-hidden />
              </button>
            )}
          </div>

          <div className="pb-safe flex items-center justify-center gap-6 py-4 sm:hidden">
            <button type="button" disabled={!hasPrev} onClick={() => onIndex(index - 1)} className="glass grid size-12 place-items-center rounded-full disabled:opacity-30" aria-label="Foto sebelumnya">
              <ChevronLeft className="size-6" aria-hidden />
            </button>
            <span className="text-sm tabular-nums text-white/60">
              {index + 1} / {photos.length}
            </span>
            <button type="button" disabled={!hasNext} onClick={() => onIndex(index + 1)} className="glass grid size-12 place-items-center rounded-full disabled:opacity-30" aria-label="Foto berikutnya">
              <ChevronRight className="size-6" aria-hidden />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
