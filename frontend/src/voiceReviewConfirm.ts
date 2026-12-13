/** Normalize common STT mis-hears on save/confirm phrases (not field extraction). */
export function normalizeJobReviewConfirmStt(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:।"'’`]/g, ' ')
    .replace(/\b(sev|sav|seve|safe)\b/g, 'save')
    .replace(/\b(confir|conform|cnfrm)\b/g, 'confirm')
    .replace(/\b(kr|krd)\b/g, 'kar')
    .replace(/\b(kro)\b/g, 'karo')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isLikelyConfirmationRevision(text: string): boolean {
  const lower = normalizeJobReviewConfirmStt(text);
  if (!lower) return false;
  if (hasFieldCorrectionIntent(lower)) return true;
  if (/\b(no|nahi|nahin|not|galat|wrong|actually|matlab|meant|mean|said|bol|bola|boli)\b/i.test(lower) && /\d/.test(lower)) {
    return true;
  }
  if (/\bmake\s+it\b/i.test(lower) && /\d/.test(lower)) return true;
  if (/\bnot\s+\d+\s*,\s*\d+/i.test(lower)) return true;
  if (/^\s*no\b/i.test(lower) && /\d/.test(lower)) return true;
  return false;
}

function hasFieldCorrectionIntent(normalized: string): boolean {
  return (
    /\b(change|badal|badlo|galat|wrong|update|instead)\b/i.test(normalized) &&
    /\b(name|naam|service|kaam|phone|estimate|appointment|customer|cost)\b/i.test(normalized)
  );
}

/** Job review: "save kar do", "yes save", STT-noisy "sev kar do", etc. */
export function isJobReviewApprovalPhrase(text: string): boolean {
  const lower = normalizeJobReviewConfirmStt(text);
  if (!lower) return false;
  if (hasFieldCorrectionIntent(lower)) return false;

  if (/^(yes|haan|han|confirm|save|sahi|theek|thik|correct)(\s+ji|\s+hai)?$/i.test(lower)) return true;
  if (/\b(haan\s+)?sahi\s+hai\b/i.test(lower) && !/\b(nahi|galat|wrong)\b/i.test(lower)) return true;
  if (/\bconfirm\s+(and\s+)?save\b/i.test(lower)) return true;
  if (/\byes\b/i.test(lower) && /\b(save|confirm)\b/i.test(lower)) return true;
  if (/\b(save|confirm)\s+(it|kar|karo|do|kara|kr|please)\b/i.test(lower)) return true;
  if (/\b(kar|karo)\s+do\b/i.test(lower) && /\bsave\b/i.test(lower)) return true;
  if (/\b(save|confirm)\b/i.test(lower) && lower.split(/\s+/).length <= 5) return true;
  if (/\b(sab|everything)\s+(sahi|correct|theek)\b/i.test(lower)) return true;
  return false;
}