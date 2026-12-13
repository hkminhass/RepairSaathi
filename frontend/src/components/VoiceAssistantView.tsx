import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  BusinessSettings,
  JobStatus,
  JobVoiceDraft,
  ParsedVoiceCommand,
  VoiceConversation,
  VoiceConversationChoices,
  VoiceLanguage,
  VoiceQuickAction,
} from '../types';
import { createIdempotencyKey, formatINR, fromDatetimeLocalValue, toDatetimeLocalValue } from '../utils/format';
import { pickBestSttHypothesis, refineSttFinalSegment } from '../speech/speechSttRefine';
import { speechRecognitionLocale } from '../speech/speechRecognitionLang';
import { appendSpeechSegment, normalizeSpeechSpaces } from '../utils/speechTranscript';
import { resolveVoiceWorkNavigation } from '../voiceNavigation';
import type { WorkNavigationTarget } from '../workNavigation';
import { useI18n } from '../i18n/I18nProvider';
import { JOB_STATUSES, PAYMENT_METHODS, type MessageKey } from '../i18n/messages';
import { useLocalizedFormat } from '../i18n/useFormat';
import { JobStatusBadge } from './StatusBadge';
import { AppointmentPicker } from './AppointmentPicker';
import {
  classifyAssistantResult,
  eventsForRecognitionChunk,
  initialVoiceSession,
  LISTEN_TIMEOUT_MS,
  reduceVoiceSession,
  type ListenPurpose,
  type SessionEffect,
  type SessionEvent,
  type VoiceSessionState,
} from '../voiceSession';
import { endOfSpeechSilenceMs } from '../voiceTurnDetection';

interface SpeechRecognitionResultItem {
  isFinal: boolean;
  length: number;
  [index: number]: { transcript: string; confidence?: number };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultItem>;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function collectFinalTranscriptCandidates(result: SpeechRecognitionResultItem): string[] {
  const out: string[] = [];
  const limit = Math.min(result.length || 1, 5);
  for (let j = 0; j < limit; j++) {
    const piece = result[j]?.transcript?.trim();
    if (piece) out.push(piece);
  }
  return out;
}

const DEMO_CHIP_KEYS: Array<{ labelKey: MessageKey; action: VoiceQuickAction }> = [
  { labelKey: 'voice.demo.addJob', action: 'CREATE_JOB' },
  { labelKey: 'voice.demo.complete', action: 'MARK_JOB_COMPLETE' },
  { labelKey: 'voice.demo.payment', action: 'RECORD_PAYMENT' },
  { labelKey: 'voice.demo.balance', action: 'CHECK_BALANCE' },
  { labelKey: 'voice.demo.pending', action: 'LIST_PENDING_PAYMENTS' },
];

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

function hasQueryDetails(result: ParsedVoiceCommand): boolean {
  const data = result.queryResult?.data as
    | {
        customer?: { name: string };
        pendingCustomers?: unknown[];
        jobs?: unknown[];
      }
    | undefined;
  if (!data) return false;
  if (data.customer) return true;
  if (Array.isArray(data.pendingCustomers) && data.pendingCustomers.length > 0) return true;
  if (Array.isArray(data.jobs) && data.jobs.length > 0) return true;
  return false;
}

function assistantSpeech(result: ParsedVoiceCommand): string {
  if (result.draftCleared) return result.assistantReply || '';
  if (result.needsClarification) return result.clarificationQuestion || result.assistantReply || '';
  if (!result.requiresConfirmation && result.queryResult?.answer) return result.queryResult.answer;
  return result.assistantReply || '';
}

let cachedSynthVoices: SpeechSynthesisVoice[] = [];

function refreshSynthVoices() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length > 0) cachedSynthVoices = voices;
}

function prepareSpeechSynthesis(synth: SpeechSynthesis) {
  try {
    synth.resume();
  } catch {
    // ignore
  }
  refreshSynthVoices();
}

function pickSynthesisVoice(lang: string): SpeechSynthesisVoice | undefined {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
  refreshSynthVoices();
  const voices = cachedSynthVoices.length > 0 ? cachedSynthVoices : window.speechSynthesis.getVoices();
  const target = lang.toLowerCase();
  return (
    voices.find((voice) => voice.lang.toLowerCase() === target) ||
    voices.find((voice) => voice.lang.toLowerCase().startsWith(target.slice(0, 2))) ||
    undefined
  );
}

function responseBcp47(language: BusinessSettings['response_language']): string {
  if (language === 'mr') return 'mr-IN';
  if (language === 'hi') return 'hi-IN';
  return 'en-IN';
}

interface Props {
  settings: BusinessSettings;
  onLanguageChange: (lang: VoiceLanguage) => void;
  onDataChanged: () => void | Promise<void>;
  onWorkNavigate?: (target: WorkNavigationTarget) => void;
  initialTranscript?: string;
  embedded?: boolean;
}

export function VoiceAssistantView({
  settings,
  onLanguageChange: _onLanguageChange,
  onDataChanged,
  onWorkNavigate,
  initialTranscript,
  embedded = false,
}: Props) {
  void _onLanguageChange;
  const { t } = useI18n();
  const { formatIndianDateTime } = useLocalizedFormat();
  const [session, setSession] = useState<VoiceSessionState>(() =>
    initialVoiceSession({
      speechSupported: typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null,
    }),
  );
  const [selectedLang, setSelectedLang] = useState<VoiceLanguage>(settings.preferred_language || 'hinglish');
  const [interimText, setInterimText] = useState('');
  const [transcript, setTranscript] = useState(initialTranscript || '');
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorSource, setErrorSource] = useState<'stt' | 'nlp' | null>(null);
  const [parsed, setParsed] = useState<ParsedVoiceCommand | null>(null);
  const [jobDraft, setJobDraft] = useState<JobVoiceDraft | null>(null);
  const [voiceConversation, setVoiceConversation] = useState<VoiceConversation | null>(null);
  const [editableExtracted, setEditableExtracted] = useState<ParsedVoiceCommand['extracted']>({});
  const [confirmKey, setConfirmKey] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatOpen, setChatOpen] = useState(Boolean(initialTranscript?.trim()));
  const [appointmentLocal, setAppointmentLocal] = useState('');

  const sessionRef = useRef(session);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const listenIdRef = useRef(0);
  const speakGenRef = useRef(0);
  const finalBufferRef = useRef('');
  const writingRef = useRef(false);
  const userComposingRef = useRef(false);
  const parsedRef = useRef<ParsedVoiceCommand | null>(null);
  const jobDraftRef = useRef<JobVoiceDraft | null>(null);
  const conversationRef = useRef<VoiceConversation | null>(null);
  const confirmKeyRef = useRef('');
  const settingsRef = useRef(settings);
  const tRef = useRef(t);
  const langRef = useRef(selectedLang);
  const responseLangRef = useRef(settings.response_language);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const applyRef = useRef<(event: SessionEvent) => VoiceSessionState>(() => sessionRef.current);
  const runEffectRef = useRef<(effect: SessionEffect) => void>(() => undefined);
  const cancellingRef = useRef(false);
  const endOfTurnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listenPurposeRef = useRef<ListenPurpose>('command');
  const lastHeardDisplayRef = useRef('');

  settingsRef.current = settings;
  tRef.current = t;
  langRef.current = selectedLang;
  sessionRef.current = session;
  parsedRef.current = parsed;
  jobDraftRef.current = jobDraft;
  conversationRef.current = voiceConversation;
  confirmKeyRef.current = confirmKey;

  useEffect(() => {
    const busy =
      session.followUp ||
      session.phase === 'speaking' ||
      session.phase === 'listening' ||
      session.phase === 'processing' ||
      session.phase === 'confirmation' ||
      session.phase === 'awaiting_answer';
    if (!busy) setSelectedLang(settings.preferred_language || 'hinglish');
  }, [settings.preferred_language, session.followUp, session.phase]);

  useEffect(() => {
    if (!session.followUp && session.phase === 'idle') {
      responseLangRef.current = settings.response_language;
    }
  }, [settings.response_language, session.followUp, session.phase]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    refreshSynthVoices();
    const onVoices = () => refreshSynthVoices();
    synth.addEventListener('voiceschanged', onVoices);
    return () => synth.removeEventListener('voiceschanged', onVoices);
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, session.phase, parsed?.intent, parsed?.requiresConfirmation, parsed?.needsClarification]);

  useEffect(() => {
    writingRef.current = false;
  }, [transcript]);

  function setComposer(text: string) {
    writingRef.current = true;
    setTranscript(text);
  }

  function appendMessage(role: ChatMessage['role'], text: string) {
    const clean = text.trim();
    if (!clean) return;
    setMessages((prev) => [...prev, { id: createIdempotencyKey('msg'), role, text: clean }].slice(-40));
  }

  function clearEndOfTurnTimer() {
    if (endOfTurnTimerRef.current !== null) {
      window.clearTimeout(endOfTurnTimerRef.current);
      endOfTurnTimerRef.current = null;
    }
  }

  function heardTranscriptSoFar(): string {
    return normalizeSpeechSpaces(lastHeardDisplayRef.current || finalBufferRef.current);
  }

  function scheduleEndOfTurnTurnSubmit(listenId: number) {
    clearEndOfTurnTimer();
    const delay = endOfSpeechSilenceMs(listenPurposeRef.current);
    endOfTurnTimerRef.current = window.setTimeout(() => {
      if (listenIdRef.current !== listenId) return;
      if (sessionRef.current.userEdited) return;
      if (sessionRef.current.alreadySubmitted || sessionRef.current.inFlight) return;
      if (sessionRef.current.phase !== 'listening') return;
      const text = heardTranscriptSoFar();
      if (!text.trim()) {
        applyRef.current({ type: 'EMPTY_RESULT' });
        return;
      }
      applyRef.current({ type: 'FINAL', text });
    }, delay);
  }

  function armListenSessionTimeout(listenId: number) {
    window.setTimeout(() => {
      if (listenIdRef.current !== listenId) return;
      if (sessionRef.current.userEdited) {
        applyRef.current({ type: 'USER_STOP_MIC' });
        return;
      }
      if (sessionRef.current.alreadySubmitted || sessionRef.current.inFlight) return;
      if (sessionRef.current.phase !== 'listening') return;
      applyRef.current({ type: 'TIMEOUT' });
    }, LISTEN_TIMEOUT_MS);
  }

  function releaseRecognition() {
    clearEndOfTurnTimer();
    listenIdRef.current += 1;
    finalBufferRef.current = '';
    const current = recognitionRef.current;
    recognitionRef.current = null;
    if (!current) return;
    try {
      current.abort();
    } catch {
      try {
        current.stop();
      } catch {
        // ignore
      }
    }
  }

  function stopSpeaking() {
    speakGenRef.current += 1;
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    return () => {
      listenIdRef.current += 1;
      const current = recognitionRef.current;
      recognitionRef.current = null;
      try {
        current?.abort();
      } catch {
        try {
          current?.stop();
        } catch {
          // ignore
        }
      }
      speakGenRef.current += 1;
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, []);

  function speakNotice(text: string) {
    const clean = text.trim();
    if (!clean) return;
    stopSpeaking();
    const synth = window.speechSynthesis;
    if (!settingsRef.current.voice_tts_enabled || !synth) return;
    try {
      prepareSpeechSynthesis(synth);
      const utter = new SpeechSynthesisUtterance(clean);
      const lang = responseBcp47(responseLangRef.current);
      utter.lang = lang;
      utter.rate = 0.98;
      const voice = pickSynthesisVoice(lang);
      if (voice) utter.voice = voice;
      synth.speak(utter);
    } catch {
      // ignore
    }
  }

  function startGatedSpeech(text: string) {
    const clean = text.trim();
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    const canSpeak = Boolean(settingsRef.current.voice_tts_enabled && synth && clean);
    if (!canSpeak || !synth) {
      applyRef.current({ type: 'SPEECH_ENDED' });
      return;
    }
    const gen = ++speakGenRef.current;
    let finished = false;
    let polls = 0;
    let cap = 0;
    const finish = () => {
      if (finished || speakGenRef.current !== gen) {
        if (!finished && speakGenRef.current !== gen && sessionRef.current.speechActive) {
          applyRef.current({ type: 'SPEECH_ENDED' });
        }
        return;
      }
      if ((synth.speaking || synth.pending) && polls < 40) {
        polls += 1;
        window.setTimeout(finish, 60);
        return;
      }
      if (synth.speaking || synth.pending) {
        try {
          synth.cancel();
        } catch {
          // ignore
        }
        if (polls < 80) {
          polls += 1;
          window.setTimeout(finish, 60);
          return;
        }
      }
      finished = true;
      window.clearTimeout(cap);
      applyRef.current({ type: 'SPEECH_ENDED' });
    };
    cap = window.setTimeout(() => {
      if (speakGenRef.current !== gen || finished) return;
      try {
        synth.cancel();
      } catch {
        // ignore
      }
      window.setTimeout(finish, 80);
    }, Math.min(30000, Math.max(4000, 900 + clean.length * 70)));
    try {
      prepareSpeechSynthesis(synth);
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      const lang = responseBcp47(responseLangRef.current);
      utter.lang = lang;
      utter.rate = 0.98;
      const voice = pickSynthesisVoice(lang);
      if (voice) utter.voice = voice;
      utter.onend = () => finish();
      utter.onerror = () => finish();
      synth.speak(utter);
      window.setTimeout(() => {
        if (speakGenRef.current !== gen || finished) return;
        if (!synth.speaking && !synth.pending) finish();
      }, 400);
    } catch {
      finish();
    }
  }

  function resumeListeningEngine(listenId: number) {
    if (listenIdRef.current !== listenId) return;
    if (sessionRef.current.userEdited || sessionRef.current.alreadySubmitted || sessionRef.current.inFlight) return;
    if (sessionRef.current.phase !== 'listening') return;
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.start();
        return;
      } catch {
        // start() failed — replace engine below
      }
    }
    attachListeningEngine(listenPurposeRef.current, listenId, { keepTranscript: true });
  }

  function attachListeningEngine(
    purpose: ListenPurpose,
    listenId: number,
    opts: { keepTranscript: boolean; announceStart?: boolean },
  ) {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      applyRef.current({ type: 'HYDRATE_SUPPORT', speechSupported: false });
      applyRef.current({ type: 'RECOGNITION_ERROR', fatal: true, denied: false });
      return;
    }
    clearEndOfTurnTimer();
    const previous = recognitionRef.current;
    recognitionRef.current = null;
    if (previous) {
      try {
        previous.abort();
      } catch {
        try {
          previous.stop();
        } catch {
          // ignore
        }
      }
    }
    if (!opts.keepTranscript) {
      finalBufferRef.current = '';
      lastHeardDisplayRef.current = '';
    }
    listenPurposeRef.current = purpose;
    const recognition = new Ctor();
    recognition.lang = speechRecognitionLocale(langRef.current);
    recognition.continuous = false;
    recognition.interimResults = true;
    const recAny = recognition as SpeechRecognitionLike & { maxAlternatives?: number };
    if (typeof recAny.maxAlternatives === 'number' || 'maxAlternatives' in recAny) {
      recAny.maxAlternatives = 5;
    }

    recognition.onstart = () => {
      if (listenIdRef.current !== listenId) return;
    };
    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (listenIdRef.current !== listenId) return;
      let interim = '';
      let addedFinal = false;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          const candidates = collectFinalTranscriptCandidates(result);
          const picked = pickBestSttHypothesis(candidates, langRef.current);
          const piece = refineSttFinalSegment(picked, langRef.current);
          finalBufferRef.current = appendSpeechSegment(finalBufferRef.current, piece);
          addedFinal = true;
        } else {
          const piece = result[0]?.transcript ?? '';
          interim = interim ? `${interim} ${piece}` : piece;
        }
      }
      const finals = finalBufferRef.current;
      const display = normalizeSpeechSpaces(interim ? `${finals} ${interim}` : finals);
      lastHeardDisplayRef.current = display;
      writingRef.current = false;
      setTranscript(display);
      setInterimText(interim);
      if (display) {
        scheduleEndOfTurnTurnSubmit(listenId);
      }
      if (interim) {
        applyRef.current(eventsForRecognitionChunk({ isFinal: false, text: interim }));
      } else if (addedFinal) {
        applyRef.current({ type: 'PARTIAL' });
      }
    };
    recognition.onerror = (event: { error: string }) => {
      if (listenIdRef.current !== listenId) return;
      if (event.error === 'aborted') return;
      const denied = event.error === 'not-allowed' || event.error === 'service-not-allowed';
      const fatal = denied || event.error === 'audio-capture' || event.error === 'language-not-supported';
      if (event.error === 'no-speech') {
        if (heardTranscriptSoFar()) {
          scheduleEndOfTurnTurnSubmit(listenId);
        } else {
          window.setTimeout(() => resumeListeningEngine(listenId), 150);
        }
        return;
      }
      if (event.error === 'language-not-supported') {
        setErrorMsg(tRef.current('voice.error.langUnsupported'));
      } else if (!denied) {
        setErrorMsg(tRef.current('voice.error.generic', { code: event.error }));
      }
      setErrorSource('stt');
      applyRef.current({
        type: 'RECOGNITION_ERROR',
        fatal: fatal && event.error !== 'no-speech',
        denied,
      });
    };
    recognition.onend = () => {
      if (listenIdRef.current !== listenId) return;
      if (sessionRef.current.userEdited) {
        applyRef.current({ type: 'USER_STOP_MIC' });
        return;
      }
      if (sessionRef.current.alreadySubmitted || sessionRef.current.inFlight) return;
      if (sessionRef.current.phase !== 'listening') return;
      if (heardTranscriptSoFar()) {
        scheduleEndOfTurnTurnSubmit(listenId);
      }
      window.setTimeout(() => resumeListeningEngine(listenId), 120);
    };
    recognitionRef.current = recognition;
    if (opts.announceStart) {
      applyRef.current({ type: 'LISTEN_STARTED', purpose });
    }
    try {
      recognition.start();
    } catch {
      setErrorSource('stt');
      setErrorMsg(tRef.current('voice.error.startMic'));
      applyRef.current({ type: 'RECOGNITION_ERROR', fatal: true, denied: false });
    }
  }

  function beginRecognition(purpose: ListenPurpose, automatic: boolean, attempt = 0) {
    if (automatic && userComposingRef.current) {
      applyRef.current({ type: 'USER_STOP_MIC' });
      return;
    }
    if (sessionRef.current.speechActive) return;
    if (sessionRef.current.phase !== 'listening') return;
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (synth && (synth.speaking || synth.pending)) {
      if (attempt < 40) {
        try {
          synth.cancel();
        } catch {
          // ignore
        }
        window.setTimeout(() => beginRecognition(purpose, automatic, attempt + 1), 50);
      } else {
        applyRef.current({ type: 'USER_STOP_MIC' });
      }
      return;
    }
    releaseRecognition();
    const id = listenIdRef.current;
    attachListeningEngine(purpose, id, { keepTranscript: false, announceStart: true });
    armListenSessionTimeout(id);
  }

  function resetHomeState() {
    listenIdRef.current += 1;
    speakGenRef.current += 1;
    releaseRecognition();
    stopSpeaking();
    parsedRef.current = null;
    jobDraftRef.current = null;
    conversationRef.current = null;
    confirmKeyRef.current = '';
    userComposingRef.current = false;
    setMessages([]);
    setChatOpen(false);
    setParsed(null);
    setJobDraft(null);
    setVoiceConversation(null);
    setEditableExtracted({});
    setAppointmentLocal('');
    setConfirmKey('');
    setComposer('');
    setInterimText('');
    setIsConfirming(false);
    const next = initialVoiceSession({
      speechSupported: sessionRef.current.speechSupported,
      autoListenEnabled: sessionRef.current.autoListenEnabled,
      microphoneDenied: sessionRef.current.microphoneDenied,
      epoch: sessionRef.current.epoch + 1,
    });
    sessionRef.current = next;
    setSession(next);
  }

  async function abortQuickActionSession() {
    if (cancellingRef.current) return;
    cancellingRef.current = true;
    const updateDraft = parsedRef.current?.updateDraft ?? null;
    const conversation = conversationRef.current;
    const draft = jobDraftRef.current;
    const failures: string[] = [];
    try {
      if (updateDraft) {
        try {
          await api.cancelUpdateDraft(updateDraft);
        } catch (err) {
          failures.push(err instanceof Error ? err.message : tRef.current('voice.error.save'));
        }
      }
      if (conversation) {
        try {
          await api.interpretVoice('cancel', { conversation });
        } catch (err) {
          failures.push(err instanceof Error ? err.message : tRef.current('voice.error.interpret'));
        }
      }
      if (draft) {
        try {
          await api.interpretVoice('cancel', { jobDraft: draft });
        } catch (err) {
          failures.push(err instanceof Error ? err.message : tRef.current('voice.error.interpret'));
        }
      }
      resetHomeState();
      if (failures.length > 0) {
        setErrorSource('nlp');
        setErrorMsg(failures[0]);
      }
    } finally {
      cancellingRef.current = false;
    }
  }

  function dropStaleInterpret(capturedEpoch: number) {
    if (sessionRef.current.epoch === capturedEpoch) return false;
    if (sessionRef.current.inFlight || sessionRef.current.phase === 'processing') {
      applyRef.current({ type: 'ACTION_FAILED' });
    }
    return true;
  }

  async function runInterpret(
    text: string,
    opts: {
      quickAction?: VoiceQuickAction;
      selection?: { jobId?: number; customerId?: number };
      fresh: boolean;
    },
  ) {
    const epoch = sessionRef.current.epoch;
    const clean = text.trim() || (opts.selection || opts.quickAction ? 'selection' : '');
    if (!clean) return;
    setErrorMsg(null);
    setErrorSource(null);
    if (sessionRef.current.followUp) {
      responseLangRef.current = responseLangRef.current || settingsRef.current.response_language;
    } else {
      responseLangRef.current = settingsRef.current.response_language;
    }

    const draftCtx = opts.fresh || opts.quickAction ? null : jobDraftRef.current;
    const draftAppointmentAt = appointmentLocal
      ? fromDatetimeLocalValue(appointmentLocal)
      : editableExtracted.appointmentAt ?? draftCtx?.extracted.appointmentAt;
    const draftPayload = draftCtx
      ? {
          ...draftCtx,
          extracted: {
            ...draftCtx.extracted,
            ...editableExtracted,
            customerName: editableExtracted.customerName ?? draftCtx.extracted.customerName,
            service: editableExtracted.service ?? draftCtx.extracted.service,
            estimatedCost: editableExtracted.estimatedCost ?? draftCtx.extracted.estimatedCost,
            appointmentAt: draftAppointmentAt ?? null,
            appointmentDisplay: editableExtracted.appointmentDisplay ?? draftCtx.extracted.appointmentDisplay,
          },
        }
      : null;

    const prior = opts.fresh || opts.quickAction ? null : parsedRef.current;
    const confirmationRevision =
      prior?.requiresConfirmation && !prior.needsClarification && !opts.fresh && !opts.quickAction
        ? {
            intent: prior.intent,
            extracted: {
              ...prior.extracted,
              ...editableExtracted,
              paymentAmount: editableExtracted.paymentAmount ?? prior.extracted.paymentAmount,
              estimatedCost: editableExtracted.estimatedCost ?? prior.extracted.estimatedCost,
              customerName: editableExtracted.customerName ?? prior.extracted.customerName,
            },
            updateDraft: prior.updateDraft,
          }
        : undefined;

    try {
      const result = await api.interpretVoice(clean, {
        jobDraft: opts.fresh || opts.quickAction ? null : draftPayload,
        conversation: opts.fresh || opts.quickAction ? null : conversationRef.current,
        quickAction: opts.quickAction,
        conversationSelection: opts.selection,
        confirmationRevision,
      });
      if (dropStaleInterpret(epoch)) return;

      if (result.actionCancelled || result.draftCleared) {
        resetHomeState();
        return;
      }

      setVoiceConversation(result.conversation ?? null);
      conversationRef.current = result.conversation ?? null;
      if (result.jobDraft) {
        setJobDraft(result.jobDraft);
        jobDraftRef.current = result.jobDraft;
      } else if (result.intent !== 'CREATE_JOB' || result.requiresConfirmation || result.draftCleared) {
        setJobDraft(null);
        jobDraftRef.current = null;
      }
      setParsed(result);
      parsedRef.current = result;
      setEditableExtracted({ ...result.extracted });
      setAppointmentLocal(toDatetimeLocalValue(result.extracted.appointmentAt));
      const nextKey = createIdempotencyKey('voice');
      setConfirmKey(nextKey);
      confirmKeyRef.current = nextKey;

      const jobReview =
        result.intent === 'CREATE_JOB' &&
        Boolean(result.jobDraft) &&
        (result.jobDraft?.missingFields?.length ?? 0) === 0 &&
        !result.draftCleared;
      const kind = classifyAssistantResult({
        needsClarification: result.needsClarification,
        requiresConfirmation: result.requiresConfirmation,
        draftCleared: result.draftCleared,
        actionCancelled: result.actionCancelled,
        jobReview,
        conversationStatus: result.conversation?.conversationStatus ?? null,
        hasQueryResult: Boolean(result.queryResult),
      });
      const reply = assistantSpeech(result);
      appendMessage('assistant', reply);
      applyRef.current({ type: 'ASSISTANT_TURN', kind, jobReview });
      if (result.jobReviewConfirm) {
        await handleConfirmAction();
        return;
      }
      if (sessionRef.current.followUp && !responseLangRef.current) {
        responseLangRef.current = settingsRef.current.response_language;
      }
      startGatedSpeech(reply);
      const workTarget = resolveVoiceWorkNavigation(result);
      if (workTarget) onWorkNavigate?.(workTarget);
    } catch (err) {
      if (dropStaleInterpret(epoch)) return;
      const message = err instanceof Error ? err.message : tRef.current('voice.error.interpret');
      setErrorSource('nlp');
      setErrorMsg(message);
      appendMessage('assistant', message);
      applyRef.current({ type: 'ASSISTANT_TURN', kind: 'error' });
      startGatedSpeech(message);
    }
  }

  async function handleSaveJobDraft() {
    const draft = jobDraftRef.current;
    if (!draft) return;
    if (!editableExtracted.customerName?.trim() || !editableExtracted.service?.trim()) {
      setErrorMsg(t('voice.validationMissing'));
      return;
    }
    stopSpeaking();
    releaseRecognition();
    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const appointmentAt = appointmentLocal ? fromDatetimeLocalValue(appointmentLocal) : editableExtracted.appointmentAt;
      const res = await api.confirmVoice({
        intent: 'CREATE_JOB',
        transcript: draft.sourceTranscript,
        idempotency_key: confirmKeyRef.current || createIdempotencyKey('voice'),
        extracted: {
          ...editableExtracted,
          appointmentAt,
          jobStatus: (appointmentAt ? 'Scheduled' : 'New') as JobStatus,
        },
      });
      appendMessage('assistant', res.message);
      speakNotice(res.message);
      applyRef.current({ type: 'ACTION_CONFIRMED' });
      setParsed(null);
      parsedRef.current = null;
      setJobDraft(null);
      jobDraftRef.current = null;
      setVoiceConversation(null);
      conversationRef.current = null;
      setComposer('');
      await Promise.resolve(onDataChanged());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('voice.error.save'));
      applyRef.current({ type: 'ACTION_FAILED' });
    } finally {
      setIsConfirming(false);
    }
  }

  async function handleConfirmAction() {
    const current = parsedRef.current;
    if (!current || !current.requiresConfirmation || current.needsClarification) {
      applyRef.current({ type: 'ACTION_FAILED' });
      return;
    }
    if (
      current.intent !== 'CREATE_CUSTOMER' &&
      current.intent !== 'CREATE_JOB' &&
      current.intent !== 'UPDATE_JOB_STATUS' &&
      current.intent !== 'UPDATE_JOB_APPOINTMENT' &&
      current.intent !== 'UPDATE_JOB_FIELD' &&
      current.intent !== 'UPDATE_CUSTOMER' &&
      current.intent !== 'RECORD_PAYMENT'
    ) {
      applyRef.current({ type: 'ACTION_FAILED' });
      return;
    }
    if (current.intent === 'CREATE_JOB') {
      if (!editableExtracted.customerName?.trim() || !editableExtracted.service?.trim()) {
        setErrorMsg(tRef.current('voice.validationMissing'));
        applyRef.current({ type: 'ACTION_FAILED' });
        return;
      }
    }
    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const appointmentAt = appointmentLocal ? fromDatetimeLocalValue(appointmentLocal) : editableExtracted.appointmentAt;
      const extractedPayload =
        current.intent === 'CREATE_JOB'
          ? {
              ...editableExtracted,
              appointmentAt,
              jobStatus: (appointmentAt ? 'Scheduled' : 'New') as JobStatus,
            }
          : editableExtracted;
      const res = await api.confirmVoice({
        intent: current.intent,
        transcript: current.transcript,
        idempotency_key: confirmKeyRef.current || createIdempotencyKey('voice'),
        extracted: extractedPayload,
        updateDraft: current.updateDraft,
      });
      appendMessage('assistant', res.message);
      speakNotice(res.message);
      applyRef.current({ type: 'ACTION_CONFIRMED' });
      setParsed(null);
      parsedRef.current = null;
      setJobDraft(null);
      jobDraftRef.current = null;
      setVoiceConversation(null);
      conversationRef.current = null;
      setComposer('');
      await Promise.resolve(onDataChanged());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : tRef.current('voice.error.save'));
      applyRef.current({ type: 'ACTION_FAILED' });
    } finally {
      setIsConfirming(false);
    }
  }

  applyRef.current = (event: SessionEvent) => {
    const step = reduceVoiceSession(sessionRef.current, event);
    sessionRef.current = step.state;
    setSession(step.state);
    for (const effect of step.effects) runEffectRef.current(effect);
    return step.state;
  };

  runEffectRef.current = (effect: SessionEffect) => {
    switch (effect.type) {
      case 'start_listening':
        beginRecognition(effect.purpose, effect.automatic);
        break;
      case 'stop_listening':
        releaseRecognition();
        setInterimText('');
        break;
      case 'stop_speech':
        stopSpeaking();
        break;
      case 'clear_conversation':
        parsedRef.current = null;
        jobDraftRef.current = null;
        conversationRef.current = null;
        setParsed(null);
        setJobDraft(null);
        setVoiceConversation(null);
        userComposingRef.current = false;
        break;
      case 'submit_transcript':
        userComposingRef.current = false;
        setChatOpen(true);
        appendMessage('user', effect.text);
        setComposer('');
        setInterimText('');
        void runInterpret(effect.text, { fresh: effect.fresh });
        break;
      case 'confirm':
        void handleConfirmAction();
        break;
      case 'cancel':
        void abortQuickActionSession();
        break;
      case 'show_retry':
        appendMessage('assistant', tRef.current('voice.chat.noCatch'));
        break;
      case 'show_mic_denied':
        setErrorSource('stt');
        setErrorMsg(tRef.current('voice.error.micDenied'));
        appendMessage('assistant', tRef.current('voice.error.micDenied'));
        break;
      case 'show_unsupported':
        setErrorSource('stt');
        setErrorMsg(tRef.current('voice.browserUnsupported.body'));
        break;
      case 'show_recognition_error':
        appendMessage('assistant', tRef.current('voice.error.generic', { code: 'retry' }));
        break;
      case 'show_not_approval':
        appendMessage('assistant', tRef.current('voice.chat.notApproval'));
        break;
      default:
        break;
    }
  };

  function sendComposer() {
    applyRef.current({ type: 'MANUAL_TEXT', text: transcript });
  }

  function startQuickAction(action: VoiceQuickAction, label: string) {
    const draft = parsedRef.current?.updateDraft ?? null;
    applyRef.current({ type: 'NEW_QUICK_ACTION' });
    if (draft) {
      void api.cancelUpdateDraft(draft).catch(() => undefined);
    }
    userComposingRef.current = false;
    setChatOpen(true);
    appendMessage('user', label);
    setComposer('');
    void runInterpret(label, { quickAction: action, fresh: true });
  }

  function chooseJob(jobId: number, label: string) {
    if (sessionRef.current.inFlight) return;
    setChatOpen(true);
    appendMessage('user', label);
    applyRef.current({ type: 'BEGIN_PROCESSING', fresh: false });
    void runInterpret('selection', { fresh: false, selection: { jobId } });
  }

  function chooseCustomer(customerId: number, label: string) {
    if (sessionRef.current.inFlight) return;
    setChatOpen(true);
    appendMessage('user', label);
    applyRef.current({ type: 'BEGIN_PROCESSING', fresh: false });
    void runInterpret('selection', { fresh: false, selection: { customerId } });
  }

  const showJobReviewForm = Boolean(
    parsed?.intent === 'CREATE_JOB' && jobDraft && (jobDraft.missingFields?.length ?? 0) === 0,
  );
  const showConfirmation =
    showJobReviewForm ||
    Boolean(parsed && parsed.requiresConfirmation && !parsed.needsClarification && parsed.intent !== 'CREATE_JOB');
  const showChoices = Boolean(
    parsed?.conversationChoices && voiceConversation?.conversationStatus === 'AWAITING_INPUT',
  );
  const showDraft = Boolean(parsed?.intent === 'CREATE_JOB' && parsed.needsClarification && jobDraft);
  const showCancel =
    session.followUp ||
    session.phase === 'confirmation' ||
    session.phase === 'awaiting_answer' ||
    session.phase === 'speaking' ||
    (session.phase === 'listening' && session.listenPurpose !== 'command');
  const listening = session.phase === 'listening';
  const speaking = session.phase === 'speaking';
  const processing = session.phase === 'processing' || isConfirming;
  const micSize = embedded ? 'h-20 w-20' : 'h-24 w-24';
  const placeholder = session.followUp || session.phase === 'confirmation'
    ? t('voice.conversation.placeholder')
    : t('voice.placeholder');

  let statusText = t('voice.tapToSpeak');
  if (!session.speechSupported) statusText = t('voice.typeFallback');
  else if (listening) statusText = t('voice.listening');
  else if (speaking) statusText = t('voice.chat.speaking');
  else if (processing) statusText = t('voice.processing');
  else if (session.phase === 'confirmation') statusText = t('voice.chat.confirmHint');
  else if (session.phase === 'awaiting_answer') statusText = t('voice.chat.waiting');
  const showChat = chatOpen;

  return (
    <div className="space-y-4" data-phase={session.phase}>
      <div className="rs-card p-4 sm:p-5">
        {!session.speechSupported && (
          <div className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">{t('voice.browserUnsupported.title')}</p>
              <p className="text-xs text-amber-800 mt-0.5">{t('voice.browserUnsupported.body')}</p>
            </div>
          </div>
        )}

        {showChat ? (
        <div className="max-h-[min(28rem,58vh)] overflow-y-auto space-y-3 pr-1" aria-live="polite">
          {messages.length === 0 && (
            <p className="py-6 text-center text-sm text-charcoal/70">{t('voice.conversation.hint')}</p>
          )}
          {messages.map((message) => (
            <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  message.role === 'user'
                    ? 'bg-teal text-white'
                    : 'border border-border-warm bg-ivory text-charcoal'
                }`}
              >
                <p className={`mb-0.5 text-[10px] font-bold uppercase tracking-wide ${message.role === 'user' ? 'text-white/75' : 'text-teal'}`}>
                  {message.role === 'user' ? t('voice.chat.you') : t('voice.chat.assistant')}
                </p>
                <p className="whitespace-pre-wrap">{message.text}</p>
              </div>
            </div>
          ))}

          {speaking && (
            <div className="flex items-center gap-2 text-sm font-semibold text-teal">
              <Volume2 className="h-4 w-4" />
              {t('voice.chat.speaking')}
            </div>
          )}
          {processing && (
            <div className="flex items-center gap-2 text-sm font-semibold text-charcoal/70">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('voice.processing')}
            </div>
          )}

          {showChoices && parsed?.conversationChoices && (
            <ConversationChoiceList
              choices={parsed.conversationChoices}
              onSelectJob={(jobId, label) => chooseJob(jobId, label)}
              onSelectCustomer={(customerId, label) => chooseCustomer(customerId, label)}
            />
          )}

          {parsed?.queryResult && !parsed.requiresConfirmation && hasQueryDetails(parsed) && (
            <div className="rounded-2xl border border-border-warm bg-white p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-charcoal/55">{t('voice.liveRecords')}</p>
              <QueryAnswerList result={parsed} />
              <QueryJobList result={parsed} formatWhen={formatIndianDateTime} />
            </div>
          )}

          {showDraft && jobDraft && (
            <div className="rounded-2xl border border-teal/30 bg-teal/5 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-charcoal">{t('voice.draftTitle')}</p>
                  <p className="text-xs text-charcoal/65 mt-0.5">{t('voice.draftHint')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => applyRef.current({ type: 'CANCEL' })}
                  className="text-xs font-semibold text-accent hover:underline shrink-0 cursor-pointer"
                >
                  {t('voice.draftCancel')}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <Field label={t('voice.customer')}>
                  <input
                    type="text"
                    value={editableExtracted.customerName || ''}
                    onChange={(e) => {
                      const customerName = e.target.value;
                      setEditableExtracted((prev) => ({ ...prev, customerName }));
                      setJobDraft((prev) => (prev ? { ...prev, extracted: { ...prev.extracted, customerName } } : prev));
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                  />
                </Field>
                <Field label={t('voice.service')}>
                  <input
                    type="text"
                    value={editableExtracted.service || ''}
                    onChange={(e) => {
                      const service = e.target.value;
                      setEditableExtracted((prev) => ({ ...prev, service }));
                      setJobDraft((prev) => (prev ? { ...prev, extracted: { ...prev.extracted, service } } : prev));
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                  />
                </Field>
                <Field label={t('voice.estimatedCost')}>
                  <input
                    type="number"
                    min={0}
                    value={editableExtracted.estimatedCost ?? 0}
                    onChange={(e) => {
                      const estimatedCost = Number(e.target.value) || 0;
                      setEditableExtracted((prev) => ({ ...prev, estimatedCost }));
                      setJobDraft((prev) => (prev ? { ...prev, extracted: { ...prev.extracted, estimatedCost } } : prev));
                    }}
                    className="w-full rs-input"
                  />
                </Field>
                <div className="sm:col-span-2">
                  <AppointmentPicker
                    value={appointmentLocal}
                    voiceHint={editableExtracted.appointmentDisplay ?? jobDraft.extracted.appointmentDisplay}
                    onChange={(v) => {
                      setAppointmentLocal(v);
                      const appointmentAt = fromDatetimeLocalValue(v);
                      setEditableExtracted((prev) => ({ ...prev, appointmentAt, appointmentDisplay: undefined }));
                      setJobDraft((prev) => (prev ? { ...prev, extracted: { ...prev.extracted, appointmentAt } } : prev));
                    }}
                  />
                </div>
              </div>
              {editableExtracted.customerName?.trim() && editableExtracted.service?.trim() && (
                <button
                  type="button"
                  disabled={isConfirming}
                  onClick={() => void handleSaveJobDraft()}
                  className="rs-btn-primary px-6 py-3"
                >
                  {isConfirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  {t('voice.draftSaveJob')}
                </button>
              )}
            </div>
          )}

          {showConfirmation && parsed && (
            <div className="rounded-3xl border-2 border-teal/35 bg-white p-4 sm:p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-teal px-2.5 py-1 text-xs font-bold text-white">
                    {parsed.intent.replace(/_/g, ' ')}
                  </span>
                  <span className="text-xs font-semibold text-charcoal/75">{t('voice.reviewBeforeSave')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => speakNotice(parsed.assistantReply)}
                  title={t('voice.speakResponse')}
                  aria-label={t('voice.speakResponse')}
                  className="rounded-xl p-2 hover:bg-black/5 cursor-pointer"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-charcoal mb-3 bg-ivory rounded-xl px-3.5 py-2.5 border border-border-warm">
                {parsed.assistantReply}
              </p>
              <p className="text-xs text-charcoal/70 mb-3">
                {parsed.intent === 'CREATE_JOB' ? t('voice.chat.jobReviewHint') : t('voice.chat.confirmHint')}
              </p>
              {parsed.updateDraft && (
                <div className="mb-4 grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-teal/20 bg-ivory/70 p-3 text-sm">
                  <p><span className="text-charcoal/55">{t('voice.customer')}: </span><span className="font-semibold">{parsed.extracted.customerName}</span></p>
                  <p><span className="text-charcoal/55">{t('voice.confirmJob')}: </span><span className="font-semibold">{parsed.extracted.service}</span></p>
                  <p><span className="text-charcoal/55">{t('voice.fieldLabel')}: </span><span className="font-semibold">{parsed.updateDraft.field}</span></p>
                  <p className="sm:col-span-2"><span className="text-charcoal/55">{t('voice.currentValue')}: </span><span className="font-semibold">{parsed.updateDraft.displayExisting || '—'}</span></p>
                  <p className="sm:col-span-2"><span className="text-charcoal/55">{t('voice.proposedValue')}: </span><span className="font-semibold">{parsed.updateDraft.displayProposed}</span></p>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                {(parsed.intent === 'CREATE_JOB' ||
                  parsed.intent === 'CREATE_CUSTOMER' ||
                  parsed.intent === 'UPDATE_CUSTOMER' ||
                  parsed.intent === 'UPDATE_JOB_STATUS' ||
                  parsed.intent === 'UPDATE_JOB_APPOINTMENT' ||
                  parsed.intent === 'RECORD_PAYMENT') && (
                  <Field label={t('voice.customer')}>
                    <input
                      type="text"
                      value={editableExtracted.customerName || ''}
                      onChange={(e) => setEditableExtracted({ ...editableExtracted, customerName: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                    />
                  </Field>
                )}
                {parsed.intent === 'CREATE_JOB' && (
                  <>
                    <Field label={t('voice.service')}>
                      <input
                        type="text"
                        value={editableExtracted.service || ''}
                        onChange={(e) => setEditableExtracted({ ...editableExtracted, service: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                      />
                    </Field>
                    <Field label={t('voice.estimatedCost')}>
                      <input
                        type="number"
                        min={0}
                        value={editableExtracted.estimatedCost ?? 0}
                        onChange={(e) =>
                          setEditableExtracted({ ...editableExtracted, estimatedCost: Number(e.target.value) || 0 })
                        }
                        className="w-full rs-input"
                      />
                    </Field>
                    <div className="sm:col-span-2">
                      <AppointmentPicker
                        value={appointmentLocal}
                        voiceHint={editableExtracted.appointmentDisplay}
                        onChange={(v) => {
                          setAppointmentLocal(v);
                          setEditableExtracted((prev) => ({ ...prev, appointmentAt: fromDatetimeLocalValue(v) }));
                        }}
                      />
                    </div>
                  </>
                )}
                {parsed.intent === 'UPDATE_JOB_APPOINTMENT' && (
                  <div className="sm:col-span-2">
                    <AppointmentPicker
                      value={appointmentLocal}
                      voiceHint={editableExtracted.appointmentDisplay}
                      onChange={(v) => {
                        setAppointmentLocal(v);
                        setEditableExtracted((prev) => ({ ...prev, appointmentAt: fromDatetimeLocalValue(v) }));
                      }}
                    />
                  </div>
                )}
                {parsed.intent === 'UPDATE_JOB_STATUS' && (
                  <Field label={t('voice.newStatus')}>
                    <select
                      value={editableExtracted.jobStatus || 'Completed'}
                      disabled={parsed.updateDraft?.field === 'status'}
                      onChange={(e) =>
                        setEditableExtracted({ ...editableExtracted, jobStatus: e.target.value as JobStatus })
                      }
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900 disabled:bg-slate-50"
                    >
                      {JOB_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {t(`status.${s}` as MessageKey)}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                {parsed.intent === 'RECORD_PAYMENT' && (
                  <>
                    <Field label={t('voice.amountReceived')}>
                      <input
                        type="number"
                        min={1}
                        value={editableExtracted.paymentAmount ?? 0}
                        onChange={(e) =>
                          setEditableExtracted({ ...editableExtracted, paymentAmount: Number(e.target.value) || 0 })
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-emerald-700"
                      />
                    </Field>
                    <Field label={t('voice.paymentMethod')}>
                      <select
                        value={editableExtracted.paymentMethod || 'Cash'}
                        onChange={(e) => setEditableExtracted({ ...editableExtracted, paymentMethod: e.target.value })}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {t(`paymentMethod.${m}` as MessageKey)}
                          </option>
                        ))}
                      </select>
                    </Field>
                  </>
                )}
                {(parsed.intent === 'CREATE_CUSTOMER' || parsed.intent === 'UPDATE_CUSTOMER') && (
                  <Field label={t('voice.phone')}>
                    <input
                      type="text"
                      value={editableExtracted.phone || ''}
                      onChange={(e) => setEditableExtracted({ ...editableExtracted, phone: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                    />
                  </Field>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => applyRef.current({ type: 'CONFIRM_BUTTON' })}
                  className="rs-btn-primary px-6 py-3"
                >
                  {isConfirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  {t('voice.confirmSave')}
                </button>
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => applyRef.current({ type: 'CANCEL' })}
                  className="inline-flex items-center gap-2 rounded-2xl border border-[#e0d9cf] bg-white px-5 py-3 text-sm font-semibold text-charcoal hover:bg-cream cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  {t('voice.cancel')}
                </button>
              </div>
            </div>
          )}
          <div ref={threadEndRef} />
        </div>
        ) : null}

        <div className={`flex flex-col items-center ${showChat ? 'mt-4' : 'mt-1'}`}>
          <div className="relative flex items-center justify-center">
            {listening && (
              <>
                <span className="mic-pulse-ring absolute h-28 w-28 rounded-full bg-accent/35" />
                <span className="mic-pulse-ring absolute h-24 w-24 rounded-full bg-teal/20" />
              </>
            )}
            <button
              type="button"
              onClick={() => {
                try {
                  window.speechSynthesis?.resume();
                } catch {
                  // ignore
                }
                if (listening) applyRef.current({ type: 'USER_STOP_MIC' });
                else applyRef.current({ type: 'USER_START_MIC' });
              }}
              disabled={!session.speechSupported || processing}
              aria-pressed={listening}
              aria-label={listening ? t('voice.micStop') : t('voice.micStart')}
              className={`relative z-10 flex ${micSize} items-center justify-center rounded-full shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                listening
                  ? 'bg-accent text-white ring-4 ring-accent/30'
                  : 'bg-teal text-white hover:bg-teal-light ring-4 ring-teal/25'
              }`}
            >
              {listening ? <Square className="w-8 h-8 fill-current" /> : session.speechSupported ? <Mic className="w-9 h-9" /> : <MicOff className="w-8 h-8" />}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <span
              className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold ${
                listening
                  ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
                  : speaking
                    ? 'bg-teal/10 text-teal ring-1 ring-teal/20'
                    : 'bg-cream text-charcoal/70'
              }`}
            >
              {listening && <span className="h-2 w-2 rounded-full bg-amber-600 animate-ping" />}
              {speaking && <Volume2 className="h-4 w-4" />}
              {statusText}
            </span>
            {listening && (
              <button
                type="button"
                onClick={() => applyRef.current({ type: 'USER_STOP_MIC' })}
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-4 py-1.5 text-sm font-bold text-amber-900 shadow-sm hover:bg-amber-50 cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                {t('voice.micStop')}
              </button>
            )}
            {session.phase === 'awaiting_answer' && session.speechSupported && !session.microphoneDenied && (
              <button
                type="button"
                onClick={() => applyRef.current({ type: 'USER_START_MIC' })}
                className="inline-flex items-center gap-1.5 rounded-full border border-teal/30 bg-white px-4 py-1.5 text-sm font-bold text-teal cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                {t('voice.chat.retry')}
              </button>
            )}
          </div>
          {listening && <p className="mt-2 text-center text-xs text-charcoal/65 px-2">{t('voice.listeningPauseHint')}</p>}
          {(listening && (transcript || interimText)) && (
            <p className="mt-2 text-sm italic text-indigo-700 bg-indigo-50 px-4 py-1.5 rounded-xl">
              {t('voice.chat.heard')}: “{transcript || interimText}”
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-col sm:flex-row gap-2.5 items-stretch">
          <label htmlFor="voice-transcript" className="sr-only">
            {t('voice.chat.messageLabel')}
          </label>
          <textarea
            id="voice-transcript"
            rows={2}
            value={transcript}
            onChange={(e) => {
              const next = e.target.value;
              setTranscript(next);
              if (writingRef.current) return;
              userComposingRef.current = true;
              if (sessionRef.current.phase === 'listening') applyRef.current({ type: 'USER_EDITED' });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendComposer();
              }
            }}
            placeholder={placeholder}
            className="rs-input rounded-2xl"
          />
          <button
            type="button"
            disabled={processing || !transcript.trim()}
            onClick={sendComposer}
            className="rs-btn-primary shrink-0 sm:w-auto w-full"
          >
            {processing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {t('voice.sendAnswer')}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-charcoal/55 px-1">{t('voice.nlpHint')}</p>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => applyRef.current({ type: 'SET_AUTO_LISTEN', enabled: !session.autoListenEnabled })}
            className={`rounded-full px-3 py-1.5 text-xs font-bold cursor-pointer ${
              session.autoListenEnabled ? 'bg-teal/10 text-teal' : 'bg-slate-100 text-slate-600'
            }`}
            aria-pressed={session.autoListenEnabled}
          >
            {session.autoListenEnabled ? t('voice.chat.autoOn') : t('voice.chat.autoOff')}
          </button>
          {showCancel && (
            <button
              type="button"
              onClick={() => applyRef.current({ type: 'CANCEL' })}
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              {t('voice.conversation.cancel')}
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="mt-3 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700/80 mb-0.5">
                {errorSource === 'nlp' ? t('voice.nlpErrorTitle') : t('voice.sttErrorTitle')}
              </p>
              <p>{errorMsg}</p>
            </div>
          </div>
        )}

        <div className="mt-4 pt-3 border-t border-slate-100">
          <p className="text-xs font-semibold text-charcoal/55 mb-2.5 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-teal" />
            {t('voice.examples')}
          </p>
          <div className="flex flex-wrap gap-2">
            {DEMO_CHIP_KEYS.map((chip) => (
              <button
                key={chip.labelKey}
                type="button"
                disabled={processing}
                onClick={() => startQuickAction(chip.action, t(chip.labelKey))}
                className={`rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                  voiceConversation?.conversationStatus === 'AWAITING_INPUT' && voiceConversation.activeAction === chip.action
                    ? 'border-teal bg-teal/10 text-teal'
                    : 'border-border-warm bg-ivory text-charcoal hover:border-teal hover:bg-teal/5'
                }`}
              >
                {t(chip.labelKey)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-semibold text-charcoal/65 mb-1">{label}</label>
      {children}
    </div>
  );
}

function QueryAnswerList({ result }: { result: ParsedVoiceCommand | null }) {
  const { t } = useI18n();
  const data = result?.queryResult?.data as
    | {
        pendingCustomers?: Array<{ id: number; name: string; phone?: string; outstanding_balance: number }>;
        customer?: { name: string; outstanding_balance: number };
      }
    | undefined;
  if (!data) return null;
  if (data.customer) {
    return (
      <p className="mt-2 text-sm text-charcoal">
        <span className="font-semibold">{data.customer.name}</span>
        {' · '}
        <span className="font-bold text-accent">
          {formatINR(data.customer.outstanding_balance)} {t('voice.dueSuffix')}
        </span>
      </p>
    );
  }
  const rows = data.pendingCustomers ?? [];
  if (rows.length === 0) return null;
  return (
    <div className="mt-2 divide-y divide-teal/15">
      {rows.map((row) => (
        <div key={row.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
          <div>
            <span className="font-semibold text-charcoal">{row.name}</span>
            {row.phone ? <p className="text-xs text-charcoal/55">{row.phone}</p> : null}
          </div>
          <span className="font-bold text-accent">
            {formatINR(row.outstanding_balance)} {t('voice.dueSuffix')}
          </span>
        </div>
      ))}
    </div>
  );
}

function QueryJobList({
  result,
  formatWhen,
}: {
  result: ParsedVoiceCommand;
  formatWhen: (value: string | null | undefined) => string;
}) {
  const jobs = (result.queryResult?.data as { jobs?: Array<{ id: number; customer_name: string; service_type: string; status: string; appointment_at: string | null }> } | undefined)?.jobs;
  if (!jobs?.length) return null;
  return (
    <div className="mt-2 divide-y divide-slate-100">
      {jobs.map((job) => (
        <div key={job.id} className="flex items-center justify-between py-2 text-sm">
          <div>
            <p className="font-semibold text-slate-900">
              {job.customer_name} — {job.service_type}
            </p>
            <p className="text-xs text-slate-500">{formatWhen(job.appointment_at)}</p>
          </div>
          <JobStatusBadge status={job.status as JobStatus} />
        </div>
      ))}
    </div>
  );
}

function ConversationChoiceList({
  choices,
  onSelectJob,
  onSelectCustomer,
}: {
  choices: VoiceConversationChoices;
  onSelectJob: (jobId: number, label: string) => void;
  onSelectCustomer: (customerId: number, label: string) => void;
}) {
  const { t } = useI18n();
  if (choices.jobs?.length) {
    return (
      <div className="space-y-2">
        <p className="text-xs font-semibold text-charcoal/60">{t('voice.conversation.tapRow')}</p>
        {choices.jobs.map((job) => {
          const label = `${job.customerName} — ${job.serviceType}`;
          return (
            <button
              key={job.jobId}
              type="button"
              onClick={() => onSelectJob(job.jobId, label)}
              className="w-full rounded-2xl border border-teal/30 bg-white px-3.5 py-3 text-left shadow-sm hover:border-teal hover:bg-teal/5 cursor-pointer"
            >
              <p className="text-sm font-bold text-charcoal">{job.customerName}</p>
              <p className="text-xs text-charcoal/70 mt-0.5">
                {job.serviceType}
                {job.appointmentDisplay ? ` · ${job.appointmentDisplay}` : ''}
              </p>
            </button>
          );
        })}
      </div>
    );
  }
  if (choices.customers?.length) {
    return (
      <div className="space-y-2">
        <p className="text-xs font-semibold text-charcoal/60">{t('voice.conversation.tapRow')}</p>
        {choices.customers.map((row) => (
          <button
            key={row.customerId}
            type="button"
            onClick={() => onSelectCustomer(row.customerId, row.name)}
            className="w-full rounded-xl border border-teal/30 bg-white px-3.5 py-3 text-left shadow-sm hover:border-teal hover:bg-teal/5 cursor-pointer flex items-center justify-between gap-3"
          >
            <span className="text-sm font-bold text-charcoal">{row.name}</span>
            <span className="text-sm font-bold text-accent shrink-0">
              {formatINR(row.outstandingBalance)} {t('voice.dueSuffix')}
            </span>
          </button>
        ))}
      </div>
    );
  }
  return null;
}
