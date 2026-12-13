import {
  findCustomersByName,
  findCustomersByNameForVoice,
  formatInr,
  getCustomerDetail,
  getDashboardSummary,
  getIstDateStr,
  getJobById,
  getSettings,
  listCustomers,
  listJobs,
} from './businessService.js';
import type {
  JobStatus,
  ParsedVoiceCommand,
  ResponseLanguage,
  VoiceIntent,
} from '../types.js';
import type { JobVoiceDraft } from './voiceJobDraft.js';
import { extractCustomerPhoneFromText, issueUpdateDraft } from './voiceUpdateDraft.js';
import {
  tryRevisePendingConfirmation,
  type ConfirmationRevisionContext,
} from './voicePendingConfirmation.js';
import {
  applyConversationListSelection,
  beginVoiceQuickAction,
  normalizeVoiceConversation,
  continueVoiceConversation,
  conversationAskCommand,
  conversationTerminalCommand,
  syncVoiceConversation,
  type ConversationExtractors,
  type ConversationStep,
  type VoiceConversation,
  type VoiceQuickAction,
} from './voiceConversation.js';
import {
  isDraftCancelUtterance,
  buildJobDraftFromParse,
  finalizeJobDraft,
  shouldClearDraftForNewCommand,
  tryContinueJobDraft,
  type JobDraftNlpExtractors,
} from './voiceJobDraft.js';
import {
  extractAppointmentFromText,
  hasExplicitCalendarDate,
  normalizeSpeechDateTimeTokens,
  parseVoiceClock,
  setVoiceNlpTestNow,
  type AppointmentIssue,
} from './voiceDateTime.js';
import {
  isAppointmentRescheduleRequest,
  isExistingJobUpdateRequest,
  isExplicitJobCreate,
  matchOpenJobs,
  tryInterpretAppointmentReschedule,
  tryInterpretExistingJobUpdate,
} from './voiceAppointmentReschedule.js';
import { isJobPronounReference, isWorkShiftStatement, readVoiceAction } from './voiceActionLexicon.js';
import { isCustomerPhoneUpdateRequest, tryInterpretCustomerPhoneUpdate } from './voiceCustomerUpdate.js';

export { parseVoiceClock, setVoiceNlpTestNow };

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const DEVANAGARI_PHRASE_MAP: Array<[RegExp, string]> = [
  [/ए\.?\s*सी\.?|एसी|ऐसी/g, ' AC '],
  [/टी\.?\s*वी\.?|टीवी/g, ' TV '],
  [/वॉशिंग मशीन|वाशिंग मशीन/g, ' washing machine '],
  [/फ्रिज|रेफ्रिजरेटर/g, ' fridge '],
  [/गीझर|गीजर/g, ' geyser '],
  [/इन्व्हर्टर|इनवर्टर/g, ' inverter '],
  [/पंखा|फैन/g, ' fan '],
  [/प्लंबिंग|नल/g, ' plumbing '],
  [/वायरिंग|इलेक्ट्रिकल|बिजली/g, ' electrical '],
  [/रिपेअर|रिपेयर|दुरुस्ती/g, ' repair '],
  [/सर्व्हिसिंग|सर्विसिंग|सर्विस/g, ' service '],
  [/जॉब|काम/g, ' job '],
  [/ऐड|एड|ॲड|जोडो|बनाओ/g, ' add '],
  [/करो|करा|कीजिए|करना है|करायचा आहे/g, ' karo '],
  // "कर दो" must not swallow the "दो" inside "दोपहर" (बदलकर दोपहर).
  [/कर दो(?!पहर)|कर दें/g, ' kar do '],
  [/बदलकर|बदलून|बदला|बदल दो|बदलना/g, ' badal '],
  [/पुढे/g, ' pudhe '],
  [/मागे/g, ' mage '],
  [/द्या/g, ' dya '],
  [/गुरुवारी|गुरूवारी/g, ' guruvaari '],
  [/शुक्रवारी/g, ' shukravaari '],
  [/गुरुवार|गुरूवार/g, ' guruvar '],
  [/शुक्रवार/g, ' shukravar '],
  [/सोमवार|सोमवारी/g, ' somvar '],
  [/मंगलवार|मंगळवार/g, ' mangalvar '],
  [/बुधवार/g, ' budhvar '],
  [/शनिवार/g, ' shanivar '],
  [/रविवार/g, ' ravivar '],
  [/के\s+लिए/g, ' ke liye '],
  [/के\s+नाम\s+से/g, ' ke naam se '],
  [/यांच्यासाठी|साठी/g, ' sathi '],
  [/तयार/g, ' tayar '],
  [/समय|वेळ/g, ' time '],
  [/अपॉइंटमेंट|अपॉइंटमेन्ट|मुलाकात/g, ' appointment '],
  [/एस्टिमेट|एस्टीमेट|अंदाजे|अंदाज|अनुमान|खर्च/g, ' estimate '],
  [/रुपये|रुपए|रुपया|₹/g, ' rupaye '],
  [/(?:^|\s)रु\.(?:\s|$)/g, ' rupaye '],
  [/पैसे|पैसा|पेमेंट|पेमेन्ट/g, ' payment '],
  [/कंप्लीट|कम्प्लीट|पूर्ण|खत्म/g, ' complete '],
  [/हो गया|हो गई|झालं|झाले|झाला|झाली/g, ' ho gaya '],
  [/इन प्रोग्रेस|चालू|शुरू/g, ' in progress '],
  [/कॅन्सल|कैंसल|रद्द/g, ' cancel '],
  [/सकाळी|सकाळ|सुबह/g, ' subah '],
  [/दुपारी|दोपहर/g, ' dopahar '],
  [/संध्याकाळी|सायंकाळी|शाम|रात्री|रात/g, ' sham '],
  [/उद्या|कल/g, ' kal '],
  [/परसों|परसो|पर्यां|परवा/g, ' parso '],
  [/दो\s*दिन\s*बाद/g, ' do din baad '],
  [/तीन\s*दिन\s*बाद/g, ' teen din baad '],
  [/दोन\s*दिवसांनी/g, ' do dinani '],
  [/तीन\s*दिवसांनी/g, ' teen dinani '],
  [/पुढच्या\s*आठवड्यात/g, ' next week '],
  [/दिसंबर|डिसेंबर/g, ' december '],
  [/आज/g, ' aaj '],
  [/नहीं|नाही|नही/g, ' nahi '],
  [/ऐक्चुअली|asal mein/g, ' actually '],
  [/वाजता|बजे/g, ' baje '],
  [/दिले|दिया|दिए|मिले|मिला|पेड/g, ' diye '],
  [/बाकी|बाकीचे|उधार|पेंडिंग/g, ' baaki '],
  [/कितने|कितनी|कितना|किती/g, ' kitna '],
  [/कब|कधी/g, ' kab '],
  [/दिखाओ|बताओ|दाखवा|सांगा/g, ' dikhao '],
  [/ग्राहक|कस्टमर/g, ' customer '],
  [/रानी|राणी/g, ' Rani '],
  [/हिस्ट्री|इतिहास|रेकॉर्ड/g, ' history '],
  [/डैशबोर्ड|सारांश|हिसाब/g, ' summary '],
  [/या महिन्यात|इस महीने|महीने/g, ' is mahine '],
  [/मिळाले|रिसीव|आया|आए/g, ' receive hua '],
  [/अभी|आता/g, ' abhi '],
  [/काम कर रहा|काम कर रही|काम चालू|काम सुरू/g, ' working '],
  [/घर पर|घर पे|घरी/g, ' at home '],
  [/पहुंच गया|पहुँच गया|पोहोचलो|पोहचलो/g, ' reached '],
  [/है|हैं|आहे|आहेत/g, ' hai '],
  [/नया|नवीन|नवा/g, ' naya '],
  [/फोन|नंबर|मोबाईल|मोबाइल/g, ' phone '],
  [/चा|ची|चे|चं|च्या|का|की|के/g, ' ka '],
  [/ने|याने/g, ' ne '],
  [/ला|से|को/g, ' ko '],
];

const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
  'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f',
};

const INDEP_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ॲ': 'ae', 'ऑ': 'o',
};

const MATRAS: Record<string, string> = {
  'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॅ': 'ae', 'ॉ': 'o',
};

function devanagariWordToLatin(word: string): string {
  let out = '';
  const chars = Array.from(word);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (DEVANAGARI_DIGITS[ch]) {
      out += DEVANAGARI_DIGITS[ch];
      continue;
    }
    if (INDEP_VOWELS[ch]) {
      out += INDEP_VOWELS[ch];
      continue;
    }
    if (CONSONANTS[ch]) {
      const base = CONSONANTS[ch];
      const next = chars[i + 1];
      if (next === '्') {
        out += base;
        i++;
      } else if (next && MATRAS[next]) {
        out += base + MATRAS[next];
        i++;
      } else if (i === chars.length - 1 || next === 'ं' || next === 'ः') {
        // Common schwa deletion at word end in Hindi/Marathi names like राहुल -> rahul
        out += base;
      } else {
        out += base + 'a';
      }
      continue;
    }
    if (ch === 'ं' || ch === 'ँ') {
      out += 'n';
      continue;
    }
    if (ch === '़' || ch === '्') {
      continue;
    }
    out += ch;
  }
  return out;
}

const SPEECH_FILLERS = new Set([
  'um', 'umm', 'uh', 'uhm', 'hmm', 'hm', 'ummm', 'hmmm',
  'achha', 'accha', 'theek', 'thik', 'thikhai',
  'matlab', 'like', 'basically', 'suno', 'dekho', 'suniye',
  'arey', 'arre', 'bhai', 'yaar', 'yar',
  'okay', 'ok', 'so', 'well', 'please', 'pls',
]);

/** Remove filler words and stuttered repeats without touching numbers or ISO-like tokens. */
export function stripSpeechDisfluencies(text: string): string {
  let out = text.replace(/\b([A-Za-z\u0900-\u097F]{2,})(\s+\1\b)+/gi, '$1');
  const tokens = out.split(/\s+/).filter(Boolean);
  const kept = tokens.filter((token) => {
    const bare = token.replace(/^[,.]+|[,.]+$/g, '').toLowerCase();
    if (/^\d+([.,]\d+)?$/.test(bare)) return true;
    if (SPEECH_FILLERS.has(bare)) return false;
    return bare.length > 0;
  });
  return kept.join(' ');
}

/** Prefer the speaker's final correction after "nahi", "actually", etc. */
export function applyCorrections(text: string): string {
  let out = text.replace(/\b(?:umm+|uh+|uhm+|hmm+|hm+)\b/gi, ' ');
  out = out.replace(
    /\b(estimate|estimated|andaje)\s+(\d{2,7})\s*(?:rupaye|rupees|rs)?\s*(?:nahi|na)\s+(\d{2,7})/gi,
    (_, label, _old, neu) => `${label} ${neu}`,
  );
  out = out.replace(
    /\b(\d{1,2})\s*baje\s*(?:nahi|na)\s*(\d{1,2})\s*baje/gi,
    (_, d, hour) => `${hour} baje`,
  );
  out = out.replace(/(\d{2,7})\s*(?:rupaye|rupees|rs)?\s*(?:nahi|na)\s+(\d{2,7})\s*(?:rupaye|rupees|rs)?/gi, '$2 rupaye');
  const correctionCue = /\b(?:nahi|na\b|galat|wrong|ruk|wait|actually|asal mein|balki|matlab)\b/gi;
  if (correctionCue.test(out)) {
    const segments = out.split(correctionCue).map((s) => s.trim()).filter(Boolean);
    if (segments.length >= 2) {
      const head = segments[0];
      const tail = segments[segments.length - 1];
      out = `${head} ${tail}`;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function normalizeMultilingualText(input: string): string {
  let text = stripSpeechDisfluencies(input.trim());
  for (const [dev, asc] of Object.entries(DEVANAGARI_DIGITS)) {
    text = text.replaceAll(dev, asc);
  }
  // Remove punctuation noise except digits, colons, dots inside numbers, +
  text = text.replace(/[\u2018\u2019`’]/g, "'");
  text = text.replace(/[।?!,;]+/g, ' ');
  for (const [pattern, replacement] of DEVANAGARI_PHRASE_MAP) {
    text = text.replace(pattern, replacement);
  }
  // Transliterate any remaining Devanagari words (e.g. customer names like राहुल -> rahul)
  text = text.replace(/[\u0900-\u097F]+/g, (match) => devanagariWordToLatin(match));
  // Normalize common Hinglish/Marathi variants
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\b(\d+),(\d+)\b/g, '$1$2')
    .trim();
  return text;
}

export function titleCase(str: string): string {
  return str
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function parseSpokenNumberWords(text: string): number | undefined {
  const lower = text.toLowerCase();
  const wordMap: Record<string, number> = {
    ek: 1,
    do: 2,
    teen: 3,
    char: 4,
    chaar: 4,
    panch: 5,
    paanch: 5,
    chhe: 6,
    saat: 7,
    aath: 8,
    nau: 9,
    das: 10,
    gyarah: 11,
    barah: 12,
    pandrah: 15,
    bees: 20,
    pachees: 25,
    tees: 30,
    chalis: 40,
    pachas: 50,
    dedh: 1.5,
    dhai: 2.5,
  };
  for (const [w, mult] of Object.entries(wordMap)) {
    const hazarMatch = lower.match(new RegExp(`\\b${w}\\s*(hazar|hazaar|thousand)\\b`));
    if (hazarMatch) return Math.round(mult * 1000);
    const sauMatch = lower.match(new RegExp(`\\b${w}\\s*(sau|hundred|she)\\b`));
    if (sauMatch && mult >= 1) return Math.round(mult * 100);
  }
  const englishThousands: Array<[RegExp, number]> = [
    [/\btwo\s+thousand(?:\s+rupees?)?\b/, 2000],
    [/\bthree\s+thousand(?:\s+rupees?)?\b/, 3000],
    [/\bfour\s+thousand(?:\s+rupees?)?\b/, 4000],
    [/\bfive\s+thousand(?:\s+rupees?)?\b/, 5000],
    [/\bone\s+thousand(?:\s+rupees?)?\b/, 1000],
    [/\bsix\s+thousand(?:\s+rupees?)?\b/, 6000],
    [/\bseven\s+thousand(?:\s+rupees?)?\b/, 7000],
    [/\beight\s+thousand(?:\s+rupees?)?\b/, 8000],
    [/\bnine\s+thousand(?:\s+rupees?)?\b/, 9000],
    [/\bten\s+thousand(?:\s+rupees?)?\b/, 10000],
  ];
  for (const [pattern, value] of englishThousands) {
    if (pattern.test(lower)) return value;
  }
  return undefined;
}

/** Ignore digit runs glued to clock times (e.g. `4:00 estimated` → false `00` estimate). */
function pickEstimatedFromMatches(matches: RegExpMatchArray[], lower: string): number | undefined {
  const candidates: number[] = [];
  for (const m of matches) {
    const idx = m.index ?? 0;
    if (idx > 0 && lower[idx - 1] === ':') continue;
    const val = Number(m[1]);
    if (!Number.isFinite(val) || val < 50) continue;
    candidates.push(val);
  }
  if (candidates.length === 0) return undefined;
  return candidates[candidates.length - 1];
}

export function extractAmounts(normalized: string): { estimatedCost?: number; paymentAmount?: number; anyAmount?: number } {
  const lower = normalized.toLowerCase();
  let estimatedCost: number | undefined;
  let paymentAmount: number | undefined;
  let anyAmount: number | undefined;

  const isJobCostContext = /\b(estimate|estimated|andaje|anuman|anumaan|kharch|bill|cost)\b/i.test(lower);
  const isPaymentContext = /\b(diye|diya|dile|paid|mila|mile|received|jama|payment ne)\b/i.test(lower) && !isJobCostContext;

  const costIs =
    lower.match(/\b(?:the\s+)?cost\s+is\s+(?:₹|rs\.?|inr|rupaye|rupees)?\s*(\d{2,7})\b/) ||
    lower.match(
      /\bestimated\s+cost\s+is\s+(?:₹|rs\.?|inr|rupaye|rupees)?\s*(\d{2,7})\b/
    );
  if (costIs) {
    estimatedCost = Number(costIs[1]);
  }
  const estMatches = Array.from(
    lower.matchAll(/(?:estimate|estimated|andaje|anuman|anumaan|kharch|cost)\s*(?:hai|is|of|around|the)?\s*(?:₹|rs\.?|inr|rupaye)?\s*(\d{2,7})/gi)
  );
  const estMatches2 = Array.from(
    lower.matchAll(/(\d{2,7})\s*(?:rupaye|rupees|rs|inr)?\s*(?:ka\s*)?(?:estimate|estimated|andaje|anuman|anumaan|kharch|cost|bill)/gi)
  );
  const allEst = [...estMatches, ...estMatches2];
  const pickedEst = pickEstimatedFromMatches(allEst, lower);
  if (pickedEst !== undefined) {
    estimatedCost = Math.max(estimatedCost ?? 0, pickedEst);
  }

  const payMatches = Array.from(
    lower.matchAll(/(\d{2,7})\s*(?:rupaye|rupees|rs|inr)?\s*(?:diye|diya|dile|paid|mila|mile|received|jama)/gi)
  );
  const payMatches2 = Array.from(lower.matchAll(/(?:paid|received|jama|payment)\s*(?:of|rs|inr)?\s*(\d{2,7})/gi));
  const allPay = [...payMatches, ...payMatches2];
  if (allPay.length > 0 && (isPaymentContext || !isJobCostContext)) {
    paymentAmount = Number(allPay[allPay.length - 1][1]);
  }

  const currencyMatches = Array.from(lower.matchAll(/(?:₹|rs\.?|inr)?\s*(\d{2,6})\s*(?:rupaye|rupees|rs|inr|ka|ki)?/gi));
  for (const m of currencyMatches) {
    const val = Number(m[1]);
    const full = m[0].trim();
    if (val >= 50 && val <= 500000) {
      const afterIdx = (m.index ?? 0) + m[0].length;
      const trailing = lower.slice(afterIdx, afterIdx + 12);
      if (/^\s*(baje|am|pm|vajta|tarikh)/i.test(trailing)) continue;
      if (/\b(?:baje|am|pm|vajta)\b/i.test(full)) continue;
      anyAmount = val;
      break;
    }
  }

  if (!anyAmount) {
    anyAmount = parseSpokenNumberWords(lower);
  }

  const est =
    estimatedCost != null && estimatedCost > 0
      ? estimatedCost
      : isJobCostContext && anyAmount != null && anyAmount > 0
        ? anyAmount
        : undefined;
  const pay = paymentAmount ?? (isPaymentContext ? anyAmount : !isJobCostContext ? anyAmount : undefined);

  return {
    estimatedCost: est,
    paymentAmount: pay,
    anyAmount,
  };
}

function extractPhone(normalized: string): string | undefined {
  const m = normalized.match(/(?:\+91[\s-]?)?([6-9]\d{4}[\s-]?\d{5})\b/);
  return m ? m[1].replace(/\s+/g, '') : undefined;
}

export function extractAppointment(normalized: string): {
  appointmentAt: string | null;
  appointmentDisplay: string | null;
  issue?: AppointmentIssue;
} {
  return extractAppointmentFromText(normalized);
}

const SERVICE_KEYWORDS: Array<[RegExp, string]> = [
  [/\bairtel\s+tv\s+repair\b/i, 'Airtel TV Repair'],
  [/\bac\s*(gas\s*refill|servicing|service|repair|installation|check|uninstallation)?\b/i, 'AC'],
  [/\b(?:air\s*conditioner)\s*(repair|service|check)?\b/i, 'AC'],
  [/\b(?:fridge|refrigerator)\s*(repair|service|cooling\s*check|check)?\b/i, 'Fridge'],
  [/\b(?:washing\s*machine)\s*(repair|service|check)?\b/i, 'Washing Machine'],
  [/\b(?:microwave)\s*(repair|service|check)?\b/i, 'Microwave'],
  [/\b(?:geyser|water\s*heater)\s*(repair|service|installation|check)?\b/i, 'Geyser'],
  [/\b(?:inverter|battery|mcb|wiring|electrical|switchboard|short\s*circuit)\s*(repair|service|check|installation)?\b/i, 'Electrical'],
  [/\b(?:plumbing|tap|pipe|leakage|sink|motor|water\s*pump)\s*(repair|service|check|fitting)?\b/i, 'Plumbing'],
  [/\b(?:ro|water\s*purifier)\s*(repair|service|filter\s*change)?\b/i, 'RO Purifier'],
  [/\b(?:tv|television)\s*(repair|service|installation)?\b/i, 'TV'],
  [/\b(?:fan|cooler)\s*(repair|service|winding)?\b/i, 'Fan/Cooler'],
  [/\b(?:bike|scooter|car|puncture|engine)\s*(repair|service)?\b/i, 'Vehicle'],
];

export function extractService(normalized: string): string | undefined {
  for (const [pattern, label] of SERVICE_KEYWORDS) {
    const m = normalized.match(pattern);
    if (m) {
      const action = m[1]?.trim();
      if (action) {
        return `${label} ${titleCase(action)}`;
      }
      if (/\brepair\b/i.test(label)) return label;
      // Check if "repair" or "service" appears nearby
      if (/\brepair\b/i.test(normalized)) return `${label} Repair`;
      if (/\bservice|servicing\b/i.test(label)) return label;
      if (/\bservice|servicing\b/i.test(normalized)) return `${label} Service`;
      if (/\binstall|installation\b/i.test(normalized)) return `${label} Installation`;
      return `${label} Repair`;
    }
  }
  // Generic "<something> repair/service"
  const generic = normalized.match(/\b([a-z]{3,20})\s+(repair|service|servicing|installation|check)\b/i);
  if (generic && !['ka', 'ki', 'ke', 'job', 'naya', 'new', 'add', 'karo'].includes(generic[1].toLowerCase())) {
    return `${titleCase(generic[1])} ${titleCase(generic[2])}`;
  }
  return undefined;
}

const STOPWORDS = new Set([
  'aaj', 'ajj', 'aajj', 'kal', 'kaal', 'cal', 'parso', 'parson', 'perso', 'naya', 'new', 'add', 'create', 'job', 'kaam', 'customer',
  'kitne', 'kitna', 'kitni', 'kiska', 'payment', 'paisa', 'paise', 'rupaye', 'abhi',
  'baaki', 'pending', 'today', 'tomorrow', 'upcoming', 'dashboard', 'summary', 'is',
  'mahine', 'show', 'dikhao', 'batao', 'please', 'karo', 'kardo', 'hai', 'hain',
  'kin', 'which', 'kiske', 'customers', 'customer', 'kitne', 'kitna',
]);

/** Tokens that look like people names in speech but are services, time, or filler. */
const NOT_A_PERSON_NAME = new Set([
  ...STOPWORDS,
  'tv', 'television', 'ac', 'air', 'conditioner', 'fridge', 'refrigerator', 'washing', 'machine',
  'microwave', 'geyser', 'inverter', 'plumbing', 'electrical', 'wiring', 'purifier', 'ro', 'fan',
  'cooler', 'bike', 'scooter', 'car', 'vehicle', 'repair', 'repairs', 'service', 'services',
  'servicing', 'installation', 'check', 'called', 'call', 'cost', 'estimate', 'estimated', 'bill',
  'the', 'an', 'and', 'aur', 'ya', 'for', 'at', 'with', 'from', 'to', 'of', 'ghar', 'home', 'house', 'dopahar', 'dupari',
  'subah', 'shaam', 'morning', 'afternoon', 'evening', 'night', 'raat', 'rs', 'inr', 'rupees',
  'rupee', 'hazaar', 'hazar', 'thousand', 'hundred', 'two', 'three', 'four', 'five', 'book',
  'schedule', 'karna', 'appointment', 'complete', 'completed', 'progress', 'cancel', 'scheduled',
  'amount', 'price', 'rate', 'type', 'work', 'works', 'time', 'baje', 'vajta', 'am', 'pm',
  'ko', 'liye', 'ke', 'ka', 'ki', 'k', 'udya', 'udhya', 'tomorrow',
  'sathi', 'satthi', 'naam', 'naav', 'name', 'tayar', 'tayaar', 'banao', 'bnao',
  'badal', 'badlo', 'badla', 'badalna', 'badl', 'badlun', 'pudhe', 'mage', 'maage', 'pehle', 'peeche', 'aage',
  'do', 'dena', 'dya', 'karo', 'kardo',
  'uska', 'uski', 'uske', 'iska', 'iski', 'iske', 'unki', 'unke', 'usi', 'wahi', 'woh', 'wo', 'that', 'this',
  'his', 'her', 'phone', 'mobile', 'whatsapp', 'number',
  'main', 'mai', 'mein', 'mujhe', 'hum', 'hun', 'hoon', 'hu',
]);

export type CustomerNameExtraction = {
  name?: string;
  candidates: string[];
  ambiguous: boolean;
  dbAmbiguous?: Array<{ id: number; name: string; phone: string }>;
};

const LABELED_NAME_OVERRIDES = new Set(['kal', 'kaal', 'cal', 'aaj', 'ajj', 'aajj', 'subah', 'shaam', 'am', 'pm']);

export function isPlausiblePersonToken(token: string): boolean {
  const bare = token.replace(/[^a-z'-]/gi, '');
  if (bare.length < 2 || bare.length > 24) return false;
  if (/^\d+$/.test(bare)) return false;
  if (/^\d/.test(bare)) return false;
  if (NOT_A_PERSON_NAME.has(bare.toLowerCase())) return false;
  return /^[a-z](?:[a-z'-]*[a-z])?$/i.test(bare);
}

function isPlausibleLabeledNameToken(token: string): boolean {
  const bare = token.replace(/[^a-z'-]/gi, '').toLowerCase();
  if (bare.length < 2 || bare.length > 24) return false;
  if (/^\d+$/.test(bare) || /^\d/.test(bare)) return false;
  if (LABELED_NAME_OVERRIDES.has(bare)) return true;
  return isPlausiblePersonToken(token);
}

const TRAILING_NAME_GRAMMAR = new Set([
  'to', 'for', 'ka', 'ki', 'ke', 'ko', 'and', 'the', 'at', 'with', 'from', 'of',
]);

function trimTrailingGrammarFromNameCapture(raw: string): string {
  const tokens = raw.trim().split(/\s+/);
  while (tokens.length > 1 && TRAILING_NAME_GRAMMAR.has(tokens[tokens.length - 1].toLowerCase())) {
    tokens.pop();
  }
  return tokens.join(' ');
}

function normalizePersonName(raw: string): string | undefined {
  const trimmed = trimTrailingGrammarFromNameCapture(raw);
  const parts: string[] = [];
  for (const token of trimmed.trim().split(/\s+/)) {
    if (!isPlausiblePersonToken(token)) continue;
    const lower = token.toLowerCase();
    if (parts.length > 0 && parts[parts.length - 1].toLowerCase() === lower) continue;
    parts.push(token);
  }
  if (parts.length === 0) return undefined;
  return titleCase(parts.join(' '));
}

function normalizeLabeledPersonName(raw: string): string | undefined {
  const trimmed = trimTrailingGrammarFromNameCapture(sliceBeforeNextFieldCue(raw));
  const parts: string[] = [];
  for (const token of trimmed.trim().split(/\s+/)) {
    if (!isPlausibleLabeledNameToken(token)) continue;
    const lower = token.toLowerCase();
    if (parts.length > 0 && parts[parts.length - 1].toLowerCase() === lower) continue;
    parts.push(token);
  }
  if (parts.length === 0) return undefined;
  return titleCase(parts.join(' '));
}

function addUniqueCandidate(bucket: string[], raw?: string) {
  const name = raw ? normalizePersonName(raw) : undefined;
  if (!name) return;
  if (!bucket.some((c) => c.toLowerCase() === name.toLowerCase())) {
    bucket.push(name);
  }
}

function addUniqueLabeledCandidate(bucket: string[], raw?: string) {
  const name = raw ? normalizeLabeledPersonName(raw) : undefined;
  if (!name) return;
  if (!bucket.some((c) => c.toLowerCase() === name.toLowerCase())) {
    bucket.push(name);
  }
}

/** Stop greedy name captures before another field label or clause boundary. */
const FIELD_VALUE_BOUNDARY =
  /\s*(?:$|[,;.]|\s+(?:and|aur)\s+|\b(?:appointment|appt|service|kaam|phone|mobile|number|estimate|cost|today|tomorrow|kal|aaj|subah|shaam|dopahar|baje|am|pm)\b|the\s+estimate|rs|₹|rupaye|rupees|with\b)/i;

const EXPLICIT_CUSTOMER_NAME_END = FIELD_VALUE_BOUNDARY;

export function sliceBeforeNextFieldCue(raw: string): string {
  const trimmed = raw.trim().replace(/[.,!?]+$/g, '');
  const m = trimmed.match(FIELD_VALUE_BOUNDARY);
  if (!m || m.index === undefined || m.index === 0) return trimTrailingGrammarFromNameCapture(trimmed);
  return trimTrailingGrammarFromNameCapture(trimmed.slice(0, m.index).trim());
}

function trimExplicitCustomerNameCapture(raw: string): string {
  return sliceBeforeNextFieldCue(raw);
}

/** Phrases like "customer name is Pinky", "customer ka naam hai Pinky", "naav aahe Pinky". */
function collectExplicitCustomerNameFromLabels(normalized: string): string[] {
  const explicit: string[] = [];
  const patterns = [
    /\b(?:the\s+)?(?:customer|client|grahak|graahak|grahak)(?:'s)?\s+(?:full\s+)?(?:name|naam|naav)\s+is\s+([A-Za-z][A-Za-z\s.'-]{0,48})/gi,
    /\b(?:customer|client|grahak|graahak|grahak)\s+(?:ka|ki|ke|cha|che|chi)\s+(?:name|naam|naav)\s+(?:hai|he|aahe|ahe|is)\s+([A-Za-z][A-Za-z\s.'-]{0,48})/gi,
    /\b(?:customer|client|grahak|graahak|grahak)\s+(?:ka|ki|ke|cha|che|chi)\s+(?:name|naam|naav)\s+([A-Za-z][A-Za-z\s.'-]{0,48})\s+(?:hai|he|aahe|ahe)\b/gi,
    /\b(?:name|naam|naav)\s+(?:hai|he|aahe|ahe|is)\s+([A-Za-z][A-Za-z\s.'-]{0,48})/gi,
    /\b(?:name|naam|naav)\s+([A-Za-z][A-Za-z\s.'-]{0,48})\s+(?:hai|he|aahe|ahe)\b/gi,
    /\b(?:customer|client|grahak|graahak|grahak)\s+(?:name|naam|naav)\s+([A-Za-z][A-Za-z\s.'-]{0,48})\b/gi,
    /\b(?:customer|client|grahak|graahak|grahak)\s+([A-Za-z][A-Za-z'-]{1,23})\s+(?:hai|he|is)\b/gi,
    /\b(?:the\s+)?name\s+is\s+([A-Za-z][A-Za-z'-]{1,23})\b/gi,
  ];
  for (const pattern of patterns) {
    for (const m of normalized.matchAll(pattern)) {
      addUniqueLabeledCandidate(explicit, m[1]);
    }
  }
  return explicit;
}

function collectCustomerNameCandidates(normalized: string): string[] {
  const explicitFromLabels = collectExplicitCustomerNameFromLabels(normalized);
  if (explicitFromLabels.length > 0) {
    return explicitFromLabels;
  }

  const candidates: string[] = [];
  const lower = normalized.toLowerCase();
  const existingCustomers = listCustomers();
  const sortedByLen = [...existingCustomers].sort((a, b) => b.name.length - a.name.length);

  for (const c of sortedByLen) {
    const fullLower = c.name.toLowerCase();
    const escapedFull = fullLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escapedFull}\\b`, 'i').test(lower)) {
      addUniqueCandidate(candidates, c.name);
    } else {
      const firstLower = fullLower.split(/\s+/)[0];
      if (firstLower.length >= 3) {
        const escapedFirst = firstLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${escapedFirst}\\b`, 'i').test(lower)) {
          addUniqueCandidate(candidates, c.name);
        }
      }
    }
  }

  const possessivePatterns = [
    /\b([A-Za-z][A-Za-z'-]{1,23})\s+ke\s+liye\b/gi,
    /\b([A-Za-z][A-Za-z'-]{1,23})\s+k\s+liye\b/gi,
    /\b([A-Za-z][A-Za-z'-]{1,23}(?:\s+[A-Za-z][A-Za-z'-]{1,23})?)\s+sathi\b/gi,
    /\b([A-Za-z][A-Za-z'-]{1,23})'s\s+(?:ac|fridge|washing|machine|tv|plumbing|geyser|electrical|fan|job|repair|service)\b/gi,
    /\b([A-Za-z][A-Za-z'-]{1,23}(?:\s+[A-Za-z][A-Za-z'-]{1,23})?)\s+(?:ke|ka)\s+naam\s+se\b/gi,
    /\b([A-Za-z]{2,24})\s+(?:ka|ki|ke|'s)\b/gi,
    /\b([A-Za-z]{2,24}\s+[A-Za-z]{2,24})\s+(?:ka|ki|ke|'s)\b/gi,
    /\b([A-Za-z]{2,24})\s+ke\s+ghar\b/gi,
    /\bkarna\s+hai\s+([A-Za-z]{2,24})\s+ka\b/gi,
    /\b([A-Za-z]{2,24})\s+ka\s+(?:tv|ac|fridge|job|kaam|appointment|repair|service)\b/gi,
    /\b([A-Za-z]{2,24})\s+(?:ka|ki|ke|chi|che|cha)\s+(?:time|appointment|samay|vel|waqt|timing)\b/gi,
    /\b([A-Za-z]{2,24})\s+ka\s+[a-z]{2,12}\s+repair\s+appointment\b/gi,
    /\b([a-z]{2,24})\s+chi\s+vel\b/gi,
    /\b([A-Za-z]{2,24})\s+ne\s+\d/gi,
  ];
  for (const pattern of possessivePatterns) {
    for (const m of normalized.matchAll(pattern)) {
      addUniqueCandidate(candidates, m[1]);
    }
  }

  const englishPatterns = [
    /\b(?:task|tasks|job|jobs)\s+for\s+([A-Za-z]{2,24}(?:\s+[A-Za-z]{2,24})?)\b/gi,
    /\bfor\s+([A-Za-z]{2,24})\s+to\b/gi,
    /\b(?:job|repair|service)\s+for\s+([A-Za-z]{2,24}(?:\s+[A-Za-z]{2,24})?)\b/gi,
    /\bfor\s+([A-Za-z]{2,24}(?:\s+[A-Za-z]{2,24})?)\s+(?:tomorrow|today|kal|kaal|cal|aaj|ajj|aajj|parso|parson|perso)\b/gi,
    /\bfor\s+([A-Za-z]{2,24}(?:\s+[A-Za-z]{2,24})?)\b/gi,
    /\b([A-Za-z]{2,24})\s+called\s+for\b/gi,
    /\b(?:customer|client)\s+([A-Za-z]{2,24}(?:\s+[A-Za-z]{2,24})?)\b/gi,
    /\badd\s+(?!karo\b|karda\b|karna\b|create\b|naya\b|new\b|job\b|kaam\b)([A-Za-z]{2,24}(?:\s+[A-Za-z]{2,24})?)\b/gi,
    /\bfrom\s+([A-Za-z]{2,24}(?:\s+[A-Za-z]{2,24})?)\b/gi,
    /\bchange\s+([A-Za-z]{2,24})(?:'s)?\s+(?:appointment|time)\b/gi,
    /\b([A-Za-z]{2,24})(?:'s)?\s+appointment\s+to\b/gi,
    /\b(?:move|reschedule)\s+([A-Za-z]{2,24})(?:'s)?\s+appointment\b/gi,
  ];
  for (const pattern of englishPatterns) {
    for (const m of normalized.matchAll(pattern)) {
      addUniqueCandidate(candidates, m[1]);
    }
  }

  for (const m of normalized.matchAll(/\b([A-Za-z]{2,24})\s+aur\s+([A-Za-z]{2,24})\b/gi)) {
    addUniqueCandidate(candidates, m[1]);
    addUniqueCandidate(candidates, m[2]);
  }
  for (const m of normalized.matchAll(/\b([A-Za-z]{2,24})\s+and\s+([A-Za-z]{2,24})\b/gi)) {
    addUniqueCandidate(candidates, m[1]);
    addUniqueCandidate(candidates, m[2]);
  }

  const onsitePatterns = [
    /\b(?:i\s+am\s+)?working\s+at\s+([A-Za-z][A-Za-z\s.'-]{1,48}?)\s*(?:'s)?\s*(?:home|house|place|ghar)\b/gi,
    /\bworking\s+at\s+([A-Za-z][A-Za-z\s.'-]{1,48}?)(?:'s)?\b/gi,
    /\b(?:at|@)\s+([A-Za-z][A-Za-z\s.'-]{1,48}?)\s*(?:'s)?\s+(?:home|house|place|ghar)\b/gi,
    /\b([A-Za-z]{2,24})(?:'s)?\s+(?:home|house)\s+par\b/gi,
    /\b([A-Za-z]{2,24})\s+ke\s+ghar(?:\s+par)?\b/gi,
  ];
  for (const pattern of onsitePatterns) {
    for (const m of normalized.matchAll(pattern)) {
      addUniqueCandidate(candidates, m[1]);
    }
  }

  return candidates;
}

/** Link spoken name to DB only on exact full name or exact first-token match (never substring fuzzy). */
function resolveSpokenNameToDatabase(spoken: string): {
  name?: string;
  ambiguous: boolean;
  dbAmbiguous?: Array<{ id: number; name: string; phone: string }>;
} {
  const clean = spoken.trim();
  const lower = clean.toLowerCase();
  if (!clean) return { ambiguous: false };

  const all = listCustomers();
  const exact = all.filter((c) => c.name.toLowerCase() === lower);
  if (exact.length === 1) {
    return { name: exact[0].name, ambiguous: false };
  }
  if (exact.length > 1) {
    return {
      ambiguous: true,
      dbAmbiguous: exact.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
    };
  }

  const firstTokenMatches = all.filter((c) => c.name.toLowerCase().split(/\s+/)[0] === lower);
  if (firstTokenMatches.length === 1) {
    return { name: firstTokenMatches[0].name, ambiguous: false };
  }
  if (firstTokenMatches.length > 1) {
    return {
      ambiguous: true,
      dbAmbiguous: firstTokenMatches.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
    };
  }

  return { name: titleCase(clean), ambiguous: false };
}

export function extractCustomerName(normalized: string): CustomerNameExtraction {
  const candidates = collectCustomerNameCandidates(normalized);
  if (candidates.length === 0) {
    return { candidates: [], ambiguous: false };
  }

  let finalCandidates = candidates;
  const uniqueKeys = [...new Set(candidates.map((c) => c.toLowerCase()))];
  if (uniqueKeys.length > 1) {
    const firstTokens = candidates.map((c) => c.toLowerCase().split(/\s+/)[0]);
    const sameFirst = [...new Set(firstTokens)].length === 1;
    const known = listCustomers();
    const fullNames = [
      ...new Set(
        candidates
          .filter((c) => known.some((person) => person.name.toLowerCase() === c.toLowerCase() && c.includes(' ')))
          .map((c) => c.toLowerCase()),
      ),
    ];
    const spokenFull = fullNames.filter((name) => normalized.toLowerCase().includes(name));
    if (spokenFull.length === 1) {
      finalCandidates = [candidates.find((c) => c.toLowerCase() === spokenFull[0])!];
    } else if (fullNames.length > 1) {
      const people = known.filter((person) => fullNames.includes(person.name.toLowerCase()));
      return {
        name: undefined,
        candidates,
        ambiguous: true,
        dbAmbiguous: people.map((person) => ({ id: person.id, name: person.name, phone: person.phone })),
      };
    } else if (sameFirst) {
      finalCandidates = [
        candidates.slice().sort((a, b) => b.length - a.length)[0],
      ];
    } else {
      return { name: undefined, candidates, ambiguous: true };
    }
  }

  const resolved = resolveSpokenNameToDatabase(finalCandidates[0]);
  if (resolved.ambiguous) {
    return {
      name: undefined,
      candidates,
      ambiguous: true,
      dbAmbiguous: resolved.dbAmbiguous,
    };
  }

  return { name: resolved.name, candidates, ambiguous: false };
}

function extractOnSiteCustomerName(normalized: string): string | undefined {
  const patterns = [
    /\b(?:i\s+am\s+)?working\s+at\s+([a-z][a-z\s.'-]{1,48}?)\s*(?:'s)?\s*(?:home|house|place|ghar)\b/i,
    /\b(?:at|@)\s+([a-z][a-z\s.'-]{1,48}?)\s*(?:'s)?\s+(?:home|house|place|ghar)\b/i,
  ];
  for (const pattern of patterns) {
    const m = normalized.match(pattern);
    if (m?.[1]) {
      const name = normalizePersonName(m[1].trim());
      if (name) return name;
    }
  }
  return undefined;
}

function isJobStatusUpdateUtterance(lower: string, detectedStatus?: JobStatus): boolean {
  if (!detectedStatus) return false;
  if (/\b(add|create|naya|book|schedule)\b/i.test(lower) && !/\bworking\s+at\b/i.test(lower)) return false;
  if (
    /\b(kaam|job|jobs|work|working|status|ho gaya|complete|completed|progress|cancel|ghar|home|house|site)\b/i.test(
      lower
    )
  ) {
    return true;
  }
  return (
    /\b(working\s+at|i\s*am\s+work|i'?m\s+work|kar\s+raha|kar\s+rahi|kar\s+rahe|reached|pahunch|pohnch|on\s+site)\b/i.test(
      lower
    ) || /\bat\s+home\b/i.test(lower)
  );
}

function extractJobStatus(normalized: string): JobStatus | undefined {
  const lower = normalized.toLowerCase();
  if (/\b(complete|completed|ho gaya|ho gayi|done|khatam|finish|finished)\b/.test(lower)) return 'Completed';
  if (
    /\b(in progress|progress|shuru|start|started|chalu|working|working\s+at|kar\s+raha|kar\s+rahi|kar\s+rahe|reached|pahunch|pohnch|on\s+site)\b/.test(
      lower
    )
  ) {
    return 'In Progress';
  }
  if (/\b(cancel|cancelled|canceled|radd)\b/.test(lower)) return 'Cancelled';
  if (/\b(scheduled|schedule|reschedule)\b/.test(lower)) return 'Scheduled';
  return undefined;
}

function localizeReply(
  lang: ResponseLanguage,
  messages: { hinglish: string; hi: string; mr: string; en: string }
): string {
  return messages[lang] || messages.hinglish;
}

function buildPendingPaymentsAnswer(lang: ResponseLanguage, customerName?: string) {
  const summary = getDashboardSummary();
  if (customerName) {
    const matches = findCustomersByNameForVoice(customerName);
    if (matches.length > 1) {
      const msg = localizeReply(lang, {
        hinglish: `"${customerName}" se kai customers match huye. Pura naam batayein.`,
        hi: `"${customerName}" से कई ग्राहक मिले। पूरा नाम बताएं।`,
        mr: `"${customerName}" शी काही ग्राहक जुळले. पूर्ण नाव सांगा.`,
        en: `More than one customer matches "${customerName}". Please say the full name.`,
      });
      return { answer: msg, data: { ambiguous: true, customers: matches.map((c) => ({ id: c.id, name: c.name, phone: c.phone })) } };
    }
    if (matches.length === 0) {
      const msg = localizeReply(lang, {
        hinglish: `"${customerName}" naam ka koi customer database mein nahi mila.`,
        hi: `"${customerName}" नाम का कोई ग्राहक डेटाबेस में नहीं मिला।`,
        mr: `"${customerName}" नावाचा कोणताही ग्राहक डेटाबेसमध्ये सापडला नाही.`,
        en: `No customer named "${customerName}" was found in the database.`,
      });
      return { answer: msg, data: { found: false } };
    }
    const c = matches[0];
    const msg =
      c.outstanding_balance > 0
        ? localizeReply(lang, {
            hinglish: `${c.name} ka ${formatInr(c.outstanding_balance)} payment abhi baaki hai (Total bill: ${formatInr(c.total_billed)}, Paid: ${formatInr(c.total_paid)}).`,
            hi: `${c.name} का ${formatInr(c.outstanding_balance)} पेमेंट अभी बाकी है (कुल बिल: ${formatInr(c.total_billed)}, जमा: ${formatInr(c.total_paid)})।`,
            mr: `${c.name} यांचे ${formatInr(c.outstanding_balance)} पेमेंट बाकी आहे (एकूण बिल: ${formatInr(c.total_billed)}, जमा: ${formatInr(c.total_paid)}).`,
            en: `${c.name} has ${formatInr(c.outstanding_balance)} pending (Total billed: ${formatInr(c.total_billed)}, Paid: ${formatInr(c.total_paid)}).`,
          })
        : localizeReply(lang, {
            hinglish: `${c.name} ka koi payment baaki nahi hai. Unka poora ${formatInr(c.total_paid)} settle ho chuka hai.`,
            hi: `${c.name} का कोई पेमेंट बाकी नहीं है। पूरा ${formatInr(c.total_paid)} जमा हो चुका है।`,
            mr: `${c.name} यांचे कोणतेही पेमेंट बाकी नाही. पूर्ण ${formatInr(c.total_paid)} जमा झाले आहे.`,
            en: `${c.name} has no pending balance. Full ${formatInr(c.total_paid)} is settled.`,
          });
    return { answer: msg, data: { customer: c } };
  }

  const count = summary.stats.pendingCustomersCount;
  const total = summary.stats.totalPendingPayments;
  const listText = summary.pendingCustomers
    .map((c) => `${c.name} (${formatInr(c.outstanding_balance)})`)
    .join(', ');

  const msg =
    count === 0
      ? localizeReply(lang, {
          hinglish: 'Abhi kisi bhi customer ka payment baaki nahi hai. Sab settle hai!',
          hi: 'अभी किसी भी ग्राहक का पेमेंट बाकी नहीं है।',
          mr: 'सध्या कोणत्याही ग्राहकाचे पेमेंट बाकी नाही.',
          en: 'No customers currently have pending payments.',
        })
      : localizeReply(lang, {
          hinglish: `Abhi ${count} customers ka total ${formatInr(total)} payment baaki hai: ${listText}.`,
          hi: `अभी ${count} ग्राहकों का कुल ${formatInr(total)} पेमेंट बाकी है: ${listText}।`,
          mr: `सध्या ${count} ग्राहकांचे एकूण ${formatInr(total)} पेमेंट बाकी आहे: ${listText}.`,
          en: `${count} customers currently owe a total of ${formatInr(total)}: ${listText}.`,
        });

  return {
    answer: msg,
    data: {
      pendingCustomersCount: count,
      totalPendingPayments: total,
      pendingCustomers: summary.pendingCustomers,
    },
  };
}

function buildJobsQueryAnswer(lang: ResponseLanguage, timeframe: 'today' | 'tomorrow' | 'upcoming', pendingOnly = false) {
  const allJobs = listJobs();
  const today = getIstDateStr(0);
  const tomorrow = getIstDateStr(1);

  const filtered = allJobs.filter((j) => {
    if (j.status === 'Cancelled') return false;
    if (pendingOnly && j.status === 'Completed') return false;
    const d = j.appointment_at ? j.appointment_at.slice(0, 10) : null;
    if (timeframe === 'today') return d === today;
    if (timeframe === 'tomorrow') return d === tomorrow;
    return d !== null && d >= today && j.status !== 'Completed';
  });

  const labelHi = timeframe === 'today' ? 'Aaj' : timeframe === 'tomorrow' ? 'Kal' : 'Aane wale';
  const labelEn = timeframe === 'today' ? 'Today' : timeframe === 'tomorrow' ? 'Tomorrow' : 'Upcoming';
  const jobSummaryList = filtered.map((j) => `${j.customer_name} (${j.service_type} - ${j.status})`).join(', ');

  const answer =
    filtered.length === 0
      ? localizeReply(lang, {
          hinglish: `${labelHi} koi${pendingOnly ? ' pending' : ''} job scheduled nahi hai.`,
          hi: `${timeframe === 'today' ? 'आज' : 'कल'} कोई${pendingOnly ? ' पेंडिंग' : ''} जॉब नहीं है।`,
          mr: `${timeframe === 'today' ? 'आज' : 'उद्या'} कोणतेही${pendingOnly ? ' प्रलंबित' : ''} काम नाही.`,
          en: `There are no${pendingOnly ? ' pending' : ''} jobs for ${labelEn.toLowerCase()}.`,
        })
      : localizeReply(lang, {
          hinglish: `${labelHi} ${filtered.length}${pendingOnly ? ' pending' : ''} job${filtered.length > 1 ? 's' : ''} hain: ${jobSummaryList}.`,
          hi: `${timeframe === 'today' ? 'आज' : 'कल'} ${filtered.length} जॉब हैं: ${jobSummaryList}।`,
          mr: `${timeframe === 'today' ? 'आज' : 'उद्या'} ${filtered.length} कामे आहेत: ${jobSummaryList}.`,
          en: `${labelEn} has ${filtered.length}${pendingOnly ? ' pending' : ''} job${filtered.length > 1 ? 's' : ''}: ${jobSummaryList}.`,
        });

  return { answer, data: { jobs: filtered } };
}

function buildCustomerHistoryAnswer(lang: ResponseLanguage, customerName?: string) {
  if (!customerName) {
    return {
      answer: localizeReply(lang, {
        hinglish: 'Kis customer ki history dekhni hai? Naam batayein.',
        hi: 'किस ग्राहक की हिस्ट्री देखनी है? कृपया नाम बताएं।',
        mr: 'कोणत्या ग्राहकाचा इतिहास पाहायचा आहे? नाव सांगा.',
        en: 'Which customer would you like to look up? Please provide a name.',
      }),
      data: null,
    };
  }
  const matches = findCustomersByName(customerName);
  if (matches.length === 0) {
    return {
      answer: localizeReply(lang, {
        hinglish: `"${customerName}" naam ka customer nahi mila.`,
        hi: `"${customerName}" नाम का ग्राहक नहीं मिला।`,
        mr: `"${customerName}" नावाचा ग्राहक सापडला नाही.`,
        en: `Customer "${customerName}" was not found.`,
      }),
      data: { found: false },
    };
  }
  const detail = getCustomerDetail(matches[0].id)!;
  const activeAppt = detail.jobs.find((j) => j.appointment_at && j.status !== 'Completed' && j.status !== 'Cancelled');
  const apptInfo = activeAppt
    ? ` Next appointment: ${activeAppt.service_type} on ${activeAppt.appointment_at?.slice(0, 16).replace('T', ' ')}.`
    : '';
  const answer = localizeReply(lang, {
    hinglish: `${detail.customer.name} ke ${detail.jobs.length} job(s) hain. Total bill ${formatInr(detail.customer.total_billed)}, paid ${formatInr(detail.customer.total_paid)}, baaki ${formatInr(detail.customer.outstanding_balance)}.${apptInfo}`,
    hi: `${detail.customer.name} के ${detail.jobs.length} जॉब हैं। कुल बिल ${formatInr(detail.customer.total_billed)}, जमा ${formatInr(detail.customer.total_paid)}, बाकी ${formatInr(detail.customer.outstanding_balance)}।${apptInfo}`,
    mr: `${detail.customer.name} यांची ${detail.jobs.length} कामे आहेत. एकूण बिल ${formatInr(detail.customer.total_billed)}, जमा ${formatInr(detail.customer.total_paid)}, बाकी ${formatInr(detail.customer.outstanding_balance)}.${apptInfo}`,
    en: `${detail.customer.name} has ${detail.jobs.length} job(s). Billed ${formatInr(detail.customer.total_billed)}, paid ${formatInr(detail.customer.total_paid)}, balance ${formatInr(detail.customer.outstanding_balance)}.${apptInfo}`,
  });
  return { answer, data: detail };
}

function buildDashboardSummaryAnswer(lang: ResponseLanguage, revenueFocus = false) {
  const summary = getDashboardSummary();
  const s = summary.stats;
  if (revenueFocus) {
    const answer = localizeReply(lang, {
      hinglish: `Is mahine total ${formatInr(s.paymentsThisMonth)} payment receive hua hai (Overall received: ${formatInr(s.totalPaymentsReceived)}, Pending: ${formatInr(s.totalPendingPayments)}).`,
      hi: `इस महीने कुल ${formatInr(s.paymentsThisMonth)} पेमेंट प्राप्त हुआ है (कुल जमा: ${formatInr(s.totalPaymentsReceived)}, बाकी: ${formatInr(s.totalPendingPayments)})।`,
      mr: `या महिन्यात एकूण ${formatInr(s.paymentsThisMonth)} पेमेंट मिळाले आहे (एकूण जमा: ${formatInr(s.totalPaymentsReceived)}, बाकी: ${formatInr(s.totalPendingPayments)}).`,
      en: `Payments received this month: ${formatInr(s.paymentsThisMonth)} (Total received: ${formatInr(s.totalPaymentsReceived)}, Pending: ${formatInr(s.totalPendingPayments)}).`,
    });
    return { answer, data: summary.stats };
  }

  const answer = localizeReply(lang, {
    hinglish: `Aaj ${s.todaysJobsCount} jobs hain, total ${s.activeJobsCount} active jobs aur ${s.completedJobsCount} completed jobs hain. Is mahine ${formatInr(s.paymentsThisMonth)} mila hai aur ${s.pendingCustomersCount} customers ka ${formatInr(s.totalPendingPayments)} baaki hai.`,
    hi: `आज ${s.todaysJobsCount} जॉब हैं, कुल ${s.activeJobsCount} सक्रिय और ${s.completedJobsCount} पूरे हुए जॉब हैं। इस महीने ${formatInr(s.paymentsThisMonth)} प्राप्त हुए और ${s.pendingCustomersCount} ग्राहकों का ${formatInr(s.totalPendingPayments)} बाकी है।`,
    mr: `आज ${s.todaysJobsCount} कामे आहेत, एकूण ${s.activeJobsCount} सुरू असलेली आणि ${s.completedJobsCount} पूर्ण झालेली कामे आहेत. या महिन्यात ${formatInr(s.paymentsThisMonth)} मिळाले असून ${s.pendingCustomersCount} ग्राहकांचे ${formatInr(s.totalPendingPayments)} बाकी आहेत.`,
    en: `Today: ${s.todaysJobsCount} jobs, ${s.activeJobsCount} active jobs, ${s.completedJobsCount} completed. Received this month: ${formatInr(s.paymentsThisMonth)}. Pending: ${formatInr(s.totalPendingPayments)} across ${s.pendingCustomersCount} customers.`,
  });
  return { answer, data: summary.stats };
}

function scoreCreateJobExtraction(input: {
  customerName?: string;
  service?: string;
  appointmentAt?: string | null;
  estimatedCost?: number;
  apptIssue?: string;
}): number {
  let s = 0.35;
  if (input.customerName) s += 0.2;
  if (input.service) s += 0.2;
  if (input.appointmentAt) s += 0.15;
  if (input.estimatedCost && input.estimatedCost > 0) s += 0.1;
  if (input.apptIssue) s -= 0.25;
  return Math.max(0.2, Math.min(0.98, s));
}

export type VoiceInterpretContext = { activeJobId?: number };

export function interpretDeterministically(
  transcript: string,
  context?: VoiceInterpretContext,
): ParsedVoiceCommand {
  const settings = getSettings();
  const lang = settings.response_language;
  const normalized = applyCorrections(normalizeMultilingualText(transcript));
  const speechNormalized = applyCorrections(normalizeSpeechDateTimeTokens(normalized));
  const lower = speechNormalized.toLowerCase();

  const customerExtraction = extractCustomerName(speechNormalized);
  const customerName = customerExtraction.name;
  const service = extractService(speechNormalized);
  const phone = extractCustomerPhoneFromText(speechNormalized) || extractPhone(speechNormalized);
  const appt = extractAppointment(speechNormalized);
  let appointmentAt = appt.appointmentAt;
  let appointmentDisplay = appt.appointmentDisplay;
  let apptIssue = appt.issue;
  const { estimatedCost, paymentAmount } = extractAmounts(speechNormalized);
  const detectedStatus = extractJobStatus(speechNormalized);

  if (
    detectedStatus === 'Completed' &&
    paymentAmount &&
    paymentAmount > 0 &&
    /\b(diye|diya|dile|paid|mila|mile)\b/i.test(lower) &&
    /\b(complete|completed|ho gaya|purn|purna)\b/i.test(lower)
  ) {
    return {
      intent: 'UNKNOWN',
      confidence: 0.4,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['intent'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: 'Ek saath do kaam hain — pehle job complete karein ya payment record karein? Alag alag bolein.',
        hi: 'एक साथ दो काम हैं — पहले जॉब पूरा करें या पेमेंट दर्ज करें? अलग-अलग बोलिए।',
        mr: 'एकाच वेळी दोन काम आहेत — आधी काम पूर्ण करू की पेमेंट नोंदवू? वेगळे सांगा.',
        en: 'That sounds like two actions. Please say job completion or payment recording separately.',
      }),
      extracted: { customerName, paymentAmount, jobStatus: detectedStatus },
      assistantReply: 'Ambiguous combined command.',
    };
  }

  const hasQuestionCue = /\b(kitna|kitne|kitni|kiska|kab|kya|dikhao|batao|show|list|how many|how much|what|when|which|baaki|pending|history|summary|receive hua)\b/i.test(lower)
    || transcript.includes('?');

  // 1. Query: Pending payments or revenue received
  const aggregatePendingQuery =
    /\b(kin|kitne|which|kiska)\s+customers?\b/i.test(lower) ||
    (/\bcustomers?\b/i.test(lower) && /\b(kin|kitne|which|kiska)\b/i.test(lower) && /\b(baaki|pending|due)\b/i.test(lower));

  if (
    /\b(baaki|pending|due|owe|udhar)\b/i.test(lower) &&
    /\b(payment|paisa|paise|rupaye|customer|customers|kitna|kitne|kiska|kin|which|dikhao|batao|hai)\b/i.test(lower) &&
    !/\b(job|jobs|kaam|appointment|appointments)\b/i.test(lower) &&
    !/\b(diye|diya|paid|mila|mile|jama|add|create)\b/i.test(lower)
  ) {
    const pendingTarget = aggregatePendingQuery ? undefined : customerName;
    const qa = buildPendingPaymentsAnswer(lang, pendingTarget);
    const ambiguous = (qa.data as { ambiguous?: boolean; customers?: Array<{ id: number; name: string; phone: string }> }).ambiguous;
    if (ambiguous) {
      const customers = (qa.data as { customers: Array<{ id: number; name: string; phone: string }> }).customers;
      return {
        intent: 'CHECK_PENDING_PAYMENTS',
        confidence: 0.7,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerId'],
        ambiguousCustomers: customers,
        clarificationQuestion: qa.answer,
        extracted: { customerName, querySubject: 'payments' },
        assistantReply: qa.answer,
      };
    }
    return {
      intent: 'CHECK_PENDING_PAYMENTS',
      confidence: 0.94,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: false,
      missingFields: [],
      extracted: { customerName, querySubject: 'payments' },
      assistantReply: qa.answer,
      queryResult: qa,
    };
  }

  // 2. Query: Monthly payment received / revenue
  if (/\b(is mahine|mahine|month)\b/i.test(lower) && /\b(payment|paisa|receive|received|aaya|mila|earning|income)\b/i.test(lower)) {
    const qa = buildDashboardSummaryAnswer(lang, true);
    return {
      intent: 'GET_DASHBOARD_SUMMARY',
      confidence: 0.92,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: false,
      missingFields: [],
      extracted: { timeframe: 'month', querySubject: 'revenue' },
      assistantReply: qa.answer,
      queryResult: qa,
    };
  }

  const actionEarly = readVoiceAction(lower);
  if (actionEarly.bareUpdate) {
    return {
      intent: 'UPDATE_JOB_APPOINTMENT',
      confidence: 0.4,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['intent'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: 'Kya badalna hai — time, estimate, service, ya status? Customer ka naam bhi batayein.',
        hi: 'क्या बदलना है — समय, अनुमान, सर्विस, या स्टेटस?',
        mr: 'काय बदलायचे — वेळ, अंदाज, सर्व्हिस की स्टेटस?',
        en: 'What should be changed — time, estimate, service, or status? Please also name the customer.',
      }),
      extracted: {},
      assistantReply: 'Bare update word — ask what to change.',
    };
  }

  if (!isExplicitJobCreate(lower) && isCustomerPhoneUpdateRequest(lower)) {
    const customerPhone = tryInterpretCustomerPhoneUpdate({
      transcript,
      normalized,
      lower,
      lang,
      customerName,
    });
    if (customerPhone) return customerPhone;
  }

  if (!isExplicitJobCreate(lower) && isExistingJobUpdateRequest(lower)) {
    const legacyReschedule =
      isAppointmentRescheduleRequest(lower) &&
      !/\b(add|naya|new|book|create)\s+(?:job|kaam|customer)\b/i.test(lower) &&
      !/\b(?:book|schedule)\b.*\bappointment\b/i.test(lower) &&
      !/\bappointment\b.*\b(?:book|schedule)\b/i.test(lower) &&
      !(service && /\b(estimate|repair job|kaam add)\b/i.test(lower) && !/\b(change|badal|shift|reschedule|kar\s*do)\b/i.test(lower));
    if (legacyReschedule) {
      const rescheduleParse = tryInterpretAppointmentReschedule({
        transcript,
        normalized,
        lower,
        lang,
        customerName,
        serviceHint: service,
      });
      if (rescheduleParse) return rescheduleParse;
    }
    const actionReading = readVoiceAction(lower);
    const proposedService = actionReading.serviceSwapTail
      ? extractService(actionReading.serviceSwapTail) || extractService(`${actionReading.serviceSwapTail} repair`)
      : undefined;
    const serviceHint =
      proposedService && service && service.toLowerCase() === proposedService.toLowerCase() ? undefined : service;
    return tryInterpretExistingJobUpdate({
      transcript,
      normalized,
      lower,
      lang,
      customerName,
      serviceHint,
      estimatedCost,
      activeJobId: context?.activeJobId,
      proposedService,
    });
  }

  // 3. Query: Customer appointment or history
  if (
    customerName &&
    /\b(kab|when|history|appointment|details|record|saare jobs)\b/i.test(lower) &&
    !/\b(add|create|naya|schedule karo|book)\b/i.test(lower) &&
    !isAppointmentRescheduleRequest(lower)
  ) {
    const qa = buildCustomerHistoryAnswer(lang, customerName);
    return {
      intent: 'GET_CUSTOMER_HISTORY',
      confidence: 0.9,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: false,
      missingFields: [],
      extracted: { customerName, querySubject: 'history' },
      assistantReply: qa.answer,
      queryResult: qa,
    };
  }

  // 4. Query: Today's jobs
  if (/\b(aaj|today)\b/i.test(lower) && /\b(job|jobs|kaam|appointment|appointments|kitne|dikhao|batao|schedule)\b/i.test(lower) && !/\b(add|create|naya)\b/i.test(lower)) {
    const qa = buildJobsQueryAnswer(lang, 'today', /\bpending\b/i.test(lower));
    return {
      intent: 'LIST_TODAYS_JOBS',
      confidence: 0.93,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: false,
      missingFields: [],
      extracted: { timeframe: 'today', querySubject: 'jobs' },
      assistantReply: qa.answer,
      queryResult: qa,
    };
  }

  // 5. Query: Upcoming / tomorrow jobs
  if (/\b(kal|kaal|cal|tomorrow|upcoming|aane wale)\b/i.test(lower) && /\b(job|jobs|kaam|appointment|appointments|pending|dikhao|batao|list|show)\b/i.test(lower) && !/\b(add|create|naya|repair|service|estimate)\b/i.test(lower)) {
    const tf = /\b(kal|kaal|cal|tomorrow)\b/i.test(lower) ? 'tomorrow' : 'upcoming';
    const qa = buildJobsQueryAnswer(lang, tf, /\bpending\b/i.test(lower));
    return {
      intent: 'LIST_UPCOMING_JOBS',
      confidence: 0.92,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: false,
      missingFields: [],
      extracted: { timeframe: tf, querySubject: 'jobs' },
      assistantReply: qa.answer,
      queryResult: qa,
    };
  }

  // 6. Query: Dashboard summary
  if (/\b(summary|dashboard|hisaab|overview|status batao)\b/i.test(lower) && hasQuestionCue) {
    const qa = buildDashboardSummaryAnswer(lang, false);
    return {
      intent: 'GET_DASHBOARD_SUMMARY',
      confidence: 0.9,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: false,
      missingFields: [],
      extracted: { timeframe: 'all', querySubject: 'summary' },
      assistantReply: qa.answer,
      queryResult: qa,
    };
  }

  // 7. Action: Record Payment ("Rahul ne 500 rupaye diye")
  if (/\b(diye|diya|dile|paid|payment|mila|mile|jama|received|cash|upi)\b/i.test(lower) && !/\b(add|estimate|repair|service|job)\b/i.test(lower)) {
    const missing: string[] = [];
    if (!customerName) missing.push('customerName');
    if (!paymentAmount || paymentAmount <= 0) missing.push('paymentAmount');

    const matches = customerName ? findCustomersByNameForVoice(customerName) : [];
    let method = 'Cash';
    if (/\b(upi|gpay|phonepe|paytm)\b/i.test(lower)) method = 'UPI';
    else if (/\bcard\b/i.test(lower)) method = 'Card';

    if (missing.length > 0) {
      return {
        intent: 'RECORD_PAYMENT',
        confidence: 0.72,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: missing,
        clarificationQuestion: localizeReply(lang, {
          hinglish: !customerName
            ? 'Kis customer se payment mila? Customer ka naam aur amount batayein.'
            : `${customerName} ne kitne rupaye diye? Amount batayein.`,
          hi: !customerName
            ? 'किस ग्राहक से पेमेंट मिला? नाम और राशि बताएं।'
            : `${customerName} ने कितने रुपये दिए? राशि बताएं।`,
          mr: !customerName
            ? 'कोणत्या ग्राहकाकडून पेमेंट मिळाले? नाव आणि रक्कम सांगा.'
            : `${customerName} यांनी किती रुपये दिले? रक्कम सांगा.`,
          en: !customerName
            ? 'Which customer made the payment? Please share the name and amount.'
            : `How much did ${customerName} pay? Please provide the amount.`,
        }),
        extracted: { customerName, paymentAmount, paymentMethod: method },
        assistantReply: 'Need missing payment details.',
      };
    }

    if (matches.length === 0) {
      return {
        intent: 'RECORD_PAYMENT',
        confidence: 0.75,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerId'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: `"${customerName}" naam ka customer database mein nahi mila. Pehle unka customer ya job add karein.`,
          hi: `"${customerName}" नाम का ग्राहक डेटाबेस में नहीं मिला। पहले ग्राहक जोड़ें।`,
          mr: `"${customerName}" नावाचा ग्राहक डेटाबेसमध्ये सापडला नाही. आधी ग्राहक जोडा.`,
          en: `Customer "${customerName}" was not found. Please add the customer or job first.`,
        }),
        extracted: { customerName, paymentAmount, paymentMethod: method },
        assistantReply: 'Customer not found.',
      };
    }

    if (matches.length > 1) {
      return {
        intent: 'RECORD_PAYMENT',
        confidence: 0.78,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: true,
        needsClarification: true,
        missingFields: ['customerId'],
        ambiguousCustomers: matches.map((m) => ({ id: m.id, name: m.name, phone: m.phone })),
        clarificationQuestion: localizeReply(lang, {
          hinglish: `"${customerName}" se kai customers match huye. Kripya sahi naam bolo ya confirm card mein customer choose karein.`,
          hi: `"${customerName}" से कई ग्राहक मिले। सही नाम बताएं या पुष्टि में ग्राहक चुनें।`,
          mr: `"${customerName}" शी काही ग्राहक जुळले. योग्य नाव सांगा किंवा पुष्टीमध्ये ग्राहक निवडा.`,
          en: `Multiple customers match "${customerName}". Please say the full name or pick one on the confirmation card.`,
        }),
        extracted: { customerName, paymentAmount, paymentMethod: method },
        assistantReply: `Multiple customers matched "${customerName}".`,
      };
    }

    const matched = matches[0];
    const newRemaining = Math.max(0, matched.outstanding_balance - paymentAmount!);
    return {
      intent: 'RECORD_PAYMENT',
      confidence: 0.95,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted: {
        customerId: matched.id,
        customerName: matched.name,
        paymentAmount,
        paymentMethod: method,
      },
      assistantReply: localizeReply(lang, {
        hinglish: `${matched.name} ka ${formatInr(paymentAmount!)} (${method}) payment record karein? Iske baad baaki balance ${formatInr(newRemaining)} hoga.`,
        hi: `${matched.name} का ${formatInr(paymentAmount!)} (${method}) पेमेंट दर्ज करें? इसके बाद बाकी राशि ${formatInr(newRemaining)} होगी।`,
        mr: `${matched.name} यांचे ${formatInr(paymentAmount!)} (${method}) पेमेंट नोंदवायचे का? त्यानंतर ${formatInr(newRemaining)} बाकी राहतील.`,
        en: `Confirm recording ${formatInr(paymentAmount!)} (${method}) from ${matched.name}? Remaining balance will be ${formatInr(newRemaining)}.`,
      }),
    };
  }

  // 8. Action: Update Job Status ("Rahul ka kaam complete ho gaya", "working at Rahul's home")
  const onSiteCustomer = extractOnSiteCustomerName(lower) || extractOnSiteCustomerName(normalized);
  const statusCustomerName = customerName || onSiteCustomer;

  if (isJobStatusUpdateUtterance(lower, detectedStatus)) {
    if (!statusCustomerName && isJobPronounReference(lower) && context?.activeJobId) {
      const active = getJobById(context.activeJobId);
      if (active && active.status !== 'Cancelled' && active.status !== 'Completed') {
        return {
          intent: 'UPDATE_JOB_STATUS',
          confidence: 0.9,
          source: 'deterministic',
          transcript,
          normalizedTranscript: normalized,
          requiresConfirmation: true,
          needsClarification: false,
          missingFields: [],
          extracted: {
            customerId: active.customer_id,
            customerName: active.customer_name,
            jobId: active.id,
            service: active.service_type,
            jobStatus: detectedStatus,
            updateField: 'status',
          },
          assistantReply: localizeReply(lang, {
            hinglish: `${active.customer_name} ka "${active.service_type}" job status "${detectedStatus}" update karein?`,
            hi: `${active.customer_name} का "${active.service_type}" जॉब स्टेटस "${detectedStatus}" करें?`,
            mr: `${active.customer_name} यांचे "${active.service_type}" काम "${detectedStatus}" करायचे का?`,
            en: `Confirm updating ${active.customer_name}'s "${active.service_type}" job to ${detectedStatus}?`,
          }),
        };
      }
    }

    if (!statusCustomerName) {
      return {
        intent: 'UPDATE_JOB_STATUS',
        confidence: 0.72,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerName'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: `Kis customer ka job "${detectedStatus}" mark karna hai? Naam batayein.`,
          hi: `किस ग्राहक का काम "${detectedStatus}" करना है? नाम बताएं।`,
          mr: `कोणत्या ग्राहकाचे काम "${detectedStatus}" करायचे आहे? नाव सांगा.`,
          en: `Which customer's job should be marked as ${detectedStatus}?`,
        }),
        extracted: { jobStatus: detectedStatus },
        assistantReply: 'Need customer name to update job.',
      };
    }

    let matches = findCustomersByNameForVoice(statusCustomerName);
    if (matches.length === 0 && statusCustomerName.includes(' ')) {
      const first = statusCustomerName.split(/\s+/)[0];
      matches = findCustomersByNameForVoice(first);
    }
    if (matches.length === 0) {
      return {
        intent: 'UPDATE_JOB_STATUS',
        confidence: 0.75,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerId'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: `"${statusCustomerName}" naam ka customer nahi mila.`,
          hi: `"${statusCustomerName}" नाम का ग्राहक नहीं मिला।`,
          mr: `"${statusCustomerName}" नावाचा ग्राहक सापडला नाही.`,
          en: `No customer named "${statusCustomerName}" was found.`,
        }),
        extracted: { customerName: statusCustomerName, jobStatus: detectedStatus },
        assistantReply: 'Customer not found.',
      };
    }

    if (matches.length > 1) {
      return {
        intent: 'UPDATE_JOB_STATUS',
        confidence: 0.7,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerId'],
        ambiguousCustomers: matches.map((m) => ({ id: m.id, name: m.name, phone: m.phone })),
        clarificationQuestion: localizeReply(lang, {
          hinglish: `"${statusCustomerName}" se kai customers match huye. Pura naam batayein.`,
          hi: `"${statusCustomerName}" से कई ग्राहक मिले। पूरा नाम बताएं।`,
          mr: `"${statusCustomerName}" शी काही ग्राहक जुळले. पूर्ण नाव सांगा.`,
          en: `More than one customer matches "${statusCustomerName}". Please say the full name.`,
        }),
        extracted: { customerName: statusCustomerName, jobStatus: detectedStatus },
        assistantReply: 'Multiple customers matched. Ask which one.',
      };
    }

    const customer = matches[0];
    const matchedJobs = matchOpenJobs(listJobs({ customerId: customer.id }), { serviceHint: service });

    if (matchedJobs.kind === 'many') {
      const hint = matchedJobs.jobs
        .slice(0, 4)
        .map((j) => j.service_type)
        .join(', ');
      return {
        intent: 'UPDATE_JOB_STATUS',
        confidence: 0.7,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['jobId'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: `${customer.name} ke kai jobs hain (${hint}). Kaunsa "${detectedStatus}" mark karna hai?`,
          hi: `${customer.name} के कई जॉब हैं (${hint})। कौन सा "${detectedStatus}" करें?`,
          mr: `${customer.name} यांची अनेक कामे आहेत (${hint}). कोणते "${detectedStatus}" करायचे?`,
          en: `${customer.name} has several jobs (${hint}). Which one should be marked ${detectedStatus}?`,
        }),
        extracted: { customerId: customer.id, customerName: customer.name, jobStatus: detectedStatus },
        assistantReply: 'Multiple jobs — clarify which status to update.',
      };
    }

    const targetJob = matchedJobs.kind === 'one' ? matchedJobs.job : undefined;

    if (!targetJob) {
      return {
        intent: 'UPDATE_JOB_STATUS',
        confidence: 0.75,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['jobId'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: `${customer.name} ka koi active job database mein nahi hai. Pehle job add karein.`,
          hi: `${customer.name} का कोई सक्रिय काम नहीं मिला। पहले काम जोड़ें।`,
          mr: `${customer.name} यांचे कोणतेही सक्रिय काम नाही. आधी काम जोडा.`,
          en: `No active job found for ${customer.name}. Please add a job first.`,
        }),
        extracted: { customerId: customer.id, customerName: customer.name, jobStatus: detectedStatus },
        assistantReply: localizeReply(lang, {
          hinglish: 'Customer ka koi job nahi mila.',
          hi: 'ग्राहक का कोई काम नहीं मिला।',
          mr: 'ग्राहकाचे काम सापडले नाही.',
          en: 'No job found for this customer.',
        }),
      };
    }

    return {
      intent: 'UPDATE_JOB_STATUS',
      confidence: 0.94,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted: {
        customerId: customer.id,
        customerName: customer.name,
        jobId: targetJob.id,
        service: targetJob.service_type,
        jobStatus: detectedStatus,
        updateField: 'status',
      },
      assistantReply: localizeReply(lang, {
        hinglish: `${customer.name} ka "${targetJob.service_type}" job status "${detectedStatus}" update karein?`,
        hi: `${customer.name} का "${targetJob.service_type}" जॉब स्टेटस "${detectedStatus}" करें?`,
        mr: `${customer.name} यांचे "${targetJob.service_type}" काम "${detectedStatus}" करायचे का?`,
        en: `Confirm updating ${customer.name}'s "${targetJob.service_type}" job to ${detectedStatus}?`,
      }),
    };
  }

  // 9. Action: Create Customer only (no service mentioned)
  const createCustomerPhrase =
    (/\b(customer|client)\b/i.test(lower) && /\b(add|create|naya|new|jodo)\b/i.test(lower) && !service) ||
    /\badd\s+(?:a\s+)?new\s+customer\b/i.test(lower) ||
    (/\bnamed\b/i.test(lower) && /\b(?:phone|mobile|number)\b/i.test(lower) && !service);
  if (createCustomerPhrase) {
    const missing: string[] = [];
    if (!customerName) missing.push('customerName');
    return {
      intent: 'CREATE_CUSTOMER',
      confidence: missing.length === 0 ? 0.9 : 0.68,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: missing.length === 0,
      needsClarification: missing.length > 0,
      missingFields: missing,
      clarificationQuestion:
        missing.length > 0
          ? localizeReply(lang, {
              hinglish: 'Naye customer ka naam aur phone number batayein.',
              hi: 'नए ग्राहक का नाम और फ़ोन नंबर बताएं।',
              mr: 'नव्या ग्राहकाचे नाव आणि फोन नंबर सांगा.',
              en: 'Please share the new customer’s name and phone number.',
            })
          : undefined,
      extracted: { customerName, phone },
      assistantReply: customerName
        ? localizeReply(lang, {
            hinglish: `Naya customer "${customerName}"${phone ? ` (${phone})` : ''} add karein?`,
            hi: `नया ग्राहक "${customerName}"${phone ? ` (${phone})` : ''} जोड़ें?`,
            mr: `नवीन ग्राहक "${customerName}"${phone ? ` (${phone})` : ''} जोडायचे का?`,
            en: `Add new customer "${customerName}"${phone ? ` (${phone})` : ''}?`,
          })
        : localizeReply(lang, {
            hinglish: 'Customer ka naam missing hai.',
            hi: 'ग्राहक का नाम नहीं मिला।',
            mr: 'ग्राहकाचे नाव सापडले नाही.',
            en: 'Customer name is missing.',
          }),
    };
  }

  if (isWorkShiftStatement(lower) && !isExistingJobUpdateRequest(lower)) {
    return {
      intent: 'UNKNOWN',
      confidence: 0.35,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['intent'],
      clarificationQuestion: localizeReply(lang, {
        hinglish: 'Ye appointment update nahi laga. Time badalna ho to "appointment" ya "time" boliye.',
        hi: 'यह अपॉइंटमेंट बदलाव नहीं लगा। समय बदलना हो तो "समय" बोलें।',
        mr: 'हा अपॉइंटमेंट बदल वाटला नाही. वेळ बदलायची असल्यास "वेळ" म्हणा.',
        en: 'That did not sound like an appointment change. Name the appointment or time if you want to reschedule.',
      }),
      extracted: {},
      assistantReply: 'Work-shift sentence is not an appointment update.',
    };
  }

  // 10. Action: Create Job — only when the action is a new booking, or there is no open job to update.
  if (service || /\b(job|kaam|appointment|repair|service|add|create|book|schedule)\b/i.test(lower)) {
    if (!isExplicitJobCreate(lower) && customerName) {
      const nameMatches = findCustomersByNameForVoice(customerName);
      if (nameMatches.length === 1) {
        const open = matchOpenJobs(listJobs({ customerId: nameMatches[0].id }), { serviceHint: service });
        if (open.kind === 'one' || open.kind === 'many') {
          const hint =
            open.kind === 'many'
              ? open.jobs
                  .slice(0, 4)
                  .map((j) => j.service_type)
                  .join(', ')
              : open.job.service_type;
          return {
            intent: 'UPDATE_JOB_APPOINTMENT',
            confidence: 0.6,
            source: 'deterministic',
            transcript,
            normalizedTranscript: normalized,
            requiresConfirmation: false,
            needsClarification: true,
            missingFields: ['intent'],
            clarificationQuestion: localizeReply(lang, {
              hinglish: `${nameMatches[0].name} ka open job pehle se hai (${hint}). Usi ko update karna hai, ya naya job? Naye job ke liye "naya job banao" bolein.`,
              hi: `${nameMatches[0].name} का काम पहले से है (${hint})। अपडेट करें या नया जॉब?`,
              mr: `${nameMatches[0].name} यांचे काम आधीच आहे (${hint}). अपडेट करायचे की नवीन काम?`,
              en: `${nameMatches[0].name} already has an open job (${hint}). Should that be updated, or do you want a new job? Say "naya job banao" to create one.`,
            }),
            extracted: {
              customerId: nameMatches[0].id,
              customerName: nameMatches[0].name,
              service,
              jobId: open.kind === 'one' ? open.job.id : undefined,
            },
            assistantReply: 'Existing job — clarify update or new job.',
          };
        }
      }
    }

    const missing: string[] = [];
    if (!customerName) missing.push('customerName');
    if (!service) missing.push('service');

    const matches = customerName ? findCustomersByNameForVoice(customerName) : [];
    const matchedCustomer = matches.length === 1 ? matches[0] : undefined;
    const status: JobStatus = appointmentAt ? 'Scheduled' : 'New';

    if (matches.length > 1) {
      return {
        intent: 'CREATE_JOB',
        confidence: 0.55,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerName'],
        ambiguousCustomers: matches.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
        clarificationQuestion: localizeReply(lang, {
          hinglish: `"${customerName}" se kai customers match huye. Sahi poora naam bolein ya confirm card par choose karein.`,
          hi: `"${customerName}" से कई ग्राहक मिले। सही पूरा नाम बोलें या पुष्टि कार्ड पर चुनें।`,
          mr: `"${customerName}" शी काही ग्राहक जुळले. योग्य नाव सांगा किंवा कार्डवर निवडा.`,
          en: `Multiple customers match "${customerName}". Please say the full name or pick on the confirmation card.`,
        }),
        extracted: {
          customerName,
          phone,
          service,
          appointmentAt,
          appointmentDisplay,
          estimatedCost,
          jobStatus: status,
        },
        assistantReply: 'Ambiguous customer name.',
      };
    }

    if (customerExtraction.ambiguous || (customerExtraction.dbAmbiguous && customerExtraction.dbAmbiguous.length > 1)) {
      const nameHint =
        customerExtraction.candidates.length > 0
          ? customerExtraction.candidates.slice(0, 4).join(', ')
          : '';
      return {
        intent: 'CREATE_JOB',
        confidence: 0.55,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerName'],
        ambiguousCustomers: customerExtraction.dbAmbiguous,
        clarificationQuestion: localizeReply(lang, {
          hinglish: nameHint
            ? `Kaunse customer ke liye job hai? Naam clear karein (${nameHint}).`
            : 'Customer ka naam clear nahi hai. Sirf customer ka naam bolkar dubara batayein.',
          hi: nameHint
            ? `किस ग्राहक के लिए जॉब है? नाम स्पष्ट करें (${nameHint})।`
            : 'ग्राहक का नाम साफ नहीं है। केवल ग्राहक का नाम बोलकर दोहराएं।',
          mr: nameHint
            ? `कोणत्या ग्राहकासाठी काम आहे? नाव स्पष्ट करा (${nameHint}).`
            : 'ग्राहकाचे नाव स्पष्ट नाही. फक्त नाव पुन्हा सांगा.',
          en: nameHint
            ? `Which customer is this job for? Please clarify the name (${nameHint}).`
            : 'The customer name is unclear. Please say the customer name again.',
        }),
        extracted: {
          customerId: matchedCustomer?.id,
          customerName,
          phone,
          service,
          appointmentAt,
          appointmentDisplay,
          estimatedCost,
          jobStatus: status,
        },
        assistantReply: 'Ambiguous customer name.',
      };
    }

    if (apptIssue === 'missing_day' && (appointmentAt || hasExplicitCalendarDate(lower))) {
      const healed = extractAppointment(normalized);
      if (healed.appointmentAt) {
        appointmentAt = healed.appointmentAt;
        appointmentDisplay = healed.appointmentDisplay;
        apptIssue = healed.issue;
      }
    }

    if (missing.includes('customerName') && !customerName && appointmentAt) {
      return {
        intent: 'CREATE_JOB',
        confidence: 0.6,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['customerName'],
        clarificationQuestion: localizeReply(lang, {
          hinglish:
            'Customer ka naam clear nahi hai (sirf number ya code mat bolein). Poora naam batayein — date aur time samajh aa gaye.',
          hi: 'ग्राहक का नाम साफ नहीं है। पूरा नाम बताएं — तारीख और समय समझ आ गए।',
          mr: 'ग्राहकाचे नाव स्पष्ट नाही. पूर्ण नाव सांगा — तारीख आणि वेळ समजली.',
          en: 'The customer name is unclear. Please give the full customer name — the appointment date and time are understood.',
        }),
        extracted: {
          customerId: matchedCustomer?.id,
          phone,
          service,
          appointmentAt,
          appointmentDisplay,
          estimatedCost,
          jobStatus: status,
        },
        assistantReply: 'Need customer name.',
      };
    }

    if (apptIssue === 'ambiguous_date') {
      return {
        intent: 'CREATE_JOB',
        confidence: 0.5,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['appointmentAt'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: 'Tareekh clear nahi hai. Exact din batayein — aaj, kal, parso ya 1 December?',
          hi: 'तारीख साफ नहीं है। सही दिन बताएं — आज, कल, परसों या 1 दिसंबर?',
          mr: 'तारीख स्पष्ट नाही. अचूक दिवस सांगा — आज, उद्या, परवा किंवा 1 डिसेंबर?',
          en: 'The date was unclear. Please say the exact day — today, tomorrow, or a calendar date.',
        }),
        extracted: {
          customerName,
          service,
          appointmentDisplay,
          estimatedCost,
          phone,
          jobStatus: status,
        },
        assistantReply: 'Ambiguous appointment date.',
      };
    }
    if (apptIssue === 'missing_day' && !appointmentAt && !hasExplicitCalendarDate(lower)) {
      return {
        intent: 'CREATE_JOB',
        confidence: 0.55,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['appointmentAt'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: 'Samay mil gaya, par din clear nahi hai. Aaj, kal ya parso kab?',
          hi: 'समय मिला, लेकिन दिन साफ नहीं है। आज, कल या परसों कब?',
          mr: 'वेळ मिळाली, पण दिवस स्पष्ट नाही. आज, उद्या किंवा परवा?',
          en: 'Time was understood but which day — today, tomorrow, or day after?',
        }),
        extracted: {
          customerName,
          service,
          appointmentDisplay,
          estimatedCost,
          phone,
          jobStatus: status,
        },
        assistantReply: 'Need appointment day.',
      };
    }
    if (apptIssue === 'missing_time') {
      return {
        intent: 'CREATE_JOB',
        confidence: 0.55,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['appointmentAt'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: 'Din mil gaya, par kitne baje ka appointment hai?',
          hi: 'दिन मिला, लेकिन कितने बजे का समय है?',
          mr: 'दिवस मिळाला, पण किती वाजता?',
          en: 'Which time should the appointment be?',
        }),
        extracted: {
          customerName,
          service,
          appointmentAt,
          appointmentDisplay,
          estimatedCost,
          phone,
          jobStatus: status,
        },
        assistantReply: 'Need appointment time.',
      };
    }
    if (apptIssue === 'past_time' && appointmentAt) {
      return {
        intent: 'CREATE_JOB',
        confidence: 0.5,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['appointmentAt'],
        clarificationQuestion: localizeReply(lang, {
          hinglish: `Yeh samay aaj ke liye already beet chuka hai (${appointmentDisplay}). Kal ya doosra time batayein.`,
          hi: `यह समय आज के लिए बीत चुका है (${appointmentDisplay}). कल या दूसरा समय बताएं।`,
          mr: `हा वेळ आजसाठी निघून गेला (${appointmentDisplay}). उद्या किंवा दुसरी वेळ सांगा.`,
          en: `That time has already passed today (${appointmentDisplay}). Please pick another time.`,
        }),
        extracted: { customerName, service, appointmentAt, appointmentDisplay, estimatedCost, jobStatus: status },
        assistantReply: 'Past appointment time.',
      };
    }

    if (missing.length > 0) {
      const clarify =
        missing.length === 1 && missing[0] === 'customerName'
          ? localizeReply(lang, {
              hinglish: 'Customer ka naam batayein.',
              hi: 'ग्राहक का नाम बताएं।',
              mr: 'ग्राहकाचे नाव सांगा.',
              en: 'Please tell me the customer name.',
            })
          : localizeReply(lang, {
              hinglish: `Job add karne ke liye ${!customerName ? 'customer ka naam' : ''}${!customerName && !service ? ' aur ' : ''}${!service ? 'service type (jaise AC repair)' : ''} batayein.`,
              hi: `जॉब जोड़ने के लिए ${!customerName ? 'ग्राहक का नाम' : ''}${!customerName && !service ? ' और ' : ''}${!service ? 'सर्विस (जैसे AC repair)' : ''} बताएं।`,
              mr: `काम जोडण्यासाठी ${!customerName ? 'ग्राहकाचे नाव' : ''}${!customerName && !service ? ' आणि ' : ''}${!service ? 'सर्व्हिस (उदा. AC repair)' : ''} सांगा.`,
              en: `Please provide the ${missing.join(' and ')} to create this job.`,
            });
      return {
        intent: 'CREATE_JOB',
        confidence: 0.65,
        source: 'deterministic',
        transcript,
        normalizedTranscript: normalized,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: missing,
        clarificationQuestion: clarify,
        extracted: {
          customerId: matchedCustomer?.id,
          customerName,
          phone,
          service,
          appointmentAt,
          appointmentDisplay,
          estimatedCost,
          jobStatus: status,
        },
        assistantReply: 'Missing mandatory job information.',
      };
    }

    const displayName = matchedCustomer ? matchedCustomer.name : customerName!;
    const costPart = estimatedCost ? `, Estimate ${formatInr(estimatedCost)}` : '';
    const apptPart = appointmentDisplay ? `, ${appointmentDisplay}` : '';

    const jobConfidence = scoreCreateJobExtraction({
      customerName: displayName,
      service,
      appointmentAt,
      estimatedCost,
      apptIssue,
    });

    return {
      intent: 'CREATE_JOB',
      confidence: jobConfidence,
      source: 'deterministic',
      transcript,
      normalizedTranscript: normalized,
      requiresConfirmation: true,
      needsClarification: false,
      missingFields: [],
      extracted: {
        customerId: matchedCustomer?.id,
        customerName: displayName,
        phone,
        service,
        appointmentAt,
        appointmentDisplay,
        estimatedCost: estimatedCost ?? 0,
        jobStatus: status,
      },
      assistantReply: localizeReply(lang, {
        hinglish: `${displayName} ke liye "${service}" job save karein? (${status}${apptPart}${costPart})`,
        hi: `${displayName} के लिए "${service}" जॉब सेव करें? (${status}${apptPart}${costPart})`,
        mr: `${displayName} यांच्यासाठी "${service}" काम सेव्ह करायचे का? (${status}${apptPart}${costPart})`,
        en: `Confirm saving "${service}" job for ${displayName}? (${status}${apptPart}${costPart})`,
      }),
    };
  }

  return {
    intent: 'UNKNOWN' as VoiceIntent,
    confidence: 0.25,
    source: 'deterministic',
    transcript,
    normalizedTranscript: normalized,
    requiresConfirmation: false,
    needsClarification: true,
    missingFields: ['intent'],
    clarificationQuestion: localizeReply(lang, {
      hinglish: 'Mujhe command samajh nahi aaya. Aap bol sakte hain: "Rahul ka AC repair job add karo", "Rahul ka kaam complete ho gaya", ya "Rahul ne 500 rupaye diye".',
      hi: 'मुझे कमांड समझ नहीं आया। कृपया बोलें: "राहुल का एसी रिपेयर जॉब ऐड करो" या "राहुल ने 500 रुपये दिए"।',
      mr: 'मला कमांड समजला नाही. तुम्ही असे बोलू शकता: "राहुलचा एसी रिपेअर जॉब ॲड करा" किंवा "राहुलने 500 रुपये दिले".',
      en: 'I could not understand that command. Try saying: "Add AC repair job for Rahul", "Rahul paid 500", or "How many payments are pending?".',
    }),
    extracted: { customerName, service, estimatedCost, appointmentAt, appointmentDisplay },
    assistantReply: 'Command not recognized.',
  };
}

const jobDraftNlpBundle: JobDraftNlpExtractors = {
  normalizeMultilingualText,
  applyCorrections,
  extractCustomerName,
  extractService,
  extractAppointment,
  extractAmounts,
  titleCase,
  isPlausiblePersonToken,
};

function conversationExtractors(): ConversationExtractors {
  return {
    normalize: (text) => applyCorrections(normalizeMultilingualText(text)),
    extractCustomerName,
    extractService,
    extractAmounts,
    extractAppointment,
    isPlausiblePersonToken,
    titleCase,
  };
}

function attachConversationalStatusDraft(
  result: ParsedVoiceCommand,
  conversation?: import('./voiceConversation.js').VoiceConversation | null,
): ParsedVoiceCommand {
  if (result.intent !== 'UPDATE_JOB_STATUS' || !result.requiresConfirmation || result.needsClarification) return result;
  if (!result.extracted.jobId || !result.extracted.jobStatus) return result;
  const job = getJobById(result.extracted.jobId);
  if (!job) return result;
  if (conversation?.allowedJobIds?.length && !conversation.allowedJobIds.includes(job.id)) {
    return {
      ...result,
      requiresConfirmation: false,
      needsClarification: true,
      missingFields: ['jobId'],
      clarificationQuestion: localizeReply(getSettings().response_language, {
        hinglish: 'Yeh job ab list se match nahi karta. Dubara choose karein.',
        hi: 'यह जॉब अब सूची से मेल नहीं खाता। फिर से चुनें।',
        mr: 'हे काम आता यादीत जुळत नाही. पुन्हा निवडा.',
        en: 'That job no longer matches the list. Please choose again.',
      }),
      updateDraft: undefined,
    };
  }
  if (conversation?.allowedJobIds?.length) {
    const refreshed = getJobById(job.id);
    if (!refreshed || refreshed.status === 'Completed' || refreshed.status === 'Cancelled') {
      return {
        ...result,
        requiresConfirmation: false,
        needsClarification: true,
        missingFields: ['jobId'],
        clarificationQuestion: localizeReply(getSettings().response_language, {
          hinglish: 'Yeh job ab complete ho chuka hai ya list se hat gaya hai.',
          hi: 'यह जॉब अब पूरा हो चुका है या सूची से हट गया है।',
          mr: 'हे काम आता पूर्ण झाले आहे किंवा यादीत नाही.',
          en: 'That job is already completed or no longer on the list.',
        }),
        updateDraft: undefined,
      };
    }
  }
  const updateDraft = issueUpdateDraft({
    action: 'UPDATE_JOB_FIELD',
    jobId: job.id,
    customerId: job.customer_id,
    field: 'status',
    existingValue: job.status,
    proposedValue: result.extracted.jobStatus,
    recordUpdatedAt: job.updated_at,
    displayExisting: job.status,
    displayProposed: result.extracted.jobStatus,
  });
  return {
    ...result,
    extracted: {
      ...result.extracted,
      customerId: job.customer_id,
      customerName: job.customer_name,
      service: job.service_type,
      jobId: job.id,
    },
    updateDraft,
  };
}

function applyConversationStep(transcript: string, step: Exclude<ConversationStep, { type: 'fresh' }>): ParsedVoiceCommand {
  if (step.type === 'ask') return conversationAskCommand(step, transcript);
  if (step.type === 'expired') return conversationTerminalCommand('expired', transcript);
  if (step.type === 'cancelled') return conversationTerminalCommand('cancelled', transcript, step.action);
  const parsed = interpretDeterministically(step.sentence, {
    activeJobId: step.conversation.activeJobId ?? undefined,
  });
  const withDraft =
    step.conversation.activeAction === 'MARK_JOB_COMPLETE' ? attachConversationalStatusDraft(parsed, step.conversation) : parsed;
  return {
    ...withDraft,
    transcript,
    conversation: syncVoiceConversation(step.conversation, withDraft),
  };
}

export async function interpretVoiceCommand(
  transcript: string,
  options?: {
    jobDraft?: JobVoiceDraft | null;
    conversation?: VoiceConversation | null;
    quickAction?: VoiceQuickAction;
    conversationSelection?: { jobId?: number; customerId?: number };
    confirmationRevision?: ConfirmationRevisionContext | null;
  }
): Promise<ParsedVoiceCommand> {
  if (options?.quickAction) {
    const step = beginVoiceQuickAction(options.quickAction);
    if (step.type === 'fresh') return interpretVoiceCommand(transcript);
    return applyConversationStep(transcript, step);
  }
  if (options?.conversation) {
    options.conversation = normalizeVoiceConversation(options.conversation);
    const cleaned = conversationExtractors()
      .normalize(transcript)
      .replace(/[.?!।]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned && isDraftCancelUtterance(cleaned)) {
      return conversationTerminalCommand('cancelled', transcript, options.conversation.activeAction);
    }
  }
  if (options?.conversation && (options.conversationSelection?.jobId || options.conversationSelection?.customerId)) {
    const picked = applyConversationListSelection(options.conversation, options.conversationSelection);
    if (picked) return applyConversationStep(transcript || 'selection', picked);
    return conversationTerminalCommand('expired', transcript || 'selection', options.conversation.activeAction);
  }
  if (options?.conversation) {
    const step = continueVoiceConversation(transcript, options.conversation, conversationExtractors());
    if (step.type !== 'fresh') return applyConversationStep(transcript, step);
  }

  if (options?.confirmationRevision && options.conversation?.conversationStatus !== 'READY') {
    const revised = tryRevisePendingConfirmation(transcript, options.confirmationRevision);
    if (revised) {
      return {
        ...revised,
        conversation: options.conversation ?? null,
      };
    }
  }

  const incomingDraft = options?.jobDraft ?? null;
  const activeJobId =
    typeof incomingDraft?.extracted.jobId === 'number' ? incomingDraft.extracted.jobId : undefined;
  const voiceContext: VoiceInterpretContext = { activeJobId };

  let activeDraft = incomingDraft;

  if (incomingDraft?.intent === 'CREATE_JOB') {
    const continued = tryContinueJobDraft(transcript, incomingDraft, jobDraftNlpBundle);
    if (typeof continued === 'object') {
      return continued;
    }
    const probe = interpretDeterministically(transcript, voiceContext);
    if (shouldClearDraftForNewCommand(probe)) {
      const base = await interpretVoiceCommandInner(transcript, voiceContext);
      return { ...base, jobDraft: null, draftCleared: true };
    }
    if (
      probe.intent === 'CREATE_JOB' &&
      (probe.extracted.service || probe.extracted.appointmentAt) &&
      incomingDraft.missingFields.length === 0
    ) {
      activeDraft = null;
    }
  }

  let result = await interpretVoiceCommandInner(transcript, voiceContext);

  if (result.intent === 'CREATE_JOB' && (result.needsClarification || result.requiresConfirmation)) {
    const draft = buildJobDraftFromParse(result, transcript, activeDraft);
    return finalizeJobDraft(draft, jobDraftNlpBundle);
  }

  return { ...result, conversation: options?.conversation ? null : result.conversation ?? null };
}

async function interpretVoiceCommandInner(
  transcript: string,
  context?: VoiceInterpretContext,
): Promise<ParsedVoiceCommand> {
  // Always produce reliable deterministic interpretation; optionally enrich via LLM only if configured
  const deterministic = interpretDeterministically(transcript, context);
  const trustDeterministic = new Set<VoiceIntent>([
    'UPDATE_JOB_STATUS',
    'UPDATE_JOB_APPOINTMENT',
    'RECORD_PAYMENT',
    'CREATE_JOB',
    'CREATE_CUSTOMER',
    'CHECK_PENDING_PAYMENTS',
    'LIST_TODAYS_JOBS',
    'LIST_UPCOMING_JOBS',
    'GET_CUSTOMER_HISTORY',
    'GET_DASHBOARD_SUMMARY',
  ]);
  if (deterministic.intent !== 'UNKNOWN' && (trustDeterministic.has(deterministic.intent) || !deterministic.needsClarification)) {
    return deterministic;
  }

  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!openAiKey && !geminiKey) {
    return deterministic;
  }

  // Optional LLM fallback for very free-form utterances when an API key is provided
  try {
    if (openAiKey) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openAiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content:
                'Extract RepairSaathi intent JSON with keys: intent (CREATE_CUSTOMER|CREATE_JOB|UPDATE_JOB_STATUS|RECORD_PAYMENT|CHECK_PENDING_PAYMENTS|LIST_TODAYS_JOBS|LIST_UPCOMING_JOBS|GET_CUSTOMER_HISTORY|GET_DASHBOARD_SUMMARY), customerName, service, estimatedCost, paymentAmount, jobStatus, appointmentText.',
            },
            { role: 'user', content: transcript },
          ],
        }),
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (typeof parsed.intent === 'string' && parsed.intent !== 'UNKNOWN') {
            // Re-run deterministic parser on synthesized English/Hinglish hint so DB matching & QA remain 100% grounded
            const synthesized = [
              parsed.customerName ? `${parsed.customerName} ka` : '',
              parsed.service || '',
              parsed.appointmentText || '',
              parsed.estimatedCost ? `estimate ${parsed.estimatedCost} rupaye` : '',
              parsed.paymentAmount ? `ne ${parsed.paymentAmount} rupaye diye` : '',
              parsed.jobStatus ? `kaam ${parsed.jobStatus}` : '',
            ]
              .filter(Boolean)
              .join(' ');
            const grounded = interpretDeterministically(synthesized || transcript);
            if (grounded.intent !== 'UNKNOWN') {
              return { ...grounded, transcript, source: 'openai' };
            }
          }
        }
      }
    }
  } catch {
    // Gracefully ignore external API failure and keep deterministic fallback
  }

  return deterministic;
}
