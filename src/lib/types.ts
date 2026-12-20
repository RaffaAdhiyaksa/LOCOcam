/** JSON shapes exchanged between Route Handlers and the browser. */

export type EventStatus = "upcoming" | "live" | "ended";
export type RevealMode = "live" | "after_event" | "scheduled";
export type PhotoStatus = "pending" | "approved" | "rejected";

export interface PublicEvent {
  id: string;
  name: string;
  slug: string;
  description: string;
  starts_at: string | null;
  ends_at: string | null;
  event_status: EventStatus;
  reveal_mode: RevealMode;
  reveal_at: string | null;
  max_photos_per_guest: number;
  max_upload_size_mb: number;
  uploads_open: boolean;
  gallery_open: boolean;
  approved_count: number;
}

export interface GalleryPhoto {
  id: string;
  guestName: string;
  width: number;
  height: number;
  capturedAt: string;
  thumbUrl: string;
  url: string;
  downloadUrl: string;
}

export interface GalleryPage {
  photos: GalleryPhoto[];
  nextCursor: string | null;
}

export interface GuestPhoto {
  id: string;
  status: PhotoStatus;
  capturedAt: string;
  thumbUrl: string | null;
}

export interface GuestMe {
  guest: { id: string; displayName: string };
  event: PublicEvent;
  used: number;
  photos: GuestPhoto[];
}

export interface PrepareUploadResponse {
  photoId: string;
  /** True when this capture was already verified by an earlier attempt. */
  done: boolean;
  main?: { path: string; token: string };
  thumb?: { path: string; token: string };
}

export interface AdminEvent {
  id: string;
  name: string;
  slug: string;
  description: string;
  starts_at: string | null;
  ends_at: string | null;
  event_status: EventStatus;
  reveal_mode: RevealMode;
  reveal_at: string | null;
  max_photos_per_guest: number;
  max_upload_size_mb: number;
  moderation_enabled: boolean;
  guest_upload_enabled: boolean;
  gallery_enabled: boolean;
  updated_at: string;
}

export interface AdminStats {
  guests: number;
  photos: number;
  pending: number;
  approved: number;
  rejected: number;
  storage_bytes: number;
}

export interface AdminPhoto {
  id: string;
  status: PhotoStatus;
  guestId: string;
  guestName: string;
  width: number;
  height: number;
  fileSize: number;
  capturedAt: string;
  createdAt: string;
  thumbUrl: string | null;
  url: string | null;
}

export interface AdminActivity {
  id: string;
  action: string;
  target_id: string | null;
  created_at: string;
}

export interface AdminGuest {
  id: string;
  display_name: string;
  created_at: string;
  photo_count: number;
  pending_count: number;
}

export type ModerationAction = "approve" | "reject" | "delete";

export interface ModerationResult {
  id: string;
  ok: boolean;
  error?: string;
}

/** Error body returned by every Route Handler. `code` is stable, `message` is user-facing (Indonesian). */
export interface ApiErrorBody {
  error: { code: string; message: string };
}
