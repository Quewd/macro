import { type ParentProps, Show } from 'solid-js';
import { useMobileComposer } from './context';
export function MobileComposerControls(props: ParentProps) {
  const state = useMobileComposer();
  return (
    <div
      data-composer-controls
      class="phone-composer-controls flex h-9 w-full shrink-0 items-center gap-1"
      inert={state.collapsed()}
      aria-hidden={state.collapsed()}
    >
      {props.children}
    </div>
  );
}

/** The mic and end button on the resting pill; the controls row takes over
 * once it opens. Presses here act on the button, not open the composer. */
export function MobileComposerRestActions(props: ParentProps) {
  const state = useMobileComposer();
  return (
    <Show when={state.collapsed()}>
      <div
        data-composer-rest-actions
        class="absolute top-1/2 right-1.5 z-10 flex -translate-y-1/2 items-center gap-1"
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {props.children}
      </div>
    </Show>
  );
}
