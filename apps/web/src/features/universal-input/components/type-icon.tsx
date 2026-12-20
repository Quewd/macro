import Note from '@icon/system/regular/note.svg';
import {
  CalendarIcon as Calendar,
  EmailIcon as Email,
  ChatIcon as Message,
  SearchIcon as Search,
  AgentIcon as Sparkle,
  TaskIcon as Task,
} from '@ui/icons';
import { Dynamic } from 'solid-js/web';
import type { Intent } from '../core/input';

const icons = {
  ai: Sparkle,
  search: Search,
  note: Note,
  task: Task,
  email: Email,
  message: Message,
  calendar: Calendar,
};

export function TypeIcon(props: {
  intent: Intent | undefined;
  class?: string;
}) {
  return (
    <Dynamic
      component={icons[props.intent ?? 'ai']}
      class={props.class}
      aria-hidden="true"
    />
  );
}
