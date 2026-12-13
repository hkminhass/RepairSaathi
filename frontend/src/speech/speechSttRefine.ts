import type { VoiceLanguage } from '../types';
import { normalizeSpeechSpaces } from '../utils/speechTranscript';
import { applySttLexicon } from './speechSttLexicon';
import { collapseSpokenDigitRuns } from './spokenDigitRuns';
import { speechRecognitionLocale } from './speechRecognitionLang';

const HINGLISH_MARKERS =
  /\b(hai|hain|ho|hoon|kar|karna|karo|kardo|naam|ka|ki|ke|ko|aur|rupaye|baje|subah|shaam|dopahar|kal|aaj|customer|appointment|repair|estimate)\b/i;

const ENGLISH_FILLER_IN_HINDI =
  /\b(the|is|are|was|were|this|that|those|these|would|should|could)\b/gi;

export function scoreSttHypothesis(text: string, language: VoiceLanguage): number {
  const locale = speechRecognitionLocale(language);
  const lower = text.toLowerCase();
  let score = Math.min(text.length, 240) / 240;
  if (locale === 'hi-IN') {
    if (/[\u0900-\u097F]/.test(text)) score += 0.35;
    const englishHits = (lower.match(ENGLISH_FILLER_IN_HINDI) || []).length;
    score -= englishHits * 0.12;
    if (HINGLISH_MARKERS.test(lower)) score += 0.15;
  } else {
    if (HINGLISH_MARKERS.test(lower)) score += 0.2;
    if (/\b(ac|tv|pcb|compressor|washing machine|fridge|geyser|motor)\b/i.test(lower)) score += 0.12;
    if (/\b\d{8,}\b/.test(text)) score += 0.08;
  }
  return score;
}

export function pickBestSttHypothesis(candidates: string[], language: VoiceLanguage): string {
  const unique = [...new Set(candidates.map((c) => normalizeSpeechSpaces(c)).filter(Boolean))];
  if (unique.length === 0) return '';
  if (unique.length === 1) return unique[0];
  let best = unique[0];
  let bestScore = scoreSttHypothesis(best, language);
  for (const alt of unique.slice(1)) {
    const s = scoreSttHypothesis(alt, language);
    if (s > bestScore) {
      best = alt;
      bestScore = s;
    }
  }
  return best;
}

/** Light STT post-process on one final segment (before merge). Not used for NLP directly on server. */
export function refineSttFinalSegment(segment: string, language: VoiceLanguage): string {
  let s = normalizeSpeechSpaces(segment);
  s = applySttLexicon(s);
  s = collapseSpokenDigitRuns(s);
  if (language === 'hi-IN' || language === 'hinglish') {
    s = s.replace(/\s+([,.!?;:])/g, '$1');
  }
  return normalizeSpeechSpaces(s);
}