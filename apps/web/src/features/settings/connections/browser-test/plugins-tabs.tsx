// The Integrations page's real tab strip and an on switch, as the page lays
// them out; no network.
import '@app/index.css';
import { applyTheme } from '@app/features/theme/utils/themeUtils';
import { ToggleSwitch } from '@ui';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { PluginsTabs } from '../plugins-tabs';

applyTheme(
  new URLSearchParams(location.search).get('theme') === 'light'
    ? 'Quewd Light'
    : 'Quewd Dark'
);

function Fixture() {
  const [tab, setTab] = createSignal<
    'plugins' | 'apps' | 'mcps' | 'skills' | 'prompts'
  >('plugins');
  return (
    <div class="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <PluginsTabs
        label="Integrations"
        value={tab()}
        onChange={setTab}
        tabs={[
          { value: 'plugins', label: 'Plugins', count: 4 },
          { value: 'apps', label: 'Apps', count: 2 },
          { value: 'mcps', label: 'MCPs', count: 1 },
          { value: 'skills', label: 'Skills', count: 12 },
          { value: 'prompts', label: 'Prompts' },
        ]}
      >
        <PluginsTabs.Panel value="plugins">
          <div class="flex items-center justify-between py-2 text-sm">
            <span>GitHub</span>
            <ToggleSwitch checked label="On" data-testid="toggle-on" />
          </div>
        </PluginsTabs.Panel>
        <PluginsTabs.Panel value="prompts">
          <p data-testid="prompts-panel">Prompts panel</p>
        </PluginsTabs.Panel>
      </PluginsTabs>
    </div>
  );
}

render(() => <Fixture />, document.getElementById('root')!);
