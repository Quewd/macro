import ClipboardText from '@icon/system/regular/clipboard-text.svg';
import Eye from '@icon/system/regular/eye.svg';
import GitMerge from '@icon/system/regular/git-merge.svg';
import Minus from '@icon/system/regular/minus.svg';
import PaperPlaneTilt from '@icon/system/regular/paper-plane-tilt.svg';
import SlidersHorizontal from '@icon/system/regular/sliders-horizontal.svg';
import Timer from '@icon/system/regular/timer.svg';
import UserMinus from '@icon/system/regular/user-minus.svg';
import {
  ChatIcon as ChatCircle,
  EditIcon as PencilSimple,
  CallIcon as Phone,
  NewIcon as Plus,
  TrashIcon as Trash,
  InviteIcon as UserPlus,
} from '@ui/icons';
import { Dynamic } from 'solid-js/web';
import type { ActivityAction } from '../core/event';

const GLYPHS = {
  created: Plus,
  'task-added': Plus,
  'task-removed': Minus,
  edited: PencilSimple,
  opened: Eye,
  deleted: Trash,
  messaged: ChatCircle,
  'email-sent': PaperPlaneTilt,
  'property-changed': SlidersHorizontal,
  'participant-added': UserPlus,
  'participant-removed': UserMinus,
  'call-started': Phone,
  responded: ClipboardText,
  'time-logged': Timer,
  'record-merged': GitMerge,
  unknown: PencilSimple,
} as const;

/** A small icon for the kind of action, for glyph-led activity rows. */
export function ActionGlyph(props: { action: ActivityAction; class?: string }) {
  return (
    <Dynamic
      component={GLYPHS[props.action.kind]}
      class={props.class ?? 'size-3'}
    />
  );
}
