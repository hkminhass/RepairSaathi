/** Pure conversation/microphone state for the voice assistant. No browser APIs. */

import { isVoiceActionCancelUtterance } from './voiceCancelPhrases';
import { isJobReviewApprovalPhrase, isLikelyConfirmationRevision } from './voiceReviewConfirm';
import { MAX_VOICE_LISTEN_MS } from './voiceTurnDetection';

export const LISTEN_TIMEOUT_MS = MAX_VOICE_LISTEN_MS;

export type ConversationPhase =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'awaiting_answer'
  | 'confirmation'
  | 'completed'
  | 'cancelled'
  | 'error';

export type AssistantTurnKind =
  | 'clarification'
  | 'confirmation'
  | 'job_review'
  | 'answered'
  | 'completed'
  | 'cancelled'
  | 'expired'
  | 'error';

export type ListenPurpose = 'command' | 'answer' | 'confirm';

export interface VoiceSessionState {
  phase: ConversationPhase;
  autoListenEnabled: boolean;
  speechSupported: boolean;
  microphoneDenied: boolean;
  /** User stopped the mic, or this listen failed. Do not immediately arm the mic again. */
  suppressThisCycle: boolean;
  pendingAutoListen: boolean;
  speechActive: boolean;
  alreadySubmitted: boolean;
  userEdited: boolean;
  inFlight: boolean;
  /** Next utterance continues the open question instead of starting a new command. */
  followUp: boolean;
  listenPurpose: ListenPurpose | null;
  /** User explicitly approved. This never means a record was written. */
  confirmRequested: boolean;
  turnKind: AssistantTurnKind | null;
  /** CREATE_JOB confirmation — voice may correct fields, not only yes/no. */
  jobReviewMode: boolean;
  epoch: number;
}

export function initialVoiceSession(partial?: Partial<VoiceSessionState>): VoiceSessionState {
  return {
    phase: 'idle',
    autoListenEnabled: true,
    speechSupported: true,
    microphoneDenied: false,
    suppressThisCycle: false,
    pendingAutoListen: false,
    speechActive: false,
    alreadySubmitted: false,
    userEdited: false,
    inFlight: false,
    followUp: false,
    listenPurpose: null,
    confirmRequested: false,
    turnKind: null,
    jobReviewMode: false,
    epoch: 0,
    ...partial,
  };
}

export type SessionEffect =
  | { type: 'start_listening'; purpose: ListenPurpose; automatic: boolean }
  | { type: 'stop_listening' }
  | { type: 'stop_speech' }
  | { type: 'submit_transcript'; text: string; fresh: boolean }
  | { type: 'confirm' }
  | { type: 'cancel' }
  | { type: 'clear_conversation' }
  | { type: 'show_retry' }
  | { type: 'show_mic_denied' }
  | { type: 'show_unsupported' }
  | { type: 'show_recognition_error' }
  | { type: 'show_not_approval' };

export interface SessionStep {
  state: VoiceSessionState;
  effects: SessionEffect[];
}

export type SessionEvent =
  | { type: 'HYDRATE_SUPPORT'; speechSupported: boolean }
  | { type: 'SET_AUTO_LISTEN'; enabled: boolean }
  | { type: 'NEW_QUICK_ACTION' }
  | { type: 'BEGIN_PROCESSING'; fresh: boolean }
  | { type: 'ASSISTANT_TURN'; kind: AssistantTurnKind; jobReview?: boolean }
  | { type: 'SPEECH_ENDED' }
  | { type: 'LISTEN_STARTED'; purpose: ListenPurpose }
  | { type: 'USER_STOP_MIC' }
  | { type: 'USER_START_MIC' }
  | { type: 'USER_EDITED' }
  | { type: 'PARTIAL' }
  | { type: 'FINAL'; text: string }
  | { type: 'EMPTY_RESULT' }
  | { type: 'RECOGNITION_ERROR'; fatal: boolean; denied: boolean }
  | { type: 'TIMEOUT' }
  | { type: 'MANUAL_TEXT'; text: string }
  | { type: 'CANCEL' }
  | { type: 'CONFIRM_BUTTON' }
  | { type: 'ACTION_CONFIRMED' }
  | { type: 'ACTION_FAILED' };

const CONFIRM_PHRASES = new Set([
  'yes',
  'yes confirm',
  'yes save',
  'yes confirm',
  'confirm and save',
  'confirm & save',
  'save kar do',
  'save karo',
  'save kr do',
  'save kara',
  'haan save',
  'confirm',
  'confirm save',
  'confirm karo',
  'confirm kara',
  'haan',
  'haan confirm',
  'haan ji',
  'han',
  'hanji',
  'ha',
  'ha confirm',
  'ho',
  'ho confirm',
  'hoy',
  'hoy confirm',
  'हाँ',
  'हां',
  'हाँ कन्फर्म',
  'हां कन्फर्म',
  'कन्फर्म',
  'कन्फर्म करो',
  'कन्फर्म करा',
  'हो',
  'हो कन्फर्म',
  'होय',
  'होय कन्फर्म',
  'save it',
  'haan sahi hai',
  'sahi hai',
  'correct',
  'theek hai',
]);

/** Spoken cancellation on the confirmation step only — bare "no" is a correction, not a full cancel. */
const CONFIRM_STEP_CANCEL_PHRASES = new Set([
  'no cancel',
  'cancel',
  'cancel karo',
  'cancel kara',
  'dont save',
  'do not save',
  'mat karo',
  'रद्द',
  'रद्द करो',
  'रद्द करा',
  'नको',
]);

export function normalizeUtterance(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:।"'’`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isLikelyCorrectionUtterance(text: string): boolean {
  const normalized = normalizeUtterance(text);
  if (!normalized) return false;
  return /\b(meant|matlab|actually|galat|wrong|i meant|not that|nahin|nahi|no)\b/i.test(normalized);
}

/** Full quick-action cancel (button or explicit phrase), not a field correction. */
export function isExplicitVoiceCancelPhrase(text: string): boolean {
  const normalized = normalizeUtterance(text);
  if (!normalized) return false;
  if (isLikelyCorrectionUtterance(text) && !isVoiceActionCancelUtterance(text)) return false;
  if (CONFIRM_STEP_CANCEL_PHRASES.has(normalized)) return true;
  return isVoiceActionCancelUtterance(text);
}

/** Exact phrase only. Unclear speech is not approval and is not cancellation. */
export function classifySpokenConfirmation(text: string): 'confirm' | 'cancel' | null {
  const normalized = normalizeUtterance(text);
  if (!normalized) return null;
  if (CONFIRM_PHRASES.has(normalized)) return 'confirm';
  if (isJobReviewApprovalPhrase(text)) return 'confirm';
  if (CONFIRM_STEP_CANCEL_PHRASES.has(normalized)) return 'cancel';
  if (isExplicitVoiceCancelPhrase(text)) return 'cancel';
  return null;
}

export function classifyAssistantResult(input: {
  needsClarification: boolean;
  requiresConfirmation: boolean;
  draftCleared?: boolean;
  actionCancelled?: boolean;
  conversationStatus?: 'AWAITING_INPUT' | 'READY' | 'CANCELLED' | 'EXPIRED' | 'ANSWERED' | null;
  hasQueryResult?: boolean;
  jobReview?: boolean;
}): AssistantTurnKind {
  if (input.draftCleared || input.actionCancelled) return 'cancelled';
  if (input.conversationStatus === 'EXPIRED') return 'expired';
  if (input.conversationStatus === 'CANCELLED') return 'cancelled';
  if (input.jobReview && (input.requiresConfirmation || input.needsClarification)) return 'job_review';
  if (input.requiresConfirmation && !input.needsClarification) return 'confirmation';
  if (input.needsClarification || input.conversationStatus === 'AWAITING_INPUT') return 'clarification';
  if (input.conversationStatus === 'ANSWERED' || input.hasQueryResult) return 'answered';
  return 'answered';
}

export function shouldAutoListen(input: {
  kind: AssistantTurnKind;
  autoListenEnabled: boolean;
  speechSupported: boolean;
  microphoneDenied: boolean;
  suppressThisCycle: boolean;
}): boolean {
  if (input.kind !== 'clarification' && input.kind !== 'job_review') return false;
  if (!input.autoListenEnabled || !input.speechSupported || input.microphoneDenied) return false;
  if (input.suppressThisCycle) return false;
  return true;
}

/** Map interim STT chunks to session events. Final browser segments are merged in the view before FINAL. */
export function eventsForRecognitionChunk(chunk: { isFinal: boolean; text: string }): SessionEvent {
  if (!chunk.isFinal) return { type: 'PARTIAL' };
  return { type: 'PARTIAL' };
}

function stay(state: VoiceSessionState): SessionStep {
  return { state, effects: [] };
}

function restingPhase(kind: AssistantTurnKind | null): ConversationPhase {
  switch (kind) {
    case 'clarification':
      return 'awaiting_answer';
    case 'confirmation':
    case 'job_review':
      return 'confirmation';
    case 'completed':
      return 'completed';
    case 'cancelled':
      return 'cancelled';
    case 'expired':
    case 'error':
      return 'error';
    default:
      return 'idle';
  }
}

function purposeFor(state: VoiceSessionState): ListenPurpose {
  if (state.jobReviewMode) return 'answer';
  if (state.phase === 'confirmation' || state.turnKind === 'confirmation' || state.listenPurpose === 'confirm') {
    return 'confirm';
  }
  if (state.followUp || state.phase === 'awaiting_answer' || state.listenPurpose === 'answer') return 'answer';
  return 'command';
}

function abortQuickActionStep(state: VoiceSessionState): SessionStep {
  return {
    state: {
      ...state,
      phase: 'idle',
      inFlight: false,
      followUp: false,
      confirmRequested: false,
      alreadySubmitted: true,
      listenPurpose: null,
      pendingAutoListen: false,
      speechActive: false,
      suppressThisCycle: true,
      turnKind: null,
      jobReviewMode: false,
      epoch: state.epoch + 1,
    },
    effects: [{ type: 'stop_listening' }, { type: 'stop_speech' }, { type: 'cancel' }],
  };
}

function confirmDecision(state: VoiceSessionState, text: string): SessionStep {
  const decision = classifySpokenConfirmation(text);
  if (decision === 'confirm') {
    return {
      state: {
        ...state,
        phase: 'processing',
        inFlight: true,
        confirmRequested: true,
        alreadySubmitted: true,
        listenPurpose: null,
        pendingAutoListen: false,
        speechActive: false,
        userEdited: false,
      },
      effects: [{ type: 'stop_listening' }, { type: 'stop_speech' }, { type: 'confirm' }],
    };
  }
  if (decision === 'cancel') {
    return abortQuickActionStep(state);
  }
  return {
    state: {
      ...state,
      phase: 'confirmation',
      listenPurpose: null,
      alreadySubmitted: true,
      pendingAutoListen: false,
      speechActive: false,
      confirmRequested: false,
    },
    effects: [{ type: 'stop_listening' }, { type: 'show_not_approval' }],
  };
}

function submitTranscript(state: VoiceSessionState, text: string, fresh: boolean): SessionStep {
  return {
    state: {
      ...state,
      phase: 'processing',
      inFlight: true,
      alreadySubmitted: true,
      pendingAutoListen: false,
      speechActive: false,
      listenPurpose: null,
      userEdited: false,
      followUp: fresh ? false : state.followUp,
      epoch: fresh ? state.epoch + 1 : state.epoch,
      confirmRequested: false,
    },
    effects: [
      { type: 'stop_listening' },
      { type: 'stop_speech' },
      ...(fresh ? [{ type: 'clear_conversation' as const }] : []),
      { type: 'submit_transcript', text, fresh },
    ],
  };
}

function settleListenFailure(state: VoiceSessionState, effect: SessionEffect): SessionStep {
  if (state.phase !== 'listening' || state.alreadySubmitted || state.inFlight) return stay(state);
  const purpose = state.listenPurpose;
  const phase: ConversationPhase =
    purpose === 'confirm' || state.turnKind === 'confirmation'
      ? 'confirmation'
      : purpose === 'answer' || state.followUp
        ? 'awaiting_answer'
        : 'idle';
  return {
    state: {
      ...state,
      phase,
      listenPurpose: null,
      pendingAutoListen: false,
      speechActive: false,
      suppressThisCycle: true,
      alreadySubmitted: false,
    },
    effects: [{ type: 'stop_listening' }, effect],
  };
}

export function reduceVoiceSession(state: VoiceSessionState, event: SessionEvent): SessionStep {
  switch (event.type) {
    case 'HYDRATE_SUPPORT':
      return { state: { ...state, speechSupported: event.speechSupported }, effects: [] };
    case 'SET_AUTO_LISTEN':
      return {
        state: {
          ...state,
          autoListenEnabled: event.enabled,
          pendingAutoListen: event.enabled ? state.pendingAutoListen : false,
        },
        effects: [],
      };
    case 'NEW_QUICK_ACTION':
      return {
        state: {
          ...state,
          phase: 'processing',
          inFlight: true,
          followUp: false,
          pendingAutoListen: false,
          speechActive: false,
          alreadySubmitted: true,
          listenPurpose: null,
          confirmRequested: false,
          turnKind: null,
          jobReviewMode: false,
          userEdited: false,
          suppressThisCycle: false,
          epoch: state.epoch + 1,
        },
        effects: [{ type: 'stop_listening' }, { type: 'stop_speech' }, { type: 'clear_conversation' }],
      };
    case 'BEGIN_PROCESSING': {
      if (state.inFlight) return stay(state);
      return {
        state: {
          ...state,
          phase: 'processing',
          inFlight: true,
          alreadySubmitted: true,
          pendingAutoListen: false,
          speechActive: false,
          listenPurpose: null,
          followUp: event.fresh ? false : state.followUp,
          epoch: event.fresh ? state.epoch + 1 : state.epoch,
        },
        effects: [
          { type: 'stop_listening' },
          { type: 'stop_speech' },
          ...(event.fresh ? [{ type: 'clear_conversation' as const }] : []),
        ],
      };
    }
    case 'ASSISTANT_TURN': {
      const pendingAutoListen = shouldAutoListen({
        kind: event.kind,
        autoListenEnabled: state.autoListenEnabled,
        speechSupported: state.speechSupported,
        microphoneDenied: state.microphoneDenied,
        suppressThisCycle: false,
      });
      return {
        state: {
          ...state,
          phase: 'speaking',
          speechActive: true,
          pendingAutoListen,
          inFlight: false,
          alreadySubmitted: false,
          userEdited: false,
          listenPurpose: null,
          confirmRequested: false,
          suppressThisCycle: false,
          turnKind: event.kind,
          jobReviewMode: event.kind === 'job_review' || Boolean(event.jobReview),
          followUp:
            event.kind === 'clarification' || event.kind === 'job_review'
              ? true
              : event.kind === 'error'
                ? state.followUp
                : false,
        },
        effects: [{ type: 'stop_listening' }, { type: 'stop_speech' }],
      };
    }
    case 'SPEECH_ENDED': {
      if (!state.speechActive && !state.pendingAutoListen) return stay(state);
      const nextBase: VoiceSessionState = { ...state, speechActive: false, pendingAutoListen: false };
      const allow =
        state.pendingAutoListen &&
        state.autoListenEnabled &&
        state.speechSupported &&
        !state.microphoneDenied &&
        !state.suppressThisCycle &&
        (state.turnKind === 'clarification' || state.turnKind === 'job_review');
      if (!allow) {
        return { state: { ...nextBase, phase: restingPhase(state.turnKind) }, effects: [] };
      }
      return {
        state: {
          ...nextBase,
          phase: 'listening',
          listenPurpose: 'answer',
          alreadySubmitted: false,
          userEdited: false,
        },
        effects: [{ type: 'start_listening', purpose: 'answer', automatic: true }],
      };
    }
    case 'LISTEN_STARTED': {
      if (state.speechActive) return stay(state);
      return {
        state: {
          ...state,
          phase: 'listening',
          listenPurpose: event.purpose,
          alreadySubmitted: false,
          speechActive: false,
        },
        effects: [],
      };
    }
    case 'USER_STOP_MIC': {
      const purpose = state.listenPurpose;
      const phase: ConversationPhase =
        purpose === 'confirm' || state.turnKind === 'confirmation'
          ? 'confirmation'
          : state.followUp || purpose === 'answer'
            ? 'awaiting_answer'
            : 'idle';
      return {
        state: {
          ...state,
          phase,
          listenPurpose: null,
          pendingAutoListen: false,
          speechActive: false,
          suppressThisCycle: true,
          alreadySubmitted: false,
        },
        effects: [{ type: 'stop_listening' }],
      };
    }
    case 'USER_START_MIC': {
      if (!state.speechSupported) return { state, effects: [{ type: 'show_unsupported' }] };
      if (state.inFlight && state.phase === 'processing') return stay(state);
      const purpose = purposeFor(state);
      return {
        state: {
          ...state,
          phase: 'listening',
          listenPurpose: purpose,
          speechActive: false,
          pendingAutoListen: false,
          suppressThisCycle: false,
          alreadySubmitted: false,
          userEdited: false,
          microphoneDenied: false,
        },
        effects: [
          ...(state.speechActive ? [{ type: 'stop_speech' as const }] : []),
          { type: 'start_listening', purpose, automatic: false },
        ],
      };
    }
    case 'USER_EDITED':
      return { state: { ...state, userEdited: true }, effects: [] };
    case 'PARTIAL':
      return stay(state);
    case 'FINAL': {
      if (state.alreadySubmitted || state.inFlight || state.phase !== 'listening') return stay(state);
      const text = event.text.trim();
      if (!text) return settleListenFailure(state, { type: 'show_retry' });
      if (state.userEdited) {
        const phase: ConversationPhase =
          state.listenPurpose === 'confirm' ? 'confirmation' : state.listenPurpose === 'answer' ? 'awaiting_answer' : 'idle';
        return {
          state: { ...state, phase, listenPurpose: null, pendingAutoListen: false },
          effects: [{ type: 'stop_listening' }],
        };
      }
      if (state.jobReviewMode) {
        const decision = classifySpokenConfirmation(text);
        if (decision === 'confirm') return confirmDecision(state, text);
        if (decision === 'cancel') return abortQuickActionStep(state);
        return submitTranscript(state, text, false);
      }
      if (state.listenPurpose === 'confirm') {
        const decision = classifySpokenConfirmation(text);
        if (decision === 'confirm') return confirmDecision(state, text);
        if (decision === 'cancel') return abortQuickActionStep(state);
        if (isLikelyConfirmationRevision(text)) return submitTranscript(state, text, false);
        return confirmDecision(state, text);
      }
      if ((state.listenPurpose === 'answer' || state.followUp) && isExplicitVoiceCancelPhrase(text)) {
        return abortQuickActionStep(state);
      }
      const fresh = state.listenPurpose !== 'answer' && !state.followUp;
      return submitTranscript(state, text, fresh);
    }
    case 'EMPTY_RESULT':
    case 'TIMEOUT':
      return settleListenFailure(state, { type: 'show_retry' });
    case 'RECOGNITION_ERROR': {
      if (event.denied) {
        const failed = settleListenFailure(
          { ...state, microphoneDenied: true },
          { type: 'show_mic_denied' },
        );
        return { state: { ...failed.state, microphoneDenied: true }, effects: failed.effects };
      }
      return settleListenFailure(state, {
        type: event.fatal ? 'show_recognition_error' : 'show_retry',
      });
    }
    case 'MANUAL_TEXT': {
      const text = event.text.trim();
      if (!text || state.inFlight) return stay(state);
      if (state.jobReviewMode) {
        const decision = classifySpokenConfirmation(text);
        if (decision === 'confirm') return confirmDecision(state, text);
        if (decision === 'cancel') return abortQuickActionStep(state);
        return submitTranscript(state, text, false);
      }
      if (state.phase === 'confirmation' || state.listenPurpose === 'confirm') {
        const decision = classifySpokenConfirmation(text);
        if (decision === 'confirm') return confirmDecision(state, text);
        if (decision === 'cancel') return abortQuickActionStep(state);
        if (isLikelyConfirmationRevision(text)) return submitTranscript(state, text, false);
        return confirmDecision(state, text);
      }
      if (state.followUp && isExplicitVoiceCancelPhrase(text)) return abortQuickActionStep(state);
      const fresh = !state.followUp;
      return submitTranscript(state, text, fresh);
    }
    case 'CANCEL':
      return abortQuickActionStep(state);
    case 'CONFIRM_BUTTON': {
      const allowed =
        state.phase === 'confirmation' ||
        state.listenPurpose === 'confirm' ||
        state.jobReviewMode ||
        state.turnKind === 'job_review';
      if (!allowed || state.inFlight || state.confirmRequested) return stay(state);
      return {
        state: {
          ...state,
          phase: 'processing',
          inFlight: true,
          confirmRequested: true,
          alreadySubmitted: true,
          listenPurpose: null,
          pendingAutoListen: false,
          speechActive: false,
        },
        effects: [{ type: 'stop_listening' }, { type: 'stop_speech' }, { type: 'confirm' }],
      };
    }
    case 'ACTION_CONFIRMED':
      return {
        state: {
          ...state,
          phase: 'completed',
          inFlight: false,
          followUp: false,
          confirmRequested: false,
          pendingAutoListen: false,
          speechActive: false,
          listenPurpose: null,
          turnKind: 'completed',
          jobReviewMode: false,
          alreadySubmitted: true,
        },
        effects: [{ type: 'stop_listening' }],
      };
    case 'ACTION_FAILED':
      return {
        state: {
          ...state,
          phase: state.turnKind === 'confirmation' || state.confirmRequested ? 'confirmation' : 'error',
          inFlight: false,
          confirmRequested: false,
          alreadySubmitted: false,
        },
        effects: [],
      };
    default:
      return stay(state);
  }
}
