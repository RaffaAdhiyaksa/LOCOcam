"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export type Facing = "environment" | "user";

export type CameraError = "denied" | "not_found" | "busy" | "unsupported" | "interrupted" | "unknown";

export type CameraState =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "live" }
  /** Single-camera device "flipped" to its missing side: stream released, viewfinder black. */
  | { kind: "covered" }
  | { kind: "error"; reason: CameraError };

export const CAMERA_ERROR_TEXT: Record<CameraError, { title: string; body: string }> = {
  denied: {
    title: "Izin kamera ditolak",
    body: "Izinkan akses kamera untuk situs ini di pengaturan browser, lalu coba lagi. Di HP, kamu juga bisa memakai kamera bawaan.",
  },
  not_found: {
    title: "Kamera tidak ditemukan",
    body: "Perangkat ini tidak memiliki kamera yang bisa dipakai. Di HP, pakai kamera bawaan sebagai gantinya.",
  },
  busy: {
    title: "Kamera sedang dipakai",
    body: "Tutup aplikasi lain yang memakai kamera (video call, kamera bawaan), lalu coba lagi.",
  },
  unsupported: {
    title: "Browser belum mendukung",
    body: "Kamera langsung butuh browser modern lewat HTTPS. Buka di Chrome/Safari terbaru, atau pakai kamera bawaan HP.",
  },
  interrupted: {
    title: "Kamera terputus",
    body: "Sambungan ke kamera terhenti. Ketuk coba lagi untuk menyalakannya kembali.",
  },
  unknown: {
    title: "Kamera gagal dibuka",
    body: "Terjadi kendala saat membuka kamera. Coba lagi, atau pakai kamera bawaan HP.",
  },
};

function classify(e: unknown): CameraError {
  const name = e instanceof DOMException || e instanceof Error ? e.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
    case "PermissionDeniedError":
      return "denied";
    case "NotFoundError":
    case "OverconstrainedError":
    case "DevicesNotFoundError":
      return "not_found";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "busy";
    default:
      return "unknown";
  }
}

async function countCameras(): Promise<number> {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput").length;
  } catch {
    return 1;
  }
}

const BUSY = new Set(["NotReadableError", "TrackStartError", "AbortError"]);

/**
 * getUserMedia that rides out a device still being released: on Windows and some Androids the camera
 * stays "in use" for a moment after its previous track stops, which made a quick flip fail as busy.
 */
async function getWithRetry(constraints: MediaStreamConstraints, cancelled: () => boolean): Promise<MediaStream> {
  for (const wait of [0, 400, 1000, 2000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    if (cancelled()) break;
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (e) {
      if (!BUSY.has((e as Error | undefined)?.name ?? "") || wait === 2000) throw e;
    }
  }
  throw new DOMException("superseded", "AbortError");
}

/**
 * Owns the MediaStream: starts only on an explicit call (a user tap), stops
 * every track when hidden, unmounted or switched, and never requests audio.
 *
 * Flip always works and can be pressed any number of times:
 * - several cameras: switches front/back; if the other camera refuses, the previous one is reopened;
 * - one camera (laptops): the "other side" is a black viewfinder with the camera released,
 *   and flipping again reopens the camera that was live.
 */
export function useCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  const [state, setState] = useState<CameraState>({ kind: "idle" });
  const [facing, setFacing] = useState<Facing>("environment");
  const streamRef = useRef<MediaStream | null>(null);
  const attempt = useRef(0);
  const resumeOnShow = useRef(false);
  const facingRef = useRef<Facing>("environment");
  const cameraCount = useRef(0);
  const coveredRef = useRef(false);

  const stop = useCallback(() => {
    attempt.current++; // invalidates any start still in flight
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [videoRef]);

  /** Opens a camera and goes live. Errors are returned, not shown, so the caller decides whether to fall back. */
  const open = useCallback(
    async (wanted: Facing, strict: boolean, deviceId?: string): Promise<"ok" | "superseded" | { error: unknown }> => {
      stop();
      const id = attempt.current;
      const constraints: MediaStreamConstraints = {
        audio: false,
        video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: strict ? { exact: wanted } : { ideal: wanted } }),
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      };
      let stream: MediaStream;
      try {
        stream = await getWithRetry(constraints, () => id !== attempt.current);
      } catch (e) {
        if (id !== attempt.current) return "superseded";
        // Only an unsatisfiable constraint is worth a second, unconstrained try (never when switching strictly).
        if (strict || (e as Error | undefined)?.name !== "OverconstrainedError") return { error: e };
        try {
          stream = await getWithRetry({ audio: false, video: true }, () => id !== attempt.current);
        } catch (e2) {
          return id !== attempt.current ? "superseded" : { error: e2 };
        }
      }

      if (id !== attempt.current) {
        stream.getTracks().forEach((t) => t.stop()); // superseded by a newer start/stop
        return "superseded";
      }

      cameraCount.current = await countCameras();
      if (id !== attempt.current) {
        stream.getTracks().forEach((t) => t.stop());
        return "superseded";
      }

      // Trust what the browser reports; laptops usually report nothing, and their one camera faces the user.
      const reported = stream.getVideoTracks()[0]?.getSettings().facingMode;
      const actual: Facing =
        reported === "user" || reported === "environment" ? reported : cameraCount.current > 1 ? wanted : "user";

      streamRef.current = stream;
      coveredRef.current = false;
      facingRef.current = actual;
      setFacing(actual);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (streamRef.current !== stream) return;
        stop();
        setState({ kind: "error", reason: "interrupted" });
      });

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        // Muted + playsInline: allowed without a gesture. iOS can leave play() pending until the first
        // frame, so do not wait on it forever; grabFrame waits for real picture data anyway.
        await Promise.race([video.play().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
        if (id !== attempt.current) return "superseded";
      }
      setState({ kind: "live" });
      return "ok";
    },
    [stop, videoRef],
  );

  const start = useCallback(
    async (wanted: Facing = facingRef.current) => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setState({ kind: "error", reason: "unsupported" });
        return;
      }
      setState({ kind: "starting" });
      const r = await open(wanted, false);
      if (typeof r === "object") setState({ kind: "error", reason: classify(r.error) });
    },
    [open],
  );

  const flip = useCallback(async () => {
    // Back from the black side: reopen the camera that was live before.
    if (coveredRef.current) {
      coveredRef.current = false;
      await start(facingRef.current);
      return;
    }
    // One camera: flipping shows the black "other side" and releases the camera.
    if (cameraCount.current <= 1) {
      stop();
      coveredRef.current = true;
      setState({ kind: "covered" });
      return;
    }
    const previous = facingRef.current;
    const next: Facing = previous === "environment" ? "user" : "environment";
    setState({ kind: "starting" });
    const r = await open(next, true);
    if (r === "ok" || r === "superseded") return;
    // The other camera refused (or does not exist as that facing): keep the user shooting with the previous one.
    const back = await open(previous, false);
    if (typeof back === "object") setState({ kind: "error", reason: classify(back.error) });
  }, [open, start, stop]);

  /** Opens exactly this camera (front or back). Resolves false if it is not available; state stays as the result left it. */
  const switchTo = useCallback(
    async (wanted: Facing) => {
      coveredRef.current = false;
      const current = streamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
      const r = await open(wanted, true);
      if (r !== "ok" && typeof r !== "object") return false;
      if (r === "ok") return true;
      // Some devices do not label cameras as front/back: fall back to any other camera.
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      const other = devices.find((d) => d.kind === "videoinput" && d.deviceId && d.deviceId !== current);
      return other ? (await open(wanted, true, other.deviceId)) === "ok" : false;
    },
    [open],
  );

  // Release the camera while the tab is hidden; resume when it returns.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        if (streamRef.current) {
          resumeOnShow.current = true;
          stop();
        }
      } else if (resumeOnShow.current) {
        resumeOnShow.current = false;
        void start();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [start, stop]);

  return {
    state,
    facing,
    start,
    stop,
    flip,
    switchTo,
    /** How many cameras the device has (known once one has been opened). Two or more allow dual shots. */
    cameraCount: () => cameraCount.current,
    facingNow: () => facingRef.current,
  };
}
