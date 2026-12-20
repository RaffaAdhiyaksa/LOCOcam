import { BUCKET_PENDING } from "@/lib/config";
import { requireGuest } from "@/lib/server/auth";
import { ApiError, dbError, intInRange, isUuid, json, readJson, route } from "@/lib/server/http";
import { cleanupAbandoned, type PhotoRow } from "@/lib/server/photos";
import { serviceClient } from "@/lib/server/supabase";
import type { PrepareUploadResponse } from "@/lib/types";

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Step 1 of an upload: reserve quota for one capture (idempotent on the
 * capture's key) and issue signed URLs that can write exactly its two objects.
 * The image bytes go browser → Supabase Storage directly, never through here.
 */
export const POST = route(async (req, ctx: RouteContext<"/api/events/[slug]/uploads">) => {
  const { slug } = await ctx.params;
  const guest = await requireGuest(req, slug);
  const body = await readJson(req);

  if (!isUuid(body.idempotencyKey)) throw new ApiError("invalid_input");
  const fileSize = intInRange(body.fileSize, 1, MAX_BYTES);
  const thumbSize = intInRange(body.thumbSize, 1, MAX_BYTES);
  const width = intInRange(body.width, 1, 8000);
  const height = intInRange(body.height, 1, 8000);
  const capturedAt =
    typeof body.capturedAt === "string" && !Number.isNaN(Date.parse(body.capturedAt))
      ? new Date(body.capturedAt).toISOString()
      : new Date().toISOString();

  await cleanupAbandoned(guest.id);

  const db = serviceClient();
  const { data, error } = await db.rpc("reserve_photo", {
    p_guest_id: guest.id,
    p_idempotency_key: body.idempotencyKey,
    p_file_size: fileSize,
    p_thumb_size: thumbSize,
    p_width: width,
    p_height: height,
    p_captured_at: capturedAt,
  });
  if (error) throw dbError(error);
  const photo = data as PhotoRow;

  if (photo.status !== "uploading") {
    return json<PrepareUploadResponse>({ photoId: photo.id, done: true });
  }

  // upsert lets a retry overwrite a partially written object at the same path.
  const bucket = db.storage.from(BUCKET_PENDING);
  const [main, thumb] = await Promise.all([
    bucket.createSignedUploadUrl(photo.storage_path, { upsert: true }),
    bucket.createSignedUploadUrl(photo.thumb_path, { upsert: true }),
  ]);
  if (main.error || thumb.error) {
    console.error("[storage] signed upload url", main.error ?? thumb.error);
    throw new ApiError("storage_error");
  }

  return json<PrepareUploadResponse>({
    photoId: photo.id,
    done: false,
    main: { path: main.data.path, token: main.data.token },
    thumb: { path: thumb.data.path, token: thumb.data.token },
  });
});
