# INSIGHT MEMORY

Kamera bersama untuk **Anniversary INSIGHT HIMA IF 2026**. Peserta memindai QR, memasukkan nama, memotret dari browser, dan fotonya masuk ke album bersama setelah dikurasi panitia.

**Stack:** Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · Framer Motion · Supabase (Postgres, Storage, Realtime, Auth) · Vercel Hobby.

---

## Arsitektur singkat

```
Browser ──► Next.js Route Handlers (Vercel) ──► Supabase Postgres (fungsi SQL) / Storage (service role)
   │                                                     ▲
   └──── upload JPEG langsung via signed URL ───────────┘   (byte gambar tidak lewat Vercel)
```

**Alur unggah** (lihat `src/app/api/events/[slug]/uploads`):

1. Browser memotret (Mode BeReal: kamera belakang + depan digabung jadi satu foto; Mode Biasa: satu kamera), menambah watermark acara, lalu mengompres ke JPEG ≤1600 px (target ±300 KB) + thumbnail 400 px. EXIF ikut terhapus.
2. `POST /uploads` → `reserve_photo()` mengunci baris tamu, mengecek jatah & status acara, lalu mencatat reservasi `uploading`. Idempoten per *capture key*.
3. Server menerbitkan 2 signed upload URL (foto + thumbnail) untuk path UUID itu saja.
4. Browser mengunggah langsung ke bucket privat `insight-pending`.
5. `POST /uploads/:id/complete` → `finalize_photo()` memverifikasi objek di `storage.objects` (ada, JPEG, ukuran asli ≤ batas), lalu baru mengubah status ke `pending`.
6. Admin menyetujui → file dipindah ke bucket publik `insight-approved` → status `approved` → broadcast Realtime → galeri diperbarui.

Klien baru menampilkan "Terkirim" setelah langkah 5 berhasil. Kegagalan sementara dicoba ulang otomatis (2×), lalu bisa dicoba ulang manual dengan key yang sama, jadi tidak ada foto ganda.

**Keamanan:**

- Semua tabel memakai RLS **tanpa policy**, dan `anon`/`authenticated` tidak punya hak tabel. Browser tidak pernah membaca atau menulis tabel langsung.
- Semua aturan penting dijaga fungsi SQL (hanya bisa dijalankan `service_role`): jatah, idempotensi, verifikasi unggahan, aturan reveal galeri, moderasi + audit log.
- Bucket `insight-pending` privat tanpa policy storage. Hanya signed URL dari server yang bisa menulis, dan hanya server yang bisa membaca (signed URL 1 jam untuk moderasi).
- Admin = sesi Supabase Auth email/password **dan** baris di `admin_roles`, dicek ulang server di setiap request. Tidak ada pendaftaran admin publik.
- `SUPABASE_SERVICE_ROLE_KEY` hanya dipakai di server (`import "server-only"`).

### Penyimpangan dari PRD (disengaja)

| PRD | Implementasi | Alasan |
|---|---|---|
| React + Vite, Cloudflare Pages | Next.js + Vercel Hobby | Mengikuti *Architecture Override* yang menggantikan arsitektur sebelumnya. |
| Tamu via Supabase anonymous auth | Token acak per browser; hanya hash SHA-256-nya disimpan di `guests.token_hash` | Batas default anonymous sign-in Supabase adalah per IP. Ratusan peserta di Wi-Fi venue yang sama (satu IP publik) bisa terblokir saat acara. Token sendiri tidak punya batas itu, tidak menambah MAU, dan tetap tidak bisa ditebak (256 bit). |
| Kolom `guests.auth_user_id` | `guests.token_hash` + `consented_at` | Konsekuensi baris di atas, ditambah bukti persetujuan privasi. |
| Status `pending/approved/rejected` | ditambah `uploading` (internal) | Reservasi jatah sebelum file terverifikasi. Tidak pernah ditampilkan ke siapa pun. |
| "Permintaan penghapusan foto" | Tamu bisa menghapus fotonya sendiri di **Foto saya** | Lebih langsung daripada formulir permintaan. Panitia tetap bisa menghapus dari moderasi. |
| Realtime lewat perubahan tabel | Broadcast dari server berisi ID foto saja, lalu klien memuat ulang lewat API yang sudah menegakkan aturan reveal | Tidak ada data privat yang lewat Realtime. Ada polling 30 detik bila koneksi Realtime gagal. |

---

## Setup

### 1. Supabase

1. Buat project di [supabase.com](https://supabase.com) (Free).
2. **SQL Editor** → tempel dan jalankan seluruh `supabase/migrations/0001_insight_memory.sql`. File ini membuat tabel, fungsi, kedua bucket storage (batas 5 MB, hanya JPEG), dan baris acara `insight-2026`.
   - Jika insert ke `storage.buckets` ditolak di project-mu, buat manual di **Storage**: `insight-pending` (private) dan `insight-approved` (public), keduanya 5 MB dengan MIME `image/jpeg`.
3. **Authentication → Providers → Email**: aktif. Matikan **Allow new users to sign up** (admin dibuat manual).
4. Buat akun admin: **Authentication → Users → Add user** (email + kata sandi, centang *auto confirm*), lalu jalankan:
   ```sql
   insert into public.admin_roles (user_id)
   select id from auth.users where email = 'panitia@contoh.id';
   ```
5. **Settings → API**: salin Project URL, anon/publishable key, dan service_role/secret key.

### 2. Lokal

```bash
cp .env.example .env.local   # isi nilainya
npm install
npm run dev                  # http://localhost:3000
```

Kamera butuh HTTPS di ponsel. Untuk mencoba di HP sebelum deploy, pakai preview deployment Vercel. `localhost` hanya berlaku di komputer itu sendiri.

### 3. Deploy ke Vercel

1. Push ke GitHub, lalu **Import Project** di Vercel.
2. Isi keempat environment variable dari `.env.example`. `NEXT_PUBLIC_APP_URL` = domain produksi.
3. `vercel.json` menaruh fungsi server di Singapura (`sin1`), satu wilayah dengan database. Jika project Supabase dipindah ke wilayah lain, ubah juga nilai ini: satu unggahan butuh ±10 query berurutan, jadi jarak server ke database sangat terasa.
4. Deploy. Buka `/admin/login` → **QR** → unduh PNG/SVG.

> Vercel Hobby ditujukan untuk penggunaan non-komersial. Acara himpunan mahasiswa tanpa tiket berbayar umumnya cocok, tapi cek ketentuan terbaru Vercel.

---

## Batas Free Tier

| Sumber daya | Batas (cek ulang dokumentasi resmi sebelum acara) | Yang dilakukan aplikasi |
|---|---|---|
| Supabase Storage | 1 GB | Kompresi wajib; ≈0,33 MB per foto (asli ±300 KB + thumbnail ±30 KB). Jatah default 5 foto/tamu → ±600 tamu muat di 1 GB (10 foto → ±300 tamu). Dashboard menampilkan meter pemakaian dan peringatan ≥70%. Turunkan jatah di Pengaturan bila perlu. |
| Supabase egress | 5 GB uncached + 5 GB cached | Grid galeri hanya memuat thumbnail (~40 KB). Foto penuh hanya dimuat di lightbox/unduhan. Bucket publik melewati CDN (cache 1 hari, di-*purge* saat foto ditarik). |
| Supabase project | Dijeda setelah ±1 minggu tanpa aktivitas | Buka dashboard Supabase H-1 dan pastikan project aktif. |
| Vercel Hobby | Kuota fungsi bulanan | Gambar tidak pernah lewat fungsi Vercel. API hanya JSON kecil. |

**Ekspor ZIP** (Dashboard → Unduh dokumentasi) mengunduh semua foto tayang dari CDN ke browser admin, dipecah per ±150 MB. Setiap ekspor memakai egress sebesar total foto, jadi lakukan sekali saja setelah acara.

---

## Pengujian

```bash
npm test            # 42 tes: skema SQL asli di Postgres (PGlite) + logika klien
npm run typecheck
npm run lint
npm run build
```

`tests/db.test.ts` menjalankan migrasi sungguhan dan menguji: idempotensi, jatah (termasuk reservasi terbengkalai), penutupan unggahan, verifikasi objek (hilang/terlalu besar/bukan JPEG), kepemilikan foto, ketiga mode reveal, moderasi + audit log, statistik, dan bahwa role `anon`/`authenticated` ditolak dari semua tabel dan fungsi.

**Belum teruji, dan harus diuji sebelum acara** (tidak bisa disimulasikan di sini):

- Kamera di perangkat nyata: iPhone Safari, Android Chrome, Samsung Internet.
- Alur penuh terhadap project Supabase sungguhan (signed upload, pemindahan bucket, Realtime, purge CDN).
- Unggahan bersamaan dari banyak ponsel di jaringan venue.

## Checklist H-1

- [ ] Project Supabase aktif. Login admin berhasil di domain produksi (HTTPS).
- [ ] Status acara = **Berlangsung**, unggahan aktif, mode reveal sesuai rencana.
- [ ] Pindai QR cetak dari ≥3 ponsel berbeda (iOS & Android). Gabung → potret → kirim → muncul "Terkirim".
- [ ] Setujui foto uji. Foto muncul di galeri ponsel lain tanpa refresh.
- [ ] Coba mode pesawat saat mengirim → foto gagal → nyalakan lagi → terkirim otomatis, tanpa duplikat.
- [ ] Hapus foto uji (dari Moderasi atau "Foto saya").

---

## Struktur

```
supabase/migrations/      skema, RLS, fungsi, bucket, seed acara
src/app/event/[slug]/     landing, join, camera, gallery, my-photos
src/app/admin/            login + (panel) dashboard, photos, guests, settings, qr
src/app/api/              Route Handlers (tamu & admin)
src/lib/server/           klien service-role, auth tamu/admin, siklus hidup foto
src/lib/client/           kompresi gambar, antrean unggah, API client
src/components/           UI per fitur (camera, gallery, admin, brand)
tests/                    tes database & klien
```

*INSIGHT MEMORY — Every Moment, Every Perspective.*
