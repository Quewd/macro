import { t } from '@app/lib/i18n';
import { toast } from '@core/component/Toast/Toast';
import { usePostQuipMutation } from '@queries/quips/quips';
import { Button } from '@ui/components/Button';
import { createSignal } from 'solid-js';
import { MAX_QUIP, quipLength } from '../core/format';

export function QuipComposer(props: { parentId?: string }) {
  const post = usePostQuipMutation();
  const [body, setBody] = createSignal('');
  const left = () => MAX_QUIP - quipLength(body());
  const ready = () => quipLength(body()) > 0 && left() >= 0 && !post.isPending;
  const submit = () => {
    if (!ready()) return;
    const sent = body();
    post.mutate(
      { body: sent, parentId: props.parentId },
      {
        // Text typed while it was sending stays.
        onSuccess: () => {
          if (body() === sent) setBody('');
        },
        onError: () => toast.failure(t('quips.postFailed')),
      }
    );
  };

  return (
    <div class="flex flex-col gap-2 border-edge border-b px-4 py-3">
      <textarea
        data-testid="quip-composer"
        class="field-sizing-content max-h-60 min-h-16 w-full resize-none bg-transparent text-base text-ink outline-none placeholder:text-ink-extra-muted"
        rows={2}
        aria-label={t('quips.composerLabel')}
        placeholder={
          props.parentId
            ? t('quips.replyPlaceholder')
            : t('quips.composerPlaceholder')
        }
        value={body()}
        onInput={(event) => setBody(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            submit();
          }
        }}
      />
      <div class="flex items-center justify-end gap-3">
        <span
          class={`text-xs tabular-nums ${left() < 0 ? 'text-failure' : 'text-ink-muted'}`}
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
  );
}
