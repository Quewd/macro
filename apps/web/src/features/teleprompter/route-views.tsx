import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { TeleprompterPage } from './views/teleprompter-page';

export const TeleprompterRouteView = withAuth(() => <TeleprompterPage />);
