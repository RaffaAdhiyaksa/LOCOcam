import { adminEvent, requireAdmin } from "@/lib/server/auth";
import { dbError, json, route } from "@/lib/server/http";
import { pendingUrls, photoUrl } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";
import type { AdminActivity, AdminStats, PhotoStatus } from "@/lib/types";

/** Dashboard: live counts, storage use, the latest uploads and moderation activity. */
export const GET = route(async (req) => {
  await requireAdmin(req);
  const event = await adminEvent();
  const db = serviceClient();

  const [stats, activity, recent] = await Promise.all([
    db.rpc("admin_stats", { p_event_id: event.id }),
    db
      .from("admin_activity_logs")
      .select("id, action, target_id, created_at")
      .eq("event_id", event.id)
      .order("created_at", { ascending: false })
      .limit(12),
    db
      .from("photos")
      .select("id, status, thumb_path, created_at, guests!inner(display_name)")
      .eq("event_id", event.id)
      .neq("status", "uploading")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);
  if (stats.error) throw dbError(stats.error);
  if (activity.error) throw dbError(activity.error);
  if (recent.error) throw dbError(recent.error);

  const recentRows = recent.data as unknown as {
    id: string;
    status: PhotoStatus;
    thumb_path: string;
    created_at: string;
    guests: { display_name: string };
  }[];
  const signed = await pendingUrls(recentRows.filter((p) => p.status !== "approved").map((p) => p.thumb_path));

  return json({
    event,
    stats: stats.data as AdminStats,
    activity: activity.data as AdminActivity[],
    recent: recentRows.map((p) => ({
      id: p.id,
      status: p.status,
      guestName: p.guests.display_name,
      createdAt: p.created_at,
      thumbUrl: photoUrl(p, p.thumb_path, signed),
    })),
  });
});
