import { adminEvent, requireAdmin } from "@/lib/server/auth";
import { ApiError, dbError, intInRange, json, readJson, route } from "@/lib/server/http";
import { serviceClient } from "@/lib/server/supabase";
import type { AdminEvent } from "@/lib/types";

export const GET = route(async (req) => {
  await requireAdmin(req);
  return json(await adminEvent());
});

function text(value: unknown, max: number, allowEmpty: boolean): string {
  if (typeof value !== "string") throw new ApiError("invalid_input");
  const v = value.trim();
  if ((!allowEmpty && !v) || [...v].length > max) throw new ApiError("invalid_input");
  return v;
}

function timestamp(value: unknown): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new ApiError("invalid_input");
  return new Date(value).toISOString();
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  if (!options.includes(value as T)) throw new ApiError("invalid_input");
  return value as T;
}

function bool(value: unknown): boolean {
  if (typeof value !== "boolean") throw new ApiError("invalid_input");
  return value;
}

type Patch = Partial<Omit<AdminEvent, "id" | "slug" | "updated_at">>;

/** Partial update of the event configuration. Unknown fields are ignored; cross-field rules are DB constraints. */
export const PATCH = route(async (req) => {
  const { userId } = await requireAdmin(req);
  const event = await adminEvent();
  const body = await readJson(req);

  const patch: Patch = {};
  if ("name" in body) patch.name = text(body.name, 120, false);
  if ("description" in body) patch.description = text(body.description, 2000, true);
  if ("starts_at" in body) patch.starts_at = timestamp(body.starts_at);
  if ("ends_at" in body) patch.ends_at = timestamp(body.ends_at);
  if ("reveal_at" in body) patch.reveal_at = timestamp(body.reveal_at);
  if ("event_status" in body) patch.event_status = oneOf(body.event_status, ["upcoming", "live", "ended"] as const);
  if ("reveal_mode" in body) patch.reveal_mode = oneOf(body.reveal_mode, ["live", "after_event", "scheduled"] as const);
  if ("max_photos_per_guest" in body) patch.max_photos_per_guest = intInRange(body.max_photos_per_guest, 1, 100);
  if ("max_upload_size_mb" in body) patch.max_upload_size_mb = intInRange(body.max_upload_size_mb, 1, 5);
  if ("moderation_enabled" in body) patch.moderation_enabled = bool(body.moderation_enabled);
  if ("guest_upload_enabled" in body) patch.guest_upload_enabled = bool(body.guest_upload_enabled);
  if ("gallery_enabled" in body) patch.gallery_enabled = bool(body.gallery_enabled);

  const fields = Object.keys(patch);
  if (fields.length === 0) return json(event);

  const db = serviceClient();
  const { error } = await db.from("events").update(patch).eq("id", event.id);
  if (error) {
    if (error.code === "23514") {
      throw new ApiError(
        "invalid_input",
        "Pengaturan tidak konsisten: waktu selesai harus setelah waktu mulai, dan mode terjadwal membutuhkan waktu reveal.",
      );
    }
    throw dbError(error);
  }

  const log = await db
    .from("admin_activity_logs")
    .insert({ admin_id: userId, event_id: event.id, action: "event.update", target_id: event.id, metadata: { fields } });
  if (log.error) console.error("[audit] event.update", log.error);

  return json(await adminEvent());
});
