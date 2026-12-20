"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "./api";

interface State<T> {
  key: string;
  data: T | null;
  error: string | null;
}

/**
 * Loads data identified by `key`. Only the most recent request may write
 * state, and data loaded for a previous key is never returned for the current
 * one, so quick filter or tab switches cannot show stale results.
 * Pass `key = null` to skip loading. `fetcher` must be stable for a given key.
 */
export function useRemote<T>(key: string | null, fetcher: () => Promise<T>) {
  const [state, setState] = useState<State<T> | null>(null);
  const latest = useRef(0);

  const reload = useCallback((): Promise<void> => {
    if (key === null) return Promise.resolve();
    const id = ++latest.current;
    return fetcher().then(
      (data) => {
        if (id === latest.current) setState({ key, data, error: null });
      },
      (e: unknown) => {
        if (id === latest.current) setState((s) => ({ key, data: s?.key === key ? s.data : null, error: errorMessage(e) }));
      },
    );
  }, [key, fetcher]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const setData = useCallback((update: (data: T) => T) => {
    setState((s) => (s && s.data !== null ? { ...s, data: update(s.data) } : s));
  }, []);

  const current = state && state.key === key ? state : null;
  return { data: current?.data ?? null, error: current?.error ?? null, reload, setData };
}
