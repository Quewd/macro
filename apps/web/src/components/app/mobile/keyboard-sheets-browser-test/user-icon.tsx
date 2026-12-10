/** Stand-in for the account avatar: the person's initial on the accent. */
export function UserIcon(props: { id: string }) {
  const initial = () => (props.id.split('|')[1] ?? props.id).charAt(0);
  return (
    <div class="flex size-full items-center justify-center rounded-full bg-accent text-sm font-semibold text-page uppercase">
      {initial()}
    </div>
  );
}
