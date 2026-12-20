import { requireGuest } from "@/lib/server/auth";
import { dbError, json, route } from "@/lib/server/http";
import { getPublicEvent, pendingUrls, photoUrl, type PhotoRow } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";
import type { GuestMe, PhotoStatus } from "@/lib/types";

/** The current guest, the event rules that apply to them, their quota use and their own photos. */
export const GET = route(async (req, ctx: RouteContext<"/api/events/[slug]/me">) => {
  const { slug } = await ctx.params;
  const guest = await requireGuest(req, slug);
  const db = serviceClient();

  const [event, used, list] = await Promise.all([
    getPublicEvent(slug),
    db.rpc("guest_photos_used", { p_guest_id: guest.id }),
    db
      .from("photos")
      .select("id, status, thumb_path, captured_at")
      .eq("guest_id", guest.id)
      .neq("status", "uploading")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (used.error) throw dbError(used.error);
  if (list.error) throw dbError(list.error);

  const rows = list.data as (Pick<PhotoRow, "id" | "thumb_path"> & { status: PhotoStatus; captured_at: string })[];
  const signed = await pendingUrls(rows.filter((p) => p.status !== "approved").map((p) => p.thumb_path));

  const body: GuestMe = {
    guest: { id: guest.id, displayName: guest.displayName },
    event,
    used: used.data as number,
    photos: rows.map((p) => ({
      id: p.id,
      status: p.status,
      capturedAt: p.captured_at,
      thumbUrl: photoUrl(p, p.thumb_path, signed),
    })),
  };
  return json(body);
});
