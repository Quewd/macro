import { CopyButton } from '@ui';
import { CopyIcon } from '@ui/icons';

/** Keeps clipboard feedback local to the file whose path was copied. */
export function CopyFilePathButton(props: {
  path: string;
  onCopy: (path: string) => Promise<boolean>;
}) {
  return (
    <CopyButton
      variant="ghost"
      size="icon-sm"
      tooltip="Copy path"
      aria-label="Copy path"
      class="motion-safe:transition-transform motion-safe:duration-150 motion-safe:active:scale-95"
      onClick={() => props.onCopy(props.path)}
      icon={
        <CopyIcon class="size-3.5 touch:size-6 shrink-0 pointer-events-none" />
      }
    />
  );
}
