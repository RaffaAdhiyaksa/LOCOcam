"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, RotateCcw, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import type { UploadItem, UploadQueue, UploadStatus } from "@/lib/client/upload-queue";

const LABEL: Record<UploadStatus, string> = {
  queued: "Mengantre…",
  preparing: "Menyiapkan…",
  uploading: "Mengunggah…",
  verifying: "Memverifikasi…",
  retrying: "Mencoba lagi…",
  done: "Terkirim",
  failed: "Gagal",
};

const NONE: UploadItem[] = [];
const noSubscription = () => () => undefined;

/** The queue's captures, kept up to date. */
export function useUploads(queue: UploadQueue | null): UploadItem[] {
  const read = queue ? queue.getSnapshot : () => NONE;
  return useSyncExternalStore(queue?.subscribe ?? noSubscription, read, read);
}

export function UploadTray({ items, queue }: { items: UploadItem[]; queue: UploadQueue }) {
  const visible = items.slice(-3);
  return (
    <ul className="flex flex-col gap-2" aria-live="polite" aria-label="Status unggahan">
      <AnimatePresence initial={false}>
        {visible.map((item) => (
          <motion.li
            key={item.key}
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="glass flex items-center gap-3 rounded-2xl p-2 pr-3"
          >
            {item.preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- local object URL
              <img src={item.preview} alt="" className="size-10 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="size-10 shrink-0 rounded-lg bg-white/10" />
            )}
            <div className="min-w-0 flex-1">
              <p className={`text-sm font-semibold ${item.status === "failed" ? "text-hotpink" : ""}`}>{LABEL[item.status]}</p>
              {item.status === "failed" && item.error && <p className="truncate text-xs text-white/70">{item.error}</p>}
            </div>
            {item.status === "done" && <Check className="size-5 text-festival" aria-hidden />}
            {!["done", "failed"].includes(item.status) && <Loader2 className="size-5 animate-spin text-white/70" aria-hidden />}
            {item.status === "failed" && (
              <div className="flex gap-1">
                {item.retryable && (
                  <button
                    type="button"
                    onClick={() => queue.retry(item.key)}
                    className="grid size-10 place-items-center rounded-full bg-festival text-midnight"
                    aria-label="Kirim ulang foto"
                  >
                    <RotateCcw className="size-4" aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => queue.dismiss(item.key)}
                  className="grid size-10 place-items-center rounded-full bg-white/10"
                  aria-label={item.retryable ? "Buang foto ini" : "Tutup"}
                >
                  <X className="size-4" aria-hidden />
                </button>
              </div>
            )}
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
