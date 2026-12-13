from pathlib import Path

path = Path(__file__).resolve().parents[1] / "frontend/src/components/VoiceAssistantView.tsx"
t = path.read_text(encoding="utf-8")

old_import = "import { appendSpeechSegment, normalizeSpeechSpaces } from '../utils/speechTranscript';"
new_import = """import { pickBestSttHypothesis, refineSttFinalSegment } from '../speech/speechSttRefine';
import { speechRecognitionLocale } from '../speech/speechRecognitionLang';
import { appendSpeechSegment, normalizeSpeechSpaces } from '../utils/speechTranscript';"""
if old_import not in t:
    raise SystemExit("import block missing")
t = t.replace(old_import, new_import)

old_iface = """interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}"""
new_iface = """interface SpeechRecognitionResultItem {
  isFinal: boolean;
  length: number;
  [index: number]: { transcript: string; confidence?: number };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultItem>;
}"""
t = t.replace(old_iface, new_iface)

old_lang = """const LANGUAGE_OPTIONS: Array<{ value: VoiceLanguage; bcp47: string }> = [
  { value: 'hinglish', bcp47: 'en-IN' },
  { value: 'hi-IN', bcp47: 'hi-IN' },
  { value: 'mr-IN', bcp47: 'mr-IN' },
  { value: 'en-IN', bcp47: 'en-IN' },
];

const DEMO_CHIP_KEYS"""
new_lang = """function collectFinalTranscriptCandidates(result: SpeechRecognitionResultItem): string[] {
  const out: string[] = [];
  const limit = Math.min(result.length || 1, 5);
  for (let j = 0; j < limit; j++) {
    const piece = result[j]?.transcript?.trim();
    if (piece) out.push(piece);
  }
  return out;
}

const DEMO_CHIP_KEYS"""
t = t.replace(old_lang, new_lang)

t = t.replace(
    """    const langMeta = LANGUAGE_OPTIONS.find((l) => l.value === langRef.current) || LANGUAGE_OPTIONS[0];
    recognition.lang = langMeta.bcp47;
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onstart""",
    """    recognition.lang = speechRecognitionLocale(langRef.current);
    recognition.continuous = false;
    recognition.interimResults = true;
    const recAny = recognition as SpeechRecognitionLike & { maxAlternatives?: number };
    if (typeof recAny.maxAlternatives === 'number' || 'maxAlternatives' in recAny) {
      recAny.maxAlternatives = 5;
    }

    recognition.onstart""",
)

t = t.replace(
    """      for (let i = event.resultIndex; i < event.results.length; i++) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalBufferRef.current = appendSpeechSegment(finalBufferRef.current, piece);
          addedFinal = true;
        } else {
          interim += piece;
        }
      }""",
    """      for (let i = event.resultIndex; i < event.results.length; i++) {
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
      }""",
)

t = t.replace(
    "{(interimText || (listening && transcript)) && (",
    "{(listening && (transcript || interimText)) && (",
)
t = t.replace("“{interimText || transcript}”", "“{transcript || interimText}”")

ta_old = """            className="rs-input rounded-2xl"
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

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">"""
ta_new = """            className="rs-input rounded-2xl"
          />
          <p className="text-[11px] text-charcoal/55 sm:col-span-2 -mt-1 px-1">{t('voice.nlpHint')}</p>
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

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">"""
if ta_old not in t:
    raise SystemExit("textarea block missing")
t = t.replace(ta_old, ta_new, 1)

out = Path(__file__).resolve().parent / "_VoiceAssistantView.patched.tsx"
out.write_text(t, encoding="utf-8")
print("patched ->", out)