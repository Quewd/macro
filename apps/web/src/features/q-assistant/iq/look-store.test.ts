import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  getIqCharacter: vi.fn(),
  setIqCharacter: vi.fn(),
}));
vi.mock('@service-agent-harness/client', () => ({
  agentHarnessServiceClient: harness,
}));

import { DEFAULT_IQ_LOOK, type IQLook } from './look';
import {
  createIQLookChoice,
  type IQLookServer,
  iqLookKey,
  resetIQLookSync,
} from './look-store';

/** A server that keeps nothing and is never reached. */
const offline: IQLookServer = {
  read: async () => undefined,
  save: async () => {},
};

const comic: IQLook = { character: 'floater', style: 'floater-comic' };
const sand: IQLook = { character: 'orb', style: 'sand' };

afterEach(() => {
  localStorage.clear();
  resetIQLookSync();
});

it('saves each person’s iQ apart and reads it back', () => {
  createRoot((dispose) => {
    const [user, setUser] = createSignal<string | undefined>('ana');
    const choice = createIQLookChoice(user, offline);
    expect(choice.look()).toEqual(DEFAULT_IQ_LOOK);
    choice.update(comic);
    expect(JSON.parse(localStorage.getItem(iqLookKey('ana'))!)).toEqual(comic);
    setUser('ben');
    expect(choice.look()).toEqual(DEFAULT_IQ_LOOK);
    choice.update(sand);
    setUser('ana');
    expect(choice.look()).toEqual(comic);
    dispose();
  });
});

it('ignores a broken saved value', () => {
  localStorage.setItem(iqLookKey('cy'), '{not json');
  createRoot((dispose) => {
    expect(createIQLookChoice(() => 'cy', offline).look()).toEqual(
      DEFAULT_IQ_LOOK
    );
    dispose();
  });
});

it('redraws every iQ on screen when one of them saves', () => {
  const { a, b, dispose } = createRoot((dispose) => ({
    dispose,
    a: createIQLookChoice(() => 'dee', offline),
    b: createIQLookChoice(() => 'dee', offline),
  }));
  a.update(comic);
  expect(b.look()).toEqual(comic);
  dispose();
});

describe('iQ across devices', () => {
  function serverWith(saved: unknown) {
    let stored: unknown = saved;
    return {
      read: vi.fn(async () => stored),
      save: vi.fn(async (look: IQLook) => {
        stored = look;
      }),
    };
  }

  async function choose(userId: string, server: IQLookServer) {
    const { choice, dispose } = createRoot((dispose) => ({
      dispose,
      choice: createIQLookChoice(() => userId, server),
    }));
    await vi.waitFor(() => expect(server.read).toHaveBeenCalled());
    await Promise.resolve();
    return { choice, dispose };
  }

  it('shows the iQ picked on another device', async () => {
    const server = serverWith(comic);
    const { choice, dispose } = await choose('eve', server);
    await vi.waitFor(() => expect(choice.look()).toEqual(comic));
    dispose();
  });

  it('reads an old saved mascot as the default look', async () => {
    const server = serverWith({
      character: 'C',
      form: 'full',
      face: 3,
      gear: ['cap'],
      animal: 'none',
    });
    const { choice, dispose } = await choose('old', server);
    await vi.waitFor(() => expect(choice.look()).toEqual(DEFAULT_IQ_LOOK));
    dispose();
  });

  it('saves a pick for every device, and a second device shows it', async () => {
    const server = serverWith(null);
    const laptop = await choose('fay', server);
    laptop.choice.update(sand);
    expect(server.save).toHaveBeenCalledWith(sand);
    laptop.dispose();

    // A second device: its own storage, the same server.
    localStorage.clear();
    resetIQLookSync();
    const phone = await choose('fay', server);
    await vi.waitFor(() => expect(phone.choice.look()).toEqual(sand));
    phone.dispose();
  });

  it('keeps a pick this browser made before the server kept one', async () => {
    localStorage.setItem(iqLookKey('gus'), JSON.stringify(comic));
    const server = serverWith(null);
    const { choice, dispose } = await choose('gus', server);
    await vi.waitFor(() => expect(server.save).toHaveBeenCalledWith(comic));
    expect(choice.look()).toEqual(comic);
    dispose();
  });

  it('keeps this device’s pick over an old mascot on the server', async () => {
    localStorage.setItem(iqLookKey('hal'), JSON.stringify(sand));
    const server = serverWith({ character: 'C', form: 'full' });
    const { choice, dispose } = await choose('hal', server);
    await vi.waitFor(() => expect(server.save).toHaveBeenCalledWith(sand));
    expect(choice.look()).toEqual(sand);
    dispose();
  });

  it('keeps this device’s pick when the server can’t be reached', async () => {
    localStorage.setItem(iqLookKey('hal'), JSON.stringify(comic));
    const server = {
      read: vi.fn(async () => {
        throw new Error('offline');
      }),
      save: vi.fn(async () => {}),
    };
    const { choice, dispose } = await choose('hal', server);
    expect(choice.look()).toEqual(comic);
    expect(server.save).not.toHaveBeenCalled();
    dispose();
  });

  it('keeps a pick made while the server was still answering', async () => {
    let answer: (saved: unknown) => void = () => {};
    const server = {
      read: vi.fn(() => new Promise<unknown>((resolve) => (answer = resolve))),
      save: vi.fn(async () => {}),
    };
    const { choice, dispose } = createRoot((dispose) => ({
      dispose,
      choice: createIQLookChoice(() => 'ivy', server),
    }));
    await vi.waitFor(() => expect(server.read).toHaveBeenCalled());
    choice.update(comic);
    answer(sand);
    await Promise.resolve();
    await Promise.resolve();
    expect(choice.look()).toEqual(comic);
    dispose();
  });
});
