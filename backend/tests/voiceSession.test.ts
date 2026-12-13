import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAssistantResult,
  classifySpokenConfirmation,
  eventsForRecognitionChunk,
  initialVoiceSession,
  isExplicitVoiceCancelPhrase,
  isLikelyCorrectionUtterance,
  LISTEN_TIMEOUT_MS,
  reduceVoiceSession,
  shouldAutoListen,
  type AssistantTurnKind,
  type SessionEffect,
  type SessionEvent,
  type VoiceSessionState,
} from '../../frontend/src/voiceSession.ts';

function apply(state: VoiceSessionState, event: SessionEvent) {
  return reduceVoiceSession(state, event);
}

function types(effects: SessionEffect[]) {
  return effects.map((effect) => effect.type);
}

function assertNoWrite(effects: SessionEffect[]) {
  for (const effect of effects) {
    assert.notEqual(effect.type, 'confirm');
    assert.ok(!['save', 'write_database', 'write'].includes(effect.type));
  }
}

const MISSING: Array<{ field: string; kind: AssistantTurnKind }> = [
  { field: 'customer', kind: 'clarification' },
  { field: 'service', kind: 'clarification' },
  { field: 'appointment', kind: 'clarification' },
  { field: 'estimate', kind: 'clarification' },
];

test('initial typed command starts processing as a fresh request', () => {
  const step = apply(initialVoiceSession(), { type: 'MANUAL_TEXT', text: 'Add a job for Rahul' });
  assert.equal(step.state.phase, 'processing');
  assert.equal(step.state.inFlight, true);
  assert.deepEqual(types(step.effects), ['stop_listening', 'stop_speech', 'clear_conversation', 'submit_transcript']);
  const submit = step.effects.find((effect) => effect.type === 'submit_transcript');
  assert.equal(submit?.type, 'submit_transcript');
  if (submit?.type === 'submit_transcript') assert.equal(submit.fresh, true);
});

test('initial voice command submits one final transcript and ignores a duplicate', () => {
  let state = initialVoiceSession();
  let step = apply(state, { type: 'USER_START_MIC' });
  state = step.state;
  assert.equal(state.phase, 'listening');
  assert.equal(types(step.effects).includes('start_listening'), true);

  step = apply(state, eventsForRecognitionChunk({ isFinal: false, text: 'add a' }));
  assert.deepEqual(step.effects, []);
  assert.equal(step.state.phase, 'listening');

  step = apply(state, { type: 'FINAL', text: 'Add a job for Rahul' });
  assert.equal(types(step.effects).includes('submit_transcript'), true);
  assert.equal(step.state.inFlight, true);
  const again = apply(step.state, { type: 'FINAL', text: 'Add a job for Rahul' });
  assert.equal(types(again.effects).includes('submit_transcript'), false);
});

test('partial, empty, and blank finals are not submitted', () => {
  const listening = apply(initialVoiceSession(), { type: 'USER_START_MIC' }).state;
  const partial = apply(listening, { type: 'PARTIAL' });
  assert.deepEqual(partial.effects, []);
  assert.equal(eventsForRecognitionChunk({ isFinal: false, text: 'rahul' }).type, 'PARTIAL');

  assert.equal(eventsForRecognitionChunk({ isFinal: true, text: 'partial final' }).type, 'PARTIAL');
  const empty = apply(listening, { type: 'FINAL', text: '   ' });
  assert.equal(types(empty.effects).includes('submit_transcript'), false);
  assert.equal(types(empty.effects).includes('start_listening'), false);
  assert.equal(types(empty.effects).includes('show_retry'), true);

  const blank = apply(listening, { type: 'FINAL', text: '' });
  assert.equal(types(blank.effects).includes('submit_transcript'), false);
});

test('missing customer, service, appointment, and estimate stay questions until speech ends', () => {
  for (const missing of MISSING) {
    const kind = classifyAssistantResult({
      needsClarification: true,
      requiresConfirmation: false,
      conversationStatus: 'AWAITING_INPUT',
    });
    assert.equal(kind, missing.kind, missing.field);
    let state = initialVoiceSession();
    state = apply(state, { type: 'MANUAL_TEXT', text: `missing ${missing.field}` }).state;
    const asked = apply(state, { type: 'ASSISTANT_TURN', kind });
    assert.equal(asked.state.phase, 'speaking');
    assert.equal(asked.state.speechActive, true);
    assert.equal(types(asked.effects).includes('start_listening'), false);
    assert.equal(
      shouldAutoListen({
        kind,
        autoListenEnabled: true,
        speechSupported: true,
        microphoneDenied: false,
        suppressThisCycle: false,
      }),
      true,
    );
    const heard = apply(asked.state, { type: 'SPEECH_ENDED' });
    assert.equal(heard.state.phase, 'listening');
    assert.deepEqual(
      heard.effects.filter((effect) => effect.type === 'start_listening'),
      [{ type: 'start_listening', purpose: 'answer', automatic: true }],
    );
  }
});

test('automatic listening does not start while speech is active', () => {
  const asked = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'clarification' });
  const blocked = apply(asked.state, { type: 'LISTEN_STARTED', purpose: 'answer' });
  assert.equal(blocked.state.phase, 'speaking');
  assert.equal(blocked.state.speechActive, true);
  assert.deepEqual(blocked.effects, []);
});

test('multiple follow-up questions listen again only after each reply finishes', () => {
  let state = apply(initialVoiceSession(), { type: 'MANUAL_TEXT', text: 'Record payment' }).state;
  state = apply(state, { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  let step = apply(state, { type: 'SPEECH_ENDED' });
  assert.equal(types(step.effects).includes('start_listening'), true);
  state = apply(step.state, { type: 'LISTEN_STARTED', purpose: 'answer' }).state;
  step = apply(state, { type: 'FINAL', text: 'Rahul Sharma' });
  assert.equal(step.state.followUp, true);
  const submit = step.effects.find((effect) => effect.type === 'submit_transcript');
  assert.equal(submit && submit.type === 'submit_transcript' && submit.fresh, false);

  state = apply(step.state, { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  assert.equal(state.phase, 'speaking');
  step = apply(state, { type: 'SPEECH_ENDED' });
  assert.equal(step.state.listenPurpose, 'answer');
  state = apply(step.state, { type: 'FINAL', text: 'one thousand rupees' }).state;
  step = apply(state, { type: 'ASSISTANT_TURN', kind: 'confirmation' });
  assert.equal(step.state.phase, 'speaking');
  assertNoWrite(step.effects);
  const afterSpeech = apply(step.state, { type: 'SPEECH_ENDED' });
  assert.equal(afterSpeech.state.phase, 'confirmation');
  assert.equal(types(afterSpeech.effects).includes('start_listening'), false);
  assert.equal(types(afterSpeech.effects).includes('confirm'), false);
});

test('manual text during a follow-up is one answer and not a new command', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  const typed = apply(state, { type: 'MANUAL_TEXT', text: 'Rahul Sharma' });
  const submit = typed.effects.find((effect) => effect.type === 'submit_transcript');
  assert.equal(submit?.type, 'submit_transcript');
  if (submit?.type === 'submit_transcript') {
    assert.equal(submit.fresh, false);
    assert.equal(submit.text, 'Rahul Sharma');
  }
  assert.equal(typed.state.inFlight, true);
  const duplicate = apply(typed.state, { type: 'MANUAL_TEXT', text: 'again' });
  assert.deepEqual(duplicate.effects, []);
});

test('read-only answers, completion, cancellation, and expiry do not auto-listen', () => {
  for (const kind of ['answered', 'completed', 'cancelled', 'expired', 'error'] as const) {
    const spoken = apply(apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind }).state, { type: 'SPEECH_ENDED' });
    assert.equal(types(spoken.effects).includes('start_listening'), false);
    assert.notEqual(spoken.state.phase, 'listening');
  }
});

test('auto-listen stays off when the user disables it', () => {
  let state = apply(initialVoiceSession(), { type: 'SET_AUTO_LISTEN', enabled: false }).state;
  state = apply(state, { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  const spoken = apply(state, { type: 'SPEECH_ENDED' });
  assert.equal(spoken.state.phase, 'awaiting_answer');
  assert.equal(types(spoken.effects).includes('start_listening'), false);
  const typed = apply(spoken.state, { type: 'MANUAL_TEXT', text: 'Rahul' });
  assert.equal(types(typed.effects).includes('submit_transcript'), true);
});

test('microphone permission denial blocks automatic listening and still allows typing', () => {
  let state = apply(initialVoiceSession(), { type: 'USER_START_MIC' }).state;
  state = apply(state, { type: 'LISTEN_STARTED', purpose: 'command' }).state;
  const denied = apply(state, { type: 'RECOGNITION_ERROR', fatal: true, denied: true });
  assert.equal(denied.state.microphoneDenied, true);
  assert.equal(types(denied.effects).includes('start_listening'), false);
  assert.equal(types(denied.effects).includes('show_mic_denied'), true);

  state = apply(denied.state, { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  const spoken = apply(state, { type: 'SPEECH_ENDED' });
  assert.equal(types(spoken.effects).includes('start_listening'), false);
  const typed = apply(spoken.state, { type: 'MANUAL_TEXT', text: 'Rahul Sharma' });
  assert.equal(types(typed.effects).includes('submit_transcript'), true);
});

test('unsupported speech recognition keeps text entry and does not start the mic', () => {
  const state = apply(initialVoiceSession(), { type: 'HYDRATE_SUPPORT', speechSupported: false }).state;
  const mic = apply(state, { type: 'USER_START_MIC' });
  assert.deepEqual(types(mic.effects), ['show_unsupported']);
  assert.equal(types(mic.effects).includes('start_listening'), false);
  const typed = apply(state, { type: 'MANUAL_TEXT', text: 'Who owes money?' });
  assert.equal(typed.state.phase, 'processing');
  assert.equal(types(typed.effects).includes('submit_transcript'), true);
});

test('recognition errors and silence do not loop the microphone', () => {
  const listening = apply(apply(initialVoiceSession(), { type: 'USER_START_MIC' }).state, {
    type: 'LISTEN_STARTED',
    purpose: 'command',
  }).state;
  const failed = apply(listening, { type: 'RECOGNITION_ERROR', fatal: true, denied: false });
  assert.equal(types(failed.effects).includes('start_listening'), false);
  assert.equal(types(failed.effects).includes('show_recognition_error'), true);

  const retry = apply(failed.state, { type: 'USER_START_MIC' });
  assert.equal(types(retry.effects).includes('start_listening'), true);

  const quiet = apply(retry.state, { type: 'TIMEOUT' });
  assert.equal(types(quiet.effects).includes('start_listening'), false);
  assert.equal(types(quiet.effects).includes('show_retry'), true);
  const again = apply(quiet.state, { type: 'TIMEOUT' });
  assert.deepEqual(again.effects, []);
  assert.equal(LISTEN_TIMEOUT_MS, 90_000);
});

test('manual microphone stop is not restarted automatically', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  const stopped = apply(state, { type: 'USER_STOP_MIC' });
  assert.deepEqual(types(stopped.effects), ['stop_listening']);
  assert.equal(types(stopped.effects).includes('start_listening'), false);
  assert.equal(stopped.state.suppressThisCycle, true);
  const stray = apply(stopped.state, { type: 'SPEECH_ENDED' });
  assert.equal(types(stray.effects).includes('start_listening'), false);
  assert.notEqual(stray.state.phase, 'listening');
});

test('cancel during automatic listening stops speech, the mic, and the conversation', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  const epoch = state.epoch;
  const cancelled = apply(state, { type: 'CANCEL' });
  assert.equal(cancelled.state.phase, 'idle');
  assert.equal(cancelled.state.followUp, false);
  assert.equal(cancelled.state.epoch, epoch + 1);
  assert.equal(types(cancelled.effects).includes('stop_listening'), true);
  assert.equal(types(cancelled.effects).includes('stop_speech'), true);
  assert.equal(types(cancelled.effects).includes('cancel'), true);
  assert.equal(types(cancelled.effects).includes('clear_conversation'), false);
  assert.equal(types(cancelled.effects).includes('start_listening'), false);
});

test('a new quick action clears the previous conversation before processing', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  assert.equal(state.followUp, true);
  const next = apply(state, { type: 'NEW_QUICK_ACTION' });
  assert.equal(next.state.followUp, false);
  assert.equal(next.state.phase, 'processing');
  assert.equal(next.state.epoch, state.epoch + 1);
  assert.equal(types(next.effects).includes('clear_conversation'), true);
  assert.equal(types(next.effects).includes('stop_listening'), true);
  assert.equal(types(next.effects).includes('stop_speech'), true);
});

test('spoken amount correction at confirm re-interprets instead of rejecting', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'confirmation' }).state;
  const mic = apply(state, { type: 'USER_START_MIC' });
  assert.equal(mic.state.listenPurpose, 'confirm');
  const revise = apply(mic.state, { type: 'FINAL', text: 'No, I said 2000' });
  assert.equal(types(revise.effects).includes('submit_transcript'), true);
  assert.equal(types(revise.effects).includes('show_not_approval'), false);
});

test('typed amount correction at confirm also re-interprets', () => {
  const state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'confirmation' }).state;
  const revise = apply(state, { type: 'MANUAL_TEXT', text: 'No, I said 2000' });
  assert.equal(types(revise.effects).includes('submit_transcript'), true);
  assert.equal(types(revise.effects).includes('show_not_approval'), false);
});

test('confirmation card does not write records until an explicit confirm', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'confirmation' }).state;
  const shown = apply(state, { type: 'SPEECH_ENDED' });
  assert.equal(shown.state.phase, 'confirmation');
  assertNoWrite(shown.effects);
  state = shown.state;

  const unclear = apply(state, { type: 'MANUAL_TEXT', text: 'yes change the amount' });
  assert.equal(types(unclear.effects).includes('confirm'), false);
  assert.equal(types(unclear.effects).includes('show_not_approval'), true);
  assert.equal(unclear.state.confirmRequested, false);
  assertNoWrite(unclear.effects.filter((effect) => effect.type !== 'confirm'));

  const button = apply(unclear.state, { type: 'CONFIRM_BUTTON' });
  assert.equal(types(button.effects).includes('confirm'), true);
  assert.equal(button.state.confirmRequested, true);
  assert.equal(button.state.inFlight, true);
  const duplicate = apply(button.state, { type: 'CONFIRM_BUTTON' });
  assert.deepEqual(duplicate.effects, []);
});

test('spoken confirmation and cancellation are exact phrases only', () => {
  assert.equal(classifySpokenConfirmation('Yes, confirm'), 'confirm');
  assert.equal(classifySpokenConfirmation('haan confirm'), 'confirm');
  assert.equal(classifySpokenConfirmation('हाँ कन्फर्म'), 'confirm');
  assert.equal(classifySpokenConfirmation('होय कन्फर्म'), 'confirm');
  assert.equal(classifySpokenConfirmation('No, cancel'), 'cancel');
  assert.equal(classifySpokenConfirmation('रद्द'), 'cancel');
  assert.equal(classifySpokenConfirmation('yes change the amount'), null);
  assert.equal(classifySpokenConfirmation('ok'), null);
  assert.equal(classifySpokenConfirmation('maybe'), null);

  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'confirmation' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  state = apply(state, { type: 'USER_START_MIC' }).state;
  const confirmed = apply(state, { type: 'FINAL', text: 'yes confirm' });
  assert.equal(types(confirmed.effects).includes('confirm'), true);
  assert.equal(types(confirmed.effects).includes('submit_transcript'), false);

  state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'confirmation' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  state = apply(state, { type: 'USER_START_MIC' }).state;
  const cancelled = apply(state, { type: 'FINAL', text: 'no cancel' });
  assert.equal(cancelled.state.phase, 'idle');
  assert.equal(types(cancelled.effects).includes('cancel'), true);
  assert.equal(types(cancelled.effects).includes('confirm'), false);

  assert.equal(classifySpokenConfirmation('no'), null);
  assert.equal(classifySpokenConfirmation('nahi'), null);
  assert.equal(isLikelyCorrectionUtterance('No, I meant Rahul'), true);
  assert.equal(isExplicitVoiceCancelPhrase('No, I meant Rahul'), false);
  assert.equal(isExplicitVoiceCancelPhrase('cancel'), true);
  assert.equal(isExplicitVoiceCancelPhrase('cancel the job'), true);
  assert.equal(isExplicitVoiceCancelPhrase('cancel the task'), true);
  assert.equal(isExplicitVoiceCancelPhrase('isko cancel karo'), true);

  state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'confirmation' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  state = apply(state, { type: 'USER_START_MIC' }).state;
  const jobCancel = apply(state, { type: 'FINAL', text: 'cancel the job' });
  assert.equal(jobCancel.state.phase, 'idle');
  assert.equal(types(jobCancel.effects).includes('cancel'), true);

  let clarify = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  clarify = apply(clarify, { type: 'SPEECH_ENDED' }).state;
  const spokenCancel = apply(clarify, { type: 'FINAL', text: 'cancel' });
  assert.equal(spokenCancel.state.phase, 'idle');
  assert.equal(types(spokenCancel.effects).includes('cancel'), true);
  assert.equal(types(spokenCancel.effects).includes('submit_transcript'), false);
});

test('job review confirm button works while auto-listening', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'job_review' }).state;
  assert.equal(state.jobReviewMode, true);
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  assert.equal(state.phase, 'listening');
  const button = apply(state, { type: 'CONFIRM_BUTTON' });
  assert.equal(types(button.effects).includes('confirm'), true);
  assert.equal(button.state.inFlight, true);
});

test('job review voice save kr do confirms without backend round-trip on client', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'job_review' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  state = apply(state, { type: 'USER_START_MIC' }).state;
  const confirmed = apply(state, { type: 'FINAL', text: 'save kr do' });
  assert.equal(types(confirmed.effects).includes('confirm'), true);
  assert.equal(classifySpokenConfirmation('sev kar do'), 'confirm');
  assert.equal(classifySpokenConfirmation('confirm and save'), 'confirm');
});

test('a follow-up answer of yes is not treated as saving', () => {
  let state = apply(initialVoiceSession(), { type: 'ASSISTANT_TURN', kind: 'clarification' }).state;
  state = apply(state, { type: 'SPEECH_ENDED' }).state;
  const answer = apply(state, { type: 'FINAL', text: 'yes' });
  assert.equal(types(answer.effects).includes('confirm'), false);
  const submit = answer.effects.find((effect) => effect.type === 'submit_transcript');
  assert.equal(submit && submit.type === 'submit_transcript' && submit.text, 'yes');
});

test('edited speech is kept for a manual send instead of being auto-submitted', () => {
  let state = apply(initialVoiceSession(), { type: 'USER_START_MIC' }).state;
  state = apply(state, { type: 'USER_EDITED' }).state;
  const kept = apply(state, { type: 'FINAL', text: 'Rahul' });
  assert.equal(types(kept.effects).includes('submit_transcript'), false);
  assert.equal(types(kept.effects).includes('stop_listening'), true);
  const sent = apply(kept.state, { type: 'MANUAL_TEXT', text: 'Rahul Sharma' });
  assert.equal(types(sent.effects).includes('submit_transcript'), true);
});

test('assistant result kinds match clarification, confirmation, and read-only answers', () => {
  assert.equal(
    classifyAssistantResult({ needsClarification: false, requiresConfirmation: true, conversationStatus: 'READY' }),
    'confirmation',
  );
  assert.equal(
    classifyAssistantResult({ needsClarification: false, requiresConfirmation: false, conversationStatus: 'ANSWERED', hasQueryResult: true }),
    'answered',
  );
  assert.equal(classifyAssistantResult({ needsClarification: false, requiresConfirmation: false, draftCleared: true }), 'cancelled');
  assert.equal(
    classifyAssistantResult({ needsClarification: false, requiresConfirmation: false, actionCancelled: true }),
    'cancelled',
  );
  assert.equal(
    classifyAssistantResult({ needsClarification: false, requiresConfirmation: false, conversationStatus: 'EXPIRED' }),
    'expired',
  );
});
