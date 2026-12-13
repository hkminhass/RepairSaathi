import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { ParsedVoiceCommand, ResponseLanguage, VoiceConversationChoices, VoiceIntent } from '../types.js';
import { findCustomersByNameForVoice, getSettings, listJobs } from './businessService.js';
import {
  buildCompletableJobList,
  customerChoicesByIds,
  jobChoicesByIds,
  listOpenCompletableJobs,
  listOutstandingCustomerChoices,
  listTodayCompletableJobs,
  matchCustomersInChoices,
  matchJobsInChoices,
  revalidateCustomerForPayment,
  revalidateJobForCompletion,
  wantsSelectionCorrection,
  wantsShowOtherJobs,
  type QuickActionCustomerChoice,
  type QuickActionJobChoice,
  type VoiceListScope,
} from './voiceQuickActionLists.js';
import { isExplicitJobCreate } from './voiceActionLexicon.js';
import { isDraftCancelUtterance } from './voiceJobDraft.js';
import { extractCorrectedMoneyAmount, isGeneralCorrectionPhrase } from './voiceMoneyCorrections.js';
import { sliceBeforeNextFieldCue } from './voiceNlp.js';

export type VoiceQuickAction =
  | 'CREATE_JOB'
  | 'MARK_JOB_COMPLETE'
  | 'RECORD_PAYMENT'
  | 'CHECK_BALANCE'
  | 'LIST_PENDING_PAYMENTS';

export type VoicePendingQuestion = 'CUSTOMER_NAME' | 'SERVICE' | 'JOB' | 'AMOUNT' | 'APPOINTMENT' | 'PICK_LIST';

export type VoiceConversationStatus = 'AWAITING_INPUT' | 'READY' | 'CANCELLED' | 'EXPIRED' | 'ANSWERED';

export interface VoiceConversationSlots {
  customerName?: string;
  customerId?: number;
  service?: string;
  jobId?: number;
  amount?: number;
  estimatedCost?: number;
  appointmentPhrase?: string;
}

export interface VoiceConversation {
  conversationId: string;
  activeAction: VoiceQuickAction;
  pendingQuestion: VoicePendingQuestion | null;
  collectedSlots: VoiceConversationSlots;
  missingSlots: string[];
  activeCustomerId?: number | null;
  activeJobId?: number | null;
  activeDraftId?: string | null;
  conversationStatus: VoiceConversationStatus;
  listScope: VoiceListScope | null;
  allowedJobIds: number[];
  allowedCustomerIds: number[];
  createdAt: string;
  expiresAt: string;
  signature: string;
}

export interface ConversationExtractors {
  normalize: (text: string) => string;
  extractCustomerName: (normalized: string) => { name?: string; ambiguous?: boolean };
  extractService: (normalized: string) => string | undefined;
  extractAmounts: (normalized: string) => { estimatedCost?: number; paymentAmount?: number; anyAmount?: number };
  extractAppointment: (normalized: string) => { appointmentAt: string | null; appointmentDisplay: string | null };
  isPlausiblePersonToken: (token: string) => boolean;
  titleCase: (value: string) => string;
}

type Question = { hinglish: string; hi: string; mr: string; en: string };

export type ConversationStep =
  | { type: 'ask'; conversation: VoiceConversation; question: Question }
  | { type: 'compose'; conversation: VoiceConversation; sentence: string }
  | { type: 'cancelled'; action: VoiceQuickAction }
  | { type: 'expired' }
  | { type: 'fresh' };

const CONVERSATION_TTL_MS = 30 * 60 * 1000;

function secret(): string {
  return process.env.VOICE_DRAFT_SECRET || 'repairsaathi-voice-draft-v1';
}

function slotBody(slots: VoiceConversationSlots): string {
  return [
    slots.customerName ?? '',
    slots.customerId ?? '',
    slots.service ?? '',
    slots.jobId ?? '',
    slots.amount ?? '',
    slots.estimatedCost ?? '',
    slots.appointmentPhrase ?? '',
  ].join('\n');
}

function sortedIds(ids: number[]): string {
  return [...ids].sort((a, b) => a - b).join(',');
}

function signConversation(draft: Omit<VoiceConversation, 'signature'>): string {
  const body = [
    draft.conversationId,
    draft.activeAction,
    draft.pendingQuestion ?? '',
    slotBody(draft.collectedSlots),
    draft.missingSlots.join(','),
    draft.activeCustomerId ?? '',
    draft.activeJobId ?? '',
    draft.activeDraftId ?? '',
    draft.conversationStatus,
    draft.listScope ?? '',
    sortedIds(draft.allowedJobIds),
    sortedIds(draft.allowedCustomerIds),
    draft.createdAt,
    draft.expiresAt,
  ].join('\n');
  return createHmac('sha256', secret()).update(body).digest('hex');
}

function seal(draft: Omit<VoiceConversation, 'signature'>): VoiceConversation {
  return { ...draft, signature: signConversation(draft) };
}

export function normalizeVoiceConversation(conversation: VoiceConversation): VoiceConversation {
  return {
    ...conversation,
    listScope: conversation.listScope ?? null,
    allowedJobIds: conversation.allowedJobIds ?? [],
    allowedCustomerIds: conversation.allowedCustomerIds ?? [],
  };
}

export function verifyVoiceConversation(conversation: VoiceConversation): 'ok' | 'expired' | 'invalid' {
  conversation = normalizeVoiceConversation(conversation);
  const expected = signConversation(conversation);
  const a = Buffer.from(expected);
  const b = Buffer.from(conversation.signature || '');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return 'invalid';
  if (Date.parse(conversation.expiresAt) <= Date.now()) return 'expired';
  return 'ok';
}

/** Test helper. Re-signs a conversation that is already past its expiry. */
export function expireVoiceConversation(conversation: VoiceConversation): VoiceConversation {
  return seal({
    ...conversation,
    expiresAt: new Date(Date.now() - 1000).toISOString(),
    conversationStatus: 'AWAITING_INPUT',
    listScope: conversation.listScope,
    allowedJobIds: conversation.allowedJobIds,
    allowedCustomerIds: conversation.allowedCustomerIds,
  });
}

function localize(messages: Question): string {
  const lang = getSettings().response_language;
  return messages[lang] || messages.hinglish;
}

function question(
  action: VoiceQuickAction,
  pending: VoicePendingQuestion | null,
  slots: VoiceConversationSlots,
  detail?: string,
): Question {
  const name = slots.customerName || 'customer';
  if (detail === 'missing-customer') {
    return {
      hinglish: `"${name}" naam ka customer nahi mila. Sahi naam batayein.`,
      hi: `"${name}" नाम का ग्राहक नहीं मिला। सही नाम बताएं।`,
      mr: `"${name}" नावाचा ग्राहक सापडला नाही. योग्य नाव सांगा.`,
      en: `No customer named "${name}" was found. Please say the name again.`,
    };
  }
  if (detail === 'ambiguous-customer') {
    return {
      hinglish: `"${name}" se kai customers match huye. Pura naam batayein.`,
      hi: `"${name}" से कई ग्राहक मिले। पूरा नाम बताएं।`,
      mr: `"${name}" शी काही ग्राहक जुळले. पूर्ण नाव सांगा.`,
      en: `More than one customer matches "${name}". Please say the full name.`,
    };
  }
  if (detail === 'no-job') {
    return {
      hinglish: `${name} ka koi matching job nahi mila.`,
      hi: `${name} का कोई मिलता काम नहीं मिला।`,
      mr: `${name} यांचे जुळणारे काम सापडले नाही.`,
      en: `No matching job was found for ${name}.`,
    };
  }
  if (pending === 'SERVICE') {
    return {
      hinglish: 'Kya repair karna hai?',
      hi: 'क्या रिपेयर करना है?',
      mr: 'कोणती दुरुस्ती करायची आहे?',
      en: 'What should be repaired?',
    };
  }
  if (pending === 'AMOUNT') {
    return {
      hinglish: `${name} ne kitna diya?`,
      hi: `${name} ने कितना दिया?`,
      mr: `${name} यांनी किती दिले?`,
      en: `How much did ${name} pay?`,
    };
  }
  if (pending === 'JOB') {
    const hint = detail || 'job';
    return {
      hinglish: `${name} ke kai jobs hain (${hint}). Kaunsa job?`,
      hi: `${name} के कई जॉब हैं (${hint})। कौन सा जॉब?`,
      mr: `${name} यांची अनेक कामे आहेत (${hint}). कोणते काम?`,
      en: `${name} has several jobs (${hint}). Which one?`,
    };
  }
  if (action === 'MARK_JOB_COMPLETE' && pending === 'PICK_LIST') {
    if (detail === 'open_jobs') {
      return {
        hinglish: 'Aaj koi job schedule nahi hai. Ye pending jobs complete mark kar sakte hain. Kiska kaam complete hua?',
        hi: 'आज कोई जॉब शेड्यूल नहीं है। ये पेंडिंग जॉब पूरी मार्क कर सकते हैं। किसका काम पूरा हुआ?',
        mr: 'आज कोणतेही काम शेड्यूल नाही. ही प्रलंबित कामे पूर्ण मार्क करू शकता. कोणाचे काम पूर्ण झाले?',
        en: 'No jobs are scheduled for today. You can mark these pending jobs complete. Whose work is done?',
      };
    }
    if (detail === 'not-in-list') {
      return {
        hinglish: 'Ye customer aaj ki list mein nahi hai. List se choose karein ya "dusre jobs" boliye.',
        hi: 'यह ग्राहक आज की सूची में नहीं है। सूची से चुनें या दूसरे जॉब देखें।',
        mr: 'हा ग्राहक आजच्या यादीत नाही. यादीतून निवडा किंवा इतर कामे पाहा.',
        en: 'That customer is not on today\'s list. Pick from the list or say "show other jobs".',
      };
    }
    if (detail === 'empty-today') {
      return {
        hinglish: 'Aaj ke liye koi incomplete job nahi mila.',
        hi: 'आज के लिए कोई अधूरा जॉब नहीं मिला।',
        mr: 'आजसाठी कोणतेही अपूर्ण काम सापडले नाही.',
        en: 'No incomplete jobs were found for today.',
      };
    }
    return {
      hinglish: 'Aaj jinke jobs due hain, unki list neeche hai. Kiska kaam complete hua?',
      hi: 'आज जिनके जॉब ड्यू हैं, उनकी सूची नीचे है। किसका काम पूरा हुआ?',
      mr: 'आज ज्यांचे काम ड्यू आहेत त्यांची यादी खाली आहे. कोणाचे काम पूर्ण झाले?',
      en: 'Here are the customers with jobs due today. Whose work have you completed?',
    };
  }
  if (action === 'RECORD_PAYMENT' && pending === 'PICK_LIST') {
    if (detail === 'not-in-list') {
      return {
        hinglish: 'Ye customer pending-payment list mein nahi hai. Neeche ki list se choose karein.',
        hi: 'यह ग्राहक बाकी पेमेंट सूची में नहीं है। नीचे की सूची से चुनें।',
        mr: 'हा ग्राहक बाकी पेमेंट यादीत नाही. खालील यादीतून निवडा.',
        en: 'That customer is not on the pending-payment list. Please choose from the list below.',
      };
    }
    return {
      hinglish: 'In customers ka payment baaki hai. Kis customer ne payment diya?',
      hi: 'इन ग्राहकों का पेमेंट बाकी है। किस ग्राहक ने पेमेंट दिया?',
      mr: 'या ग्राहकांचे पेमेंट बाकी आहे. कोणत्या ग्राहकाने पेमेंट दिले?',
      en: 'These customers have pending payments. Whose payment did you receive?',
    };
  }
  if (action === 'MARK_JOB_COMPLETE') {
    return {
      hinglish: 'Kis customer ka job complete mark karna hai?',
      hi: 'किस ग्राहक का काम पूरा मार्क करना है?',
      mr: 'कोणत्या ग्राहकाचे काम पूर्ण मार्क करायचे?',
      en: 'Whose job would you like to mark complete?',
    };
  }
  if (action === 'RECORD_PAYMENT') {
    return {
      hinglish: 'Kaunse customer ne payment diya, aur kitna?',
      hi: 'किस ग्राहक ने पेमेंट दिया, और कितना?',
      mr: 'कोणत्या ग्राहकाने पेमेंट दिले, आणि किती?',
      en: 'Which customer paid, and how much?',
    };
  }
  if (action === 'CHECK_BALANCE') {
    return {
      hinglish: 'Kis customer ka balance check karna hai?',
      hi: 'किस ग्राहक का बैलेंस देखना है?',
      mr: 'कोणत्या ग्राहकाची शिल्लक पाहायची आहे?',
      en: "Which customer's balance should I check?",
    };
  }
  return {
    hinglish: 'Ye job kis customer ke liye hai?',
    hi: 'यह जॉब किस ग्राहक के लिए है?',
    mr: 'हे काम कोणत्या ग्राहकासाठी आहे?',
    en: 'Who is this job for?',
  };
}

function missingFor(action: VoiceQuickAction, slots: VoiceConversationSlots): string[] {
  const missing: string[] = [];
  if (action === 'LIST_PENDING_PAYMENTS') return missing;
  if (!slots.customerId && !slots.customerName) missing.push('customerName');
  else if (!slots.customerId && action !== 'CREATE_JOB') missing.push('customerName');
  if (action === 'CREATE_JOB' && !slots.service) missing.push('service');
  if (action === 'RECORD_PAYMENT' && !slots.amount) missing.push('amount');
  if ((action === 'MARK_JOB_COMPLETE' || action === 'RECORD_PAYMENT') && slots.customerId && !slots.jobId && slots.service === undefined) {
    // job is optional until matching says otherwise
  }
  return missing;
}

function nextQuestion(action: VoiceQuickAction, slots: VoiceConversationSlots): VoicePendingQuestion | null {
  if (action === 'LIST_PENDING_PAYMENTS') return null;
  if (action === 'MARK_JOB_COMPLETE' || action === 'RECORD_PAYMENT') return 'PICK_LIST';
  if (!slots.customerName || (action !== 'CREATE_JOB' && !slots.customerId)) return 'CUSTOMER_NAME';
  if (action === 'CREATE_JOB' && !slots.service) return 'SERVICE';
  return null;
}

function issue(partial: {
  activeAction: VoiceQuickAction;
  pendingQuestion: VoicePendingQuestion | null;
  collectedSlots: VoiceConversationSlots;
  missingSlots: string[];
  conversationStatus: VoiceConversationStatus;
  activeCustomerId?: number | null;
  activeJobId?: number | null;
  activeDraftId?: string | null;
  listScope?: VoiceListScope | null;
  allowedJobIds?: number[];
  allowedCustomerIds?: number[];
  createdAt?: string;
}): VoiceConversation {
  const createdAt = partial.createdAt ?? new Date().toISOString();
  return seal({
    conversationId: randomUUID(),
    activeAction: partial.activeAction,
    pendingQuestion: partial.pendingQuestion,
    collectedSlots: partial.collectedSlots,
    missingSlots: partial.missingSlots,
    activeCustomerId: partial.activeCustomerId ?? partial.collectedSlots.customerId ?? null,
    activeJobId: partial.activeJobId ?? partial.collectedSlots.jobId ?? null,
    activeDraftId: partial.activeDraftId ?? null,
    conversationStatus: partial.conversationStatus,
    listScope: partial.listScope ?? null,
    allowedJobIds: partial.allowedJobIds ?? [],
    allowedCustomerIds: partial.allowedCustomerIds ?? [],
    createdAt,
    expiresAt: new Date(Date.parse(createdAt) + CONVERSATION_TTL_MS).toISOString(),
  });
}

function reissue(current: VoiceConversation, patch: Partial<VoiceConversation> & { collectedSlots?: VoiceConversationSlots }): VoiceConversation {
  const collectedSlots = patch.collectedSlots ?? current.collectedSlots;
  const next: Omit<VoiceConversation, 'signature'> = {
    conversationId: current.conversationId,
    activeAction: current.activeAction,
    pendingQuestion: patch.pendingQuestion === undefined ? current.pendingQuestion : patch.pendingQuestion,
    collectedSlots,
    missingSlots: patch.missingSlots ?? missingFor(current.activeAction, collectedSlots),
    activeCustomerId: patch.activeCustomerId === undefined ? collectedSlots.customerId ?? current.activeCustomerId ?? null : patch.activeCustomerId,
    activeJobId: patch.activeJobId === undefined ? collectedSlots.jobId ?? current.activeJobId ?? null : patch.activeJobId,
    activeDraftId: patch.activeDraftId === undefined ? current.activeDraftId ?? null : patch.activeDraftId,
    conversationStatus: patch.conversationStatus ?? current.conversationStatus,
    listScope: patch.listScope === undefined ? current.listScope : patch.listScope,
    allowedJobIds: patch.allowedJobIds ?? current.allowedJobIds,
    allowedCustomerIds: patch.allowedCustomerIds ?? current.allowedCustomerIds,
    createdAt: current.createdAt,
    expiresAt: current.expiresAt,
  };
  return seal(next);
}

function choicesForConversation(conversation: VoiceConversation): VoiceConversationChoices | null {
  if (conversation.activeAction === 'MARK_JOB_COMPLETE' && conversation.allowedJobIds.length > 0) {
    const jobs = jobChoicesByIds(conversation.allowedJobIds);
    const kind = conversation.listScope === 'open_jobs' ? 'open_jobs' : 'today_jobs';
    return {
      kind,
      jobs: jobs.map((j) => ({
        jobId: j.jobId,
        customerId: j.customerId,
        customerName: j.customerName,
        serviceType: j.serviceType,
        appointmentDisplay: j.appointmentDisplay,
        status: j.status,
      })),
    };
  }
  if (conversation.activeAction === 'RECORD_PAYMENT' && conversation.allowedCustomerIds.length > 0) {
    return {
      kind: 'outstanding_customers',
      customers: customerChoicesByIds(conversation.allowedCustomerIds).map((c) => ({
        customerId: c.customerId,
        name: c.name,
        outstandingBalance: c.outstandingBalance,
      })),
    };
  }
  return null;
}

function beginMarkCompleteList(): ConversationStep {
  const todayCount = listTodayCompletableJobs().length;
  const { scope, jobs } = buildCompletableJobList();
  if (jobs.length === 0) {
    const conversation = issue({
      activeAction: 'MARK_JOB_COMPLETE',
      pendingQuestion: null,
      collectedSlots: {},
      missingSlots: [],
      conversationStatus: 'ANSWERED',
      listScope: 'today_jobs',
      allowedJobIds: [],
      allowedCustomerIds: [],
    });
    return {
      type: 'ask',
      conversation,
      question: question('MARK_JOB_COMPLETE', null, {}, todayCount === 0 ? 'empty-today' : 'empty-today'),
    };
  }
  const conversation = issue({
    activeAction: 'MARK_JOB_COMPLETE',
    pendingQuestion: 'PICK_LIST',
    collectedSlots: {},
    missingSlots: ['customerName'],
    conversationStatus: 'AWAITING_INPUT',
    listScope: scope,
    allowedJobIds: jobs.map((j) => j.jobId),
    allowedCustomerIds: [],
  });
  const detail = scope === 'open_jobs' ? 'open_jobs' : undefined;
  return { type: 'ask', conversation, question: question('MARK_JOB_COMPLETE', 'PICK_LIST', {}, detail) };
}

function beginPaymentList(): ConversationStep {
  const customers = listOutstandingCustomerChoices();
  if (customers.length === 0) {
    const conversation = issue({
      activeAction: 'RECORD_PAYMENT',
      pendingQuestion: null,
      collectedSlots: {},
      missingSlots: [],
      conversationStatus: 'ANSWERED',
      listScope: 'outstanding_customers',
      allowedJobIds: [],
      allowedCustomerIds: [],
    });
    return {
      type: 'ask',
      conversation,
      question: {
        hinglish: 'Abhi kisi ka payment baaki nahi hai.',
        hi: 'अभी किसी का पेमेंट बाकी नहीं है।',
        mr: 'सध्या कोणाचेही पेमेंट बाकी नाही.',
        en: 'Nobody has pending payments right now.',
      },
    };
  }
  const conversation = issue({
    activeAction: 'RECORD_PAYMENT',
    pendingQuestion: 'PICK_LIST',
    collectedSlots: {},
    missingSlots: ['customerName'],
    conversationStatus: 'AWAITING_INPUT',
    listScope: 'outstanding_customers',
    allowedJobIds: [],
    allowedCustomerIds: customers.map((c) => c.customerId),
  });
  return { type: 'ask', conversation, question: question('RECORD_PAYMENT', 'PICK_LIST', {}) };
}

export function beginVoiceQuickAction(action: VoiceQuickAction): ConversationStep {
  if (action === 'LIST_PENDING_PAYMENTS') {
    const conversation = issue({
      activeAction: action,
      pendingQuestion: null,
      collectedSlots: {},
      missingSlots: [],
      conversationStatus: 'READY',
      listScope: null,
      allowedJobIds: [],
      allowedCustomerIds: [],
    });
    return { type: 'compose', conversation, sentence: 'How many customers still have pending payment?' };
  }
  if (action === 'MARK_JOB_COMPLETE') return beginMarkCompleteList();
  if (action === 'RECORD_PAYMENT') return beginPaymentList();
  const slots: VoiceConversationSlots = {};
  const pending = nextQuestion(action, slots);
  const conversation = issue({
    activeAction: action,
    pendingQuestion: pending,
    collectedSlots: slots,
    missingSlots: missingFor(action, slots),
    conversationStatus: 'AWAITING_INPUT',
  });
  return { type: 'ask', conversation, question: question(action, pending, slots) };
}

function cleanUtterance(normalized: string): string {
  return normalized.replace(/[.?!।]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function isNameOnly(text: string, nlp: ConversationExtractors): boolean {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 3) return false;
  return tokens.every((token) => nlp.isPlausiblePersonToken(token));
}

function isExplicitReplacement(normalized: string, action: VoiceQuickAction): boolean {
  const lower = normalized.toLowerCase();
  const creating = isExplicitJobCreate(lower);
  const completing = /\b(complete|completed|khatam|ho gaya|ho gayi|ho gya)\b/.test(lower) && /\b(kaam|job|work|task)\b/.test(lower);
  const paying = /\b(paid|diye|diya|payment)\b/.test(lower) && /\d/.test(lower) && /\b(record|paid|diye|diya)\b/.test(lower);
  const whoOwes = /\b(who owes|kitne customers|how many customers)\b/.test(lower);
  const balance =
    /\b(how much|kitna|balance|baaki|pending|owes|owe)\b/.test(lower) &&
    /\b(payment|customer|customers|balance|paisa|paise)\b/.test(lower) &&
    !/\d{2,}/.test(lower);
  if (action === 'CREATE_JOB') return completing || paying || whoOwes || balance;
  if (action === 'MARK_JOB_COMPLETE') return creating || paying || whoOwes || balance;
  if (action === 'RECORD_PAYMENT') return creating || completing || whoOwes || balance;
  if (action === 'CHECK_BALANCE') return creating || completing || paying || whoOwes;
  return creating || completing || paying || balance;
}

export type ReadSlotsResult =
  | { kind: 'ok'; slots: VoiceConversationSlots }
  | { kind: 'ambiguous' }
  | { kind: 'moneyClarify'; low: number; high: number };

function applySlotMoney(
  text: string,
  current: VoiceConversation,
  slots: VoiceConversationSlots,
  nlp: ConversationExtractors,
): ReadSlotsResult | null {
  const wantsPayment = current.activeAction === 'RECORD_PAYMENT' || current.pendingQuestion === 'AMOUNT';
  const wantsEstimate = current.activeAction === 'CREATE_JOB' || current.pendingQuestion === 'APPOINTMENT';
  if (!wantsPayment && !wantsEstimate) return null;

  const field = wantsPayment && !wantsEstimate ? 'payment' : wantsEstimate && !wantsPayment ? 'estimate' : 'any';
  const prior = wantsPayment ? slots.amount : slots.estimatedCost;
  const normalized = nlp.normalize(text);
  const { amount, clarify } = extractCorrectedMoneyAmount(normalized, { field, priorValue: prior });
  if (clarify) return { kind: 'moneyClarify', low: clarify.low, high: clarify.high };
  if (amount != null && amount > 0) {
    if (wantsPayment || field === 'any') slots.amount = amount;
    if (wantsEstimate || field === 'any') slots.estimatedCost = amount;
    return null;
  }
  const amounts = nlp.extractAmounts(text);
  const fallback = wantsPayment ? amounts.paymentAmount || amounts.anyAmount : amounts.estimatedCost || amounts.anyAmount;
  if (fallback && fallback > 0) {
    if (wantsPayment) slots.amount = fallback;
    if (wantsEstimate) slots.estimatedCost = fallback;
  }
  return null;
}

function readSlots(text: string, current: VoiceConversation, nlp: ConversationExtractors): ReadSlotsResult {
  const slots: VoiceConversationSlots = { ...current.collectedSlots };
  if (current.pendingQuestion === 'JOB') {
    const service = nlp.extractService(text);
    if (service) {
      slots.service = service;
      delete slots.jobId;
    }
    return { kind: 'ok', slots };
  }

  const nameIs = text.match(/\b(?:the\s+)?(?:customer\s+)?name\s+is\s+(.+)/i);
  if (nameIs) {
    const raw = sliceBeforeNextFieldCue(nameIs[1]);
    const ext = nlp.extractCustomerName(`name is ${raw}`);
    if (ext.ambiguous) return { kind: 'ambiguous' };
    if (ext.name) {
      slots.customerName = ext.name;
      delete slots.customerId;
      delete slots.jobId;
    }
  } else {
    const nameHit = nlp.extractCustomerName(text);
    if (nameHit.ambiguous) return { kind: 'ambiguous' };
    let spokenName = nameHit.name;
    if (!spokenName && (current.pendingQuestion === 'CUSTOMER_NAME' || current.pendingQuestion === null) && isNameOnly(text, nlp)) {
      spokenName = nlp.titleCase(text);
    }
    if (spokenName && spokenName.toLowerCase() !== (slots.customerName || '').toLowerCase()) {
      slots.customerName = spokenName;
      delete slots.customerId;
      delete slots.jobId;
    } else if (spokenName) {
      slots.customerName = spokenName;
    }
  }

  const service = nlp.extractService(text);
  if (service) {
    slots.service = service;
    delete slots.jobId;
  }

  const moneyResult = applySlotMoney(text, current, slots, nlp);
  if (moneyResult) return moneyResult;

  if (current.activeAction === 'CREATE_JOB') {
    const appt = nlp.extractAppointment(text);
    if (appt.appointmentAt) slots.appointmentPhrase = text;
  }
  return { kind: 'ok', slots };
}

function openJobs(customerId: number) {
  return listJobs({ customerId }).filter((job) => job.status !== 'Cancelled' && job.status !== 'Completed');
}

function jobsMatching(customerId: number, service?: string) {
  const jobs = openJobs(customerId);
  if (!service) return jobs;
  const hint = service.toLowerCase();
  return jobs.filter((job) => {
    const label = job.service_type.toLowerCase();
    return label === hint || label.includes(hint) || hint.includes(label);
  });
}

function resolveExistingCustomer(slots: VoiceConversationSlots): 'ok' | 'missing' | 'ambiguous' | 'none' {
  if (!slots.customerName) return 'missing';
  const matches = findCustomersByNameForVoice(slots.customerName);
  if (matches.length === 0) return 'none';
  if (matches.length > 1) return 'ambiguous';
  slots.customerId = matches[0].id;
  slots.customerName = matches[0].name;
  return 'ok';
}

function composeSentence(action: VoiceQuickAction, slots: VoiceConversationSlots): string {
  const name = slots.customerName || '';
  if (action === 'CREATE_JOB') {
    const parts = [`Add a ${slots.service} job for ${name}.`];
    if (slots.appointmentPhrase) parts.push(slots.appointmentPhrase);
    if (slots.estimatedCost) parts.push(`Estimate ${slots.estimatedCost} rupees.`);
    return parts.join(' ');
  }
  if (action === 'MARK_JOB_COMPLETE') {
    return slots.service ? `${name} ka ${slots.service} kaam complete kar do` : `${name} ka kaam complete kar do`;
  }
  if (action === 'RECORD_PAYMENT') {
    return `${name} ne ${slots.amount} rupaye diye`;
  }
  if (action === 'CHECK_BALANCE') {
    return `${name} ka kitna payment baaki hai?`;
  }
  return 'How many customers still have pending payment?';
}

function ask(current: VoiceConversation, slots: VoiceConversationSlots, pending: VoicePendingQuestion, detail?: string): ConversationStep {
  const conversation = reissue(current, {
    collectedSlots: slots,
    pendingQuestion: pending,
    conversationStatus: 'AWAITING_INPUT',
    missingSlots: missingFor(current.activeAction, slots).concat(pending === 'JOB' ? ['jobId'] : []),
    activeCustomerId: slots.customerId ?? null,
    activeJobId: slots.jobId ?? null,
    activeDraftId: null,
  });
  return { type: 'ask', conversation, question: question(current.activeAction, pending, slots, detail) };
}

function applySlotsFromJobChoice(current: VoiceConversation, job: QuickActionJobChoice): VoiceConversationSlots {
  return {
    ...current.collectedSlots,
    customerId: job.customerId,
    customerName: job.customerName,
    service: job.serviceType,
    jobId: job.jobId,
  };
}

function applySlotsFromCustomerChoice(current: VoiceConversation, customer: QuickActionCustomerChoice): VoiceConversationSlots {
  return {
    ...current.collectedSlots,
    customerId: customer.customerId,
    customerName: customer.name,
    jobId: undefined,
    amount: undefined,
  };
}

export function applyConversationListSelection(
  current: VoiceConversation,
  selection: { jobId?: number; customerId?: number },
): Exclude<ConversationStep, { type: 'fresh' }> | null {
  const verdict = verifyVoiceConversation(current);
  if (verdict !== 'ok' || current.conversationStatus !== 'AWAITING_INPUT') {
    return { type: 'expired' } as const;
  }

  if (current.activeAction === 'MARK_JOB_COMPLETE' && selection.jobId) {
    if (!current.allowedJobIds.includes(selection.jobId)) return null;
    const job = revalidateJobForCompletion(selection.jobId);
    if (!job) return null;
    const slots = applySlotsFromJobChoice(current, job);
    const conversation = reissue(current, {
      collectedSlots: slots,
      pendingQuestion: null,
      conversationStatus: 'READY',
      missingSlots: [],
      activeCustomerId: slots.customerId ?? null,
      activeJobId: slots.jobId ?? null,
    });
    return { type: 'compose', conversation, sentence: composeSentence('MARK_JOB_COMPLETE', slots) };
  }

  if (current.activeAction === 'RECORD_PAYMENT' && selection.customerId) {
    if (!current.allowedCustomerIds.includes(selection.customerId)) return null;
    const customer = revalidateCustomerForPayment(selection.customerId);
    if (!customer) return null;
    const slots = applySlotsFromCustomerChoice(current, {
      customerId: customer.id,
      name: customer.name,
      outstandingBalance: customer.outstanding_balance,
    });
    return ask(current, slots, 'AMOUNT') as Exclude<ConversationStep, { type: 'fresh' }>;
  }

  return null;
}

function inferPendingForCorrection(current: VoiceConversation, normalized: string): VoicePendingQuestion | null {
  if (isGeneralCorrectionPhrase(normalized)) {
    if (current.activeAction === 'RECORD_PAYMENT' || current.collectedSlots.amount != null) return 'AMOUNT';
    if (current.activeAction === 'CREATE_JOB' && (current.collectedSlots.estimatedCost != null || /\b(estimate|cost|amount)\b/i.test(normalized))) {
      return current.pendingQuestion;
    }
    if (/\b(name|naam|customer)\b/i.test(normalized)) return 'CUSTOMER_NAME';
    if (/\b(appointment|time|baje|pm|am)\b/i.test(normalized)) return 'APPOINTMENT';
  }
  return current.pendingQuestion;
}

function continueReadyConversation(
  transcript: string,
  current: VoiceConversation,
  nlp: ConversationExtractors,
): ConversationStep {
  const normalized = cleanUtterance(nlp.normalize(transcript));
  if (!normalized) {
    return {
      type: 'compose',
      conversation: current,
      sentence: composeSentence(current.activeAction, current.collectedSlots),
    };
  }
  if (isDraftCancelUtterance(normalized)) return { type: 'cancelled', action: current.activeAction };
  if (isExplicitReplacement(normalized, current.activeAction) && !isGeneralCorrectionPhrase(normalized)) {
    return { type: 'fresh' };
  }

  const pendingHint = inferPendingForCorrection(current, normalized);
  const read = readSlots(normalized, { ...current, pendingQuestion: pendingHint }, nlp);
  if (read.kind === 'ambiguous') {
    return ask(
      current,
      { ...current.collectedSlots },
      'CUSTOMER_NAME',
      'ambiguous-customer',
    );
  }
  if (read.kind === 'moneyClarify') {
    const lang = getSettings().response_language;
    const conversation = reissue(current, {
      conversationStatus: 'AWAITING_INPUT',
      pendingQuestion: 'AMOUNT',
    });
    return {
      type: 'ask',
      conversation,
      question: {
        hinglish: `₹${read.low} ya ₹${read.high}?`,
        hi: `₹${read.low} या ₹${read.high}?`,
        mr: `₹${read.low} की ₹${read.high}?`,
        en: `Did you mean ₹${read.low} or ₹${read.high}?`,
      },
    };
  }

  const slots = read.slots;
  const action = current.activeAction;

  if (action === 'CREATE_JOB') {
    if (!slots.customerName) return ask(current, slots, 'CUSTOMER_NAME');
    if (!slots.service) return ask(current, slots, 'SERVICE');
  } else if (action !== 'LIST_PENDING_PAYMENTS') {
    if (!slots.customerName && !slots.customerId) return ask(current, slots, 'CUSTOMER_NAME');
    const customer = resolveExistingCustomer(slots);
    if (customer === 'none') return ask(current, slots, 'CUSTOMER_NAME', 'missing-customer');
    if (customer === 'ambiguous') return ask(current, slots, 'CUSTOMER_NAME', 'ambiguous-customer');
  }

  if (action === 'RECORD_PAYMENT' && !slots.amount) {
    return ask(current, slots, 'AMOUNT');
  }

  const conversation = reissue(current, {
    collectedSlots: slots,
    pendingQuestion: null,
    conversationStatus: 'READY',
    missingSlots: [],
    activeCustomerId: slots.customerId ?? current.activeCustomerId ?? null,
    activeJobId: slots.jobId ?? current.activeJobId ?? null,
    activeDraftId: null,
  });
  return { type: 'compose', conversation, sentence: composeSentence(action, slots) };
}

export function continueVoiceConversation(
  transcript: string,
  current: VoiceConversation,
  nlp: ConversationExtractors,
): ConversationStep {
  const verdict = verifyVoiceConversation(current);
  if (verdict !== 'ok') return { type: 'expired' };
  if (current.conversationStatus === 'READY') {
    return continueReadyConversation(transcript, current, nlp);
  }
  if (current.conversationStatus !== 'AWAITING_INPUT') return { type: 'expired' };

  const normalized = cleanUtterance(nlp.normalize(transcript));
  if (!normalized) {
    const pending = current.pendingQuestion || (current.allowedJobIds.length || current.allowedCustomerIds.length ? 'PICK_LIST' : 'CUSTOMER_NAME');
    return ask(current, current.collectedSlots, pending);
  }
  if (isDraftCancelUtterance(normalized)) return { type: 'cancelled', action: current.activeAction };
  if (isExplicitReplacement(normalized, current.activeAction)) return { type: 'fresh' };

  if (
    current.activeAction === 'MARK_JOB_COMPLETE' &&
    wantsShowOtherJobs(normalized) &&
    current.listScope === 'today_jobs'
  ) {
    const jobs = listOpenCompletableJobs();
    if (jobs.length === 0) {
      return ask(current, current.collectedSlots, 'PICK_LIST', 'empty-today');
    }
    const conversation = reissue(current, {
      listScope: 'open_jobs',
      allowedJobIds: jobs.map((j) => j.jobId),
      collectedSlots: {},
      pendingQuestion: 'PICK_LIST',
      conversationStatus: 'AWAITING_INPUT',
      missingSlots: ['customerName'],
      activeCustomerId: null,
      activeJobId: null,
    });
    return {
      type: 'ask',
      conversation,
      question: question('MARK_JOB_COMPLETE', 'PICK_LIST', {}, 'open_jobs'),
    };
  }

  if (wantsSelectionCorrection(normalized)) {
    const cleared: VoiceConversationSlots = { ...current.collectedSlots };
    delete cleared.customerId;
    delete cleared.customerName;
    delete cleared.jobId;
    delete cleared.service;
    delete cleared.amount;
    const pending: VoicePendingQuestion =
      current.pendingQuestion === 'AMOUNT' && current.allowedCustomerIds.length > 0 ? 'PICK_LIST' : current.pendingQuestion || 'PICK_LIST';
    return ask(current, cleared, pending);
  }

  if (current.pendingQuestion === 'PICK_LIST' && current.activeAction === 'MARK_JOB_COMPLETE') {
    const choices = jobChoicesByIds(current.allowedJobIds);
    const matched = matchJobsInChoices(normalized, choices);
    if (matched.kind === 'one') {
      const slots = applySlotsFromJobChoice(current, matched.job);
      const conversation = reissue(current, {
        collectedSlots: slots,
        pendingQuestion: null,
        conversationStatus: 'READY',
        missingSlots: [],
        activeCustomerId: slots.customerId ?? null,
        activeJobId: slots.jobId ?? null,
      });
      return { type: 'compose', conversation, sentence: composeSentence('MARK_JOB_COMPLETE', slots) };
    }
    if (matched.kind === 'many') {
      const hint = matched.jobs
        .slice(0, 4)
        .map((j) => j.serviceType)
        .join(', ');
      const slots = {
        ...current.collectedSlots,
        customerId: matched.jobs[0].customerId,
        customerName: matched.jobs[0].customerName,
      };
      return ask(current, slots, 'JOB', hint);
    }
    return ask(current, current.collectedSlots, 'PICK_LIST', 'not-in-list');
  }

  if (current.pendingQuestion === 'PICK_LIST' && current.activeAction === 'RECORD_PAYMENT') {
    const choices = customerChoicesByIds(current.allowedCustomerIds);
    const matched = matchCustomersInChoices(normalized, choices);
    if (matched.kind === 'one') {
      const slots = applySlotsFromCustomerChoice(current, matched.customer);
      return ask(current, slots, 'AMOUNT');
    }
    if (matched.kind === 'many') {
      return ask(current, { ...current.collectedSlots, customerName: normalized, customerId: undefined }, 'CUSTOMER_NAME', 'ambiguous-customer');
    }
    return ask(current, current.collectedSlots, 'PICK_LIST', 'not-in-list');
  }

  if (current.activeAction === 'CHECK_BALANCE' && /\b(all|sab|sabhi|sabke|everyone|saare|sare)\b/i.test(normalized)) {
    const conversation = reissue(current, {
      pendingQuestion: null,
      conversationStatus: 'READY',
      missingSlots: [],
    });
    return { type: 'compose', conversation, sentence: 'How many customers still have pending payment?' };
  }

  const read = readSlots(normalized, current, nlp);
  if (read.kind === 'ambiguous') {
    return ask(current, { ...current.collectedSlots, customerName: normalized, customerId: undefined, jobId: undefined }, 'CUSTOMER_NAME', 'ambiguous-customer');
  }
  if (read.kind === 'moneyClarify') {
    const conversation = reissue(current, { conversationStatus: 'AWAITING_INPUT', pendingQuestion: 'AMOUNT' });
    return {
      type: 'ask',
      conversation,
      question: {
        hinglish: `₹${read.low} ya ₹${read.high}?`,
        hi: `₹${read.low} या ₹${read.high}?`,
        mr: `₹${read.low} की ₹${read.high}?`,
        en: `Did you mean ₹${read.low} or ₹${read.high}?`,
      },
    };
  }
  const slots = read.slots;
  const action = current.activeAction;

  if (
    current.pendingQuestion === 'JOB' &&
    action === 'MARK_JOB_COMPLETE' &&
    slots.customerId &&
    current.allowedJobIds.length > 0
  ) {
    const pool = jobChoicesByIds(current.allowedJobIds).filter((j) => j.customerId === slots.customerId);
    const matched = matchJobsInChoices(normalized, pool);
    if (matched.kind === 'one') {
      const merged = applySlotsFromJobChoice(current, matched.job);
      const conversation = reissue(current, {
        collectedSlots: merged,
        pendingQuestion: null,
        conversationStatus: 'READY',
        missingSlots: [],
        activeCustomerId: merged.customerId ?? null,
        activeJobId: merged.jobId ?? null,
      });
      return { type: 'compose', conversation, sentence: composeSentence('MARK_JOB_COMPLETE', merged) };
    }
    if (matched.kind === 'many') {
      const hint = matched.jobs.map((j) => j.serviceType).join(', ');
      return ask(current, slots, 'JOB', hint);
    }
  }

  if (action !== 'CREATE_JOB' && action !== 'LIST_PENDING_PAYMENTS') {
    if (!slots.customerName) {
      return ask(current, slots, 'CUSTOMER_NAME');
    }
    const customer = resolveExistingCustomer(slots);
    if (customer === 'none') return ask(current, slots, 'CUSTOMER_NAME', 'missing-customer');
    if (customer === 'ambiguous') return ask(current, slots, 'CUSTOMER_NAME', 'ambiguous-customer');
  }

  if (action === 'CREATE_JOB') {
    if (!slots.customerName) return ask(current, slots, 'CUSTOMER_NAME');
    if (!slots.service) return ask(current, slots, 'SERVICE');
  }

  if (action === 'RECORD_PAYMENT' && !slots.amount) {
    return ask(current, slots, 'AMOUNT');
  }

  if (action === 'MARK_JOB_COMPLETE' && slots.customerId) {
    const inList = slots.jobId && current.allowedJobIds.includes(slots.jobId);
    if (inList) {
      const valid = revalidateJobForCompletion(slots.jobId!);
      if (!valid) return ask(current, slots, 'PICK_LIST', 'not-in-list');
    } else {
      const listJobs = jobChoicesByIds(current.allowedJobIds).filter((j) => j.customerId === slots.customerId);
      const matched = matchJobsInChoices(normalized, listJobs.length ? listJobs : jobChoicesByIds(current.allowedJobIds));
      if (matched.kind === 'one') {
        Object.assign(slots, applySlotsFromJobChoice(current, matched.job));
      } else if (matched.kind === 'many') {
        const hint = matched.jobs.map((j) => j.serviceType).join(', ');
        return ask(current, slots, 'JOB', hint);
      } else {
        const matchedGlobal = jobsMatching(slots.customerId, slots.service);
        if (current.allowedJobIds.length > 0) return ask(current, slots, 'PICK_LIST', 'not-in-list');
        if (slots.service && matchedGlobal.length === 0) return ask(current, slots, 'JOB', 'no-job');
        if (matchedGlobal.length > 1 && !slots.jobId) {
          const hint = matchedGlobal.slice(0, 4).map((job) => job.service_type).join(', ');
          return ask(current, slots, 'JOB', hint);
        }
        if (matchedGlobal.length === 1) slots.jobId = matchedGlobal[0].id;
      }
    }
  }

  if (action === 'RECORD_PAYMENT' && slots.customerId && !slots.amount) {
    return ask(current, slots, 'AMOUNT');
  }

  if (action === 'RECORD_PAYMENT' && slots.customerId && slots.amount) {
    if (current.allowedCustomerIds.length > 0 && !current.allowedCustomerIds.includes(slots.customerId)) {
      return ask(current, slots, 'PICK_LIST', 'not-in-list');
    }
    const refreshed = revalidateCustomerForPayment(slots.customerId);
    if (!refreshed) {
      return ask(current, slots, 'PICK_LIST', 'not-in-list');
    }
    slots.customerName = refreshed.name;
  }

  const conversation = reissue(current, {
    collectedSlots: slots,
    pendingQuestion: null,
    conversationStatus: 'READY',
    missingSlots: [],
    activeCustomerId: slots.customerId ?? null,
    activeJobId: slots.jobId ?? null,
    activeDraftId: null,
  });
  return { type: 'compose', conversation, sentence: composeSentence(action, slots) };
}

export function syncVoiceConversation(
  current: VoiceConversation,
  result: Pick<ParsedVoiceCommand, 'needsClarification' | 'requiresConfirmation' | 'missingFields' | 'extracted' | 'queryResult' | 'updateDraft'>,
): VoiceConversation {
  const slots: VoiceConversationSlots = {
    ...current.collectedSlots,
    customerName: result.extracted.customerName || current.collectedSlots.customerName,
    customerId: result.extracted.customerId ?? current.collectedSlots.customerId,
    service: result.extracted.service || current.collectedSlots.service,
    jobId: result.extracted.jobId ?? current.collectedSlots.jobId,
    amount: result.extracted.paymentAmount ?? current.collectedSlots.amount,
    estimatedCost: result.extracted.estimatedCost ?? current.collectedSlots.estimatedCost,
  };
  if (result.queryResult && !result.requiresConfirmation && !result.needsClarification) {
    return reissue(current, {
      collectedSlots: slots,
      pendingQuestion: null,
      missingSlots: [],
      conversationStatus: 'ANSWERED',
      activeCustomerId: slots.customerId ?? null,
      activeJobId: slots.jobId ?? null,
      activeDraftId: null,
    });
  }
  if (result.requiresConfirmation && !result.needsClarification) {
    return reissue(current, {
      collectedSlots: slots,
      pendingQuestion: null,
      missingSlots: [],
      conversationStatus: 'READY',
      activeCustomerId: slots.customerId ?? null,
      activeJobId: slots.jobId ?? null,
      activeDraftId: result.updateDraft?.draftId ?? null,
    });
  }
  const pending: VoicePendingQuestion | null = result.missingFields.includes('jobId')
    ? 'JOB'
    : result.missingFields.includes('amount')
      ? 'AMOUNT'
      : result.missingFields.includes('service')
        ? 'SERVICE'
        : result.missingFields.includes('appointmentAt') ||
            result.missingFields.includes('appointment') ||
            result.missingFields.includes('appointmentPhrase')
          ? 'APPOINTMENT'
          : result.missingFields.includes('customerName') || result.missingFields.includes('customerId')
            ? 'CUSTOMER_NAME'
            : current.pendingQuestion;
  return reissue(current, {
    collectedSlots: slots,
    pendingQuestion: pending,
    missingSlots: result.missingFields,
    conversationStatus: 'AWAITING_INPUT',
    activeCustomerId: slots.customerId ?? null,
    activeJobId: null,
    activeDraftId: null,
  });
}

export function intentForQuickAction(action: VoiceQuickAction): VoiceIntent {
  if (action === 'CREATE_JOB') return 'CREATE_JOB';
  if (action === 'MARK_JOB_COMPLETE') return 'UPDATE_JOB_STATUS';
  if (action === 'RECORD_PAYMENT') return 'RECORD_PAYMENT';
  return 'CHECK_PENDING_PAYMENTS';
}

export function conversationAskCommand(step: Extract<ConversationStep, { type: 'ask' }>, transcript: string): ParsedVoiceCommand {
  const text = localize(step.question);
  const choices = choicesForConversation(step.conversation);
  const answered =
    step.conversation.conversationStatus === 'ANSWERED' &&
    (step.conversation.activeAction === 'MARK_JOB_COMPLETE' || step.conversation.activeAction === 'RECORD_PAYMENT');
  return {
    intent: intentForQuickAction(step.conversation.activeAction),
    confidence: 0.92,
    source: 'deterministic',
    transcript,
    normalizedTranscript: transcript,
    requiresConfirmation: false,
    needsClarification: !answered,
    missingFields: answered ? [] : step.conversation.missingSlots,
    clarificationQuestion: text,
    extracted: {
      customerId: step.conversation.collectedSlots.customerId,
      customerName: step.conversation.collectedSlots.customerName,
      service: step.conversation.collectedSlots.service,
      jobId: step.conversation.collectedSlots.jobId,
      paymentAmount: step.conversation.collectedSlots.amount,
      estimatedCost: step.conversation.collectedSlots.estimatedCost,
    },
    assistantReply: text,
    conversation: step.conversation,
    conversationChoices: choices,
    queryResult: answered ? { answer: text, data: { emptyList: true } } : undefined,
  };
}

export function conversationTerminalCommand(
  kind: 'expired' | 'cancelled',
  transcript: string,
  action?: VoiceQuickAction,
): ParsedVoiceCommand {
  const lang: ResponseLanguage = getSettings().response_language;
  const expired: Question = {
    hinglish: 'Ye conversation expire ho gayi. Action dubara shuru karein. Kuch save nahi hua.',
    hi: 'यह बातचीत समाप्त हो गई। क्रिया फिर से शुरू करें। कुछ सेव नहीं हुआ।',
    mr: 'ही बातमी संपली आहे. क्रिया पुन्हा सुरू करा. काही सेव्ह झाले नाही.',
    en: 'This conversation has expired. Please start the action again. Nothing was saved.',
  };
  const cancelled: Question = {
    hinglish: 'Theek hai, ye action cancel kar diya. Kuch save nahi hua.',
    hi: 'ठीक है, यह क्रिया रद्द कर दी। कुछ सेव नहीं हुआ।',
    mr: 'ठीक आहे, ही क्रिया रद्द केली. काही सेव्ह झाले नाही.',
    en: 'Okay, that action was cancelled. Nothing was saved.',
  };
  const text = (kind === 'expired' ? expired : cancelled)[lang] || expired.hinglish;
  return {
    intent: action ? intentForQuickAction(action) : 'UNKNOWN',
    confidence: 1,
    source: 'deterministic',
    transcript,
    normalizedTranscript: transcript,
    requiresConfirmation: false,
    needsClarification: kind === 'expired',
    missingFields: [],
    clarificationQuestion: kind === 'expired' ? text : undefined,
    extracted: {},
    assistantReply: text,
    conversation: null,
    actionCancelled: kind === 'cancelled',
  };
}
