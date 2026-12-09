import type { CreatableBlock } from '@app/features/command/types';
import { t } from '@app/lib/i18n';
import PaletteIcon from '@icon/system/regular/palette.svg';
import {
  DEFAULT_DESIGN_KIND,
  DEFAULT_DESIGN_SYSTEM,
  type DesignSelection,
} from '../core/catalog';

/**
 * The create menu's AI Design entry: the agent composer, in design mode with
 * the default template and design system. The person writes the brief and
 * picks the agent there, as for any conversation.
 */
export function createAiDesignCommand(actions: {
  open: (design: DesignSelection, newSplit: boolean) => void;
  close: () => void;
}): CreatableBlock {
  return {
    id: 'Design with AI',
    get label() {
      return t('create.aiDesignLabel');
    },
    icon: PaletteIcon,
    description: () => t('create.aiDesignDescription'),
    get launcherHint() {
      return t('create.aiDesignHint');
    },
    keywords: [
      'new',
      'create',
      'ai',
      'prototype',
      'landing',
      'deck',
      'page',
      'generate',
    ],
    blockName: 'agent',
    registrationType: 'add',
    runWithInputFocused: false,
    keyDownHandler: () => {
      actions.close();
      actions.open(
        { kind: DEFAULT_DESIGN_KIND, system: DEFAULT_DESIGN_SYSTEM },
        false
      );
      return true;
    },
  };
}
