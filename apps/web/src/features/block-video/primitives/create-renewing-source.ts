/**
 * The player's source. File links live for minutes, and a page stays open for
 * longer: when the link stops working the player fetches a new one and goes on
 * from the same moment, instead of failing.
 */

import { type Accessor, createEffect, createSignal, on } from 'solid-js';

/** A new link that fails sooner than this is a broken file, not an old link. */
const MINIMUM_LINK_LIFE_MS = 60_000;

type Position = { time: number; paused: boolean; rate: number };

export function createRenewingSource(options: {
  url: Accessor<string>;
  video: Accessor<HTMLVideoElement | undefined>;
  /** Fetches a new link to the same file. Absent: a failure is final. */
  renew?: () => Promise<string>;
  /** Whether a link is past its time. */
  isExpired: (url: string) => boolean;
  onFailed: () => void;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  const [renewed, setRenewed] = createSignal<string>();
  let renewedAt: number | undefined;
  let renewing = false;
  let resumeAt: Position | undefined;
  // Counts the files shown, so a link fetched for an earlier one is dropped.
  let file = 0;

  createEffect(
    on(
      options.url,
      () => {
        file += 1;
        renewedAt = undefined;
        renewing = false;
        resumeAt = undefined;
        setRenewed(undefined);
      },
      { defer: true }
    )
  );

  const src = () => renewed() ?? options.url();

  const renewSource = async (
    renew: () => Promise<string>,
    element: HTMLVideoElement
  ) => {
    renewing = true;
    const failedFile = file;
    try {
      const url = await renew();
      if (failedFile !== file) return;
      renewedAt = now();
      // Read now, not at the failure: the viewer may have moved meanwhile.
      resumeAt = {
        time: element.currentTime,
        paused: element.paused,
        rate: element.playbackRate,
      };
      setRenewed(url);
    } catch {
      if (failedFile === file) options.onFailed();
    } finally {
      if (failedFile === file) renewing = false;
    }
  };

  const justRenewed = () =>
    renewedAt !== undefined && now() - renewedAt < MINIMUM_LINK_LIFE_MS;

  const onError = async () => {
    if (renewing) return;
    const element = options.video();
    if (!options.renew || justRenewed() || !element) options.onFailed();
    else await renewSource(options.renew, element);
  };

  /**
   * The player ran out of video. A browser refused in the middle of a file
   * says nothing more than this, so an old link is renewed here; with a link
   * still good it is a slow network, left alone. So is one just fetched: it
   * can only look old to a device whose clock is ahead.
   */
  const onStarved = async () => {
    const element = options.video();
    if (renewing || justRenewed() || !options.renew || !element) return;
    if (options.isExpired(src())) await renewSource(options.renew, element);
  };

  const onLoadedMetadata = () => {
    const element = options.video();
    if (!element || !resumeAt) return;
    const { time, paused, rate } = resumeAt;
    resumeAt = undefined;
    element.currentTime = time;
    element.playbackRate = rate;
    if (paused) element.pause();
    // A refused play leaves the player paused, which its button shows.
    else element.play().catch(() => {});
  };

  return {
    src,
    onError,
    onStarved,
    onLoadedMetadata,
  };
}
