import {
  AdminTransactionStatistics,
  BotUsageStatistics,
  ReceiptItem,
  ReceiptStatusGroup,
} from '../types/receipt.js';
import { escapeHtml } from './escape-html.js';
import { formatTimestamp } from './timezone.js';

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = new Intl.NumberFormat('id-ID').format(Math.abs(safe));
  return safe < 0 ? `-Rp${formatted}` : `Rp${formatted}`;
}

export function formatStatusBadge(status: ReceiptStatusGroup, rawStatus?: string): string {
  const upperRaw = rawStatus?.toUpperCase();
  if (upperRaw === 'REFUNDED') return '↩️ REFUNDED';
  if (upperRaw === 'CANCELLED') return '🚫 CANCELLED';
  if (status === 'SUCCESS') return '✅ SUCCESS';
  if (status === 'FAILED') {
    if (upperRaw && upperRaw !== 'FAILED') {
      return `❌ ${upperRaw}`;
    }
    return '❌ FAILED';
  }
  if (upperRaw && upperRaw !== 'PENDING_PAYMENT' && upperRaw !== 'PENDING') {
    return `⏳ ${upperRaw}`;
  }
  return '⏳ PENDING';
}

export function formatPaymentMethod(method: string): string {
  const upper = method.toUpperCase();
  if (upper === 'BALANCE') return 'Saldo Akun';
  if (upper === 'QRIS') return 'QRIS';
  return method || '-';
}

export function isPlnTokenValue(sn: string): boolean {
  const digits = sn.replace(/[\s-]/g, '');
  return /^\d{20}$/.test(digits);
}

export function formatTokenOrSnDisplay(sn: string): { label: string; value: string; multiline: boolean } {
  const trimmed = sn.trim();
  if (isPlnTokenValue(trimmed)) {
    const digits = trimmed.replace(/[\s-]/g, '');
    const grouped = digits.match(/.{1,4}/g)?.join('-') ?? digits;
    return { label: 'Token Listrik', value: grouped, multiline: false };
  }
  const hasNewlines = trimmed.includes('\n') || trimmed.length > 48;
  return { label: 'SN', value: trimmed, multiline: hasNewlines };
}

export function formatReceiptHtml(
  receipt: ReceiptItem,
  options: { timeZone: string; watermark: string; isAdminView?: boolean }
): string {
  const lines: string[] = [
    '🧾 <b>NOTA TRANSAKSI</b>',
    '━━━━━━━━━━━━━━━━━━',
    '<b>INFORMASI TRANSAKSI</b>',
    `ID Transaksi: <code>${escapeHtml(receipt.transactionId)}</code>`,
    `Status: ${escapeHtml(formatStatusBadge(receipt.status, receipt.rawStatus))}`,
    `Produk: ${escapeHtml(receipt.productName)}`,
    `SKU: <code>${escapeHtml(receipt.sku)}</code>`,
    `Tujuan: <code>${escapeHtml(receipt.targetNumber)}</code>`,
  ];

  if (receipt.platform) {
    lines.push(`Platform: ${escapeHtml(receipt.platform)}`);
  }

  lines.push('');
  lines.push('<b>INFORMASI PEMBAYARAN</b>');
  lines.push(`Metode: ${escapeHtml(formatPaymentMethod(receipt.paymentMethod))}`);

  if (receipt.discountAmount > 0 || receipt.couponCode) {
    if (receipt.couponCode) {
      lines.push(`Kupon: <code>${escapeHtml(receipt.couponCode)}</code>`);
    }
    if (receipt.discountAmount > 0) {
      lines.push(`Diskon: -${escapeHtml(formatRupiah(receipt.discountAmount))}`);
    }
  }

  lines.push(`Total: <b>${escapeHtml(formatRupiah(receipt.totalAmount))}</b>`);

  if (receipt.sn && receipt.sn.trim() !== '') {
    const snInfo = formatTokenOrSnDisplay(receipt.sn);
    lines.push('');
    lines.push('<b>INFORMASI PRODUK</b>');
    if (snInfo.multiline) {
      lines.push(`${escapeHtml(snInfo.label)}:`);
      lines.push(`<pre>${escapeHtml(snInfo.value)}</pre>`);
    } else {
      lines.push(`${escapeHtml(snInfo.label)}: <code>${escapeHtml(snInfo.value)}</code>`);
    }
  } else if (receipt.supplierMessage && receipt.status !== 'SUCCESS') {
    lines.push('');
    lines.push('<b>CATATAN STATUS</b>');
    lines.push(escapeHtml(receipt.supplierMessage));
  }

  lines.push('');
  lines.push('<b>WAKTU TRANSAKSI</b>');
  lines.push(`Order: ${escapeHtml(formatTimestamp(receipt.createdAt, options.timeZone))}`);
  if (receipt.completedAt) {
    lines.push(`Selesai: ${escapeHtml(formatTimestamp(receipt.completedAt, options.timeZone))}`);
  } else if (receipt.paidAt) {
    lines.push(`Dibayar: ${escapeHtml(formatTimestamp(receipt.paidAt, options.timeZone))}`);
  }

  if (options.isAdminView && (receipt.userId || receipt.telegramUserId || receipt.telegramUsername)) {
    lines.push('');
    lines.push('<b>INFO PELANGGAN (ADMIN)</b>');
    if (receipt.userId) {
      lines.push(`User ID Pulsa Sync: <code>${escapeHtml(receipt.userId)}</code>`);
    }
    if (receipt.telegramUserId) {
      lines.push(`Telegram ID: <code>${escapeHtml(receipt.telegramUserId)}</code>`);
    }
    if (receipt.telegramUsername) {
      lines.push(`Username TG: @${escapeHtml(receipt.telegramUsername.replace(/^@/, ''))}`);
    }
  }

  lines.push('━━━━━━━━━━━━━━━━━━');
  lines.push(escapeHtml(options.watermark));

  return lines.join('\n');
}

export function formatHistoryListHtml(
  items: ReceiptItem[],
  options: { title: string; subtitle: string; startIndex: number }
): string {
  if (items.length === 0) {
    return (
      `<b>${escapeHtml(options.title)}</b>\n` +
      `${escapeHtml(options.subtitle)}\n` +
      '━━━━━━━━━━━━━━━━━━\n' +
      'Tidak ada transaksi yang cocok dengan filter saat ini.'
    );
  }

  const lines: string[] = [
    `<b>${escapeHtml(options.title)}</b>`,
    '',
    escapeHtml(options.subtitle),
    '━━━━━━━━━━━━━━━━━━',
  ];

  const entries = items.map((item, idx) => {
    const num = options.startIndex + idx;
    return (
      `${num}. <code>${escapeHtml(item.transactionId)}</code>\n` +
      `   ${escapeHtml(item.productName)}\n` +
      `   ${escapeHtml(formatRupiah(item.totalAmount))} · ${escapeHtml(formatStatusBadge(item.status, item.rawStatus))}`
    );
  });

  lines.push(entries.join('\n\n'));
  return lines.join('\n');
}

export function formatAdminStatsHtml(stats: AdminTransactionStatistics): string {
  const lines: string[] = [
    '📊 <b>STATISTIK TRANSAKSI PULSA SYNC</b>',
    '━━━━━━━━━━━━━━━━━━',
    `Total Transaksi: <b>${stats.totalTransactions.toLocaleString('id-ID')}</b>`,
    `✅ Sukses: <b>${stats.successCount.toLocaleString('id-ID')}</b>`,
    `⏳ Pending: <b>${stats.pendingCount.toLocaleString('id-ID')}</b>`,
    `❌ Gagal: <b>${stats.failedCount.toLocaleString('id-ID')}</b>`,
    `💰 Total Nominal: <b>${escapeHtml(formatRupiah(stats.totalAmount))}</b>`,
  ];

  if (stats.byStatus.length > 0) {
    lines.push('');
    lines.push('<b>Berdasarkan Status:</b>');
    for (const row of stats.byStatus.slice(0, 10)) {
      lines.push(
        `• ${escapeHtml(row.status)}: ${row.count.toLocaleString('id-ID')} (${escapeHtml(formatRupiah(row.totalAmount))})`
      );
    }
  }

  if (stats.byPeriod.length > 0) {
    lines.push('');
    lines.push('<b>Berdasarkan Periode:</b>');
    for (const p of stats.byPeriod.slice(0, 7)) {
      lines.push(
        `• ${escapeHtml(p.period)}: ${p.totalTransactions} trx (✅${p.successCount} / ❌${p.failedCount}) — ${escapeHtml(formatRupiah(p.totalAmount))}`
      );
    }
  }

  return lines.join('\n');
}

export function formatBotUsageStatsHtml(stats: BotUsageStatistics): string {
  const lines: string[] = [
    '📈 <b>STATISTIK PENGGUNAAN BOT NOTA</b>',
    '━━━━━━━━━━━━━━━━━━',
    `🧾 Total Permintaan Nota: <b>${stats.totalReceiptRequests.toLocaleString('id-ID')}</b>`,
    `🔎 Total Pencarian: <b>${stats.totalSearches.toLocaleString('id-ID')}</b>`,
    `🖼️ Total Gambar Nota: <b>${stats.totalImagesGenerated.toLocaleString('id-ID')}</b>`,
    `👥 Total Pengguna Unik: <b>${stats.totalUniqueUsers.toLocaleString('id-ID')}</b>`,
  ];

  if (stats.byPeriod.length > 0) {
    lines.push('');
    lines.push('<b>Aktivitas per Periode:</b>');
    for (const p of stats.byPeriod.slice(0, 7)) {
      lines.push(
        `• ${escapeHtml(p.period)}: ${p.totalEvents} aktivitas (${p.receiptLookups} nota, ${p.imageRenders} gambar, ${p.uniqueUsers} user)`
      );
    }
  }

  return lines.join('\n');
}
