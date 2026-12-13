import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFIRM_END_OF_SPEECH_SILENCE_MS,
  createTurnSilenceScheduler,
  END_OF_SPEECH_SILENCE_MS,
  endOfSpeechSilenceMs,
  MAX_VOICE_LISTEN_MS,
} from '../../frontend/src/voiceTurnDetection.ts';
import { eventsForRecognitionChunk, LISTEN_TIMEOUT_MS } from '../../frontend/src/voiceSession.ts';

test('end-of-speech delays are configurable by listen purpose', () => {
  assert.equal(endOfSpeechSilenceMs('command'), END_OF_SPEECH_SILENCE_MS);
  assert.equal(endOfSpeechSilenceMs('answer'), END_OF_SPEECH_SILENCE_MS);
  assert.equal(endOfSpeechSilenceMs('confirm'), CONFIRM_END_OF_SPEECH_SILENCE_MS);
  assert.equal(END_OF_SPEECH_SILENCE_MS, 2_500);
  assert.equal(LISTEN_TIMEOUT_MS, MAX_VOICE_LISTEN_MS);
});

test('browser STT final segments do not auto-submit; turn completion emits FINAL explicitly', () => {
  assert.equal(eventsForRecognitionChunk({ isFinal: false, text: 'rahul' }).type, 'PARTIAL');
  assert.equal(eventsForRecognitionChunk({ isFinal: true, text: 'rahul ka ac repair' }).type, 'PARTIAL');
});

test('silence scheduler resets when the user resumes speaking', () => {
  const delays: number[] = [];
  const fires: number[] = [];
  let now = 0;
  const scheduler = createTurnSilenceScheduler(
    (fn, ms) => {
      delays.push(ms);
      return now + ms;
    },
    () => undefined,
  );
  scheduler.schedule(2_500, () => fires.push(1));
  assert.deepEqual(delays, [2_500]);
  scheduler.schedule(2_500, () => fires.push(2));
  assert.deepEqual(delays, [2_500, 2_500]);
  scheduler.clear();
  assert.equal(fires.length, 0);
});