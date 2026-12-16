# Bot Nota Pulsa Sync

Bot Telegram resmi untuk ekosistem **Pulsa Sync** yang bertugas sebagai pusat pengecekan riwayat transaksi, pencetakan ulang nota HTML, pembuatan gambar nota PNG minimalis hitam-putih, dan monitoring statistik transaksi **READ-ONLY** untuk admin.

Dirancang **stateless** tanpa database tambahan, berjalan di **Vercel Serverless Functions** via **Telegram Webhook**, dan terhubung langsung ke server utama Pulsa Sync melalui **Internal API v1**.

---

## Arsitektur & Struktur Project

```text
├── api/
│   ├── webhook.ts                 # Endpoint Telegram Webhook Vercel Serverless
│   └── health.ts                  # Health check endpoint (GET /api/health)
├── docs/
│   └── INTERNAL_API_CONTRACT_V1.md # Kontrak API lengkap untuk tim backend Pulsa Sync
├── src/
│   ├── assets/fonts/              # Font TTF bundled untuk @resvg/resvg-js di Vercel
│   ├── bot/
│   │   ├── context.ts             # Tipe BotContext & dependency injection
│   │   ├── instance.ts            # Setup grammY Bot, handler order & error boundary
│   │   ├── keyboards.ts           # InlineKeyboard (validasi batas 64 byte Telegram)
│   │   ├── middleware.ts          # Auth dari ctx.from.id, Admin RBAC, Guard privasi grup
│   │   ├── webhook-security.ts    # Validasi x-telegram-bot-api-secret-token (timingSafeEqual)
│   │   └── handlers/
│   │       ├── start.ts           # /start, deep link (?start=cek_TRX / riwayat / filter), /help
│   │       ├── customer.ts        # /cek, prompt ID transaksi & deteksi TRX-...
│   │       ├── history.ts         # /riwayat, /filter, /cari & cursor pagination + filter pelanggan
│   │       ├── receipt.ts         # Tampilan & refresh nota HTML
│   │       ├── image.ts           # Render & kirim gambar nota PNG tanpa simpan ke disk
│   │       └── admin.ts           # /admin READ-ONLY panel, pencarian 3 identitas, filter, statistik
│   ├── config/
│   │   └── env.ts                 # Validasi ketat environment variables
│   ├── services/
│   │   ├── api.ts                 # HTTP client (timeout 8 detik, max 1MB, Bearer auth)
│   │   ├── pulsa-sync-adapter.ts  # Adapter Internal API v1 + validasi Zod & DTO mapping
│   │   ├── receipt.ts             # Service lookup nota & tracking usage
│   │   ├── history.ts             # Service riwayat pelanggan & admin
│   │   ├── statistics.ts          # Service statistik transaksi & bot
│   │   └── image-generator.ts     # Generator SVG dinamis + Resvg PNG renderer
│   ├── templates/
│   │   └── receipt.svg            # Referensi template struk hitam-putih minimalis
│   ├── types/
│   │   └── receipt.ts             # Tipe transaksi Pulsa Sync & kontrak DTO v1
│   └── utils/
│       ├── escape-html.ts         # Escaping HTML Telegram & XML SVG
│       ├── formatter.ts           # Format Rupiah, status, SN/token PLN, HTML nota
│       ├── redaction.ts           # Redaksi token & SN dari log aplikasi
│       ├── timezone.ts            # Konversi ISO UTC -> Asia/Jakarta (WIB)
│       └── validation.ts          # Validasi format TRX, ID Telegram, tanggal, callback
├── tests/                         # Pengujian otomatis (keamanan, adapter, bot flow, PNG)
├── .env.example
├── package.json
├── tsconfig.json
└── vercel.json
```

---

## Panduan Konfigurasi Environment Variables

Salin `.env.example` dan isi semua variabel berikut di **Vercel Dashboard → Settings → Environment Variables**:

| Variable | Wajib | Keterangan |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | Ya | Token bot dari `@BotFather` |
| `TELEGRAM_BOT_USERNAME` | Ya | Username bot tanpa `@` (untuk deep link DM dari grup) |
| `TELEGRAM_WEBHOOK_SECRET` | Ya | Secret acak min. 16 karakter untuk header `x-telegram-bot-api-secret-token` |
| `PULSASYNC_API_URL` | Ya | Base URL HTTPS server utama Pulsa Sync (tanpa trailing slash) |
| `PULSASYNC_RECEIPT_API_SECRET` | Ya | Bearer token rahasia untuk komunikasi ke Internal API server utama |
| `ADMIN_TELEGRAM_IDS` | Ya | Daftar Telegram ID admin dipisahkan koma, contoh: `123456789,987654321` |
| `RECEIPT_WATERMARK` | Tidak | Teks watermark pada gambar nota (default: `Pulsa Sync`) |
| `RECEIPT_TIMEZONE` | Tidak | Zona waktu tampilan nota (default: `Asia/Jakarta`) |
| `CUSTOMER_HISTORY_PAGE_SIZE` | Tidak | Jumlah transaksi per halaman pelanggan (default: `5`, maks: `25`) |
| `ADMIN_HISTORY_PAGE_SIZE` | Tidak | Jumlah transaksi per halaman admin (default: `10`, maks: `25`) |

---

## Panduan Konfigurasi Admin

1. Dapatkan Telegram User ID masing-masing admin (misalnya melalui `@userinfobot`).
2. Masukkan daftar ID ke `ADMIN_TELEGRAM_IDS` di environment Vercel (pisahkan dengan koma tanpa spasi, contoh: `111222333,444555666`).
3. Pastikan Telegram ID admin tersebut juga terdaftar aktif di tabel `admins` + `admin_identities` pada server utama Pulsa Sync (validasi ganda dilakukan di bot dan di server utama).
4. Admin mengakses panel melalui perintah `/admin` di **chat pribadi (DM)** bot. Seluruh fitur admin bersifat **READ-ONLY**.

---

## Panduan Deployment ke Vercel

1. Pastikan endpoint Internal API v1 pada server utama Pulsa Sync sudah diimplementasikan sesuai [`docs/INTERNAL_API_CONTRACT_V1.md`](./docs/INTERNAL_API_CONTRACT_V1.md).
2. Push repository ini ke GitHub/GitLab/Bitbucket, lalu impor project di **Vercel**.
3. Masukkan seluruh Environment Variables di menu **Project Settings → Environment Variables**.
4. Deploy project (`vercel --prod` atau auto-deploy dari branch utama).
5. Verifikasi endpoint health check:
   ```bash
   curl -i https://<DOMAIN_VERCEL_ANDA>/api/health
   ```

---

## Panduan Pendaftaran & Manajemen Webhook Telegram

### 1. Mendaftarkan Webhook (`setWebhook`)
Ganti `<TELEGRAM_BOT_TOKEN>`, `<DOMAIN_VERCEL_ANDA>`, dan `<TELEGRAM_WEBHOOK_SECRET>` sesuai konfigurasi Vercel Anda:

```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<DOMAIN_VERCEL_ANDA>/api/webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>",
    "allowed_updates": ["message", "callback_query"]
  }'
```

### 2. Memeriksa Status Webhook (`getWebhookInfo`)
```bash
curl "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/getWebhookInfo"
```

### 3. Menghapus Webhook (`deleteWebhook`)
```bash
curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/deleteWebhook"
```

### 4. Menguji Endpoint Webhook Secara Manual
**Uji penolakan secret tidak valid (harus HTTP `401`):**
```bash
curl -i -X POST "https://<DOMAIN_VERCEL_ANDA>/api/webhook" \
  -H "Content-Type: application/json" \
  -H "x-telegram-bot-api-secret-token: secret-salah" \
  -d '{"update_id": 1}'
```

**Uji update valid dengan secret benar (harus HTTP `200`):**
```bash
curl -i -X POST "https://<DOMAIN_VERCEL_ANDA>/api/webhook" \
  -H "Content-Type: application/json" \
  -H "x-telegram-bot-api-secret-token: <TELEGRAM_WEBHOOK_SECRET>" \
  -d '{
    "update_id": 999999,
    "message": {
      "message_id": 1,
      "date": 1797177600,
      "chat": { "id": 123456789, "type": "private" },
      "from": { "id": 123456789, "is_bot": false, "first_name": "Tester" },
      "text": "/help"
    }
  }'
```

---

## Panduan Pengujian Fitur & Keamanan

### Pengujian Otomatis Lokal
```bash
npm run lint
npm test
npm run build
```

### Daftar Uji Skenario End-to-End (Setelah Terhubung ke Server Utama)
1. **Pelanggan — Lookup & Kepemilikan**:
   - Jalankan `/start`, tekan **Cek Nota Transaksi**, kirim ID transaksi milik sendiri → nota tampil lengkap.
   - Kirim ID transaksi milik akun lain / tidak ada → tampil pesan netral `"Transaksi tidak ditemukan atau bukan milik akun Telegram Anda."`.
2. **Pelanggan — Riwayat, Filter & Pagination**:
   - Jalankan `/riwayat` → menampilkan maks. 5 transaksi per halaman dengan filter cepat status/tanggal/kata kunci dan tombol `Berikutnya ▶️` / `◀️ Sebelumnya`.
   - Jalankan `/filter` atau `/cari Telkomsel` → memfilter transaksi milik sendiri berdasarkan status, rentang tanggal WIB, produk, SKU, nomor tujuan, atau ID transaksi.
3. **Pelanggan — Gambar Nota PNG**:
   - Tekan **🖼️ Buat Nota Gambar** pada transaksi biasa, token PLN 20 digit, dan produk dengan SN multi-baris `-Key : Value` → gambar PNG hitam-putih dengan watermark `Pulsa Sync` terkirim tanpa teks terpotong.
4. **Privasi Grup & Deep Link**:
   - Jalankan `/cek TRX-...` atau `/riwayat` di grup → bot tidak membalas nota di grup, melainkan menampilkan tombol deep link menuju DM (`?start=cek_TRX-...` / `?start=riwayat`).
5. **Admin — Otorisasi & READ-ONLY**:
   - Akun non-admin menjalankan `/admin` atau memanipulasi callback `a:*` → akses ditolak.
   - Akun admin menjalankan `/admin` → dapat mencari transaksi berdasarkan **ID Transaksi**, **ID User Pulsa Sync**, dan **Telegram ID**, memfilter riwayat berdasarkan status/tanggal, melihat statistik transaksi & statistik bot, serta membuat gambar nota pelanggan.
