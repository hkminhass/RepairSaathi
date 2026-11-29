export function normalizeSpeechSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Append a new final STT chunk without duplicating overlap from recognition restarts. */
export function appendSpeechSegment(base: string, segment: string): string {
  const b = normalizeSpeechSpaces(base);
  const s = normalizeSpeechSpaces(segment);
  if (!s) return b;
  if (!b) return s;
  if (b === s) return b;
  const bLow = b.toLowerCase();
  const sLow = s.toLowerCase();
  if (bLow.endsWith(sLow)) return b;
  if (sLow.startsWith(bLow)) return s;
  if (bLow.includes(sLow) && s.length < b.length) return b;
  const maxOverlap = Math.min(b.length, s.length);
  for (let overlap = maxOverlap; overlap > 2; overlap--) {
    if (b.slice(-overlap).toLowerCase() === s.slice(0, overlap).toLowerCase()) {
      return normalizeSpeechSpaces(`${b}${s.slice(overlap)}`);
    }
  }
  return normalizeSpeechSpaces(`${b} ${s}`);
}