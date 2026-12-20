import { GALLERY_PAGE_SIZE } from "@/lib/config";
import { ApiError, dbError, isUuid, json, route } from "@/lib/server/http";
import { approvedUrl } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";
import type { GalleryPage } from "@/lib/types";

interface GalleryRow {
  id: string;
  guest_name: string;
  storage_path: string;
  thumb_path: string;
  width: number;
  height: number;
  captured_at: string;
  approved_at: string;
}

/** Cursor = "<approved_at ISO>|<photo id>" of the last item on the previous page. */
function parseCursor(raw: string | null): { at: string; id: string } | null {
  if (!raw) return null;
  const [at, id] = raw.split("|");
  if (!at || Number.isNaN(Date.parse(at)) || !isUuid(id)) throw new ApiError("invalid_input");
  return { at, id };
}

/** Approved photos only, reveal rules enforced by get_gallery in the database. */
export const GET = route(async (req, ctx: RouteContext<"/api/events/[slug]/gallery">) => {
  const { slug } = await ctx.params;
  const cursor = parseCursor(req.nextUrl.searchParams.get("cursor"));

  const { data, error } = await serviceClient().rpc("get_gallery", {
    p_slug: slug,
    p_cursor_approved_at: cursor?.at ?? null,
    p_cursor_id: cursor?.id ?? null,
    p_limit: GALLERY_PAGE_SIZE,
  });
  if (error) throw dbError(error);
  const rows = data as GalleryRow[];

  const last = rows.at(-1);
  const body: GalleryPage = {
    photos: rows.map((r) => ({
      id: r.id,
      guestName: r.guest_name,
      width: r.width,
      height: r.height,
      capturedAt: r.captured_at,
      thumbUrl: approvedUrl(r.thumb_path),
      url: approvedUrl(r.storage_path),
      downloadUrl: approvedUrl(r.storage_path, `insight-memory-${r.id.slice(0, 8)}.jpg`),
    })),
    nextCursor: rows.length === GALLERY_PAGE_SIZE && last ? `${last.approved_at}|${last.id}` : null,
  };
  return json(body);
});
