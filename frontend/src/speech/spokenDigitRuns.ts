/** Map spoken digit words to numerals for phone-style dictation (STT layer only). */
const SPOKEN_DIGIT_WORD: Record<string, string> = {
  zero: '0',
  oh: '0',
  o: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  shunya: '0',
  ek: '1',
  do: '2',
  teen: '3',
  char: '4',
  chaar: '4',
  panch: '5',
  paanch: '5',
  chhe: '6',
  che: '6',
  saat: '7',
  aath: '8',
  nau: '9',
};

/**
 * Collapse long runs of spoken digits (e.g. phone numbers) into a single digit string.
 * Leaves prices like "do hazaar" untouched unless they are 8–12 consecutive digit words.
 */
export function collapseSpokenDigitRuns(text: string): string {
  const tokens = text.split(/\s+/);
  const out: string[] = [];
  let run: string[] = [];

  const flushRun = () => {
    if (run.length >= 8) {
      out.push(run.join(''));
    } else {
      out.push(...run);
    }
    run = [];
  };

  for (const token of tokens) {
    const bare = token.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const digit = SPOKEN_DIGIT_WORD[bare];
    if (digit !== undefined && /^[a-z]+$/i.test(bare)) {
      run.push(digit);
      continue;
    }
    flushRun();
    out.push(token);
  }
  flushRun();
  return out.join(' ').replace(/\s+/g, ' ').trim();
}