"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import { api, ClientApiError } from "@/lib/client/api";
import { clearGuestSession, readGuestSession } from "@/lib/client/guest-session";
import { useRemote } from "@/lib/client/use-remote";
import type { GuestMe } from "@/lib/types";

/**
 * The guest session for an event page (browser-only). Sends the guest to the
 * join page when there is no session or the server no longer accepts it.
 */
export function useGuest(slug: string) {
  const router = useRouter();
  const [session] = useState(() => readGuestSession(slug));
  const lost = useRef(false);

  const authLost = useCallback(() => {
    if (lost.current) return;
    lost.current = true;
    clearGuestSession(slug);
    toast.error("Sesi kamu berakhir. Silakan masukkan nama lagi.");
    router.replace(`/event/${slug}/join`);
  }, [router, slug]);

  const fetchMe = useCallback(
    () =>
      api<GuestMe>(`/api/events/${slug}/me`, { token: session?.token }).catch((e: unknown) => {
        if (e instanceof ClientApiError && (e.code === "unauthorized" || e.code === "guest_not_found")) authLost();
        throw e;
      }),
    [slug, session, authLost],
  );

  const { data: me, error, reload, setData: setMe } = useRemote(session ? `me:${slug}` : null, fetchMe);

  useEffect(() => {
    if (!session) router.replace(`/event/${slug}/join`);
  }, [session, slug, router]);

  return { session, me, setMe, error, reload, authLost };
}
