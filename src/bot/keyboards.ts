import { InlineKeyboard } from 'grammy';
import { CursorPagination, ReceiptItem, ReceiptStatusGroup } from '../types/receipt.js';
import { safeCallbackData } from '../utils/validation.js';

export type AdminStatusFilterCode = 'A' | 'S' | 'P' | 'F';
export type AdminDateRangeCode = '0' | '1' | '7' | '30';

export function statusFilterToCode(status?: ReceiptStatusGroup): AdminStatusFilterCode {
  if (status === 'SUCCESS') return 'S';
  if (status === 'PENDING') return 'P';
  if (status === 'FAILED') return 'F';
  return 'A';
}

export function codeToStatusFilter(code: string): ReceiptStatusGroup | undefined {
  if (code === 'S') return 'SUCCESS';
  if (code === 'P') return 'PENDING';
  if (code === 'F') return 'FAILED';
  return undefined;
}

export type CustomerStatusFilterCode = 'A' | 'S' | 'P' | 'F';
export type CustomerDateRangeCode = '0' | '1' | '7' | '3';

export function buildCustomerMainMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('🧾 Cek Nota Transaksi', 'm:lookup')
    .row()
    .text('📜 Riwayat Transaksi', 'h:p:')
    .text('🔎 Filter & Cari Nota', 'h:filter')
    .row()
    .text('ℹ️ Bantuan', 'm:help');
}

export function buildCustomerFilterMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('✅ Sukses', 'h:f:S:0')
    .text('⏳ Pending', 'h:f:P:0')
    .text('❌ Gagal', 'h:f:F:0')
    .row()
    .text('Hari Ini', 'h:f:A:1')
    .text('7 Hari', 'h:f:A:7')
    .text('30 Hari', 'h:f:A:3')
    .row()
    .text('📅 Rentang Tanggal Custom', 'h:f:custom')
    .row()
    .text('🔎 Cari Produk / Tujuan / ID', 'h:s:kw')
    .row()
    .text('📜 Semua Riwayat', 'h:p:')
    .text('🏠 Menu Utama', 'm:home');
}

export function buildReceiptActionsKeyboard(
  transactionId: string,
  options: { isAdmin?: boolean } = {}
): InlineKeyboard {
  if (options.isAdmin) {
    return new InlineKeyboard()
      .text('🖼️ Buat Nota Gambar', safeCallbackData(`a:r:i:${transactionId}`, 'a:home'))
      .text('🔄 Refresh Status', safeCallbackData(`a:r:f:${transactionId}`, 'a:home'))
      .row()
      .text('📜 Semua Riwayat', 'a:hist')
      .text('🛡️ Panel Admin', 'a:home');
  }

  return new InlineKeyboard()
    .text('🖼️ Buat Nota Gambar', safeCallbackData(`r:i:${transactionId}`, 'm:home'))
    .text('🔄 Refresh Status', safeCallbackData(`r:f:${transactionId}`, 'm:home'))
    .row()
    .text('📜 Riwayat Saya', 'h:p:')
    .text('🏠 Menu Utama', 'm:home');
}

export function buildCustomerHistoryKeyboard(
  items: ReceiptItem[],
  pagination: CursorPagination,
  filterState: {
    statusCode?: CustomerStatusFilterCode;
    rangeCode?: CustomerDateRangeCode;
    hasCustomFilter?: boolean;
  } = {}
): InlineKeyboard {
  const kb = new InlineKeyboard();
  const statusCode: CustomerStatusFilterCode = filterState.statusCode ?? 'A';
  const rangeCode: CustomerDateRangeCode = filterState.rangeCode ?? '0';
  const isFiltered =
    statusCode !== 'A' || rangeCode !== '0' || Boolean(filterState.hasCustomFilter);

  for (const item of items) {
    const shortStatus = item.status === 'SUCCESS' ? '✅' : item.status === 'FAILED' ? '❌' : '⏳';
    kb.text(
      `${shortStatus} ${item.transactionId}`,
      safeCallbackData(`r:v:${item.transactionId}`, 'm:home')
    ).row();
  }

  // Filter status row (compact 4-button row)
  kb.text(statusCode === 'A' ? '• Semua' : 'Semua', `h:f:A:${rangeCode}`)
    .text(statusCode === 'S' ? '• ✅' : '✅ Sukses', `h:f:S:${rangeCode}`)
    .text(statusCode === 'P' ? '• ⏳' : '⏳ Pending', `h:f:P:${rangeCode}`)
    .text(statusCode === 'F' ? '• ❌' : '❌ Gagal', `h:f:F:${rangeCode}`)
    .row();

  // Filter date range row (compact 4-button row)
  kb.text(rangeCode === '0' && !filterState.hasCustomFilter ? '• Semua Tgl' : 'Semua Tgl', `h:f:${statusCode}:0`)
    .text(rangeCode === '1' ? '• Hari Ini' : 'Hari Ini', `h:f:${statusCode}:1`)
    .text(rangeCode === '7' ? '• 7 Hari' : '7 Hari', `h:f:${statusCode}:7`)
    .text('📅 Custom', 'h:f:custom')
    .row();

  // Search keyword & reset row
  kb.text('🔎 Cari Produk/Tujuan', 'h:s:kw');
  if (isFiltered) {
    kb.text('🔄 Reset Filter', 'h:p:');
  }
  kb.row();

  // Pagination row
  const hasPrev = Boolean(pagination.cursor) || Boolean(pagination.prevCursor);
  const nextPrefix = isFiltered ? `h:fn:${statusCode}:${rangeCode}:` : 'h:n:';
  const resetCb = isFiltered ? `h:f:${statusCode}:${rangeCode}` : 'h:p:';
  const nextCb =
    pagination.hasMore && pagination.nextCursor
      ? safeCallbackData(`${nextPrefix}${pagination.nextCursor}`, '')
      : '';
  const prevCb = pagination.prevCursor
    ? safeCallbackData(`${nextPrefix}${pagination.prevCursor}`, resetCb)
    : resetCb;

  if (hasPrev && nextCb) {
    kb.text('◀️ Sebelumnya', prevCb).text('Berikutnya ▶️', nextCb).row();
  } else if (hasPrev) {
    kb.text('◀️ Sebelumnya', prevCb).row();
  } else if (nextCb) {
    kb.text('Berikutnya ▶️', nextCb).row();
  }

  kb.text('🏠 Menu Utama', 'm:home');
  return kb;
}

export function buildAdminMainMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('📊 Statistik Transaksi', 'a:stats')
    .text('📈 Statistik Bot', 'a:botstats')
    .row()
    .text('🔎 Cari Transaksi', 'a:search')
    .row()
    .text('📜 Semua Riwayat Transaksi', 'a:hist')
    .row()
    .text('🏠 Menu Utama', 'm:home');
}

export function buildAdminSearchMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('🧾 Berdasarkan ID Transaksi', 'a:s:trx')
    .row()
    .text('👤 Berdasarkan ID User Pulsa Sync', 'a:s:uid')
    .row()
    .text('💬 Berdasarkan Telegram ID', 'a:s:tg')
    .row()
    .text('⬅️ Kembali ke Admin Panel', 'a:home');
}

export function buildAdminSearchResultsKeyboard(items: ReceiptItem[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const item of items.slice(0, 10)) {
    const shortStatus = item.status === 'SUCCESS' ? '✅' : item.status === 'FAILED' ? '❌' : '⏳';
    kb.text(
      `${shortStatus} ${item.transactionId}`,
      safeCallbackData(`a:r:v:${item.transactionId}`, 'a:home')
    ).row();
  }
  kb.text('🔎 Cari Lagi', 'a:search').text('🛡️ Panel Admin', 'a:home');
  return kb;
}

export function buildAdminHistoryKeyboard(
  items: ReceiptItem[],
  pagination: CursorPagination,
  statusCode: AdminStatusFilterCode,
  rangeCode: AdminDateRangeCode
): InlineKeyboard {
  const kb = new InlineKeyboard();

  for (const item of items) {
    const shortStatus = item.status === 'SUCCESS' ? '✅' : item.status === 'FAILED' ? '❌' : '⏳';
    kb.text(
      `${shortStatus} ${item.transactionId}`,
      safeCallbackData(`a:r:v:${item.transactionId}`, 'a:home')
    ).row();
  }

  // Filter status row
  kb.text(statusCode === 'A' ? '• Semua' : 'Semua', `a:hf:A:${rangeCode}`)
    .text(statusCode === 'S' ? '• ✅' : '✅ Sukses', `a:hf:S:${rangeCode}`)
    .text(statusCode === 'P' ? '• ⏳' : '⏳ Pending', `a:hf:P:${rangeCode}`)
    .text(statusCode === 'F' ? '• ❌' : '❌ Gagal', `a:hf:F:${rangeCode}`)
    .row();

  // Filter date range row
  kb.text(rangeCode === '0' ? '• Semua Tgl' : 'Semua Tgl', `a:hf:${statusCode}:0`)
    .text(rangeCode === '1' ? '• Hari Ini' : 'Hari Ini', `a:hf:${statusCode}:1`)
    .text(rangeCode === '7' ? '• 7 Hari' : '7 Hari', `a:hf:${statusCode}:7`)
    .text('📅 Custom', 'a:hf:custom')
    .row();

  // Pagination row
  const hasPrev = Boolean(pagination.cursor) || Boolean(pagination.prevCursor);
  const nextCb =
    pagination.hasMore && pagination.nextCursor
      ? safeCallbackData(`a:hn:${statusCode}:${rangeCode}:${pagination.nextCursor}`, '')
      : '';

  const resetCb = `a:hf:${statusCode}:${rangeCode}`;
  const prevCb = pagination.prevCursor
    ? safeCallbackData(`a:hn:${statusCode}:${rangeCode}:${pagination.prevCursor}`, resetCb)
    : resetCb;

  if (hasPrev && nextCb) {
    kb.text('◀️ Sebelumnya', prevCb).text('Berikutnya ▶️', nextCb).row();
  } else if (hasPrev) {
    kb.text('◀️ Sebelumnya', prevCb).row();
  } else if (nextCb) {
    kb.text('Berikutnya ▶️', nextCb).row();
  }

  kb.text('🔎 Cari User/TG', 'a:search').text('🛡️ Panel Admin', 'a:home');
  return kb;
}
