import { t } from '@app/lib/i18n';
import { useRouteParams } from '@app/lib/split-router';
import { quipRoute, quipsPersonRoute } from '@app/routes/routes';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { Show } from 'solid-js';
import { FeedView } from './views/feed-view';
import { ProfileView } from './views/profile-view';
import { ThreadView } from './views/thread-view';

export const QuipsRouteView = withAuth(() => {
  useSplitDisplayName(() => t('quips.title'));
  return <FeedView />;
});

export const QuipsPersonView = withAuth((props: { who: string }) => {
  useSplitDisplayName(() => t('quips.title'));
  return (
    <Show when={props.who} keyed>
      {(who) => <ProfileView who={who} />}
    </Show>
  );
});

export const QuipsPostView = withAuth((props: { quipId: string }) => {
  useSplitDisplayName(() => t('quips.title'));
  return (
    <Show when={props.quipId} keyed>
      {(quipId) => <ThreadView quipId={quipId} />}
    </Show>
  );
});

export function QuipsPersonRouteView() {
  const params = useRouteParams(quipsPersonRoute);
  return <QuipsPersonView who={params.who ?? ''} />;
}

export function QuipsPostRouteView() {
  const params = useRouteParams(quipRoute);
  return <QuipsPostView quipId={params.quipId ?? ''} />;
}
