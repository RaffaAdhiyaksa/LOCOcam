import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/config";

let cached: SupabaseClient | null = null;

/**
 * Service-role client. Bypasses RLS, so it is only ever used inside Route
 * Handlers and server components, after the caller has been authorised.
 */
export function serviceClient(): SupabaseClient {
  if (cached) return cached;
  const { url } = publicEnv();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY must be set on the server.");
  cached = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return cached;
}
