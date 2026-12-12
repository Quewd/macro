import { t } from '@app/lib/i18n';
import CaretRightIcon from '@phosphor/caret-right.svg';
import { For } from 'solid-js';
import type { AskTile } from '../core/explore-model';
import styles from './claude-band.module.css';
import { HomeAction, LiveLink } from './explore-sections';
import { LoopVideo } from './loop-video';

/**
 * The Claude band: the metal headline, the two actions, then the use cases as
 * video tiles. The second row is cut at a quarter and fades into "See all".
 */
export function ExploreFableBand(props: {
  tiles: readonly AskTile[];
  connectHref: string;
  presetsHref: string;
}) {
  return (
    <section
      class={styles.band}
      aria-labelledby="explore-fable-title"
      data-testid="explore-ask-band"
    >
      <div class={styles.head}>
        <h2 id="explore-fable-title" class={styles.headline}>
          <span class={styles.headlineGroup}>
            <span class={styles.metal}>{t('explore.fable_claude')}</span>
            <ClaudeSpark />
          </span>
          <span class={styles.metal}>{t('explore.fable_model')}</span>
        </h2>
        <p class={styles.kicker}>{t('explore.fable_with')}</p>
        <div class={styles.actions}>
          <HomeAction
            href={props.connectHref}
            label={t('explore.fable_connect')}
            testId="explore-ask-connect"
          />
          <HomeAction
            href={props.presetsHref}
            label={t('explore.fable_useCases')}
            testId="explore-ask-prompt"
            white
          />
        </div>
      </div>
      <div class={styles.tiles}>
        <div class={styles.clip}>
          <ul class={styles.row}>
            <For each={props.tiles}>
              {(tile) => (
                <li class={styles.tile}>
                  <LiveLink
                    href={props.presetsHref}
                    class={styles.tileLink}
                    testId="explore-ask-tile"
                  >
                    <span class={styles.media}>
                      <LoopVideo
                        src={tile.media.src}
                        poster={tile.media.poster}
                      />
                    </span>
                    <span class={styles.shade} />
                    <span class={styles.caption}>
                      <h3 class={styles.tileTitle}>
                        {t(`explore.ask_${tile.key}`)}
                      </h3>
                      <span class={styles.chips}>
                        <For each={tile.tags}>
                          {(tag) => (
                            <span class={styles.chip}>
                              {t(`explore.ask_tags_${tag}`)}
                            </span>
                          )}
                        </For>
                      </span>
                    </span>
                  </LiveLink>
                </li>
              )}
            </For>
          </ul>
        </div>
        <div class={styles.fade}>
          <LiveLink
            href={props.presetsHref}
            class={styles.seeAll}
            testId="explore-ask-see-all"
          >
            {t('explore.seeAll')}
            <CaretRightIcon class={styles.seeAllIcon} />
          </LiveLink>
        </div>
      </div>
    </section>
  );
}

/** Claude's spark, in its own colour, as the design draws it. */
function ClaudeSpark() {
  return (
    <svg class={styles.spark} viewBox="0 0 100 100" aria-hidden="true">
      <For each={Array.from({ length: 12 }, (_, i) => i * 30)}>
        {(angle) => (
          <rect
            x="46"
            y="4"
            width="8"
            height="46"
            rx="4"
            fill="rgb(217 119 87)"
            transform={`rotate(${angle} 50 50)`}
          />
        )}
      </For>
    </svg>
  );
}
