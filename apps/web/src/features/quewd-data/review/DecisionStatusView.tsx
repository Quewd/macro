import { t } from '@app/lib/i18n';
import ReviseIcon from '@phosphor/arrow-counter-clockwise.svg';
import CheckIcon from '@phosphor/check.svg';
import { Badge } from '@ui';
import { Match, Show, Switch } from 'solid-js';
import type { DecisionStatus } from './model';

/**
 * Where a video stands with its client, the same on the client's link page
 * and the owner's review page: who approved or asked for changes, and what
 * they said.
 */
export function DecisionStatusView(props: {
  status: DecisionStatus;
  /** Prefix of the test ids (`<prefix>-approved`, `-revisions`, `-note`). */
  testId: string;
}) {
  const approved = () => {
    const s = props.status;
    return s.kind === 'approved' ? s : undefined;
  };
  const revisions = () => {
    const s = props.status;
    return s.kind === 'revisions' ? s : undefined;
  };
  const note = () => approved()?.note ?? revisions()?.note ?? '';
  return (
    <Show when={props.status.kind !== 'open'}>
      <div class="flex min-w-0 flex-col gap-2">
        <Switch>
          <Match when={approved()}>
            {(s) => (
              <Badge
                variant="success"
                class="self-start"
                data-testid={`${props.testId}-approved`}
              >
                <CheckIcon class="size-3.5" aria-hidden="true" />
                {t('publicSite.share_approvedBy', { name: s().by })}
              </Badge>
            )}
          </Match>
          <Match when={revisions()}>
            {(s) => (
              <Badge
                variant="outline"
                class="self-start"
                data-testid={`${props.testId}-revisions`}
              >
                <ReviseIcon class="size-3.5" aria-hidden="true" />
                {t('publicSite.share_revisionsBy', {
                  name: s().by,
                  count: s().round,
                })}
              </Badge>
            )}
          </Match>
        </Switch>
        <Show when={note()}>
          <p
            class="whitespace-pre-wrap break-words text-ink text-sm"
            data-testid={`${props.testId}-note`}
          >
            {note()}
          </p>
        </Show>
      </div>
    </Show>
  );
}
