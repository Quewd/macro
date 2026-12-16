import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRenewingSource } from './create-renewing-source';

const tick = () => new Promise((resolve) => setTimeout(resolve));

/** The parts of a media element the source reads and writes. */
function fakeVideo() {
  const element = {
    currentTime: 0,
    paused: false,
    playbackRate: 1,
    play: vi.fn(async () => {
      element.paused = false;
    }),
    pause: vi.fn(() => {
      element.paused = true;
    }),
  };
  return element;
}

function setup(renew?: () => Promise<string>) {
  const [url, setUrl] = createSignal('link-1');
  const video = fakeVideo();
  const onFailed = vi.fn();
  let now = 0;
  let expiredUrl: string | undefined;
  const { source, dispose } = createRoot((dispose) => ({
    source: createRenewingSource({
      url,
      video: () => video as unknown as HTMLVideoElement,
      renew,
      isExpired: (url) => url === expiredUrl,
      onFailed,
      now: () => now,
    }),
    dispose,
  }));
  return {
    source,
    video,
    onFailed,
    setUrl,
    dispose,
    expire: (url: string) => {
      expiredUrl = url;
    },
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const disposers: (() => void)[] = [];
const open = (...args: Parameters<typeof setup>) => {
  const opened = setup(...args);
  disposers.push(opened.dispose);
  return opened;
};

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
});

describe('createRenewingSource', () => {
  it('fetches a new link when the first stops working, and picks up where it was', async () => {
    const { source, video, onFailed } = open(async () => 'link-2');
    video.currentTime = 42;
    video.playbackRate = 1.5;

    source.onError();
    await tick();
    expect(source.src()).toBe('link-2');

    // Loading another source starts over.
    video.currentTime = 0;
    video.playbackRate = 1;
    source.onLoadedMetadata();

    expect(video.currentTime).toBe(42);
    expect(video.playbackRate).toBe(1.5);
    expect(video.play).toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('stays paused when the viewer had paused', async () => {
    const { source, video } = open(async () => 'link-2');
    video.paused = true;
    video.currentTime = 7;

    source.onError();
    await tick();
    video.currentTime = 0;
    source.onLoadedMetadata();

    expect(video.currentTime).toBe(7);
    expect(video.pause).toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();
  });

  it('renews an expired link when the player runs out of video', async () => {
    const { source, video, expire } = open(async () => 'link-2');
    video.currentTime = 20;
    expire('link-1');

    source.onStarved();
    await tick();
    video.currentTime = 0;
    source.onLoadedMetadata();

    expect(source.src()).toBe('link-2');
    expect(video.currentTime).toBe(20);
  });

  it('keeps a link that is still good while the network is slow', async () => {
    const renew = vi.fn(async () => 'link-2');
    const { source, onFailed } = open(renew);

    source.onStarved();
    await tick();

    expect(renew).not.toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('asks once when the device clock is ahead and every link looks old', async () => {
    const renew = vi.fn(async () => 'link-2');
    const { source, expire } = open(renew);
    expire('link-1');

    source.onStarved();
    await tick();
    source.onLoadedMetadata();
    expire('link-2');
    source.onStarved();
    await tick();

    expect(renew).toHaveBeenCalledTimes(1);
  });

  it('keeps a seek and a pause made while the new link is fetched', async () => {
    let deliver: (url: string) => void = () => {};
    const { source, video } = open(
      () =>
        new Promise((resolve) => {
          deliver = resolve;
        })
    );
    video.currentTime = 10;

    source.onError();
    video.currentTime = 90;
    video.paused = true;
    deliver('link-2');
    await tick();
    video.currentTime = 0;
    source.onLoadedMetadata();

    expect(video.currentTime).toBe(90);
    expect(video.play).not.toHaveBeenCalled();
  });

  it('reports a failure when no new link is given, as after access is taken away', async () => {
    const { source, onFailed } = open(async () => {
      throw new Error('no access');
    });

    source.onError();
    await tick();

    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(source.src()).toBe('link-1');
  });

  it('does not loop on a file that fails with a fresh link too', async () => {
    const renew = vi.fn(async () => 'link-2');
    const { source, onFailed, advance } = open(renew);

    source.onError();
    await tick();
    source.onLoadedMetadata();
    advance(1_000);
    source.onError();
    await tick();

    expect(renew).toHaveBeenCalledTimes(1);
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it('renews again once the new link has had its time', async () => {
    let count = 1;
    const { source, onFailed, advance } = open(async () => `link-${++count}`);

    source.onError();
    await tick();
    source.onLoadedMetadata();
    advance(15 * 60_000);
    source.onError();
    await tick();

    expect(source.src()).toBe('link-3');
    expect(onFailed).not.toHaveBeenCalled();
  });

  it('reports the failure at once for a host that cannot renew', () => {
    const { source, onFailed } = open();
    source.onError();
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it('follows the host to another file, dropping a link still being fetched', async () => {
    let deliver: (url: string) => void = () => {};
    const { source, setUrl } = open(
      () =>
        new Promise((resolve) => {
          deliver = resolve;
        })
    );

    source.onError();
    setUrl('other-file');
    deliver('link-2');
    await tick();

    expect(source.src()).toBe('other-file');
  });
});
