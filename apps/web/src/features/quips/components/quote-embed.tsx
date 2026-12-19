import { formatLocale } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import type { QuotedQuip } from '@queries/quips/types';
import { Show } from 'solid-js';
import { quipAge, shownHandle } from '../core/format';
import { isEmptyBody } from '../core/text';
import { quipContent } from '../navigation';
import { AuthorAvatar } from './quip-avatar';
import { QuipMedia } from './quip-media';

/** A quoted quip, boxed inside the quip (or composer) that quotes it. */
export function QuoteEmbed(props: { quote: QuotedQuip; link?: boolean }) {
  const panel = useSplitPanelOrThrow();
  return (
    <div
      data-testid="quip-quote"
      class="flex flex-col gap-1 rounded-xl border border-edge-muted p-3 text-sm"
      onClick={(event) => {
        if (!props.link) return;
        event.stopPropagation();
        panel.handle.replace({ next: quipContent(props.quote.id) });
      }}
    >
      <div class="flex min-w-0 items-center gap-1.5">
        <AuthorAvatar author={props.quote.author} class="size-5 text-[9px]" />
        <span class="truncate font-semibold text-ink">
          {props.quote.author.name}
        </span>
        <Show when={shownHandle(props.quote.author.handle)}>
          {(handle) => <span class="truncate text-ink-muted">{handle()}</span>}
        </Show>
        <span class="shrink-0 text-ink-muted">
          · {quipAge(props.quote.createdAt, Date.now(), formatLocale())}
        </span>
      </div>
      <Show when={!isEmptyBody(props.quote.body)}>
        <p class="line-clamp-4 whitespace-pre-wrap break-words text-ink">
          {props.quote.body.replace(/​/g, '')}
        </p>
      </Show>
      <QuipMedia media={props.quote.media} compact />
    </div>
  );
}
