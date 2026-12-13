import type { ParsedVoiceCommand, ResponseLanguage, VoiceIntent } from '../types.js';
import { formatInr, getCustomerById, getJobById, getSettings } from './businessService.js';
import { applyCorrections, extractAmounts, extractAppointment, extractCustomerName, normalizeMultilingualText, sliceBeforeNextFieldCue, titleCase } from './voiceNlp.js';
import { isDraftCancelUtterance } from './voiceJobDraft.js';
import { isJobReviewApprovalPhrase } from './voiceReviewConfirm.js';
import { extractCorrectedMoneyAmount, isGeneralCorrectionPhrase } from './voiceMoneyCorrections.js';
import {
  displayPhoneForConfirm,
  extractCustomerPhoneFromText,
  extractProposedEstimate,
  extractUpdatePhone,
  isAcceptablePhone,
  issueUpdateDraft,
  maskPhone,
  type VoiceUpdateDraft,
} from './voiceUpdateDraft.js';
function localizeReply(
  lang: ResponseLanguage,
  messages: { hinglish: string; hi: string; mr: string; en: string },
): string {
  return messages[lang] || messages.hinglish;
}

export type ConfirmationRevisionContext = {
  intent: VoiceIntent;
  extracted: ParsedVoiceCommand['extracted'];
  updateDraft?: VoiceUpdateDraft;
};

function isBareDenial(normalized: string): boolean {
  return /^(no|nahi|nahin|na|nope|galat|wrong)\.?$/i.test(normalized.trim());
}

export function tryRevisePendingConfirmation(
  transcript: string,
  pending: ConfirmationRevisionContext,
): ParsedVoiceCommand | null {
  const normalized = applyCorrections(normalizeMultilingualText(transcript));
  const lower = normalized.toLowerCase().trim();
  if (!lower) return null;
  if (isDraftCancelUtterance(lower)) return null;
  if (isJobReviewApprovalPhrase(transcript) && !isGeneralCorrectionPhrase(lower)) return null;
  if (isBareDenial(lower) && !/\d/.test(lower)) return null;
  if (!isGeneralCorrectionPhrase(lower) && !/\b(change|set|update)\s+(the\s+)?(estimate|amount|appointment|name|phone|number)\b/i.test(lower)) {
    if (pending.intent === 'RECORD_PAYMENT' && /^\d{1,7}$/.test(lower)) {
      /* allow bare amount revision at confirm */
    } else if (
      (pending.intent === 'UPDATE_CUSTOMER' || pending.intent === 'CREATE_CUSTOMER') &&
      /\d[\d\s-]{6,}\d/.test(lower)
    ) {
      /* phone correction at confirm */
    } else {
      return null;
    }
  }

  const lang = getSettings().response_language;

  if (
    (pending.intent === 'UPDATE_CUSTOMER' || pending.intent === 'CREATE_CUSTOMER') &&
    pending.updateDraft?.action === 'UPDATE_CUSTOMER_FIELD' &&
    pending.updateDraft.field === 'phone'
  ) {
    const customer = getCustomerById(pending.updateDraft.customerId);
    if (!customer) return null;
    const revised =
      extractCustomerPhoneFromText(normalized) ||
      (/\d/.test(lower) ? extractCustomerPhoneFromText(`phone number ${normalized}`) : undefined);
    if (!revised || !isAcceptablePhone(revised)) return null;
    const extracted = { ...pending.extracted, customerId: customer.id, customerName: customer.name, phone: revised };
    return {
      intent: 'UPDATE_CUSTOMER',
      confidence: 0.9,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted,
      updateDraft: issueUpdateDraft({
        action: 'UPDATE_CUSTOMER_FIELD',
        jobId: 0,
        customerId: customer.id,
        field: 'phone',
        existingValue: customer.phone || '',
        proposedValue: revised,
        recordUpdatedAt: customer.updated_at,
        displayExisting: customer.phone ? displayPhoneForConfirm(customer.phone) : '—',
        displayProposed: displayPhoneForConfirm(revised),
      }),
      assistantReply: localizeReply(lang, {
        hinglish: `Theek hai, ${customer.name} ka phone ${displayPhoneForConfirm(revised)} use karun? Confirm karein.`,
        hi: `ठीक है, ${customer.name} का फ़ोन ${displayPhoneForConfirm(revised)} रखूं? पुष्टि करें।`,
        mr: `ठीक आहे, ${customer.name} चा फोन ${displayPhoneForConfirm(revised)} ठेवायचा? पुष्टी करा.`,
        en: `Okay, I'll use ${displayPhoneForConfirm(revised)} for ${customer.name}. Should I save it?`,
      }),
    };
  }

  if (pending.intent === 'CREATE_CUSTOMER' && pending.extracted.customerName && !pending.updateDraft) {
    const revised =
      extractCustomerPhoneFromText(normalized) ||
      (/\d/.test(lower) ? extractCustomerPhoneFromText(`phone ${normalized}`) : undefined);
    if (!revised || !isAcceptablePhone(revised)) return null;
    return {
      intent: 'CREATE_CUSTOMER',
      confidence: 0.88,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted: { ...pending.extracted, phone: revised },
      assistantReply: localizeReply(lang, {
        hinglish: `Naya customer "${pending.extracted.customerName}" phone ${displayPhoneForConfirm(revised)} ke saath add karein?`,
        hi: `नया ग्राहक "${pending.extracted.customerName}" फ़ोन ${displayPhoneForConfirm(revised)} के साथ जोड़ें?`,
        mr: `नवीन ग्राहक "${pending.extracted.customerName}" फोन ${displayPhoneForConfirm(revised)} सह जोडायचे?`,
        en: `Add new customer "${pending.extracted.customerName}" with phone ${displayPhoneForConfirm(revised)}?`,
      }),
    };
  }

  if (pending.intent === 'RECORD_PAYMENT' && pending.extracted.customerId) {
    const prior = pending.extracted.paymentAmount;
    const money = extractCorrectedMoneyAmount(lower, { field: 'payment', priorValue: prior });
    let amount = money.amount;
    if (amount == null) {
      const amounts = extractAmounts(normalized);
      amount = amounts.paymentAmount || amounts.anyAmount;
    }
    if (money.clarify) {
      return clarifyAmount(lang, transcript, normalized, pending.extracted, money.clarify.low, money.clarify.high);
    }
    if (amount == null || amount <= 0) return null;
  const extracted = { ...pending.extracted, paymentAmount: amount };
    return {
      intent: 'RECORD_PAYMENT',
      confidence: 0.9,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted,
      assistantReply: localizeReply(lang, {
        hinglish: `Theek hai, ${extracted.customerName} ne ${formatInr(amount)} diye. Confirm karein?`,
        hi: `ठीक है, ${extracted.customerName} ने ${formatInr(amount)} दिए। पुष्टि करें?`,
        mr: `ठीक आहे, ${extracted.customerName} यांनी ${formatInr(amount)} दिले. पुष्टी करा?`,
        en: `Got it — record ${formatInr(amount)} from ${extracted.customerName}. Should I confirm?`,
      }),
      updateDraft: undefined,
    };
  }

  if (pending.intent === 'UPDATE_JOB_FIELD' && pending.updateDraft?.jobId) {
    const job = getJobById(pending.updateDraft.jobId);
    const customer = job ? getCustomerById(job.customer_id) : null;
    if (!job || !customer) return null;
    const field = pending.updateDraft.field;

    if (field === 'estimate') {
      const prior = Number(pending.updateDraft.proposedValue) || job.estimated_cost;
      const money = extractCorrectedMoneyAmount(lower, { field: 'estimate', priorValue: prior });
      let proposed = money.amount ?? extractProposedEstimate(lower);
      if (money.clarify) {
        return clarifyAmount(lang, transcript, normalized, pending.extracted, money.clarify.low, money.clarify.high, job.id);
      }
      if (proposed == null) return null;
      const extracted = {
        ...pending.extracted,
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        estimatedCost: proposed,
        updateField: 'estimate' as const,
      };
      return fieldUpdateReply({
        transcript,
        normalized,
        lang,
        job,
        customerId: customer.id,
        customerName: customer.name,
        field: 'estimate',
        existingValue: String(job.estimated_cost),
        proposedValue: String(proposed),
        recordUpdatedAt: job.updated_at,
        displayExisting: formatInr(job.estimated_cost),
        displayProposed: formatInr(proposed),
        extracted,
        reply: {
          hinglish: `${customer.name} ke "${job.service_type}" ka estimate ${formatInr(job.estimated_cost)} se ${formatInr(proposed)} karun?`,
          hi: `${customer.name} के "${job.service_type}" का अनुमान ${formatInr(job.estimated_cost)} से ${formatInr(proposed)} करें?`,
          mr: `${customer.name} यांच्या "${job.service_type}" चा अंदाज ${formatInr(job.estimated_cost)} वरून ${formatInr(proposed)} करायचा?`,
          en: `Update ${customer.name}'s "${job.service_type}" estimate from ${formatInr(job.estimated_cost)} to ${formatInr(proposed)}?`,
        },
      });
    }

    if (field === 'service') {
      const svcMatch = lower.match(/\b(?:service|kaam)\b[^a-z]{0,12}(.+)/i);
      const svcText = svcMatch ? sliceBeforeNextFieldCue(svcMatch[1]) : normalized;
      const service = svcText.trim();
      if (!service || service.length < 2) return null;
      const proposed = titleCase(service);
      const extracted = {
        ...pending.extracted,
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: proposed,
        updateField: 'service' as const,
      };
      return fieldUpdateReply({
        transcript,
        normalized,
        lang,
        job,
        customerId: customer.id,
        customerName: customer.name,
        field: 'service',
        existingValue: job.service_type,
        proposedValue: proposed,
        recordUpdatedAt: job.updated_at,
        displayExisting: job.service_type,
        displayProposed: proposed,
        extracted,
        reply: {
          hinglish: `${customer.name} ka service "${job.service_type}" se "${proposed}" karun?`,
          hi: `${customer.name} की सर्विस "${job.service_type}" से "${proposed}" करें?`,
          mr: `${customer.name} यांची सेवा "${job.service_type}" पासून "${proposed}" करायची?`,
          en: `Change ${customer.name}'s service from "${job.service_type}" to "${proposed}"?`,
        },
      });
    }

    if (field === 'phone') {
      const phone = extractUpdatePhone(normalized);
      if (!phone) return null;
      const existing = customer.phone || '';
      const extracted = {
        ...pending.extracted,
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        phone,
        updateField: 'phone' as const,
      };
      return fieldUpdateReply({
        transcript,
        normalized,
        lang,
        job,
        customerId: customer.id,
        customerName: customer.name,
        field: 'phone',
        existingValue: existing,
        proposedValue: phone,
        recordUpdatedAt: customer.updated_at,
        displayExisting: maskPhone(existing),
        displayProposed: maskPhone(phone),
        extracted,
        reply: {
          hinglish: `${customer.name} ka phone ${maskPhone(existing)} se ${maskPhone(phone)} karun?`,
          hi: `${customer.name} का फ़ोन ${maskPhone(existing)} से ${maskPhone(phone)} करें?`,
          mr: `${customer.name} यांचा फोन ${maskPhone(existing)} वरून ${maskPhone(phone)} करायचा?`,
          en: `Change ${customer.name}'s phone from ${maskPhone(existing)} to ${maskPhone(phone)}?`,
        },
      });
    }

    if (field === 'appointment') {
      const appt = extractAppointment(normalized);
      if (!appt.appointmentAt) return null;
      const extracted = {
        ...pending.extracted,
        customerId: customer.id,
        customerName: customer.name,
        jobId: job.id,
        service: job.service_type,
        appointmentAt: appt.appointmentAt,
        appointmentDisplay: appt.appointmentDisplay,
        updateField: 'appointment' as const,
      };
      return {
        intent: 'UPDATE_JOB_FIELD',
        confidence: 0.9,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: true,
        needsClarification: false,
        missingFields: [],
        extracted,
        updateDraft: issueUpdateDraft({
          action: 'UPDATE_JOB_FIELD',
          jobId: job.id,
          customerId: customer.id,
          field: 'appointment',
          existingValue: job.appointment_at || '',
          proposedValue: appt.appointmentAt,
          recordUpdatedAt: job.updated_at,
          displayExisting: job.appointment_at || '—',
          displayProposed: appt.appointmentDisplay || appt.appointmentAt,
        }),
        assistantReply: localizeReply(lang, {
          hinglish: `${customer.name} ka "${job.service_type}" appointment ${appt.appointmentDisplay} karun?`,
          hi: `${customer.name} का "${job.service_type}" अपॉइंटमेंट ${appt.appointmentDisplay} करें?`,
          mr: `${customer.name} यांचे "${job.service_type}" अपॉइंटमेंट ${appt.appointmentDisplay} करायचे?`,
          en: `Update ${customer.name}'s "${job.service_type}" appointment to ${appt.appointmentDisplay}?`,
        }),
      };
    }
  }

  const nameChange = lower.match(/\bchange\s+(?:the\s+)?(?:customer\s+)?name\s+to\s+(.+)/i);
  if (nameChange && pending.extracted.jobId) {
    const raw = sliceBeforeNextFieldCue(nameChange[1]);
    const ext = extractCustomerName(`name is ${raw}`);
    const customerName = ext.name && !ext.ambiguous ? ext.name : titleCase(raw);
    const extracted = { ...pending.extracted, customerName };
    return {
      intent: pending.intent,
      confidence: 0.85,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted,
      assistantReply: localizeReply(lang, {
        hinglish: `Customer name ${customerName} rakhu? Confirm karein.`,
        hi: `ग्राहक का नाम ${customerName} रखूं? पुष्टि करें।`,
        mr: `ग्राहकाचे नाव ${customerName} ठेवायचे? पुष्टी करा.`,
        en: `Use customer name ${customerName}? Please confirm.`,
      }),
      updateDraft: pending.updateDraft,
    };
  }

  return null;
}

function fieldUpdateReply(input: {
  transcript: string;
  normalized: string;
  lang: ResponseLanguage;
  job: NonNullable<ReturnType<typeof getJobById>>;
  customerId: number;
  customerName: string;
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

function clarifyAmount(
  lang: ResponseLanguage,
  transcript: string,
  normalized: string,
  extracted: ParsedVoiceCommand['extracted'],
  low: number,
  high: number,
  jobId?: number,
): ParsedVoiceCommand {
  return {
    intent: extracted.updateField ? 'UPDATE_JOB_FIELD' : 'RECORD_PAYMENT',
    confidence: 0.75,
    source: 'deterministic',
    transcript,
    normalizedTranscript: normalized,
    requiresConfirmation: false,
    needsClarification: true,
    missingFields: ['paymentAmount'],
    extracted: { ...extracted, jobId: jobId ?? extracted.jobId },
    clarificationQuestion: localizeReply(lang, {
      hinglish: `${formatInr(low)} ya ${formatInr(high)}?`,
      hi: `${formatInr(low)} या ${formatInr(high)}?`,
      mr: `${formatInr(low)} की ${formatInr(high)}?`,
      en: `Did you mean ${formatInr(low)} or ${formatInr(high)}?`,
    }),
    assistantReply: 'Clarify amount.',
  };
}