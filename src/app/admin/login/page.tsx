import type { Metadata } from "next";
import { LoginForm } from "@/components/admin/login-form";
import { Wordmark } from "@/components/brand/wordmark";

export const metadata: Metadata = { title: "Masuk admin", robots: { index: false, follow: false } };

export default function AdminLoginPage() {
  return (
    <div className="pt-safe grid min-h-dvh place-items-center px-5">
      <main className="w-full max-w-sm">
        <Wordmark />
        <h1 className="display mt-8 text-5xl">
          Panel <span className="text-festival">panitia</span>
        </h1>
        <p className="mt-2 text-sm text-white/60">Akun admin dibuat oleh pengelola. Tidak ada pendaftaran publik.</p>
        <LoginForm />
      </main>
    </div>
  );
}
