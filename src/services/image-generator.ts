import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { ReceiptItem } from '../types/receipt.js';
import { escapeXml } from '../utils/escape-html.js';
import {
  formatPaymentMethod,
  formatRupiah,
  isPlnTokenValue,
} from '../utils/formatter.js';
import { formatTimestamp } from '../utils/timezone.js';

const SVG_WIDTH = 720;
const CARD_MARGIN = 20;
const PAD_X = 56;
const RIGHT_X = 664;
const CONTENT_WIDTH = RIGHT_X - PAD_X; // 608px

function resolveFontFiles(): string[] {
  const fontNames = [
    'LiberationSans-Regular.ttf',
    'LiberationSans-Bold.ttf',
    'JetBrainsMono-Regular.ttf',
    'JetBrainsMono-Bold.ttf',
  ];

  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidateDirs = [
    path.resolve(process.cwd(), 'src/assets/fonts'),
    path.resolve(currentDir, '../assets/fonts'),
  ];

  for (const dir of candidateDirs) {
    const resolved = fontNames.map((f) => path.join(dir, f)).filter((p) => existsSync(p));
    if (resolved.length > 0) {
      return resolved;
    }
  }

  return [];
}

function wrapTextLines(text: string, maxCharsPerLine: number): string[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const rawParagraphs = normalized.split('\n');
  const out: string[] = [];

  for (const para of rawParagraphs) {
    const trimmedRight = para.trimEnd();
    if (trimmedRight === '') {
      out.push('');
      continue;
    }

    if (trimmedRight.length <= maxCharsPerLine) {
      out.push(trimmedRight);
      continue;
    }

    const words = trimmedRight.split(/(\s+)/);
    let current = '';
    for (const token of words) {
      if (current.length + token.length <= maxCharsPerLine) {
        current += token;
      } else {
        if (current.trim().length > 0) {
          out.push(current.trimEnd());
          current = token.trimStart();
        }
        while (current.length > maxCharsPerLine) {
          out.push(current.slice(0, maxCharsPerLine));
          current = current.slice(maxCharsPerLine);
        }
      }
    }
    if (current.trim().length > 0) {
      out.push(current.trimEnd());
    }
  }

  return out.length > 0 ? out : ['-'];
}

function renderKeyValueRows(
  label: string,
  value: string,
  y: number,
  options: { mono?: boolean; boldValue?: boolean; maxValueChars?: number } = {}
): { svg: string; nextY: number } {
  const maxChars = options.maxValueChars ?? 34;
  const lines = wrapTextLines(value, maxChars);
  const fontFamily = options.mono ? 'JetBrains Mono' : 'Liberation Sans';
  const fontWeight = options.boldValue ? '700' : '400';

  const parts: string[] = [];
  parts.push(
    `<text x="${PAD_X}" y="${y}" font-family="Liberation Sans" font-size="16" font-weight="400" fill="#52525B">${escapeXml(label)}</text>`
  );

  let currentY = y;
  lines.forEach((line) => {
    parts.push(
      `<text x="${RIGHT_X}" y="${currentY}" text-anchor="end" font-family="${fontFamily}" font-size="16" font-weight="${fontWeight}" fill="#111111">${escapeXml(line)}</text>`
    );
    currentY += 24;
  });

  return {
    svg: parts.join('\n  '),
    nextY: currentY + 8,
  };
}

function getStatusBadgeText(receipt: ReceiptItem): string {
  if (receipt.status === 'SUCCESS') return 'SUCCESS';
  if (receipt.status === 'FAILED') {
    return receipt.rawStatus !== 'FAILED' ? `FAILED (${receipt.rawStatus})` : 'FAILED';
  }
  return receipt.rawStatus !== 'PENDING_PAYMENT'
    ? `PENDING (${receipt.rawStatus})`
    : 'PENDING';
}

export interface ReceiptImageOptions {
  watermark: string;
  timeZone: string;
}

export function buildReceiptSvg(receipt: ReceiptItem, options: ReceiptImageOptions): string {
  const watermark = (options.watermark || 'Pulsa Sync').trim();
  const bodyParts: string[] = [];
  let cursorY = 160;

  // Transaction Status Banner (minimalist monochrome box)
  const badgeText = getStatusBadgeText(receipt);
  const isSuccess = receipt.status === 'SUCCESS';
  const badgeBg = isSuccess ? '#111111' : '#FFFFFF';
  const badgeFg = isSuccess ? '#FFFFFF' : '#111111';

  bodyParts.push(
    `<text x="${PAD_X}" y="${cursorY}" font-family="Liberation Sans" font-size="13" font-weight="700" letter-spacing="1.2" fill="#52525B">INFORMASI TRANSAKSI</text>`
  );
  bodyParts.push(
    `<rect x="${RIGHT_X - 210}" y="${cursorY - 22}" width="210" height="30" rx="4" fill="${badgeBg}" stroke="#111111" stroke-width="1.5" />`
  );
  bodyParts.push(
    `<text x="${RIGHT_X - 105}" y="${cursorY - 2}" text-anchor="middle" font-family="JetBrains Mono" font-size="13" font-weight="700" fill="${badgeFg}">${escapeXml(badgeText)}</text>`
  );
  cursorY += 36;

  // Transaction details
  const detailRows: Array<{
    label: string;
    value: string;
    mono?: boolean;
    boldValue?: boolean;
    maxValueChars?: number;
  }> = [
    { label: 'ID Transaksi', value: receipt.transactionId, mono: true, boldValue: true, maxValueChars: 34 },
    { label: 'Produk', value: receipt.productName, boldValue: true, maxValueChars: 34 },
    { label: 'SKU', value: receipt.sku, mono: true, maxValueChars: 34 },
    { label: 'Nomor Tujuan', value: receipt.targetNumber, mono: true, boldValue: true, maxValueChars: 34 },
  ];

  for (const row of detailRows) {
    const rendered = renderKeyValueRows(row.label, row.value, cursorY, row);
    bodyParts.push(rendered.svg);
    cursorY = rendered.nextY;
  }

  // Divider
  cursorY += 4;
  bodyParts.push(
    `<line x1="${PAD_X}" y1="${cursorY}" x2="${RIGHT_X}" y2="${cursorY}" stroke="#D4D4D8" stroke-width="1" stroke-dasharray="4 4" />`
  );
  cursorY += 30;

  // Payment Section
  bodyParts.push(
    `<text x="${PAD_X}" y="${cursorY}" font-family="Liberation Sans" font-size="13" font-weight="700" letter-spacing="1.2" fill="#52525B">INFORMASI PEMBAYARAN</text>`
  );
  cursorY += 30;

  const payMethodRow = renderKeyValueRows(
    'Metode Pembayaran',
    formatPaymentMethod(receipt.paymentMethod),
    cursorY
  );
  bodyParts.push(payMethodRow.svg);
  cursorY = payMethodRow.nextY;

  if (receipt.couponCode) {
    const couponRow = renderKeyValueRows('Kode Kupon', receipt.couponCode, cursorY, { mono: true });
    bodyParts.push(couponRow.svg);
    cursorY = couponRow.nextY;
  }

  if (receipt.discountAmount > 0) {
    const discountRow = renderKeyValueRows(
      'Diskon',
      `-${formatRupiah(receipt.discountAmount)}`,
      cursorY,
      { mono: true }
    );
    bodyParts.push(discountRow.svg);
    cursorY = discountRow.nextY;
  }

  // Emphasized Total Row
  bodyParts.push(
    `<text x="${PAD_X}" y="${cursorY + 4}" font-family="Liberation Sans" font-size="17" font-weight="700" fill="#111111">Total Pembayaran</text>`
  );
  bodyParts.push(
    `<text x="${RIGHT_X}" y="${cursorY + 4}" text-anchor="end" font-family="JetBrains Mono" font-size="22" font-weight="700" fill="#111111">${escapeXml(formatRupiah(receipt.totalAmount))}</text>`
  );
  cursorY += 34;

  // SN / PLN Token Section (dynamic multi-line support without clipping)
  if (receipt.sn && receipt.sn.trim() !== '') {
    const rawSn = receipt.sn.trim();
    const isPln = isPlnTokenValue(rawSn);
    const sectionLabel = isPln ? 'TOKEN LISTRIK PLN' : 'SERIAL NUMBER (SN) / KETERANGAN';
    const displayValue = isPln
      ? (rawSn.replace(/[\s-]/g, '').match(/.{1,4}/g)?.join('-') ?? rawSn)
      : rawSn;

    bodyParts.push(
      `<line x1="${PAD_X}" y1="${cursorY}" x2="${RIGHT_X}" y2="${cursorY}" stroke="#D4D4D8" stroke-width="1" stroke-dasharray="4 4" />`
    );
    cursorY += 28;

    bodyParts.push(
      `<text x="${PAD_X}" y="${cursorY}" font-family="Liberation Sans" font-size="13" font-weight="700" letter-spacing="1.2" fill="#52525B">${escapeXml(sectionLabel)}</text>`
    );
    cursorY += 16;

    const snLines = isPln ? [displayValue] : wrapTextLines(displayValue, 48);
    const lineHeight = isPln ? 28 : 22;
    const boxPadY = 18;
    const boxHeight = Math.max(54, boxPadY * 2 + snLines.length * lineHeight - 6);

    bodyParts.push(
      `<rect x="${PAD_X}" y="${cursorY}" width="${CONTENT_WIDTH}" height="${boxHeight}" rx="6" fill="#FAFAFA" stroke="#18181B" stroke-width="1.2" />`
    );

    let lineY = cursorY + boxPadY + (isPln ? 20 : 15);
    for (const line of snLines) {
      if (isPln) {
        bodyParts.push(
          `<text x="${SVG_WIDTH / 2}" y="${lineY}" text-anchor="middle" font-family="JetBrains Mono" font-size="21" font-weight="700" letter-spacing="1.2" fill="#111111">${escapeXml(line)}</text>`
        );
      } else {
        bodyParts.push(
          `<text x="${PAD_X + 16}" y="${lineY}" font-family="JetBrains Mono" font-size="14" font-weight="700" fill="#111111">${escapeXml(line)}</text>`
        );
      }
      lineY += lineHeight;
    }

    cursorY += boxHeight + 24;
  } else {
    cursorY += 6;
    bodyParts.push(
      `<line x1="${PAD_X}" y1="${cursorY}" x2="${RIGHT_X}" y2="${cursorY}" stroke="#D4D4D8" stroke-width="1" stroke-dasharray="4 4" />`
    );
    cursorY += 28;
  }

  // Time Section
  bodyParts.push(
    `<text x="${PAD_X}" y="${cursorY}" font-family="Liberation Sans" font-size="13" font-weight="700" letter-spacing="1.2" fill="#52525B">WAKTU TRANSAKSI</text>`
  );
  cursorY += 30;

  const orderTimeRow = renderKeyValueRows(
    'Waktu Order',
    formatTimestamp(receipt.createdAt, options.timeZone),
    cursorY
  );
  bodyParts.push(orderTimeRow.svg);
  cursorY = orderTimeRow.nextY;

  if (receipt.completedAt) {
    const doneRow = renderKeyValueRows(
      'Waktu Selesai',
      formatTimestamp(receipt.completedAt, options.timeZone),
      cursorY
    );
    bodyParts.push(doneRow.svg);
    cursorY = doneRow.nextY;
  } else if (receipt.paidAt) {
    const paidRow = renderKeyValueRows(
      'Waktu Bayar',
      formatTimestamp(receipt.paidAt, options.timeZone),
      cursorY
    );
    bodyParts.push(paidRow.svg);
    cursorY = paidRow.nextY;
  }

  // Footer
  cursorY += 8;
  bodyParts.push(
    `<line x1="${PAD_X}" y1="${cursorY}" x2="${RIGHT_X}" y2="${cursorY}" stroke="#18181B" stroke-width="1.2" />`
  );
  cursorY += 32;

  bodyParts.push(
    `<text x="${SVG_WIDTH / 2}" y="${cursorY}" text-anchor="middle" font-family="Liberation Sans" font-size="14" font-weight="700" letter-spacing="0.8" fill="#111111">${escapeXml(watermark.toUpperCase())}</text>`
  );
  cursorY += 22;
  bodyParts.push(
    `<text x="${SVG_WIDTH / 2}" y="${cursorY}" text-anchor="middle" font-family="Liberation Sans" font-size="12" font-weight="400" fill="#52525B">Simpan nota ini sebagai bukti transaksi yang sah.</text>`
  );

  const totalHeight = cursorY + 52;
  const innerHeight = totalHeight - CARD_MARGIN * 2;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_WIDTH}" height="${totalHeight}" viewBox="0 0 ${SVG_WIDTH} ${totalHeight}">
  <defs>
    <pattern id="watermarkPattern" width="260" height="170" patternUnits="userSpaceOnUse" patternTransform="rotate(-26)">
      <text x="16" y="92" font-family="Liberation Sans" font-size="22" font-weight="700" letter-spacing="3" fill="#111111" fill-opacity="0.065">${escapeXml(watermark)}</text>
    </pattern>
  </defs>

  <rect x="0" y="0" width="${SVG_WIDTH}" height="${totalHeight}" fill="#FFFFFF" />
  <rect x="${CARD_MARGIN}" y="${CARD_MARGIN}" width="${SVG_WIDTH - CARD_MARGIN * 2}" height="${innerHeight}" rx="8" fill="#FFFFFF" stroke="#18181B" stroke-width="1.5" />
  <rect x="${CARD_MARGIN}" y="${CARD_MARGIN}" width="${SVG_WIDTH - CARD_MARGIN * 2}" height="${innerHeight}" rx="8" fill="url(#watermarkPattern)" />

  <g transform="translate(${PAD_X}, 56)">
    <rect x="0" y="0" width="44" height="44" rx="10" fill="#111111" />
    <rect x="1.5" y="1.5" width="41" height="41" rx="8.5" fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="1" />
    <g fill="#FFFFFF">
      <path d="M10.2 22.8 C9.8 14.5 15.2 9.4 22.2 9.4 L22.2 6.8 L28.2 11.2 L22.2 15.6 L22.2 13.1 C17.5 13.1 14.0 16.5 14.0 21.8 C14.0 23.6 14.7 25.0 15.9 26.0 C12.4 25.6 10.4 24.4 10.2 22.8 Z" />
      <path d="M11.6 26.2 C13.2 29.6 16.8 31.2 20.6 29.5 C23.4 28.2 24.8 25.6 26.8 23.4 L28.0 24.6 L28.5 20.0 L24.0 20.6 L25.2 21.8 C23.1 23.9 21.7 26.2 19.3 27.1 C16.6 28.1 13.8 27.6 11.6 26.2 Z" />
      <g transform="rotate(180 22 22)">
        <path d="M10.2 22.8 C9.8 14.5 15.2 9.4 22.2 9.4 L22.2 6.8 L28.2 11.2 L22.2 15.6 L22.2 13.1 C17.5 13.1 14.0 16.5 14.0 21.8 C14.0 23.6 14.7 25.0 15.9 26.0 C12.4 25.6 10.4 24.4 10.2 22.8 Z" />
        <path d="M11.6 26.2 C13.2 29.6 16.8 31.2 20.6 29.5 C23.4 28.2 24.8 25.6 26.8 23.4 L28.0 24.6 L28.5 20.0 L24.0 20.6 L25.2 21.8 C23.1 23.9 21.7 26.2 19.3 27.1 C16.6 28.1 13.8 27.6 11.6 26.2 Z" />
      </g>
    </g>
    <text x="58" y="19" font-family="Liberation Sans" font-size="20" font-weight="700" letter-spacing="1.5" fill="#111111">PULSA SYNC</text>
    <text x="58" y="39" font-family="Liberation Sans" font-size="13" font-weight="400" letter-spacing="0.8" fill="#52525B">BUKTI TRANSAKSI RESMI</text>
  </g>

  <text x="${RIGHT_X}" y="84" text-anchor="end" font-family="Liberation Sans" font-size="18" font-weight="700" letter-spacing="1.2" fill="#111111">NOTA TRANSAKSI</text>
  <line x1="${PAD_X}" y1="122" x2="${RIGHT_X}" y2="122" stroke="#18181B" stroke-width="1.5" />

  ${bodyParts.join('\n  ')}
</svg>`;
}

export function renderReceiptPng(receipt: ReceiptItem, options: ReceiptImageOptions): Buffer {
  const svg = buildReceiptSvg(receipt, options);
  const fontFiles = resolveFontFiles();

  const resvg = new Resvg(svg, {
    fitTo: {
      mode: 'width',
      value: 1080,
    },
    font: {
      fontFiles,
      loadSystemFonts: fontFiles.length === 0,
      defaultFontFamily: 'Liberation Sans',
    },
  });

  const rendered = resvg.render();
  return rendered.asPng();
}
