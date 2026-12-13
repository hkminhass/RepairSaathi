/** Abort the active quick action / draft. Keep in sync with backend voiceActionCancel.ts */

export function normalizeCancelText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:।"'’`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isVoiceActionCancelUtterance(text: string): boolean {
  const lower = normalizeCancelText(text);
  if (!lower) return false;

  if (
    /\b(cancel\s+(the\s+|this\s+|that\s+|isko\s+|ye\s+)?(job|task|kaam|repair|payment|action)s?|isko\s+cancel|ye\s+cancel|(job|task|kaam|repair)s?\s+(ko\s+)?cancel|cancel\s+(the\s+)?task)\b/i.test(
      lower,
    )
  ) {
    return true;
  }

  if (
    /\b(cancel\s+karo|cancel\s+kara|cancel\s+kar\s*do|chhod\s*do|chod\s*do|band\s*kar|radd\s*kar|drop\s*it|forget\s*it|nahi\s*chahiye|mat\s*karo|रद्द(\s+करो|\s+करा|\s+कर)?)\b/i.test(
      lower,
    )
  ) {
    return true;
  }

  if (/रद्द/u.test(lower)) return true;

  if (!/\b(cancel|cancelled|canceled|radd)\b/i.test(lower)) return false;

  if (/\b(add|create|new)\b[\w\s]{0,24}\b(job|kaam|repair)\b/i.test(lower)) return false;
  if (/\b(job|kaam|repair)\b[\w\s]{0,24}\b(add|banana|banao|create|lagao|lagana)\b/i.test(lower)) return false;

  return true;
}