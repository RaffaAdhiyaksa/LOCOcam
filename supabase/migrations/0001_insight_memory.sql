-- =============================================================================
-- INSIGHT MEMORY — database schema
--
-- Security model
--   * Every table has RLS enabled and NO policies, and anon/authenticated have
--     no table privileges. Browsers never read or write these tables directly.
--   * All data access goes through Next.js Route Handlers using the service
--     role key, which call the functions below. The functions own every
--     invariant that must hold under concurrency (quota, idempotency, reveal
--     rules, upload verification, moderation + audit log).
--   * Functions are executable by service_role only.
--
-- Run this whole file once in the Supabase SQL editor (or `supabase db push`).
-- It is idempotent where practical, but intended for a fresh project.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table if not exists public.events (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null check (char_length(name) between 1 and 120),
  slug                  text not null unique check (slug ~ '^[a-z0-9-]{3,64}$'),
  description           text not null default '' check (char_length(description) <= 2000),
  starts_at             timestamptz,
  ends_at               timestamptz,
  event_status          text not null default 'upcoming'
                          check (event_status in ('upcoming', 'live', 'ended')),
  reveal_mode           text not null default 'live'
                          check (reveal_mode in ('live', 'after_event', 'scheduled')),
  reveal_at             timestamptz,
  max_photos_per_guest  integer not null default 10 check (max_photos_per_guest between 1 and 100),
  -- The storage buckets hard-cap objects at 5 MB, so the setting cannot exceed it.
  max_upload_size_mb    integer not null default 5 check (max_upload_size_mb between 1 and 5),
  moderation_enabled    boolean not null default true,
  guest_upload_enabled  boolean not null default true,
  gallery_enabled       boolean not null default true,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint events_dates_ordered check (starts_at is null or ends_at is null or ends_at > starts_at),
  constraint events_scheduled_needs_time check (reveal_mode <> 'scheduled' or reveal_at is not null)
);

create table if not exists public.guests (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events (id) on delete cascade,
  -- SHA-256 of the guest's bearer token. The raw token only ever lives in the
  -- guest's browser; a database leak does not leak usable credentials.
  token_hash    text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  display_name  text not null check (
                  char_length(display_name) between 1 and 40
                  and display_name = btrim(display_name)
                ),
  consented_at  timestamptz not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index if not exists guests_event_id_idx on public.guests (event_id, created_at desc);

create table if not exists public.photos (
  id               uuid primary key default gen_random_uuid(),
  event_id         uuid not null references public.events (id) on delete cascade,
  guest_id         uuid not null references public.guests (id) on delete cascade,
  storage_path     text not null unique,
  thumb_path       text not null unique,
  mime_type        text not null default 'image/jpeg' check (mime_type = 'image/jpeg'),
  file_size        bigint not null check (file_size > 0),
  thumb_size       bigint not null default 0 check (thumb_size >= 0),
  width            integer not null check (width between 1 and 8000),
  height           integer not null check (height between 1 and 8000),
  -- 'uploading' is a quota reservation whose bytes are not verified yet. It is
  -- never shown to anyone; only finalize_photo moves it to 'pending'.
  status           text not null default 'uploading'
                     check (status in ('uploading', 'pending', 'approved', 'rejected')),
  idempotency_key  uuid not null,
  captured_at      timestamptz not null,
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Scoped per guest so one guest can never collide with (or probe) another's key.
  constraint photos_guest_idempotency_key unique (guest_id, idempotency_key),
  constraint photos_approved_at_matches_status check ((status = 'approved') = (approved_at is not null))
);

create index if not exists photos_event_status_created_idx on public.photos (event_id, status, created_at desc);
create index if not exists photos_guest_created_idx       on public.photos (guest_id, created_at desc);
create index if not exists photos_gallery_idx             on public.photos (event_id, approved_at desc, id desc)
  where status = 'approved';

create table if not exists public.admin_roles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  role        text not null default 'admin' check (role in ('admin')),
  created_at  timestamptz not null default now()
);

create table if not exists public.admin_activity_logs (
  id          uuid primary key default gen_random_uuid(),
  admin_id    uuid references auth.users (id) on delete set null,
  event_id    uuid references public.events (id) on delete cascade,
  action      text not null check (action in (
                'photo.approve', 'photo.reject', 'photo.delete', 'event.update'
              )),
  target_id   uuid,
  metadata    jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create index if not exists admin_activity_logs_event_idx on public.admin_activity_logs (event_id, created_at desc);

-- -----------------------------------------------------------------------------
-- updated_at maintenance
-- -----------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists events_touch on public.events;
create trigger events_touch before update on public.events
  for each row execute function public.touch_updated_at();

drop trigger if exists guests_touch on public.guests;
create trigger guests_touch before update on public.guests
  for each row execute function public.touch_updated_at();

drop trigger if exists photos_touch on public.photos;
create trigger photos_touch before update on public.photos
  for each row execute function public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Lock the tables down
-- -----------------------------------------------------------------------------

alter table public.events              enable row level security;
alter table public.guests              enable row level security;
alter table public.photos              enable row level security;
alter table public.admin_roles         enable row level security;
alter table public.admin_activity_logs enable row level security;

revoke all on public.events, public.guests, public.photos, public.admin_roles, public.admin_activity_logs
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Reveal rules (single source of truth for "may the public see the gallery?")
-- -----------------------------------------------------------------------------

create or replace function public.gallery_is_open(e public.events)
returns boolean
language sql
stable
set search_path = ''
as $$
  select e.gallery_enabled and case e.reveal_mode
    when 'live'        then true
    when 'after_event' then e.event_status = 'ended' or (e.ends_at is not null and now() >= e.ends_at)
    when 'scheduled'   then e.reveal_at is not null and now() >= e.reveal_at
    else false
  end;
$$;

-- -----------------------------------------------------------------------------
-- Quota usage: verified photos plus reservations whose signed upload URL (2 h)
-- may still be in use. Abandoned reservations stop counting after 3 hours.
-- -----------------------------------------------------------------------------

create or replace function public.guest_photos_used(p_guest_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from public.photos
   where guest_id = p_guest_id
     and (status <> 'uploading' or created_at > now() - interval '3 hours');
$$;

-- -----------------------------------------------------------------------------
-- Upload: reserve quota (transactional, idempotent)
-- -----------------------------------------------------------------------------

create or replace function public.reserve_photo(
  p_guest_id        uuid,
  p_idempotency_key uuid,
  p_file_size       bigint,
  p_thumb_size      bigint,
  p_width           integer,
  p_height          integer,
  p_captured_at     timestamptz
)
returns public.photos
language plpgsql
set search_path = ''
as $$
declare
  g        public.guests;
  e        public.events;
  existing public.photos;
  new_id   uuid := gen_random_uuid();
  base     text;
begin
  -- Row lock on the guest serialises concurrent reservations for that guest,
  -- so parallel requests cannot both pass the quota check.
  select * into g from public.guests where id = p_guest_id for update;
  if not found then
    raise exception 'guest_not_found';
  end if;

  select * into existing from public.photos
   where guest_id = g.id and idempotency_key = p_idempotency_key;
  if found then
    return existing; -- retry of a capture we already know about
  end if;

  select * into e from public.events where id = g.event_id;
  if not e.guest_upload_enabled or e.event_status <> 'live' then
    raise exception 'uploads_closed';
  end if;

  if p_file_size is null or p_file_size <= 0
     or p_file_size + coalesce(p_thumb_size, 0) > e.max_upload_size_mb::bigint * 1024 * 1024 then
    raise exception 'file_too_large';
  end if;

  if public.guest_photos_used(g.id) >= e.max_photos_per_guest then
    raise exception 'quota_exceeded';
  end if;

  base := e.id::text || '/' || g.id::text || '/' || new_id::text;

  insert into public.photos (
    id, event_id, guest_id, storage_path, thumb_path, file_size, thumb_size,
    width, height, status, idempotency_key, captured_at
  ) values (
    new_id, e.id, g.id, base || '.jpg', base || '_thumb.jpg', p_file_size, coalesce(p_thumb_size, 0),
    p_width, p_height, 'uploading', p_idempotency_key, least(coalesce(p_captured_at, now()), now())
  )
  returning * into existing;

  return existing;
end;
$$;

-- -----------------------------------------------------------------------------
-- Upload: verify the stored objects and publish the record as 'pending'
--
-- SECURITY DEFINER is required to read storage.objects. The function is only
-- executable by service_role and pins search_path.
-- -----------------------------------------------------------------------------

create or replace function public.finalize_photo(p_guest_id uuid, p_photo_id uuid)
returns public.photos
language plpgsql
security definer
set search_path = ''
as $$
declare
  p          public.photos;
  e          public.events;
  v_main_size  bigint;
  v_main_type  text;
  v_thumb_size bigint;
  v_thumb_type text;
begin
  select * into p from public.photos
   where id = p_photo_id and guest_id = p_guest_id
   for update;
  if not found then
    raise exception 'photo_not_found';
  end if;

  if p.status <> 'uploading' then
    return p; -- already finalized: idempotent success
  end if;

  select (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype'
    into v_main_size, v_main_type
    from storage.objects o
   where o.bucket_id = 'insight-pending' and o.name = p.storage_path;
  if not found then
    raise exception 'object_missing';
  end if;

  select (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype'
    into v_thumb_size, v_thumb_type
    from storage.objects o
   where o.bucket_id = 'insight-pending' and o.name = p.thumb_path;
  if not found then
    raise exception 'object_missing';
  end if;

  if v_main_type is distinct from 'image/jpeg' or v_thumb_type is distinct from 'image/jpeg' then
    raise exception 'invalid_type';
  end if;

  select * into e from public.events where id = p.event_id;
  if coalesce(v_main_size, 0) <= 0
     or v_main_size + coalesce(v_thumb_size, 0) > e.max_upload_size_mb::bigint * 1024 * 1024 then
    raise exception 'file_too_large';
  end if;

  -- Record the verified sizes, not the ones the client declared.
  update public.photos
     set status = 'pending', file_size = v_main_size, thumb_size = coalesce(v_thumb_size, 0)
   where id = p.id
  returning * into p;

  return p;
end;
$$;

-- -----------------------------------------------------------------------------
-- Public gallery (reveal rules enforced here, not in the UI)
-- -----------------------------------------------------------------------------

create or replace function public.get_gallery(
  p_slug               text,
  p_cursor_approved_at timestamptz default null,
  p_cursor_id          uuid default null,
  p_limit              integer default 24
)
returns table (
  id           uuid,
  guest_name   text,
  storage_path text,
  thumb_path   text,
  width        integer,
  height       integer,
  captured_at  timestamptz,
  approved_at  timestamptz
)
language plpgsql
stable
set search_path = ''
as $$
#variable_conflict use_column
declare
  e public.events;
begin
  select * into e from public.events where slug = p_slug;
  if not found then
    raise exception 'event_not_found';
  end if;
  if not public.gallery_is_open(e) then
    raise exception 'gallery_closed';
  end if;

  return query
    select p.id, g.display_name, p.storage_path, p.thumb_path, p.width, p.height, p.captured_at, p.approved_at
      from public.photos p
      join public.guests g on g.id = p.guest_id
     where p.event_id = e.id
       and p.status = 'approved'
       and (p_cursor_approved_at is null or (p.approved_at, p.id) < (p_cursor_approved_at, p_cursor_id))
     order by p.approved_at desc, p.id desc
     limit least(greatest(coalesce(p_limit, 24), 1), 60);
end;
$$;

-- -----------------------------------------------------------------------------
-- Public event summary (what landing, join, camera and gallery pages may show)
-- -----------------------------------------------------------------------------

create or replace function public.public_event(p_slug text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id',                   e.id,
    'name',                 e.name,
    'slug',                 e.slug,
    'description',          e.description,
    'starts_at',            e.starts_at,
    'ends_at',              e.ends_at,
    'event_status',         e.event_status,
    'reveal_mode',          e.reveal_mode,
    'reveal_at',            e.reveal_at,
    'max_photos_per_guest', e.max_photos_per_guest,
    'max_upload_size_mb',   e.max_upload_size_mb,
    'uploads_open',         e.guest_upload_enabled and e.event_status = 'live',
    'gallery_open',         public.gallery_is_open(e),
    'approved_count',       (select count(*) from public.photos p where p.event_id = e.id and p.status = 'approved')
  )
  from public.events e
  where e.slug = p_slug;
$$;

-- -----------------------------------------------------------------------------
-- Moderation (status change + audit log in one transaction)
-- The caller moves storage objects first; these functions only touch rows.
-- -----------------------------------------------------------------------------

create or replace function public.moderate_photo(p_admin_id uuid, p_photo_id uuid, p_status text)
returns public.photos
language plpgsql
set search_path = ''
as $$
declare
  p public.photos;
begin
  if p_status not in ('approved', 'rejected') then
    raise exception 'invalid_status';
  end if;

  update public.photos
     set status = p_status,
         approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else null end
   where id = p_photo_id and status <> 'uploading'
  returning * into p;
  if not found then
    raise exception 'photo_not_found';
  end if;

  insert into public.admin_activity_logs (admin_id, event_id, action, target_id)
  values (
    p_admin_id, p.event_id,
    case p_status when 'approved' then 'photo.approve' else 'photo.reject' end,
    p.id
  );
  return p;
end;
$$;

create or replace function public.delete_photo_record(p_admin_id uuid, p_photo_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  p public.photos;
begin
  delete from public.photos where id = p_photo_id returning * into p;
  if not found then
    return; -- already gone: idempotent
  end if;
  insert into public.admin_activity_logs (admin_id, event_id, action, target_id, metadata)
  values (p_admin_id, p.event_id, 'photo.delete', p.id,
          jsonb_build_object('guest_id', p.guest_id, 'status', p.status));
end;
$$;

-- -----------------------------------------------------------------------------
-- Admin read models (single round trip, no N+1)
-- -----------------------------------------------------------------------------

create or replace function public.admin_stats(p_event_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'guests',        (select count(*) from public.guests where event_id = p_event_id),
    'photos',        count(*) filter (where status <> 'uploading'),
    'pending',       count(*) filter (where status = 'pending'),
    'approved',      count(*) filter (where status = 'approved'),
    'rejected',      count(*) filter (where status = 'rejected'),
    'storage_bytes', coalesce(sum(file_size + thumb_size) filter (where status <> 'uploading'), 0)
  )
  from public.photos
  where event_id = p_event_id;
$$;

create or replace function public.admin_guests(
  p_event_id uuid,
  p_search   text default null,
  p_limit    integer default 50,
  p_offset   integer default 0
)
returns table (
  id            uuid,
  display_name  text,
  created_at    timestamptz,
  photo_count   bigint,
  pending_count bigint,
  total_count   bigint
)
language sql
stable
set search_path = ''
as $$
  select g.id, g.display_name, g.created_at,
         count(p.id) filter (where p.status <> 'uploading'),
         count(p.id) filter (where p.status = 'pending'),
         count(*) over ()
    from public.guests g
    left join public.photos p on p.guest_id = g.id
   where g.event_id = p_event_id
     and (p_search is null or p_search = '' or g.display_name ilike '%' || p_search || '%')
   group by g.id
   order by g.created_at desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

-- -----------------------------------------------------------------------------
-- Function privileges: server (service_role) only
-- -----------------------------------------------------------------------------

revoke execute on function public.gallery_is_open(public.events)                                        from public, anon, authenticated;
revoke execute on function public.guest_photos_used(uuid)                                                from public, anon, authenticated;
revoke execute on function public.public_event(text)                                                     from public, anon, authenticated;
revoke execute on function public.reserve_photo(uuid, uuid, bigint, bigint, integer, integer, timestamptz) from public, anon, authenticated;
revoke execute on function public.finalize_photo(uuid, uuid)                                             from public, anon, authenticated;
revoke execute on function public.get_gallery(text, timestamptz, uuid, integer)                         from public, anon, authenticated;
revoke execute on function public.moderate_photo(uuid, uuid, text)                                       from public, anon, authenticated;
revoke execute on function public.delete_photo_record(uuid, uuid)                                        from public, anon, authenticated;
revoke execute on function public.admin_stats(uuid)                                                      from public, anon, authenticated;
revoke execute on function public.admin_guests(uuid, text, integer, integer)                             from public, anon, authenticated;

grant execute on function public.gallery_is_open(public.events)                                        to service_role;
grant execute on function public.guest_photos_used(uuid)                                                to service_role;
grant execute on function public.public_event(text)                                                     to service_role;
grant execute on function public.reserve_photo(uuid, uuid, bigint, bigint, integer, integer, timestamptz) to service_role;
grant execute on function public.finalize_photo(uuid, uuid)                                             to service_role;
grant execute on function public.get_gallery(text, timestamptz, uuid, integer)                         to service_role;
grant execute on function public.moderate_photo(uuid, uuid, text)                                       to service_role;
grant execute on function public.delete_photo_record(uuid, uuid)                                        to service_role;
grant execute on function public.admin_stats(uuid)                                                      to service_role;
grant execute on function public.admin_guests(uuid, text, integer, integer)                             to service_role;

-- -----------------------------------------------------------------------------
-- Storage buckets
--   insight-pending : private. No storage.objects policies at all, so only
--                     server-issued signed URLs (one path each) can write, and
--                     only the server can read (signed URLs for moderation).
--   insight-approved: public read by URL (objects cannot be listed without a
--                     policy). Only the server moves objects in or out.
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('insight-pending',  'insight-pending',  false, 5242880, array['image/jpeg']),
  ('insight-approved', 'insight-approved', true,  5242880, array['image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- The event
-- -----------------------------------------------------------------------------

insert into public.events (name, slug, description, event_status, reveal_mode)
values (
  'Anniversary INSIGHT HIMA IF 2026',
  'insight-2026',
  'Satu acara, ratusan sudut pandang. Abadikan momenmu dan temukan kenangan bersama di album INSIGHT MEMORY.',
  'upcoming',
  'live'
)
on conflict (slug) do nothing;
