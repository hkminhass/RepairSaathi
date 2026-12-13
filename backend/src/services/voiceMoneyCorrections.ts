export type MoneySlotContext = {
  field: 'payment' | 'estimate' | 'any';
  priorValue?: number;
};

const CORRECTION_CUE =
  /\b(no|nahi|nahin|not|galat|wrong|actually|asal|matlab|meant|mean|said|bol[ae]?|boli|bola|change|badal|badlo|make\s+it|correct|instead|ruk|wait)\b/i;

export function isGeneralCorrectionPhrase(normalized: string): boolean {
  const lower = normalized.toLowerCase().trim();
  if (!lower) return false;
  if (isMoneyCorrectionPhrase(lower)) return true;
  if (
    /\b(change|badal|badlo|galat|wrong|update|instead)\b/i.test(lower) &&
    /\b(name|naam|service|kaam|phone|estimate|appointment|customer|cost|amount|time)\b/i.test(lower)
  ) {
    return true;
  }
  return false;
}

export function isMoneyCorrectionPhrase(normalized: string): boolean {
  const lower = normalized.toLowerCase().trim();
  if (!lower) return false;
  if (CORRECTION_CUE.test(lower)) return true;
  if (/\bnot\s+\d{1,7}\s*[,;]\s*\d{1,7}\b/i.test(lower)) return true;
  if (/\b\d{1,7}\s*(?:kar\s*do|kardo|kr\s*do)\b/i.test(lower)) return true;
  return false;
}

function acceptMoney(value: number): number | undefined {
  if (!Number.isFinite(value) || value < 0 || value > 10_000_000) return undefined;
  if (String(Math.trunc(value)).length >= 8) return undefined;
  return Math.trunc(value);
}

function allMoneyDigits(normalized: string): number[] {
  const withoutClocks = normalized.replace(/\b\d{1,2}(?::\d{2})?\s*(?:baje|vajta|am|pm)\b/gi, ' ');
  const vals: number[] = [];
  for (const m of withoutClocks.matchAll(/\b(\d{1,7})\b/g)) {
    const idx = m.index ?? 0;
    if (idx > 0 && withoutClocks[idx - 1] === ':') continue;
    const n = Number(m[1]);
    if (Number.isFinite(n)) vals.push(n);
  }
  return vals;
}

/**
 * Pull the intended money amount from correction-style speech.
 * Does not guess thousands for bare single digits unless correction cues are present.
 */
export function extractCorrectedMoneyAmount(
  normalized: string,
  ctx: MoneySlotContext,
): { amount?: number; clarify?: { low: number; high: number } } {
  const lower = normalized.toLowerCase().trim();
  if (!lower) return {};

  const fromTo = lower.match(/\b(\d{1,7})\s+se\s+(\d{1,7})\b/);
  if (fromTo) {
    const right = acceptMoney(Number(fromTo[2]));
    if (right != null) return { amount: right };
  }

  if (/\b(do|two)\s*(hazaar|hazar|thousand)\b/i.test(lower)) {
    const a = acceptMoney(2000);
    if (a != null) return { amount: a };
  }
  if (/\b(teen|three)\s*(hazaar|hazar|thousand)\b/i.test(lower)) {
    const a = acceptMoney(3000);
    if (a != null) return { amount: a };
  }
  if (/\bone\s+thousand\s+five\s+hundred\b/i.test(lower) || /\b(pandrah|15)\s*sau\b/i.test(lower)) {
    const a = acceptMoney(1500);
    if (a != null) return { amount: a };
  }

  const notPair = lower.match(/\bnot\s+(\d{1,7})\s*[,;]\s*(\d{1,7})\b/);
  if (notPair) {
    const right = acceptMoney(Number(notPair[2]));
    if (right != null) return { amount: right };
  }

  const makeIt = lower.match(/\b(?:make|change|set)\s+it\s+to\s+(?:₹|rs\.?|inr)?\s*(\d{1,7})\b/);
  if (makeIt) {
    const a = acceptMoney(Number(makeIt[1]));
    if (a != null) return { amount: a };
  }

  const labeled =
    lower.match(/\b(?:estimate|amount|cost|payment|rupaye|rupees|rs)\b[^0-9]{0,16}(\d{1,7})\b/) ||
    lower.match(/\b(\d{1,7})\s*(?:rupaye|rupees|rs|inr|₹)\b/);
  if (labeled) {
    const a = acceptMoney(Number(labeled[1]));
    if (a != null) {
      if (a <= 9 && /\b(estimate|amount|payment|cost|rupaye)\b/i.test(lower) && !isMoneyCorrectionPhrase(lower)) {
        return { clarify: { low: a, high: a * 1000 } };
      }
      return { amount: a };
    }
  }

  const kar = lower.match(/\b(\d{1,7})\s*(?:kar\s*do|kardo|kr\s*do)\b/);
  if (kar) {
    const a = acceptMoney(Number(kar[1]));
    if (a != null) return { amount: a };
  }

  if (isMoneyCorrectionPhrase(lower) || /\b(?:i\s+)?(?:said|meant|mean|bol[ae]?)\b/i.test(lower)) {
    const digits = allMoneyDigits(lower);
    if (digits.length > 0) {
      const picked = acceptMoney(digits[digits.length - 1]);
      if (picked != null) return { amount: picked };
    }
  }

  const digits = allMoneyDigits(lower);
  if (digits.length === 1) {
    const sole = acceptMoney(digits[0]);
    if (sole == null) return {};
    if (sole >= 100) return { amount: sole };
    if (ctx.priorValue != null && sole !== ctx.priorValue && sole < 100 && isMoneyCorrectionPhrase(lower)) {
      return { amount: sole };
    }
    if (ctx.priorValue != null && ctx.priorValue < 100 && sole >= 1000) {
      return { amount: sole };
    }
    if (sole <= 9 && /\b(estimate|amount|payment|cost|rupaye)\b/i.test(lower)) {
      return { clarify: { low: sole, high: sole * 1000 } };
    }
    return { amount: sole };
  }
  if (digits.length > 1 && (isMoneyCorrectionPhrase(lower) || ctx.field !== 'any')) {
    const picked = acceptMoney(digits[digits.length - 1]);
    if (picked != null) return { amount: picked };
  }

  return {};
}