import { createSignal, onCleanup } from 'solid-js';

/** The browser's free, on-device speech recognizer (Chrome, Edge, Safari). */
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionEvent = {
  resultIndex: number;
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
};
type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function isVoiceModeSupported(): boolean {
  return !!recognitionConstructor();
}

/** How long a pause after speech ends the turn and sends it. */
export const VOICE_MODE_SILENCE_MS = 1400;

/**
 * Voice mode for an empty composer, as in ChatGPT, Codex and Claude: talk,
 * see the words land in the box, and a pause sends them. Uses the browser's
 * Web Speech API, so it costs nothing and needs no key. Replies are read in
 * the transcript; spoken replies need a speech service (see the report).
 */
export function createVoiceMode(options: {
  /** Live words, shown in the composer while listening. */
  onTranscript: (text: string) => void;
  /** The finished turn. */
  onSend: (text: string) => void;
  onError?: (message: string) => void;
  createRecognition?: () => Recognition | undefined;
}) {
  const [listening, setListening] = createSignal(false);
  let recognition: Recognition | undefined;
  let finalText = '';
  let interimText = '';
  let silence: ReturnType<typeof setTimeout> | undefined;
  let sendOnEnd = true;

  const text = () => `${finalText}${interimText}`.trim();

  const clearSilence = () => {
    if (silence) clearTimeout(silence);
    silence = undefined;
  };

  const finish = () => {
    clearSilence();
    const spoken = text();
    const shouldSend = sendOnEnd;
    recognition = undefined;
    finalText = '';
    interimText = '';
    setListening(false);
    if (shouldSend && spoken) options.onSend(spoken);
  };

  const start = () => {
    if (listening()) return;
    const make =
      options.createRecognition ??
      (() => {
        const Ctor = recognitionConstructor();
        return Ctor ? new Ctor() : undefined;
      });
    const next = make();
    if (!next) {
      options.onError?.('Voice isn’t available in this browser.');
      return;
    }
    recognition = next;
    finalText = '';
    interimText = '';
    sendOnEnd = true;
    next.lang = navigator.language || 'en-US';
    next.continuous = true;
    next.interimResults = true;
    next.onresult = (event) => {
      interimText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const words = result[0]?.transcript ?? '';
        if (result.isFinal) finalText += words;
        else interimText += words;
      }
      options.onTranscript(text());
      clearSilence();
      if (text()) silence = setTimeout(stop, VOICE_MODE_SILENCE_MS);
    };
    next.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      sendOnEnd = false;
      options.onError?.(
        event.error === 'not-allowed'
          ? 'Allow the microphone to talk to iQ'
          : 'Voice stopped. Try again.'
      );
    };
    next.onend = finish;
    setListening(true);
    try {
      next.start();
    } catch {
      sendOnEnd = false;
      finish();
    }
  };

  /** Ends the turn and sends what was heard. */
  function stop() {
    clearSilence();
    recognition?.stop();
  }

  /** Ends without sending. */
  const cancel = () => {
    sendOnEnd = false;
    clearSilence();
    recognition?.abort();
  };

  onCleanup(cancel);

  return {
    listening,
    start,
    stop,
    cancel,
    toggle: () => (listening() ? stop() : start()),
  };
}

export type VoiceMode = ReturnType<typeof createVoiceMode>;
