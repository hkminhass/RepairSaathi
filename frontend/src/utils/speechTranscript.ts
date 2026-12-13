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
  for (let overlap = maxOverlap; overlap > 0; overlap--) {
    if (b.slice(-overlap).toLowerCase() === s.slice(0, overlap).toLowerCase()) {
      return normalizeSpeechSpaces(`${b}${s.slice(overlap)}`);
    }
  }
  const bWords = b.split(/\s+/);
  const sWords = s.split(/\s+/);
  const maxWordOverlap = Math.min(bWords.length, sWords.length);
  for (let w = maxWordOverlap; w > 0; w--) {
    const tail = bWords.slice(-w).join(' ').toLowerCase();
    const head = sWords.slice(0, w).join(' ').toLowerCase();
    if (tail && tail === head) {
      return normalizeSpeechSpaces(`${bWords.join(' ')} ${sWords.slice(w).join(' ')}`);
    }
  }
  return normalizeSpeechSpaces(`${b} ${s}`);
}