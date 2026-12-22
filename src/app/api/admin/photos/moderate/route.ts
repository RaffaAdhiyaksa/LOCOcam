import { adminEvent, requireAdmin } from "@/lib/server/auth";
import { ApiError, isUuid, json, readJson, route } from "@/lib/server/http";
import { broadcastGallery, deletePhotoAsAdmin, loadPhoto, setPhotoStatus } from "@/lib/server/photos";
import type { ModerationAction, ModerationResult } from "@/lib/types";

const ACTIONS: ModerationAction[] = ["approve", "reject", "delete"];

/** Photos handled at once: a full page finishes quickly without flooding storage during the event. */
const CONCURRENCY = 5;

/** Approve / reject / delete one or many photos. Each photo succeeds or fails on its own. */
export const POST = route(async (req) => {
  const { userId } = await requireAdmin(req);
  const event = await adminEvent();
  const body = await readJson(req);

  const action = body.action as ModerationAction;
  const ids = body.ids;
  if (!ACTIONS.includes(action)) throw new ApiError("invalid_input");
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || !ids.every(isUuid)) {
    throw new ApiError("invalid_input");
  }

  const results: ModerationResult[] = [];
  const added: string[] = [];
  const removed: string[] = [];

  const moderate = async (id: string) => {
    try {
      const photo = await loadPhoto(id);
      if (photo.event_id !== event.id) throw new ApiError("photo_not_found");
      const wasApproved = photo.status === "approved";

      if (action === "delete") {
        await deletePhotoAsAdmin(photo, userId);
        if (wasApproved) removed.push(id);
      } else {
        await setPhotoStatus(photo, action === "approve" ? "approved" : "rejected", userId);
        if (action === "approve" && !wasApproved) added.push(id);
        if (action === "reject" && wasApproved) removed.push(id);
      }
      results.push({ id, ok: true });
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Gagal memproses foto.";
      if (!(e instanceof ApiError)) console.error("[moderate]", id, e);
      results.push({ id, ok: false, error: message });
    }
  };

  const queue = [...new Set(ids as string[])];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) await moderate(id);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  await broadcastGallery(event.slug, { added, removed });
  return json({ results });
});
