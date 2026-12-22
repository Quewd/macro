import { formatLocale, t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { toast } from '@core/component/Toast/Toast';
import FlagIcon from '@icon/system/regular/flag.svg';
import HeartIcon from '@icon/system/regular/heart.svg';
import ProhibitIcon from '@icon/system/regular/prohibit.svg';
import QuotesIcon from '@icon/system/regular/quotes.svg';
import RepeatIcon from '@icon/system/regular/repeat.svg';
import SpeakerSlashIcon from '@icon/system/regular/speaker-slash.svg';
import HeartFillIcon from '@phosphor-fill/heart-fill.svg';
import {
  useBlockMutation,
  useDeleteQuipMutation,
  useLikeQuipMutation,
  useMuteMutation,
  useReportMutation,
  useRepostMutation,
} from '@queries/quips/quips';
import type { Quip } from '@queries/quips/types';
import { Button, Dropdown } from '@ui';
import { ChatIcon, MoreIcon as DotsIcon, PinIcon, TrashIcon } from '@ui/icons';
import { createSignal, For, Show } from 'solid-js';
import { match } from 'ts-pattern';
import { failureKey } from '../core/errors';
import { quipAge, shownHandle } from '../core/format';
import { isEmptyBody } from '../core/text';
import { setQuipsHomeView } from '../core/view-state';
import { profileContent, quipContent } from '../navigation';
import { useQuipName } from '../primitives/own-name';
import { AuthorAvatar } from './quip-avatar';
import { QuipBody } from './quip-body';
import { QuipComposer } from './quip-composer';
import { QuipMedia } from './quip-media';
import { QuoteEmbed } from './quote-embed';
import { OriginPanel, SourceLabelChip, SourceMark } from './source-label';

/** One quip: who, when, what, and what you can do with it. */
const REPORT_REASONS = ['spam', 'abuse', 'other'] as const;

const reasonLabel = (reason: (typeof REPORT_REASONS)[number]) =>
  match(reason)
    .with('spam', () => t('quips.reasonSpam'))
    .with('abuse', () => t('quips.reasonAbuse'))
    .with('other', () => t('quips.reasonOther'))
    .exhaustive();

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
  const repost = useRepostMutation();
  const report = useReportMutation();
  const mute = useMuteMutation();
  const block = useBlockMutation();
  const [asking, setAsking] = createSignal<
    'delete' | 'block' | 'report' | null
  >(null);
  const [quoting, setQuoting] = createSignal(false);
  const openThread = () =>
    panel.handle.replace({ next: quipContent(props.quip.id) });
  const quipName = useQuipName();
  const authorName = () => quipName(props.quip.author.name, props.quip.isMine);
  const openProfile = () =>
    panel.handle.replace({ next: profileContent(props.quip.author.handle) });
  const openHandle = (handle: string) =>
    panel.handle.replace({ next: profileContent(handle) });
  const openTag = (tag: string) => {
    setQuipsHomeView({ kind: 'tag', tag });
    panel.handle.replace({ next: { type: 'component', id: 'quips' } });
  };
  const failed = (error?: unknown) =>
    toast.failure(t(failureKey(error, 'quips.actionFailed')));
  const text = () => !isEmptyBody(props.quip.body);

  return (
    <article
      data-testid="quip"
      class="flex flex-col border-edge-muted border-b px-4 py-3"
    >
      <Show when={props.quip.pinned}>
        <p class="mb-1 flex items-center gap-1.5 pl-12 text-ink-muted text-xs">
          <PinIcon class="size-3.5" />
          {t('quips.pinned')}
        </p>
      </Show>
      <Show when={props.quip.repostedBy}>
        {(by) => (
          <p
            data-testid="quip-reposted-by"
            class="mb-1 flex items-center gap-1.5 pl-12 text-ink-muted text-xs"
          >
            <RepeatIcon class="size-3.5" />
            {by().name} {t('quips.reposted')}
          </p>
        )}
      </Show>
      <div class="flex gap-3">
        <button
          type="button"
          class="relative h-fit shrink-0 rounded-full"
          aria-label={authorName()}
          onClick={openProfile}
        >
          <AuthorAvatar author={{ ...props.quip.author, name: authorName() }} />
          <Show when={props.quip.author.source}>
            {(source) => <SourceMark source={source()} />}
          </Show>
        </button>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <div class="flex min-w-0 items-baseline gap-1.5 text-sm">
            <button
              type="button"
              class="truncate font-semibold text-ink hover:underline"
              onClick={openProfile}
            >
              {authorName()}
            </button>
            <Show when={props.quip.author.official}>
              <span
                data-testid="quip-official"
                class="shrink-0 rounded-full bg-accent px-1.5 text-[10px] text-accent-contrast leading-4"
              >
                {t('quips.official')}
              </span>
            </Show>
            <Show when={shownHandle(props.quip.author.handle)}>
              {(handle) => (
                <span class="truncate text-ink-muted">{handle()}</span>
              )}
            </Show>
            <span class="shrink-0 text-ink-muted">
              · {quipAge(props.quip.createdAt, Date.now(), formatLocale())}
            </span>
            <Dropdown placement="bottom-end">
              <Dropdown.Trigger
                variant="ghost"
                size="icon-sm"
                class="ml-auto self-center text-ink-muted"
                aria-label={t('quips.more')}
                data-testid="quip-more"
              >
                <DotsIcon class="size-4 pointer-events-none" />
              </Dropdown.Trigger>
              <Dropdown.Content class="min-w-48">
                <Dropdown.Group>
                  <Show
                    when={props.quip.isMine}
                    fallback={
                      <>
                        <Dropdown.Item
                          onSelect={() =>
                            mute.mutate(
                              {
                                handle: props.quip.author.handle,
                                muted: true,
                              },
                              { onError: failed }
                            )
                          }
                        >
                          <SpeakerSlashIcon class="size-4" />
                          <Dropdown.ItemLabel>
                            {t('quips.mute')}
                          </Dropdown.ItemLabel>
                        </Dropdown.Item>
                        <Dropdown.Item onSelect={() => setAsking('block')}>
                          <ProhibitIcon class="size-4" />
                          <Dropdown.ItemLabel>
                            {t('quips.block')}
                          </Dropdown.ItemLabel>
                        </Dropdown.Item>
                        <Dropdown.Item onSelect={() => setAsking('report')}>
                          <FlagIcon class="size-4" />
                          <Dropdown.ItemLabel>
                            {t('quips.report')}
                          </Dropdown.ItemLabel>
                        </Dropdown.Item>
                      </>
                    }
                  >
                    <Dropdown.Item onSelect={() => setAsking('delete')}>
                      <TrashIcon class="size-4" />
                      <Dropdown.ItemLabel>
                        {t('quips.delete')}
                      </Dropdown.ItemLabel>
                    </Dropdown.Item>
                  </Show>
                </Dropdown.Group>
              </Dropdown.Content>
            </Dropdown>
          </div>
          <Show when={props.quip.author.source}>
            {(source) => <SourceLabelChip source={source()} />}
          </Show>
          <Show when={props.showReplyingTo && props.quip.parentId}>
            <p class="text-ink-muted text-xs">{t('quips.replyingTo')}</p>
          </Show>
          <Show when={text()}>
            <Show
              when={!props.focused}
              fallback={
                <QuipBody
                  body={props.quip.body}
                  class="text-ink text-lg"
                  onTag={openTag}
                  onMention={openHandle}
                />
              }
            >
              <div
                data-testid="quip-body"
                class="text-left text-[15px] text-ink"
                onClick={openThread}
              >
                <QuipBody
                  body={props.quip.body}
                  onTag={openTag}
                  onMention={openHandle}
                />
              </div>
            </Show>
          </Show>
          <QuipMedia media={props.quip.media} />
          <Show when={props.quip.origin}>
            {(origin) => (
              <OriginPanel
                origin={origin()}
                site={props.quip.author.source?.platformName ?? ''}
              />
            )}
          </Show>
          <Show when={props.quip.quote}>
            {(quote) => <QuoteEmbed quote={quote()} link />}
          </Show>
          <Show when={asking() === 'delete'}>
            <div class="flex items-center gap-2 text-xs">
              <span>{t('quips.deleteConfirm')}</span>
              <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                {t('quips.cancel')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                class="text-failure"
                data-testid="quip-delete-confirm"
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
          <Show when={asking() === 'block'}>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span>
                {t('quips.blockConfirm', {
                  handle: props.quip.author.handle,
                })}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                {t('quips.cancel')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                class="text-failure"
                data-testid="quip-block-confirm"
                disabled={block.isPending}
                onClick={() =>
                  block.mutate(
                    { handle: props.quip.author.handle, blocked: true },
                    { onSuccess: () => setAsking(null), onError: failed }
                  )
                }
              >
                {t('quips.block')}
              </Button>
            </div>
          </Show>
          <Show when={asking() === 'report'}>
            <div class="flex flex-wrap items-center gap-2 text-xs">
              <span>{t('quips.reportWhy')}</span>
              <For each={REPORT_REASONS}>
                {(reason) => (
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid={`quip-report-${reason}`}
                    disabled={report.isPending}
                    onClick={() =>
                      report.mutate(
                        { id: props.quip.id, reason },
                        {
                          onSuccess: () => {
                            setAsking(null);
                            toast.alert(t('quips.reportSent'));
                          },
                          onError: failed,
                        }
                      )
                    }
                  >
                    {reasonLabel(reason)}
                  </Button>
                )}
              </For>
              <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
                {t('quips.cancel')}
              </Button>
            </div>
          </Show>
          <div class="-ml-2 flex items-center gap-2 text-ink-muted">
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('quips.reply')}
              onClick={openThread}
            >
              <ChatIcon class="size-4" />
              <span class="tabular-nums">{props.quip.replyCount || ''}</span>
            </Button>
            <Show when={!props.quip.parentId}>
              <Dropdown placement="bottom-start">
                <Dropdown.Trigger
                  variant="ghost"
                  size="sm"
                  class={props.quip.repostedByMe ? 'text-accent' : undefined}
                  aria-label={t('quips.repost')}
                  data-testid="quip-repost"
                >
                  <RepeatIcon class="size-4 pointer-events-none" />
                  <span class="tabular-nums">
                    {props.quip.repostCount || ''}
                  </span>
                </Dropdown.Trigger>
                <Dropdown.Content class="min-w-44">
                  <Dropdown.Group>
                    <Dropdown.Item
                      data-testid="quip-repost-toggle"
                      onSelect={() =>
                        repost.mutate(
                          {
                            id: props.quip.id,
                            reposted: !props.quip.repostedByMe,
                          },
                          { onError: failed }
                        )
                      }
                    >
                      <RepeatIcon class="size-4" />
                      <Dropdown.ItemLabel>
                        {props.quip.repostedByMe
                          ? t('quips.undoRepost')
                          : t('quips.repost')}
                      </Dropdown.ItemLabel>
                    </Dropdown.Item>
                    <Dropdown.Item
                      data-testid="quip-quote-action"
                      onSelect={() => setQuoting(true)}
                    >
                      <QuotesIcon class="size-4" />
                      <Dropdown.ItemLabel>
                        {t('quips.quote')}
                      </Dropdown.ItemLabel>
                    </Dropdown.Item>
                  </Dropdown.Group>
                </Dropdown.Content>
              </Dropdown>
            </Show>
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
          </div>
        </div>
      </div>
      <Show when={quoting()}>
        <div class="mt-2 rounded-xl border border-edge-muted">
          <QuipComposer
            quote={props.quip}
            autofocus
            onPosted={() => setQuoting(false)}
          />
        </div>
      </Show>
    </article>
  );
}
