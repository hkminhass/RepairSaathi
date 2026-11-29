import test from 'node:test';
import assert from 'node:assert/strict';
import { appendSpeechSegment } from '../../frontend/src/utils/speechTranscript.ts';

test('appendSpeechSegment merges phrases and avoids duplicates on restart', () => {
  let t = '';
  t = appendSpeechSegment(t, 'Rahul ka');
  t = appendSpeechSegment(t, 'Rahul ka AC repair');
  assert.equal(t, 'Rahul ka AC repair');
  t = appendSpeechSegment(t, 'AC repair job add karo');
  assert.equal(t, 'Rahul ka AC repair job add karo');
  t = appendSpeechSegment(t, 'Rahul ka AC repair job add karo');
  assert.equal(t, 'Rahul ka AC repair job add karo');
  t = appendSpeechSegment(t, 'kal subah');
  assert.equal(t, 'Rahul ka AC repair job add karo kal subah');
});