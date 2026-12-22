import type { GalleryPage, GalleryPhoto } from "@/lib/types";

/** The part of the album loaded so far: newest first, with the cursor for what comes after the last photo. */
export interface Album {
  photos: GalleryPhoto[];
  cursor: string | null;
}

/** Pages read before giving up on joining up with what is already loaded. */
const MAX_CATCH_UP = 5;

/**
 * Reads from the newest photo down to the first one already known. After a while in the background
 * more than one page can have arrived, and stopping at the first would leave a hole in the album.
 */
export async function fetchNewest(
  known: ReadonlySet<string>,
  fetchPage: (cursor: string | null) => Promise<GalleryPage>,
): Promise<Album> {
  const album: Album = { photos: [], cursor: null };
  for (let i = 0; i < MAX_CATCH_UP; i++) {
    const page = await fetchPage(album.cursor);
    album.photos.push(...page.photos);
    album.cursor = page.nextCursor;
    if (!album.cursor || !known.size || page.photos.some((p) => known.has(p.id))) break;
  }
  return album;
}

/**
 * Puts a fresh read of the newest photos on top of what is loaded. The fresh part is the truth for the
 * stretch it covers, so photos taken down meanwhile disappear with it. If the two do not meet,
 * the fresh part replaces everything and scrolling loads the rest again.
 */
export function mergeNewest(loaded: Album, fresh: Album): Album {
  if (!fresh.cursor) return fresh; // the whole album
  const ids = new Set(fresh.photos.map((p) => p.id));
  const older = loaded.photos.slice(loaded.photos.findLastIndex((p) => ids.has(p.id)) + 1);
  if (older.length === 0 || older.length === loaded.photos.length) return fresh;
  return { photos: [...fresh.photos, ...older], cursor: loaded.cursor };
}

/** Adds the page read from `cursor`, unless the album has moved on since it was requested. */
export function appendPage(loaded: Album, cursor: string, page: GalleryPage): Album {
  if (loaded.cursor !== cursor) return loaded;
  const seen = new Set(loaded.photos.map((p) => p.id));
  return { photos: [...loaded.photos, ...page.photos.filter((p) => !seen.has(p.id))], cursor: page.nextCursor };
}
