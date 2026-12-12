import { formatLocale } from '@app/lib/i18n';
import type { DateValue } from '@core/util/date';
import type { ChannelEntity } from '@entity';
import { differenceInCalendarDays } from 'date-fns';
import type { ChannelsGroup } from './types';

export function isDirectMessage(channel: ChannelEntity) {
  return channel.channelType === 'direct_message';
}

export function isTeamChannel(channel: ChannelEntity) {
  return channel.channelType === 'team';
}

export function channelGroup(channel: ChannelEntity): ChannelsGroup {
  if (isDirectMessage(channel)) return 'direct_messages';
  return isTeamChannel(channel) ? 'team_channels' : 'channels';
}

export function channelHasMessages(channel: ChannelEntity) {
  return Boolean(channel.latestRootMessage);
}

export function channelMentionsUser(
  channel: ChannelEntity,
  userId: string | undefined
) {
  if (!userId) return false;

  const normalizedUserId = userId.toLocaleLowerCase();
  return Boolean(
    channel.latestRootMessage?.mentions.some(
      (mention) => mention.toLocaleLowerCase() === normalizedUserId
    )
  );
}

export function channelInitials(name: string) {
  const words = name.replace(/^#+/, '').trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) return '?';

  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toLocaleUpperCase();
}

export function formatDetailedTimestamp(timestamp: DateValue) {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return String(timestamp);

  return date.toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

/**
 * When a conversation last moved, as a phone's inbox says it: the time today,
 * then "yesterday", the weekday this week, and the date before that.
 */
export function formatInboxTime(timestamp: DateValue, now = new Date()) {
  const date = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return String(timestamp);

  const days = differenceInCalendarDays(now, date);
  const locale = formatLocale();
  if (days <= 0) {
    return new Intl.DateTimeFormat(locale, { timeStyle: 'short' }).format(date);
  }
  if (days === 1) {
    const yesterday = new Intl.RelativeTimeFormat(locale, {
      numeric: 'auto',
    }).format(-1, 'day');
    return yesterday.charAt(0).toLocaleUpperCase(locale) + yesterday.slice(1);
  }
  if (days < 7) {
    return new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date);
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: 'short' }).format(date);
}
