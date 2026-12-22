import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({
  invoke: vi.fn(),
  mobilePlatform: vi.fn(),
}));

vi.mock('@core/component/Toast/Toast', () => ({
  toast: { custom: vi.fn() },
}));
const touch = vi.hoisted(() => ({ value: false }));
vi.mock('@core/mobile/isTouchDevice', () => ({
  isTouchDevice: () => touch.value,
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke }));
vi.mock('./platform', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./platform')>()),
  getNativeMobilePlatform: native.mobilePlatform,
}));

import { createRoot, createSignal } from 'solid-js';
import {
  createAutomaticReloadHold,
  freshLoadedThisBuild,
  hasAutomaticReloadHolds,
  holdAutomaticReload,
  noteFreshLoad,
  onAutomaticReloadHoldsReleased,
  pendingWebUpdate,
  promptReloadForFailedLoad,
  type ReloadOnce,
  type ReloadPage,
  recoverFromFailedLoad,
  reloadedForFailedLoad,
  reloadForNewerBuild,
  reloadForSupersededCache,
  reloadingAfterFailedLoad,
  resetReloadForNewerBuildForTests,
  syncNativeReloadHold,
  updateNotice,
} from './reloadForNewerBuild';

function fakePage(state: {
  hidden: boolean;
  offline: boolean;
  editingText?: boolean;
  /** The build the server serves when it is not the page's own. */
  newer?: string;
  /** How many broken files the next repair replaces. */
  repairs?: number;
  /** WebKit: a plain reload never replaces a kept cut-off file. */
  webkit?: boolean;
}) {
  const listeners: Array<() => void> = [];
  const prompts: Array<() => void> = [];
  const events: string[] = [];
  const page: ReloadPage & {
    reload: ReturnType<typeof vi.fn>;
    repairFiles: ReturnType<typeof vi.fn>;
  } = {
    isHidden: () => state.hidden,
    isOffline: () => state.offline,
    isEditingText: () => state.editingText ?? false,
    reload: vi.fn((reason: string) => {
      events.push(`reload:${reason}`);
    }),
    onHiddenOrOnline: (callback) => listeners.push(callback),
    promptReload: (reload) => prompts.push(reload),
    newerBuild: async () => state.newer,
    repairFiles: vi.fn(async () => {
      events.push('repair');
      return state.repairs ?? 0;
    }),
    keepsBrokenFiles: () => state.webkit ?? false,
  };
  const notify = () => {
    for (const listener of listeners) listener();
  };
  return {
    page,
    prompts,
    events,
    state,
    hide() {
      state.hidden = true;
      notify();
    },
    show() {
      state.hidden = false;
    },
    goOnline() {
      state.offline = false;
      notify();
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('holdAutomaticReload', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetReloadForNewerBuildForTests();
  });

  it('tells the mobile updater until the last hold is released', async () => {
    native.mobilePlatform.mockReturnValue('ios');
    native.invoke.mockResolvedValue(undefined);

    const first = holdAutomaticReload();
    const second = holdAutomaticReload();
    first();
    await vi.waitFor(() => expect(native.invoke).toHaveBeenCalledOnce());
    await settled();
    expect(native.invoke).toHaveBeenCalledOnce();

    second();
    await vi.waitFor(() => expect(native.invoke).toHaveBeenCalledTimes(2));
    expect(native.invoke.mock.calls).toEqual([
      ['set_bundle_reload_hold', { held: true }],
      ['set_bundle_reload_hold', { held: false }],
    ]);
  });

  it('sends one write at a time and finishes on the latest state', async () => {
    native.mobilePlatform.mockReturnValue('ios');
    let finishWrite = () => {};
    native.invoke.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishWrite = resolve;
        })
    );
    native.invoke.mockResolvedValue(undefined);

    const release = holdAutomaticReload();
    release();
    await settled();
    expect(native.invoke).toHaveBeenCalledOnce();

    finishWrite();
    await vi.waitFor(() => expect(native.invoke).toHaveBeenCalledTimes(2));
    expect(native.invoke.mock.calls).toEqual([
      ['set_bundle_reload_hold', { held: true }],
      ['set_bundle_reload_hold', { held: false }],
    ]);
  });

  it('can write again after a failed write', async () => {
    native.mobilePlatform.mockReturnValue('ios');
    native.invoke.mockRejectedValueOnce(new Error('bridge unavailable'));
    native.invoke.mockResolvedValue(undefined);

    await expect(syncNativeReloadHold()).rejects.toThrow('bridge unavailable');
    await expect(syncNativeReloadHold()).resolves.toBeUndefined();

    expect(native.invoke).toHaveBeenCalledTimes(2);
  });

  it('clears a hold left behind when a new document has none', async () => {
    native.mobilePlatform.mockReturnValue('android');
    native.invoke.mockResolvedValue(undefined);

    await syncNativeReloadHold();

    expect(native.invoke.mock.calls).toEqual([
      ['set_bundle_reload_hold', { held: false }],
    ]);
  });

  it('keeps a hold taken before the document finished mounting', async () => {
    native.mobilePlatform.mockReturnValue('ios');
    native.invoke.mockResolvedValue(undefined);
    holdAutomaticReload();
    await settled();
    native.invoke.mockClear();

    await syncNativeReloadHold();

    expect(native.invoke.mock.calls).toEqual([
      ['set_bundle_reload_hold', { held: true }],
    ]);
  });

  it('stays off the native bridge outside the mobile apps', async () => {
    native.mobilePlatform.mockReturnValue(undefined);

    holdAutomaticReload()();
    await syncNativeReloadHold();

    expect(native.invoke).not.toHaveBeenCalled();
    expect(hasAutomaticReloadHolds()).toBe(false);
  });
});

describe('reloadForNewerBuild', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
  });

  it('reloads a hidden tab right away and still offers the reload', () => {
    const { page, prompts } = fakePage({ hidden: true, offline: false });

    reloadForNewerBuild(page);

    expect(page.reload).toHaveBeenCalledOnce();
    expect(prompts).toHaveLength(1);
  });

  it('prompts on the visible tab and reloads when the user switches away', () => {
    const { page, prompts, hide } = fakePage({ hidden: false, offline: false });

    reloadForNewerBuild(page);

    expect(page.reload).not.toHaveBeenCalled();
    expect(prompts).toHaveLength(1);
    hide();
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it('reloads from the prompt without waiting to be hidden', () => {
    const { page, prompts } = fakePage({ hidden: false, offline: false });

    reloadForNewerBuild(page);
    prompts[0]?.();

    expect(page.reload).toHaveBeenCalledOnce();
  });

  it('waits until the device is online again, and only while hidden', () => {
    const hidden = fakePage({ hidden: true, offline: true });
    reloadForNewerBuild(hidden.page);
    expect(hidden.page.reload).not.toHaveBeenCalled();
    hidden.goOnline();
    expect(hidden.page.reload).toHaveBeenCalledOnce();

    resetReloadForNewerBuildForTests();
    const woken = fakePage({ hidden: true, offline: true });
    reloadForNewerBuild(woken.page);
    // The device wakes up with the tab in front: the user may be typing.
    woken.show();
    woken.goOnline();
    expect(woken.page.reload).not.toHaveBeenCalled();
    woken.hide();
    expect(woken.page.reload).toHaveBeenCalledOnce();
  });

  it('never reloads by itself during held work or while text is written', () => {
    const release = holdAutomaticReload();
    const { page, prompts, state, hide, show } = fakePage({
      hidden: true,
      offline: false,
      editingText: true,
    });

    reloadForNewerBuild(page);
    expect(page.reload).not.toHaveBeenCalled();

    release();
    show();
    hide();
    expect(page.reload).not.toHaveBeenCalled();

    state.editingText = false;
    show();
    hide();
    expect(page.reload).toHaveBeenCalledOnce();
    // The prompt still reloads whenever the user asks.
    prompts[0]?.();
    expect(page.reload).toHaveBeenCalledTimes(2);
  });

  it('schedules one reload however many times the cache asks', () => {
    const first = fakePage({ hidden: false, offline: false });
    const second = fakePage({ hidden: true, offline: false });

    reloadForNewerBuild(first.page);
    reloadForNewerBuild(second.page);

    expect(first.prompts).toHaveLength(1);
    expect(second.prompts).toHaveLength(0);
    expect(second.page.reload).not.toHaveBeenCalled();
  });
});

describe('reloadForSupersededCache', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
  });

  it('reloads by itself once per build, and offers it again whenever asked', async () => {
    const claimed = new Set<string>();
    const once: ReloadOnce = {
      claim: (build) => !claimed.has(build) && !!claimed.add(build),
    };
    const first = fakePage({ hidden: true, offline: false, newer: 'next' });
    await reloadForSupersededCache(first.page, once, 'build-a');
    expect(first.page.reload).toHaveBeenCalledOnce();

    // The reload came back to build-a while the server serves a newer one.
    resetReloadForNewerBuildForTests();
    const back = fakePage({ hidden: true, offline: false, newer: 'next' });
    await reloadForSupersededCache(back.page, once, 'build-a');
    back.hide();
    expect(back.page.reload).not.toHaveBeenCalled();
    expect(back.prompts).toHaveLength(1);
    back.prompts[0]?.();
    expect(back.page.reload).toHaveBeenCalledOnce();

    resetReloadForNewerBuildForTests();
    const next = fakePage({ hidden: true, offline: false, newer: 'next' });
    await reloadForSupersededCache(next.page, once, 'build-b');
    expect(next.page.reload).toHaveBeenCalledOnce();
  });

  it('offers nothing while the server serves this same build', async () => {
    const once: ReloadOnce = { claim: () => true };
    // A newer build kept alive elsewhere took the cache, but reloading would
    // land on this build again: the loop a phone got stuck in.
    for (let boot = 0; boot < 3; boot++) {
      resetReloadForNewerBuildForTests();
      const page = fakePage({ hidden: false, offline: false });
      await reloadForSupersededCache(page.page, once, 'build-a');
      page.hide();
      expect(page.prompts).toHaveLength(0);
      expect(page.page.reload).not.toHaveBeenCalled();
    }
    expect(pendingWebUpdate()).toBeUndefined();
  });
});

describe('promptReloadForFailedLoad', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
  });

  it('offers the newer build and counts each failed load', () => {
    const { page } = fakePage({ hidden: false, offline: false });
    promptReloadForFailedLoad(page, 'next');
    promptReloadForFailedLoad(page, 'next');

    expect(pendingWebUpdate()?.failedLoads).toBe(2);
    expect(pendingWebUpdate()?.build).toBe('next');
    pendingWebUpdate()?.reload();
    expect(page.reload).toHaveBeenCalledWith('update_accepted');
  });
});

describe('recoverFromFailedLoad', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
    sessionStorage.clear();
  });

  const reloadOnce = (): ReloadOnce & { claimed: Set<string> } => {
    const claimed = new Set<string>();
    return {
      claimed,
      claim(build) {
        if (claimed.has(build)) return false;
        claimed.add(build);
        return true;
      },
    };
  };

  it('repairs kept files, then reloads the visible tab, once per build', async () => {
    const once = reloadOnce();
    const tab = fakePage({ hidden: false, offline: false });

    await recoverFromFailedLoad(tab.page, once, 'build-a');
    expect(tab.events).toEqual(['repair', 'reload:failed_load_recovery']);
    expect(tab.prompts).toHaveLength(0);

    resetReloadForNewerBuildForTests();
    const next = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(next.page, once, 'build-b');
    expect(next.page.reload).toHaveBeenCalledOnce();
  });

  it('never offers a new version for the build the server already serves', async () => {
    const once = reloadOnce();
    const first = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(first.page, once, 'build-a');
    expect(first.page.reload).toHaveBeenCalledOnce();

    // It failed again after that reload: one fresh load, which clears what
    // WebKit keeps in the tab, and never another.
    resetReloadForNewerBuildForTests();
    const second = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(second.page, once, 'build-a');
    expect(second.page.reload).toHaveBeenCalledExactlyOnceWith(
      'failed_load_recovery',
      true
    );

    // The reload landed on build-a again and a chunk still fails: Reload
    // can't fix that, so it is not offered, now or on later failures or
    // boots. Kept files are repaired for the next reload.
    for (let boot = 0; boot < 3; boot++) {
      resetReloadForNewerBuildForTests();
      const again = fakePage({ hidden: false, offline: false });
      await recoverFromFailedLoad(again.page, once, 'build-a');
      await recoverFromFailedLoad(again.page, once, 'build-a');
      again.hide();
      expect(again.page.reload).not.toHaveBeenCalled();
      expect(again.prompts).toHaveLength(0);
      expect(again.page.repairFiles).toHaveBeenCalled();
    }
    expect(pendingWebUpdate()).toBeUndefined();
  });

  it('offers the reload once the server serves a newer build', async () => {
    const once = reloadOnce();
    once.claim('build-a');
    const tab = fakePage({ hidden: false, offline: false, newer: 'next' });
    await recoverFromFailedLoad(tab.page, once, 'build-a');
    expect(tab.prompts).toHaveLength(1);
    expect(pendingWebUpdate()?.build).toBe('next');
    tab.prompts[0]?.();
    expect(tab.page.reload).toHaveBeenCalledWith('update_accepted');
  });

  it('only offers the reload while offline, holding work, or writing text', async () => {
    const offline = fakePage({ hidden: false, offline: true, newer: 'next' });
    const once = reloadOnce();
    await recoverFromFailedLoad(offline.page, once, 'build-a');
    expect(offline.page.reload).not.toHaveBeenCalled();
    expect(offline.prompts).toHaveLength(1);

    resetReloadForNewerBuildForTests();
    const release = holdAutomaticReload();
    const held = fakePage({ hidden: false, offline: false, newer: 'next' });
    await recoverFromFailedLoad(held.page, once, 'build-a');
    expect(held.page.reload).not.toHaveBeenCalled();
    release();

    resetReloadForNewerBuildForTests();
    const writing = fakePage({
      hidden: false,
      offline: false,
      editingText: true,
      newer: 'next',
    });
    await recoverFromFailedLoad(writing.page, once, 'build-a');
    expect(writing.page.reload).not.toHaveBeenCalled();

    // None of those spent the one automatic reload.
    expect(once.claimed.size).toBe(0);
  });

  it('reloads a hidden tab by itself at most once per build', async () => {
    const once = reloadOnce();
    const first = fakePage({ hidden: true, offline: false, newer: 'next' });
    await recoverFromFailedLoad(first.page, once, 'build-a');
    expect(first.page.reload).toHaveBeenCalledExactlyOnceWith(
      'failed_load_recovery',
      false
    );

    // The move to the newer build has its own allowance, used once.
    resetReloadForNewerBuildForTests();
    const toNewer = fakePage({ hidden: true, offline: false, newer: 'next' });
    await recoverFromFailedLoad(toNewer.page, once, 'build-a');
    expect(toNewer.page.reload).toHaveBeenCalledExactlyOnceWith(
      'cache_replaced_automatic'
    );

    resetReloadForNewerBuildForTests();
    const again = fakePage({ hidden: true, offline: false, newer: 'next' });
    await recoverFromFailedLoad(again.page, once, 'build-a');
    again.hide();
    expect(again.page.reload).not.toHaveBeenCalled();
    expect(again.prompts).toHaveLength(1);
  });

  it('spends the allowance when an offered reload runs by itself later', async () => {
    const once = reloadOnce();
    const offline = fakePage({ hidden: true, offline: true, newer: 'next' });
    await recoverFromFailedLoad(offline.page, once, 'build-a');
    expect(offline.page.reload).not.toHaveBeenCalled();

    offline.goOnline();
    expect(offline.page.reload).toHaveBeenCalledExactlyOnceWith(
      'cache_replaced_automatic'
    );
    expect(once.claimed).toEqual(new Set(['build-a#to-newer']));
  });

  it('remembers the reload in session storage and never reloads without it', async () => {
    const first = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(first.page, undefined, 'build-a');
    expect(first.page.reload).toHaveBeenCalledOnce();

    resetReloadForNewerBuildForTests();
    const fresh = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(fresh.page, undefined, 'build-a');
    expect(fresh.page.reload).toHaveBeenCalledWith(
      'failed_load_recovery',
      true
    );

    resetReloadForNewerBuildForTests();
    const again = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(again.page, undefined, 'build-a');
    expect(again.page.reload).not.toHaveBeenCalled();

    resetReloadForNewerBuildForTests();
    const next = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(next.page, undefined, 'build-c');
    expect(next.page.reload).toHaveBeenCalledOnce();
    resetReloadForNewerBuildForTests();
    // build-a used both of its reloads above.
    const back = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(back.page, undefined, 'build-a');
    expect(back.page.reload).not.toHaveBeenCalled();

    resetReloadForNewerBuildForTests();
    const unavailable = vi
      .spyOn(Storage.prototype, 'getItem')
      .mockImplementation(() => {
        throw new DOMException('denied', 'SecurityError');
      });
    try {
      const noStorage = fakePage({ hidden: false, offline: false });
      await recoverFromFailedLoad(noStorage.page, undefined, 'build-b');
      expect(noStorage.page.reload).not.toHaveBeenCalled();
    } finally {
      unavailable.mockRestore();
    }
  });
});

describe('recoverFromFailedLoad after a repair', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
    sessionStorage.clear();
  });

  const reloadOnce = (): ReloadOnce => {
    const claimed = new Set<string>();
    return { claim: (build) => !claimed.has(build) && !!claimed.add(build) };
  };

  it('reloads this same build again only when a broken file was replaced, a few times at most', async () => {
    const once = reloadOnce();
    once.claim('build-a');
    once.claim('build-a#fresh');
    // Nothing replaced: reloading would land on the same failure.
    const none = fakePage({ hidden: false, offline: false, repairs: 0 });
    await recoverFromFailedLoad(none.page, once, 'build-a');
    expect(none.page.reload).not.toHaveBeenCalled();

    // Each replaced file earns one more reload, capped per build.
    const reloads: number[] = [];
    for (let boot = 0; boot < 6; boot++) {
      resetReloadForNewerBuildForTests();
      const tab = fakePage({ hidden: false, offline: false, repairs: 2 });
      await recoverFromFailedLoad(tab.page, once, 'build-a');
      reloads.push(tab.page.reload.mock.calls.length);
      expect(tab.prompts).toHaveLength(0);
    }
    expect(reloads).toEqual([1, 1, 1, 0, 0, 0]);
  });

  it('never reloads over unsaved text after a repair', async () => {
    const once = reloadOnce();
    once.claim('build-a');
    const writing = fakePage({
      hidden: false,
      offline: false,
      editingText: true,
      repairs: 3,
    });
    await recoverFromFailedLoad(writing.page, once, 'build-a');
    expect(writing.page.reload).not.toHaveBeenCalled();
  });
});

function memoryOnce() {
  const claimed = new Set<string>();
  return {
    claimed,
    claim: (build: string) => !claimed.has(build) && !!claimed.add(build),
  };
}

describe('WebKit, which keeps cut-off files in the tab', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
    sessionStorage.clear();
  });

  it('spends the one automatic recovery on a fresh load, then leaves it to the crash screen', async () => {
    const once = memoryOnce();
    const first = fakePage({ hidden: false, offline: false, webkit: true });
    await recoverFromFailedLoad(first.page, once, 'build-w');
    expect(first.page.reload).toHaveBeenCalledExactlyOnceWith(
      'failed_load_recovery',
      true
    );
    expect(reloadingAfterFailedLoad()).toBe(true);

    // The fresh load failed too (no edge header, or still no signal): no
    // more automatic reloads of any kind, even after a repair.
    for (let boot = 0; boot < 3; boot++) {
      resetReloadForNewerBuildForTests();
      const again = fakePage({
        hidden: false,
        offline: false,
        webkit: true,
        repairs: 4,
      });
      await recoverFromFailedLoad(again.page, once, 'build-w');
      expect(again.page.reload).not.toHaveBeenCalled();
      expect(reloadingAfterFailedLoad()).toBe(false);
    }
  });

  it('elsewhere the first recovery is a plain reload', async () => {
    const tab = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(tab.page, memoryOnce(), 'build-c');
    expect(tab.page.reload).toHaveBeenCalledExactlyOnceWith(
      'failed_load_recovery',
      false
    );
  });

  it('records a fresh load per build', () => {
    expect(freshLoadedThisBuild('build-f')).toBe(false);
    noteFreshLoad('build-f');
    expect(freshLoadedThisBuild('build-f')).toBe(true);
    expect(freshLoadedThisBuild('build-g')).toBe(false);
  });
});

describe('a tab that keeps failing the same files', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
    sessionStorage.clear();
  });

  it('loads fresh once after the first reload did not help, and not over typing or offline', async () => {
    const once = memoryOnce();
    once.claim('build-a');
    const typing = fakePage({
      hidden: false,
      offline: false,
      editingText: true,
    });
    await recoverFromFailedLoad(typing.page, once, 'build-a');
    expect(typing.page.reload).not.toHaveBeenCalled();
    const offline = fakePage({ hidden: false, offline: true });
    await recoverFromFailedLoad(offline.page, once, 'build-a');
    expect(offline.page.reload).not.toHaveBeenCalled();
    const tab = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(tab.page, once, 'build-a');
    expect(tab.page.reload).toHaveBeenCalledExactlyOnceWith(
      'failed_load_recovery',
      true
    );
    expect(tab.page.repairFiles).toHaveBeenCalled();
  });

  it('offers a newer build instead of loading fresh', async () => {
    const once = memoryOnce();
    once.claim('build-a');
    const tab = fakePage({ hidden: false, offline: false, newer: 'next' });
    await recoverFromFailedLoad(tab.page, once, 'build-a');
    expect(tab.page.reload).not.toHaveBeenCalledWith(
      'failed_load_recovery',
      true
    );
    expect(tab.prompts).toHaveLength(1);
  });

  it('knows when the tab already reloaded for a failed file', async () => {
    expect(reloadedForFailedLoad('build-q')).toBe(false);
    await recoverFromFailedLoad(
      fakePage({ hidden: false, offline: false }).page,
      undefined,
      'build-q'
    );
    expect(reloadedForFailedLoad('build-q')).toBe(true);
  });
});

describe('review fixes', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
    sessionStorage.clear();
  });

  it('offers a later build after an earlier one was offered in the same page', () => {
    const page = fakePage({ hidden: false, offline: false });
    reloadForNewerBuild(page.page, 'next');
    reloadForNewerBuild(page.page, 'after-next');
    expect(page.prompts).toHaveLength(2);
  });

  it('a damaged stored value does not turn recovery off', async () => {
    sessionStorage.setItem('macro:failed-load-reload', '{not json');
    sessionStorage.setItem('quewd:update-offered', '"x"');
    const tab = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(tab.page, undefined, 'build-a');
    expect(tab.page.reload).toHaveBeenCalledOnce();
  });

  it('a weak-signal reload does not use up the move to a newer build', async () => {
    const once = (() => {
      const claimed = new Set<string>();
      return {
        claim: (build: string) => !claimed.has(build) && !!claimed.add(build),
      };
    })();
    const weak = fakePage({ hidden: false, offline: false });
    await recoverFromFailedLoad(weak.page, once, 'build-a');
    expect(weak.page.reload).toHaveBeenCalledOnce();

    resetReloadForNewerBuildForTests();
    const later = fakePage({ hidden: true, offline: false, newer: 'next' });
    await reloadForSupersededCache(later.page, once, 'build-a');
    expect(later.page.reload).toHaveBeenCalledWith('cache_replaced_automatic');
  });

  it('still reloads when the repair throws', async () => {
    const tab = fakePage({ hidden: false, offline: false });
    tab.page.repairFiles.mockRejectedValueOnce(new TypeError('Load failed'));
    await recoverFromFailedLoad(tab.page, undefined, 'build-z');
    expect(tab.page.reload).toHaveBeenCalledWith('failed_load_recovery', false);
  });
});

describe('the phone update notice', () => {
  beforeEach(() => {
    resetReloadForNewerBuildForTests();
    sessionStorage.clear();
    touch.value = true;
  });

  it('shows once per newer build in a tab, dismissed or reloaded', () => {
    reloadForNewerBuild(undefined, 'next');
    expect(updateNotice()?.build).toBe('next');

    // The same build asks again (another boot or failure): no second notice.
    resetReloadForNewerBuildForTests();
    reloadForNewerBuild(undefined, 'next');
    expect(updateNotice()).toBeUndefined();

    resetReloadForNewerBuildForTests();
    reloadForNewerBuild(undefined, 'after-next');
    expect(updateNotice()?.build).toBe('after-next');
    touch.value = false;
  });
});

describe('reload holds for unsaved work', () => {
  beforeEach(() => resetReloadForNewerBuildForTests());

  it('holds while the work is unsaved and until its owner goes', () => {
    const [dirty, setDirty] = createSignal(false);
    const dispose = createRoot((dispose) => {
      createAutomaticReloadHold(dirty);
      return dispose;
    });
    expect(hasAutomaticReloadHolds()).toBe(false);
    setDirty(true);
    expect(hasAutomaticReloadHolds()).toBe(true);
    setDirty(false);
    expect(hasAutomaticReloadHolds()).toBe(false);
    setDirty(true);
    dispose();
    expect(hasAutomaticReloadHolds()).toBe(false);
  });

  it('tells listeners when the last hold is released, once per release', async () => {
    const released = vi.fn();
    const stop = onAutomaticReloadHoldsReleased(released);
    const first = holdAutomaticReload();
    const second = holdAutomaticReload();
    first();
    await Promise.resolve();
    expect(released).not.toHaveBeenCalled();
    second();
    second();
    // Later, outside the code that released it.
    expect(released).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(released).toHaveBeenCalledOnce();
    stop();
    holdAutomaticReload()();
    await Promise.resolve();
    expect(released).toHaveBeenCalledOnce();
  });
});
