import { toast } from '@core/component/Toast/Toast';
import { formatDate } from '@core/util/date';
import { openInNewSplitForMention } from '@core/util/openInNewSplit';
import { catchToResult } from '@core/util/result';
import { useSplitNavigationHandler } from '@core/util/useSplitNavigationHandler';
import ReplyIcon from '@icon/system/regular/arrow-bend-up-left.svg';
import CopyIcon from '@icon/system/regular/copy.svg';
import PencilIcon from '@icon/system/regular/pencil-simple.svg';
import { type Component, Show } from 'solid-js';
import type { PromptOrigin } from '../state/prompt-origin';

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
  const copy = async (text: string) => {
    const copied = await catchToResult(() =>
      navigator.clipboard.writeText(text)
    );
    if (copied.isErr()) toast.failure('Could not copy');
    else toast.success('Copied');
  };
  const action = (
    label: string,
    Icon: Component<{ class?: string }>,
    run: () => void
  ) => (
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
            {action('Copy', CopyIcon, () => void copy(text()))}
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
            <time class="shrink-0 px-1" datetime={postedAt()}>
              {formatDate(postedAt(), { showTime: true })}
            </time>
          </>
        )}
      </Show>
    </div>
  );
}

/**
 * A quiet line under a finished agent reply: when it was sent, in the same
 * treatment as the time under a prompt.
 */
export function ReplyFooter(props: {
  /** RFC 3339. */
  sentAt: string;
}) {
  return (
    <div class="text-xs text-ink-extra-muted" data-testid="reply-footer">
      <time class="px-1" datetime={props.sentAt}>
        {formatDate(props.sentAt, { showTime: true })}
      </time>
    </div>
  );
}
