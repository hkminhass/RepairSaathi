import { randomBytes } from 'node:crypto';
import { findCustomersByNameForVoice, formatInr, getSettings } from './businessService.js';
import type { JobStatus, ParsedVoiceCommand, ResponseLanguage } from '../types.js';
import type { CustomerNameExtraction } from './voiceNlp.js';
import { normalizeSpeechDateTimeTokens } from './voiceDateTime.js';

export type JobVoiceDraftExtracted = ParsedVoiceCommand['extracted'];

export interface JobVoiceDraft {
  draftId: string;
  intent: 'CREATE_JOB';
  transcripts: string[];
  sourceTranscript: string;
  extracted: JobVoiceDraftExtracted;
  missingFields: string[];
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
  const lower = normalized.toLowerCase();
  return (
    /\b(cancel|cancelled|chhod\s*do|chod\s*do|band\s*kar|radd\s*kar|mat\s*kar|nahi\s*chahiye|drop\s*it|forget\s*it)\b/i.test(
      lower
    ) && !/\b(job|repair|kaam|add)\b/i.test(lower)
  );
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
  if (costKar) {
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

  if (/\bki\s+jagah\b/i.test(lower) || /\b(instead|badal|change\s+to)\b/i.test(lower)) {
    const svc = nlp.extractService(normalized);
    if (svc) {
      patch.service = svc;
      touched = true;
    }
  }

  const timeKar =
    /\b(\d{1,2})(?::(\d{2}))?\s*(?:baje|am|pm)?\s*(?:kar\s*do|kardo|kr\s*do)\b/i.test(lower) ||
    /\b(subah|dopahar|shaam|kal|kaal|cal|aaj|parso)\b/i.test(lower);
  if (timeKar || current.appointmentAt) {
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

function draftTranscriptDayCue(draft: { transcripts: string[] }): string {
  const blob = normalizeSpeechDateTimeTokens(draft.transcripts.join(' ').toLowerCase());
  if (/\bparso\b/.test(blob)) return 'parso';
  if (/\b(kal|tomorrow|udya)\b/.test(blob)) return 'kal';
  if (/\b(aaj|today)\b/.test(blob)) return 'aaj';
  return '';
}

function computeMissingJobFields(extracted: JobVoiceDraftExtracted): string[] {
  const missing: string[] = [];
  if (!extracted.customerName?.trim()) missing.push('customerName');
  if (!extracted.service?.trim()) missing.push('service');
  return missing;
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
    missingFields: parse.missingFields.length ? parse.missingFields : computeMissingJobFields(mergedExtracted),
    updatedAt: new Date().toISOString(),
  };
}

export function finalizeJobDraft(
  draft: JobVoiceDraft,
  nlp: JobDraftNlpExtractors
): ParsedVoiceCommand {
  const settings = getSettings();
  const lang = settings.response_language;
  const extracted = resolveCustomerOnExtracted({ ...draft.extracted });
  let missing = computeMissingJobFields(extracted);
  if (!extracted.appointmentAt && draft.missingFields.includes('appointmentAt')) {
    missing = [...missing, 'appointmentAt'];
  }
  const composite = draft.transcripts.join(' ');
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
      hinglish: `${displayName} ke liye "${service}" job save karein? (${status}${apptPart}${costPart})`,
      hi: `${displayName} के लिए "${service}" जॉब सेव करें? (${status}${apptPart}${costPart})`,
      mr: `${displayName} यांच्यासाठी "${service}" काम सेव्ह करायचे का? (${status}${apptPart}${costPart})`,
      en: `Confirm saving "${service}" job for ${displayName}? (${status}${apptPart}${costPart})`,
    }),
    jobDraft: null,
  };
}

export function tryContinueJobDraft(
  transcript: string,
  draft: JobVoiceDraft,
  nlp: JobDraftNlpExtractors
): ParsedVoiceCommand | 'not_continuation' | 'cancelled' {
  if (draft.intent !== 'CREATE_JOB') return 'not_continuation';

  const normalized = nlp.applyCorrections(nlp.normalizeMultilingualText(transcript));
  const lang = getSettings().response_language;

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
    };
  }

  let extracted: JobVoiceDraftExtracted = { ...draft.extracted };
  let handled = false;

  const corrections = parseDraftFieldCorrections(normalized, extracted, nlp, draft);
  if (corrections) {
    extracted = { ...extracted, ...corrections };
    handled = true;
  }

  const missing = draft.missingFields.length ? draft.missingFields : computeMissingJobFields(extracted);

  if (missing.includes('customerName')) {
    const nameExt = nlp.extractCustomerName(normalized);
    if (nameExt.name && !nameExt.ambiguous) {
      extracted.customerName = nameExt.name;
      handled = true;
    } else if (isLikelyNameOnlyReply(normalized, missing, nlp)) {
      extracted.customerName = nameExt.name || nlp.titleCase(normalized.trim());
      handled = true;
    }
  }

  if (
    missing.includes('appointmentAt') ||
    (!extracted.appointmentAt && /\b(baje|am|pm|subah|dopahar|kal|aaj)\b/i.test(normalized))
  ) {
    const appt = nlp.extractAppointment(`${draftTranscriptDayCue(draft)} ${normalized}`.trim());
    if (appt.appointmentAt) {
      extracted.appointmentAt = appt.appointmentAt;
      extracted.appointmentDisplay = appt.appointmentDisplay;
      handled = true;
    }
  }

  if (!extracted.estimatedCost && draft.missingFields.includes('estimatedCost')) {
    const { estimatedCost } = nlp.extractAmounts(normalized);
    if (estimatedCost) {
      extracted.estimatedCost = estimatedCost;
      handled = true;
    }
  }

  if (!handled) return 'not_continuation';

  const updatedDraft: JobVoiceDraft = {
    ...draft,
    transcripts: [...draft.transcripts, transcript],
    extracted,
    missingFields: computeMissingJobFields(extracted),
    updatedAt: new Date().toISOString(),
  };
  if (!extracted.appointmentAt && draft.missingFields.includes('appointmentAt')) {
    updatedDraft.missingFields = [...updatedDraft.missingFields, 'appointmentAt'];
  }

  return finalizeJobDraft(updatedDraft, nlp);
}

export function shouldClearDraftForNewCommand(probe: ParsedVoiceCommand): boolean {
  if (probe.intent === 'UNKNOWN') return false;
  if (probe.intent === 'CREATE_JOB') return false;
  return true;
}