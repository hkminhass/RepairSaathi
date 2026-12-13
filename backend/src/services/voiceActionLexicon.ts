/**
 * Action synonym layer.
 * Rewrites only listed spellings and glued forms. It does not fuzzy-match
 * arbitrary words, so a transcription error cannot silently change the action.
 */

export type UpdateField = 'appointment' | 'estimate' | 'service' | 'status' | 'customer';

export type VoiceActionReading = {
  explicitCreate: boolean;
  /** A change verb that also names what to change (time, job, estimate, and so on). */
  updateVerb: boolean;
  /** A lone word such as "change" or "badal", with nothing to change. */
  bareUpdate: boolean;
  /** "kar do" / "kardo" without an update verb. */
  imperativeDo: boolean;
  targets: UpdateField[];
  /** Text after "ki jagah" / "instead of", when the service itself is being replaced. */
  serviceSwapTail?: string;
};

/** Longest phrases first so "badal kar do" is not read as only "badal". */
const UPDATE_PHRASES = [
  'make it earlier',
  'make it later',
  'thoda aage karo',
  'thoda peeche karo',
  'thoda peeche',
  'thoda aage',
  'pehle kar do',
  'pehle karo',
  'late kar do',
  'late karo',
  'badal ke do',
  'badal kar do',
  'badal dena',
  'badalna hai',
  'badlna hai',
  'change kar do',
  'change karo',
  'update kar do',
  'update karo',
  'vel pudhe kara',
  'vel pudhe karo',
  'pudhe kara',
  'pudhe karo',
  'mage kara',
  'mage karo',
  'maage kara',
  'badlun dya',
  'badlun de',
  'badal do',
  'badl do',
  'reschedule',
  'badalna',
  'badlna',
  'badala',
].sort((a, b) => b.length - a.length);

/** Single words. They count only together with a job, time, estimate, or appointment. */
const WEAK_UPDATE_WORDS = ['modify', 'adjust', 'update', 'change', 'shift', 'edit', 'move', 'set', 'increase', 'badlo', 'badla', 'badal', 'badl'];

const GLUED_SPELLINGS: Array<[RegExp, string]> = [
  [/\bbadldena\b/g, 'badal dena'],
  [/\bbadldo\b/g, 'badal do'],
  [/\bbadlna\b/g, 'badalna'],
  [/\bchangekardo\b/g, 'change kar do'],
  [/\bchangekaro\b/g, 'change karo'],
  [/\bupdatekardo\b/g, 'update kar do'],
  [/\bupdatekaro\b/g, 'update karo'],
  [/\bbadalkardo\b/g, 'badal kar do'],
  [/\bbadalkedo\b/g, 'badal ke do'],
];

export function isExplicitJobCreate(lower: string): boolean {
  if (/\b(?:bnao|banao)\b/i.test(lower)) return true;
  if (/\b(?:tayar|tayaar|tayyar)\b/i.test(lower) && /\b(?:job|kaam|task)\b/i.test(lower)) return true;
  if (/\badd\s+a\s+task\b/i.test(lower)) return true;
  if (/\b(?:add|create)\b/i.test(lower) && /\b(?:job|kaam|task|appointment|service)\b/i.test(lower)) return true;
  if (/\b(?:naya|new)\b/i.test(lower) && /\b(?:job|kaam|task|appointment)\b/i.test(lower)) return true;
  if (/\bbook\b/i.test(lower) && /\b(?:appointment|job|kaam)\b/i.test(lower)) return true;
  if (/\bschedule\b/i.test(lower) && /\b(?:new|naya|service|appointment|job|kaam)\b/i.test(lower)) return true;
  return false;
}

/** Normalize only known action spellings. Other words stay as spoken. */
export function prepareActionText(lower: string): string {
  let text = lower.toLowerCase().replace(/\s+/g, ' ').trim();
  for (const [pattern, replacement] of GLUED_SPELLINGS) {
    text = text.replace(pattern, replacement);
  }
  return text.replace(/\s+/g, ' ').trim();
}

function phrasePresent(text: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`, 'i').test(text);
}

function hasConcreteStatus(text: string): boolean {
  return /\b(?:complete|completed|ho gaya|ho gayi|done|khatam|cancel|cancelled|canceled|radd|in progress|kar raha|kar rahi|working)\b/i.test(
    text,
  );
}

/**
 * Minutes to move an existing appointment.
 * Earlier: "earlier", "pehle", "thoda aage", "mage".
 * Later: "later", "late", "peeche", "pudhe".
 * Day-level "ek din aage" is handled separately and is not an hour shift.
 */
export function appointmentShiftMinutes(text: string): number | null {
  const t = prepareActionText(text);
  if (/\b(?:ek|one|1)\s+ghanta\s+late\b|\b(?:one|1)\s+hour\s+later\b/i.test(t)) return 60;
  if (/\b(?:ek|one|1)\s+ghanta\s+(?:pehle|earlier)\b|\b(?:one|1)\s+hour\s+earlier\b/i.test(t)) return -60;
  if (/\bmake\b(?:\s+\S+){0,4}\s+later\b|\blate\s+kar(?:o| do)?\b|\bthoda\s+late\b/i.test(t)) return 60;
  if (/\bmake\b(?:\s+\S+){0,4}\s+earlier\b|\bpehle\s+kar(?:o| do)?\b|\bthoda\s+aage\b/i.test(t)) return -60;
  if (/\bthoda\s+peeche\b|\bpeeche\s+kar(?:o| do)?\b/i.test(t)) return 60;
  if (/\b(?:pudhe)\s+kar(?:a|o| do)?\b/i.test(t)) return 60;
  if (/\b(?:mage|maage)\s+kar(?:a|o| do)?\b/i.test(t)) return -60;
  return null;
}

/** "Morning shift" is a work shift, not "shift the appointment". */
export function isWorkShiftStatement(text: string): boolean {
  return (
    /\b(?:morning|evening|night|subah|shaam|sham|duty|office|work)\s+shift\b/i.test(text) ||
    /\bshift\s+(?:mein|me|mai|main|par|pe)\b/i.test(text)
  );
}

/** uska / that job, only meaningful when the caller already has one active job id. */
export function isJobPronounReference(text: string): boolean {
  return /\b(?:uska|uski|uske|iska|iski|iske|unki|unke|usi|his|her|that job|this job|wahi job|woh job|wo job)\b/i.test(
    text,
  );
}

/**
 * 1–11 o'clock with no subah/shaam/am/pm. "5 december ko" stays a date, not a clock.
 * Returns the hour to ask about, or null when the time of day is already clear.
 */
export function ambiguousClockHour(text: string): number | null {
  if (/\b(?:am|pm|a\.?\s*m|p\.?\s*m|subah|shaam|sham|dopahar|dupari|morning|evening|afternoon|sakali|sandhyakali|raat|night)\b/i.test(text)) {
    return null;
  }
  const m = text.match(/\b(\d{1,2})(?::(\d{2}))?\s*(?:baje|vajta|ko)\b/i);
  if (!m) return null;
  const hour = Number(m[1]);
  if (!Number.isFinite(hour) || hour < 1 || hour > 11) return null;
  if (new RegExp(`\\b${hour}\\s+ko\\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)`, 'i').test(text)) {
    return null;
  }
  return hour;
}

export function readVoiceAction(lower: string): VoiceActionReading {
  const text = prepareActionText(lower);
  const explicitCreate = isExplicitJobCreate(text);
  const looseDirection = /\bmake\b(?:\s+\S+){0,4}\s+(?:later|earlier)\b/i.test(text);
  const strongPhrase = UPDATE_PHRASES.some((phrase) => phrasePresent(text, phrase));
  const workShift = isWorkShiftStatement(text);
  const weakHit = WEAK_UPDATE_WORDS.some((word) => phrasePresent(text, word) && !(word === 'shift' && workShift));
  const imperativeDo = /\b(?:kar\s*do|kardo|kr\s*do|kara)\b/i.test(text);

  const targets: UpdateField[] = [];
  const appointmentCue =
    /\b(?:appointment|appt|time|timing|samay|vel|waqt|baje|ghanta|earlier|later)\b/i.test(text) ||
    appointmentShiftMinutes(text) !== null ||
    /\b(?:aage|peeche|pehle|pudhe|mage|maage)\b/i.test(text);
  if (appointmentCue) targets.push('appointment');

  if (/\b(?:estimate|estimated|cost|bill|kharch|andaje|anuman|anumaan|kimmat|rate|amount|paisa)\b/i.test(text)) {
    targets.push('estimate');
  }

  const swap =
    text.match(/\b(?:ki|ke)\s+jagah\s+(.+)$/i) ||
    text.match(/\binstead(?:\s+of)?\s+(.+)$/i) ||
    text.match(/\bke\s+badle\s+(.+)$/i) ||
    text.match(/\bservice\s+to\s+(.+)$/i) ||
    text.match(/\b(?:mein|me)\s+(.+?\b(?:repair|service|servicing))\b/i);
  let serviceSwapTail: string | undefined;
  if (swap?.[1]) {
    serviceSwapTail = swap[1].replace(/\b(?:kar\s*do|kardo|karo|please)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    targets.push('service');
  }

  const phoneCue = /\b(?:phone|mobile|whatsapp|number|contact)\b/i.test(text);
  const phoneImperative =
    imperativeDo || /\b(?:add\s*karo|jodo|save|replace|daal\s*do|lagao|store)\b/i.test(text);
  const hasObject =
    targets.length > 0 ||
    phoneCue ||
    /\b(?:job|kaam|appointment|time|timing|samay|vel|waqt|service)\b/i.test(text);
  const makeEstimate = /\bmake\b/i.test(text) && targets.includes('estimate');
  const updateVerb = !explicitCreate && (looseDirection || strongPhrase || (weakHit && hasObject) || makeEstimate);
  const bareUpdate = !explicitCreate && !updateVerb && weakHit && !workShift;

  if (hasConcreteStatus(text) || (updateVerb && /\bstatus\b/i.test(text))) {
    targets.push('status');
  }

  if (updateVerb && /\bservice\b/i.test(text) && !targets.includes('service')) {
    targets.push('service');
  }

  if (
    phoneCue &&
    (updateVerb || phoneImperative) &&
    !explicitCreate &&
    !/\b(?:customer name is|naam hai|naav)\b/i.test(text)
  ) {
    targets.push('customer');
  } else if (
    updateVerb &&
    /\b(?:address|pata)\b/i.test(text) &&
    !/\b(?:customer name is|naam hai|naav)\b/i.test(text)
  ) {
    targets.push('customer');
  }

  return { explicitCreate, updateVerb, bareUpdate, imperativeDo, targets, serviceSwapTail };
}

/**
 * Update when a change-verb or a "kar do" aimed at time, money, or a service swap is present.
 * Bare "Rahul ka AC repair kar do" is not an update: "kar do" plus a repair is a possible new job.
 * A concrete status ("complete kar do") is left to the status handler.
 */
export function isUpdateExistingAction(reading: VoiceActionReading): boolean {
  if (reading.explicitCreate) return false;
  const concreteStatusOnly =
    reading.targets.includes('status') &&
    !reading.targets.includes('appointment') &&
    !reading.targets.includes('estimate') &&
    !reading.serviceSwapTail &&
    !reading.targets.includes('customer');
  if (concreteStatusOnly) return false;

  if (reading.targets.includes('customer')) return true;
  if (reading.updateVerb && !reading.bareUpdate) return true;
  if (!reading.imperativeDo) return false;
  if (reading.targets.includes('appointment')) return true;
  if (reading.targets.includes('estimate')) return true;
  if (reading.serviceSwapTail) return true;
  return false;
}
