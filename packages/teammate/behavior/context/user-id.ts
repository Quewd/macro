import { z } from 'zod';

/** How Quewd writes a user's id ahead of its email; a bot is `bot|<uuid>` instead. */
export const userIdPrefix = 'macro|';

/** How Quewd writes a bot's id ahead of its uuid. */
export const botIdPrefix = 'bot|';

/**
 * A Quewd user's id, `macro|<email>`, as the SDK reads a principal: the
 * prefix and something after it. `|` is legal in an email, so
 * `macro|bot|ada@example.com` is a user.
 */
export const QuewdUserId = z
  .string()
  .regex(/^macro\|\S+$/, `must start with "${userIdPrefix}" and name a user`)
  .brand<'QuewdUserId'>();
export type QuewdUserId = z.infer<typeof QuewdUserId>;

/** `text` as a Quewd user id, or a throw naming `field`, e.g. `userId: must start with "macro|" and name a user`. */
export const parseUserId = (text: string, field: string): QuewdUserId => {
  const parsed = QuewdUserId.safeParse(text);
  if (!parsed.success)
    throw new Error(
      `${field}: must start with "${userIdPrefix}" and name a user`
    );
  return parsed.data;
};

/** Whether `id` is a bot's, `bot|<uuid>`. `macro|bot|ada@example.com` is a user. */
export const isBotId = (id: string): boolean => id.startsWith(botIdPrefix);

/** The id Quewd gives the user signed in as `email`, or a throw naming `field`. */
export const userIdOf = (email: string, field: string): QuewdUserId =>
  parseUserId(`${userIdPrefix}${email}`, field);

/** The email a Quewd user id is of; any other id as it is. */
export const emailOf = (id: string): string =>
  id.startsWith(userIdPrefix) ? id.slice(userIdPrefix.length) : id;
