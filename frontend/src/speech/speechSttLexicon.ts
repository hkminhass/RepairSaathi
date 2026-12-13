/**
 * STT-only phrase fixes (homophones / common Chrome mis-hears for repair speech).
 * Does not extract fields or invent customer data — only rewrites likely misrecognitions.
 */
export type SttLexiconRule = { pattern: RegExp; replacement: string };

export const STT_LEXICON_RULES: SttLexiconRule[] = [
  { pattern: /\bwashing\s+mission\b/gi, replacement: 'washing machine' },
  { pattern: /\bwashing\s+masheen\b/gi, replacement: 'washing machine' },
  { pattern: /\bpressure\s+coked\b/gi, replacement: 'PCB' },
  { pattern: /\bpee\s*c\s*b\b/gi, replacement: 'PCB' },
  { pattern: /\bp\s*c\s*b\b/gi, replacement: 'PCB' },
  { pattern: /\bcompress\s+her\b/gi, replacement: 'compressor' },
  { pattern: /\bcompresser\b/gi, replacement: 'compressor' },
  { pattern: /\bcondensor\b/gi, replacement: 'condenser' },
  { pattern: /\bthermostate\b/gi, replacement: 'thermostat' },
  { pattern: /\bgaser\b/gi, replacement: 'gas' },
  { pattern: /\bgas\s+refill\b/gi, replacement: 'gas refill' },
  { pattern: /\ba\s*c\s+repair\b/gi, replacement: 'AC repair' },
  { pattern: /\ba\s*c\b/gi, replacement: 'AC' },
  { pattern: /\be\s*c\b/gi, replacement: 'AC' },
  { pattern: /\bt\s*v\s+repair\b/gi, replacement: 'TV repair' },
  { pattern: /\btee\s*vee\b/gi, replacement: 'TV' },
  { pattern: /\bmicro\s*wave\b/gi, replacement: 'microwave' },
  { pattern: /\brupay\b/gi, replacement: 'rupaye' },
  { pattern: /\brupees\b/gi, replacement: 'rupaye' },
  { pattern: /\bbudge\b/gi, replacement: 'baje' },
  { pattern: /\bbaja\b/gi, replacement: 'baje' },
  { pattern: /\bcar\s+do\b/gi, replacement: 'kar do' },
  { pattern: /\bkardo\b/gi, replacement: 'kar do' },
  { pattern: /\bsev\b/gi, replacement: 'save' },
  { pattern: /\bsav\b/gi, replacement: 'save' },
  { pattern: /\bkr\s+do\b/gi, replacement: 'kar do' },
];

export function applySttLexicon(text: string): string {
  let out = text;
  for (const { pattern, replacement } of STT_LEXICON_RULES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}