import type { ParsedVoiceCommand, ResponseLanguage } from '../types.js';
import { findCustomersByNameForVoice, getCustomerById, getSettings } from './businessService.js';
import { isExplicitJobCreate } from './voiceActionLexicon.js';
import { extractCustomerName } from './voiceNlp.js';
import {
  displayPhoneForConfirm,
  extractCustomerPhoneFromText,
  isAcceptablePhone,
  issueUpdateDraft,
  maskPhone,
} from './voiceUpdateDraft.js';

function localizeReply(
  lang: ResponseLanguage,
  messages: { hinglish: string; hi: string; mr: string; en: string },
): string {
  return messages[lang] || messages.hinglish;
}

/** Customer-record phone update (not a job form field). */
export function isCustomerPhoneUpdateRequest(lower: string): boolean {
  if (isExplicitJobCreate(lower)) return false;
  const phoneCue = /\b(?:phone|mobile|whatsapp|contact|number)\b/i.test(lower);
  if (!phoneCue) return false;
  if (
    /\b(?:estimate|payment|paid|amount|paisa|rupees|rupaye|balance|owes)\b/i.test(lower) &&
    !/\b(?:phone|mobile|number|contact)\b/i.test(lower)
  ) {
    return false;
  }
  const imperative =
    /\b(?:kar\s*do|kardo|kr\s*do|kara|add\s*karo|jodo|save|replace|update|change|badal|set|daal\s*do|lagao|store)\b/i.test(lower);
  const declarative = /\b(?:number|phone|mobile|contact)\b[^.]{0,48}\b(?:hai|hain|is|are)\b/i.test(lower);
  const saveFor = /\b(?:save|add|store)\s+(?:this\s+)?(?:number|phone|mobile)\s+for\b/i.test(lower);
  const hasDigits = /\d[\d\s-]{6,18}\d/.test(lower);
  return imperative || declarative || saveFor || (hasDigits && /\b(?:customer|client|ka|ke|ki)\b/i.test(lower));
}

export function tryInterpretCustomerPhoneUpdate(input: {
  transcript: string;
  normalized: string;
  lower: string;
  lang: ResponseLanguage;
  customerName?: string;
}): ParsedVoiceCommand | null {
  if (!isCustomerPhoneUpdateRequest(input.lower)) return null;

  const { transcript, normalized, lower, lang } = input;
  let customerName = input.customerName;
  if (!customerName) {
    const ext = extractCustomerName(normalized);
    customerName = ext.name && !ext.ambiguous ? ext.name : undefined;
  }
  if (!customerName) {
    return {
      intent: 'UPDATE_CUSTOMER',
      confidence: 0.55,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['customerName'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: 'Kis customer ka phone number update karna hai? Naam batayein.',
        hi: 'किस ग्राहक का फ़ोन नंबर अपडेट करना है? नाम बताएं।',
        mr: 'कोणत्या ग्राहकाचा फोन नंबर अपडेट करायचा? नाव सांगा.',
        en: 'Which customer’s phone number should be updated? Please say the name.',
      }),
      extracted: { updateField: 'customer' },
      assistantReply: 'Need customer name for phone update.',
    };
  }

  const matches = findCustomersByNameForVoice(customerName);
  const phone = extractCustomerPhoneFromText(normalized);

  if (matches.length === 0) {
    if (phone && isAcceptablePhone(phone)) {
      return {
        intent: 'CREATE_CUSTOMER',
        confidence: 0.72,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerId'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: `"${customerName}" database mein nahi mila. Kya main naya customer "${customerName}" phone ${displayPhoneForConfirm(phone)} ke saath bana doon? "Haan create karo" boliye.`,
          hi: `"${customerName}" डेटाबेस में नहीं मिला। क्या मैं नया ग्राहक "${customerName}" फ़ोन ${displayPhoneForConfirm(phone)} के साथ बनाऊं? "हाँ" कहें।`,
          mr: `"${customerName}" डेटाबेसमध्ये नाही. नवीन ग्राहक "${customerName}" फोन ${displayPhoneForConfirm(phone)} सह तयार करू? "होय" म्हणा.`,
          en: `No customer named "${customerName}" was found. Should I create a new customer "${customerName}" with phone ${displayPhoneForConfirm(phone)}? Say yes to create.`,
        }),
        extracted: { customerName, phone, updateField: 'customer' },
        assistantReply: 'Offer create customer.',
      };
    }
    return {
      intent: 'UPDATE_CUSTOMER',
      confidence: 0.5,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['customerId'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: `"${customerName}" naam ka customer nahi mila. Sahi naam batayein ya naya customer banane ke liye bolein.`,
        hi: `"${customerName}" नाम का ग्राहक नहीं मिला।`,
        mr: `"${customerName}" नावाचा ग्राहक सापडला नाही.`,
        en: `No customer named "${customerName}" was found. Say the correct name or ask to create a new customer.`,
      }),
      extracted: { customerName, updateField: 'customer' },
      assistantReply: 'Customer not found.',
    };
  }

  if (matches.length > 1) {
    const hint = matches
      .slice(0, 4)
      .map((c) => `${c.name}${c.phone ? ` (${displayPhoneForConfirm(c.phone)})` : ' (no phone)'}`)
      .join('; ');
    return {
      intent: 'UPDATE_CUSTOMER',
      confidence: 0.55,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['customerId'],
      ambiguousCustomers: matches.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
      clarificationQuestion: localizeReply(lang, {
        hinglish: `"${customerName}" se ${matches.length} customers mile: ${hint}. Kaunsa Raj? Pura naam ya phone batayein.`,
        hi: `"${customerName}" से ${matches.length} ग्राहक मिले: ${hint}. कौन सा?`,
        mr: `"${customerName}" पासून ${matches.length} ग्राहक: ${hint}. कोणता?`,
        en: `I found ${matches.length} customers named "${customerName}": ${hint}. Which one do you mean?`,
      }),
      extracted: { customerName, phone, updateField: 'customer' },
      assistantReply: 'Ambiguous customer for phone update.',
    };
  }

  const customer = matches[0];
  const record = getCustomerById(customer.id);
  if (!record) return null;

  if (!phone || !isAcceptablePhone(phone)) {
    return {
      intent: 'UPDATE_CUSTOMER',
      confidence: 0.6,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['phone'],
      clarificationQuestion: /\d/.test(lower)
        ? localizeReply(lang, {
            hinglish: 'Yeh phone number theek nahi lag raha. 8 se 15 digits ka number boliye (leading zero ke saath bhi).',
            hi: 'यह फ़ोन नंबर सही नहीं लग रहा। 8 से 15 अंक बोलें।',
            mr: 'हा फोन नंबर बरोबर वाटत नाही. 8 ते 15 अंक सांगा.',
            en: 'That phone number does not look valid. Please say 8 to 15 digits (leading zeros are fine).',
          })
        : localizeReply(lang, {
            hinglish: `${record.name} ka naya phone number kya hai?`,
            hi: `${record.name} का नया फ़ोन नंबर क्या है?`,
            mr: `${record.name} यांचा नवा फोन नंबर काय आहे?`,
            en: `What is the new phone number for ${record.name}?`,
          }),
      extracted: { customerId: record.id, customerName: record.name, updateField: 'customer' },
      assistantReply: 'Need valid phone.',
    };
  }

  const currentPhone = record.phone || '';
  const updateDraft = issueUpdateDraft({
    action: 'UPDATE_CUSTOMER_FIELD',
    jobId: 0,
    customerId: record.id,
    field: 'phone',
    existingValue: currentPhone,
    proposedValue: phone,
    recordUpdatedAt: record.updated_at,
    displayExisting: currentPhone ? displayPhoneForConfirm(currentPhone) : '—',
    displayProposed: displayPhoneForConfirm(phone),
  });

  const reply = localizeReply(lang, {
    hinglish: `Customer: ${record.name}\nPhone: ${displayPhoneForConfirm(phone)}\nAction: Update existing customer\n\n${record.name} ka phone ${currentPhone ? maskPhone(currentPhone) : '(empty)'} se ${displayPhoneForConfirm(phone)} update karun?`,
    hi: `ग्राहक: ${record.name}\nफ़ोन: ${displayPhoneForConfirm(phone)}\nकार्रवाई: मौजूदा ग्राहक अपडेट\n\nक्या मैं फ़ोन अपडेट करूं?`,
    mr: `ग्राहक: ${record.name}\nफोन: ${displayPhoneForConfirm(phone)}\nकृती: विद्यमान ग्राहक अपडेट\n\nफोन अपडेट करायचा?`,
    en: `Customer: ${record.name}\nPhone number: ${displayPhoneForConfirm(phone)}\nAction: Update existing customer\n\nShould I save this change?`,
  });

  return {
    intent: 'UPDATE_CUSTOMER',
    confidence: 0.92,
    source: 'deterministic',
    transcript,
    normalizedTranscript: normalized,
    requiresConfirmation: true,
    needsClarification: false,
    missingFields: [],
    extracted: {
      customerId: record.id,
      customerName: record.name,
      phone,
      updateField: 'customer',
    },
    updateDraft,
    assistantReply: reply,
  };
}