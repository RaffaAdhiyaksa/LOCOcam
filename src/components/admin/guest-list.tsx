"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRemote } from "@/lib/client/use-remote";
import type { AdminGuest } from "@/lib/types";
import { PageTitle, useAdmin } from "./admin-shell";

interface GuestsResponse {
  guests: AdminGuest[];
  total: number;
  page: number;
  pageSize: number;
}

const timeFmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function GuestList() {
  const { request } = useAdmin();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(query.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const fetchGuests = useCallback(() => {
    const qs = new URLSearchParams({ page: String(page) });
    if (search) qs.set("q", search);
    return request<GuestsResponse>(`/api/admin/guests?${qs}`);
  }, [request, page, search]);
  const { data, error, reload: load } = useRemote(`guests:${page}:${search}`, fetchGuests);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle eyebrow="Peserta" title="Tamu">
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Cari nama tamu</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-white/50" aria-hidden />
          <input className="field pl-10" placeholder="Cari nama tamu" value={query} onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }} />
        </label>
      </PageTitle>

      {error && !data ? (
        <div role="alert" className="rounded-2xl border border-white/15 p-8 text-center">
          <p>{error}</p>
          <button type="button" className="btn btn-primary mt-4" onClick={() => void load()}>
            Coba lagi
          </button>
        </div>
      ) : !data ? (
        <div className="skeleton h-80 rounded-2xl" />
      ) : data.guests.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-white/20 p-10 text-center text-white/60">
          {search ? "Tidak ada tamu dengan nama itu." : "Belum ada tamu yang bergabung."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm">
            <caption className="sr-only">Daftar tamu</caption>
            <thead className="border-b border-white/15 text-white/50">
              <tr>
                <th scope="col" className="eyebrow py-3 pr-4 font-bold">
                  Nama
                </th>
                <th scope="col" className="eyebrow py-3 pr-4 font-bold">
                  Bergabung
                </th>
                <th scope="col" className="eyebrow py-3 pr-4 text-right font-bold">
                  Foto
                </th>
                <th scope="col" className="eyebrow py-3 pr-4 text-right font-bold">
                  Menunggu
                </th>
                <th scope="col" className="py-3">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {data.guests.map((g) => (
                <tr key={g.id}>
                  <td className="py-3 pr-4 font-semibold">{g.display_name}</td>
                  <td className="py-3 pr-4 text-white/60">{timeFmt.format(new Date(g.created_at))}</td>
                  <td className="py-3 pr-4 text-right tabular-nums">{g.photo_count}</td>
                  <td className={`py-3 pr-4 text-right tabular-nums ${g.pending_count ? "text-festival" : "text-white/40"}`}>{g.pending_count}</td>
                  <td className="py-3 text-right">
                    <Link href={`/admin/photos?guest=${g.id}`} className="inline-flex min-h-11 items-center font-semibold text-festival">
                      Lihat foto
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-4" aria-label="Halaman">
          <button type="button" className="btn btn-ghost" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft className="size-4" aria-hidden /> Sebelumnya
          </button>
          <span className="text-sm tabular-nums text-white/60">
            {page + 1} / {pages}
          </span>
          <button type="button" className="btn btn-ghost" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>
            Berikutnya <ChevronRight className="size-4" aria-hidden />
          </button>
        </nav>
      )}
    </>
  );
}
