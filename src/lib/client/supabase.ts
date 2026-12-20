import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/config";

let publicClient: SupabaseClient | null = null;
let adminClient: SupabaseClient | null = null;

/**
 * Anon-key client for guests and public pages. It holds no session: guests are
 * identified by our own token, and this client only performs signed-URL
 * uploads and subscribes to gallery broadcasts.
 */
export function publicSupabase(): SupabaseClient {
  if (!publicClient) {
    const { url, anonKey } = publicEnv();
    publicClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return publicClient;
}

/** Admin email/password session, stored under its own key. */
export function adminSupabase(): SupabaseClient {
  if (!adminClient) {
    const { url, anonKey } = publicEnv();
    adminClient = createClient(url, anonKey, {
      auth: { storageKey: "insight-memory-admin", persistSession: true, autoRefreshToken: true },
    });
  }
  return adminClient;
}
