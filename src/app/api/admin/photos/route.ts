import { adminEvent, requireAdmin } from "@/lib/server/auth";
import { ApiError, dbError, isUuid, json, route } from "@/lib/server/http";
import { pendingUrls, photoUrl } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";
import type { AdminPhoto, PhotoStatus } from "@/lib/types";

const PAGE_SIZE = 30;
const STATUSES = ["pending", "approved", "rejected", "all"] as const;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

interface Row {
  id: string;
  status: PhotoStatus;
  storage_path: string;
  thumb_path: string;
  width: number;
  height: number;
  file_size: number;
  captured_at: string;
  created_at: string;
  guest_id: string;
  guests: { display_name: string };
}

/** Moderation queue: filter by status, guest or guest name; paginated; private images via short-lived URLs. */
export const GET = route(async (req) => {
  await requireAdmin(req);
  const event = await adminEvent();
  const params = req.nextUrl.searchParams;

  const status = (params.get("status") ?? "pending") as (typeof STATUSES)[number];
  if (!STATUSES.includes(status)) throw new ApiError("invalid_input");
  const guestId = params.get("guest");
  if (guestId && !isUuid(guestId)) throw new ApiError("invalid_input");
  const q = (params.get("q") ?? "").trim().slice(0, 40);
  const page = Math.max(0, Math.min(10_000, Number.parseInt(params.get("page") ?? "0", 10) || 0));

  let query = serviceClient()
    .from("photos")
    .select(
      "id, status, storage_path, thumb_path, width, height, file_size, captured_at, created_at, guest_id, guests!inner(display_name)",
      { count: "exact" },
    )
    .eq("event_id", event.id)
    .neq("status", "uploading");
  if (status !== "all") query = query.eq("status", status);
  if (guestId) query = query.eq("guest_id", guestId);
  if (q) query = query.ilike("guests.display_name", `%${escapeLike(q)}%`);

  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
  if (error) throw dbError(error);

  const rows = data as unknown as Row[];
  const privateRows = rows.filter((p) => p.status !== "approved");
  const signed = await pendingUrls(privateRows.flatMap((p) => [p.thumb_path, p.storage_path]));

  const photos: AdminPhoto[] = rows.map((p) => ({
    id: p.id,
    status: p.status,
    guestId: p.guest_id,
    guestName: p.guests.display_name,
    width: p.width,
    height: p.height,
    fileSize: p.file_size,
    capturedAt: p.captured_at,
    createdAt: p.created_at,
    thumbUrl: photoUrl(p, p.thumb_path, signed),
    url: photoUrl(p, p.storage_path, signed),
  }));

  return json({ photos, total: count ?? 0, page, pageSize: PAGE_SIZE });
});
