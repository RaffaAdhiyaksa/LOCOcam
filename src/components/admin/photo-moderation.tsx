"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, ImageOff, Search, Trash2, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useRemote } from "@/lib/client/use-remote";
import type { AdminPhoto, ModerationAction, ModerationResult, PhotoStatus } from "@/lib/types";
import { PageTitle, useAdmin } from "./admin-shell";
import { formatBytes } from "./dashboard";

type Tab = PhotoStatus | "all";
const TABS: { value: Tab; label: string }[] = [
  { value: "pending", label: "Menunggu" },
  { value: "approved", label: "Tayang" },
  { value: "rejected", label: "Ditolak" },
  { value: "all", label: "Semua" },
];

interface ListResponse {
  photos: AdminPhoto[];
  total: number;
  page: number;
  pageSize: number;
}

const CONFIRM: Record<ModerationAction, { title: (n: number) => string; body: string; label: string; tone: "primary" | "danger" }> = {
  approve: {
    title: (n) => `Setujui ${n} foto?`,
    body: "Foto akan tampil di galeri bersama sesuai aturan reveal acara.",
    label: "Setujui",
    tone: "primary",
  },
  reject: {
    title: (n) => `Tolak ${n} foto?`,
    body: "Foto disembunyikan dari galeri. Kamu masih bisa menyetujuinya nanti.",
    label: "Tolak",
    tone: "danger",
  },
  delete: {
    title: (n) => `Hapus permanen ${n} foto?`,
    body: "Foto dan filenya dihapus dari penyimpanan. Tindakan ini tidak bisa dibatalkan.",
    label: "Hapus permanen",
    tone: "danger",
  },
};

const REFRESH_MS = 20_000;
/** A full page of photos takes several storage moves each. */
const MODERATE_TIMEOUT_MS = 120_000;
const DONE: Record<ModerationAction, string> = { approve: "disetujui", reject: "ditolak", delete: "dihapus" };
const timeFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function PhotoModeration() {
  const { request } = useAdmin();
  const router = useRouter();
  const params = useSearchParams();
  const guestFilter = params.get("guest");
  const [tab, setTab] = useState<Tab>((params.get("status") as Tab) || (guestFilter ? "all" : "pending"));
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ action: ModerationAction; ids: string[] } | null>(null);
  const [busy, setBusy] = useState(false);

  // Debounce the name search.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const fetchList = useCallback(() => {
    const qs = new URLSearchParams({ status: tab, page: String(page) });
    if (search) qs.set("q", search);
    if (guestFilter) qs.set("guest", guestFilter);
    return request<ListResponse>(`/api/admin/photos?${qs}`);
  }, [request, tab, page, search, guestFilter]);
  const { data, error, reload: load } = useRemote(`photos:${tab}:${page}:${search}:${guestFilter ?? ""}`, fetchList);

  const photos = data?.photos ?? [];
  // Kept by id: a refresh that shifts the list must never swap the photo about to be judged.
  const previewIndex = photos.findIndex((p) => p.id === previewId);
  const preview = previewIndex < 0 ? null : previewIndex;
  const setPreview = (index: number | null) => setPreviewId(index === null ? null : (photos[index]?.id ?? null));

  // New photos show up by themselves while nobody is in the middle of a decision.
  const idle = selected.size === 0 && previewId === null && !pending && !busy;
  useEffect(() => {
    if (!idle) return;
    const t = setInterval(() => !document.hidden && void load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [idle, load]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  function changePage(next: number) {
    setPage(next);
    setSelected(new Set());
  }

  function toggle(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function run() {
    if (!pending) return;
    setBusy(true);
    try {
      const { results } = await request<{ results: ModerationResult[] }>("/api/admin/photos/moderate", {
        body: { action: pending.action, ids: pending.ids },
        timeoutMs: MODERATE_TIMEOUT_MS,
      });
      const failed = results.filter((r) => !r.ok);
      const ok = results.length - failed.length;
      if (ok) toast.success(`${ok} foto ${DONE[pending.action]}.`);
      if (failed.length) toast.error(`${failed.length} foto gagal: ${failed[0].error ?? "coba lagi"}`);
      setSelected(new Set());
      setPreview(null);
      setPending(null);
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const current = preview === null ? null : photos[preview];

  return (
    <>
      <PageTitle eyebrow="Kurasi" title="Moderasi foto" />

      {guestFilter && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-white/15 px-4 py-2 text-sm">
          <span className="flex-1">Menampilkan foto dari satu tamu{photos[0] ? `: ${photos[0].guestName}` : ""}.</span>
          <button type="button" className="min-h-11 font-semibold text-festival" onClick={() => router.replace("/admin/photos")}>
            Hapus filter
          </button>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Status foto" className="flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.value}
              role="tab"
              type="button"
              aria-selected={tab === t.value}
              onClick={() => {
                setTab(t.value);
                setPage(0);
                setSelected(new Set());
              }}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${
                tab === t.value ? "bg-white text-midnight" : "text-white/70 hover:bg-white/8"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {!guestFilter && (
          <label className="relative block sm:w-72">
            <span className="sr-only">Cari nama tamu</span>
            <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/50" aria-hidden />
            <input className="field pl-10" placeholder="Cari nama tamu" value={query} onChange={(e) => {
                setQuery(e.target.value);
                changePage(0);
              }} />
          </label>
        )}
      </div>

      <div className="mt-4 flex min-h-11 items-center justify-between text-sm text-white/60">
        <span>{data ? `${data.total.toLocaleString("id-ID")} foto` : "Memuat…"}</span>
        {photos.length > 0 && (
          <button
            type="button"
            className="min-h-11 font-semibold text-white/80 hover:text-white"
            onClick={() => setSelected(selected.size === photos.length ? new Set() : new Set(photos.map((p) => p.id)))}
          >
            {selected.size === photos.length ? "Batal pilih" : "Pilih semua di halaman ini"}
          </button>
        )}
      </div>

      {error && !data ? (
        <div role="alert" className="rounded-2xl border border-white/15 p-8 text-center">
          <p>{error}</p>
          <button type="button" className="btn btn-primary mt-4" onClick={() => void load()}>
            Coba lagi
          </button>
        </div>
      ) : !data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className="skeleton aspect-square rounded-xl" />
          ))}
        </div>
      ) : photos.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/20 p-10 text-center text-white/60">Tidak ada foto di sini.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {photos.map((p, i) => {
            const isSelected = selected.has(p.id);
            return (
              <li key={p.id} className={`relative overflow-hidden rounded-xl bg-white/5 ring-2 ${isSelected ? "ring-festival" : "ring-transparent"}`}>
                <button type="button" className="block w-full" onClick={() => setPreview(i)} aria-label={`Pratinjau foto oleh ${p.guestName}`}>
                  {p.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                    <img src={p.thumbUrl} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                  ) : (
                    <div className="grid aspect-square place-items-center text-white/40">
                      <ImageOff className="size-6" aria-hidden />
                    </div>
                  )}
                </button>
                <label className="glass absolute top-2 left-2 grid size-10 cursor-pointer place-items-center rounded-full">
                  <input type="checkbox" className="size-5 accent-festival" checked={isSelected} onChange={() => toggle(p.id)} aria-label={`Pilih foto oleh ${p.guestName}`} />
                </label>
                <StatusBadge status={p.status} className="absolute top-3 right-2" />
                <div className="px-2.5 py-2">
                  <p className="truncate text-sm font-semibold">{p.guestName}</p>
                  <p className="text-xs text-white/50">{timeFmt.format(new Date(p.capturedAt))}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {data && pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-4" aria-label="Halaman">
          <button type="button" className="btn btn-ghost" disabled={page === 0} onClick={() => changePage(page - 1)}>
            <ChevronLeft className="size-4" aria-hidden /> Sebelumnya
          </button>
          <span className="text-sm tabular-nums text-white/60">
            {page + 1} / {pages}
          </span>
          <button type="button" className="btn btn-ghost" disabled={page + 1 >= pages} onClick={() => changePage(page + 1)}>
            Berikutnya <ChevronRight className="size-4" aria-hidden />
          </button>
        </nav>
      )}

      <div className="h-24" />

      <AnimatePresence>
        {selected.size > 0 && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            className="pb-safe fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-4"
          >
            <div className="glass flex w-full max-w-xl flex-wrap items-center gap-2 rounded-2xl p-2 pl-4">
              <span className="mr-auto text-sm font-semibold">{selected.size} dipilih</span>
              <button type="button" className="btn btn-primary min-h-11" onClick={() => setPending({ action: "approve", ids: [...selected] })}>
                <Check className="size-4" aria-hidden /> Setujui
              </button>
              <button type="button" className="btn btn-ghost min-h-11" onClick={() => setPending({ action: "reject", ids: [...selected] })}>
                <X className="size-4" aria-hidden /> Tolak
              </button>
              <button type="button" className="btn btn-danger min-h-11" onClick={() => setPending({ action: "delete", ids: [...selected] })} aria-label="Hapus foto terpilih">
                <Trash2 className="size-4" aria-hidden />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {current && preview !== null && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Foto oleh ${current.guestName}`}
            className="fixed inset-0 z-50 flex flex-col bg-ink/95"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPreview(null);
              if (e.key === "ArrowLeft" && preview > 0) setPreview(preview - 1);
              if (e.key === "ArrowRight" && preview < photos.length - 1) setPreview(preview + 1);
            }}
          >
            <div className="pt-safe flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 truncate font-bold">
                  {current.guestName} <StatusBadge status={current.status} />
                </p>
                <p className="text-xs text-white/60">
                  {timeFmt.format(new Date(current.capturedAt))} · {current.width}×{current.height} · {formatBytes(current.fileSize)}
                </p>
              </div>
              <button type="button" autoFocus onClick={() => setPreview(null)} className="glass grid size-11 place-items-center rounded-full" aria-label="Tutup">
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
              {current.url ? (
                // eslint-disable-next-line @next/next/no-img-element -- signed storage URL
                <img src={current.url} alt={`Foto oleh ${current.guestName}`} className="max-h-full max-w-full rounded-lg object-contain" />
              ) : (
                <p className="text-white/60">Pratinjau tidak tersedia.</p>
              )}
              {preview > 0 && (
                <button type="button" className="glass absolute left-3 grid size-12 place-items-center rounded-full" onClick={() => setPreview(preview - 1)} aria-label="Foto sebelumnya">
                  <ChevronLeft className="size-6" aria-hidden />
                </button>
              )}
              {preview < photos.length - 1 && (
                <button type="button" className="glass absolute right-3 grid size-12 place-items-center rounded-full" onClick={() => setPreview(preview + 1)} aria-label="Foto berikutnya">
                  <ChevronRight className="size-6" aria-hidden />
                </button>
              )}
            </div>
            <div className="pb-safe flex justify-center gap-2 px-4 py-4">
              {current.status !== "approved" && (
                <button type="button" className="btn btn-primary" onClick={() => setPending({ action: "approve", ids: [current.id] })}>
                  <Check className="size-4" aria-hidden /> Setujui
                </button>
              )}
              {current.status !== "rejected" && (
                <button type="button" className="btn btn-ghost" onClick={() => setPending({ action: "reject", ids: [current.id] })}>
                  <X className="size-4" aria-hidden /> Tolak
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={() => setPending({ action: "delete", ids: [current.id] })}>
                <Trash2 className="size-4" aria-hidden /> Hapus
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={!!pending}
        title={pending ? CONFIRM[pending.action].title(pending.ids.length) : ""}
        body={pending ? CONFIRM[pending.action].body : undefined}
        confirmLabel={pending ? CONFIRM[pending.action].label : ""}
        tone={pending ? CONFIRM[pending.action].tone : "primary"}
        busy={busy}
        onConfirm={() => void run()}
        onCancel={() => setPending(null)}
      />
    </>
  );
}
