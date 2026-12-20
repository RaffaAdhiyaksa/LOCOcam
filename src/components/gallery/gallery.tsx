"use client";

import { Camera, ChevronLeft, Hourglass, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { browser } from "react-dom";
import { galleryChannel } from "@/lib/config";
import { api, ClientApiError, errorMessage } from "@/lib/client/api";
import { useRemote } from "@/lib/client/use-remote";
import { publicSupabase } from "@/lib/client/supabase";
import type { GalleryPage, GalleryPhoto, PublicEvent } from "@/lib/types";
import { Lightbox } from "./lightbox";
import { Masonry } from "./masonry";

const POLL_MS = 30_000;
const CLOSED_POLL_MS = 60_000;
/**
 * Every approved photo is broadcast to every open gallery. Refetching on each
 * one would turn a busy event into (uploads × viewers) API calls, so
 * broadcast-driven refreshes are coalesced: at most one per viewer per
 * interval, spread with jitter so viewers do not all call at the same moment.
 */
const BROADCAST_MIN_INTERVAL_MS = 15_000;
const BROADCAST_JITTER_MS = 3_000;
const dateFmt = new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeStyle: "short" });

/** Newest page first, then anything older we already had; drops removed photos. */
export function mergeNewest(existing: GalleryPhoto[], newest: GalleryPhoto[], removed: string[] = []) {
  const gone = new Set(removed);
  const seen = new Set(newest.map((p) => p.id));
  return [...newest, ...existing.filter((p) => !seen.has(p.id))].filter((p) => !gone.has(p.id));
}

export function Gallery({ slug }: { slug: string }) {
  use(browser("Gallery data and realtime updates load in the browser."));
  const fetchEvent = useCallback(() => api<PublicEvent>(`/api/events/${slug}`), [slug]);
  const { data: event, error: eventError, reload: loadEvent } = useRemote(`event:${slug}`, fetchEvent);
  const [photos, setPhotos] = useState<GalleryPhoto[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [firstLoaded, setFirstLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const busyMore = useRef(false);
  const refreshing = useRef(false);
  const photoCount = useRef(0);
  useEffect(() => {
    photoCount.current = photos.length;
  }, [photos.length]);

  const isOpen = event?.gallery_open ?? false;

  const handleGalleryError = useCallback(
    (e: unknown) => {
      // The gallery can close (or the reveal can change) while the page is open.
      if (e instanceof ClientApiError && e.code === "gallery_closed") void loadEvent();
      else setPageError(errorMessage(e));
    },
    [loadEvent],
  );

  /** Fetches the newest page and merges it in. Used for the first load, realtime and polling. */
  const refresh = useCallback(
    (removed: string[] = []) => {
      if (refreshing.current) return;
      refreshing.current = true;
      const wasEmpty = photoCount.current === 0;
      api<GalleryPage>(`/api/events/${slug}/gallery`)
        .then((page) => {
          setPhotos((list) => mergeNewest(list, page.photos, removed));
          // Older pages continue from the cursor we already hold; only a fresh list takes the new one.
          if (wasEmpty) setCursor(page.nextCursor);
          setFirstLoaded(true);
          setPageError(null);
        }, handleGalleryError)
        .finally(() => {
          refreshing.current = false;
        });
    },
    [slug, handleGalleryError],
  );

  /** Appends the next page. Called from scroll and lightbox navigation, never from render. */
  const loadMore = useCallback(() => {
    if (!cursor || busyMore.current) return;
    busyMore.current = true;
    setLoadingMore(true);
    api<GalleryPage>(`/api/events/${slug}/gallery?cursor=${encodeURIComponent(cursor)}`)
      .then((page) => {
        setPhotos((list) => {
          const seen = new Set(list.map((p) => p.id));
          return [...list, ...page.photos.filter((p) => !seen.has(p.id))];
        });
        setCursor(page.nextCursor);
        setPageError(null);
      }, handleGalleryError)
      .finally(() => {
        busyMore.current = false;
        setLoadingMore(false);
      });
  }, [cursor, slug, handleGalleryError]);

  // While closed, check periodically whether the reveal time has come.
  useEffect(() => {
    if (!event || isOpen) return;
    const t = setInterval(() => void loadEvent(), CLOSED_POLL_MS);
    return () => clearInterval(t);
  }, [event, isOpen, loadEvent]);

  useEffect(() => {
    if (isOpen) refresh();
  }, [isOpen, refresh]);

  // Realtime: the server broadcasts only ids of approved/removed photos; we refetch through the gated API.
  useEffect(() => {
    if (!isOpen) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stale = false; // a change arrived while the page was hidden
    let lastRefresh = Date.now();
    let removedSoFar: string[] = [];

    const flush = () => {
      timer = null;
      if (document.hidden) {
        stale = true;
        return;
      }
      lastRefresh = Date.now();
      const removed = removedSoFar;
      removedSoFar = [];
      refresh(removed);
    };
    const schedule = () => {
      if (timer) return;
      const wait = Math.max(0, lastRefresh + BROADCAST_MIN_INTERVAL_MS - Date.now());
      timer = setTimeout(flush, wait + Math.random() * BROADCAST_JITTER_MS);
    };
    const onVisible = () => {
      if (!document.hidden && stale) {
        stale = false;
        schedule();
      }
    };

    const client = publicSupabase();
    const channel = client
      .channel(galleryChannel(slug))
      .on("broadcast", { event: "changed" }, ({ payload }) => {
        const removed = Array.isArray(payload?.removed)
          ? (payload.removed as unknown[]).filter((x): x is string => typeof x === "string")
          : [];
        if (removed.length) {
          setPhotos((list) => list.filter((p) => !removed.includes(p.id)));
          removedSoFar.push(...removed);
        }
        schedule();
      })
      .subscribe((status) => setLive(status === "SUBSCRIBED"));
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      void client.removeChannel(channel);
    };
  }, [isOpen, slug, refresh]);

  // Fallback polling whenever the realtime channel is not connected (paused while the page is hidden).
  useEffect(() => {
    if (!isOpen || live) return;
    const t = setInterval(() => !document.hidden && refresh(), POLL_MS);
    const onVisible = () => !document.hidden && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [isOpen, live, refresh]);

  // Infinite scroll.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !cursor) return;
    const io = new IntersectionObserver((entries) => entries[0]?.isIntersecting && loadMore(), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [cursor, loadMore, photos.length]);

  /** Opens/moves the lightbox, fetching more when browsing near the end of what is loaded. */
  const openAt = useCallback(
    (index: number | null) => {
      setOpenIndex(index);
      if (index !== null && index >= photos.length - 3) loadMore();
    },
    [photos.length, loadMore],
  );

  return (
    <>
      <header className="flex items-center justify-between py-5">
        <Link href={`/event/${slug}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-white/80 hover:text-white">
          <ChevronLeft className="size-4" aria-hidden /> Beranda
        </Link>
      </header>

      <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
        <h1 className="display text-6xl sm:text-7xl">Album bersama</h1>
        {isOpen && firstLoaded && (
          <p className="text-sm text-white/60 tabular-nums">{Math.max(photos.length, event?.approved_count ?? 0).toLocaleString("id-ID")} kenangan</p>
        )}
      </div>

      {eventError && !event ? (
        <ErrorState message={eventError} onRetry={() => void loadEvent()} />
      ) : !event || (isOpen && !firstLoaded && !pageError) ? (
        <GridSkeleton />
      ) : !isOpen ? (
        <ClosedState event={event} slug={slug} />
      ) : pageError && photos.length === 0 ? (
        <ErrorState message={pageError} onRetry={() => refresh()} />
      ) : photos.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-white/20 p-10 text-center">
          <p className="text-lg font-bold">Belum ada foto yang tayang.</p>
          <p className="mt-1 text-sm text-white/60">Foto baru muncul di sini dengan sendirinya.</p>
          {event.uploads_open && (
            <Link href={`/event/${slug}/camera`} className="btn btn-primary mt-6">
              <Camera className="size-4" aria-hidden /> Jadi yang pertama
            </Link>
          )}
        </div>
      ) : (
        <>
          <Masonry photos={photos} onOpen={openAt} />
          <div ref={sentinel} className="h-px" />
          <div className="flex justify-center py-8">
            {loadingMore ? (
              <Loader2 className="size-6 animate-spin text-white/60" aria-label="Memuat foto lainnya" />
            ) : pageError ? (
              <button type="button" className="btn btn-ghost" onClick={() => loadMore()}>
                <RefreshCw className="size-4" aria-hidden /> Gagal memuat. Coba lagi
              </button>
            ) : !cursor ? (
              <p className="text-sm text-white/40">Kamu sudah melihat semuanya.</p>
            ) : null}
          </div>
        </>
      )}

      <Lightbox photos={photos} index={openIndex} onIndex={openAt} />
    </>
  );
}

function ClosedState({ event, slug }: { event: PublicEvent; slug: string }) {
  const body =
    event.reveal_mode === "scheduled" && event.reveal_at
      ? `Album dibuka ${dateFmt.format(new Date(event.reveal_at))}.`
      : event.reveal_mode === "after_event"
        ? "Album dibuka setelah acara selesai. Sampai saat itu, semua foto masih rahasia — seperti film yang belum dicuci."
        : "Galeri sedang ditutup oleh panitia. Coba lagi nanti.";
  return (
    <div className="grid place-items-center rounded-3xl border border-white/15 px-6 py-14 text-center">
      <Hourglass className="size-10 text-festival" aria-hidden />
      <h2 className="display mt-4 text-4xl">Galeri belum dibuka</h2>
      <p className="mt-3 max-w-md text-white/70">{body}</p>
      {event.uploads_open && (
        <Link href={`/event/${slug}/camera`} className="btn btn-primary mt-6">
          <Camera className="size-4" aria-hidden /> Lanjut memotret
        </Link>
      )}
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-3xl border border-white/15 p-10 text-center" role="alert">
      <p className="font-semibold">{message}</p>
      <button type="button" className="btn btn-primary mt-5" onClick={onRetry}>
        <RefreshCw className="size-4" aria-hidden /> Coba lagi
      </button>
    </div>
  );
}

function GridSkeleton() {
  const heights = ["h-56", "h-40", "h-64", "h-48", "h-36", "h-60"];
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 xl:grid-cols-4" aria-hidden>
      {heights.map((h, i) => (
        <div key={i} className={`skeleton rounded-xl ${h}`} />
      ))}
    </div>
  );
}
