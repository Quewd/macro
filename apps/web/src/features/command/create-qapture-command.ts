import RecordIcon from '@icon/system/regular/record.svg';
import type { CreatableBlock } from './types';

/**
 * Qapture in the create menu: closes the menu and shows the recorder's
 * options. It has no key of its own; the create menu's letters are taken.
 */
export function createQaptureCommand(actions: {
  open: () => void;
  close: () => void;
}): CreatableBlock {
  return {
    id: 'Qapture',
    label: 'Qapture',
    icon: RecordIcon,
    description: () => 'Record your screen',
    keywords: ['new', 'create', 'record', 'screen', 'recording', 'qapture'],
    blockName: 'video',
    registrationType: 'add',
    runWithInputFocused: false,
    keyDownHandler: () => {
      actions.close();
      actions.open();
      return true;
    },
  };
}
