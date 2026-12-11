import '@app/index.css';
import { ActionItem } from '@app/features/settings/TeamSidebarAction';
import RobotIcon from '@icon/system/regular/robot.svg';
import UserPlusIcon from '@icon/system/regular/user-plus.svg';
import { render } from 'solid-js/web';

// The top of the Settings sidebar: "Invite your team" and "Invite agents"
// with their gradient. `?theme=light` draws the light sidebar.
if (new URLSearchParams(window.location.search).get('theme') === 'light')
  document.documentElement.dataset.themeLight = 'true';

render(
  () => (
    <div class="min-h-screen bg-page p-6 text-ink">
      <aside
        data-panel="settings"
        class="flex w-[300px] flex-col gap-(--sidebar-row-gap) bg-panel p-(--sidebar-gutter)"
      >
        <ActionItem
          icon={UserPlusIcon}
          label="Invite your team"
          gradient
          onPress={() => {}}
        />
        <ActionItem
          icon={RobotIcon}
          label="Invite agents"
          gradient
          onPress={() => {}}
        />
      </aside>
    </div>
  ),
  document.getElementById('root')!
);
