import { defineDoc } from '@app/features/ui-gallery/types';
import { Button } from './Button';
import { Popover } from './Popover';

// #region demo:panel
function PanelDemo() {
  return (
    <Popover placement="bottom-start">
      <Popover.Trigger as={Button} variant="secondary" size="md">
        Search options
      </Popover.Trigger>
      <Popover.Content class="flex w-72 flex-col gap-2 p-3">
        <span class="text-sm font-medium text-ink">Recent searches</span>
        <span class="text-xs text-ink-muted">
          Same chrome as Dropdown: click again or outside to close.
        </span>
      </Popover.Content>
    </Popover>
  );
}
// #endregion

export default defineDoc({
  name: 'Popover',
  category: 'Overlays',
  description:
    'A floating panel for anything that is not a list of actions (search suggestions, a small form, sliders). It paints the same `menu-panel` chrome as Dropdown, opens on a click, and closes on a second click, an outside click or Escape.',
  status: 'stable',
  import: "import { Popover } from '@ui';",
  exports: ['Popover'],
  propTypes: ['PopoverContentProps'],
  demos: [
    {
      id: 'panel',
      title: 'Floating panel',
      render: PanelDemo,
    },
  ],
});
