import "server-only";
import { BUCKET_APPROVED, BUCKET_PENDING, galleryChannel } from "@/lib/config";
import type { PhotoStatus, PublicEvent } from "@/lib/types";
import { ApiError, dbError } from "./http";
import { serviceClient } from "./supabase";

export interface PhotoRow {
  id: string;
  event_id: string;
  guest_id: string;
  status: PhotoStatus | "uploading";
  storage_path: string;
  thumb_path: string;
}

export const PHOTO_ROW_COLUMNS = "id, event_id, guest_id, status, storage_path, thumb_path";

const paths = (p: Pick<PhotoRow, "storage_path" | "thumb_path">) => [p.storage_path, p.thumb_path];

export async function getPublicEvent(slug: string): Promise<PublicEvent> {
  const { data, error } = await serviceClient().rpc("public_event", { p_slug: slug });
  if (error) throw dbError(error);
  if (!data) throw new ApiError("event_not_found");
  return data as PublicEvent;
}

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

export function approvedUrl(path: string, download?: string) {
  return serviceClient().storage.from(BUCKET_APPROVED).getPublicUrl(path, download ? { download } : undefined).data
    .publicUrl;
}

/** Short-lived URLs for private (pending/rejected) objects, one storage call for the whole batch. */
export async function pendingUrls(objectPaths: string[], expiresIn = 3600): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  if (objectPaths.length === 0) return urls;
  const { data, error } = await serviceClient().storage.from(BUCKET_PENDING).createSignedUrls(objectPaths, expiresIn);
  if (error) {
    console.error("[storage] signed urls", error);
    return urls; // thumbnails degrade to placeholders rather than failing the page
  }
  for (const item of data) if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  return urls;
}

/** URL for any photo the caller is already authorised to see. */
export function photoUrl(photo: Pick<PhotoRow, "status">, path: string, signed: Map<string, string>) {
  return photo.status === "approved" ? approvedUrl(path) : (signed.get(path) ?? null);
}

// ---------------------------------------------------------------------------
// Storage moves. Each step tolerates having already happened, so a retried
// moderation after a partial failure converges instead of erroring.
// ---------------------------------------------------------------------------

async function relocate(objectPaths: string[], from: string, to: string) {
  const storage = serviceClient().storage;
  await Promise.all(
    objectPaths.map(async (path) => {
      const { error } = await storage.from(from).move(path, path, { destinationBucket: to });
      if (!error) return;
      const { data: alreadyThere } = await storage.from(to).exists(path);
      if (alreadyThere) return;
      console.error("[storage] move", path, error);
      throw new ApiError("storage_error");
    }),
  );
}

async function purgeApproved(objectPaths: string[]) {
  const bucket = serviceClient().storage.from(BUCKET_APPROVED);
  await Promise.all(
    objectPaths.map(async (path) => {
      const { error } = await bucket.purgeCache(path).catch((e: unknown) => ({ error: e }));
      if (error) console.warn("[storage] CDN purge failed (object is gone; cache expires within a day)", path);
    }),
  );
}

async function removeEverywhere(objectPaths: string[]) {
  const storage = serviceClient().storage;
  const [a, b] = await Promise.all([
    storage.from(BUCKET_PENDING).remove(objectPaths),
    storage.from(BUCKET_APPROVED).remove(objectPaths),
  ]);
  if (a.error || b.error) {
    console.error("[storage] remove", a.error ?? b.error);
    throw new ApiError("storage_error");
  }
  await purgeApproved(objectPaths);
}

// ---------------------------------------------------------------------------
// Photo lifecycle
// ---------------------------------------------------------------------------

export async function loadPhoto(id: string): Promise<PhotoRow> {
  const { data, error } = await serviceClient().from("photos").select(PHOTO_ROW_COLUMNS).eq("id", id).maybeSingle<PhotoRow>();
  if (error) throw dbError(error);
  if (!data) throw new ApiError("photo_not_found");
  return data;
}

/** Objects move first, then the row: a visible 'approved' row always has a public object. */
export async function setPhotoStatus(photo: PhotoRow, status: "approved" | "rejected", adminId: string | null) {
  if (photo.status === "uploading") throw new ApiError("photo_not_found");
  if (status === "approved" && photo.status !== "approved") {
    await relocate(paths(photo), BUCKET_PENDING, BUCKET_APPROVED);
  }
  if (status === "rejected" && photo.status === "approved") {
    await relocate(paths(photo), BUCKET_APPROVED, BUCKET_PENDING);
    await purgeApproved(paths(photo));
  }
  const { error } = await serviceClient().rpc("moderate_photo", {
    p_admin_id: adminId,
    p_photo_id: photo.id,
    p_status: status,
  });
  if (error) throw dbError(error);
}

export async function deletePhotoAsAdmin(photo: PhotoRow, adminId: string) {
  await removeEverywhere(paths(photo));
  const { error } = await serviceClient().rpc("delete_photo_record", { p_admin_id: adminId, p_photo_id: photo.id });
  if (error) throw dbError(error);
}

export async function deletePhotoAsGuest(photo: PhotoRow) {
  await removeEverywhere(paths(photo));
  const { error } = await serviceClient().from("photos").delete().eq("id", photo.id).eq("guest_id", photo.guest_id);
  if (error) throw dbError(error);
}

/** Removes a guest's reservations that can no longer complete (their signed URLs expired). Best effort. */
export async function cleanupAbandoned(guestId: string) {
  const db = serviceClient();
  const cutoff = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from("photos")
    .select("id, storage_path, thumb_path")
    .eq("guest_id", guestId)
    .eq("status", "uploading")
    .lt("created_at", cutoff)
    .limit(20);
  if (error || !data?.length) return;
  const removed = await db.storage.from(BUCKET_PENDING).remove(data.flatMap(paths));
  if (removed.error) return;
  await db
    .from("photos")
    .delete()
    .in(
      "id",
      data.map((p) => p.id),
    )
    .eq("status", "uploading");
}

/** Tells open galleries what changed. Failure only delays updates until the clients' fallback poll. */
export async function broadcastGallery(slug: string, change: { added?: string[]; removed?: string[] }) {
  if (!change.added?.length && !change.removed?.length) return;
  const db = serviceClient();
  const channel = db.channel(galleryChannel(slug));
  try {
    await channel.httpSend("changed", change);
  } catch (e) {
    console.warn("[realtime] broadcast failed", e);
  } finally {
    await db.removeChannel(channel);
  }
}
