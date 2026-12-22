/**
 * Builds the event's "memory" picture on a canvas: the main shot cropped to 3:4 (4:3 for landscape
 * sources), an optional second shot as a rounded inset in the top-left corner (front + back camera),
 * and the event watermark along the bottom. Everything is baked into the uploaded JPEG.
 */

import { MAX_EDGE } from "./image";

const EVENT_LABEL = "ANNIVERSARY INSIGHT 2026";
const LOGO_URL = "/logo-hourglass.webp";
const INK = "#12061f";
const FESTIVAL = "#ffd34f";

/** Decoration must not hold a photo hostage: on a stalled network the picture goes ahead without it. */
const ASSET_WAIT_MS = 2500;
function within<T>(work: Promise<T>, fallback: T): Promise<T> {
  return Promise.race([work, new Promise<T>((r) => setTimeout(() => r(fallback), ASSET_WAIT_MS))]);
}

let logo: Promise<HTMLImageElement | null> | null = null;
function loadLogo() {
  logo ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      logo = null; // try again next time
      resolve(null);
    };
    img.src = LOGO_URL;
  });
  return logo;
}

/** The app's own fonts (next/font exposes their family lists as CSS variables). */
async function fonts() {
  const css = getComputedStyle(document.documentElement);
  const display = css.getPropertyValue("--font-bricolage").trim() || "sans-serif";
  const body = css.getPropertyValue("--font-jakarta").trim() || "sans-serif";
  await within<unknown>(
    Promise.all([document.fonts.load(`800 40px ${display}`), document.fonts.load(`600 20px ${body}`)]).catch(() => undefined),
    undefined,
  );
  return { display, body };
}

/** Fetches the logo and fonts ahead of the first shot. */
export function preloadFrame() {
  void loadLogo();
  void fonts();
}

/** Draws `src` scaled to cover (dx, dy, dw, dh), cropping the overflow evenly. */
function drawCover(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, dx: number, dy: number, dw: number, dh: number) {
  const scale = Math.max(dw / src.width, dh / src.height);
  const sw = dw / scale;
  const sh = dh / scale;
  ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, dx, dy, dw, dh);
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const stamp = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export async function composeMemory(
  main: HTMLCanvasElement,
  inset: HTMLCanvasElement | null,
  info: { name: string; at: Date },
): Promise<HTMLCanvasElement> {
  const [{ display, body }, logoImg] = await Promise.all([fonts(), within(loadLogo(), null)]);

  const landscape = main.width > main.height;
  const ratio = landscape ? 4 / 3 : 3 / 4;
  const long = Math.min(MAX_EDGE, Math.max(main.width, main.height));
  const W = Math.round(landscape ? long : long * ratio);
  const H = Math.round(landscape ? long / ratio : long);
  const u = Math.min(W, H) / 100; // layout unit: 1% of the short edge

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas_unavailable");
  ctx.imageSmoothingQuality = "high";
  drawCover(ctx, main, 0, 0, W, H);

  if (inset) {
    const iw = Math.round(30 * u);
    const ih = Math.round((iw * 4) / 3);
    const x = 4 * u;
    const y = 4 * u;
    const r = 3.2 * u;
    const border = 0.9 * u;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 3 * u;
    roundedRect(ctx, x - border, y - border, iw + border * 2, ih + border * 2, r + border);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundedRect(ctx, x, y, iw, ih, r);
    ctx.clip();
    drawCover(ctx, inset, x, y, iw, ih);
    ctx.restore();
  }

  // Watermark: a soft ink fade, event label + name/time on the left, the hourglass on the right.
  const fadeTop = H - 26 * u;
  const fade = ctx.createLinearGradient(0, fadeTop, 0, H);
  fade.addColorStop(0, "rgba(18,6,31,0)");
  fade.addColorStop(1, "rgba(18,6,31,0.78)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, fadeTop, W, H - fadeTop);

  const pad = 4.5 * u;
  let textRight = W - pad;
  if (logoImg) {
    const lh = 15 * u;
    const lw = (lh * logoImg.naturalWidth) / logoImg.naturalHeight;
    ctx.drawImage(logoImg, W - pad - lw, H - pad - lh, lw, lh);
    textRight = W - pad - lw - 2 * u;
  }
  const maxText = textRight - pad;

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = `600 ${3.1 * u}px ${body}`;
  const meta = `${info.name} · ${stamp.format(info.at)}`;
  ctx.fillText(meta, pad, H - pad, maxText);

  ctx.fillStyle = FESTIVAL;
  ctx.font = `800 ${6 * u}px ${display}`;
  if ("fontStretch" in ctx) ctx.fontStretch = "condensed";
  ctx.fillText(EVENT_LABEL, pad, H - pad - 4.6 * u, maxText);

  return canvas;
}
