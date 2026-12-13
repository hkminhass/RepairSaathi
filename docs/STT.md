# Speech-to-text (STT) in Repair Saathi

## Pipeline stages (keep separate)

1. **Browser mic + Web Speech API** — audio → text (`VoiceAssistantView`).
2. **STT refinement** — `refineSttFinalSegment` (lexicon, spoken-digit runs, hypothesis pick). Does **not** fill job fields.
3. **User edit** — textarea; user can fix recognition before send.
4. **Backend interpret** — `normalizeMultilingualText` / `applyCorrections` / field extraction (`voiceNlp.ts`).

The API stores the **user transcript** you send; NLP normalization is for understanding, not for rewriting what the user approved in the text box.

## Provider

- **Current:** Chromium Web Speech (`en-IN` for Hinglish, `hi-IN` for Hindi). See `frontend/src/speech/sttProvider.ts`.
- **Not used:** Server-side Google/Azure/Whisper (would need keys, upload latency, privacy review).
- **When to reconsider cloud STT:** sustained poor recognition in Hindi/Hinglish on real devices, or offline requirements.

## Tuning

- End-of-speech silence: `frontend/src/voiceTurnDetection.ts`
- Merging finals across `continuous: false` restarts: `appendSpeechSegment`
- Repair vocabulary (STT-only): `frontend/src/speech/speechSttLexicon.ts`

## Tests

`backend/tests/speechStt.test.ts` (pure STT helpers, no browser).