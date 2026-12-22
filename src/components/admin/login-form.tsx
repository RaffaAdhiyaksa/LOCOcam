"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api, ClientApiError } from "@/lib/client/api";
import { adminSupabase } from "@/lib/client/supabase";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const auth = adminSupabase().auth;
    try {
      const { data, error: signInError } = await auth.signInWithPassword({ email: email.trim(), password });
      if (signInError || !data.session) {
        setError(
          signInError?.status === 429
            ? "Terlalu banyak percobaan masuk. Tunggu beberapa menit lalu coba lagi."
            : "Email atau kata sandi salah.",
        );
        return;
      }
      try {
        await api("/api/admin/event", { token: data.session.access_token });
      } catch (err) {
        if (err instanceof ClientApiError && err.code === "forbidden") {
          await auth.signOut({ scope: "local" });
          setError("Akun ini tidak memiliki akses admin.");
          return;
        }
        throw err;
      }
      router.replace("/admin/dashboard");
    } catch {
      setError("Tidak dapat terhubung. Periksa koneksi lalu coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-4">
      <div>
        <label htmlFor="email" className="text-sm font-semibold">
          Email
        </label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          required
          className="field mt-2"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div>
        <label htmlFor="password" className="text-sm font-semibold">
          Kata sandi
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          className="field mt-2"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-hotpink">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full" disabled={busy || !email || !password}>
        {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
        Masuk
      </button>
    </form>
  );
}
