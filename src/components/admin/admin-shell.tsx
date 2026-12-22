"use client";

import { Images, LayoutDashboard, LogOut, QrCode, Settings, ShieldX, Users } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, use, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { browser } from "react-dom";
import { Wordmark } from "@/components/brand/wordmark";
import { api, ClientApiError } from "@/lib/client/api";
import { adminSupabase } from "@/lib/client/supabase";
import { EVENT_SLUG } from "@/lib/config";

interface RequestOptions {
  method?: string;
  body?: unknown;
  timeoutMs?: number;
}

interface AdminContextValue {
  email: string;
  request: <T>(url: string, options?: RequestOptions) => Promise<T>;
  signOut: () => Promise<void>;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error("useAdmin must be used inside <AdminShell>");
  return ctx;
}

const NAV = [
  { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/photos", label: "Moderasi", icon: Images },
  { href: "/admin/guests", label: "Tamu", icon: Users },
  { href: "/admin/settings", label: "Pengaturan", icon: Settings },
  { href: "/admin/qr", label: "QR", icon: QrCode },
];

/**
 * Client-side guard for the admin area. It only decides what to render: every
 * admin API call is authorised again on the server against admin_roles.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  use(browser("The admin session is stored in localStorage."));
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<{ kind: "checking" } | { kind: "ready"; email: string } | { kind: "forbidden"; email: string }>({
    kind: "checking",
  });

  const signOut = useCallback(async () => {
    // This device only: the default would also log out every other committee member on the same account.
    await adminSupabase().auth.signOut({ scope: "local" });
    router.replace("/admin/login");
  }, [router]);

  const request = useCallback(
    async <T,>(url: string, options: RequestOptions = {}) => {
      const { data } = await adminSupabase().auth.getSession();
      try {
        return await api<T>(url, { ...options, token: data.session?.access_token });
      } catch (e) {
        if (e instanceof ClientApiError && e.code === "admin_unauthorized") void signOut();
        if (e instanceof ClientApiError && e.code === "forbidden") {
          setState((s) => ({ kind: "forbidden", email: "email" in s ? s.email : "" }));
        }
        throw e;
      }
    },
    [signOut],
  );

  useEffect(() => {
    const auth = adminSupabase().auth;
    let cancelled = false;
    void (async () => {
      const { data } = await auth.getSession();
      const session = data.session;
      if (!session) {
        router.replace("/admin/login");
        return;
      }
      try {
        await api("/api/admin/event", { token: session.access_token });
        if (!cancelled) setState({ kind: "ready", email: session.user.email ?? "" });
      } catch (e) {
        if (cancelled) return;
        if (e instanceof ClientApiError && e.code === "forbidden") setState({ kind: "forbidden", email: session.user.email ?? "" });
        else if (e instanceof ClientApiError && e.code === "admin_unauthorized") void signOut();
        else setState({ kind: "ready", email: session.user.email ?? "" }); // transient error: let pages show their own errors
      }
    })();
    const { data: sub } = auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") router.replace("/admin/login");
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [router, signOut]);

  const value = useMemo(
    () => ({ email: state.kind === "checking" ? "" : state.email, request, signOut }),
    [state, request, signOut],
  );

  if (state.kind === "checking") return <ShellSkeleton />;

  if (state.kind === "forbidden") {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center">
        <div className="max-w-sm">
          <ShieldX className="mx-auto size-10 text-hotpink" aria-hidden />
          <h1 className="display mt-4 text-4xl">Bukan akun admin</h1>
          <p className="mt-3 text-sm text-white/70">
            {state.email || "Akun ini"} belum diberi peran admin. Minta pengelola database menambahkannya ke tabel admin_roles.
          </p>
          <button type="button" className="btn btn-ghost mt-6" onClick={() => void signOut()}>
            Keluar
          </button>
        </div>
      </div>
    );
  }

  return (
    <AdminContext value={value}>
      <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
        <aside className="pt-safe border-b border-white/10 md:sticky md:top-0 md:h-dvh md:border-r md:border-b-0">
          <div className="flex items-center justify-between px-5 py-4 md:block md:py-6">
            <Wordmark href="/admin/dashboard" />
            <p className="eyebrow hidden pt-1 text-white/40 md:block">Panel panitia</p>
            <button type="button" onClick={() => void signOut()} className="inline-flex min-h-11 items-center gap-2 text-sm text-white/70 md:hidden">
              <LogOut className="size-4" aria-hidden /> Keluar
            </button>
          </div>
          <nav aria-label="Navigasi admin" className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:px-3">
            {NAV.map(({ href, label, icon: Icon }) => {
              const active = pathname.startsWith(href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-3 text-sm font-semibold transition-colors ${
                    active ? "bg-festival text-midnight" : "text-white/75 hover:bg-white/8 hover:text-white"
                  }`}
                >
                  <Icon className="size-4" aria-hidden />
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="hidden px-5 pt-6 md:block">
            <div className="rule" />
            <p className="mt-4 truncate text-xs text-white/50" title={state.email}>
              {state.email}
            </p>
            <Link href={`/event/${EVENT_SLUG}`} className="mt-2 block text-xs text-white/50 underline underline-offset-4 hover:text-white">
              Lihat halaman acara
            </Link>
            <button type="button" onClick={() => void signOut()} className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm text-white/70 hover:text-white">
              <LogOut className="size-4" aria-hidden /> Keluar
            </button>
          </div>
        </aside>
        <main className="min-w-0 px-4 py-6 sm:px-8 md:py-10">{children}</main>
      </div>
    </AdminContext>
  );
}

export function ShellSkeleton() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true">
      <div className="skeleton h-10 w-40 rounded-xl" />
    </div>
  );
}

export function PageTitle({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="eyebrow text-white/50">{eyebrow}</p>
        <h1 className="display mt-2 text-5xl sm:text-6xl">{title}</h1>
      </div>
      {children}
    </div>
  );
}
