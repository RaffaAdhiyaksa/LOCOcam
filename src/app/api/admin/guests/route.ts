import { adminEvent, requireAdmin } from "@/lib/server/auth";
import { dbError, json, route } from "@/lib/server/http";
import { serviceClient } from "@/lib/server/supabase";
import type { AdminGuest } from "@/lib/types";

const PAGE_SIZE = 50;

export const GET = route(async (req) => {
  await requireAdmin(req);
  const event = await adminEvent();
  const params = req.nextUrl.searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 40);
  const page = Math.max(0, Math.min(10_000, Number.parseInt(params.get("page") ?? "0", 10) || 0));

  const { data, error } = await serviceClient().rpc("admin_guests", {
    p_event_id: event.id,
    p_search: q || null,
    p_limit: PAGE_SIZE,
    p_offset: page * PAGE_SIZE,
  });
  if (error) throw dbError(error);

  const rows = data as (AdminGuest & { total_count: number })[];
  return json({
    guests: rows.map(
      (g): AdminGuest => ({
        id: g.id,
        display_name: g.display_name,
        created_at: g.created_at,
        photo_count: Number(g.photo_count),
        pending_count: Number(g.pending_count),
      }),
    ),
    total: Number(rows[0]?.total_count ?? 0),
    page,
    pageSize: PAGE_SIZE,
  });
});
