import test from 'node:test';
import assert from 'node:assert/strict';
import { appendSpeechSegment } from '../../frontend/src/utils/speechTranscript.ts';
import { applySttLexicon } from '../../frontend/src/speech/speechSttLexicon.ts';
import { collapseSpokenDigitRuns } from '../../frontend/src/speech/spokenDigitRuns.ts';
import {
  pickBestSttHypothesis,
  refineSttFinalSegment,
  scoreSttHypothesis,
} from '../../frontend/src/speech/speechSttRefine.ts';
import { speechRecognitionLocale } from '../../frontend/src/speech/speechRecognitionLang.ts';

test('appendSpeechSegment merges across recognition restarts without dropping words', () => {
  const merged = appendSpeechSegment('Customer ka naam Raj', 'Raj hai appointment kal');
  assert.match(merged.toLowerCase(), /customer ka naam raj/);
  assert.match(merged.toLowerCase(), /hai appointment/);
});

test('appendSpeechSegment word-overlap merge', () => {
  assert.equal(
    appendSpeechSegment('kal shaam paanch', 'paanch baje appointment'),
    'kal shaam paanch baje appointment',
  );
});

test('STT lexicon fixes repair homophones without inventing fields', () => {
  assert.match(applySttLexicon('washing mission repair'), /washing machine/i);
  assert.match(applySttLexicon('a c repair'), /AC repair/i);
  assert.equal(applySttLexicon('customer name is Raj'), 'customer name is Raj');
});

test('spoken digit runs collapse long phone dictation', () => {
  const raw =
    'phone number nine eight seven six five four three two one zero hai';
  assert.match(collapseSpokenDigitRuns(raw), /9876543210/);
});

test('pickBestSttHypothesis prefers hinglish markers on en-IN', () => {
  const best = pickBestSttHypothesis(
    ['customer name is raj', 'customer ka naam Raj hai'],
    'hinglish',
  );
  assert.match(best.toLowerCase(), /naam/);
  assert.ok(scoreSttHypothesis(best, 'hinglish') >= scoreSttHypothesis('customer name is raj', 'hinglish'));
});

test('refineSttFinalSegment is STT-only pipeline', () => {
  const refined = refineSttFinalSegment('a c repair kal budge 5', 'hinglish');
  assert.match(refined, /AC repair/i);
  assert.match(refined, /baje/i);
});

test('speechRecognitionLocale maps hinglish to en-IN for code-switch', () => {
  assert.equal(speechRecognitionLocale('hinglish'), 'en-IN');
  assert.equal(speechRecognitionLocale('hi-IN'), 'hi-IN');
});