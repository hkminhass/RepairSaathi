/**
 * Natural-language appointment date/time resolution (Asia/Kolkata).
 * Used by voiceNlp.extractAppointment — keep deterministic and testable.
 */

const IST_TZ = 'Asia/Kolkata';

export type AppointmentIssue = 'missing_day' | 'missing_time' | 'past_time' | 'ambiguous_date';

export type VoiceClockParse = { hour: number | null; minute: number };

export type ResolvedAppointmentDate = {
  dateStr: string;
  idx: number;
  ambiguous?: boolean;
  isPast?: boolean;
};

let testNowOverride: string | null = null;

/** Fixed IST instant for regression tests (ISO with +05:30). */
export function setVoiceNlpTestNow(iso: string | null): void {
  testNowOverride = iso;
}

export function getVoiceNlpTestNow(): string | null {
  return testNowOverride;
}

function readEnvTestNow(): string | null {
  const raw = process.env.VOICE_NLP_TEST_NOW?.trim();
  return raw && /^\d{4}-\d{2}-\d{2}T/.test(raw) ? raw : null;
}

export function getIstReferenceInstant(): Date {
  const fixed = testNowOverride || readEnvTestNow();
  if (fixed) {
    const t = new Date(fixed);
    if (!Number.isNaN(t.getTime())) return t;
  }
  return new Date();
}

function istYmdFromDate(d: Date): string {
  return d.toLocaleDateString('en-CA', { timeZone: IST_TZ });
}

export function getIstTodayYmd(): string {
  return istYmdFromDate(getIstReferenceInstant());
}

export function getIstDateStrFromOffset(dayOffset: number): string {
  const base = getIstReferenceInstant();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(base);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);
  const noon = new Date(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T12:00:00+05:30`);
  noon.setUTCDate(noon.getUTCDate() + dayOffset);
  return istYmdFromDate(noon);
}

function istWeekdaySun0(d: Date): number {
  const wd = d.toLocaleDateString('en-US', { timeZone: IST_TZ, weekday: 'short' });
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[wd] ?? 0;
}

export function addDaysToIstYmd(ymd: string, days: number): string {
  const anchor = new Date(`${ymd}T12:00:00+05:30`);
  anchor.setUTCDate(anchor.getUTCDate() + days);
  return istYmdFromDate(anchor);
}

/** STT-tolerant normalisation — only for date/time parsing, not stored transcript. */
export function normalizeSpeechDateTimeTokens(text: string): string {
  return text
    .replace(/\bparson\b/gi, 'parso')
    .replace(/\bperso\b/gi, 'parso')
    .replace(/\bnarso\b/gi, 'parso')
    .replace(/\b(?:ajj|aajj)\b/gi, 'aaj')
    .replace(/\bkaal\b/gi, 'kal')
    .replace(/\bcal\b/gi, 'kal')
    .replace(/\bguruvar\b/gi, 'guruvar')
    .replace(/\bguruvaar\b/gi, 'guruvaar')
    .replace(/\bguruwar\b/gi, 'guruvar')
    .replace(/\bshukvar\b/gi, 'shukravar')
    .replace(/\bsomwar\b/gi, 'somvar')
    .replace(/\bduphar\b/gi, 'dopahar')
    .replace(/\bshaan\b/gi, 'shaam')
    .replace(/\bsandhyakali\b/gi, 'sandhyakali');
}

function addDaysToYmd(ymd: string, days: number): string {
  return addDaysToIstYmd(ymd, days);
}

function dayOffsetFromToday(dateStr: string): number {
  const today = getIstTodayYmd();
  const a = new Date(`${today}T12:00:00+05:30`).getTime();
  const b = new Date(`${dateStr}T12:00:00+05:30`).getTime();
  return Math.round((b - a) / 86_400_000);
}

const MONTH_NAME_PATTERN =
  'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|disember|disambar';

const MONTH_NAMES: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
  disember: 12,
  disambbar: 12,
  disambar: 12,
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  somvar: 1,
  somvaar: 1,
  monday: 1,
  mon: 1,
  mangalvar: 2,
  tuesday: 2,
  tue: 2,
  budhvar: 3,
  wednesday: 3,
  wed: 3,
  guruvar: 4,
  guruvaar: 4,
  thursday: 4,
  thu: 4,
  shukravar: 5,
  friday: 5,
  fri: 5,
  shanivar: 6,
  saturday: 6,
  sat: 6,
  ravivar: 0,
  itvaar: 0,
  somvaari: 1,
  mangalvaari: 2,
  budhvaari: 3,
  guruvaari: 4,
  shukravaari: 5,
  shanivaari: 6,
  ravivaari: 0,
};

function ordinalDay(n: number): number | null {
  if (n >= 1 && n <= 31) return n;
  return null;
}

function resolveYmd(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const probe = new Date(`${candidate}T12:00:00+05:30`);
  if (Number.isNaN(probe.getTime())) return null;
  if (istYmdFromDate(probe) !== candidate) return null;
  return candidate;
}

function nextFutureOccurrence(month: number, day: number, refYmd: string): string {
  const refYear = Number(refYmd.slice(0, 4));
  for (let y = refYear; y <= refYear + 1; y++) {
    const c = resolveYmd(y, month, day);
    if (c && c >= refYmd) return c;
  }
  return resolveYmd(refYear + 1, month, day)!;
}

const WEEKDAY_WORD =
  'sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat|somvar|somvaar|mangalvar|budhvar|guruvar|guruvaar|shukravar|shanivar|ravivar|itvaar|somvaari|guruvaari|shukravaari|ravivaari';

/** "Thursday nahi Friday" → keep Friday (after normalisation). */
export function applyWeekdayNegationCorrection(lower: string): string {
  const pat = new RegExp(
    `\\b(${WEEKDAY_WORD})\\b(?:\\s+\\S+){0,6}\\s*(?:nahi|na|nahin|nahi,)\\s*(?:\\s+\\S+){0,4}\\s*\\b(${WEEKDAY_WORD})\\b`,
    'gi',
  );
  return lower.replace(pat, '$2');
}

function lastDayOfMonthYmd(refYmd: string): string {
  const year = Number(refYmd.slice(0, 4));
  const month = Number(refYmd.slice(5, 7));
  for (let day = 31; day >= 28; day--) {
    const c = resolveYmd(year, month, day);
    if (c) return c;
  }
  return refYmd;
}

function firstDayOfNextMonthYmd(refYmd: string): string {
  const year = Number(refYmd.slice(0, 4));
  const month = Number(refYmd.slice(5, 7));
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  return resolveYmd(nextYear, nextMonth, 1)!;
}

function firstWeekdayOfMonth(year: number, month: number, targetDow: number): string | null {
  for (let day = 1; day <= 7; day++) {
    const c = resolveYmd(year, month, day);
    if (!c) continue;
    const dow = istWeekdaySun0(new Date(`${c}T12:00:00+05:30`));
    if (dow === targetDow) return c;
  }
  return null;
}

function thisWeekendAnchorYmd(): string {
  const today = getIstTodayYmd();
  const dow = istWeekdaySun0(getIstReferenceInstant());
  if (dow === 6 || dow === 0) return today;
  const daysToSat = (6 - dow + 7) % 7;
  return addDaysToYmd(today, daysToSat);
}

function nextWeekendAnchorYmd(): string {
  const anchor = thisWeekendAnchorYmd();
  return addDaysToIstYmd(anchor, dowOnYmd(anchor) === 0 ? 6 : 7);
}

function dowOnYmd(ymd: string): number {
  return istWeekdaySun0(new Date(`${ymd}T12:00:00+05:30`));
}

export function resolveAppointmentDates(lower: string): ResolvedAppointmentDate[] {
  const hits: ResolvedAppointmentDate[] = [];
  const today = getIstTodayYmd();

  const pushOffset = (idx: number, off: number, ambiguous?: boolean) => {
    const dateStr = getIstDateStrFromOffset(off);
    hits.push({ dateStr, idx, ambiguous, isPast: dateStr < today });
  };

  const offsetRules: Array<[RegExp, number | ((m: RegExpMatchArray) => number), boolean?]> = [
    [/\b(day after tomorrow|the day after tomorrow)\b/gi, 2],
    [/\b(parso|parson|perso|porya|parva|parwa)\b/gi, 2],
    [/\b(narsau|narso|narsō)\b/gi, 3, true],
    [/\b(kal|udya|udhya|tomorrow|agle din|next day)\b/gi, 1],
    [/\b(aaj|today)\b/gi, 0],
    [/\b(?:in|after)\s+(?:a\s+)?week\b/gi, 7],
    [/\b(?:next|agla|agle)\s+week\b/gi, 7],
    [/\b(?:pudhchya|pudhil|aglya)\s+(?:athavdyat|aathavdyat|hafte)\b/gi, 7],
    [/\b(?:do|two|2)\s+din\s+baad\b/gi, 2],
    [/\b(?:teen|three|3)\s+din\s+baad\b/gi, 3],
    [/\b(?:do|dve|2)\s+din(?:aan)?i\b/gi, 2],
    [/\b(?:teen|tis|3)\s+din(?:aan)?i\b/gi, 3],
    [/\b(?:in|after)\s+(?:two|2)\s+days?\b/gi, 2],
    [/\b(?:in|after)\s+(?:three|3)\s+days?\b/gi, 3],
  ];

  for (const [pattern, off, ambig] of offsetRules) {
    for (const m of lower.matchAll(pattern)) {
      const idx = m.index ?? 0;
      const token = (m[0] || '').toLowerCase();
      if (token === 'tomorrow' || token === 'kal') {
        const window = lower.slice(Math.max(0, idx - 16), idx + token.length);
        if (/\bday after tomorrow\b/.test(window)) continue;
      }
      const offset = typeof off === 'function' ? off(m) : off;
      pushOffset(idx, offset, ambig);
    }
  }

  if (/\b(?:this|is|ya)\s+weekend\b/i.test(lower)) {
    const dateStr = thisWeekendAnchorYmd();
    hits.push({ dateStr, idx: lower.indexOf('weekend'), isPast: dateStr < today });
  }
  if (/\b(?:next|agle|agla|pudhil)\s+weekend\b/i.test(lower)) {
    const dateStr = nextWeekendAnchorYmd();
    hits.push({ dateStr, idx: lower.indexOf('weekend'), isPast: dateStr < today });
  }
  const firstMon =
    /\bfirst\s+monday\s+of\s+next\s+month\b/i.test(lower) ||
    /\bpudhil\s+mahinyatila\s+pahila\s+somvar\b/i.test(lower);
  if (firstMon) {
    const year = Number(today.slice(0, 4));
    const month = Number(today.slice(5, 7));
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    const dateStr = firstWeekdayOfMonth(nextYear, nextMonth, 1);
    if (dateStr) hits.push({ dateStr, idx: lower.indexOf('monday'), isPast: false });
  } else if (/\b(?:next|agle|agla|pudhil)\s+month\b/i.test(lower) || /\b(?:agle|aglya)\s+mahine\b/i.test(lower)) {
    const dateStr = firstDayOfNextMonthYmd(today);
    hits.push({ dateStr, idx: Math.max(lower.indexOf('month'), lower.indexOf('mahine')), isPast: false });
  }
  if (/\b(?:end\s+of\s+(?:this\s+)?month|is\s+mahine\s+ke\s+end|mahinyachya\s+shevati)\b/i.test(lower)) {
    const dateStr = lastDayOfMonthYmd(today);
    hits.push({ dateStr, idx: lower.indexOf('month'), isPast: false });
  }

  const skipLooseWeekday =
    /\bfirst\s+(?:\w+\s+){0,2}of\s+next\s+month\b/i.test(lower) ||
    /\bpudhil\s+mahinyatila\s+pahila\s+somvar\b/i.test(lower);

  const weekdayCtx =
    /\b(?:(this|coming|is|on|ya|aane wale|ane wale|agla|agle|next|pudhchya|pudhil|yeti|yet)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat|somvar|somvaar|mangalvar|budhvar|guruvar|guruvaar|shukravar|shanivar|ravivar|itvaar|somvaari|guruvaari|shukravaari)\b/gi;
  if (!skipLooseWeekday) for (const m of lower.matchAll(weekdayCtx)) {
    const idx = m.index ?? 0;
    const modifier = (m[1] || '').toLowerCase();
    const word = (m[2] || '').toLowerCase();
    const dow = WEEKDAYS[word];
    if (dow === undefined) continue;
    const window = lower.slice(Math.max(0, idx - 28), idx);
    const isNext =
      modifier === 'next' ||
      modifier === 'agle' ||
      modifier === 'agla' ||
      modifier === 'pudhchya' ||
      modifier === 'pudhil' ||
      /\b(next|agle|agla|pudhchya|pudhil|aane wale|ane wale)\b/.test(window);
    const ref = getIstReferenceInstant();
    const todayDow = istWeekdaySun0(ref);
    let delta = (dow - todayDow + 7) % 7;
    if (isNext) delta += 7;
    const actual = addDaysToYmd(getIstTodayYmd(), delta);
    hits.push({ dateStr: actual, idx, isPast: actual < today });
  }

  for (const m of lower.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const idx = m.index ?? 0;
    const c = resolveYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (c) hits.push({ dateStr: c, idx, isPast: c < today });
  }

  for (const m of lower.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) {
    const idx = m.index ?? 0;
    const day = Number(m[1]);
    const month = Number(m[2]);
    const year = Number(m[3]);
    const c = resolveYmd(year, month, day);
    if (c) hits.push({ dateStr: c, idx, isPast: c < today });
  }

  const monthOfPat = new RegExp(
    `\\b(?:on\\s+(?:the\\s+)?)?(\\d{1,2})(?:st|nd|rd|th)?\\s+of\\s+(${MONTH_NAME_PATTERN})\\s*(\\d{4})?\\b`,
    'gi',
  );
  for (const m of lower.matchAll(monthOfPat)) {
    const idx = m.index ?? 0;
    const day = ordinalDay(Number(m[1]));
    const month = MONTH_NAMES[m[2].toLowerCase()];
    if (!day || !month) continue;
    if (m[3]) {
      const c = resolveYmd(Number(m[3]), month, day);
      if (c) hits.push({ dateStr: c, idx, isPast: c < today });
    } else {
      hits.push({ dateStr: nextFutureOccurrence(month, day, today), idx });
    }
  }

  const monthPat = new RegExp(
    `\\b(?:(\\d{1,2})(?:st|nd|rd|th)?)\\s+(${MONTH_NAME_PATTERN})\\s*(\\d{4})?\\b`,
    'gi',
  );
  for (const m of lower.matchAll(monthPat)) {
    const idx = m.index ?? 0;
    const day = ordinalDay(Number(m[1]));
    const month = MONTH_NAMES[m[2].toLowerCase()];
    if (!day || !month) continue;
    if (m[3]) {
      const c = resolveYmd(Number(m[3]), month, day);
      if (c) hits.push({ dateStr: c, idx, isPast: c < today });
    } else {
      const c = nextFutureOccurrence(month, day, today);
      hits.push({ dateStr: c, idx, isPast: c < today });
    }
  }

  const monthFirst = new RegExp(
    `\\b(${MONTH_NAME_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(\\d{4}))?\\b`,
    'gi',
  );
  for (const m of lower.matchAll(monthFirst)) {
    const idx = m.index ?? 0;
    const month = MONTH_NAMES[m[1].toLowerCase()];
    const day = ordinalDay(Number(m[2]));
    if (!day || !month) continue;
    if (m[3]) {
      const c = resolveYmd(Number(m[3]), month, day);
      if (c) hits.push({ dateStr: c, idx, isPast: c < today });
    } else {
      hits.push({ dateStr: nextFutureOccurrence(month, day, today), idx });
    }
  }

  const pehliMonth =
    /\b(?:pehli|pahli|pahili|pahila|first)\s+(january|february|march|april|may|june|july|august|september|october|november|december|disember|disambar|dec)\b/gi;
  for (const m of lower.matchAll(pehliMonth)) {
    const idx = m.index ?? 0;
    const month = MONTH_NAMES[m[1].toLowerCase()];
    if (month) hits.push({ dateStr: nextFutureOccurrence(month, 1, today), idx });
  }

  const dayKoMonth =
    /\b(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|disember|disambar)\s+ko\b/gi;
  for (const m of lower.matchAll(dayKoMonth)) {
    const idx = m.index ?? 0;
    const day = ordinalDay(Number(m[1]));
    const month = MONTH_NAMES[m[2].toLowerCase()];
    if (day && month) hits.push({ dateStr: nextFutureOccurrence(month, day, today), idx });
  }

  const tariqh =
    /\b(\d{1,2})\s+(january|february|march|april|may|june|july|august|september|october|november|december|disember|disambar)(?!\s*\d{4})\b/gi;
  for (const m of lower.matchAll(tariqh)) {
    const idx = m.index ?? 0;
    const day = ordinalDay(Number(m[1]));
    const month = MONTH_NAMES[m[2].toLowerCase()];
    if (day && month) hits.push({ dateStr: nextFutureOccurrence(month, day, today), idx });
  }

  return hits;
}

/** True when transcript contains an explicit calendar day (not only today/tomorrow). */
export function hasExplicitCalendarDate(lower: string): boolean {
  if (resolveAppointmentDates(lower).length > 0) return true;
  return new RegExp(
    `\\b(\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${MONTH_NAME_PATTERN})|(?:${MONTH_NAME_PATTERN})\\s+\\d{1,2}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{4})\\b`,
    'i',
  ).test(lower);
}

export function pickBestAppointmentDate(hits: ResolvedAppointmentDate[]): ResolvedAppointmentDate | null {
  if (hits.length === 0) return null;
  const ambiguous = hits.filter((h) => h.ambiguous);
  if (ambiguous.length > 0) {
    ambiguous.sort((a, b) => a.idx - b.idx);
    return ambiguous[ambiguous.length - 1];
  }
  const pastHits = hits.filter((h) => h.isPast);
  if (pastHits.length > 0) {
    pastHits.sort((a, b) => a.idx - b.idx);
    return pastHits[pastHits.length - 1];
  }
  hits.sort((a, b) => a.idx - b.idx);
  return hits[hits.length - 1];
}

function normalizeMeridiemInText(lower: string): string {
  return lower
    .replace(/\b(p)\.?\s*m\.?\b/gi, 'pm')
    .replace(/\b(a)\.?\s*m\.?\b/gi, 'am');
}

export function parseVoiceClock(lower: string): VoiceClockParse {
  let text = normalizeMeridiemInText(lower);

  if (/\bnoon\b/.test(text)) {
    return { hour: 12, minute: 0 };
  }
  if (/\bmidnight\b/.test(text)) {
    return { hour: 0, minute: 0 };
  }

  const saadhe = text.match(
    /\b(?:saadhe|saade|sadhe|साढ़े|साढे|sadhech|saadhech)\s+(\d{1,2})\b/i
  );
  if (saadhe) {
    text = `${text} ${saadhe[1]}:30 baje`;
  }

  const halfPast = text.match(/\bhalf\s+past\s+(\d{1,2})\b/i);
  if (halfPast) {
    text = `${text} ${halfPast[1]}:30`;
  }

  const timeRegex = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje|vajta)?\b/gi;
  const atRegex = /\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\b/gi;
  const inThePartRegex =
    /\b(\d{1,2})(?::(\d{2}))?\s+in\s+the\s+(morning|afternoon|evening|night)\b/gi;
  const bajeLead =
    /\b(subah|sakali|dopahar|dupari|shaam|sham|sandhyakali|raat|ratri|evening|morning|afternoon)\s+(\d{1,2})(?::(\d{2}))?\s*(?:baje|vajta|am|pm)?\b/gi;

  const calendarAfterDigit = new RegExp(
    `^\\s*(?:st|nd|rd|th)?\\s+(?:${MONTH_NAME_PATTERN})\\b`,
    'i',
  );
  const matches: Array<{ hour: number; minute: number; meridiem: string; idx: number }> = [];

  for (const m of text.matchAll(timeRegex)) {
    const idx = m.index ?? 0;
    const meridiem = (m[3] || '').toLowerCase();
    const hasMinutes = Boolean(m[2]);
    const windowBefore = text.slice(Math.max(0, idx - 22), idx);
    const windowAfter = text.slice(idx + m[0].length, idx + m[0].length + 22);
    const tail = text.slice(idx);
    if (calendarAfterDigit.test(tail.replace(/^\d{1,2}/, ''))) continue;
    if (/\bfor\s*$/i.test(windowBefore) && /^\d{1,2}\s+on\b/i.test(tail)) continue;
    const dayPartCue =
      /\b(dopahar|dupari|afternoon|subah|morning|sakali|shaam|sham|evening|raat|night|kal|aaj|parso|tomorrow|today|baje|vajta|december|january|november)\b/;
    if (!meridiem && !hasMinutes && !dayPartCue.test(windowBefore) && !dayPartCue.test(windowAfter)) {
      continue;
    }
    matches.push({
      hour: Number(m[1]),
      minute: m[2] ? Number(m[2]) : 0,
      meridiem,
      idx,
    });
  }
  for (const m of text.matchAll(atRegex)) {
    const idx = m.index ?? 0;
    const after = text.slice(idx + m[0].length, idx + m[0].length + 14);
    const merMatch = after.match(/^\s*(am|pm)\b/i);
    matches.push({
      hour: Number(m[1]),
      minute: m[2] ? Number(m[2]) : 0,
      meridiem: merMatch ? merMatch[1].toLowerCase() : '',
      idx,
    });
  }
  for (const m of text.matchAll(inThePartRegex)) {
    const part = (m[3] || '').toLowerCase();
    const meridiem = part === 'morning' ? 'am' : 'pm';
    matches.push({
      hour: Number(m[1]),
      minute: m[2] ? Number(m[2]) : 0,
      meridiem,
      idx: m.index ?? 0,
    });
  }
  for (const m of text.matchAll(bajeLead)) {
    const part = (m[1] || '').toLowerCase();
    let mer = '';
    if (/subah|sakali|morning/.test(part)) mer = 'am';
    else if (/dopahar|dupari|afternoon/.test(part)) mer = 'pm';
    else if (/shaam|sham|evening|sandhyakali|raat|ratri|night/.test(part)) mer = 'pm';
    matches.push({
      hour: Number(m[2]),
      minute: m[3] ? Number(m[3]) : 0,
      meridiem: mer || 'baje',
      idx: m.index ?? 0,
    });
  }

  if (matches.length === 0) {
    return { hour: null, minute: 0 };
  }
  matches.sort((a, b) => a.idx - b.idx);
  const explicitMeridiem = matches.filter((m) => m.meridiem === 'am' || m.meridiem === 'pm');
  const chosen = explicitMeridiem.length > 0 ? explicitMeridiem[explicitMeridiem.length - 1] : matches[matches.length - 1];
  let hour = chosen.hour;
  const minute = chosen.minute;
  const meridiem = chosen.meridiem;
  const isMorning = /\b(subah|morning|sakali)\b/.test(text);
  const isAfternoon = /\b(dopahar|afternoon|dupari)\b/.test(text);
  const isEvening = /\b(shaam|sham|evening|raat|night|ratri|sandhyakali)\b/.test(text);

  if (meridiem === 'pm' && hour < 12) hour += 12;
  else if (meridiem === 'am' && hour === 12) hour = 0;
  else if (meridiem === 'baje' || meridiem === 'vajta' || meridiem === '') {
    if (isMorning || (hour >= 4 && hour <= 11 && !isAfternoon && !isEvening)) {
      // keep morning hours
    } else if (isAfternoon && hour >= 1 && hour <= 5) {
      hour += 12;
    } else if (isEvening && hour >= 1 && hour <= 11) {
      hour += 12;
    } else if (!isMorning && !isAfternoon && !isEvening && hour >= 1 && hour <= 7) {
      hour += 12;
    }
  }
  if (hour < 0 || hour > 23) return { hour: null, minute: 0 };
  return { hour, minute };
}

export function formatVoiceAppointmentDisplay(
  dateStr: string,
  hour: number | null,
  minute: number
): string {
  const off = dayOffsetFromToday(dateStr);
  const dateObj = new Date(`${dateStr}T12:00:00+05:30`);
  const dayName = dateObj.toLocaleDateString('en-IN', {
    timeZone: IST_TZ,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const rel =
    off === 0
      ? 'Today'
      : off === 1
        ? 'Tomorrow'
        : off === 2
          ? 'Day after tomorrow'
          : off > 2
            ? `+${off} days`
            : dayName;
  if (hour === null) {
    return `${rel} (${dayName}), time not set`;
  }
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const timeLabel = `${displayHour}:${String(minute).padStart(2, '0')} ${ampm}`;
  return `${rel} (${dayName}), ${timeLabel}`;
}

function formatTimeOnly(hour: number, minute: number): string {
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour >= 12 ? 'PM' : 'AM';
  return `${displayHour}:${String(minute).padStart(2, '0')} ${ampm} (day not set)`;
}

function isPastIst(iso: string): boolean {
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && t < getIstReferenceInstant().getTime() - 60_000;
}

export function extractAppointmentFromText(normalized: string): {
  appointmentAt: string | null;
  appointmentDisplay: string | null;
  issue?: AppointmentIssue;
} {
  const lower = applyWeekdayNegationCorrection(normalizeSpeechDateTimeTokens(normalized.toLowerCase()));
  const dateHits = resolveAppointmentDates(lower);
  const bestDate = pickBestAppointmentDate(dateHits);
  const legacyOffset =
    /\b(parso|porya|day after tomorrow)\b/.test(lower)
      ? 2
      : /\b(kal|udya|tomorrow)\b/.test(lower)
        ? 1
        : /\b(aaj|today)\b/.test(lower)
          ? 0
          : null;

  let dateStr: string | null = bestDate?.dateStr ?? null;
  if (!dateStr && legacyOffset !== null) {
    dateStr = getIstDateStrFromOffset(legacyOffset);
  }

  const { hour, minute } = parseVoiceClock(lower);

  if (!dateStr && hour === null) {
    return { appointmentAt: null, appointmentDisplay: null };
  }

  if (bestDate?.ambiguous) {
    return { appointmentAt: null, appointmentDisplay: null, issue: 'ambiguous_date' };
  }

  if (dateStr && dateStr < getIstTodayYmd()) {
    return {
      appointmentAt: null,
      appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, hour, minute),
      issue: 'ambiguous_date',
    };
  }

  if (!dateStr && hour !== null) {
    const calendarRetry = pickBestAppointmentDate(resolveAppointmentDates(lower));
    if (calendarRetry?.dateStr) {
      dateStr = calendarRetry.dateStr;
    } else {
      return {
        appointmentAt: null,
        appointmentDisplay: formatTimeOnly(hour, minute),
        issue: 'missing_day',
      };
    }
  }

  if (dateStr && hour === null) {
    if (/\b(subah|morning|sakali)\b/.test(lower)) {
      const h = 10;
      const iso = `${dateStr}T${String(h).padStart(2, '0')}:00:00+05:30`;
      return {
        appointmentAt: iso,
        appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, h, 0),
      };
    }
    if (/\b(dopahar|dupari|afternoon)\b/.test(lower)) {
      const iso = `${dateStr}T14:00:00+05:30`;
      return {
        appointmentAt: iso,
        appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, 14, 0),
      };
    }
    if (/\b(shaam|sham|evening|raat|night|sandhyakali|ratri)\b/.test(lower)) {
      const iso = `${dateStr}T17:00:00+05:30`;
      return {
        appointmentAt: iso,
        appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, 17, 0),
      };
    }
    const iso = `${dateStr}T00:00:00+05:30`;
    return {
      appointmentAt: iso,
      appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, null, 0),
      issue: 'missing_time',
    };
  }

  if (!dateStr || hour === null) {
    return { appointmentAt: null, appointmentDisplay: null };
  }

  const effectiveHour = hour;
  const hh = String(effectiveHour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const iso = `${dateStr}T${hh}:${mm}:00+05:30`;

  if (dateStr === getIstTodayYmd() && isPastIst(iso)) {
    return {
      appointmentAt: iso,
      appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, effectiveHour, minute),
      issue: 'past_time',
    };
  }

  return {
    appointmentAt: iso,
    appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, effectiveHour, minute),
  };
}