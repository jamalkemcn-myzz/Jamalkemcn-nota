# Spesifikasi Kontrak Internal API v1 — Bot Nota Pulsa Sync

Dokumen ini merupakan kontrak resmi komunikasi antar-server antara **Bot Nota Pulsa Sync** (Vercel Serverless) dan **Server Utama Pulsa Sync** (SQLite + Backend API).

---

## 1. Standar Komunikasi & Keamanan

### Transport & Header Wajib
Semua endpoint menggunakan `POST` dengan JSON body melalui **HTTPS**.

```http
Authorization: Bearer <PULSASYNC_RECEIPT_API_SECRET>
Content-Type: application/json
Accept: application/json
```

### Validasi Secret di Server Utama
Server utama Pulsa Sync **wajib** memverifikasi token Bearer menggunakan `crypto.timingSafeEqual` dengan pengecekan panjang buffer terlebih dahulu:

```ts
import crypto from 'node:crypto';

export function verifyInternalBearer(authHeader: string | undefined, expectedSecret: string): boolean {
  if (!authHeader?.startsWith('Bearer ') || !expectedSecret) return false;
  const provided = Buffer.from(authHeader.slice(7), 'utf8');
  const expected = Buffer.from(expectedSecret, 'utf8');
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}
```

### Batasan Operasional
- **Timeout sisi bot**: maksimal `8000 ms` (`2500 ms` untuk `bot-usage/track`).
- **Batas ukuran response**: maksimal `1 MB` (`1_048_576` bytes).
- **Rate limiting**: terapkan rate limiting di server utama (misalnya per `telegramUserId` dan per IP/service) dengan HTTP `429`.
- **Semua fitur admin bersifat READ-ONLY** — tidak ada endpoint mutasi/pembatalan/penghapusan transaksi.

---

## 2. Mapping Database SQLite & Privasi Field (DTO v1)

### Mapping Kolom `transactions` ke DTO `ReceiptItem`

| Kolom SQLite `transactions` | Field JSON DTO v1 | Keterangan |
| --- | --- | --- |
| `transaction_id` | `transactionId` | Format `TRX-YYYYMMDD-XXXXXXXX` |
| *(dinormalisasi dari `transaction_status`)* | `status` | `'SUCCESS' \| 'PENDING' \| 'FAILED'` |
| `transaction_status` | `rawStatus` | 14 enum status asli Pulsa Sync |
| `payment_status` | `paymentStatus` | Opsional |
| `supplier_status` | `supplierStatus` | Opsional |
| `platform` | `platform` | `'WHATSAPP' \| 'TELEGRAM' \| 'DASHBOARD'` |
| `product_name_snapshot` | `productName` | Nama produk saat transaksi |
| `product_sku_snapshot` | `sku` | SKU produk |
| `destination` | `targetNumber` | Nomor HP / ID pelanggan / no meter |
| `payment_method` | `paymentMethod` | `'QRIS' \| 'BALANCE'` |
| `payment_amount` | `totalAmount` | Integer Rupiah |
| `discount_snapshot` | `discountAmount` | Integer Rupiah (`0` jika tidak ada) |
| `coupon_code_snapshot` | `couponCode` | `string \| null` |
| `supplier_sn` | `sn` | `string \| null` (SN pendek, token PLN 20 digit, atau multi-baris `-Key : Value`) |
| `supplier_message` | `supplierMessage` | `string \| null` (ditampilkan bila non-success) |
| `created_at` | `createdAt` | ISO 8601 UTC string |
| `paid_at` | `paidAt` | ISO 8601 UTC string \| `null` |
| `completed_at` | `completedAt` | ISO 8601 UTC string \| `null` |
| `expired_at` | `expiredAt` | ISO 8601 UTC string \| `null` |

### Field Sensitif yang DILARANG Dikirim ke Endpoint Pelanggan
Endpoint pelanggan (`/lookup` dan `/history`) **dilarang** menyertakan:
- `supplier_price_snapshot`
- `margin_snapshot`
- `customer_code` (`CUS-...`)
- `gateway_reference`
- `qris_payload_json`

Untuk endpoint admin (`/admin/lookup` dan `/admin/history`), field tambahan yang diizinkan hanya identitas baca-saja:
- `userId` (dari `transactions.customer_id`)
- `telegramUserId` (dari `customer_identities.platform_user_id`)
- `telegramUsername` (dari `customer_identities.platform_username`)

---

## 3. Aturan Validasi Kepemilikan & Otorisasi di Server Utama

### Validasi Kepemilikan Pelanggan
Untuk `/api/internal/receipt/lookup` dan `/api/internal/receipt/history`, server utama wajib memverifikasi kepemilikan melalui relasi `customer_identities`:

```sql
SELECT t.*
FROM transactions t
INNER JOIN customer_identities ci
  ON ci.customer_id = t.customer_id
WHERE t.transaction_id = ?
  AND ci.platform = 'TELEGRAM'
  AND ci.platform_user_id = ?
LIMIT 1;
```

Jika transaksi tidak ada **atau** `customer_id` tidak tertaut ke `platform_user_id` tersebut:
- Kembalikan **HTTP `404`** dengan body yang **identik** agar tidak membocorkan eksistensi transaksi:
```json
{
  "ok": false,
  "error": "Transaksi tidak ditemukan atau bukan milik akun Telegram Anda."
}
```

### Validasi Admin di Server Utama
Setiap endpoint `/api/internal/receipt/admin/*` wajib memeriksa `adminTelegramId` terhadap tabel `admins` + `admin_identities` (`platform = 'TELEGRAM'`, `platform_user_id = String(adminTelegramId)`, `status = 'ACTIVE'`) dengan role `'OWNER' | 'ADMIN' | 'OPERATOR'` dan permission `transactions:read` / `overview:read`.
Jika tidak valid, kembalikan **HTTP `403`**:
```json
{
  "ok": false,
  "error": "Akses admin ditolak."
}
```

---

## 4. Spesifikasi Endpoint v1

### A. Lookup Nota Pelanggan
`POST /api/internal/receipt/lookup`

**Request Body:**
```json
{
  "transactionId": "TRX-20261213-ABCD1234",
  "telegramUserId": "123456789"
}
```

**Response `200 OK`:**
```json
{
  "ok": true,
  "receipt": {
    "transactionId": "TRX-20261213-ABCD1234",
    "status": "SUCCESS",
    "rawStatus": "SUCCESS",
    "paymentStatus": "PAID",
    "supplierStatus": "SUCCESS",
    "platform": "WHATSAPP",
    "productName": "Telkomsel 10.000",
    "sku": "TSEL10",
    "targetNumber": "081234567890",
    "paymentMethod": "QRIS",
    "totalAmount": 11500,
    "discountAmount": 0,
    "couponCode": null,
    "sn": "001234567890",
    "supplierMessage": null,
    "createdAt": "2026-12-13T04:10:00.000Z",
    "paidAt": "2026-12-13T04:10:15.000Z",
    "completedAt": "2026-12-13T04:10:30.000Z",
    "expiredAt": null
  }
}
```

---

### B. Riwayat Transaksi Pelanggan (Cursor Pagination & Filter Opsional)
`POST /api/internal/receipt/history`

**Request Body:**
```json
{
  "telegramUserId": "123456789",
  "limit": 5,
  "cursor": null,
  "status": "SUCCESS",
  "dateFrom": "2026-12-01",
  "dateTo": "2026-12-13",
  "query": "Telkomsel"
}
```
> **Catatan Filter & Pagination:**
> - `status`, `dateFrom`, `dateTo`, dan `query` bersifat **opsional** (dikirim oleh bot hanya jika pelanggan mengaktifkan filter).
> - `status`: `'SUCCESS' | 'PENDING' | 'FAILED'` atau `transaction_status` spesifik.
> - `dateFrom` & `dateTo`: format `YYYY-MM-DD` dihitung terhadap zona waktu toko **`Asia/Jakarta` (WIB)**.
> - `query`: kata kunci pencarian substring case-insensitive pada `transaction_id`, `product_name_snapshot`, `product_sku_snapshot`, atau `destination`.
> - Filter **wajib tetap digabung** dengan validasi kepemilikan `customer_identities` (`platform = 'TELEGRAM'` AND `platform_user_id = telegramUserId`). Bot juga memiliki fallback post-filtering untuk kompatibilitas mundur.
> - Disarankan `cursor` berupa string ID baris ringkas (mis. `"1042"`) atau token <= 40 byte agar muat dalam batas `callback_data` 64 byte Telegram. `limit` default `5` (maks `25`). Sertakan `prevCursor` bila mendukung navigasi mundur langsung.

**Response `200 OK`:**
```json
{
  "ok": true,
  "items": [
    {
      "transactionId": "TRX-20261213-ABCD1234",
      "status": "SUCCESS",
      "rawStatus": "SUCCESS",
      "productName": "Telkomsel 10.000",
      "sku": "TSEL10",
      "targetNumber": "081234567890",
      "paymentMethod": "QRIS",
      "totalAmount": 11500,
      "discountAmount": 0,
      "couponCode": null,
      "sn": "001234567890",
      "createdAt": "2026-12-13T04:10:00.000Z",
      "completedAt": "2026-12-13T04:10:30.000Z"
    }
  ],
  "pagination": {
    "cursor": null,
    "nextCursor": "1037",
    "prevCursor": null,
    "hasMore": true,
    "limit": 5
  }
}
```

---

### C. Lookup Transaksi Admin
`POST /api/internal/receipt/admin/lookup`

Menerima **tepat satu** dari tiga mode pencarian:
1. By Transaction ID: `{ "adminTelegramId": "987654321", "transactionId": "TRX-20261213-ABCD1234" }`
2. By Pulsa Sync User ID (`customer_id`): `{ "adminTelegramId": "987654321", "userId": "1024" }`
3. By Telegram ID (`customer_identities.platform_user_id`): `{ "adminTelegramId": "987654321", "telegramUserId": "123456789" }`

> `userId` dan `telegramUserId` adalah dua entitas yang terpisah dan tidak boleh dicampur.

**Response `200 OK`:**
```json
{
  "ok": true,
  "matchType": "telegramUserId",
  "items": [
    {
      "transactionId": "TRX-20261213-ABCD1234",
      "status": "SUCCESS",
      "rawStatus": "SUCCESS",
      "platform": "TELEGRAM",
      "productName": "Token PLN 50.000",
      "sku": "PLN50",
      "targetNumber": "14123456789",
      "paymentMethod": "BALANCE",
      "totalAmount": 50500,
      "discountAmount": 1000,
      "couponCode": "HEMAT1K",
      "sn": "12345678901234567890",
      "createdAt": "2026-12-13T04:10:00.000Z",
      "completedAt": "2026-12-13T04:10:12.000Z",
      "userId": "1024",
      "telegramUserId": "123456789",
      "telegramUsername": "pelanggan_demo"
    }
  ]
}
```

---

### D. Riwayat Seluruh Transaksi Admin (Paginasi & Filter)
`POST /api/internal/receipt/admin/history`

**Request Body:**
```json
{
  "adminTelegramId": "987654321",
  "limit": 10,
  "cursor": null,
  "status": "SUCCESS",
  "dateFrom": "2026-12-01",
  "dateTo": "2026-12-13",
  "query": null,
  "userId": null,
  "telegramUserId": null
}
```
> `dateFrom` & `dateTo` berformat `YYYY-MM-DD` dan dihitung terhadap zona waktu toko **`Asia/Jakarta` (WIB)**. `status` dapat berupa kelompok (`SUCCESS`, `PENDING`, `FAILED`) maupun `transaction_status` spesifik.

**Response `200 OK`:** Sama dengan format `PaginatedReceiptsResponse` di atas (dengan tambahan field admin opsional `userId`, `telegramUserId`, `telegramUsername`).

---

### E. Statistik Transaksi Admin
`POST /api/internal/receipt/admin/statistics`

**Request Body:**
```json
{
  "adminTelegramId": "987654321",
  "dateFrom": "2026-12-01",
  "dateTo": "2026-12-13"
}
```

**Response `200 OK`:**
```json
{
  "ok": true,
  "statistics": {
    "totalTransactions": 420,
    "successCount": 395,
    "failedCount": 18,
    "pendingCount": 7,
    "totalAmount": 18450000,
    "byPeriod": [
      {
        "period": "2026-12-13",
        "totalTransactions": 58,
        "successCount": 55,
        "failedCount": 2,
        "pendingCount": 1,
        "totalAmount": 2410000
      }
    ],
    "byStatus": [
      { "status": "SUCCESS", "count": 395, "totalAmount": 17950000 },
      { "status": "FAILED", "count": 12, "totalAmount": 320000 },
      { "status": "EXPIRED", "count": 6, "totalAmount": 180000 }
    ]
  }
}
```

---

### F. Pencatatan Event Penggunaan Bot (Best-Effort)
`POST /api/internal/receipt/bot-usage/track`

**Request Body:**
```json
{
  "eventType": "RECEIPT_IMAGE_RENDER",
  "telegramUserId": "123456789",
  "isAdmin": false,
  "transactionId": "TRX-20261213-ABCD1234",
  "metadata": {}
}
```
Nilai `eventType`: `'RECEIPT_LOOKUP' | 'HISTORY_VIEW' | 'RECEIPT_IMAGE_RENDER' | 'ADMIN_LOOKUP' | 'ADMIN_STATS_VIEW'`.

**Response `200 OK`:**
```json
{
  "ok": true
}
```

---

### G. Statistik Penggunaan Bot Nota (Admin)
`POST /api/internal/receipt/admin/bot-statistics`

**Request Body:**
```json
{
  "adminTelegramId": "987654321",
  "dateFrom": "2026-12-01",
  "dateTo": "2026-12-13"
}
```

**Response `200 OK`:**
```json
{
  "ok": true,
  "statistics": {
    "totalReceiptRequests": 860,
    "totalSearches": 240,
    "totalImagesGenerated": 310,
    "totalUniqueUsers": 145,
    "byPeriod": [
      {
        "period": "2026-12-13",
        "totalEvents": 124,
        "receiptLookups": 72,
        "imageRenders": 41,
        "uniqueUsers": 38
      }
    ],
    "byEventType": {
      "RECEIPT_LOOKUP": 860,
      "HISTORY_VIEW": 240,
      "RECEIPT_IMAGE_RENDER": 310
    }
  }
}
```

---

## 5. Standar Error Response

Seluruh error HTTP (`400`, `401`, `403`, `404`, `429`, `500`) mengikuti format:
```json
{
  "ok": false,
  "error": "Pesan ringkas dalam Bahasa Indonesia"
}
```
- `400`: Parameter / format payload tidak valid.
- `401`: Bearer token internal tidak valid.
- `403`: `adminTelegramId` tidak terdaftar / non-aktif / tidak memiliki izin.
- `404`: Transaksi tidak ditemukan atau bukan milik `telegramUserId`.
- `429`: Batas rate limit terlampaui.
- `500`: Kesalahan internal server utama (tanpa stack trace).
