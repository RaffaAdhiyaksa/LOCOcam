import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { EVENT_SLUG } from "@/lib/config";
import type { AdminEvent } from "@/lib/types";
import { ApiError, bearerToken, dbError } from "./http";
import { serviceClient } from "./supabase";

// ---------------------------------------------------------------------------
// Guests: an opaque random bearer token per browser. Only its SHA-256 is
// stored, so the database never holds a usable credential.
// ---------------------------------------------------------------------------

export function newGuestToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export interface GuestContext {
  id: string;
  eventId: string;
  displayName: string;
}

export async function requireGuest(req: Request, slug: string): Promise<GuestContext> {
  const token = bearerToken(req);
  if (!token || token.length > 128) throw new ApiError("unauthorized");

  const { data, error } = await serviceClient()
    .from("guests")
    .select("id, event_id, display_name, events!inner(slug)")
    .eq("token_hash", hashToken(token))
    .maybeSingle<{ id: string; event_id: string; display_name: string; events: { slug: string } }>();
  if (error) throw dbError(error);
  if (!data || data.events.slug !== slug) throw new ApiError("unauthorized");
  return { id: data.id, eventId: data.event_id, displayName: data.display_name };
}

// ---------------------------------------------------------------------------
// Admins: Supabase Auth email/password session, authorised against the
// server-controlled admin_roles table (never against client-editable data).
// ---------------------------------------------------------------------------

export async function requireAdmin(req: Request): Promise<{ userId: string }> {
  const token = bearerToken(req);
  if (!token) throw new ApiError("admin_unauthorized");

  const db = serviceClient();
  const { data, error } = await db.auth.getUser(token);
  // Only a rejected token ends the session; an Auth hiccup or rate limit must not sign the admin out.
  if (error && (!error.status || error.status === 429 || error.status >= 500)) {
    console.error("[auth] getUser", error);
    throw new ApiError("server_error");
  }
  if (error || !data.user || data.user.is_anonymous) throw new ApiError("admin_unauthorized");

  const role = await db.from("admin_roles").select("role").eq("user_id", data.user.id).maybeSingle();
  if (role.error) throw dbError(role.error);
  if (role.data?.role !== "admin") throw new ApiError("forbidden");
  return { userId: data.user.id };
}

/** The admin dashboard manages the single configured event. */
export async function adminEvent(): Promise<AdminEvent> {
  const { data, error } = await serviceClient()
    .from("events")
    .select(
      "id, name, slug, description, starts_at, ends_at, event_status, reveal_mode, reveal_at, max_photos_per_guest, max_upload_size_mb, moderation_enabled, guest_upload_enabled, gallery_enabled, updated_at",
    )
    .eq("slug", EVENT_SLUG)
    .maybeSingle<AdminEvent>();
  if (error) throw dbError(error);
  if (!data) throw new ApiError("event_not_found");
  return data;
}
