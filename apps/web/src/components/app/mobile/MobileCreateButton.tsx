import { NewIcon as CreateIcon } from '@ui/icons';
import { NEW_BUTTON, NEW_BUTTON_WRAP } from './new-button';

/** Shared labeled creation pill above the mobile navigation dock. */
export function MobileCreateButton(props: {
  label: string;
  ariaLabel?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <div class={NEW_BUTTON_WRAP}>
      <button
        type="button"
        aria-label={props.ariaLabel ?? props.label}
        disabled={props.disabled}
        onClick={props.onClick}
        class={`${NEW_BUTTON} disabled:opacity-50`}
      >
        <CreateIcon class="size-5.5 shrink-0" />
        <span>{props.label}</span>
      </button>
    </div>
  );
}
