import { after } from "next/server";
import { requireGuest } from "@/lib/server/auth";
import { ApiError, dbError, isUuid, json, route } from "@/lib/server/http";
import { broadcastGallery, deletePhotoAsGuest, setPhotoStatus, type PhotoRow } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";

/**
 * Step 2 of an upload: the database verifies both stored objects (existence,
 * real size, type) and only then publishes the record as 'pending'.
 * Safe to call repeatedly.
 */
export const POST = route(async (req, ctx: RouteContext<"/api/events/[slug]/uploads/[photoId]/complete">) => {
  const { slug, photoId } = await ctx.params;
  if (!isUuid(photoId)) throw new ApiError("photo_not_found");
  const guest = await requireGuest(req, slug);
  const db = serviceClient();

  const { data, error } = await db.rpc("finalize_photo", { p_guest_id: guest.id, p_photo_id: photoId });
  if (error) {
    const failure = dbError(error);
    // Objects that can never pass verification are discarded so they do not hold a quota slot.
    if (failure.code === "file_too_large" || failure.code === "invalid_type") {
      const row = await db
        .from("photos")
        .select("id, event_id, guest_id, status, storage_path, thumb_path")
        .eq("id", photoId)
        .eq("guest_id", guest.id)
        .maybeSingle<PhotoRow>();
      if (row.data?.status === "uploading") await deletePhotoAsGuest(row.data).catch(() => undefined);
    }
    throw failure;
  }
  const photo = data as PhotoRow;

  const settings = await db.from("events").select("moderation_enabled").eq("id", photo.event_id).single();
  if (settings.error) throw dbError(settings.error);

  if (!settings.data.moderation_enabled && photo.status === "pending") {
    // Every step tolerates a repeat, so a passing storage or database hiccup is worth a second try.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await setPhotoStatus(photo, "approved", null);
        after(() => broadcastGallery(slug, { added: [photo.id] }));
        return json({ photoId: photo.id, status: "approved" });
      } catch (e) {
        // The upload itself is verified; at worst it waits for manual moderation.
        console.error("[upload] auto-approve failed", attempt, e);
      }
    }
  }
  return json({ photoId: photo.id, status: photo.status });
});
