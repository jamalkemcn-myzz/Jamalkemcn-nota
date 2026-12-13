const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function resolveTzLabel(timeZone: string): string {
  if (timeZone === 'Asia/Jakarta') return 'WIB';
  if (timeZone === 'Asia/Makassar') return 'WITA';
  if (timeZone === 'Asia/Jayapura') return 'WIT';
  return timeZone;
}

export function formatTimestamp(
  isoString: string | null | undefined,
  timeZone = 'Asia/Jakarta'
): string {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    const map = new Map(parts.map((p) => [p.type, p.value]));
    const day = Number.parseInt(map.get('day') ?? '1', 10);
    const monthIndex = Number.parseInt(map.get('month') ?? '1', 10) - 1;
    const year = map.get('year') ?? '';
    const hour = map.get('hour') ?? '00';
    const minute = map.get('minute') ?? '00';
    const monthName = MONTHS_ID[monthIndex] ?? '';

    return `${day} ${monthName} ${year}, ${hour}:${minute} ${resolveTzLabel(timeZone)}`;
  } catch {
    return isoString;
  }
}

export function getDateInTimezone(date: Date, timeZone = 'Asia/Jakarta'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  return `${map.get('year')}-${map.get('month')}-${map.get('day')}`;
}

export function getRelativeDateRange(
  daysBack: number,
  timeZone = 'Asia/Jakarta',
  now = new Date()
): { dateFrom: string; dateTo: string } {
  const dateTo = getDateInTimezone(now, timeZone);
  const start = new Date(now.getTime() - daysBack * 24 * 60 * 60 * 1000);
  const dateFrom = getDateInTimezone(start, timeZone);
  return { dateFrom, dateTo };
}
