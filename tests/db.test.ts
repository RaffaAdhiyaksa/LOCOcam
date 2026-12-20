/**
 * Runs the real migration in an in-process Postgres (PGlite) with minimal
 * stand-ins for the Supabase-managed `auth` and `storage` schemas, then
 * exercises the functions that own the app's invariants.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, describe, expect, it } from "vitest";

const migration = readFileSync(join(__dirname, "..", "supabase", "migrations", "0001_insight_memory.sql"), "utf8");

const supabaseStubs = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text);
  create schema storage;
  create table storage.buckets (
    id text primary key, name text, public boolean,
    file_size_limit bigint, allowed_mime_types text[]
  );
  create table storage.objects (
    bucket_id text references storage.buckets(id), name text, metadata jsonb,
    primary key (bucket_id, name)
  );
  grant usage on schema public to anon, authenticated, service_role;
  grant all on all tables in schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
`;

let db: PGlite;
let eventId: string;

async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  const res = await db.query<T>(sql, params);
  return res.rows[0];
}

async function addGuest(name = "Raka"): Promise<string> {
  const hash = Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
  const row = await one<{ id: string }>(
    "insert into public.guests (event_id, token_hash, display_name, consented_at) values ($1, $2, $3, now()) returning id",
    [eventId, hash, name],
  );
  return row.id;
}

async function reserve(guestId: string, key = crypto.randomUUID(), size = 400_000) {
  return one<{ id: string; storage_path: string; thumb_path: string; status: string }>(
    "select * from public.reserve_photo($1, $2, $3, 40000, 1920, 1080, now())",
    [guestId, key, size],
  );
}

async function putObject(path: string, size: number, type = "image/jpeg") {
  await db.query("insert into storage.objects (bucket_id, name, metadata) values ('insight-pending', $1, $2)", [
    path,
    JSON.stringify({ size, mimetype: type }),
  ]);
}

async function uploadAndFinalize(guestId: string) {
  const p = await reserve(guestId);
  await putObject(p.storage_path, 380_000);
  await putObject(p.thumb_path, 35_000);
  return one<{ id: string; status: string; file_size: number }>("select * from public.finalize_photo($1, $2)", [
    guestId,
    p.id,
  ]);
}

beforeEach(async () => {
  db = new PGlite();
  await db.exec(supabaseStubs);
  await db.exec(migration);
  const ev = await one<{ id: string }>(
    "update public.events set event_status = 'live', max_photos_per_guest = 3 where slug = 'insight-2026' returning id",
  );
  eventId = ev.id;
});

describe("schema bootstrap", () => {
  it("creates both buckets with the 5 MB cap and seeds the event", async () => {
    const buckets = await db.query<{ id: string; public: boolean; file_size_limit: number }>(
      "select id, public, file_size_limit from storage.buckets order by id",
    );
    expect(buckets.rows).toEqual([
      { id: "insight-approved", public: true, file_size_limit: 5242880 },
      { id: "insight-pending", public: false, file_size_limit: 5242880 },
    ]);
  });
});

describe("reserve_photo", () => {
  it("is idempotent per capture key", async () => {
    const g = await addGuest();
    const key = crypto.randomUUID();
    const a = await reserve(g, key);
    const b = await reserve(g, key);
    expect(b.id).toBe(a.id);
    expect(a.status).toBe("uploading");
    expect(a.storage_path).toBe(`${eventId}/${g}/${a.id}.jpg`);
    const { count } = await one<{ count: number }>("select count(*)::int as count from public.photos");
    expect(count).toBe(1);
  });

  it("scopes idempotency keys per guest", async () => {
    const g1 = await addGuest("A");
    const g2 = await addGuest("B");
    const key = crypto.randomUUID();
    const a = await reserve(g1, key);
    const b = await reserve(g2, key);
    expect(b.id).not.toBe(a.id);
  });

  it("enforces the quota, counting reservations but not abandoned ones", async () => {
    const g = await addGuest();
    await reserve(g);
    await reserve(g);
    const third = await reserve(g);
    await expect(reserve(g)).rejects.toThrow("quota_exceeded");

    // An abandoned reservation older than the signed-URL lifetime frees its slot.
    await db.query("update public.photos set created_at = now() - interval '4 hours' where id = $1", [third.id]);
    await expect(reserve(g)).resolves.toBeTruthy();
  });

  it("refuses uploads when the event is not live or uploads are disabled", async () => {
    const g = await addGuest();
    await db.query("update public.events set event_status = 'ended'");
    await expect(reserve(g)).rejects.toThrow("uploads_closed");
    await db.query("update public.events set event_status = 'live', guest_upload_enabled = false");
    await expect(reserve(g)).rejects.toThrow("uploads_closed");
  });

  it("rejects declared sizes over the event limit", async () => {
    const g = await addGuest();
    await expect(reserve(g, crypto.randomUUID(), 6 * 1024 * 1024)).rejects.toThrow("file_too_large");
  });
});

describe("finalize_photo", () => {
  it("requires both stored objects, then publishes as pending with verified sizes", async () => {
    const g = await addGuest();
    const p = await reserve(g);
    await expect(db.query("select public.finalize_photo($1, $2)", [g, p.id])).rejects.toThrow("object_missing");

    await putObject(p.storage_path, 380_000);
    await expect(db.query("select public.finalize_photo($1, $2)", [g, p.id])).rejects.toThrow("object_missing");

    await putObject(p.thumb_path, 35_000);
    const done = await one<{ status: string; file_size: number }>("select * from public.finalize_photo($1, $2)", [g, p.id]);
    expect(done.status).toBe("pending");
    expect(Number(done.file_size)).toBe(380_000);

    // Retrying a finalize that already succeeded is a no-op success.
    const again = await one<{ status: string }>("select * from public.finalize_photo($1, $2)", [g, p.id]);
    expect(again.status).toBe("pending");
  });

  it("does not let a guest finalize someone else's photo", async () => {
    const owner = await addGuest("Owner");
    const other = await addGuest("Other");
    const p = await reserve(owner);
    await expect(db.query("select public.finalize_photo($1, $2)", [other, p.id])).rejects.toThrow("photo_not_found");
  });

  it("rejects objects whose real size or type is wrong", async () => {
    const g = await addGuest();
    const big = await reserve(g);
    await putObject(big.storage_path, 5 * 1024 * 1024 + 1);
    await putObject(big.thumb_path, 10);
    await expect(db.query("select public.finalize_photo($1, $2)", [g, big.id])).rejects.toThrow("file_too_large");

    const png = await reserve(g);
    await putObject(png.storage_path, 1000, "image/png");
    await putObject(png.thumb_path, 10);
    await expect(db.query("select public.finalize_photo($1, $2)", [g, png.id])).rejects.toThrow("invalid_type");
  });
});

describe("moderation and gallery", () => {
  it("only exposes approved photos, newest approval first, with keyset pagination", async () => {
    const g = await addGuest("Nadia");
    const a = await uploadAndFinalize(g);
    const b = await uploadAndFinalize(g);
    await uploadAndFinalize(g); // stays pending

    await db.query("select public.moderate_photo(null, $1, 'approved')", [a.id]);
    await db.query("update public.photos set approved_at = now() - interval '1 minute' where id = $1", [a.id]);
    await db.query("select public.moderate_photo(null, $1, 'approved')", [b.id]);

    const page1 = await db.query<{ id: string; guest_name: string; approved_at: string }>(
      "select * from public.get_gallery('insight-2026', null, null, 1)",
    );
    expect(page1.rows.map((r) => r.id)).toEqual([b.id]);
    expect(page1.rows[0].guest_name).toBe("Nadia");

    const last = page1.rows[0];
    const page2 = await db.query<{ id: string }>("select * from public.get_gallery('insight-2026', $1, $2, 10)", [
      last.approved_at,
      last.id,
    ]);
    expect(page2.rows.map((r) => r.id)).toEqual([a.id]);

    const logs = await one<{ count: number }>(
      "select count(*)::int as count from public.admin_activity_logs where action = 'photo.approve'",
    );
    expect(logs.count).toBe(2);
  });

  it("rejecting clears approved_at and hides the photo", async () => {
    const g = await addGuest();
    const a = await uploadAndFinalize(g);
    await db.query("select public.moderate_photo(null, $1, 'approved')", [a.id]);
    const r = await one<{ status: string; approved_at: string | null }>(
      "select * from public.moderate_photo(null, $1, 'rejected')",
      [a.id],
    );
    expect(r).toMatchObject({ status: "rejected", approved_at: null });
    const rows = await db.query("select * from public.get_gallery('insight-2026')");
    expect(rows.rows).toHaveLength(0);
  });

  it("cannot moderate an unverified upload", async () => {
    const g = await addGuest();
    const p = await reserve(g);
    await expect(db.query("select public.moderate_photo(null, $1, 'approved')", [p.id])).rejects.toThrow(
      "photo_not_found",
    );
  });

  it("enforces reveal modes in the query", async () => {
    await db.query("update public.events set reveal_mode = 'after_event', ends_at = now() + interval '1 day'");
    await expect(db.query("select * from public.get_gallery('insight-2026')")).rejects.toThrow("gallery_closed");
    await db.query("update public.events set event_status = 'ended'");
    await expect(db.query("select * from public.get_gallery('insight-2026')")).resolves.toBeTruthy();

    await db.query("update public.events set reveal_mode = 'scheduled', reveal_at = now() + interval '1 hour'");
    await expect(db.query("select * from public.get_gallery('insight-2026')")).rejects.toThrow("gallery_closed");
    await db.query("update public.events set reveal_at = now() - interval '1 second'");
    await expect(db.query("select * from public.get_gallery('insight-2026')")).resolves.toBeTruthy();

    await db.query("update public.events set gallery_enabled = false");
    await expect(db.query("select * from public.get_gallery('insight-2026')")).rejects.toThrow("gallery_closed");
  });

  it("summarises the event for public pages using the same reveal rule", async () => {
    const g = await addGuest();
    const a = await uploadAndFinalize(g);
    await db.query("select public.moderate_photo(null, $1, 'approved')", [a.id]);
    const { e } = await one<{ e: Record<string, unknown> }>("select public.public_event('insight-2026') as e");
    expect(e).toMatchObject({ uploads_open: true, gallery_open: true, approved_count: 1, max_photos_per_guest: 3 });

    await db.query("update public.events set reveal_mode = 'scheduled', reveal_at = now() + interval '1 hour'");
    const { e: closed } = await one<{ e: Record<string, unknown> }>("select public.public_event('insight-2026') as e");
    expect(closed.gallery_open).toBe(false);

    const { e: missing } = await one<{ e: unknown }>("select public.public_event('nope') as e");
    expect(missing).toBeNull();
    expect((await one<{ n: number }>("select public.guest_photos_used($1) as n", [g])).n).toBe(1);
  });

  it("deletes idempotently and logs once", async () => {
    const g = await addGuest();
    const a = await uploadAndFinalize(g);
    await db.query("select public.delete_photo_record(null, $1)", [a.id]);
    await db.query("select public.delete_photo_record(null, $1)", [a.id]);
    const logs = await one<{ count: number }>(
      "select count(*)::int as count from public.admin_activity_logs where action = 'photo.delete'",
    );
    expect(logs.count).toBe(1);
  });

  it("reports stats from real rows", async () => {
    const g = await addGuest();
    const a = await uploadAndFinalize(g);
    await uploadAndFinalize(g);
    await reserve(g); // unverified: excluded everywhere
    await db.query("select public.moderate_photo(null, $1, 'approved')", [a.id]);
    const { s } = await one<{ s: Record<string, number> }>("select public.admin_stats($1) as s", [eventId]);
    expect(s).toEqual({ guests: 1, photos: 2, pending: 1, approved: 1, rejected: 0, storage_bytes: 2 * 415_000 });

    const guests = await db.query<{ photo_count: number; total_count: number }>(
      "select * from public.admin_guests($1, 'rak')",
      [eventId],
    );
    expect(guests.rows).toHaveLength(1);
    expect(Number(guests.rows[0].photo_count)).toBe(2);
  });
});

describe("browser-facing roles", () => {
  for (const role of ["anon", "authenticated"]) {
    it(`${role} cannot read tables or call functions`, async () => {
      const g = await addGuest();
      await db.exec(`set role ${role}`);
      await expect(db.query("select * from public.photos")).rejects.toThrow(/permission denied/);
      await expect(db.query("select * from public.guests")).rejects.toThrow(/permission denied/);
      await expect(db.query("select * from public.admin_roles")).rejects.toThrow(/permission denied/);
      await expect(db.query("select public.reserve_photo($1, gen_random_uuid(), 1, 1, 1, 1, now())", [g])).rejects.toThrow(
        /permission denied/,
      );
      await expect(db.query("select * from public.get_gallery('insight-2026')")).rejects.toThrow(/permission denied/);
      await db.exec("reset role");
    });
  }

  it("guest display names must be trimmed and at most 40 characters", async () => {
    await expect(addGuest(" padded ")).rejects.toThrow(/check constraint/);
    await expect(addGuest("x".repeat(41))).rejects.toThrow(/check constraint/);
  });
});
