import type { QuipAuthor } from '@queries/quips/types';
import { Avatar } from '@ui/components/Avatar';
import { initials } from '../core/format';
import { authorPicture } from '../core/media';

export function QuipAvatar(props: {
  name: string;
  url: string | null;
  class?: string;
}) {
  return (
    <Avatar size="fill" class={props.class ?? 'size-10'}>
      <Avatar.Image src={props.url ?? ''} alt="" />
      <Avatar.Fallback>{initials(props.name)}</Avatar.Fallback>
    </Avatar>
  );
}

/** The avatar of someone in a list. */
export function AuthorAvatar(props: { author: QuipAuthor; class?: string }) {
  return (
    <QuipAvatar
      name={props.author.name}
      url={authorPicture(props.author)}
      class={props.class}
    />
  );
}
