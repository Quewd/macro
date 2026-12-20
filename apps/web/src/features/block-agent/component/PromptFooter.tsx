import { toast } from '@core/component/Toast/Toast';
import { formatDate } from '@core/util/date';
import { fireAndForget } from '@core/util/fireAndForget';
import { openInNewSplitForMention } from '@core/util/openInNewSplit';
import { catchToResult } from '@core/util/result';
import { useSplitNavigationHandler } from '@core/util/useSplitNavigationHandler';
import ReplyIcon from '@icon/system/regular/arrow-bend-up-left.svg';
import RetryIcon from '@icon/system/regular/arrow-clockwise.svg';
import { CopyIcon, EditIcon as PencilIcon } from '@ui/icons';
import { type Component, Show } from 'solid-js';
import type { PromptOrigin } from '../state/prompt-origin';

/** Copies text, saying whether it took. Shared by the prompt and reply rows. */
async function copy(text: string) {
  const copied = await catchToResult(() => navigator.clipboard.writeText(text));
  if (copied.isErr()) toast.failure('Could not copy');
  else toast.success('Copied');
}

/** One icon button in a message's action row. */
function action(
  label: string,
  Icon: Component<{ class?: string }>,
  run: () => void
) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // Touch has no hover: each action is a full 44px target (Apple HIG).
      class="flex size-6 items-center justify-center rounded-md not-touch:hover:bg-hover not-touch:hover:text-ink touch:size-11"
      onClick={run}
    >
      <Icon class="size-3.5 touch:size-5" />
    </button>
  );
}

/** The full date and time, for a timestamp's hover title. */
function fullDate(iso: string): string {
  return FULL_DATE.format(new Date(iso));
}

const FULL_DATE = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'full',
  timeStyle: 'short',
});

/**
 * A quiet line under a prompt: where it came from, when the harness delivered
 * it from elsewhere, and when it was posted - `via @mention in #eng · 2:02 PM`,
 * or just `2:02 PM`. Clicking the origin goes to that place; Shift-click opens
 * it in a new split.
 */
export function PromptFooter(props: {
  origin: PromptOrigin | undefined;
  /** RFC 3339; absent until the log confirms the prompt. */
  postedAt: string | undefined;
  onOpen?: (options: { newSplit: boolean }) => void;
  /** The prompt's words; with them the row offers copy, edit and reply. */
  text?: string;
  onEdit?: (text: string) => void;
  onReply?: (text: string) => void;
}) {
  const navHandlers = useSplitNavigationHandler<HTMLButtonElement>((event) =>
    props.onOpen?.({
      newSplit: openInNewSplitForMention(event.shiftKey, false),
    })
  );
  const originText = (origin: PromptOrigin) => (
    <>
      {origin.lead}
      <Show when={origin.place}>
        {(place) => (
          <>
            {' '}
            <span class="text-ink-muted">{place()}</span>
          </>
        )}
      </Show>
      <Show when={origin.tail}>{(tail) => <> {tail()}</>}</Show>
    </>
  );
  const label = (origin: PromptOrigin) =>
    [origin.lead, origin.place, origin.tail].filter(Boolean).join(' ');

  return (
    <div
      class="mr-2 flex max-w-[85%] min-w-0 items-center gap-1.5 text-xs text-ink-extra-muted"
      data-testid="prompt-footer"
    >
      <Show when={props.origin}>
        {(origin) => (
          <Show
            when={props.onOpen}
            fallback={
              <span class="min-w-0 truncate px-1" title={label(origin())}>
                {originText(origin())}
              </span>
            }
          >
            <button
              type="button"
              title={label(origin())}
              {...navHandlers}
              class="min-w-0 truncate rounded px-1 text-left underline decoration-dotted underline-offset-2 not-touch:hover:bg-hover not-touch:hover:text-ink"
            >
              {originText(origin())}
            </button>
          </Show>
        )}
      </Show>
      <Show when={props.text}>
        {(text) => (
          <div
            data-prompt-actions
            class="flex shrink-0 items-center gap-0.5 touch:gap-0 not-touch:invisible not-touch:group-hover/prompt:visible not-touch:group-focus-within/prompt:visible"
          >
            {action('Copy', CopyIcon, () =>
              fireAndForget(copy(text()), 'PromptFooter')
            )}
            <Show when={props.onEdit}>
              {(edit) => action('Edit', PencilIcon, () => edit()(text()))}
            </Show>
            <Show when={props.onReply}>
              {(reply) => action('Reply', ReplyIcon, () => reply()(text()))}
            </Show>
          </div>
        )}
      </Show>
      <Show when={props.postedAt}>
        {(postedAt) => (
          <>
            <Show when={props.origin}>
              <span class="shrink-0" aria-hidden="true">
                ·
              </span>
            </Show>
            {/* Timestamps are noise at rest: shown on hover, as ChatGPT
                and Claude do, with the full date in the title. Touch has
                no hover, so it keeps them. */}
            <time
              class="shrink-0 px-1 not-touch:invisible not-touch:group-hover/prompt:visible not-touch:group-focus-within/prompt:visible"
              datetime={postedAt()}
              title={fullDate(postedAt())}
            >
              {formatDate(postedAt(), { showTime: true })}
            </time>
          </>
        )}
      </Show>
    </div>
  );
}

/**
 * The action row under a finished agent reply: Copy and Try again, then when
 * it was sent. The newest reply shows it at rest; older ones on hover (the
 * caller's `group/reply`), as ChatGPT and Claude do. Try again is left out
 * while a turn is running, since it would queue behind it.
 */
export function ReplyFooter(props: {
  /** RFC 3339; absent when the reply has no time to show. */
  sentAt?: string;
  /** The reply's words, for Copy. */
  text?: string;
  /** Re-sends the prompt this reply answered. */
  onRetry?: () => void;
  /** The newest reply: the row is always visible. */
  last?: boolean;
}) {
  return (
    <div
      class="flex items-center gap-0.5 text-xs text-ink-extra-muted"
      classList={{
        'not-touch:invisible not-touch:group-hover/reply:visible not-touch:group-focus-within/reply:visible':
          !props.last,
      }}
      data-testid="reply-footer"
    >
      <Show when={props.text}>
        {(text) =>
          action('Copy', CopyIcon, () =>
            fireAndForget(copy(text()), 'PromptFooter')
          )
        }
      </Show>
      <Show when={props.onRetry}>
        {(retry) => action('Try again', RetryIcon, () => retry()())}
      </Show>
      <Show when={props.sentAt}>
        {(sentAt) => (
          <time
            class="px-1 not-touch:invisible not-touch:group-hover/reply:visible not-touch:group-focus-within/reply:visible"
            datetime={sentAt()}
            title={fullDate(sentAt())}
          >
            {formatDate(sentAt(), { showTime: true })}
          </time>
        )}
      </Show>
    </div>
  );
}
