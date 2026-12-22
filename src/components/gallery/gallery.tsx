"use client";

import { ArrowUp, Camera, ChevronLeft, Hourglass, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browser } from "react-dom";
import { galleryChannel } from "@/lib/config";
import { appendPage, fetchNewest, mergeNewest, type Album } from "@/lib/client/album";
import { api, ClientApiError, errorMessage } from "@/lib/client/api";
import { useRemote } from "@/lib/client/use-remote";
import { publicSupabase } from "@/lib/client/supabase";
import type { GalleryPage, PublicEvent } from "@/lib/types";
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

/** Scrolled further than this, the guest is browsing: new photos wait instead of pushing the grid around. */
const BROWSING_PX = 300;

export function Gallery({ slug }: { slug: string }) {
  use(browser("Gallery data and realtime updates load in the browser."));
  const fetchEvent = useCallback(() => api<PublicEvent>(`/api/events/${slug}`), [slug]);
  const { data: event, error: eventError, reload: loadEvent } = useRemote(`event:${slug}`, fetchEvent);
  const [album, setAlbum] = useState<Album>({ photos: [], cursor: null });
  const { cursor } = album;
  const [firstLoaded, setFirstLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  // By id, not position: photos arriving on top must not swap the one being looked at.
  const [openId, setOpenId] = useState<string | null>(null);
  /** Newest photo that was on screen when the guest started browsing; anything newer waits behind a button. */
  const [heldAt, setHeldAt] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const busyMore = useRef(false);
  const refreshing = useRef(false);
  const loaded = useRef<{ ids: Set<string>; first: string | null; open: boolean }>({ ids: new Set(), first: null, open: false });
  useEffect(() => {
    loaded.current = { ids: new Set(album.photos.map((p) => p.id)), first: album.photos[0]?.id ?? null, open: openId !== null };
  }, [album.photos, openId]);

  const waiting = heldAt === null ? 0 : Math.max(0, album.photos.findIndex((p) => p.id === heldAt));
  const photos = useMemo(() => album.photos.slice(waiting), [album.photos, waiting]);
  const openIndex = openId === null ? -1 : photos.findIndex((p) => p.id === openId);

  const isOpen = event?.gallery_open ?? false;

  const handleGalleryError = useCallback(
    (e: unknown) => {
      // The gallery can close (or the reveal can change) while the page is open.
      if (e instanceof ClientApiError && e.code === "gallery_closed") void loadEvent();
      else setPageError(errorMessage(e));
    },
    [loadEvent],
  );

  const fetchPage = useCallback(
    (from: string | null) => api<GalleryPage>(`/api/events/${slug}/gallery${from ? `?cursor=${encodeURIComponent(from)}` : ""}`),
    [slug],
  );

  /** Brings the top of the album up to date. Used for the first load, realtime and polling. */
  const refresh = useCallback(() => {
    if (refreshing.current) return;
    refreshing.current = true;
    fetchNewest(loaded.current.ids, fetchPage)
      .then((fresh) => {
        const { ids, first, open } = loaded.current;
        const browsing = open || window.scrollY > BROWSING_PX;
        setHeldAt((held) => (browsing ? (held !== null && ids.has(held) ? held : first) : null));
        setAlbum((current) => mergeNewest(current, fresh));
        setFirstLoaded(true);
        setPageError(null);
      }, handleGalleryError)
      .finally(() => {
        refreshing.current = false;
      });
  }, [fetchPage, handleGalleryError]);

  /** Appends the next page. Called from scroll and lightbox navigation, never from render. */
  const loadMore = useCallback(() => {
    if (!cursor || busyMore.current) return;
    busyMore.current = true;
    setLoadingMore(true);
    fetchPage(cursor)
      .then((page) => {
        setAlbum((current) => appendPage(current, cursor, page));
        setPageError(null);
      }, handleGalleryError)
      .finally(() => {
        busyMore.current = false;
        setLoadingMore(false);
      });
  }, [cursor, fetchPage, handleGalleryError]);

  function showWaiting() {
    setHeldAt(null);
    window.scrollTo({ top: 0 });
  }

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
    let lastRefresh = Date.now();

    const flush = () => {
      timer = null;
      if (document.hidden) return; // onVisible catches up
      lastRefresh = Date.now();
      refresh();
    };
    const schedule = () => {
      if (timer) return;
      const wait = Math.max(0, lastRefresh + BROADCAST_MIN_INTERVAL_MS - Date.now());
      timer = setTimeout(flush, wait + Math.random() * BROADCAST_JITTER_MS);
    };
    const onVisible = () => {
      if (!document.hidden) schedule();
    };

    const client = publicSupabase();
    const channel = client
      .channel(galleryChannel(slug))
      .on("broadcast", { event: "changed" }, ({ payload }) => {
        const removed = Array.isArray(payload?.removed)
          ? (payload.removed as unknown[]).filter((x): x is string => typeof x === "string")
          : [];
        if (removed.length) {
          setAlbum((current) => ({ ...current, photos: current.photos.filter((p) => !removed.includes(p.id)) }));
        }
        schedule();
      })
      .subscribe((status) => {
        setLive(status === "SUBSCRIBED");
        // Broadcasts are not replayed: whatever was sent while (re)connecting has to be fetched.
        if (status === "SUBSCRIBED") schedule();
      });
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
      setOpenId(index === null ? null : (photos[index]?.id ?? null));
      if (index !== null && index >= photos.length - 3) loadMore();
    },
    [photos, loadMore],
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
          <p className="text-sm text-white/60 tabular-nums">{Math.max(album.photos.length, event?.approved_count ?? 0).toLocaleString("id-ID")} kenangan</p>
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
          {waiting > 0 && (
            <div className="pt-safe pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center" role="status">
              <button type="button" className="btn btn-primary pointer-events-auto mt-4 shadow-lg" onClick={showWaiting}>
                <ArrowUp className="size-4" aria-hidden /> {waiting} foto baru
              </button>
            </div>
          )}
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

      <Lightbox photos={photos} index={openIndex < 0 ? null : openIndex} onIndex={openAt} />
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
