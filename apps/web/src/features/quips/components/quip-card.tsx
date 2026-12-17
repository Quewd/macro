import { formatLocale, t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { toast } from '@core/component/Toast/Toast';
import ChatIcon from '@icon/system/regular/chat.svg';
import HeartIcon from '@icon/system/regular/heart.svg';
import TrashIcon from '@icon/system/regular/trash.svg';
import HeartFillIcon from '@phosphor-fill/heart-fill.svg';
import {
  useDeleteQuipMutation,
  useLikeQuipMutation,
} from '@queries/quips/quips';
import type { Quip } from '@queries/quips/types';
import { Button } from '@ui/components/Button';
import { createSignal, Show } from 'solid-js';
import { quipAge } from '../core/format';
import { profileContent, quipContent } from '../navigation';
import { QuipAvatar } from './quip-avatar';

/** One quip: who, when, what, and what you can do with it. */
export function QuipCard(props: {
  quip: Quip;
  /** The quip the page is about: larger text, not clickable. */
  focused?: boolean;
  /** Says it answers another quip, for lists that mix replies in. */
  showReplyingTo?: boolean;
  onDeleted?: () => void;
}) {
  const panel = useSplitPanelOrThrow();
  const like = useLikeQuipMutation();
  const remove = useDeleteQuipMutation();
  const [confirming, setConfirming] = createSignal(false);
  const openThread = () =>
    panel.handle.replace({ next: quipContent(props.quip.id) });
  const openProfile = () =>
    panel.handle.replace({ next: profileContent(props.quip.author.handle) });
  const failed = () => toast.failure(t('quips.actionFailed'));

  return (
    <article
      data-testid="quip"
      class="flex gap-3 border-edge border-b px-4 py-3"
    >
      <button
        type="button"
        class="h-fit shrink-0 rounded-full"
        aria-label={props.quip.author.name}
        onClick={openProfile}
      >
        <QuipAvatar
          name={props.quip.author.name}
          url={props.quip.author.avatarUrl}
        />
      </button>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex min-w-0 items-baseline gap-1.5 text-sm">
          <button
            type="button"
            class="truncate font-semibold text-ink hover:underline"
            onClick={openProfile}
          >
            {props.quip.author.name}
          </button>
          <span class="truncate text-ink-muted">
            @{props.quip.author.handle}
          </span>
          <span class="shrink-0 text-ink-muted">
            · {quipAge(props.quip.createdAt, Date.now(), formatLocale())}
          </span>
        </div>
        <Show when={props.showReplyingTo && props.quip.parentId}>
          <p class="text-ink-muted text-xs">{t('quips.replyingTo')}</p>
        </Show>
        <Show
          when={!props.focused}
          fallback={
            <p class="whitespace-pre-wrap break-words text-ink text-lg">
              {props.quip.body}
            </p>
          }
        >
          <button
            type="button"
            data-testid="quip-body"
            class="whitespace-pre-wrap break-words text-left text-[15px] text-ink"
            onClick={openThread}
          >
            {props.quip.body}
          </button>
        </Show>
        <div class="-ml-2 flex items-center gap-4 text-ink-muted">
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('quips.reply')}
            onClick={openThread}
          >
            <ChatIcon class="size-4" />
            <span class="tabular-nums">{props.quip.replyCount || ''}</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            class={props.quip.likedByMe ? 'text-accent' : undefined}
            aria-label={
              props.quip.likedByMe ? t('quips.unlike') : t('quips.like')
            }
            aria-pressed={props.quip.likedByMe}
            disabled={like.isPending}
            onClick={() =>
              like.mutate(
                { id: props.quip.id, liked: !props.quip.likedByMe },
                { onError: failed }
              )
            }
          >
            <Show
              when={props.quip.likedByMe}
              fallback={<HeartIcon class="size-4" />}
            >
              <HeartFillIcon class="size-4" />
            </Show>
            <span class="tabular-nums">{props.quip.likeCount || ''}</span>
          </Button>
          <Show when={props.quip.isMine}>
            <Show
              when={confirming()}
              fallback={
                <Button
                  size="sm"
                  variant="ghost"
                  class="ml-auto"
                  aria-label={t('quips.delete')}
                  onClick={() => setConfirming(true)}
                >
                  <TrashIcon class="size-4" />
                </Button>
              }
            >
              <div class="ml-auto flex items-center gap-2 text-xs">
                <span>{t('quips.deleteConfirm')}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirming(false)}
                >
                  {t('quips.cancel')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  class="text-failure"
                  disabled={remove.isPending}
                  onClick={() =>
                    remove.mutate(props.quip.id, {
                      onSuccess: () => props.onDeleted?.(),
                      onError: failed,
                    })
                  }
                >
                  {t('quips.delete')}
                </Button>
              </div>
            </Show>
          </Show>
        </div>
      </div>
    </article>
  );
}
