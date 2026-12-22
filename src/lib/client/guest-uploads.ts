import { BUCKET_PENDING } from "@/lib/config";
import type { PrepareUploadResponse } from "@/lib/types";
import { api, ClientApiError } from "./api";
import { captureStore } from "./capture-store";
import type { GuestSession } from "./guest-session";
import { publicSupabase } from "./supabase";
import { UploadQueue } from "./upload-queue";

const queues = new Map<string, UploadQueue>();

/**
 * The guest's one upload queue. It belongs to the page load, not to the camera screen, so uploads
 * carry on while the guest looks at the album, and captures left from an earlier visit resume.
 * Browser only.
 */
export function guestUploads(slug: string, session: GuestSession): UploadQueue {
  const existing = queues.get(session.guestId);
  if (existing) return existing;

  const { token } = session;
  const queue = new UploadQueue(
    {
      prepare: (key, image) =>
        api<PrepareUploadResponse>(`/api/events/${slug}/uploads`, {
          token,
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
        await api(`/api/events/${slug}/uploads/${photoId}/complete`, { method: "POST", token });
      },
    },
    {
      store: captureStore(session.guestId),
      previewOf: (image) => URL.createObjectURL(image.thumb),
      onRemove: (item) => item.preview && URL.revokeObjectURL(item.preview),
    },
  );
  queues.set(session.guestId, queue);
  void queue.restore();

  // Phones suspend the network with the screen: try again when the page or the connection returns.
  window.addEventListener("online", () => queue.retryAllFailed());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) queue.retryAllFailed();
  });
  window.addEventListener("beforeunload", (e) => {
    if (queue.busy) e.preventDefault();
  });
  return queue;
}
