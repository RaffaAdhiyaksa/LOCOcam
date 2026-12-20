import type { PrepareUploadResponse } from "@/lib/types";
import { ClientApiError } from "./api";
import type { ProcessedImage } from "./image";

export type UploadStatus = "queued" | "preparing" | "uploading" | "verifying" | "retrying" | "done" | "failed";

export interface UploadItem {
  /** Idempotency key for this capture; reused on every retry. */
  key: string;
  image: ProcessedImage;
  /** Optional object URL for showing the capture while it uploads; revoked on removal. */
  preview?: string;
  status: UploadStatus;
  error?: string;
  /** False when retrying cannot help (quota used up, uploads closed, invalid file). */
  retryable: boolean;
}

export interface UploadTransport {
  prepare(key: string, image: ProcessedImage): Promise<PrepareUploadResponse>;
  upload(target: { path: string; token: string }, blob: Blob): Promise<void>;
  complete(photoId: string): Promise<void>;
}

export type QueueEvent = "done" | "authLost";

interface Hooks {
  onRemove?: (item: UploadItem) => void;
  sleep?: (ms: number) => Promise<void>;
  newKey?: () => string;
}

const PERMANENT = new Set(["quota_exceeded", "uploads_closed", "file_too_large", "invalid_type", "invalid_input", "event_not_found"]);
const AUTH = new Set(["unauthorized", "guest_not_found"]);
const AUTO_RETRIES = 2;
const DONE_VISIBLE_MS = 4000;

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Uploads captures one at a time. Each item only reaches "done" after the
 * server has verified the stored objects and written the photo record.
 */
export class UploadQueue {
  private items: UploadItem[] = [];
  private listeners = new Set<() => void>();
  private eventListeners = new Map<QueueEvent, Set<() => void>>();
  private running = false;
  private sleep: (ms: number) => Promise<void>;
  private newKey: () => string;

  constructor(
    private transport: UploadTransport,
    private hooks: Hooks = {},
  ) {
    this.sleep = hooks.sleep ?? defaultSleep;
    this.newKey = hooks.newKey ?? (() => crypto.randomUUID());
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.items;

  /** Subscribe to lifecycle events; returns an unsubscribe function. */
  on(event: QueueEvent, listener: () => void) {
    const set = this.eventListeners.get(event) ?? new Set();
    set.add(listener);
    this.eventListeners.set(event, set);
    return () => {
      set.delete(listener);
    };
  }

  private fire(event: QueueEvent) {
    for (const l of this.eventListeners.get(event) ?? []) l();
  }

  /** Captures that still occupy a quota slot from the guest's point of view. */
  get pendingCount() {
    return this.items.filter((i) => i.status !== "done" && !(i.status === "failed" && !i.retryable)).length;
  }

  get busy() {
    return this.items.some((i) => !["done", "failed"].includes(i.status));
  }

  add(image: ProcessedImage, preview?: string): string {
    const key = this.newKey();
    this.items = [...this.items, { key, image, preview, status: "queued", retryable: true }];
    this.emit();
    void this.pump();
    return key;
  }

  retry(key: string) {
    const item = this.items.find((i) => i.key === key);
    if (!item || item.status !== "failed" || !item.retryable) return;
    this.update(key, { status: "queued", error: undefined });
    void this.pump();
  }

  retryAllFailed() {
    for (const i of this.items) if (i.status === "failed" && i.retryable) this.retry(i.key);
  }

  dismiss(key: string) {
    const item = this.items.find((i) => i.key === key);
    if (!item || !["done", "failed"].includes(item.status)) return;
    this.items = this.items.filter((i) => i !== item);
    this.hooks.onRemove?.(item);
    this.emit();
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  private update(key: string, patch: Partial<UploadItem>) {
    this.items = this.items.map((i) => (i.key === key ? { ...i, ...patch } : i));
    this.emit();
  }

  private async pump() {
    if (this.running) return;
    this.running = true;
    try {
      for (let next = this.nextQueued(); next; next = this.nextQueued()) await this.run(next);
    } finally {
      this.running = false;
    }
  }

  private nextQueued() {
    return this.items.find((i) => i.status === "queued");
  }

  private async run(item: UploadItem) {
    for (let attempt = 0; ; attempt++) {
      this.update(item.key, { status: attempt === 0 ? "preparing" : "retrying" });
      try {
        const prep = await this.transport.prepare(item.key, item.image);
        if (!prep.done) {
          if (!prep.main || !prep.thumb) throw new ClientApiError("server_error", "Respons server tidak lengkap.", 500);
          this.update(item.key, { status: "uploading" });
          await this.transport.upload(prep.main, item.image.blob);
          await this.transport.upload(prep.thumb, item.image.thumb);
          this.update(item.key, { status: "verifying" });
          await this.transport.complete(prep.photoId);
        }
        this.update(item.key, { status: "done" });
        this.fire("done");
        void this.sleep(DONE_VISIBLE_MS).then(() => this.dismiss(item.key));
        return;
      } catch (e) {
        const code = e instanceof ClientApiError ? e.code : "unknown";
        const message =
          e instanceof ClientApiError ? e.message : "Foto gagal dikirim. Periksa koneksimu lalu coba lagi.";
        if (AUTH.has(code)) {
          this.update(item.key, { status: "failed", error: message, retryable: false });
          this.fire("authLost");
          return;
        }
        const permanent = PERMANENT.has(code);
        if (!permanent && attempt < AUTO_RETRIES) {
          await this.sleep(1500 * 2 ** attempt);
          continue;
        }
        this.update(item.key, { status: "failed", error: message, retryable: !permanent });
        return;
      }
    }
  }
}
