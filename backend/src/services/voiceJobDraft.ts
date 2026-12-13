import { randomBytes } from 'node:crypto';
import { findCustomersByNameForVoice, formatInr, getSettings } from './businessService.js';
import type { JobStatus, ParsedVoiceCommand, ResponseLanguage } from '../types.js';
import type { CustomerNameExtraction } from './voiceNlp.js';
import { sliceBeforeNextFieldCue } from './voiceNlp.js';
import { normalizeSpeechDateTimeTokens } from './voiceDateTime.js';
import { isVoiceActionCancelUtterance } from './voiceActionCancel.js';
import { isJobReviewApprovalPhrase } from './voiceReviewConfirm.js';
import { extractCorrectedMoneyAmount } from './voiceMoneyCorrections.js';

export type JobVoiceDraftExtracted = ParsedVoiceCommand['extracted'];

export interface JobVoiceDraft {
  draftId: string;
  intent: 'CREATE_JOB';
  transcripts: string[];
  sourceTranscript: string;
  extracted: JobVoiceDraftExtracted;
  missingFields: string[];
  /** User chose not to provide an estimate for this draft. */
  estimateSkipped?: boolean;
  updatedAt: string;
}

export type JobDraftNlpExtractors = {
  normalizeMultilingualText: (input: string) => string;
  applyCorrections: (text: string) => string;
  extractCustomerName: (normalized: string) => CustomerNameExtraction;
  extractService: (normalized: string) => string | undefined;
  extractAppointment: (normalized: string) => {
    appointmentAt: string | null;
    appointmentDisplay: string | null;
    issue?: string;
  };
  extractAmounts: (normalized: string) => { estimatedCost?: number };
  titleCase: (str: string) => string;
  isPlausiblePersonToken: (token: string) => boolean;
};

function newDraftId(): string {
  return `draft_${randomBytes(8).toString('hex')}`;
}

function localizeReply(
  lang: ResponseLanguage,
  messages: { hinglish: string; hi: string; mr: string; en: string }
): string {
  return messages[lang] || messages.hinglish;
}

export function isDraftCancelUtterance(normalized: string): boolean {
  return isVoiceActionCancelUtterance(normalized);
}

export function isLikelyNameOnlyReply(
  normalized: string,
  missingFields: string[],
  nlp: JobDraftNlpExtractors
): boolean {
  if (!missingFields.includes('customerName')) return false;
  const tokens = normalized.trim().split(/\s+/).filter(Boolean);
  if (tokens.length > 4) return false;

  const nameFromNlp = nlp.extractCustomerName(normalized);
  if (nameFromNlp.name && !nameFromNlp.ambiguous) return true;

  return tokens.length <= 2 && tokens.every((t) => nlp.isPlausiblePersonToken(t));
}

export function parseDraftFieldCorrections(
  normalized: string,
  current: JobVoiceDraftExtracted,
  nlp: JobDraftNlpExtractors,
  draft?: JobVoiceDraft
): Partial<JobVoiceDraftExtracted> | null {
  const lower = normalized.toLowerCase();
  const patch: Partial<JobVoiceDraftExtracted> = {};
  let touched = false;

  const costKar = lower.match(/\b(\d{2,7})\s*(?:kar\s*do|kardo|kr\s*do|set\s*kar(?:\s*do)?)\b/);
  const costPlain = lower.match(/^(?:₹|rs\.?|inr)?\s*(\d{2,7})\s*(?:rupaye|rupees|rs)?\s*$/i);
  const amounts = nlp.extractAmounts(normalized);
  const corrected = extractCorrectedMoneyAmount(normalized, {
    field: 'estimate',
    priorValue: current.estimatedCost,
  });
  if (corrected.amount != null && (hasCorrectionCue(lower) || costKar || costPlain || amounts.estimatedCost)) {
    patch.estimatedCost = corrected.amount;
    touched = true;
  } else if (costKar) {
    patch.estimatedCost = Number(costKar[1]);
    touched = true;
  } else if (costPlain) {
    patch.estimatedCost = Number(costPlain[1]);
    touched = true;
  } else if (amounts.estimatedCost && /\b(estimate|cost|rate|amount|rupaye)\b/i.test(lower)) {
    patch.estimatedCost = amounts.estimatedCost;
    touched = true;
  } else if (amounts.estimatedCost && tokensCount(lower) <= 4) {
    patch.estimatedCost = amounts.estimatedCost;
    touched = true;
  }

  if (
    /\bki\s+jagah\b/i.test(lower) ||
    /\b(instead|badal|badlo|change\s+to)\b/i.test(lower) ||
    (/\b(service|kaam)\b/i.test(lower) && /\b(change|badal|hai|hain|galat|nahi|no)\b/i.test(lower))
  ) {
    const svc = nlp.extractService(normalized);
    if (svc) {
      patch.service = svc;
      touched = true;
    }
  }

  const changeNameTo = normalized.match(/\bchange\s+(?:the\s+)?(?:(?:customer|client)\s+)?name\s+to\s+(.+)/i);
  if (changeNameTo) {
    const raw = sliceBeforeNextFieldCue(changeNameTo[1]);
    if (raw) {
      const ext = nlp.extractCustomerName(`name is ${raw}`);
      patch.customerName = ext.name && !ext.ambiguous ? ext.name : nlp.titleCase(raw);
      touched = true;
    }
  }

  const nameIs = normalized.match(/\b(?:the\s+)?(?:customer\s+)?name\s+is\s+(.+)/i);
  if (nameIs) {
    const raw = sliceBeforeNextFieldCue(nameIs[1]);
    if (raw) {
      const ext = nlp.extractCustomerName(`name is ${raw}`);
      patch.customerName = ext.name && !ext.ambiguous ? ext.name : nlp.titleCase(raw);
      touched = true;
    }
  }

  if (/\b(naam|name|customer)\b/i.test(lower)) {
    const naamHai = normalized.match(/\b(?:customer\s+)?(?:ka\s+)?naam\s+(.+?)\s+hai\b/i);
    if (naamHai) {
      const raw = sliceBeforeNextFieldCue(naamHai[1]);
      const ext = nlp.extractCustomerName(`naam ${raw} hai`);
      patch.customerName = ext.name && !ext.ambiguous ? ext.name : nlp.titleCase(raw);
      touched = true;
    } else if (/\b(galat|wrong|nahi|no|change|badal)\b/i.test(lower)) {
      const ext = nlp.extractCustomerName(normalized);
      if (ext.name && !ext.ambiguous) {
        patch.customerName = ext.name;
        touched = true;
      }
    }
  }

  const phoneDigits = normalized.replace(/\D/g, '');
  if (/\b(phone|mobile|number|no\.)\b/i.test(lower) && phoneDigits.length >= 10) {
    patch.phone = phoneDigits.slice(-10);
    touched = true;
  }

  const timeKar =
    /\b(\d{1,2})(?::(\d{2}))?\s*(?:baje|am|pm)?\s*(?:kar\s*do|kardo|kr\s*do)\b/i.test(lower) ||
    /\b(subah|dopahar|shaam|kal|kaal|cal|aaj|parso)\b/i.test(lower);
  const hasAppointmentCue =
    /\b(appointment|appt|baje|am|pm|subah|dopahar|shaam|kal|kaal|cal|aaj|ajj|today|tomorrow|parso|time|samay|waqt|vel)\b/i.test(
      lower,
    );
  if (timeKar || hasAppointmentCue || needsAppointmentDetails(current)) {
    const dayCue = draft ? draftTranscriptDayCue(draft) : '';
    const appt = nlp.extractAppointment(`${dayCue} ${normalized}`.trim());
    if (appt.appointmentAt) {
      patch.appointmentAt = appt.appointmentAt;
      patch.appointmentDisplay = appt.appointmentDisplay;
      touched = true;
    }
  }

  return touched ? patch : null;
}

function tokensCount(lower: string): number {
  return lower.trim().split(/\s+/).filter(Boolean).length;
}

function hasCorrectionCue(normalized: string): boolean {
  return /\b(no|nahi|nahin|galat|wrong|change|badal|badlo|update|actually|matlab|not|nahi|instead)\b/i.test(
    normalized,
  );
}

export function isJobReviewConfirmUtterance(normalized: string): boolean {
  if (!normalized.trim()) return false;
  if (hasCorrectionCue(normalized.toLowerCase()) && /\b(name|naam|service|kaam|phone|estimate|appointment|customer)\b/i.test(normalized)) {
    return false;
  }
  return isJobReviewApprovalPhrase(normalized);
}

function isBareNegativeReview(normalized: string): boolean {
  return /^(no|nahi|nahin|na|nope|galat|wrong)\.?$/i.test(normalized.trim());
}

function isVagueCorrectionRequest(normalized: string): boolean {
  const lower = normalized.toLowerCase();
  return (
    /\b(change that|change it|update that|badlo|badal do|galat hai)\b/i.test(lower) &&
    !/\b(naam|name|service|kaam|phone|estimate|appointment|customer)\b/i.test(lower)
  );
}

function reviewClarificationQuestion(lang: ResponseLanguage): string {
  return localizeReply(lang, {
    hinglish: 'Kaunsi detail badalni hai — customer name, service, phone, appointment, ya estimate?',
    hi: 'कौन सी जानकारी बदलनी है — ग्राहक का नाम, सर्विस, फोन, अपॉइंटमेंट, या अनुमानित कीमत?',
    mr: 'कोणती माहिती बदलायची — ग्राहकाचे नाव, सेवा, फोन, भेटीची वेळ, किंवा अंदाज?',
    en: 'Which detail should I change — customer name, service, phone, appointment, or estimate?',
  });
}

function correctionFollowUpReply(lang: ResponseLanguage, notes: string[]): string {
  const summary = notes.join('; ');
  return localizeReply(lang, {
    hinglish: `${summary} Kya aur kuch badalna hai, ya main save kar doon?`,
    hi: `${summary} क्या और कुछ बदलना है, या मैं सेव कर दूं?`,
    mr: `${summary} आणखी काहीतरी बदलायचे आहे का, की मी सेव्ह करू?`,
    en: `${summary} Anything else to change, or should I save the job?`,
  });
}

function describePatch(
  lang: ResponseLanguage,
  before: JobVoiceDraftExtracted,
  patch: Partial<JobVoiceDraftExtracted>,
): string[] {
  const notes: string[] = [];
  if (patch.customerName && patch.customerName !== before.customerName) {
    notes.push(
      localizeReply(lang, {
        hinglish: `Customer name ab ${patch.customerName}`,
        hi: `ग्राहक का नाम अब ${patch.customerName}`,
        mr: `ग्राहकाचे नाव आता ${patch.customerName}`,
        en: `Customer name is now ${patch.customerName}`,
      }),
    );
  }
  if (patch.service && patch.service !== before.service) {
    notes.push(
      localizeReply(lang, {
        hinglish: `Service ab ${patch.service}`,
        hi: `सर्विस अब ${patch.service}`,
        mr: `सेवा आता ${patch.service}`,
        en: `Service is now ${patch.service}`,
      }),
    );
  }
  if (patch.phone && patch.phone !== before.phone) {
    notes.push(
      localizeReply(lang, {
        hinglish: `Phone number update ho gaya`,
        hi: `फोन नंबर अपडेट हो गया`,
        mr: `फोन नंबर अपडेट झाला`,
        en: `Phone number updated`,
      }),
    );
  }
  if (patch.estimatedCost !== undefined && patch.estimatedCost !== before.estimatedCost) {
    notes.push(
      localizeReply(lang, {
        hinglish: `Estimate ab ${formatInr(patch.estimatedCost)}`,
        hi: `अनुमानित कीमत अब ${formatInr(patch.estimatedCost)}`,
        mr: `अंदाज आता ${formatInr(patch.estimatedCost)}`,
        en: `Estimate is now ${formatInr(patch.estimatedCost)}`,
      }),
    );
  }
  if (patch.appointmentAt && patch.appointmentAt !== before.appointmentAt) {
    notes.push(
      localizeReply(lang, {
        hinglish: `Appointment update ho gayi`,
        hi: `अपॉइंटमेंट अपडेट हो गई`,
        mr: `भेटीची वेळ अपडेट झाली`,
        en: `Appointment updated`,
      }),
    );
  }
  return notes;
}

function mergeReviewSegments(
  normalized: string,
  extracted: JobVoiceDraftExtracted,
  nlp: JobDraftNlpExtractors,
  draft: JobVoiceDraft,
): Partial<JobVoiceDraftExtracted> | null {
  const segments = normalized
    .split(/\s+(?:and|aur)\s+|[,;]\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length <= 1) {
    const labeled = hydrateFieldsFromClarificationReply(normalized, extracted, [], nlp, draft);
    const corrections = parseDraftFieldCorrections(normalized, extracted, nlp, draft);
    if (!labeled && !corrections) return null;
    return { ...extracted, ...labeled, ...corrections };
  }
  let merged: Partial<JobVoiceDraftExtracted> = { ...extracted };
  let any = false;
  for (const segment of segments) {
    const piece = parseDraftFieldCorrections(segment, merged, nlp, draft);
    if (piece) {
      merged = { ...merged, ...piece };
      any = true;
    }
  }
  return any ? merged : null;
}

function draftTranscriptDayCue(draft: { transcripts: string[] }): string {
  const blob = normalizeSpeechDateTimeTokens(draft.transcripts.join(' ').toLowerCase());
  if (/\bparso\b/.test(blob)) return 'parso';
  if (/\b(kal|tomorrow|udya)\b/.test(blob)) return 'kal';
  if (/\b(aaj|today)\b/.test(blob)) return 'aaj';
  return '';
}

function hasJobEstimate(extracted: JobVoiceDraftExtracted): boolean {
  return typeof extracted.estimatedCost === 'number' && extracted.estimatedCost > 0;
}

function needsAppointmentDetails(extracted: JobVoiceDraftExtracted): boolean {
  if (!extracted.appointmentAt) return true;
  // Date picked but clock time still missing (IST midnight anchor).
  if (/T00:00:00\+05:30$/.test(extracted.appointmentAt)) return true;
  return false;
}

function hydrateEstimateFromTranscript(
  extracted: JobVoiceDraftExtracted,
  composite: string,
  nlp: JobDraftNlpExtractors,
): JobVoiceDraftExtracted {
  if (hasJobEstimate(extracted)) return extracted;
  const normalized = nlp.applyCorrections(nlp.normalizeMultilingualText(composite));
  const amounts = nlp.extractAmounts(normalized);
  if (amounts.estimatedCost && amounts.estimatedCost > 0) {
    return { ...extracted, estimatedCost: amounts.estimatedCost };
  }
  if (
    amounts.anyAmount &&
    amounts.anyAmount > 0 &&
    /\b(repair|job|kaam|service|estimate|cost|rupaye|rupees|rs)\b/i.test(normalized)
  ) {
    return { ...extracted, estimatedCost: amounts.anyAmount };
  }
  return extracted;
}

function hydrateAppointmentFromTranscript(
  extracted: JobVoiceDraftExtracted,
  composite: string,
  nlp: JobDraftNlpExtractors,
): JobVoiceDraftExtracted {
  if (!needsAppointmentDetails(extracted)) return extracted;
  const appt = nlp.extractAppointment(nlp.applyCorrections(nlp.normalizeMultilingualText(composite)));
  if (!appt.appointmentAt) return extracted;
  const next = {
    ...extracted,
    appointmentAt: appt.appointmentAt,
    appointmentDisplay: appt.appointmentDisplay,
  };
  if (needsAppointmentDetails(next)) return extracted;
  return next;
}

/** Next job details to collect before confirmation (one conversational step at a time after required fields). */
export function computeMissingJobFields(extracted: JobVoiceDraftExtracted, draft?: JobVoiceDraft | null): string[] {
  const missing: string[] = [];
  if (!extracted.customerName?.trim()) missing.push('customerName');
  if (!extracted.service?.trim()) missing.push('service');
  if (missing.length > 0) return missing;
  if (needsAppointmentDetails(extracted)) return ['appointmentAt'];
  if (!hasJobEstimate(extracted) && !draft?.estimateSkipped) return ['estimatedCost'];
  return [];
}

export function isEstimateSkipUtterance(normalized: string): boolean {
  const lower = normalized.toLowerCase().trim();
  if (!lower) return false;
  if (isDraftCancelUtterance(normalized)) return false;
  return (
    /\b(skip|later|baad\s*mein|baad\s*me|abhi\s*nahi|pata\s*nahi|not\s+sure|no\s+estimate|without\s+estimate|estimate\s+nahi|optional)\b/i.test(
      lower,
    ) ||
    /^(nahi|na|no)$/i.test(lower) ||
    /^(nahi|na|no)[\s.,!]*$/i.test(lower)
  );
}

function clarificationForMissing(missing: string[], lang: ResponseLanguage): string {
  if (missing.length === 1 && missing[0] === 'customerName') {
    return localizeReply(lang, {
      hinglish: 'Customer ka naam batayein.',
      hi: 'ग्राहक का नाम बताएं।',
      mr: 'ग्राहकाचे नाव सांगा.',
      en: 'Please tell me the customer name.',
    });
  }
  if (missing.length === 1 && missing[0] === 'service') {
    return localizeReply(lang, {
      hinglish: 'Kaunsi service hai? Jaise AC repair ya TV repair.',
      hi: 'कौन सी सर्विस है? जैसे AC repair या TV repair।',
      mr: 'कोणती सर्व्हिस? उदा. AC repair किंवा TV repair.',
      en: 'Which service is it? For example AC repair or TV repair.',
    });
  }
  if (missing.includes('appointmentAt')) {
    return localizeReply(lang, {
      hinglish: 'Appointment kab hai? Din aur samay batayein.',
      hi: 'अपॉइंटमेंट कब है? दिन और समय बताएं।',
      mr: 'अपॉइंटमेंट केव्हा? दिवस आणि वेळ सांगा.',
      en: 'When is the appointment? Please share day and time.',
    });
  }
  if (missing.length === 1 && missing[0] === 'estimatedCost') {
    return localizeReply(lang, {
      hinglish: 'Estimate kitna hai? Agar abhi pata nahi ho to "skip" bol sakte hain.',
      hi: 'अनुमानित कीमत कितनी है? अभी पता न हो तो "skip" बोल सकते हैं।',
      mr: 'अंदाज किती? आत्ता माहित नसेल तर "skip" म्हणा.',
      en: 'What is the estimated cost? Say "skip" if you do not have it yet.',
    });
  }
  return localizeReply(lang, {
    hinglish: `Job complete karne ke liye ${missing.join(', ')} batayein.`,
    hi: `जॉब पूरा करने के लिए ${missing.join(', ')} बताएं।`,
    mr: `काम पूर्ण करण्यासाठी ${missing.join(', ')} सांगा.`,
    en: `Please provide: ${missing.join(', ')}.`,
  });
}

function resolveCustomerOnExtracted(extracted: JobVoiceDraftExtracted): JobVoiceDraftExtracted {
  if (!extracted.customerName?.trim()) return extracted;
  const matches = findCustomersByNameForVoice(extracted.customerName);
  if (matches.length === 1) {
    return { ...extracted, customerId: matches[0].id, customerName: matches[0].name };
  }
  return { ...extracted, customerId: undefined };
}

function stripEmpty(extracted: ParsedVoiceCommand['extracted']): Partial<JobVoiceDraftExtracted> {
  const out: Partial<JobVoiceDraftExtracted> = {};
  for (const [k, v] of Object.entries(extracted)) {
    if (v === undefined || v === null || v === '') continue;
    if (k === 'estimatedCost' && typeof v === 'number' && v <= 0) continue;
    (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

export function buildJobDraftFromParse(
  parse: ParsedVoiceCommand,
  transcript: string,
  prior?: JobVoiceDraft | null
): JobVoiceDraft {
  const mergedExtracted = prior
    ? { ...prior.extracted, ...stripEmpty(parse.extracted) }
    : { ...parse.extracted };

  const transcripts = prior ? [...prior.transcripts, transcript] : [transcript];

  return {
    draftId: prior?.draftId || newDraftId(),
    intent: 'CREATE_JOB',
    transcripts,
    sourceTranscript: prior?.sourceTranscript || transcript,
    extracted: mergedExtracted,
    missingFields: computeMissingJobFields(mergedExtracted, prior),
    updatedAt: new Date().toISOString(),
  };
}

export function finalizeJobDraft(
  draft: JobVoiceDraft,
  nlp: JobDraftNlpExtractors
): ParsedVoiceCommand {
  const settings = getSettings();
  const lang = settings.response_language;
  const composite = draft.transcripts.join(' ');
  let extracted = resolveCustomerOnExtracted({ ...draft.extracted });
  extracted = hydrateAppointmentFromTranscript(extracted, composite, nlp);
  extracted = hydrateEstimateFromTranscript(extracted, composite, nlp);
  const missing = computeMissingJobFields(extracted, draft);
  const status: JobStatus = extracted.appointmentAt ? 'Scheduled' : extracted.jobStatus || 'New';

  if (missing.length > 0) {
    const mf = [...new Set(missing)];
    const updatedDraft: JobVoiceDraft = {
      ...draft,
      extracted,
      missingFields: mf,
      updatedAt: new Date().toISOString(),
    };
    return {
      intent: 'CREATE_JOB',
      confidence: 0.72,
      source: 'deterministic',
      transcript: draft.sourceTranscript,
      normalizedTranscript: nlp.applyCorrections(nlp.normalizeMultilingualText(composite)),
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: mf,
      clarificationQuestion: clarificationForMissing(mf, lang),
      extracted,
      assistantReply: 'Collecting job details.',
      jobDraft: updatedDraft,
    };
  }

  const displayName = extracted.customerName!;
  const service = extracted.service!;
  const costPart = extracted.estimatedCost ? `, Estimate ${formatInr(extracted.estimatedCost)}` : '';
  const apptPart = extracted.appointmentDisplay ? `, ${extracted.appointmentDisplay}` : '';

  return {
    intent: 'CREATE_JOB',
    confidence: 0.88,
    source: 'deterministic',
    transcript: draft.sourceTranscript,
    normalizedTranscript: nlp.applyCorrections(nlp.normalizeMultilingualText(composite)),
    requiresConfirmation: true,
    needsClarification: false,
    missingFields: [],
    extracted: {
      ...extracted,
      customerName: displayName,
      service,
      estimatedCost: extracted.estimatedCost ?? 0,
      jobStatus: status,
    },
    assistantReply: localizeReply(lang, {
      hinglish: `${displayName} ke liye "${service}" job details bhar diye hain (${status}${apptPart}${costPart}). Review karein — sab sahi hai ya kuch badalna hai?`,
      hi: `${displayName} के लिए "${service}" जॉब की जानकारी भर दी है (${status}${apptPart}${costPart})। जांच लें — सब सही है या कुछ बदलना है?`,
      mr: `${displayName} साठी "${service}" कामाची माहिती भरली आहे (${status}${apptPart}${costPart}). तपासा — सर्व बरोबर आहे का, किंवा काही बदलायचे आहे?`,
      en: `I've filled in the "${service}" job for ${displayName} (${status}${apptPart}${costPart}). Please review — is everything correct, or would you like to change anything?`,
    }),
    jobDraft: {
      ...draft,
      extracted: {
        ...extracted,
        customerName: displayName,
        service,
        estimatedCost: extracted.estimatedCost ?? 0,
        jobStatus: status,
      },
      missingFields: [],
      estimateSkipped: draft.estimateSkipped,
      updatedAt: new Date().toISOString(),
    },
  };
}

function splitClarificationClauses(normalized: string): string[] {
  const parts = normalized
    .split(/\s*[,;]\s*|\s+(?:and|aur)\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts : [normalized];
}

/** Map each clause in a multi-field reply to job draft fields (name, appointment, service, phone, estimate). */
function hydrateFieldsFromClarificationReply(
  normalized: string,
  extracted: JobVoiceDraftExtracted,
  missing: string[],
  nlp: JobDraftNlpExtractors,
  draft: JobVoiceDraft,
): Partial<JobVoiceDraftExtracted> | null {
  const patch: Partial<JobVoiceDraftExtracted> = {};
  let touched = false;
  const clauses = splitClarificationClauses(normalized);
  const dayCue = draftTranscriptDayCue(draft);

  const tryName = (segment: string) => {
    if (extracted.customerName?.trim() && !missing.includes('customerName')) return;
    const ext = nlp.extractCustomerName(segment);
    if (ext.name && !ext.ambiguous) {
      patch.customerName = ext.name;
      touched = true;
      return;
    }
    if (missing.includes('customerName') && isLikelyNameOnlyReply(segment, missing, nlp)) {
      patch.customerName = nlp.titleCase(sliceBeforeNextFieldCue(segment));
      touched = true;
    }
  };

  const tryAppointment = (segment: string) => {
    const needs =
      missing.includes('appointmentAt') ||
      needsAppointmentDetails(extracted) ||
      !extracted.appointmentAt;
    if (!needs && !/\b(appointment|baje|am|pm|subah|shaam|kal|aaj|today|tomorrow)\b/i.test(segment)) {
      return;
    }
    const appt = nlp.extractAppointment(`${dayCue} ${segment}`.trim());
    if (appt.appointmentAt) {
      patch.appointmentAt = appt.appointmentAt;
      patch.appointmentDisplay = appt.appointmentDisplay;
      touched = true;
    }
  };

  const tryService = (segment: string) => {
    if (extracted.service?.trim() && !missing.includes('service')) return;
    if (!/\b(service|kaam|repair|installation|fix)\b/i.test(segment) && missing.includes('service')) {
      const fallback = nlp.extractService(segment);
      if (fallback) {
        patch.service = fallback;
        touched = true;
      }
      return;
    }
    const svc = nlp.extractService(segment);
    if (svc) {
      patch.service = svc;
      touched = true;
    }
  };

  const tryPhone = (segment: string) => {
    if (!/\b(phone|mobile|number|no\.|whatsapp)\b/i.test(segment)) return;
    const digits = segment.replace(/\D/g, '');
    if (digits.length >= 10) {
      patch.phone = digits.slice(-10);
      touched = true;
    }
  };

  const tryEstimate = (segment: string) => {
    if (hasJobEstimate(extracted) || !missing.includes('estimatedCost')) return;
    const amounts = nlp.extractAmounts(segment);
    if (amounts.estimatedCost && amounts.estimatedCost > 0) {
      patch.estimatedCost = amounts.estimatedCost;
      touched = true;
    } else if (amounts.estimatedCost && tokensCount(segment.toLowerCase()) <= 4) {
      patch.estimatedCost = amounts.estimatedCost;
      touched = true;
    }
  };

  for (const clause of clauses) {
    tryName(clause);
    tryService(clause);
    tryPhone(clause);
    tryEstimate(clause);
    tryAppointment(clause);
  }

  tryAppointment(normalized);

  return touched ? patch : null;
}

export function tryContinueJobDraft(
  transcript: string,
  draft: JobVoiceDraft,
  nlp: JobDraftNlpExtractors
): ParsedVoiceCommand | 'not_continuation' | 'cancelled' {
  if (draft.intent !== 'CREATE_JOB') return 'not_continuation';

  const normalized = nlp.applyCorrections(nlp.normalizeMultilingualText(transcript));
  const lang = getSettings().response_language;

  if (draft.missingFields.includes('estimatedCost') && isEstimateSkipUtterance(normalized)) {
  const nextExtracted = { ...draft.extracted, estimatedCost: 0 };
    return finalizeJobDraft(
      {
        ...draft,
        transcripts: [...draft.transcripts, transcript],
        extracted: nextExtracted,
        estimateSkipped: true,
        updatedAt: new Date().toISOString(),
      },
      nlp,
    );
  }

  if (isDraftCancelUtterance(normalized)) {
    return {
      intent: 'CREATE_JOB',
      confidence: 1,
      source: 'deterministic',
      transcript: draft.sourceTranscript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: false,
      missingFields: [],
      extracted: draft.extracted,
      assistantReply: localizeReply(lang, {
        hinglish: 'Theek hai, job draft cancel kar diya.',
        hi: 'ठीक है, जॉब ड्राफ्ट रद्द कर दिया।',
        mr: 'ठीक आहे, जॉब ड्राफ्ट रद्द केला.',
        en: 'Okay, the job draft was cancelled.',
      }),
      jobDraft: null,
      draftCleared: true,
      actionCancelled: true,
    };
  }

  let extracted: JobVoiceDraftExtracted = { ...draft.extracted };
  let handled = false;
  const estimateSkipped = Boolean(draft.estimateSkipped);
  const missingBefore = computeMissingJobFields(extracted, { ...draft, estimateSkipped });
  const atReview = missingBefore.length === 0;

  if (atReview) {
    if (isJobReviewConfirmUtterance(normalized)) {
      const ready = finalizeJobDraft(draft, nlp);
      return { ...ready, jobReviewConfirm: true };
    }
    if (isBareNegativeReview(normalized) || isVagueCorrectionRequest(normalized)) {
      const q = reviewClarificationQuestion(lang);
      return {
        intent: 'CREATE_JOB',
        confidence: 0.85,
        source: 'deterministic',
        transcript: draft.sourceTranscript,
        normalizedTranscript: normalized,
        requiresConfirmation: true,
        needsClarification: true,
        missingFields: [],
        clarificationQuestion: q,
        extracted: draft.extracted,
        assistantReply: q,
        jobDraft: draft,
      };
    }
    const reviewPatch = mergeReviewSegments(normalized, extracted, nlp, draft);
    if (reviewPatch) {
      const notes = describePatch(lang, extracted, reviewPatch);
      extracted = { ...extracted, ...reviewPatch };
      const updatedDraft: JobVoiceDraft = {
        ...draft,
        transcripts: [...draft.transcripts, transcript],
        extracted,
        estimateSkipped,
        missingFields: [],
        updatedAt: new Date().toISOString(),
      };
      const base = finalizeJobDraft(updatedDraft, nlp);
      return {
        ...base,
        assistantReply: correctionFollowUpReply(lang, notes.length > 0 ? notes : [base.assistantReply]),
      };
    }
    if (hasCorrectionCue(normalized)) {
      const q = reviewClarificationQuestion(lang);
      return {
        intent: 'CREATE_JOB',
        confidence: 0.75,
        source: 'deterministic',
        transcript: draft.sourceTranscript,
        normalizedTranscript: normalized,
        requiresConfirmation: true,
        needsClarification: true,
        missingFields: [],
        clarificationQuestion: q,
        extracted: draft.extracted,
        assistantReply: q,
        jobDraft: draft,
      };
    }
  }

  const corrections = parseDraftFieldCorrections(normalized, extracted, nlp, draft);
  if (corrections) {
    extracted = { ...extracted, ...corrections };
    handled = true;
  }

  const missing = computeMissingJobFields(extracted, { ...draft, estimateSkipped });

  const multiField = hydrateFieldsFromClarificationReply(normalized, extracted, missing, nlp, draft);
  if (multiField) {
    extracted = { ...extracted, ...multiField };
    handled = true;
  }

  const missingAfterHydrate = computeMissingJobFields(extracted, { ...draft, estimateSkipped });

  if (missingAfterHydrate.includes('customerName')) {
    const nameExt = nlp.extractCustomerName(normalized);
    if (nameExt.name && !nameExt.ambiguous) {
      extracted.customerName = nameExt.name;
      handled = true;
    } else if (isLikelyNameOnlyReply(normalized, missingAfterHydrate, nlp)) {
      extracted.customerName = nameExt.name || nlp.titleCase(normalized.trim());
      handled = true;
    }
  }

  if (
    missingAfterHydrate.includes('appointmentAt') ||
    needsAppointmentDetails(extracted) ||
    (!extracted.appointmentAt && /\b(baje|am|pm|subah|dopahar|kal|aaj)\b/i.test(normalized))
  ) {
    const appt = nlp.extractAppointment(`${draftTranscriptDayCue(draft)} ${normalized}`.trim());
    if (appt.appointmentAt) {
      extracted.appointmentAt = appt.appointmentAt;
      extracted.appointmentDisplay = appt.appointmentDisplay;
      handled = true;
    }
  }

  if (!hasJobEstimate(extracted) && missingAfterHydrate.includes('estimatedCost')) {
    const { estimatedCost } = nlp.extractAmounts(normalized);
    if (estimatedCost && estimatedCost > 0) {
      extracted.estimatedCost = estimatedCost;
      handled = true;
    }
  }

  if (missingAfterHydrate.includes('service') || !extracted.service?.trim()) {
    const combined = nlp.applyCorrections(nlp.normalizeMultilingualText(draft.transcripts.concat(transcript).join(' ')));
    const service = nlp.extractService(normalized) || nlp.extractService(combined);
    if (service) {
      extracted.service = service;
      handled = true;
    }
  }

  if (!handled) return 'not_continuation';

  const updatedDraft: JobVoiceDraft = {
    ...draft,
    transcripts: [...draft.transcripts, transcript],
    extracted,
    estimateSkipped,
    missingFields: computeMissingJobFields(extracted, { ...draft, estimateSkipped }),
    updatedAt: new Date().toISOString(),
  };

  return finalizeJobDraft(updatedDraft, nlp);
}

export function shouldClearDraftForNewCommand(probe: ParsedVoiceCommand): boolean {
  if (probe.intent === 'UNKNOWN') return false;
  if (probe.intent === 'CREATE_JOB') return false;
  return true;
}