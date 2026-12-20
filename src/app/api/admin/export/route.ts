import { adminEvent, requireAdmin } from "@/lib/server/auth";
import { dbError, json, route } from "@/lib/server/http";
import { approvedUrl } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";

const BATCH = 1000; // PostgREST's default max rows per request

/**
 * Manifest of every approved photo for the ZIP export. The browser downloads
 * the files straight from the public bucket (CDN), so no image bytes pass
 * through the server.
 */
export const GET = route(async (req) => {
  await requireAdmin(req);
  const event = await adminEvent();
  const db = serviceClient();

  const files: { url: string; name: string; size: number }[] = [];
  for (let from = 0; ; from += BATCH) {
    const { data, error } = await db
      .from("photos")
      .select("id, storage_path, file_size, captured_at, guests!inner(display_name)")
      .eq("event_id", event.id)
      .eq("status", "approved")
      .order("captured_at", { ascending: true })
      .range(from, from + BATCH - 1);
    if (error) throw dbError(error);
    const rows = data as unknown as {
      id: string;
      storage_path: string;
      file_size: number;
      captured_at: string;
      guests: { display_name: string };
    }[];
    for (const r of rows) {
      const who = r.guests.display_name.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 24) || "tamu";
      const when = r.captured_at.slice(0, 19).replace(/[:T]/g, "-");
      files.push({ url: approvedUrl(r.storage_path), name: `${when}_${who}_${r.id.slice(0, 8)}.jpg`, size: r.file_size });
    }
    if (rows.length < BATCH) break;
  }
  return json({ files });
});
