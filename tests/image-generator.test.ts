import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReceiptSvg, renderReceiptPng } from '../src/services/image-generator.js';
import { ReceiptItem } from '../src/types/receipt.js';

const baseReceipt: ReceiptItem = {
  transactionId: 'TRX-20261213-ABCD1234',
  status: 'SUCCESS',
  rawStatus: 'SUCCESS',
  productName: 'Telkomsel 10.000',
  sku: 'TSEL10',
  targetNumber: '081234567890',
  paymentMethod: 'QRIS',
  totalAmount: 11500,
  discountAmount: 0,
  couponCode: null,
  sn: '001234567890',
  createdAt: '2026-12-13T04:10:00.000Z',
  completedAt: '2026-12-13T04:10:15.000Z',
};

function extractSvgHeight(svg: string): number {
  const match = svg.match(/height="(\d+)"/);
  assert.ok(match, 'SVG height attribute must be present');
  return Number.parseInt(match[1], 10);
}

test('renderReceiptPng generates valid PNG with Pulsa Sync watermark', () => {
  const svg = buildReceiptSvg(baseReceipt, {
    watermark: 'Pulsa Sync',
    timeZone: 'Asia/Jakarta',
  });

  assert.ok(svg.includes('Pulsa Sync'));
  assert.ok(svg.includes('PULSA SYNC'));
  assert.ok(svg.includes('TRX-20261213-ABCD1234'));
  assert.ok(svg.includes('001234567890'));

  const png = renderReceiptPng(baseReceipt, {
    watermark: 'Pulsa Sync',
    timeZone: 'Asia/Jakarta',
  });

  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok(png.length > 5000);
});

test('Receipt SVG dynamically expands height for long multiline SN and 20-digit PLN token', () => {
  const plnReceipt: ReceiptItem = {
    ...baseReceipt,
    productName: 'Token PLN Prabayar 100.000',
    sku: 'PLN100',
    targetNumber: '14123456789',
    totalAmount: 101500,
    discountAmount: 1000,
    couponCode: 'PLNHEMAT',
    sn: '12345678901234567890',
  };

  const plnSvg = buildReceiptSvg(plnReceipt, {
    watermark: 'Pulsa Sync',
    timeZone: 'Asia/Jakarta',
  });
  assert.ok(plnSvg.includes('1234-5678-9012-3456-7890'));
  assert.ok(plnSvg.includes('PLNHEMAT'));

  const multilineReceipt: ReceiptItem = {
    ...baseReceipt,
    productName: 'Paket Internet & Voucher Panjang Multi Line',
    sn: [
      '-Nama : BUDI SANTOSO',
      '-IdPel : 538712345678',
      '-Tarif/Daya : R1M/900VA',
      '-Stand Meter : 00012450-00012680',
      '-Ref : REF99887766554433221100AABBCCDDEEFF',
      '-Info : Simpan struk ini sebagai bukti resmi pembayaran tagihan Anda.',
    ].join('\n'),
  };

  const shortHeight = extractSvgHeight(
    buildReceiptSvg(baseReceipt, { watermark: 'Pulsa Sync', timeZone: 'Asia/Jakarta' })
  );
  const longSvg = buildReceiptSvg(multilineReceipt, {
    watermark: 'Pulsa Sync',
    timeZone: 'Asia/Jakarta',
  });
  const longHeight = extractSvgHeight(longSvg);

  assert.ok(longHeight > shortHeight + 100, 'Long multiline SN must expand SVG height');
  assert.ok(longSvg.includes('-Stand Meter : 00012450-00012680'));
  assert.ok(longSvg.includes('REF99887766554433221100AABBCCDDEEFF'));

  const longPng = renderReceiptPng(multilineReceipt, {
    watermark: 'Pulsa Sync',
    timeZone: 'Asia/Jakarta',
  });
  assert.equal(longPng.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});
