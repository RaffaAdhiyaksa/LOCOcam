import { requireGuest } from "@/lib/server/auth";
import { ApiError, isUuid, json, route } from "@/lib/server/http";
import { broadcastGallery, deletePhotoAsGuest, loadPhoto } from "@/lib/server/photos";

/** A guest removes one of their own photos (the PRD's removal request, self-served). */
export const DELETE = route(async (req, ctx: RouteContext<"/api/events/[slug]/me/photos/[photoId]">) => {
  const { slug, photoId } = await ctx.params;
  if (!isUuid(photoId)) throw new ApiError("photo_not_found");
  const guest = await requireGuest(req, slug);

  const photo = await loadPhoto(photoId);
  if (photo.guest_id !== guest.id) throw new ApiError("photo_not_found");

  await deletePhotoAsGuest(photo);
  if (photo.status === "approved") await broadcastGallery(slug, { removed: [photo.id] });
  return json({ ok: true });
});
