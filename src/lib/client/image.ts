/**
 * Client-side image processing. Re-encoding through a canvas also drops all
 * EXIF metadata (location, device), which the PRD asks for.
 */

export const MAX_EDGE = 1600;
export const THUMB_EDGE = 400;
export const TARGET_BYTES = 300 * 1024;
const QUALITY_LADDER = [0.82, 0.76, 0.7, 0.64, 0.58];

export interface ProcessedImage {
  blob: Blob;
  thumb: Blob;
  width: number;
  height: number;
  capturedAt: string;
}

/** Scales (w, h) down so the longest edge is at most `max`, preserving aspect ratio. Never upscales. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Picks the first quality whose output fits the target, or the smallest one tried. */
export async function encodeWithinTarget(
  encode: (quality: number) => Promise<Blob>,
  target = TARGET_BYTES,
): Promise<Blob> {
  let best: Blob | null = null;
  for (const q of QUALITY_LADDER) {
    const blob = await encode(q);
    if (!best || blob.size < best.size) best = blob;
    if (blob.size <= target) return blob;
  }
  return best!;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode_failed"))), "image/jpeg", quality),
  );
}

function draw(source: CanvasImageSource, sw: number, sh: number, edge: number, mirror: boolean) {
  const { width, height } = fitWithin(sw, sh, edge);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.imageSmoothingQuality = "high";
  if (mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, width, height);
  return canvas;
}

export function release(canvas: HTMLCanvasElement) {
  // iOS Safari keeps canvas memory until the backing store is shrunk.
  canvas.width = 0;
  canvas.height = 0;
}

/** Encodes a finished picture: the full image within the size target, plus a small thumbnail. */
export async function encodePicture(canvas: HTMLCanvasElement): Promise<ProcessedImage> {
  const main = draw(canvas, canvas.width, canvas.height, MAX_EDGE, false);
  const thumbCanvas = draw(canvas, canvas.width, canvas.height, THUMB_EDGE, false);
  try {
    const blob = await encodeWithinTarget((q) => canvasToJpeg(main, q));
    const thumb = await canvasToJpeg(thumbCanvas, 0.7);
    return { blob, thumb, width: main.width, height: main.height, capturedAt: new Date().toISOString() };
  } finally {
    release(main);
    release(thumbCanvas);
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Resolves on the video's next painted frame, or after `ms` where that cannot be observed. */
export function nextFrame(video: HTMLVideoElement, ms = 500) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    video.requestVideoFrameCallback?.(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Average brightness (0–255) of a canvas, sampled on a tiny copy. */
function brightness(canvas: HTMLCanvasElement) {
  const probe = document.createElement("canvas");
  probe.width = 16;
  probe.height = 16;
  const ctx = probe.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 255;
  ctx.drawImage(canvas, 0, 0, 16, 16);
  const px = ctx.getImageData(0, 0, 16, 16).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
  release(probe);
  return sum / (px.length / 4) / 3;
}

/**
 * Snapshots the current frame of a playing <video> into a canvas (mirrored for the front camera).
 * A camera that has just started (or switched) can hand out empty black frames for a moment,
 * which would upload as a black photo: wait for real picture data and retry briefly on pure black.
 */
export async function grabFrame(video: HTMLVideoElement, mirror: boolean) {
  for (let i = 0; i < 20 && (video.readyState < 2 || !video.videoWidth); i++) await wait(100);
  if (!video.videoWidth || !video.videoHeight) throw new Error("no_frame");
  let canvas = draw(video, video.videoWidth, video.videoHeight, MAX_EDGE, mirror);
  for (let attempt = 0; attempt < 6 && brightness(canvas) < 6; attempt++) {
    await nextFrame(video, 250);
    release(canvas);
    canvas = draw(video, video.videoWidth, video.videoHeight, MAX_EDGE, mirror);
  }
  return canvas;
}

/** Decodes a picked file (honouring EXIF orientation) into a canvas. */
export async function fileToCanvas(file: File): Promise<HTMLCanvasElement> {
  if (!file.type.startsWith("image/") && !/\.(heic|heif)$/i.test(file.name)) throw new Error("not_image");
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      try {
        return draw(bitmap, bitmap.width, bitmap.height, MAX_EDGE, false);
      } finally {
        bitmap.close();
      }
    } catch {
      // fall back to <img> decoding (older Safari, some HEIC paths)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return draw(img, img.naturalWidth, img.naturalHeight, MAX_EDGE, false);
  } finally {
    URL.revokeObjectURL(url);
  }
}
