import { describe, expect, it, vi } from "vitest";
import { ClientApiError } from "@/lib/client/api";
import { encodeWithinTarget, fitWithin, type ProcessedImage } from "@/lib/client/image";
import { UploadQueue, type UploadTransport } from "@/lib/client/upload-queue";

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
