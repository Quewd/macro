import { fireAndForget } from '@core/util/fireAndForget';
import { createSignal, onCleanup } from 'solid-js';
import { followWords, wordsOf } from '../core/voice';

/**
 * `words` follows what is said; `level` only knows that someone is speaking,
 * for apps that can't recognise words (the desktop app is one).
 */
export type VoiceStatus = 'off' | 'words' | 'level' | 'denied' | 'failed';

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult:
    | ((event: {
        results: ArrayLike<ArrayLike<{ transcript: string }>>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}
type RecognitionWindow = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

/** Loudness above this is a voice; a quiet room stays well below. */
const SPEAKING = 0.025;
/** A pause this long stops the scroll. */
const QUIET_MS = 900;
const LEVEL_MS = 100;

export function createVoiceSync(on: {
  /** Words were recognised. */
  heard: (words: string[]) => void;
  /** Without recognition: a voice started or stopped. */
  speaking: (now: boolean) => void;
}) {
  const [status, setStatus] = createSignal<VoiceStatus>('off');
  let stopCurrent = () => {};
  // Tells a late answer from a session that was already stopped.
  let session = 0;

  const listenToLevel = async (mine: number) => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (mine === session) setStatus('denied');
      return;
    }
    const release = () => {
      for (const track of stream.getTracks()) track.stop();
    };
    if (mine !== session) return release();
    const context = new AudioContext();
    // One made after a wait may start asleep.
    fireAndForget(context.resume(), 'teleprompter-voice');
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let speaking = false;
    let lastHeard = 0;
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const loudness = Math.sqrt(
        samples.reduce((sum, value) => sum + value * value, 0) / samples.length
      );
      if (loudness > SPEAKING) lastHeard = Date.now();
      const now = Date.now() - lastHeard < QUIET_MS;
      if (now === speaking) return;
      speaking = now;
      on.speaking(now);
    }, LEVEL_MS);
    stopCurrent = () => {
      clearInterval(timer);
      release();
      fireAndForget(context.close(), 'teleprompter-voice');
    };
    setStatus('level');
  };

  const listenToWords = (make: new () => Recognition, mine: number): void => {
    const recognition = new make();
    let fallBack = false;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language;
    recognition.onresult = (event) => {
      const latest = event.results[event.results.length - 1]?.[0]?.transcript;
      if (latest) on.heard(wordsOf(latest));
    };
    recognition.onerror = ({ error }) => {
      if (mine !== session) return;
      if (error === 'not-allowed') setStatus('denied');
      // No recognition service here: listen for the voice instead.
      else if (error !== 'no-speech' && error !== 'aborted') fallBack = true;
    };
    // The browser ends a session by itself now and then.
    recognition.onend = () => {
      if (mine !== session || status() === 'denied') return;
      if (fallBack)
        return fireAndForget(listenToLevel(mine), 'teleprompter-voice');
      recognition.start();
    };
    stopCurrent = () => recognition.abort();
    try {
      recognition.start();
      setStatus('words');
    } catch {
      fireAndForget(listenToLevel(mine), 'teleprompter-voice');
    }
  };

  const stop = () => {
    session++;
    stopCurrent();
    stopCurrent = () => {};
    setStatus('off');
  };

  const start = () => {
    stop();
    const mine = session;
    const { SpeechRecognition, webkitSpeechRecognition } =
      window as unknown as RecognitionWindow;
    const make = SpeechRecognition ?? webkitSpeechRecognition;
    if (make) return listenToWords(make, mine);
    setStatus('level');
    fireAndForget(listenToLevel(mine), 'teleprompter-voice');
  };

  onCleanup(stop);
  return { status, start, stop, follow: followWords };
}
