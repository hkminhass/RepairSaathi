import type { JobWithPayment, ResponseLanguage } from '../types.js';
import { findCustomersByName, listJobs } from './businessService.js';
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
  if (/\b(?:add|naya|new|create|bnao|banao)\b/i.test(lower) && /\b(?:job|kaam|appointment)\b/i.test(lower)) {
    return false;
  }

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
  }

  const scheduled = jobs.filter((j) => j.status === 'Scheduled');
  const pool = scheduled.length > 0 ? scheduled : jobs;
  if (pool.length === 1) return pool[0];
  const sorted = [...pool].sort((a, b) => {
    const ta = a.appointment_at ? new Date(a.appointment_at).getTime() : 0;
    const tb = b.appointment_at ? new Date(b.appointment_at).getTime() : 0;
    return ta - tb;
  });
  const now = Date.now();
  const upcoming = sorted.filter((j) => j.appointment_at && new Date(j.appointment_at).getTime() >= now - 3600_000);
  const narrow = upcoming.length > 0 ? upcoming : sorted;
  if (narrow.length === 1) return narrow[0];
  const sameDay = new Set(narrow.map((j) => j.appointment_at?.slice(0, 10)));
  if (sameDay.size === 1) return narrow[0];
  return 'ambiguous';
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
}) {
  const { transcript, normalized, lang } = input;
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

  const patched = patchAppointmentKeepingContext(normalized, picked.appointment_at!);
  if (!patched.appointmentAt || patched.issue === 'ambiguous_date') {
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
    },
    assistantReply: localizeReply(lang, {
      hinglish: `${matches[0].name} ka "${picked.service_type}" appointment ${patched.appointmentDisplay} kar doon?`,
      hi: `${matches[0].name} का "${picked.service_type}" अपॉइंटमेंट ${patched.appointmentDisplay} करें?`,
      mr: `${matches[0].name} यांचा "${picked.service_type}" अपॉइंटमेंट ${patched.appointmentDisplay} करायचा?`,
      en: `Update ${matches[0].name}'s "${picked.service_type}" appointment to ${patched.appointmentDisplay}?`,
    }),
  };
}