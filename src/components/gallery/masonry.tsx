"use client";

import { useSyncExternalStore } from "react";
import type { GalleryPhoto } from "@/lib/types";

const QUERIES = ["(min-width: 1280px)", "(min-width: 768px)"] as const;

function columnCount() {
  if (window.matchMedia(QUERIES[0]).matches) return 4;
  if (window.matchMedia(QUERIES[1]).matches) return 3;
  return 2;
}

function subscribe(onChange: () => void) {
  const lists = QUERIES.map((q) => window.matchMedia(q));
  lists.forEach((l) => l.addEventListener("change", onChange));
  return () => lists.forEach((l) => l.removeEventListener("change", onChange));
}

/**
 * Places each photo in the currently shortest column using its known aspect
 * ratio, so appending a page never reshuffles photos already on screen.
 */
export function Masonry({ photos, onOpen }: { photos: GalleryPhoto[]; onOpen: (index: number) => void }) {
  const count = useSyncExternalStore(subscribe, columnCount, () => 2);
  const columns: { photo: GalleryPhoto; index: number }[][] = Array.from({ length: count }, () => []);
  const heights = new Array<number>(count).fill(0);

  photos.forEach((photo, index) => {
    const shortest = heights.indexOf(Math.min(...heights));
    columns[shortest].push({ photo, index });
    heights[shortest] += photo.height / photo.width + 0.12; // + caption/gap allowance
  });

  return (
    <div className="flex items-start gap-2 sm:gap-3">
      {columns.map((col, c) => (
        <ul key={c} className="flex min-w-0 flex-1 flex-col gap-2 sm:gap-3">
          {col.map(({ photo, index }) => (
            <li key={photo.id}>
              <button
                type="button"
                onClick={() => onOpen(index)}
                className="group relative block w-full overflow-hidden rounded-xl bg-white/5 text-left"
                aria-label={`Buka foto oleh ${photo.guestName}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized storage thumbnail */}
                <img
                  src={photo.thumbUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  width={photo.width}
                  height={photo.height}
                  className="h-auto w-full transition-transform duration-500 group-hover:scale-[1.03]"
                />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/80 to-transparent px-2.5 pt-6 pb-2 text-xs font-semibold">
                  {photo.guestName}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
