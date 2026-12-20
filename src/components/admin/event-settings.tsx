"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "@/components/ui/toast";
import { errorMessage } from "@/lib/client/api";
import { useRemote } from "@/lib/client/use-remote";
import type { AdminEvent, EventStatus, RevealMode } from "@/lib/types";
import { PageTitle, useAdmin } from "./admin-shell";

type Draft = Omit<AdminEvent, "id" | "slug" | "updated_at">;
const DATE_FIELDS = ["starts_at", "ends_at", "reveal_at"] as const;

/** ISO → value for <input type="datetime-local"> in the admin's own timezone. */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function fromLocalInput(value: string | null) {
  return value ? new Date(value).toISOString() : null;
}

function toDraft(e: AdminEvent): Draft {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- strip the read-only fields
  const { id, slug, updated_at, ...rest } = e;
  return { ...rest, starts_at: toLocalInput(e.starts_at), ends_at: toLocalInput(e.ends_at), reveal_at: toLocalInput(e.reveal_at) };
}

/** Average stored size per photo (original ≈ 400 KB + thumbnail ≈ 40 KB). */
const AVG_PHOTO_MB = 0.44;

export function EventSettings() {
  const { request } = useAdmin();
  const fetchEvent = useCallback(() => request<AdminEvent>("/api/admin/event"), [request]);
  const { data, error, reload, setData } = useRemote("event-settings", fetchEvent);

  if (error && !data) {
    return (
      <div role="alert" className="rounded-2xl border border-white/15 p-8 text-center">
        <p>{error}</p>
        <button type="button" className="btn btn-primary mt-4" onClick={() => void reload()}>
          Coba lagi
        </button>
      </div>
    );
  }
  if (!data) return <div className="skeleton h-[32rem] rounded-3xl" />;
  // Remount on every saved version so the form starts from what the server stored.
  return <SettingsForm key={data.updated_at} initial={data} onSaved={(event) => setData(() => event)} />;
}

function SettingsForm({ initial, onSaved }: { initial: AdminEvent; onSaved: (event: AdminEvent) => void }) {
  const { request } = useAdmin();
  const saved = useMemo(() => toDraft(initial), [initial]);
  const [draft, setDraft] = useState<Draft>(saved);
  const [busy, setBusy] = useState(false);

  const changed = (Object.keys(draft) as (keyof Draft)[]).filter((k) => draft[k] !== saved[k]);
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (changed.length === 0) return;
    if (draft.reveal_mode === "scheduled" && !draft.reveal_at) {
      toast.error("Mode terjadwal membutuhkan waktu reveal.");
      return;
    }
    const patch: Record<string, unknown> = {};
    for (const k of changed) {
      patch[k] = (DATE_FIELDS as readonly string[]).includes(k) ? fromLocalInput(draft[k] as string) : draft[k];
    }
    setBusy(true);
    try {
      onSaved(await request<AdminEvent>("/api/admin/event", { method: "PATCH", body: patch }));
      toast.success("Pengaturan disimpan.");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <PageTitle eyebrow="Konfigurasi" title="Pengaturan acara" />

      <Group title="Acara">
        <Field label="Nama acara" htmlFor="name">
          <input id="name" className="field" maxLength={120} value={draft.name} onChange={(e) => set("name", e.target.value)} required />
        </Field>
        <Field label="Deskripsi" htmlFor="description">
          <textarea
            id="description"
            className="field min-h-28"
            maxLength={2000}
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mulai" htmlFor="starts_at">
            <input id="starts_at" type="datetime-local" className="field" value={draft.starts_at ?? ""} onChange={(e) => set("starts_at", e.target.value)} />
          </Field>
          <Field label="Selesai" htmlFor="ends_at">
            <input id="ends_at" type="datetime-local" className="field" value={draft.ends_at ?? ""} onChange={(e) => set("ends_at", e.target.value)} />
          </Field>
        </div>
        <Segmented<EventStatus>
          label="Status acara"
          value={draft.event_status}
          onChange={(v) => set("event_status", v)}
          options={[
            ["upcoming", "Belum mulai"],
            ["live", "Berlangsung"],
            ["ended", "Selesai"],
          ]}
          hint="Tamu hanya bisa mengunggah saat status Berlangsung."
        />
      </Group>

      <Group title="Unggahan">
        <Toggle
          label="Izinkan tamu mengunggah"
          checked={draft.guest_upload_enabled}
          onChange={(v) => set("guest_upload_enabled", v)}
          hint="Matikan untuk menghentikan semua unggahan seketika."
        />
        <Toggle
          label="Moderasi sebelum tayang"
          checked={draft.moderation_enabled}
          onChange={(v) => set("moderation_enabled", v)}
          hint={draft.moderation_enabled ? "Foto baru menunggu persetujuan panitia." : "Peringatan: foto baru langsung tampil di galeri tanpa ditinjau."}
          warn={!draft.moderation_enabled}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Jatah foto per tamu" htmlFor="quota" hint={`≈ ${Math.round(draft.max_photos_per_guest * AVG_PHOTO_MB * 100)} MB per 100 tamu`}>
            <input
              id="quota"
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              className="field"
              value={draft.max_photos_per_guest}
              onChange={(e) => set("max_photos_per_guest", Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
            />
          </Field>
          <Field label="Batas ukuran file (MB)" htmlFor="size" hint="Maksimal 5 MB (batas bucket).">
            <input
              id="size"
              type="number"
              inputMode="numeric"
              min={1}
              max={5}
              className="field"
              value={draft.max_upload_size_mb}
              onChange={(e) => set("max_upload_size_mb", Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
            />
          </Field>
        </div>
      </Group>

      <Group title="Galeri">
        <Toggle label="Galeri aktif" checked={draft.gallery_enabled} onChange={(v) => set("gallery_enabled", v)} hint="Matikan untuk menutup galeri bagi publik." />
        <Segmented<RevealMode>
          label="Kapan galeri dibuka"
          value={draft.reveal_mode}
          onChange={(v) => set("reveal_mode", v)}
          options={[
            ["live", "Langsung"],
            ["after_event", "Setelah acara"],
            ["scheduled", "Terjadwal"],
          ]}
          hint={
            draft.reveal_mode === "live"
              ? "Foto tayang begitu disetujui."
              : draft.reveal_mode === "after_event"
                ? "Galeri dibuka saat status Selesai atau waktu selesai lewat."
                : "Galeri dibuka pada waktu reveal."
          }
        />
        {draft.reveal_mode === "scheduled" && (
          <Field label="Waktu reveal" htmlFor="reveal_at">
            <input id="reveal_at" type="datetime-local" className="field" required value={draft.reveal_at ?? ""} onChange={(e) => set("reveal_at", e.target.value)} />
          </Field>
        )}
      </Group>

      <div className="pb-safe sticky bottom-0 -mx-4 mt-8 flex items-center justify-end gap-3 border-t border-white/10 bg-midnight/90 px-4 py-4 backdrop-blur sm:-mx-8 sm:px-8">
        <span className="mr-auto text-sm text-white/60">{changed.length ? `${changed.length} perubahan belum disimpan` : "Semua tersimpan"}</span>
        <button type="button" className="btn btn-ghost" disabled={!changed.length || busy} onClick={() => setDraft(saved)}>
          Batalkan
        </button>
        <button type="submit" className="btn btn-primary" disabled={!changed.length || busy}>
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Simpan
        </button>
      </div>
    </form>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-5 border-t border-white/15 py-8 md:grid-cols-[12rem_1fr]">
      <legend className="float-left text-lg font-bold md:col-span-1">{title}</legend>
      <div className="grid gap-5 md:col-start-2">{children}</div>
    </fieldset>
  );
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-2 block text-sm font-semibold">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-white/50">{hint}</p>}
    </div>
  );
}

function Toggle({ label, checked, onChange, hint, warn }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; warn?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className={`mt-0.5 block text-xs ${warn ? "text-ember" : "text-white/50"}`}>{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden
        className="relative mt-0.5 h-7 w-12 shrink-0 rounded-full bg-white/20 transition-colors peer-checked:bg-festival peer-focus-visible:outline-2 peer-focus-visible:outline-festival after:absolute after:top-1 after:left-1 after:size-5 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-5 peer-checked:after:bg-midnight"
      />
    </label>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  hint?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label}>
      <p className="mb-2 text-sm font-semibold">{label}</p>
      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-white/15 p-1">
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={`min-h-10 rounded-xl px-4 text-sm font-semibold ${value === v ? "bg-white text-midnight" : "text-white/70 hover:bg-white/8"}`}
          >
            {text}
          </button>
        ))}
      </div>
      {hint && <p className="mt-1.5 text-xs text-white/50">{hint}</p>}
    </div>
  );
}
