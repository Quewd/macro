import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  getIqCharacter: vi.fn(),
  setIqCharacter: vi.fn(),
}));
vi.mock('@service-agent-harness/client', () => ({
  agentHarnessServiceClient: harness,
}));

import { DEFAULT_MASCOT, type Mascot } from './mascot';
import {
  createMascotChoice,
  type MascotServer,
  mascotKey,
  resetMascotSync,
} from './mascot-store';

/** A server that keeps nothing and is never reached. */
const offline: MascotServer = {
  read: async () => undefined,
  save: async () => {},
};

afterEach(() => {
  localStorage.clear();
  resetMascotSync();
});

it('saves each person’s iQ apart and reads it back', () => {
  createRoot((dispose) => {
    const [user, setUser] = createSignal<string | undefined>('ana');
    const choice = createMascotChoice(user, offline);
    expect(choice.mascot()).toEqual(DEFAULT_MASCOT);
    choice.update({ character: 'P', gear: ['cap'] });
    expect(JSON.parse(localStorage.getItem(mascotKey('ana'))!)).toMatchObject({
      character: 'P',
      gear: ['cap'],
    });
    setUser('ben');
    expect(choice.mascot()).toEqual(DEFAULT_MASCOT);
    choice.update({ animal: 'fox' });
    setUser('ana');
    expect(choice.mascot()).toMatchObject({ character: 'P', animal: 'none' });
    dispose();
  });
});

it('ignores a broken saved value', () => {
  localStorage.setItem(mascotKey('cy'), '{not json');
  createRoot((dispose) => {
    expect(createMascotChoice(() => 'cy', offline).mascot()).toEqual(
      DEFAULT_MASCOT
    );
    dispose();
  });
});

it('redraws every iQ on screen when one of them saves', () => {
  const { a, b, dispose } = createRoot((dispose) => ({
    dispose,
    a: createMascotChoice(() => 'dee', offline),
    b: createMascotChoice(() => 'dee', offline),
  }));
  a.update({ character: 'K' });
  expect(b.mascot().character).toBe('K');
  dispose();
});

describe('iQ across devices', () => {
  function serverWith(saved: Mascot | null) {
    let stored: unknown = saved;
    return {
      read: vi.fn(async () => stored),
      save: vi.fn(async (mascot: Mascot) => {
        stored = mascot;
      }),
    };
  }

  const robot: Mascot = {
    character: 'C',
    form: 'full',
    face: 3,
    gear: ['cap'],
    animal: 'none',
  };

  async function choose(userId: string, server: MascotServer) {
    const { choice, dispose } = createRoot((dispose) => ({
      dispose,
      choice: createMascotChoice(() => userId, server),
    }));
    await vi.waitFor(() => expect(server.read).toHaveBeenCalled());
    await Promise.resolve();
    return { choice, dispose };
  }

  it('shows the iQ picked on another device', async () => {
    const server = serverWith(robot);
    const { choice, dispose } = await choose('eve', server);
    await vi.waitFor(() => expect(choice.mascot()).toEqual(robot));
    dispose();
  });

  it('saves a pick for every device, and a second device shows it', async () => {
    const server = serverWith(null);
    const laptop = await choose('fay', server);
    laptop.choice.update({ character: 'K', form: 'tuck' });
    expect(server.save).toHaveBeenCalledWith(
      expect.objectContaining({ character: 'K', form: 'tuck' })
    );
    laptop.dispose();

    // A second device: its own storage, the same server.
    localStorage.clear();
    resetMascotSync();
    const phone = await choose('fay', server);
    await vi.waitFor(() =>
      expect(phone.choice.mascot()).toMatchObject({
        character: 'K',
        form: 'tuck',
      })
    );
    phone.dispose();
  });

  it('keeps a pick this browser made before the server kept one', async () => {
    localStorage.setItem(mascotKey('gus'), JSON.stringify(robot));
    const server = serverWith(null);
    const { choice, dispose } = await choose('gus', server);
    await vi.waitFor(() => expect(server.save).toHaveBeenCalledWith(robot));
    expect(choice.mascot()).toEqual(robot);
    dispose();
  });

  it('keeps this device’s pick when the server can’t be reached', async () => {
    localStorage.setItem(mascotKey('hal'), JSON.stringify(robot));
    const server = {
      read: vi.fn(async () => {
        throw new Error('offline');
      }),
      save: vi.fn(async () => {}),
    };
    const { choice, dispose } = await choose('hal', server);
    expect(choice.mascot()).toEqual(robot);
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
      choice: createMascotChoice(() => 'ivy', server),
    }));
    await vi.waitFor(() => expect(server.read).toHaveBeenCalled());
    choice.update({ character: 'K' });
    answer(robot);
    await Promise.resolve();
    await Promise.resolve();
    expect(choice.mascot().character).toBe('K');
    dispose();
  });
});
