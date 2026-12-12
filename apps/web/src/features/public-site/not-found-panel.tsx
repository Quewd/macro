import { t } from '@app/lib/i18n';
import { useNavigate } from '@solidjs/router';
import { EmptyStatePanel } from '@ui';

/** What a public address with nothing behind it shows, in V2's empty state. */
export function NotFoundPanel() {
  const navigate = useNavigate();
  return (
    <div class="px-4 py-20" data-testid="public-not-found">
      <EmptyStatePanel
        centered
        title={t('publicSite.notFound_title')}
        description={t('publicSite.notFound_body')}
        primaryAction={{
          label: t('publicSite.notFound_action'),
          onClick: () => navigate('/explore'),
        }}
      />
    </div>
  );
}
