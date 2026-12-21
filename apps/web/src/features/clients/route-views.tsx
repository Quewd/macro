import { useRouteParams } from '@app/lib/split-router';
import { clientRoute } from '@app/routes/routes';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { ClientPage } from './views/client-page';
import { ClientsPage } from './views/clients-page';

export const ClientsRouteView = withAuth(() => <ClientsPage />);

export const ClientRouteView = withAuth(() => {
  const params = useRouteParams(clientRoute);
  return <ClientPage brandId={params.brandId} />;
});
