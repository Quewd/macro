import ClockIcon from '@icon/system/regular/clock.svg';
import FocusIcon from '@icon/system/regular/crosshair.svg';
import PaperPlaneTiltIcon from '@icon/system/regular/paper-plane-tilt.svg';
import SpamIcon from '@icon/system/regular/prohibit.svg';
import UsersThreeIcon from '@icon/system/regular/users-three.svg';
import SignalIcon from '@icon/system/regular/wave-sine.svg';
import NoiseIcon from '@icon/system/regular/waveform.svg';
import {
  ArchiveIcon,
  NotificationsIcon as BellIcon,
  CalendarIcon as CalendarBlankIcon,
  EmailIcon as EnvelopeIcon,
  FileIcon,
  StarIcon,
  TrashIcon,
} from '@ui/icons';
import type { Component } from 'solid-js';
import type { EmailTab } from './tabs';

/** Each Email tab's icon, shared by the sidebar and the header's tabs. */
export const EMAIL_TAB_ICONS: Record<
  EmailTab,
  Component<{ class?: string }>
> = {
  important: SignalIcon,
  noise: NoiseIcon,
  favorites: StarIcon,
  sent: PaperPlaneTiltIcon,
  scheduled: ClockIcon,
  reminders: BellIcon,
  calendar: CalendarBlankIcon,
  drafts: FileIcon,
  shared: UsersThreeIcon,
  archived: ArchiveIcon,
  all: EnvelopeIcon,
  focus: FocusIcon,
  spam: SpamIcon,
  trash: TrashIcon,
};
