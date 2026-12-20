/** Values shared by browser and server code. Nothing secret belongs here. */

export const EVENT_SLUG = "insight-2026";

export const BUCKET_PENDING = "insight-pending";
export const BUCKET_APPROVED = "insight-approved";

/** Supabase Free plan file storage, used for the dashboard usage meter. */
export const STORAGE_BUDGET_BYTES = 1024 * 1024 * 1024;

export const GALLERY_PAGE_SIZE = 24;

export function galleryChannel(slug: string) {
  return `gallery-${slug}`;
}

export function publicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set.");
  }
  return { url, anonKey };
}

export function appUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export function eventUrl(slug = EVENT_SLUG) {
  return `${appUrl()}/event/${slug}`;
}
