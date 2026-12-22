import { formatLocale, t } from '@app/lib/i18n';
import type { QuipOrigin, SourceLabel } from '@queries/quips/types';
import { For, Show } from 'solid-js';

/** The permanent "From YouTube · not run by …" line on every source quip and profile. */
export function SourceLabelChip(props: {
  source: SourceLabel;
  class?: string;
}) {
  return (
    <p
      data-testid="quip-source-label"
      class={`flex min-w-0 items-center gap-1.5 text-ink-muted text-xs ${props.class ?? ''}`}
    >
      <span class="shrink-0 rounded-full border border-accent px-1.5 font-semibold text-[10px] text-accent leading-4">
        {t('quips.sourceFeed')}
      </span>
      <span class="truncate">{props.source.label}</span>
    </p>
  );
}

/** A small mark on a source feed's picture: the site it comes from. */
export function SourceMark(props: { source: SourceLabel }) {
  return (
    <span
      data-testid="quip-source-mark"
      aria-hidden="true"
      class="-right-0.5 -bottom-0.5 absolute flex size-4 items-center justify-center rounded-full bg-accent font-bold text-[9px] text-accent-contrast ring-2 ring-surface"
    >
      {props.source.platformName.slice(0, 1)}
    </span>
  );
}

const count = (n: number) =>
  new Intl.NumberFormat(formatLocale(), { notation: 'compact' }).format(n);

/** The original post: its picture, a link to it, and the site's own counts. */
export function OriginPanel(props: { origin: QuipOrigin; site: string }) {
  const counts = () =>
    [
      props.origin.views != null
        ? t('quips.originViews', { count: props.origin.views }).replace(
            String(props.origin.views),
            count(props.origin.views)
          )
        : null,
      props.origin.likes != null
        ? t('quips.originLikes', { count: props.origin.likes }).replace(
            String(props.origin.likes),
            count(props.origin.likes)
          )
        : null,
      props.origin.replies != null
        ? t('quips.originReplies', { count: props.origin.replies }).replace(
            String(props.origin.replies),
            count(props.origin.replies)
          )
        : null,
    ].filter((c): c is string => c !== null);
  return (
    <div class="flex flex-col gap-1.5">
      <Show when={props.origin.previewImageUrl}>
        {(src) => (
          <a
            href={props.origin.url}
            target="_blank"
            rel="noopener noreferrer"
            class="block overflow-hidden rounded-xl border border-edge-muted"
          >
            <img
              src={src()}
              alt=""
              loading="lazy"
              referrerpolicy="no-referrer"
              class="aspect-video w-full object-cover"
            />
          </a>
        )}
      </Show>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <a
          data-testid="quip-view-original"
          href={props.origin.url}
          target="_blank"
          rel="noopener noreferrer"
          class="font-semibold text-accent hover:underline"
        >
          {t('quips.viewOn', { site: props.site })} ↗
        </a>
        <Show when={counts().length > 0}>
          <span data-testid="quip-origin-counts" class="text-ink-muted">
            {t('quips.originCounts', { site: props.site })}:{' '}
            <For each={counts()}>
              {(c, i) => (
                <>
                  {i() > 0 ? ' · ' : ''}
                  {c}
                </>
              )}
            </For>
          </span>
        </Show>
      </div>
    </div>
  );
}
