import { t } from '@app/lib/i18n';
import { NotFoundPanel } from '../not-found-panel';
import { usePageTitle } from '../page-title';
import { PublicSitePage } from '../public-site-page';

/** The 404 page: what an address nothing handles shows, with a way home. */
export function PageNotFound() {
  usePageTitle(() => t('publicSite.notFound_title'));
  return (
    <PublicSitePage testId="page-not-found">
      <NotFoundPanel home />
    </PublicSitePage>
  );
}
