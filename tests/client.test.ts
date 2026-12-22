import { afterEach, describe, expect, it, vi } from "vitest";
import { appendPage, fetchNewest, mergeNewest, type Album } from "@/lib/client/album";
import { api, ClientApiError } from "@/lib/client/api";
import type { CaptureStore, SavedCapture } from "@/lib/client/capture-store";
import { encodeWithinTarget, fitWithin, type ProcessedImage } from "@/lib/client/image";
import { UploadQueue, type UploadTransport } from "@/lib/client/upload-queue";
import type { GalleryPhoto } from "@/lib/types";

const image: ProcessedImage = {
  blob: new Blob(["main"]),
  thumb: new Blob(["thumb"]),
  width: 1920,
  height: 1080,
  capturedAt: "2026-12-20T10:00:00.000Z",
};

const ready = { photoId: "p1", done: false, main: { path: "m", token: "t1" }, thumb: { path: "th", token: "t2" } };

function makeQueue(transport: Partial<UploadTransport>, events: { done?: () => void; authLost?: () => void } = {}) {
  const t: UploadTransport = {
    prepare: vi.fn(async () => ready),
    upload: vi.fn(async () => undefined),
    complete: vi.fn(async () => undefined),
    ...transport,
  };
  let n = 0;
  const q = new UploadQueue(t, { sleep: async () => undefined, newKey: () => `key-${++n}` });
  if (events.done) q.on("done", events.done);
  if (events.authLost) q.on("authLost", events.authLost);
  return { q, t };
}

async function settle(q: UploadQueue) {
  for (let i = 0; i < 50 && q.busy; i++) await new Promise((r) => setTimeout(r, 0));
}

describe("fitWithin", () => {
  it("caps the longest edge and keeps aspect ratio", () => {
    expect(fitWithin(4032, 3024, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(fitWithin(3024, 4032, 1920)).toEqual({ width: 1440, height: 1920 });
  });
  it("never upscales", () => {
    expect(fitWithin(800, 600, 1920)).toEqual({ width: 800, height: 600 });
  });
});

describe("encodeWithinTarget", () => {
  it("stops at the first quality under the target", async () => {
    const sizes: Record<number, number> = { 0.82: 900, 0.76: 450, 0.7: 300 };
    const encode = vi.fn(async (q: number) => new Blob(["x".repeat(sizes[q] ?? 100)]));
    const blob = await encodeWithinTarget(encode, 500);
    expect(blob.size).toBe(450);
    expect(encode).toHaveBeenCalledTimes(2);
  });
  it("returns the smallest attempt when nothing fits", async () => {
    const blob = await encodeWithinTarget(async (q) => new Blob(["x".repeat(Math.round(q * 1000))]), 10);
    expect(blob.size).toBe(580);
  });
});

describe("UploadQueue", () => {
  it("reports done only after upload and server verification", async () => {
    const onDone = vi.fn();
    const { q, t } = makeQueue({}, { done: onDone });
    q.add(image);
    await settle(q);
    expect(t.upload).toHaveBeenCalledTimes(2);
    expect(t.complete).toHaveBeenCalledWith("p1");
    expect(q.getSnapshot()[0]?.status ?? "done").toBe("done");
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("retries transient failures with the same idempotency key", async () => {
    let calls = 0;
    const { q, t } = makeQueue({
      complete: vi.fn(async () => {
        if (++calls < 3) throw new ClientApiError("network", "offline", 0);
      }),
    });
    q.add(image);
    await settle(q);
    expect(t.prepare).toHaveBeenCalledTimes(3);
    expect(new Set(vi.mocked(t.prepare).mock.calls.map((c) => c[0]))).toEqual(new Set(["key-1"]));
  });

  it("gives up after auto retries but allows a manual retry with the same key", async () => {
    let fail = true;
    const { q, t } = makeQueue({
      upload: vi.fn(async () => {
        if (fail) throw new ClientApiError("storage", "down", 0);
      }),
    });
    q.add(image);
    await settle(q);
    expect(q.getSnapshot()[0]).toMatchObject({ status: "failed", retryable: true });
    expect(q.pendingCount).toBe(1);

    fail = false;
    q.retry("key-1");
    await settle(q);
    expect(vi.mocked(t.prepare).mock.calls.every((c) => c[0] === "key-1")).toBe(true);
    expect(t.complete).toHaveBeenCalledOnce();
  });

  it("does not retry permanent errors and frees the slot", async () => {
    const { q, t } = makeQueue({
      prepare: vi.fn(async () => {
        throw new ClientApiError("quota_exceeded", "habis", 409);
      }),
    });
    q.add(image);
    await settle(q);
    expect(t.prepare).toHaveBeenCalledOnce();
    expect(q.getSnapshot()[0]).toMatchObject({ status: "failed", retryable: false });
    expect(q.pendingCount).toBe(0);
  });

  it("skips the upload when the server already verified this capture", async () => {
    const { q, t } = makeQueue({ prepare: vi.fn(async () => ({ photoId: "p1", done: true })) });
    q.add(image);
    await settle(q);
    expect(t.upload).not.toHaveBeenCalled();
    expect(t.complete).not.toHaveBeenCalled();
  });

  it("signals a lost session", async () => {
    const onAuthLost = vi.fn();
    const { q } = makeQueue(
      {
        prepare: vi.fn(async () => {
          throw new ClientApiError("unauthorized", "x", 401);
        }),
      },
      { authLost: onAuthLost },
    );
    q.add(image);
    await settle(q);
    expect(onAuthLost).toHaveBeenCalledOnce();
  });

  it("processes captures one at a time in order", async () => {
    const order: string[] = [];
    const { q } = makeQueue({
      prepare: vi.fn(async (key: string) => {
        order.push(`start ${key}`);
        await new Promise((r) => setTimeout(r, 5));
        order.push(`end ${key}`);
        return { photoId: key, done: true };
      }),
    });
    q.add(image);
    q.add(image);
    await new Promise((r) => setTimeout(r, 40));
    expect(order).toEqual(["start key-1", "end key-1", "start key-2", "end key-2"]);
  });
});

describe("captures kept on the device", () => {
  function memoryStore(initial: SavedCapture[] = []) {
    const saved = new Map(initial.map((c) => [c.key, c]));
    const store: CaptureStore = {
      load: async () => [...saved.values()],
      save: async (c) => void saved.set(c.key, c),
      remove: async (key) => void saved.delete(key),
    };
    return { store, saved };
  }
  const transport = (over: Partial<UploadTransport> = {}): UploadTransport => ({
    prepare: vi.fn(async () => ready),
    upload: vi.fn(async () => undefined),
    complete: vi.fn(async () => undefined),
    ...over,
  });

  it("holds a capture until the server has verified it", async () => {
    const { store, saved } = memoryStore();
    let savedDuringUpload = 0;
    const q = new UploadQueue(transport({ upload: async () => void (savedDuringUpload = saved.size) }), { store, sleep: async () => undefined });
    q.add(image);
    await settle(q);
    expect(savedDuringUpload).toBe(1);
    expect(saved.size).toBe(0);
  });

  it("keeps a capture that could not be sent, and sends it on the next visit with the same key", async () => {
    const { store, saved } = memoryStore();
    const offline = transport({ prepare: vi.fn(async () => Promise.reject(new ClientApiError("network", "offline", 0))) });
    const first = new UploadQueue(offline, { store, sleep: async () => undefined, newKey: () => "shot-1" });
    first.add(image);
    await settle(first);
    expect([...saved.keys()]).toEqual(["shot-1"]);

    const online = transport();
    const next = new UploadQueue(online, { store, sleep: async () => undefined });
    await next.restore();
    await settle(next);
    expect(vi.mocked(online.prepare).mock.calls[0][0]).toBe("shot-1");
    expect(online.complete).toHaveBeenCalledOnce();
    expect(saved.size).toBe(0);
  });

  it("forgets a capture the server will never accept", async () => {
    const { store, saved } = memoryStore();
    const full = transport({ prepare: async () => Promise.reject(new ClientApiError("quota_exceeded", "habis", 409)) });
    const q = new UploadQueue(full, { store, sleep: async () => undefined });
    q.add(image);
    await settle(q);
    expect(saved.size).toBe(0);
  });
});

describe("api timeouts", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns a request that hangs into a retryable network error", async () => {
    vi.stubGlobal("fetch", (_: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))),
    );
    await expect(api("/x", { timeoutMs: 10 })).rejects.toMatchObject({ code: "network" });
  });

  it("treats a cut-off success body as a network error, not as empty data", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"photos":[', { status: 200 }));
    await expect(api("/x")).rejects.toMatchObject({ code: "network" });
  });

  it("keeps the server's error code", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: { code: "quota_exceeded", message: "habis" } }, { status: 409 }));
    await expect(api("/x")).rejects.toMatchObject({ code: "quota_exceeded", message: "habis", status: 409 });
  });
});

describe("live album", () => {
  const photo = (n: number) => ({ id: `p${n}` }) as GalleryPhoto;
  /** An album of photos `top`…1, newest first, served like the API does. */
  const server = (ids: number[], size = 3) =>
    vi.fn(async (cursor: string | null) => {
      const from = cursor ? ids.indexOf(Number(cursor)) + 1 : 0;
      const slice = ids.slice(from, from + size);
      return { photos: slice.map(photo), nextCursor: slice.length === size ? String(slice.at(-1)) : null };
    });
  const down = (top: number, bottom = 1) => Array.from({ length: top - bottom + 1 }, (_, i) => top - i);
  const album = (top: number, bottom: number): Album => ({ photos: down(top, bottom).map(photo), cursor: String(bottom) });
  const ids = (a: Album) => a.photos.map((p) => Number(p.id.slice(1)));
  const update = async (loaded: Album, fetchPage: ReturnType<typeof server>) =>
    mergeNewest(loaded, await fetchNewest(new Set(loaded.photos.map((p) => p.id)), fetchPage));

  it("reads one page on first load", async () => {
    const fetchPage = server(down(10));
    expect(await update({ photos: [], cursor: null }, fetchPage)).toEqual({ photos: [10, 9, 8].map(photo), cursor: "8" });
    expect(fetchPage).toHaveBeenCalledOnce();
  });

  it("leaves no hole when more than a page arrived meanwhile", async () => {
    const next = await update(album(10, 5), server(down(17)));
    expect(ids(next)).toEqual(down(17, 5));
    expect(next.cursor).toBe("5");
  });

  it("starts over when it is too far behind to catch up", async () => {
    const next = await update(album(10, 5), server(down(100)));
    expect(ids(next)).toEqual(down(100, 86));
    expect(next.cursor).toBe("86");
  });

  it("drops photos that were taken down", async () => {
    expect(ids(await update(album(10, 5), server([11, 10, 8, 7, 6, 5, 4])))).toEqual([11, 10, 8, 7, 6, 5]);
  });

  it("follows the album down to empty", async () => {
    expect(await update({ photos: [photo(1)], cursor: null }, server([]))).toEqual({ photos: [], cursor: null });
  });

  it("ignores an older page requested before the album was replaced", () => {
    const current = album(100, 86);
    expect(appendPage(current, "5", { photos: [photo(4)], nextCursor: null })).toBe(current);
  });
});
