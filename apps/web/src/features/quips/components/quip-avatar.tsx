import { Avatar } from '@ui/components/Avatar';
import { initials } from '../core/format';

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
