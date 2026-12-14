# Panduan Lengkap Deployment — Bot Nota Pulsa Sync (Vercel)

Panduan ini menjelaskan langkah demi langkah men-deploy **Bot Nota Pulsa Sync** ke **Vercel**, menghubungkannya ke **Server Utama Pulsa Sync**, mendaftarkan **Telegram Webhook**, hingga verifikasi akhir.

---

## Prasyarat Sebelum Deploy

1. **Bot Telegram sudah dibuat di `@BotFather`**:
   - Jalankan `/newbot` di `@BotFather` untuk mendapatkan `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_BOT_USERNAME` (tanpa `@`).
   - Disarankan atur daftar perintah di `@BotFather` (`/setcommands`):
     ```text
     start - Menu utama Bot Nota Pulsa Sync
     cek - Cek nota transaksi berdasarkan ID
     riwayat - Lihat riwayat transaksi Anda
     help - Panduan penggunaan bot
     admin - Panel Admin Pulsa Sync (khusus admin)
     ```
2. **Server Utama Pulsa Sync sudah siap**:
   - Endpoint Internal API v1 pada [`docs/INTERNAL_API_CONTRACT_V1.md`](./INTERNAL_API_CONTRACT_V1.md) sudah aktif dan dapat diakses melalui **HTTPS**.
   - Secret internal (`PULSASYNC_RECEIPT_API_SECRET`) sudah diset identik di server utama Pulsa Sync.
3. **Secret acak disiapkan**:
   Buat dua string acak minimal 32 karakter (jangan samakan satu sama lain):
   ```bash
   openssl rand -hex 32   # Untuk TELEGRAM_WEBHOOK_SECRET
   openssl rand -hex 32   # Untuk PULSASYNC_RECEIPT_API_SECRET
   ```
4. **Telegram ID Admin diketahui**:
   Catat Telegram User ID admin (bisa dicek lewat `@userinfobot`), misalnya `123456789,987654321`, dan pastikan ID tersebut juga aktif di tabel `admins` + `admin_identities` server utama Pulsa Sync.

---

## Langkah 1 — Upload Project ke Repository Git

Push seluruh source code project ini ke GitHub, GitLab, atau Bitbucket:

```bash
git init
git add .
git commit -m "feat: initial Bot Nota Pulsa Sync"
git branch -M main
git remote add origin <URL_REPO_GIT_ANDA>
git push -u origin main
```

> **Catatan keamanan:** Pastikan file `.env` lokal tidak ikut ter-commit (`.gitignore` sudah mengecualikan `.env*` kecuali `.env.example`).

---

## Langkah 2 — Buat Project di Vercel & Atur Build

1. Masuk ke [Vercel Dashboard](https://vercel.com/) → **Add New… → Project**.
2. Pilih repository Git **Bot Nota Pulsa Sync** → klik **Import**.
3. Pastikan konfigurasi build sesuai:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **Install Command**: `npm install` (atau default)
4. File `vercel.json` di root project sudah otomatis mengatur:
   - Timeout fungsi serverless (`maxDuration: 10` detik).
   - Bundling font TTF (`src/assets/fonts/**`) agar gambar nota PNG berjalan di Vercel tanpa font sistem.
   - Routing `/api/webhook` dan `/api/health`.

---

## Langkah 3 — Isi Environment Variables di Vercel

Sebelum klik **Deploy** (atau di **Project Settings → Environment Variables** untuk environment **Production**), tambahkan seluruh variabel berikut:

| Nama Variable | Contoh Nilai | Wajib |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | `7123456789:AAH...` | Ya |
| `TELEGRAM_BOT_USERNAME` | `PulsaSyncNotaBot` *(tanpa `@`)* | Ya |
| `TELEGRAM_WEBHOOK_SECRET` | `<hasil openssl rand -hex 32>` | Ya |
| `PULSASYNC_API_URL` | `https://api.pulsasync.id` *(wajib HTTPS, tanpa `/` di akhir)* | Ya |
| `PULSASYNC_RECEIPT_API_SECRET` | `<sama dengan server utama Pulsa Sync>` | Ya |
| `ADMIN_TELEGRAM_IDS` | `123456789,987654321` | Ya |
| `RECEIPT_WATERMARK` | `Pulsa Sync` | Opsional |
| `RECEIPT_TIMEZONE` | `Asia/Jakarta` | Opsional |
| `CUSTOMER_HISTORY_PAGE_SIZE` | `5` | Opsional |
| `ADMIN_HISTORY_PAGE_SIZE` | `10` | Opsional |

Setelah seluruh variabel tersimpan, klik **Deploy** (atau **Redeploy** jika variabel ditambahkan setelah deploy pertama).

---

## Langkah 4 — Verifikasi Health Check & Deployment Protection

1. Pastikan **Deployment Protection** (Vercel Authentication / Password Protection) **tidak memblokir endpoint produksi** (`/api/webhook`), agar server Telegram dapat mengirim request `POST` secara langsung.
2. Uji endpoint health check (ganti `<DOMAIN_VERCEL>` dengan domain produksi Anda, misalnya `bot-nota-pulsasync.vercel.app`):

```bash
curl -i "https://<DOMAIN_VERCEL>/api/health"
```

Respons yang diharapkan:
```json
{"ok":true,"service":"bot-nota-pulsa-sync","timestamp":"2026-12-13T..."}
```

3. Uji keamanan webhook (harus ditolak dengan **HTTP `401`** jika secret salah):
```bash
curl -i -X POST "https://<DOMAIN_VERCEL>/api/webhook" \
  -H "Content-Type: application/json" \
  -H "x-telegram-bot-api-secret-token: secret-asal" \
  -d '{"update_id": 1}'
```

---

## Langkah 5 — Daftarkan Webhook ke Telegram

Jalankan perintah `curl` berikut untuk mendaftarkan URL webhook Vercel Anda beserta `secret_token`:

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<DOMAIN_VERCEL>/api/webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>",
    "allowed_updates": ["message", "callback_query"],
    "drop_pending_updates": true
  }'
```

Periksa status pendaftaran webhook:
```bash
curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getWebhookInfo"
```

Pastikan pada respons:
- `"url"` sesuai dengan `https://<DOMAIN_VERCEL>/api/webhook`
- `"last_error_message"` tidak muncul (atau kosong)
- `"pending_update_count": 0`

Jika suatu saat perlu menghapus webhook:
```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/deleteWebhook"
```

---

## Langkah 6 — Uji Operasional End-to-End di Telegram

1. **Menu Pelanggan**: Buka DM bot di Telegram → kirim `/start` → pastikan sambutan dan 3 tombol utama muncul.
2. **Cek Nota & Kepemilikan**: Kirim `/cek TRX-...` milik Anda (nota tampil), lalu uji ID milik user lain (pesan netral `"Transaksi tidak ditemukan atau bukan milik akun Telegram Anda."`).
3. **Gambar Nota PNG**: Klik **🖼️ Buat Nota Gambar** → pastikan gambar struk hitam-putih dengan watermark `Pulsa Sync` terkirim dengan teks rapi dan SN/token lengkap.
4. **Privasi Grup**: Panggil `/cek TRX-...` di dalam grup → pastikan bot tidak membocorkan nota di grup, melainkan mengirim tombol deep link ke DM.
5. **Admin Panel**:
   - Uji dari akun non-admin dengan `/admin` → harus ditolak.
   - Uji dari akun admin terdaftar dengan `/admin` → cek **Statistik Transaksi**, **Statistik Bot**, **Cari Transaksi** (3 mode), dan **Semua Riwayat Transaksi**.

---

## Alternatif Cepat via Vercel CLI

Jika ingin deploy langsung dari terminal lokal tanpa UI Vercel:

```bash
npm i -g vercel
vercel login
vercel link
# Tambahkan env vars (ulangi untuk setiap key wajib)
vercel env add TELEGRAM_BOT_TOKEN production
vercel env add TELEGRAM_BOT_USERNAME production
vercel env add TELEGRAM_WEBHOOK_SECRET production
vercel env add PULSASYNC_API_URL production
vercel env add PULSASYNC_RECEIPT_API_SECRET production
vercel env add ADMIN_TELEGRAM_IDS production
# Deploy ke production
vercel --prod
```
