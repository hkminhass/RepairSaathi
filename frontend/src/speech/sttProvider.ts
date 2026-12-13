/**
 * Repair Saathi uses the browser Web Speech API (Chrome/Edge: speech recognition
 * backed by Google). Audio stays on-device to the browser vendor; we send only
 * the text transcript to our backend for NLP — not raw audio.
 *
 * Provider trade-offs (Dec 2025):
 * - Web Speech: zero marginal cost, low latency, no server keys; Hindi/Hinglish quality
 *   depends on `lang` (we use en-IN for Hinglish code-switching, hi-IN for Hindi).
 * - Cloud STT (Google v2, Azure, Whisper): better on noisy audio and code-switch,
 *   but needs API keys, billing, upload latency, and privacy review.
 *
 * We stay on Web Speech until a cloud path is product-approved; improvements focus on
 * locale choice, pause handling, merging finals across restarts, and STT-only lexicon.
 */
export const STT_ENGINE = 'browser-web-speech' as const;