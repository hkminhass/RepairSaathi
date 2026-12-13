import type { VoiceLanguage } from '../types';

const LOCALES: Record<VoiceLanguage, string> = {
  /** Indian English handles Hinglish code-switch better than hi-IN alone. */
  hinglish: 'en-IN',
  'hi-IN': 'hi-IN',
  'mr-IN': 'mr-IN',
  'en-IN': 'en-IN',
};

export function speechRecognitionLocale(language: VoiceLanguage): string {
  return LOCALES[language] ?? 'en-IN';
}