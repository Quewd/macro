import { makeEventListener } from '@solid-primitives/event-listener';
import { type Accessor, createEffect, createSignal, onCleanup } from 'solid-js';
import type { Action } from '../core/controls';
import {
  CHANNEL,
  parseSyncMessage,
  type ScreenState,
  type SyncMessage,
} from '../core/sync';

/** The teleprompter page's end of the line to its prompter window. */
export function createScreenLink(options: {
  state: Accessor<ScreenState>;
  onAction: (action: Action) => void;
  /** Someone pressed Escape on the window. */
  onExit: () => void;
  /** Runs before the last state is sent. */
  onLeave: () => void;
}) {
  const channel = new BroadcastChannel(CHANNEL);
  const send = (message: SyncMessage) => channel.postMessage(message);
  const [open, setOpen] = createSignal(false);

  channel.onmessage = (event) => {
    const message = parseSyncMessage(event.data);
    if (message?.type === 'opened') {
      setOpen(true);
      send({ type: 'state', state: options.state() });
    } else if (message?.type === 'closed') setOpen(false);
    else if (message?.type === 'action') options.onAction(message.action);
    else if (message?.type === 'exit') options.onExit();
  };
  send({ type: 'ask' });

  createEffect(() => {
    const state = options.state();
    if (open()) send({ type: 'state', state });
  });
  // Nothing can stop the window's text once this page is gone, whether it is
  // closed, reloaded or navigated away from.
  const leave = () => {
    options.onLeave();
    if (open()) send({ type: 'state', state: options.state() });
  };
  makeEventListener(window, 'pagehide', leave);
  onCleanup(() => {
    leave();
    channel.close();
  });

  return {
    open,
    close: () => send({ type: 'close' }),
    /** The window went away without saying so itself. */
    closed: () => setOpen(false),
  };
}
