import { newGuestToken } from "@/lib/server/auth";
import { ApiError, dbError, json, readJson, route } from "@/lib/server/http";
import { getPublicEvent } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";

const NAME_MESSAGE = "Nama wajib diisi, maksimal 40 karakter.";

function cleanDisplayName(value: unknown): string {
  if (typeof value !== "string") throw new ApiError("invalid_input", NAME_MESSAGE);
  const name = value
    .normalize("NFC")
    .replace(/\p{C}/gu, "") // control, format and private-use characters
    .replace(/\s+/g, " ")
    .trim();
  if (!name || [...name].length > 40) throw new ApiError("invalid_input", NAME_MESSAGE);
  return name;
}

/** Joins the event: creates a guest and returns its bearer token (shown to this browser only, once). */
export const POST = route(async (req, ctx: RouteContext<"/api/events/[slug]/guests">) => {
  const { slug } = await ctx.params;
  const body = await readJson(req);
  const displayName = cleanDisplayName(body.displayName);
  if (body.consent !== true) {
    throw new ApiError("invalid_input", "Setujui ketentuan privasi untuk melanjutkan.");
  }

  const event = await getPublicEvent(slug);
  const { token, hash } = newGuestToken();
  const { data, error } = await serviceClient()
    .from("guests")
    .insert({ event_id: event.id, token_hash: hash, display_name: displayName, consented_at: new Date().toISOString() })
    .select("id, display_name")
    .single();
  if (error) throw dbError(error);

  return json({ token, guest: { id: data.id, displayName: data.display_name } }, 201);
});
