"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

export type Facing = "environment" | "user";

export type CameraError = "denied" | "not_found" | "busy" | "unsupported" | "interrupted" | "unknown";

export type CameraState =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "live" }
  | { kind: "error"; reason: CameraError };

export const CAMERA_ERROR_TEXT: Record<CameraError, { title: string; body: string }> = {
  denied: {
    title: "Izin kamera ditolak",
    body: "Izinkan akses kamera untuk situs ini di pengaturan browser, lalu coba lagi. Kamu juga bisa mengirim foto dari galeri.",
  },
  not_found: {
    title: "Kamera tidak ditemukan",
    body: "Perangkat ini tidak memiliki kamera yang bisa dipakai. Kirim foto dari galeri sebagai gantinya.",
  },
  busy: {
    title: "Kamera sedang dipakai",
    body: "Tutup aplikasi lain yang memakai kamera (video call, kamera bawaan), lalu coba lagi.",
  },
  unsupported: {
    title: "Browser belum mendukung",
    body: "Kamera langsung butuh browser modern lewat HTTPS. Buka di Chrome/Safari terbaru, atau kirim foto dari galeri.",
  },
  interrupted: {
    title: "Kamera terputus",
    body: "Sambungan ke kamera terhenti. Ketuk coba lagi untuk menyalakannya kembali.",
  },
  unknown: {
    title: "Kamera gagal dibuka",
    body: "Terjadi kendala saat membuka kamera. Coba lagi, atau kirim foto dari galeri.",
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

/**
 * Owns the MediaStream: starts only on an explicit call (a user tap), stops
 * every track when hidden, unmounted or switched, and never requests audio.
 */
export function useCamera(videoRef: RefObject<HTMLVideoElement | null>) {
  const [state, setState] = useState<CameraState>({ kind: "idle" });
  const [facing, setFacing] = useState<Facing>("environment");
  const [canSwitch, setCanSwitch] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const attempt = useRef(0);
  const resumeOnShow = useRef(false);
  const facingRef = useRef<Facing>("environment");

  const stop = useCallback(() => {
    attempt.current++; // invalidates any start still in flight
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [videoRef]);

  const start = useCallback(
    async (wanted: Facing = facingRef.current) => {
      stop();
      const id = attempt.current;
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setState({ kind: "error", reason: "unsupported" });
        return;
      }
      setState({ kind: "starting" });

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: wanted }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
      } catch (e) {
        // Only an unsatisfiable constraint is worth a second, unconstrained try.
        if ((e as Error | undefined)?.name !== "OverconstrainedError") {
          if (id === attempt.current) setState({ kind: "error", reason: classify(e) });
          return;
        }
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
        } catch (e2) {
          if (id === attempt.current) setState({ kind: "error", reason: classify(e2) });
          return;
        }
      }

      if (id !== attempt.current) {
        stream.getTracks().forEach((t) => t.stop()); // superseded by a newer start/stop
        return;
      }

      streamRef.current = stream;
      facingRef.current = wanted;
      setFacing(wanted);
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (streamRef.current !== stream) return;
        stop();
        setState({ kind: "error", reason: "interrupted" });
      });

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play().catch(() => undefined); // muted + playsInline: allowed without a gesture
      }
      setState({ kind: "live" });

      navigator.mediaDevices
        .enumerateDevices()
        .then((d) => setCanSwitch(d.filter((x) => x.kind === "videoinput").length > 1))
        .catch(() => setCanSwitch(false));
    },
    [stop, videoRef],
  );

  const flip = useCallback(() => {
    void start(facingRef.current === "environment" ? "user" : "environment");
  }, [start]);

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

  return { state, facing, canSwitch, start, stop, flip, hasStream: () => streamRef.current !== null };
}
