export function formatINR(amount: number | null | undefined): string {
  const num = Number(amount) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(num));
}

export function formatIndianDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatIndianDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/** Format stored IST ISO for `<input type="datetime-local">` in Asia/Kolkata */
export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = get('hour').padStart(2, '0');
  const minute = get('minute').padStart(2, '0');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${minute}`;
}

export function splitDatetimeLocal(val: string): { date: string; time: string } {
  if (!val || !val.includes('T')) return { date: '', time: '10:00' };
  const [date, timePart] = val.split('T');
  return { date, time: (timePart || '10:00').slice(0, 5) };
}

export function joinDatetimeLocal(date: string, time: string): string {
  if (!date || !time) return '';
  const [hh, mm] = time.split(':');
  return `${date}T${hh.padStart(2, '0')}:${(mm || '00').padStart(2, '0')}`;
}

/** Calendar date in IST offset by whole days from today (IST). */
export function getIstDatePlusDays(dayOffset: number): string {
  const [y, m, d] = getIstCalendarDateKey().split('-').map((x) => Number(x));
  const shifted = new Date(Date.UTC(y, m - 1, d + dayOffset));
  return getIstCalendarDateKey(shifted);
}

export function fromDatetimeLocalValue(val: string): string | null {
  if (!val) return null;
  const normalized = val.length === 16 ? val : val.slice(0, 16);
  return `${normalized}:00+05:30`;
}

/** YYYY-MM-DD in Asia/Kolkata (for “today’s jobs” filters). */
export function getIstCalendarDateKey(date: Date | string = new Date()): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function createIdempotencyKey(prefix = 'pay'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}