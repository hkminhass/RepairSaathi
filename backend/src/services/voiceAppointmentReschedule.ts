import type { JobWithPayment, ParsedVoiceCommand, ResponseLanguage } from '../types.js';
import { findCustomersByName, formatInr, getCustomerById, getJobById, listJobs } from './businessService.js';
import {
  ambiguousClockHour,
  appointmentShiftMinutes,
  isExplicitJobCreate,
  isUpdateExistingAction,
  readVoiceAction,
} from './voiceActionLexicon.js';

export { isExplicitJobCreate } from './voiceActionLexicon.js';
import {
  addDaysToIstYmd,
  applyWeekdayNegationCorrection,
  extractAppointmentFromText,
  formatVoiceAppointmentDisplay,
  hasExplicitCalendarDate,
  normalizeSpeechDateTimeTokens,
  parseVoiceClock,
  pickBestAppointmentDate,
  resolveAppointmentDates,
  type AppointmentIssue,
} from './voiceDateTime.js';
import {
  extractProposedEstimate,
  extractUpdatePhone,
  isAcceptablePhone,
  issueUpdateDraft,
  maskPhone,
} from './voiceUpdateDraft.js';

export function isAppointmentRescheduleRequest(lower: string): boolean {
  const apptNoun =
    /\b(appointment|appt|time|timing|samay|vel|waqt|schedule)\b/i.test(lower) ||
    /\b(?:ka|ki|ke|chi|che|cha)\s+(?:time|appointment|samay|vel|waqt)\b/i.test(lower);

  /** New booking — not moving an existing job. */
  if (
    /\b(?:book|schedule)\b/i.test(lower) &&
    (/\bappointment\b/i.test(lower) || /\b(?:job|kaam)\b/i.test(lower))
  ) {
    return false;
  }
  if (isExplicitJobCreate(lower)) return false;

  const action = readVoiceAction(lower);
  if (action.updateVerb && apptNoun) return true;

  const changeVerb =
    /\b(change|badal|badlun|badla|shift|reschedule|move|update|set|kar\s*do|kardo|kr\s*do|kar\s*dij|kar\s*de|karun|karnar|ठेव)\b/i.test(
      lower,
    );
  const softKaroReschedule =
    /\b(?:karo|kara)\b/i.test(lower) &&
    apptNoun &&
    !/\b(?:book|schedule|add|naya|new|create)\b/i.test(lower);

  const englishReschedule = /\b(?:change|move|reschedule)\s+.+'s\s+appointment\b/i.test(lower);
  if (englishReschedule) return true;
  if (/\b(?:kar\s*do|kardo)\b/i.test(lower) && apptNoun) return true;
  if (softKaroReschedule) return true;
  if (!changeVerb) return false;
  return apptNoun;
}

/**
 * "Is job ka estimate 2500 karna hai" names the field on an existing job.
 * "TV repair karna hai, estimate 2000" is still a new job.
 */
function isExplicitEstimateAssignment(lower: string): boolean {
  if (isExplicitJobCreate(lower)) return false;
  if (!/\b(?:estimate|estimated|amount|paisa|kharch|kimmat)\b/i.test(lower)) return false;
  if (!/\bkarna\s+hai\b/i.test(lower)) return false;
  if (/\b(?:repair|service|servicing)\b/i.test(lower) && !/\b(?:is|this|uska|iska|usi)\s+job\b/i.test(lower)) {
    return false;
  }
  return true;
}

/** Change language aimed at an existing job. Bare "repair kar do" is not enough. */
export function isExistingJobUpdateRequest(lower: string): boolean {
  if (isUpdateExistingAction(readVoiceAction(lower))) return true;
  if (isExplicitEstimateAssignment(lower)) return true;
  return isAppointmentRescheduleRequest(lower);
}

export type OpenJobMatch =
  | { kind: 'one'; job: JobWithPayment }
  | { kind: 'many'; jobs: JobWithPayment[] }
  | { kind: 'none' };

function isOpenJob(job: JobWithPayment): boolean {
  return job.status !== 'Cancelled' && job.status !== 'Completed';
}

/** Rank open jobs. Never returns an arbitrary first row when more than one remains. */
export function matchOpenJobs(
  jobs: JobWithPayment[],
  hints: { serviceHint?: string; activeJobId?: number },
): OpenJobMatch {
  const open = jobs.filter(isOpenJob);
  if (hints.activeJobId) {
    const active = open.find((j) => j.id === hints.activeJobId);
    if (active && (!hints.serviceHint || jobMatchesServiceHint(active, hints.serviceHint))) {
      return { kind: 'one', job: active };
    }
  }

  let pool = open;
  if (hints.serviceHint) {
    const byService = pool.filter((j) => jobMatchesServiceHint(j, hints.serviceHint!));
    if (byService.length === 1) return { kind: 'one', job: byService[0] };
    if (byService.length > 1) pool = byService;
    else return { kind: 'none' };
  }

  if (pool.length === 1) return { kind: 'one', job: pool[0] };
  if (pool.length > 1) return { kind: 'many', jobs: pool };
  return { kind: 'none' };
}

function localizeReply(
  lang: ResponseLanguage,
  messages: { hinglish: string; hi: string; mr: string; en: string },
): string {
  return messages[lang] || messages.hinglish;
}

function pickReschedulableJobs(customerId: number): JobWithPayment[] {
  return listJobs({ customerId }).filter(
    (j) => j.status !== 'Cancelled' && j.status !== 'Completed' && Boolean(j.appointment_at),
  );
}

function jobMatchesServiceHint(job: JobWithPayment, serviceHint: string): boolean {
  const j = job.service_type.toLowerCase();
  const h = serviceHint.toLowerCase();
  if (j === h || j.includes(h)) return true;
  const jLead = j.split(/\s+/)[0];
  const hLead = h.split(/\s+/)[0];
  if (jLead.length >= 2 && jLead === hLead) return true;
  return false;
}

function pickBestJobForReschedule(
  jobs: JobWithPayment[],
  serviceHint?: string,
): JobWithPayment | 'ambiguous' | null {
  if (jobs.length === 0) return null;

  if (serviceHint) {
    const matched = jobs.filter((j) => jobMatchesServiceHint(j, serviceHint));
    if (matched.length === 1) return matched[0];
    if (matched.length > 1) return 'ambiguous';
    return null;
  }

  if (jobs.length === 1) return jobs[0];
  return 'ambiguous';
}

function shiftClockByMinutes(
  dateStr: string,
  hour: number,
  minute: number,
  deltaMin: number,
): { dateStr: string; hour: number; minute: number } {
  let total = hour * 60 + minute + deltaMin;
  let days = 0;
  while (total < 0) {
    total += 24 * 60;
    days -= 1;
  }
  while (total >= 24 * 60) {
    total -= 24 * 60;
    days += 1;
  }
  return {
    dateStr: days === 0 ? dateStr : addDaysToIstYmd(dateStr, days),
    hour: Math.floor(total / 60),
    minute: total % 60,
  };
}

/** Same clock even when one stored value includes milliseconds and the other does not. */
function appointmentActuallyMoved(existing: string | null | undefined, next: string | null | undefined): boolean {
  if (!existing || !next) return false;
  const current = parseIsoParts(existing);
  const proposed = parseIsoParts(next);
  if (!current || !proposed) return existing !== next;
  return current.dateStr !== proposed.dateStr || current.hour !== proposed.hour || current.minute !== proposed.minute;
}

function parseIsoParts(iso: string): { dateStr: string; hour: number; minute: number } | null {
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  return { dateStr: m[1], hour: Number(m[2]), minute: Number(m[3]) };
}

function relativeDateShiftFromExisting(existingYmd: string, lower: string): string | null {
  if (/\b(?:ek|one|1)\s+din\s+(?:aage|baad|pudhe|nanter|later)\b/i.test(lower)) {
    return addDaysToIstYmd(existingYmd, 1);
  }
  if (/\b(?:ek|one|1)\s+din\s+(?:pehle|pahle|before|mag|aage\s+nahi)\b/i.test(lower)) {
    return addDaysToIstYmd(existingYmd, -1);
  }
  if (/\b(?:do|two|2)\s+din\s+(?:aage|baad|pudhe)\b/i.test(lower)) {
    return addDaysToIstYmd(existingYmd, 2);
  }
  return null;
}

export function patchAppointmentKeepingContext(
  normalizedUtterance: string,
  existingAppointmentAt: string,
): {
  appointmentAt: string | null;
  appointmentDisplay: string | null;
  issue?: AppointmentIssue;
} {
  const lower = applyWeekdayNegationCorrection(normalizeSpeechDateTimeTokens(normalizedUtterance.toLowerCase()));
  const parts = parseIsoParts(existingAppointmentAt);
  if (!parts) {
    return extractAppointmentFromText(lower);
  }

  let { dateStr, hour, minute } = parts;

  const relative = relativeDateShiftFromExisting(dateStr, lower);
  const dateHits = resolveAppointmentDates(lower);
  const bestDate = pickBestAppointmentDate(dateHits);
  const fullParse = extractAppointmentFromText(lower);

  const explicitCalendar = hasExplicitCalendarDate(lower) || dateHits.length > 0;
  const { hour: newHour, minute: newMinute } = parseVoiceClock(lower);
  const hasExplicitClock =
    newHour !== null && /\b(\d{1,2})(?::\d{2})?\s*(am|pm|baje|vajta|:\d{2})|\bat\s+\d|kar\s*do|kardo\b/i.test(lower);

  if (relative) dateStr = relative;
  else if (explicitCalendar && bestDate?.dateStr) dateStr = bestDate.dateStr;

  if (hasExplicitClock && newHour !== null) {
    hour = newHour;
    minute = newMinute;
  } else if (fullParse.appointmentAt && !explicitCalendar && hasExplicitClock) {
    const p = parseIsoParts(fullParse.appointmentAt);
    if (p) {
      hour = p.hour;
      minute = p.minute;
    }
  } else if (/\b(subah|morning|sakali)\s+ki\s+jagah\s+(shaam|sham|evening|sandhyakali)\b/i.test(lower)) {
    hour = 17;
    minute = 0;
  } else if (/\b(shaam|sham|evening)\s+ki\s+jagah\s+(subah|morning|sakali)\b/i.test(lower)) {
    hour = 10;
    minute = 0;
  }

  const shiftMin = !hasExplicitClock ? appointmentShiftMinutes(lower) : null;
  if (shiftMin) {
    const shifted = shiftClockByMinutes(dateStr, hour, minute, shiftMin);
    dateStr = shifted.dateStr;
    hour = shifted.hour;
    minute = shifted.minute;
  }

  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  const iso = `${dateStr}T${hh}:${mm}:00+05:30`;
  return {
    appointmentAt: iso,
    appointmentDisplay: formatVoiceAppointmentDisplay(dateStr, hour, minute),
    issue: fullParse.issue === 'ambiguous_date' ? 'ambiguous_date' : undefined,
  };
}

export function tryInterpretAppointmentReschedule(input: {
  transcript: string;
  normalized: string;
  lower: string;
  lang: ResponseLanguage;
  customerName?: string;
  serviceHint?: string;
}): ParsedVoiceCommand | null {
  const { transcript, normalized, lower, lang } = input;
  let customerName = input.customerName;
  if (!customerName) return null;

  const matches = findCustomersByName(customerName);
  if (matches.length === 0) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT' as const,
      confidence: 0.5,
      source: 'deterministic' as const,
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['customerId'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: `"${customerName}" naam ka customer nahi mila. Pehle customer add karein.`,
        hi: `"${customerName}" नाम का ग्राहक नहीं मिला।`,
        mr: `"${customerName}" नावाचा ग्राहक सापडला नाही.`,
        en: `No customer named "${customerName}" was found.`,
      }),
      extracted: { customerName },
      assistantReply: 'Customer not found for reschedule.',
    };
  }
  if (matches.length > 1) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT' as const,
      confidence: 0.5,
      source: 'deterministic' as const,
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['customerId'],
      ambiguousCustomers: matches.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
      clarificationQuestion: localizeReply(lang, {
        hinglish: `"${customerName}" se kai customers match huye. Sahi naam bolein.`,
        hi: `"${customerName}" से कई ग्राहक मिले।`,
        mr: `"${customerName}" शी अनेक ग्राहक जुळले.`,
        en: `Multiple customers match "${customerName}". Please clarify.`,
      }),
      extracted: { customerName },
      assistantReply: 'Ambiguous customer for reschedule.',
    };
  }

  const customerId = matches[0].id;
  const jobs = pickReschedulableJobs(customerId);
  const picked = pickBestJobForReschedule(jobs, input.serviceHint);

  if (picked === null) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT' as const,
      confidence: 0.55,
      source: 'deterministic' as const,
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['jobId'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: `${matches[0].name} ke liye koi scheduled appointment job nahi mila.`,
        hi: `${matches[0].name} के लिए कोई निर्धारित अपॉइंटमेंट नहीं मिला।`,
        mr: `${matches[0].name} यांच्यासाठी शेड्यूल अपॉइंटमेंट नाही.`,
        en: `No scheduled job with an appointment was found for ${matches[0].name}.`,
      }),
      extracted: { customerId, customerName: matches[0].name },
      assistantReply: 'No job to reschedule.',
    };
  }

  if (picked === 'ambiguous') {
    const hint = jobs
      .slice(0, 4)
      .map((j) => j.service_type)
      .join(', ');
    return {
      intent: 'UPDATE_JOB_APPOINTMENT' as const,
      confidence: 0.55,
      source: 'deterministic' as const,
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['jobId'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: `${matches[0].name} ke kai jobs hain (${hint}). Kaunsa appointment badalna hai?`,
        hi: `${matches[0].name} के कई जॉब हैं (${hint})। कौन सा बदलना है?`,
        mr: `${matches[0].name} यांची अनेक कामे आहेत (${hint}). कोणती बदलायची?`,
        en: `${matches[0].name} has several jobs (${hint}). Which appointment should be updated?`,
      }),
      extracted: { customerId, customerName: matches[0].name },
      assistantReply: 'Multiple jobs — clarify which one.',
    };
  }

  const ambiguousHour = ambiguousClockHour(lower);
  if (ambiguousHour) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT' as const,
      confidence: 0.6,
      source: 'deterministic' as const,
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['appointmentAt'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: `Subah ${ambiguousHour} baje ya shaam ${ambiguousHour} baje?`,
        hi: `सुबह ${ambiguousHour} बजे या शाम ${ambiguousHour} बजे?`,
        mr: `सकाळी ${ambiguousHour} वाजता की संध्याकाळी ${ambiguousHour} वाजता?`,
        en: `Did you mean ${ambiguousHour} in the morning or ${ambiguousHour} in the evening?`,
      }),
      extracted: {
        customerId,
        customerName: matches[0].name,
        jobId: picked.id,
        service: picked.service_type,
        appointmentAt: picked.appointment_at,
        estimatedCost: picked.estimated_cost,
        updateField: 'appointment' as const,
      },
      assistantReply: 'Ambiguous clock — ask morning or evening.',
    };
  }

  const patched = patchAppointmentKeepingContext(normalized, picked.appointment_at!);
  const unchanged = patched.appointmentAt === picked.appointment_at;
  if (!patched.appointmentAt || patched.issue === 'ambiguous_date' || unchanged) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT' as const,
      confidence: 0.5,
      source: 'deterministic' as const,
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['appointmentAt'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: 'Naya appointment time/date clear nahi hai. Dobara batayein.',
        hi: 'नया अपॉइंटमेंट स्पष्ट नहीं है।',
        mr: 'नवीन अपॉइंटमेंट स्पष्ट नाही.',
        en: 'The new appointment time or date was unclear. Please say it again.',
      }),
      extracted: {
        customerId,
        customerName: matches[0].name,
        jobId: picked.id,
        service: picked.service_type,
        appointmentAt: picked.appointment_at,
        estimatedCost: picked.estimated_cost,
        updateField: 'appointment',
      },
      assistantReply: 'Unclear reschedule.',
    };
  }

  return {
    intent: 'UPDATE_JOB_APPOINTMENT' as const,
    confidence: 0.9,
    source: 'deterministic' as const,
    transcript,
    normalizedTranscript: normalized,
    requiresConfirmation: true,
    needsClarification: false,
    missingFields: [],
    extracted: {
      customerId,
      customerName: matches[0].name,
      jobId: picked.id,
      service: picked.service_type,
      appointmentAt: patched.appointmentAt,
      appointmentDisplay: patched.appointmentDisplay,
        estimatedCost: picked.estimated_cost,
        jobStatus: picked.status,
        updateField: 'appointment',
      },
      updateDraft: issueUpdateDraft({
        action: 'UPDATE_JOB_APPOINTMENT',
        jobId: picked.id,
        customerId,
        field: 'appointment',
        existingValue: picked.appointment_at || '',
        proposedValue: patched.appointmentAt,
        recordUpdatedAt: picked.updated_at,
        displayExisting: picked.appointment_at || '',
        displayProposed: patched.appointmentDisplay || patched.appointmentAt,
      }),
    assistantReply: localizeReply(lang, {
      hinglish: `${matches[0].name} ka "${picked.service_type}" appointment ${patched.appointmentDisplay} kar doon?`,
      hi: `${matches[0].name} का "${picked.service_type}" अपॉइंटमेंट ${patched.appointmentDisplay} करें?`,
      mr: `${matches[0].name} यांचा "${picked.service_type}" अपॉइंटमेंट ${patched.appointmentDisplay} करायचा?`,
      en: `Update ${matches[0].name}'s "${picked.service_type}" appointment to ${patched.appointmentDisplay}?`,
    }),
  };
}

function confirmedFieldUpdate(input: {
  transcript: string;
  normalized: string;
  lang: ResponseLanguage;
  customerId: number;
  customerName: string;
  job: JobWithPayment;
  field: 'estimate' | 'service' | 'phone';
  existingValue: string;
  proposedValue: string;
  recordUpdatedAt: string;
  displayExisting: string;
  displayProposed: string;
  extracted: ParsedVoiceCommand['extracted'];
  reply: { hinglish: string; hi: string; mr: string; en: string };
}): ParsedVoiceCommand {
  return {
    intent: 'UPDATE_JOB_FIELD',
    confidence: 0.9,
    source: 'deterministic',
    transcript: input.transcript,
    normalizedTranscript: input.normalized,
    requiresConfirmation: true,
    needsClarification: false,
    missingFields: [],
    extracted: input.extracted,
    updateDraft: issueUpdateDraft({
      action: 'UPDATE_JOB_FIELD',
      jobId: input.job.id,
      customerId: input.customerId,
      field: input.field,
      existingValue: input.existingValue,
      proposedValue: input.proposedValue,
      recordUpdatedAt: input.recordUpdatedAt,
      displayExisting: input.displayExisting,
      displayProposed: input.displayProposed,
    }),
    assistantReply: localizeReply(input.lang, input.reply),
  };
}

function clarifyUpdate(
  input: {
    transcript: string;
    normalized: string;
    lang: ResponseLanguage;
    question: { hinglish: string; hi: string; mr: string; en: string };
    missing: string[];
    extracted: ParsedVoiceCommand['extracted'];
  },
): ParsedVoiceCommand {
  return {
    intent: 'UPDATE_JOB_APPOINTMENT',
    confidence: 0.55,
    source: 'deterministic',
    transcript: input.transcript,
    normalizedTranscript: input.normalized,
    requiresConfirmation: false,
    needsClarification: true,
    missingFields: input.missing,
    clarificationQuestion: localizeReply(input.lang, input.question),
    extracted: input.extracted,
    assistantReply: localizeReply(input.lang, input.question),
  };
}

/**
 * Update path for change language that is not an explicit new job.
 * One open job + a new time → appointment update proposal.
 * Otherwise clarification. Never CREATE_JOB.
 */
export function tryInterpretExistingJobUpdate(input: {
  transcript: string;
  normalized: string;
  lower: string;
  lang: ResponseLanguage;
  customerName?: string;
  serviceHint?: string;
  estimatedCost?: number;
  activeJobId?: number;
  proposedService?: string;
}): ParsedVoiceCommand {
  const { transcript, normalized, lower, lang } = input;
  let customerName = input.customerName;

  if (!customerName && input.activeJobId) {
    const active = getJobById(input.activeJobId);
    if (active && isOpenJob(active)) customerName = active.customer_name;
  }

  if (!customerName) {
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['customerName'],
      extracted: { service: input.serviceHint, estimatedCost: input.estimatedCost },
      question: {
        hinglish: 'Kis customer ka job badalna hai? Naam batayein.',
        hi: 'किस ग्राहक का काम बदलना है? नाम बताएं।',
        mr: 'कोणत्या ग्राहकाचे काम बदलायचे? नाव सांगा.',
        en: 'Which customer’s job should be updated?',
      },
    });
  }

  const matches = findCustomersByName(customerName);
  if (matches.length === 0) {
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['customerId'],
      extracted: { customerName },
      question: {
        hinglish: `"${customerName}" naam ka customer nahi mila. Naya job nahi banaya.`,
        hi: `"${customerName}" नाम का ग्राहक नहीं मिला। नया जॉब नहीं बनाया।`,
        mr: `"${customerName}" नावाचा ग्राहक सापडला नाही. नवीन काम तयार केले नाही.`,
        en: `No customer named "${customerName}" was found. No new job was created.`,
      },
    });
  }
  if (matches.length > 1) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT',
      confidence: 0.5,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['customerId'],
      ambiguousCustomers: matches.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
      clarificationQuestion: localizeReply(lang, {
        hinglish: `"${customerName}" se kai customers match huye. Sahi naam bolein.`,
        hi: `"${customerName}" से कई ग्राहक मिले।`,
        mr: `"${customerName}" शी अनेक ग्राहक जुळले.`,
        en: `Multiple customers match "${customerName}". Please clarify.`,
      }),
      extracted: { customerName },
      assistantReply: 'Ambiguous customer for update.',
    };
  }

  const customer = matches[0];
  const matched = matchOpenJobs(listJobs({ customerId: customer.id }), {
    serviceHint: input.serviceHint,
    activeJobId: input.activeJobId,
  });

  if (matched.kind === 'none') {
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['jobId'],
      extracted: { customerId: customer.id, customerName: customer.name, service: input.serviceHint },
      question: {
        hinglish: `${customer.name} ka koi open job nahi mila${input.serviceHint ? ` (${input.serviceHint})` : ''}. Naya job nahi banaya. Pehle job add karein ya sahi service batayein.`,
        hi: `${customer.name} का कोई खुला काम नहीं मिला। नया जॉब नहीं बनाया।`,
        mr: `${customer.name} यांचे उघडे काम सापडले नाही. नवीन काम तयार केले नाही.`,
        en: `No open job found for ${customer.name}. No new job was created.`,
      },
    });
  }

  if (matched.kind === 'many') {
    const hint = matched.jobs
      .slice(0, 4)
      .map((j) => j.service_type)
      .join(', ');
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['jobId'],
      extracted: { customerId: customer.id, customerName: customer.name },
      question: {
        hinglish: `${customer.name} ke kai jobs hain (${hint}). Kaunsa badalna hai?`,
        hi: `${customer.name} के कई जॉब हैं (${hint})। कौन सा बदलना है?`,
        mr: `${customer.name} यांची अनेक कामे आहेत (${hint}). कोणते बदलायचे?`,
        en: `${customer.name} has several jobs (${hint}). Which one should be updated?`,
      },
    });
  }

  const job = matched.job;
  const action = readVoiceAction(lower);
  const patched = job.appointment_at
    ? patchAppointmentKeepingContext(normalized, job.appointment_at)
    : extractAppointmentFromText(lower);
  const timeChanged = appointmentActuallyMoved(job.appointment_at, patched.appointmentAt);
  const mentionsEstimate = action.targets.includes('estimate');

  const phoneCue = action.targets.includes('customer') && /\b(?:phone|mobile|whatsapp)\b/i.test(lower);
  if (phoneCue) {
    const phone = extractUpdatePhone(lower);
    const record = getCustomerById(customer.id);
    if (!phone || !isAcceptablePhone(phone)) {
      return clarifyUpdate({
        transcript,
        normalized,
        lang,
        missing: ['phone'],
        extracted: {
          customerId: customer.id,
          customerName: customer.name,
          jobId: job.id,
          service: job.service_type,
          updateField: 'customer',
        },
        question: /\d/.test(lower)
          ? {
              hinglish: 'Yeh phone number theek nahi lag raha. 8 se 15 digits ka number boliye.',
              hi: 'यह फ़ोन नंबर सही नहीं लग रहा। 8 से 15 अंक बोलें।',
              mr: 'हा फोन नंबर बरोबर वाटत नाही. 8 ते 15 अंक सांगा.',
              en: 'That phone number does not look valid. Please say 8 to 15 digits.',
            }
          : {
              hinglish: `${customer.name} ka naya phone number kya hai?`,
              hi: `${customer.name} का नया फ़ोन नंबर क्या है?`,
              mr: `${customer.name} यांचा नवा फोन नंबर काय आहे?`,
              en: `What is the new phone number for ${customer.name}?`,
            },
      });
    }
    const currentPhone = record?.phone || '';
    return confirmedFieldUpdate({
      transcript,
      normalized,
      lang,
      customerId: customer.id,
      customerName: customer.name,
      job,
      field: 'phone',
      existingValue: currentPhone,
      proposedValue: phone,
      recordUpdatedAt: record?.updated_at || job.updated_at,
      displayExisting: maskPhone(currentPhone),
      displayProposed: maskPhone(phone),
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        phone,
        updateField: 'customer',
      },
      reply: {
        hinglish: `${customer.name} ka phone ${maskPhone(currentPhone)} se ${maskPhone(phone)} karun?`,
        hi: `${customer.name} का फ़ोन ${maskPhone(currentPhone)} से ${maskPhone(phone)} करें?`,
        mr: `${customer.name} यांचा फोन ${maskPhone(currentPhone)} वरून ${maskPhone(phone)} करायचा?`,
        en: `Change ${customer.name}'s phone from ${maskPhone(currentPhone)} to ${maskPhone(phone)}?`,
      },
    });
  }

  if (action.targets.includes('customer') && !timeChanged) {
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['customerName'],
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        updateField: 'customer',
      },
      question: {
        hinglish: `${customer.name} ka address badalna abhi voice se save nahi hota.`,
        hi: `${customer.name} का पता अभी आवाज़ से सेव नहीं होता।`,
        mr: `${customer.name} यांचा पत्ता अजून आवाजाने सेव्ह होत नाही.`,
        en: `Address changes for ${customer.name} are not saved from voice yet.`,
      },
    });
  }

  const proposedAmount = mentionsEstimate ? extractProposedEstimate(lower) : undefined;
  if (mentionsEstimate && proposedAmount == null) {
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['estimatedCost'],
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        estimatedCost: job.estimated_cost,
        updateField: 'estimate',
      },
      question: {
        hinglish: `${customer.name} ke "${job.service_type}" ka abhi estimate ${formatInr(job.estimated_cost)} hai. Naya amount kya hai?`,
        hi: `${customer.name} के "${job.service_type}" का अनुमान ${formatInr(job.estimated_cost)} है। नई रकम क्या है?`,
        mr: `${customer.name} यांच्या "${job.service_type}" चा अंदाज ${formatInr(job.estimated_cost)} आहे. नवी रक्कम काय?`,
        en: `${customer.name}'s "${job.service_type}" estimate is ${formatInr(job.estimated_cost)}. What should the new amount be?`,
      },
    });
  }

  if (mentionsEstimate && proposedAmount != null && timeChanged) {
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['intent'],
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        estimatedCost: proposedAmount,
        updateField: 'estimate',
      },
      question: {
        hinglish: 'Time badalna hai ya estimate? Ek cheez boliye.',
        hi: 'समय बदलना है या अनुमान?',
        mr: 'वेळ बदलायची की अंदाज?',
        en: 'Should the time change, or the estimate? Please say one.',
      },
    });
  }

  if (mentionsEstimate && proposedAmount != null) {
    return confirmedFieldUpdate({
      transcript,
      normalized,
      lang,
      customerId: customer.id,
      customerName: customer.name,
      job,
      field: 'estimate',
      existingValue: String(job.estimated_cost),
      proposedValue: String(proposedAmount),
      recordUpdatedAt: job.updated_at,
      displayExisting: formatInr(job.estimated_cost),
      displayProposed: formatInr(proposedAmount),
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        appointmentAt: job.appointment_at,
        estimatedCost: proposedAmount,
        jobStatus: job.status,
        updateField: 'estimate',
      },
      reply: {
        hinglish: `${customer.name} ke "${job.service_type}" ka estimate ${formatInr(job.estimated_cost)} se ${formatInr(proposedAmount)} karun?`,
        hi: `${customer.name} के "${job.service_type}" का अनुमान ${formatInr(job.estimated_cost)} से ${formatInr(proposedAmount)} करें?`,
        mr: `${customer.name} यांच्या "${job.service_type}" चा अंदाज ${formatInr(job.estimated_cost)} वरून ${formatInr(proposedAmount)} करायचा?`,
        en: `Change ${customer.name}'s "${job.service_type}" estimate from ${formatInr(job.estimated_cost)} to ${formatInr(proposedAmount)}?`,
      },
    });
  }

  const serviceCue = Boolean(action.serviceSwapTail) || (action.targets.includes('service') && !timeChanged);
  if (serviceCue) {
    if (!input.proposedService || input.proposedService.trim().toLowerCase() === job.service_type.trim().toLowerCase()) {
      return clarifyUpdate({
        transcript,
        normalized,
        lang,
        missing: ['service'],
        extracted: {
          customerId: customer.id,
          customerName: customer.name,
          jobId: job.id,
          service: job.service_type,
          updateField: 'service',
        },
        question: {
          hinglish: `${customer.name} ki abhi service "${job.service_type}" hai. Uske badle kaunsi service karni hai?`,
          hi: `${customer.name} की अभी सर्विस "${job.service_type}" है। उसकी जगह कौन सी सर्विस हो?`,
          mr: `${customer.name} यांची सध्याची सर्व्हिस "${job.service_type}" आहे. त्याऐवजी कोणती हवी?`,
          en: `${customer.name}'s service is "${job.service_type}". What should replace it?`,
        },
      });
    }
    return confirmedFieldUpdate({
      transcript,
      normalized,
      lang,
      customerId: customer.id,
      customerName: customer.name,
      job,
      field: 'service',
      existingValue: job.service_type,
      proposedValue: input.proposedService,
      recordUpdatedAt: job.updated_at,
      displayExisting: job.service_type,
      displayProposed: input.proposedService,
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: input.proposedService,
        appointmentAt: job.appointment_at,
        estimatedCost: job.estimated_cost,
        jobStatus: job.status,
        updateField: 'service',
      },
      reply: {
        hinglish: `${customer.name} ki service "${job.service_type}" se "${input.proposedService}" karun?`,
        hi: `${customer.name} की सर्विस "${job.service_type}" से "${input.proposedService}" करें?`,
        mr: `${customer.name} यांची सर्व्हिस "${job.service_type}" वरून "${input.proposedService}" करायची?`,
        en: `Change ${customer.name}'s service from "${job.service_type}" to "${input.proposedService}"?`,
      },
    });
  }

  const ambiguousHour = ambiguousClockHour(lower);
  if (ambiguousHour && !mentionsEstimate) {
    return clarifyUpdate({
      transcript,
      normalized,
      lang,
      missing: ['appointmentAt'],
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        appointmentAt: job.appointment_at,
        estimatedCost: job.estimated_cost,
        jobStatus: job.status,
        updateField: 'appointment',
      },
      question: {
        hinglish: `Subah ${ambiguousHour} baje ya shaam ${ambiguousHour} baje?`,
        hi: `सुबह ${ambiguousHour} बजे या शाम ${ambiguousHour} बजे?`,
        mr: `सकाळी ${ambiguousHour} वाजता की संध्याकाळी ${ambiguousHour} वाजता?`,
        en: `Did you mean ${ambiguousHour} in the morning or ${ambiguousHour} in the evening?`,
      },
    });
  }

  if (timeChanged && patched.appointmentAt && patched.issue !== 'ambiguous_date' && !mentionsEstimate) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT',
      confidence: 0.9,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        appointmentAt: patched.appointmentAt,
        appointmentDisplay: patched.appointmentDisplay,
        estimatedCost: job.estimated_cost,
        jobStatus: job.status,
        updateField: 'appointment',
      },
      updateDraft: issueUpdateDraft({
        action: 'UPDATE_JOB_APPOINTMENT',
        jobId: job.id,
        customerId: customer.id,
        field: 'appointment',
        existingValue: job.appointment_at || '',
        proposedValue: patched.appointmentAt,
        recordUpdatedAt: job.updated_at,
        displayExisting: job.appointment_at || '',
        displayProposed: patched.appointmentDisplay || patched.appointmentAt,
      }),
      assistantReply: localizeReply(lang, {
        hinglish: `${customer.name} ka "${job.service_type}" appointment ${patched.appointmentDisplay} kar doon?`,
        hi: `${customer.name} का "${job.service_type}" अपॉइंटमेंट ${patched.appointmentDisplay} करें?`,
        mr: `${customer.name} यांचा "${job.service_type}" अपॉइंटमेंट ${patched.appointmentDisplay} करायचा?`,
        en: `Update ${customer.name}'s "${job.service_type}" appointment to ${patched.appointmentDisplay}?`,
      }),
    };
  }

  return clarifyUpdate({
    transcript,
    normalized,
    lang,
    missing: ['appointmentAt'],
    extracted: {
      customerId: customer.id,
      customerName: customer.name,
      jobId: job.id,
      service: job.service_type,
      appointmentAt: job.appointment_at,
      estimatedCost: job.estimated_cost,
        jobStatus: job.status,
        updateField: action.targets[0],
      },
      question: {
        hinglish: `${customer.name} ka "${job.service_type}" job mil gaya. Kya badalna hai — time, status, ya estimate?`,
      hi: `${customer.name} का "${job.service_type}" काम मिल गया। क्या बदलना है?`,
      mr: `${customer.name} यांचे "${job.service_type}" काम सापडले. काय बदलायचे?`,
      en: `Found ${customer.name}'s "${job.service_type}" job. What should change — time, status, or estimate?`,
    },
  });
}