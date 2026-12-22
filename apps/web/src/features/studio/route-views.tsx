import { useRouteParams } from '@app/lib/split-router';
import { studioToolRoute } from '@app/routes/routes';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { StudioHubPage } from './views/studio-hub-page';
import { StudioToolPage } from './views/studio-tool-page';

export const StudioRouteView = withAuth(() => <StudioHubPage />);

export const StudioToolRouteView = withAuth(() => {
  const params = useRouteParams(studioToolRoute);
  return <StudioToolPage tool={params.tool} />;
});
