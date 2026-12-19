import { t } from '@app/lib/i18n';
import { useNavigate } from '@solidjs/router';
import { EmptyStatePanel } from '@ui';

/**
 * What a public address with nothing behind it shows, in V2's empty state.
 * `home` leads home (the 404 page) instead of to Explore.
 */
export function NotFoundPanel(props: { home?: boolean }) {
  const navigate = useNavigate();
  return (
    <div class="px-4 py-20" data-testid="public-not-found">
      <EmptyStatePanel
        centered
        title={t('publicSite.notFound_title')}
        description={t('publicSite.notFound_body')}
        primaryAction={
          props.home
            ? {
                label: t('publicSite.notFound_home'),
                onClick: () => navigate('/'),
              }
            : {
                label: t('publicSite.notFound_action'),
                onClick: () => navigate('/explore'),
              }
        }
      />
    </div>
  );
}
