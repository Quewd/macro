import type { IUser } from '@core/user/types';
import type { Bot } from '@service-storage/generated/schemas/bot';

/**
 * A bot as an `@`-mention entry. `email` carries the display name so persisted
 * mentions render as "@BotName"; the handle Settings shows ("@pongtest") is a
 * search alias, because a handle has no spaces and so never matches a display
 * name like "Pong Test".
 */
export function botMentionUser(bot: Bot, offline: boolean): IUser {
  return {
    id: `bot|${bot.id}`,
    name: bot.name,
    email: bot.name,
    photoUrl: bot.avatar_url ?? undefined,
    offline: offline || undefined,
    searchAliases: bot.handle ? [bot.handle] : undefined,
  };
}
