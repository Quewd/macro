import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { useUserId } from '@core/context/user';
import { createStaticFile } from '@core/util/create';
import { openFilePicker } from '@core/util/filePicker';
import {
  usePostQuipMutation,
  useQuipsProfileQuery,
} from '@queries/quips/quips';
import type { Quip, QuipMedia } from '@queries/quips/types';
import { Button } from '@ui/components/Button';
import { ImageIcon, CloseIcon as XIcon } from '@ui/icons';
import { createSignal, For, Match, onCleanup, Show, Switch } from 'solid-js';
import { failureKey } from '../core/errors';
import { MAX_QUIP, quipLength } from '../core/format';
import { authorPicture } from '../core/media';
import { createCommunityRulesGate } from '../primitives/create-community-rules-gate';
import { useQuipName } from '../primitives/own-name';
import { CommunityRulesDialog } from './community-rules-dialog';
import { QuipAvatar } from './quip-avatar';
import { QuoteEmbed } from './quote-embed';

type Attachment = {
  key: string;
  kind: 'image' | 'video';
  preview: string;
  fileId?: string;
  failed?: boolean;
};

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 16 * 1000 * 1000;
const MAX_VIDEO_BYTES = 150 * 1000 * 1000;

export function QuipComposer(props: {
  parentId?: string;
  /** Quote this quip instead of starting from nothing. */
  quote?: Quip;
  autofocus?: boolean;
  onPosted?: () => void;
}) {
  const post = usePostQuipMutation();
  const userId = useUserId();
  const rules = createCommunityRulesGate(() => userId() ?? '');
  const me = useQuipsProfileQuery(() => 'me');
  const quipName = useQuipName();
  const [body, setBody] = createSignal('');
  const [attachments, setAttachments] = createSignal<Attachment[]>([]);
  const left = () => MAX_QUIP - quipLength(body());
  const uploading = () => attachments().some((a) => !a.fileId && !a.failed);
  const media = (): QuipMedia[] =>
    attachments().flatMap((a) =>
      a.fileId ? [{ kind: a.kind, fileId: a.fileId }] : []
    );
  const hasContent = () =>
    quipLength(body()) > 0 || media().length > 0 || !!props.quote;
  const ready = () =>
    hasContent() && left() >= 0 && !post.isPending && !uploading();
  const hasVideo = () => attachments().some((a) => a.kind === 'video');
  const full = () => hasVideo() || attachments().length >= MAX_IMAGES;

  onCleanup(() => {
    for (const a of attachments()) URL.revokeObjectURL(a.preview);
  });

  const upload = async (file: File) => {
    const kind = file.type.startsWith('video/') ? 'video' : 'image';
    if (!file.type.startsWith('video/') && !file.type.startsWith('image/')) {
      toast.failure(t('quips.mediaTypeRefused'));
      return;
    }
    if (file.size > (kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES)) {
      toast.failure(t('quips.mediaTooBig'));
      return;
    }
    if (kind === 'video' && attachments().length > 0) {
      toast.failure(t('quips.mediaLimit'));
      return;
    }
    if (hasVideo() || attachments().length >= MAX_IMAGES) {
      toast.failure(t('quips.mediaLimit'));
      return;
    }
    const item: Attachment = {
      key: crypto.randomUUID(),
      kind,
      preview: URL.createObjectURL(file),
    };
    setAttachments((all) => [...all, item]);
    try {
      const fileId = await createStaticFile(file);
      setAttachments((all) =>
        all.map((a) => (a.key === item.key ? { ...a, fileId } : a))
      );
    } catch {
      setAttachments((all) =>
        all.map((a) => (a.key === item.key ? { ...a, failed: true } : a))
      );
      toast.failure(t('quips.mediaFailed'));
    }
  };

  const pick = () =>
    openFilePicker(
      { acceptedMimeTypes: ['image/*', 'video/*'], multiple: true },
      async (files) => {
        for (const file of files) await upload(file);
      }
    );

  const remove = (key: string) =>
    setAttachments((all) => all.filter((a) => a.key !== key));

  const submit = () => {
    if (!ready()) return;
    rules.guard(send);
  };

  const send = () => {
    if (!ready()) return;
    const sent = body();
    const sentMedia = media();
    post.mutate(
      {
        body: sent,
        parentId: props.parentId,
        quoteId: props.quote?.id,
        media: sentMedia.length ? sentMedia : undefined,
      },
      {
        // Text typed while it was sending stays.
        onSuccess: () => {
          if (body() === sent) setBody('');
          setAttachments([]);
          props.onPosted?.();
        },
        onError: (error) =>
          toast.failure(t(failureKey(error, 'quips.postFailed'))),
      }
    );
  };

  return (
    <div class="flex gap-3 border-edge-muted border-b px-4 py-3">
      <CommunityRulesDialog gate={rules} />
      <QuipAvatar
        name={me.isSuccess ? quipName(me.data.name, me.data.isMe) : ''}
        url={me.isSuccess ? authorPicture(me.data) : null}
        class="size-10 shrink-0"
      />
      <div class="flex min-w-0 flex-1 flex-col gap-2">
        <textarea
          data-testid="quip-composer"
          class="field-sizing-content max-h-60 min-h-12 w-full resize-none bg-transparent pt-2 text-base text-ink outline-none placeholder:text-ink-extra-muted"
          rows={2}
          aria-label={t('quips.composerLabel')}
          placeholder={
            props.parentId
              ? t('quips.replyPlaceholder')
              : props.quote
                ? t('quips.quotePlaceholder')
                : t('quips.composerPlaceholder')
          }
          ref={(el) => {
            if (props.autofocus) queueMicrotask(() => el.focus());
          }}
          value={body()}
          onInput={(event) => setBody(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <Show when={attachments().length > 0}>
          <div
            data-testid="quip-attachments"
            class="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
          >
            <For each={attachments()}>
              {(item) => (
                <div class="relative aspect-square overflow-hidden rounded-lg border border-edge-muted bg-surface">
                  <Switch>
                    <Match when={item.kind === 'video'}>
                      <video
                        class="size-full object-cover"
                        src={item.preview}
                        muted
                        playsinline
                      />
                    </Match>
                    <Match when={item.kind === 'image'}>
                      <img
                        class="size-full object-cover"
                        src={item.preview}
                        alt=""
                      />
                    </Match>
                  </Switch>
                  <Show when={!item.fileId && !item.failed}>
                    <div class="absolute inset-0 flex items-center justify-center bg-scrim/50 text-on-accent text-xs">
                      {t('quips.uploading')}
                    </div>
                  </Show>
                  <Show when={item.failed}>
                    <div class="absolute inset-0 flex items-center justify-center bg-scrim/60 text-failure-ink text-xs">
                      {t('quips.mediaFailed')}
                    </div>
                  </Show>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    class="absolute top-1 right-1 bg-scrim/60 text-on-accent"
                    aria-label={t('quips.removeMedia')}
                    onClick={() => remove(item.key)}
                  >
                    <XIcon class="size-3.5" />
                  </Button>
                </div>
              )}
            </For>
          </div>
        </Show>
        <Show when={props.quote}>
          {(quote) => (
            <QuoteEmbed
              quote={{
                id: quote().id,
                body: quote().body,
                createdAt: quote().createdAt,
                author: quote().author,
                media: quote().media,
              }}
            />
          )}
        </Show>
        <div class="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon-sm"
            class="text-accent"
            data-testid="quip-attach"
            aria-label={t('quips.addMedia')}
            disabled={full()}
            onClick={pick}
          >
            <ImageIcon class="size-5" />
          </Button>
          <span
            class={`ml-auto text-xs tabular-nums ${left() < 0 ? 'text-failure' : left() < 20 ? 'text-ink' : 'text-ink-muted'}`}
          >
            {left()}
          </span>
          <Button
            variant="accent"
            size="sm"
            data-testid="quip-post"
            disabled={!ready()}
            onClick={submit}
          >
            {props.parentId ? t('quips.reply') : t('quips.post')}
          </Button>
        </div>
      </div>
    </div>
  );
}
