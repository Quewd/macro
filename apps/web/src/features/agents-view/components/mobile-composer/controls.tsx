import { t } from '@app/lib/i18n';
import { createResizeObserver } from '@solid-primitives/resize-observer';
import { createSignal, type ParentProps, Show } from 'solid-js';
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
 * once it opens. A press acts on its button and keeps the pill at rest:
 * focusing the button would expand the pill and unmount it before the click. */
export function MobileComposerRestActions(props: ParentProps) {
  const state = useMobileComposer();
  const [element, setElement] = createSignal<HTMLDivElement>();
  // The resting editor reserves exactly this width, so a draft stops short.
  createResizeObserver(element, (_, node) =>
    state.setRestActionsWidth(node.getBoundingClientRect().width)
  );
  return (
    <Show when={state.collapsed()}>
      <div
        ref={setElement}
        data-composer-rest-actions
        class="absolute top-1/2 right-1.5 z-10 flex -translate-y-1/2 items-center gap-1"
        role="group"
        aria-label={t('dictation.voiceAndSend')}
        onPointerDown={(event) => event.preventDefault()}
        onMouseDown={(event) => event.preventDefault()}
      >
        {props.children}
      </div>
    </Show>
  );
}
