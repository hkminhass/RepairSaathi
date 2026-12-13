/** Continuous silence after the last heard speech before we submit the full turn. */
export const END_OF_SPEECH_SILENCE_MS = 2_500;

/** Shorter wait on yes/no confirm steps. */
export const CONFIRM_END_OF_SPEECH_SILENCE_MS = 1_500;

/** Hard cap for a single open-mic session (long explanations). */
export const MAX_VOICE_LISTEN_MS = 90_000;

export function endOfSpeechSilenceMs(purpose: 'command' | 'answer' | 'confirm' | null | undefined): number {
  if (purpose === 'confirm') return CONFIRM_END_OF_SPEECH_SILENCE_MS;
  return END_OF_SPEECH_SILENCE_MS;
}

export type TurnSilenceScheduler = {
  schedule: (delayMs: number, onFire: () => void) => void;
  clear: () => void;
};

/** Pure helper for tests — reset timer whenever the user is still talking. */
export function createTurnSilenceScheduler(
  setTimer: (fn: () => void, ms: number) => unknown,
  clearTimer: (handle: unknown) => void,
): TurnSilenceScheduler {
  let handle: unknown = null;
  return {
    schedule(delayMs, onFire) {
      if (handle !== null) clearTimer(handle);
      handle = setTimer(onFire, delayMs);
    },
    clear() {
      if (handle !== null) {
        clearTimer(handle);
        handle = null;
      }
    },
  };
}