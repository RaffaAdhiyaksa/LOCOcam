"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CircleAlert, CircleCheck } from "lucide-react";
import { useSyncExternalStore } from "react";

interface ToastItem {
  id: number;
  tone: "success" | "error";
  message: string;
}

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function push(tone: ToastItem["tone"], message: string) {
  const id = nextId++;
  items = [...items.slice(-2), { id, tone, message }];
  emit();
  setTimeout(
    () => {
      items = items.filter((t) => t.id !== id);
      emit();
    },
    tone === "error" ? 6000 : 3200,
  );
}

/** Global feedback for actions. Errors stay longer than confirmations. */
export const toast = {
  success: (message: string) => push("success", message),
  error: (message: string) => push("error", message),
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const EMPTY: ToastItem[] = [];

export function Toaster() {
  const list = useSyncExternalStore(
    subscribe,
    () => items,
    () => EMPTY,
  );
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))]"
      aria-live="polite"
    >
      <AnimatePresence initial={false}>
        {list.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            role={t.tone === "error" ? "alert" : "status"}
            className="glass pointer-events-auto flex max-w-md items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium"
          >
            {t.tone === "success" ? (
              <CircleCheck className="mt-px size-4 shrink-0 text-festival" aria-hidden />
            ) : (
              <CircleAlert className="mt-px size-4 shrink-0 text-hotpink" aria-hidden />
            )}
            <span>{t.message}</span>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
