import { t } from '@app/lib/i18n';
import ArrowsOutIcon from '@phosphor/arrows-out.svg';
import { A } from '@solidjs/router';
import { Button } from '@ui/components/Button';
import { Show } from 'solid-js';
import { STUDIO_HREF, type WorkTile } from '../core/explore-model';
import { useExploreVideo } from '../explore-video-context';
import { LoopVideo } from './loop-video';

/**
 * One of the portfolio's videos on Explore, behaving as quewd.com's tiles do:
 * a muted loop; under a mouse, an expand button and Recreate over a fade; a
 * click opens the video over the page. The tile stays a link to its portfolio
 * page, so a modified click (new tab) still works.
 */
export function ExploreVideoTile(props: {
  tile: WorkTile;
  label: string;
  testId: string;
  /** The kind of video, always shown top left. */
  tag?: string;
}) {
  const video = useExploreVideo();
  return (
    <div class="video-tile">
      <A
        href={props.tile.href}
        aria-label={props.label}
        data-testid={props.testId}
        data-explore-href={props.tile.href}
        onClick={(event) => {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          if (video.open(props.tile.slug)) event.preventDefault();
        }}
      >
        <LoopVideo
          src={props.tile.media.src}
          poster={props.tile.media.poster}
        />
        <Show when={props.tag}>
          {(tag) => <span class="home-tag">{tag()}</span>}
        </Show>
      </A>
      <div class="tile-hover">
        <button
          type="button"
          class="tile-expand"
          aria-label={t('explore.tile_expand', { title: props.label })}
          data-testid="explore-tile-expand"
          onClick={() => video.open(props.tile.slug)}
        >
          <ArrowsOutIcon />
        </button>
        <div class="tile-recreate">
          <Button
            as={A}
            href={STUDIO_HREF}
            variant="accent"
            finish="key-brand"
            keySize="xs"
            aria-label={t('explore.tile_recreate', { title: props.label })}
            data-testid="explore-tile-recreate"
          >
            {t('explore.hero_recreate')}
          </Button>
        </div>
      </div>
    </div>
  );
}
