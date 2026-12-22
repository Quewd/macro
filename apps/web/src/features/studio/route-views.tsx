import { useRouteParams } from '@app/lib/split-router';
import { studioToolRoute } from '@app/routes/routes';
import { withAuth } from '@components/app/split-layout/split-router/app-route-shell';
import { Match, Switch } from 'solid-js';
import { shownTool, studioLanding } from './core/tools';
import { StudioHubPage } from './views/studio-hub-page';
import { StudioToolPage } from './views/studio-tool-page';

/** `/app/studio`: the one working tool itself, or the hub once two work. */
export const StudioRouteView = withAuth(() => {
  const landing = studioLanding();
  return (
    <Switch>
      <Match when={landing.kind === 'tool' && landing}>
        {(only) => <StudioToolPage tool={only().tool} />}
      </Match>
      <Match when={landing.kind === 'hub'}>
        <StudioHubPage />
      </Match>
    </Switch>
  );
});

/** `/app/studio/:tool`: that tool when it works, else a tool that does. */
export const StudioToolRouteView = withAuth(() => {
  const params = useRouteParams(studioToolRoute);
  return (
    <Switch fallback={<StudioHubPage />}>
      <Match when={shownTool(params.tool)}>
        {(tool) => <StudioToolPage tool={tool()} />}
      </Match>
    </Switch>
  );
});
