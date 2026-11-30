import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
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
import type { BusinessSettings, JobStatus, JobVoiceDraft, ParsedVoiceCommand, VoiceLanguage } from '../types';
import { createIdempotencyKey, formatINR, fromDatetimeLocalValue, toDatetimeLocalValue } from '../utils/format';
import { appendSpeechSegment, normalizeSpeechSpaces } from '../utils/speechTranscript';
import { resolveVoiceWorkNavigation } from '../voiceNavigation';
import type { WorkNavigationTarget } from '../workNavigation';
import { useI18n } from '../i18n/I18nProvider';
import { JOB_STATUSES, PAYMENT_METHODS, type MessageKey } from '../i18n/messages';
import { useLocalizedFormat } from '../i18n/useFormat';
import { JobStatusBadge } from './StatusBadge';
import { AppointmentPicker } from './AppointmentPicker';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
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

function computeJobDraftFormMissing(extracted: ParsedVoiceCommand['extracted'], _appointmentLocal: string): string[] {
  const missing: string[] = [];
  if (!extracted.customerName?.trim()) missing.push('customerName');
  if (!extracted.service?.trim()) missing.push('service');
  return missing;
}

const LANGUAGE_OPTIONS: Array<{ value: VoiceLanguage; label: string; bcp47: string; hint: string }> = [
  { value: 'hinglish', label: 'Hinglish', bcp47: 'en-IN', hint: 'Best for mixed Hindi + English' },
  { value: 'hi-IN', label: 'हिन्दी (Hindi)', bcp47: 'hi-IN', hint: 'Devanagari Hindi speech' },
  { value: 'mr-IN', label: 'मराठी (Marathi)', bcp47: 'mr-IN', hint: 'Devanagari Marathi speech' },
  { value: 'en-IN', label: 'English (India)', bcp47: 'en-IN', hint: 'Indian English speech' },
];

const DEMO_CHIP_KEYS: Array<{ labelKey: MessageKey; cmdKey: MessageKey }> = [
  { labelKey: 'voice.demo.addJob', cmdKey: 'voice.demo.addJob.cmd' },
  { labelKey: 'voice.demo.complete', cmdKey: 'voice.demo.complete.cmd' },
  { labelKey: 'voice.demo.payment', cmdKey: 'voice.demo.payment.cmd' },
  { labelKey: 'voice.demo.balance', cmdKey: 'voice.demo.balance.cmd' },
  { labelKey: 'voice.demo.pending', cmdKey: 'voice.demo.pending.cmd' },
];

interface VoiceTurn {
  id: string;
  transcript: string;
  intent: string;
  reply: string;
  status: 'answered' | 'confirmed' | 'cancelled' | 'clarification';
  timestamp: string;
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
  const speechSupported = useMemo(() => typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null, []);
  const demoChips = useMemo(
    () => DEMO_CHIP_KEYS.map((chip) => ({ labelKey: chip.labelKey, text: t(chip.cmdKey) })),
    [t],
  );
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const confirmCardRef = useRef<HTMLDivElement | null>(null);
  const queryResultRef = useRef<HTMLDivElement | null>(null);
  const listenSessionRef = useRef({ active: false, finals: '' });

  const [selectedLang, setSelectedLang] = useState<VoiceLanguage>(settings.preferred_language || 'hinglish');
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [transcript, setTranscript] = useState(initialTranscript || '');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorSource, setErrorSource] = useState<'stt' | 'nlp' | null>(null);
  const [parsed, setParsed] = useState<ParsedVoiceCommand | null>(null);
  const [jobDraft, setJobDraft] = useState<JobVoiceDraft | null>(null);
  const [editableExtracted, setEditableExtracted] = useState<ParsedVoiceCommand['extracted']>({});
  const [confirmKey, setConfirmKey] = useState<string>('');
  const [assistantBanner, setAssistantBanner] = useState<{ type: 'success' | 'info' | 'warn'; text: string } | null>(null);
  const [history, setHistory] = useState<VoiceTurn[]>([]);
  const [appointmentLocal, setAppointmentLocal] = useState('');
  const draftFormMissing = useMemo(
    () => computeJobDraftFormMissing(editableExtracted, appointmentLocal),
    [editableExtracted, appointmentLocal]
  );

  useEffect(() => {
    setSelectedLang(settings.preferred_language || 'hinglish');
  }, [settings.preferred_language]);

  function stopRecognitionInstance() {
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

  function endListenSegment() {
    if (!listenSessionRef.current.active) return;
    listenSessionRef.current.active = false;
    setIsListening(false);
    setInterimText('');
    const finals = normalizeSpeechSpaces(listenSessionRef.current.finals);
    if (finals) {
      listenSessionRef.current.finals = finals;
      setTranscript(finals);
    }
    stopRecognitionInstance();
  }

  useEffect(() => {
    return () => {
      listenSessionRef.current.active = false;
      stopRecognitionInstance();
    };
  }, []);

  function speakText(text: string) {
    if (!settings.voice_tts_enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const rl = settings.response_language;
      utter.lang = rl === 'mr' ? 'mr-IN' : rl === 'hi' ? 'hi-IN' : 'en-IN';
      utter.rate = 0.98;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore TTS errors on unsupported devices
    }
  }

  async function handleInterpret(inputText?: string) {
    const spoken = listenSessionRef.current.active || isListening ? stopListening() : transcript;
    let clean = (inputText ?? spoken).trim();
    if (!clean && jobDraft?.missingFields.includes('customerName') && editableExtracted.customerName?.trim()) {
      clean = editableExtracted.customerName.trim();
    }
    if (!clean) {
      setErrorMsg(t('voice.noSpeech'));
      return;
    }

    setErrorMsg(null);
    setErrorSource(null);
    setAssistantBanner(null);
    setIsProcessing(true);

    try {
      const draftCtx = jobDraft ?? (parsed?.intent === 'CREATE_JOB' ? parsed.jobDraft ?? null : null);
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
              appointmentDisplay:
                editableExtracted.appointmentDisplay ?? draftCtx.extracted.appointmentDisplay,
            },
          }
        : null;
      const result = await api.interpretVoice(clean, draftPayload);
      if (result.draftCleared) {
        setJobDraft(null);
        setParsed(null);
        setAssistantBanner({ type: 'info', text: result.assistantReply });
        speakText(result.assistantReply);
        setIsProcessing(false);
        return;
      }

      if (result.jobDraft) {
        setJobDraft(result.jobDraft);
      } else if (result.intent !== 'CREATE_JOB' || result.requiresConfirmation) {
        setJobDraft(null);
      }

      setParsed(result);
      setEditableExtracted({ ...result.extracted });
      setAppointmentLocal(toDatetimeLocalValue(result.extracted.appointmentAt));
      setConfirmKey(createIdempotencyKey('voice'));

      if (result.needsClarification) {
        const q = result.clarificationQuestion || result.assistantReply;
        setAssistantBanner({ type: 'warn', text: q });
        speakText(q);
        setHistory((prev) => [
          {
            id: createIdempotencyKey('turn'),
            transcript: clean,
            intent: result.intent,
            reply: q,
            status: 'clarification',
            timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          },
          ...prev.slice(0, 9),
        ]);
      } else if (!result.requiresConfirmation && result.queryResult) {
        setAssistantBanner({ type: 'info', text: result.queryResult.answer });
        speakText(result.queryResult.answer);
        setHistory((prev) => [
          {
            id: createIdempotencyKey('turn'),
            transcript: clean,
            intent: result.intent,
            reply: result.queryResult!.answer,
            status: 'answered',
            timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          },
          ...prev.slice(0, 9),
        ]);
        const workTarget = resolveVoiceWorkNavigation(result);
        if (workTarget) {
          onWorkNavigate?.(workTarget);
        } else {
          requestAnimationFrame(() => {
            queryResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        }
      } else if (result.requiresConfirmation) {
        speakText(result.assistantReply);
      } else if (!result.queryResult) {
        speakText(result.assistantReply);
      }
    } catch (err) {
      setErrorSource('nlp');
      setErrorMsg(err instanceof Error ? err.message : t('voice.error.interpret'));
    } finally {
      setIsProcessing(false);
    }
  }

  useEffect(() => {
    if (parsed?.requiresConfirmation && !parsed.needsClarification) {
      requestAnimationFrame(() => {
        confirmCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, [parsed?.intent, parsed?.requiresConfirmation, parsed?.needsClarification]);

  function startListening() {
    if (listenSessionRef.current.active) return;
    setErrorMsg(null);
    setErrorSource(null);

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMsg(t('voice.typeFallback'));
      return;
    }

    stopRecognitionInstance();

    const base = normalizeSpeechSpaces(transcript);
    listenSessionRef.current = { active: true, finals: base };

    const recognition = new Ctor();
    const langMeta = LANGUAGE_OPTIONS.find((l) => l.value === selectedLang) || LANGUAGE_OPTIONS[0];
    recognition.lang = langMeta.bcp47;
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onstart = () => {
      setIsListening(true);
      setInterimText('');
    };

    recognition.onresult = (event: SpeechRecognitionEventLike) => {
      if (!listenSessionRef.current.active) return;
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          listenSessionRef.current.finals = appendSpeechSegment(listenSessionRef.current.finals, piece);
        } else {
          interim += piece;
        }
      }
      const finals = listenSessionRef.current.finals;
      const display = normalizeSpeechSpaces(interim ? `${finals} ${interim}` : finals);
      setTranscript(display);
      setInterimText(interim);
    };

    recognition.onerror = (event: { error: string }) => {
      if (event.error === 'aborted') return;
      const fatalErrors = new Set(['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']);
      if (fatalErrors.has(event.error)) {
        listenSessionRef.current.active = false;
        setIsListening(false);
        setInterimText('');
        setErrorSource('stt');
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setErrorMsg(t('voice.error.micDenied'));
        } else if (event.error === 'language-not-supported') {
          setErrorMsg(t('voice.error.langUnsupported'));
        } else {
          setErrorMsg(t('voice.error.generic', { code: event.error }));
        }
        stopRecognitionInstance();
        return;
      }
      if (!listenSessionRef.current.active) return;
      if (event.error === 'no-speech' || event.error === 'network') {
        if (event.error === 'network') {
          setErrorSource('stt');
          setErrorMsg(t('voice.error.generic', { code: 'network' }));
        }
        endListenSegment();
        return;
      }
    };

    recognition.onend = () => {
      if (!listenSessionRef.current.active) {
        setIsListening(false);
        setInterimText('');
        return;
      }
      endListenSegment();
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      listenSessionRef.current.active = false;
      setIsListening(false);
      setErrorSource('stt');
      setErrorMsg(t('voice.error.startMic'));
    }
  }

  function stopListening(): string {
    listenSessionRef.current.active = false;
    const recognition = recognitionRef.current;
    if (recognition) {
      try {
        recognition.stop();
      } catch {
        stopRecognitionInstance();
      }
    } else {
      stopRecognitionInstance();
    }
    const base = listenSessionRef.current.finals || transcript;
    const flushed = normalizeSpeechSpaces(interimText ? `${base} ${interimText}`.trim() : base);
    listenSessionRef.current.finals = flushed;
    setTranscript(flushed);
    setInterimText('');
    setIsListening(false);
    return flushed;
  }

  async function handleSaveJobDraft() {
    if (!jobDraft) return;
    if (draftFormMissing.length > 0) {
      setErrorMsg(t('voice.validationMissing'));
      return;
    }
    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const appointmentAt = appointmentLocal
        ? fromDatetimeLocalValue(appointmentLocal)
        : editableExtracted.appointmentAt;
      const extractedPayload = {
        ...editableExtracted,
        appointmentAt,
        jobStatus: (appointmentAt ? 'Scheduled' : 'New') as JobStatus,
      };
      const res = await api.confirmVoice({
        intent: 'CREATE_JOB',
        transcript: jobDraft.sourceTranscript,
        idempotency_key: confirmKey || createIdempotencyKey('voice'),
        extracted: extractedPayload,
      });
      setAssistantBanner({ type: 'success', text: res.message });
      speakText(res.message);
      setHistory((prev) => [
        {
          id: createIdempotencyKey('turn'),
          transcript: jobDraft.sourceTranscript,
          intent: 'CREATE_JOB',
          reply: res.message,
          status: 'confirmed',
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev.slice(0, 9),
      ]);
      setParsed(null);
      setJobDraft(null);
      setTranscript('');
      await Promise.resolve(onDataChanged());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('voice.error.save'));
    } finally {
      setIsConfirming(false);
    }
  }

  async function handleConfirmAction() {
    if (!parsed || !parsed.requiresConfirmation) return;
    if (
      parsed.intent !== 'CREATE_CUSTOMER' &&
      parsed.intent !== 'CREATE_JOB' &&
      parsed.intent !== 'UPDATE_JOB_STATUS' &&
      parsed.intent !== 'UPDATE_JOB_APPOINTMENT' &&
      parsed.intent !== 'RECORD_PAYMENT'
    ) {
      return;
    }

    if (parsed.intent === 'CREATE_JOB') {
      if (!editableExtracted.customerName?.trim() || !editableExtracted.service?.trim()) {
        setErrorMsg(t('voice.validationMissing'));
        return;
      }
    }

    setIsConfirming(true);
    setErrorMsg(null);
    try {
      const appointmentAt =
        appointmentLocal ? fromDatetimeLocalValue(appointmentLocal) : editableExtracted.appointmentAt;
      const extractedPayload =
        parsed.intent === 'CREATE_JOB'
          ? {
              ...editableExtracted,
              appointmentAt,
              jobStatus: (appointmentAt ? 'Scheduled' : 'New') as JobStatus,
            }
          : editableExtracted;

      const res = await api.confirmVoice({
        intent: parsed.intent,
        transcript: parsed.transcript,
        idempotency_key: confirmKey,
        extracted: extractedPayload,
      });

      setAssistantBanner({ type: 'success', text: res.message });
      speakText(res.message);
      setHistory((prev) => [
        {
          id: createIdempotencyKey('turn'),
          transcript: parsed.transcript,
          intent: parsed.intent,
          reply: res.message,
          status: 'confirmed',
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev.slice(0, 9),
      ]);
      setParsed(null);
      setJobDraft(null);
      setTranscript('');
      await Promise.resolve(onDataChanged());
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('voice.error.save'));
    } finally {
      setIsConfirming(false);
    }
  }

  function handleCancelAction() {
    if (parsed) {
      setHistory((prev) => [
        {
          id: createIdempotencyKey('turn'),
          transcript: parsed.transcript,
          intent: parsed.intent,
          reply: 'Cancelled by user before saving.',
          status: 'cancelled',
          timestamp: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        },
        ...prev.slice(0, 9),
      ]);
    }
    setParsed(null);
    setJobDraft(null);
    setAssistantBanner({ type: 'info', text: t('voice.cancelledNotice') });
  }

  const micSize = embedded ? 'h-[8.25rem] w-[8.25rem]' : 'h-24 w-24';

  return (
    <div className="space-y-4">
      <div className="rs-card p-4 sm:p-5">

        {!speechSupported && (
          <div className="mb-5 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">{t('voice.browserUnsupported.title')}</p>
              <p className="text-xs text-amber-800 mt-0.5">{t('voice.browserUnsupported.body')}</p>
            </div>
          </div>
        )}

        {/* Prominent Mic Control */}
        <div className="flex flex-col items-center justify-center py-4">
          <div className="relative flex items-center justify-center">
            {isListening && (
              <>
                <span className="mic-pulse-ring absolute h-36 w-36 rounded-full bg-accent/35" />
                <span className="mic-pulse-ring absolute h-32 w-32 rounded-full bg-teal/20" />
              </>
            )}
            <button
              type="button"
              onClick={() => {
                if (isListening) stopListening();
                else startListening();
              }}
              disabled={!speechSupported}
              aria-label={isListening ? t('voice.micStop') : t('voice.micStart')}
              className={`relative z-10 flex ${micSize} items-center justify-center rounded-full shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                isListening
                  ? 'bg-accent text-white ring-4 ring-accent/30'
                  : 'bg-teal text-white hover:bg-teal-light ring-4 ring-teal/25'
              }`}
            >
              {isListening ? (
                <Square className="w-10 h-10 fill-current" />
              ) : speechSupported ? (
                <Mic className="w-11 h-11" />
              ) : (
                <MicOff className="w-9 h-9" />
              )}
            </button>
          </div>

          <div className="mt-4 flex flex-col items-center gap-2 w-full max-w-md">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span
                className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold ${
                  isListening
                    ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
                    : isProcessing
                    ? 'bg-sage/25 text-forest ring-1 ring-sage/50'
                    : 'bg-cream text-charcoal/70'
                }`}
              >
                {isListening && <span className="h-2 w-2 rounded-full bg-amber-600 animate-ping" />}
                {isListening
                  ? t('voice.listening')
                  : isProcessing
                  ? t('voice.processing')
                  : speechSupported
                  ? t('voice.tapToSpeak')
                  : t('voice.typeFallback')}
              </span>
              {isListening && (
                <button
                  type="button"
                  onClick={stopListening}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-4 py-1.5 text-sm font-bold text-amber-900 shadow-sm hover:bg-amber-50 cursor-pointer"
                  aria-label={t('voice.micStop')}
                >
                  <Square className="w-4 h-4 fill-current" />
                  {t('voice.micStop')}
                </button>
              )}
            </div>
            {isListening && (
              <p className="text-center text-xs text-charcoal/65 leading-relaxed px-2">{t('voice.listeningPauseHint')}</p>
            )}
          </div>

          {interimText && (
            <p className="mt-3 text-sm italic text-indigo-700 bg-indigo-50 px-4 py-1.5 rounded-xl">
              “{interimText}”
            </p>
          )}
        </div>

        {/* Editable Transcript + Text Fallback */}
        <div className="mt-4 space-y-2">
          <div className="flex items-center justify-between">
            <label htmlFor="voice-transcript" className="text-sm font-semibold text-charcoal/70 flex items-center gap-1.5">
              <Edit3 className="w-4 h-4" />
              {t('voice.transcriptLabel')}
            </label>
            {transcript && (
              <button
                type="button"
                onClick={() => {
                  setTranscript('');
                  setParsed(null);
                  setErrorMsg(null);
                }}
                className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {t('voice.clear')}
              </button>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <textarea
              id="voice-transcript"
              rows={2}
              value={transcript}
              onChange={(e) => {
                const next = e.target.value;
                setTranscript(next);
                if (listenSessionRef.current.active) {
                  listenSessionRef.current.finals = next;
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleInterpret();
                }
              }}
              placeholder={t('voice.placeholder')}
              className="rs-input rounded-2xl"
            />
            <button
              type="button"
              disabled={isProcessing || !transcript.trim()}
              onClick={() => void handleInterpret()}
              className="rs-btn-primary shrink-0 sm:w-auto w-full"
            >
              {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {t('voice.understand')}
            </button>
          </div>
        </div>

        {/* Error Alert */}
        {errorMsg && (
          <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700/80 mb-0.5">
                {errorSource === 'nlp' ? t('voice.nlpErrorTitle') : t('voice.sttErrorTitle')}
              </p>
              <p>{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Quick Demo Commands */}
        <div className="mt-5 pt-4 border-t border-slate-100">
          <p className="text-xs font-semibold text-charcoal/55 mb-2.5">{t('voice.examples')}</p>
          <div className="flex flex-wrap gap-2">
            {demoChips.map((chip) => (
              <button
                key={chip.labelKey}
                type="button"
                onClick={() => {
                  setJobDraft(null);
                  setTranscript(chip.text);
                  void handleInterpret(chip.text);
                }}
                className="rounded-xl border border-border-warm bg-ivory px-3 py-2 text-xs font-medium text-charcoal hover:border-teal hover:bg-teal/5 transition-colors cursor-pointer"
              >
                {t(chip.labelKey)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Assistant Response Banner */}
      {assistantBanner && (
        <div
          ref={queryResultRef}
          className={`flex items-start justify-between gap-3 rounded-2xl border p-4 shadow-sm scroll-mt-4 ${
            assistantBanner.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : assistantBanner.type === 'warn'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-indigo-200 bg-indigo-50 text-indigo-950'
          }`}
        >
          <div className="flex items-start gap-3">
            {assistantBanner.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            ) : assistantBanner.type === 'warn' ? (
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <Sparkles className="w-5 h-5 text-indigo-600 shrink-0 mt-0.5" />
            )}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide opacity-70 mb-0.5">
                {assistantBanner.type === 'warn' ? t('voice.clarificationTitle') : t('voice.reply')}
              </p>
              <p className="text-sm sm:text-base font-medium leading-relaxed">{assistantBanner.text}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => speakText(assistantBanner.text)}
            title={t('voice.speakResponse')}
            aria-label={t('voice.speakResponse')}
            className="rounded-xl p-2 hover:bg-black/5 shrink-0 cursor-pointer"
          >
            <Volume2 className="w-4 h-4" />
          </button>
        </div>
      )}

      {parsed?.intent === 'CREATE_JOB' && parsed.needsClarification && jobDraft && (
        <div className="rounded-2xl border border-teal/30 bg-teal/5 p-4 shadow-sm scroll-mt-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-bold text-charcoal">{t('voice.draftTitle')}</p>
              <p className="text-xs text-charcoal/65 mt-0.5">{t('voice.draftHint')}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                void handleInterpret('cancel');
              }}
              className="text-xs font-semibold text-accent hover:underline shrink-0 cursor-pointer"
            >
              {t('voice.draftCancel')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div>
              <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.customer')}</label>
              <input
                type="text"
                value={editableExtracted.customerName || ''}
                onChange={(e) => {
                  const customerName = e.target.value;
                  setEditableExtracted((prev) => ({ ...prev, customerName }));
                  setJobDraft((prev) =>
                    prev ? { ...prev, extracted: { ...prev.extracted, customerName } } : prev
                  );
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.service')}</label>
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
            </div>
            <div>
              <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.estimatedCost')}</label>
              <input
                type="number"
                min={0}
                value={editableExtracted.estimatedCost ?? 0}
                onChange={(e) => {
                  const estimatedCost = Number(e.target.value) || 0;
                  setEditableExtracted((prev) => ({ ...prev, estimatedCost }));
                  setJobDraft((prev) =>
                    prev ? { ...prev, extracted: { ...prev.extracted, estimatedCost } } : prev
                  );
                }}
                className="w-full rs-input"
              />
            </div>
            <div className="sm:col-span-2">
              <AppointmentPicker
                value={appointmentLocal}
                voiceHint={editableExtracted.appointmentDisplay ?? jobDraft.extracted.appointmentDisplay}
                onChange={(v) => {
                  setAppointmentLocal(v);
                  const appointmentAt = fromDatetimeLocalValue(v);
                  setEditableExtracted((prev) => ({
                    ...prev,
                    appointmentAt,
                    appointmentDisplay: undefined,
                  }));
                  setJobDraft((prev) =>
                    prev ? { ...prev, extracted: { ...prev.extracted, appointmentAt } } : prev
                  );
                }}
              />
            </div>
          </div>
          {draftFormMissing.length > 0 ? (
            <p className="text-xs text-amber-800">
              {t('voice.draftMissingLabel')}: {draftFormMissing.join(', ')}
            </p>
          ) : null}
          {draftFormMissing.length === 0 && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={isConfirming}
                onClick={() => void handleSaveJobDraft()}
                className="rs-btn-primary px-6 py-3"
              >
                {isConfirming ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {t('voice.draftSaveJob')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Confirmation Preview Card */}
      {parsed && parsed.requiresConfirmation && !parsed.needsClarification && (
        <div
          ref={confirmCardRef}
          className="rounded-3xl border-2 border-teal/35 bg-white p-5 sm:p-6 shadow-md scroll-mt-4"
        >
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="rounded-lg bg-teal px-2.5 py-1 text-xs font-bold text-white">
              {parsed.intent.replace(/_/g, ' ')}
            </span>
            <span className="text-xs font-semibold text-charcoal/75">{t('voice.reviewBeforeSave')}</span>
          </div>

          <p className="text-sm text-charcoal mb-3 bg-ivory rounded-xl px-3.5 py-2.5 border border-border-warm">
            {parsed.assistantReply}
          </p>

          <h4 className="text-[11px] font-bold uppercase tracking-wide text-charcoal/50 mb-1">{t('voice.originalTranscript')}</h4>
          <p className="text-xs text-charcoal/80 mb-3 rounded-lg bg-cream/80 px-3 py-2 border border-border-warm leading-relaxed">
            {parsed.transcript}
          </p>
          {parsed.normalizedTranscript && parsed.normalizedTranscript !== parsed.transcript && (
            <div className="mb-3">
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-charcoal/50 mb-1">
                {t('voice.nlpNormalized')}
              </h4>
              <p className="text-[11px] text-charcoal/60 italic leading-relaxed">→ {parsed.normalizedTranscript}</p>
            </div>
          )}
          <p className="text-[10px] text-charcoal/45 mb-3 leading-relaxed">{t('voice.nlpHint')}</p>

          {/* Editable Extracted Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
            {(parsed.intent === 'CREATE_JOB' ||
              parsed.intent === 'CREATE_CUSTOMER' ||
              parsed.intent === 'UPDATE_JOB_STATUS' ||
              parsed.intent === 'UPDATE_JOB_APPOINTMENT' ||
              parsed.intent === 'RECORD_PAYMENT') && (
              <div>
                <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.customer')}</label>
                <input
                  type="text"
                  value={editableExtracted.customerName || ''}
                  onChange={(e) => setEditableExtracted({ ...editableExtracted, customerName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                />
              </div>
            )}

            {parsed.intent === 'CREATE_JOB' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.service')}</label>
                  <input
                    type="text"
                    value={editableExtracted.service || ''}
                    onChange={(e) => setEditableExtracted({ ...editableExtracted, service: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.estimatedCost')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editableExtracted.estimatedCost ?? 0}
                    onChange={(e) =>
                      setEditableExtracted({ ...editableExtracted, estimatedCost: Number(e.target.value) || 0 })
                    }
                    className="w-full rs-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <AppointmentPicker
                    value={appointmentLocal}
                    voiceHint={editableExtracted.appointmentDisplay}
                    onChange={(v) => {
                      setAppointmentLocal(v);
                      setEditableExtracted((prev) => ({
                        ...prev,
                        appointmentAt: fromDatetimeLocalValue(v),
                      }));
                    }}
                  />
                </div>
              </>
            )}

            {parsed.intent === 'UPDATE_JOB_APPOINTMENT' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.confirmJob')}</label>
                  <input
                    type="text"
                    readOnly
                    value={editableExtracted.service || ''}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
                  />
                </div>
                <div className="sm:col-span-2">
                  <AppointmentPicker
                    value={appointmentLocal}
                    voiceHint={editableExtracted.appointmentDisplay}
                    onChange={(v) => {
                      setAppointmentLocal(v);
                      setEditableExtracted((prev) => ({
                        ...prev,
                        appointmentAt: fromDatetimeLocalValue(v),
                      }));
                    }}
                  />
                </div>
              </>
            )}

            {parsed.intent === 'UPDATE_JOB_STATUS' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.confirmJob')}</label>
                  <input
                    type="text"
                    readOnly
                    value={editableExtracted.service || ''}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.newStatus')}</label>
                  <select
                    value={editableExtracted.jobStatus || 'Completed'}
                    onChange={(e) =>
                      setEditableExtracted({ ...editableExtracted, jobStatus: e.target.value as JobStatus })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                  >
                    {JOB_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`status.${s}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            {parsed.intent === 'RECORD_PAYMENT' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.amountReceived')}</label>
                  <input
                    type="number"
                    min={1}
                    value={editableExtracted.paymentAmount ?? 0}
                    onChange={(e) =>
                      setEditableExtracted({ ...editableExtracted, paymentAmount: Number(e.target.value) || 0 })
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-emerald-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.paymentMethod')}</label>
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
                </div>
              </>
            )}

            {parsed.intent === 'CREATE_CUSTOMER' && (
              <div>
                <label className="block text-xs font-semibold text-charcoal/65 mb-1">{t('voice.phone')}</label>
                <input
                  type="text"
                  value={editableExtracted.phone || ''}
                  onChange={(e) => setEditableExtracted({ ...editableExtracted, phone: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isConfirming}
              onClick={() => void handleConfirmAction()}
              className="rs-btn-primary px-6 py-3"
            >
              {isConfirming ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              {t('voice.confirmSave')}
            </button>
            <button
              type="button"
              disabled={isConfirming}
              onClick={handleCancelAction}
              className="inline-flex items-center gap-2 rounded-2xl border border-[#e0d9cf] bg-white px-5 py-3 text-sm font-semibold text-charcoal hover:bg-cream cursor-pointer"
            >
              <X className="w-4 h-4" />
              {t('voice.cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Structured Query Result Details */}
      {parsed?.queryResult && !parsed.requiresConfirmation && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold uppercase tracking-wide text-charcoal/55">{t('voice.liveRecords')}</span>
          </div>
          {Array.isArray((parsed.queryResult.data as { pendingCustomers?: unknown[] })?.pendingCustomers) && (
            <div className="divide-y divide-slate-100">
              {(parsed.queryResult.data as { pendingCustomers: Array<{ id: number; name: string; phone: string; outstanding_balance: number }> }).pendingCustomers.map((c) => (
                <div key={c.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <p className="font-semibold text-slate-900">{c.name}</p>
                    <p className="text-xs text-charcoal/55">{c.phone || t('voice.noPhone')}</p>
                  </div>
                  <span className="font-bold text-accent">
                    {formatINR(c.outstanding_balance)} {t('voice.dueSuffix')}
                  </span>
                </div>
              ))}
            </div>
          )}
          {Array.isArray((parsed.queryResult.data as { jobs?: unknown[] })?.jobs) && (
            <div className="divide-y divide-slate-100">
              {(parsed.queryResult.data as { jobs: Array<{ id: number; customer_name: string; service_type: string; status: string; appointment_at: string | null }> }).jobs.map((j) => (
                <div key={j.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <p className="font-semibold text-slate-900">{j.customer_name} — {j.service_type}</p>
                    <p className="text-xs text-slate-500">{formatIndianDateTime(j.appointment_at)}</p>
                  </div>
                  <JobStatusBadge status={j.status as JobStatus} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Session Conversation Log */}
      {!embedded && history.length > 0 && (
        <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="text-sm font-bold text-charcoal mb-3">{t('voice.recentHistory')}</h3>
          <div className="space-y-3">
            {history.map((item) => (
              <div key={item.id} className="rounded-2xl bg-slate-50 p-3.5 border border-slate-100">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-indigo-700">{item.intent}</span>
                  <span className="text-xs text-slate-400">{item.timestamp}</span>
                </div>
                <p className="text-sm font-medium text-slate-900">“{item.transcript}”</p>
                <p className="text-xs text-slate-600 mt-1">→ {item.reply}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
