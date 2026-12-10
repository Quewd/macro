import { createRoot } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createVoiceMode, VOICE_MODE_SILENCE_MS } from './voice-mode';

class FakeRecognition {
  lang = '';
  continuous = false;
  interimResults = false;
  onresult: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  started = false;
  start() {
    this.started = true;
  }
  stop() {
    this.onend?.();
  }
  abort() {
    this.onend?.();
  }
  say(words: string, isFinal: boolean) {
    const result = Object.assign([{ transcript: words }], { isFinal });
    this.onresult?.({ resultIndex: 0, results: [result] });
  }
}

function setup() {
  const recognition = new FakeRecognition();
  const onTranscript = vi.fn();
  const onSend = vi.fn();
  const onError = vi.fn();
  let dispose = () => {};
  const voice = createRoot((d) => {
    dispose = d;
    return createVoiceMode({
      onTranscript,
      onSend,
      onError,
      // biome-ignore lint/suspicious/noExplicitAny: test double
      createRecognition: () => recognition as any,
    });
  });
  return { voice, recognition, onTranscript, onSend, onError, dispose };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('voice mode', () => {
  it('shows words live and sends the turn after a pause', () => {
    const { voice, recognition, onTranscript, onSend } = setup();
    voice.start();
    expect(voice.listening()).toBe(true);
    expect(recognition.started).toBe(true);
    recognition.say('make a promo', false);
    expect(onTranscript).toHaveBeenLastCalledWith('make a promo');
    recognition.say('make a promo for Studio', true);
    expect(onSend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(VOICE_MODE_SILENCE_MS);
    expect(onSend).toHaveBeenCalledWith('make a promo for Studio');
    expect(voice.listening()).toBe(false);
  });

  it('sends what was heard when tapped again', () => {
    const { voice, recognition, onSend } = setup();
    voice.toggle();
    recognition.say('hello Q', false);
    voice.toggle();
    expect(onSend).toHaveBeenCalledWith('hello Q');
  });

  it('cancels without sending, and sends nothing for silence', () => {
    const { voice, recognition, onSend } = setup();
    voice.start();
    recognition.say('never mind', false);
    voice.cancel();
    voice.start();
    voice.stop();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('reports a blocked microphone and does not send', () => {
    const { voice, recognition, onSend, onError } = setup();
    voice.start();
    recognition.say('hi', false);
    recognition.onerror?.({ error: 'not-allowed' });
    voice.stop();
    expect(onError).toHaveBeenCalledWith('Allow the microphone to talk to Q.');
    expect(onSend).not.toHaveBeenCalled();
  });
});
