import { isMobileWeb } from '@core/mobile/isMobileWeb';
import { isNativeMobilePlatform } from '@core/mobile/isNativeMobilePlatform';
import {
  composerKeyboardInset,
  keyboardBottomInset,
} from '@core/mobile/keyboardInset';
import {
  restingKeyboardGap,
  virtualKeyboardVisible,
} from '@core/mobile/virtualKeyboard';
import { isEditableInput } from '@core/util/isEditableInput';
import { isPlatform } from '@core/util/platform';
import { autoUpdate } from '@floating-ui/dom';
import { createElementSize } from '@solid-primitives/resize-observer';
import { cn, Layer } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  Show,
} from 'solid-js';
import { MobileWebMenuState } from '../mobile-web-menu-state';
import { FLOAT_REGIONS, FloatRegions } from './float-region-state';

/**
 * The mobile bottom-chrome host: an ordered stack of floating regions
 * (`accessory`, live `call`, then `dock`) anchored to the layout bottom.
 * Positioned `absolute` (not `fixed`) so the --dvh squish from
 * useAppSquishHandlers lifts the whole stack above the virtual keyboard.
 *
 * Publishes its height as `--mobile-content-inset-bottom` on <html> for content that
 * needs bottom clearance. Empty regions collapse (`empty:hidden`), so the
 * variable tracks what is actually visible.
 */
export function FloatRegionHost(props: {
  navigationEdge?: 'left' | 'right' | 'bottom';
}) {
  const [hostRef, setHostRef] = createSignal<HTMLDivElement>();
  const size = createElementSize(hostRef);
  const [accessoryBounds, setAccessoryBounds] = createSignal<{
    anchor: HTMLElement;
    left: number;
    width: number;
  }>();
  const measureAccessory = () => {
    const host = hostRef();
    const anchor = FloatRegions.anchor('accessory');
    if (!host || !anchor) return;
    const hostBounds = host.getBoundingClientRect();
    const paneBounds = anchor.getBoundingClientRect();
    const left = Math.max(hostBounds.left, paneBounds.left);
    const right = Math.min(hostBounds.right, paneBounds.right);
    setAccessoryBounds({
      anchor,
      left: left - hostBounds.left,
      width: Math.max(0, right - left),
    });
  };
  createEffect(
    on(
      [
        hostRef,
        () => FloatRegions.anchor('accessory'),
        () => props.navigationEdge,
      ],
      ([host, anchor]) => {
        if (!host || !anchor) return;
        // Pane swaps and sidebar animations can move a pane without resizing it.
        onCleanup(
          autoUpdate(anchor, host, measureAccessory, { animationFrame: true })
        );
      }
    )
  );
  const accessoryStyle = () => {
    const bounds = accessoryBounds();
    if (!bounds || bounds.anchor !== FloatRegions.anchor('accessory')) return;
    return { 'margin-left': `${bounds.left}px`, width: `${bounds.width}px` };
  };

  createEffect(() => {
    const height = size.height ?? 0;
    FloatRegions.setHostHeight(height);
    document.documentElement.style.setProperty(
      '--mobile-content-inset-bottom',
      `${height}px`
    );
  });
  onCleanup(() => {
    FloatRegions.setHostHeight(0);
    document.documentElement.style.removeProperty(
      '--mobile-content-inset-bottom'
    );
  });

  // Phone website: ride above the on-screen keyboard by the part of the
  // layout the visual viewport no longer shows (browsers that overlay the
  // keyboard instead of resizing the page), counted from the shared resting
  // gap (useAppSquishHandlers learns it), so that gap never lifts anything.
  const [coveredInset, setCoveredInset] = createSignal(0);
  const [editing, setEditing] = createSignal(false);
  const keyboardInset = createMemo<number>(
    (lifted) =>
      composerKeyboardInset({
        inset: coveredInset(),
        restingInset: restingKeyboardGap(),
        editing: editing(),
        lifted,
      }),
    0
  );
  createEffect(() => {
    const host = hostRef();
    const viewport = window.visualViewport;
    if (!host || !viewport || !isMobileWeb()) return;
    const sync = () => {
      const container = host.offsetParent ?? document.documentElement;
      setCoveredInset(
        keyboardBottomInset(container.getBoundingClientRect().bottom, viewport)
      );
      setEditing(isEditableInput(document.activeElement) === true);
    };
    sync();
    viewport.addEventListener('resize', sync);
    viewport.addEventListener('scroll', sync);
    document.addEventListener('focusin', sync);
    document.addEventListener('focusout', sync);
    onCleanup(() => {
      viewport.removeEventListener('resize', sync);
      viewport.removeEventListener('scroll', sync);
      document.removeEventListener('focusin', sync);
      document.removeEventListener('focusout', sync);
    });
  });
  // The phone website's menu covers the page; nothing floats over it.
  const hiddenByMenu = () => isMobileWeb() && MobileWebMenuState.open();

  return (
    <Layer depth={3}>
      <div
        ref={setHostRef}
        inert={hiddenByMenu()}
        aria-hidden={hiddenByMenu() || undefined}
        style={{
          bottom: `${keyboardInset()}px`,
          left: `calc(var(--safe-left, 0px) + ${props.navigationEdge === 'left' ? 'var(--native-navigation-content-inset, calc(var(--mobile-chrome-button-size) + 2 * var(--mobile-chrome-gutter)))' : '0px'})`,
          right: `calc(var(--safe-right, 0px) + ${props.navigationEdge === 'right' ? 'var(--native-navigation-content-inset, calc(var(--mobile-chrome-button-size) + 2 * var(--mobile-chrome-gutter)))' : '0px'})`,
        }}
        class={cn(
          // The stack's own spacing rides the px --mobile-chrome-* vars
          // (see index.css): chrome must not track the OS text-size setting.
          // Only the chrome pins itself — accessory contributions (compose /
          // reply bars) keep rem sizing.
          'pointer-events-none absolute inset-x-0 bottom-0 z-mobile-nav-bar flex flex-col gap-(--mobile-chrome-gutter) pb-(--mobile-chrome-gutter)',
          isNativeMobilePlatform() &&
            (props.navigationEdge === 'left' || props.navigationEdge === 'right'
              ? 'pb-[max(var(--mobile-chrome-gutter),var(--safe-bottom,0px))]'
              : 'pb-[max(28px,var(--safe-bottom,0px))]'),
          isPlatform('android') &&
            'pb-[calc(var(--safe-bottom,0px)+var(--mobile-chrome-gutter))]',
          // Phone website (viewport-fit=cover): sit just above the home
          // indicator bar itself (it ends 13px up), not above its whole safe
          // area, so the composer is at the bottom (Eric 2026-12-21). Above
          // the keyboard the indicator is covered and the gutter is enough.
          isMobileWeb() &&
            !virtualKeyboardVisible() &&
            keyboardInset() === 0 &&
            'pb-[max(var(--mobile-chrome-gutter),calc(var(--safe-bottom,0px)-14px))]',
          virtualKeyboardVisible() && 'pb-(--mobile-chrome-gutter)',
          hiddenByMenu() && 'invisible'
        )}
      >
        {/* Messages end at the message box: none show through the strip below
            it (Eric's iPhone, 2026-12-21). */}
        <Show when={isMobileWeb() && (size.height ?? 0) > 0}>
          <Layer depth={0}>
            <div
              aria-hidden="true"
              data-composer-foot=""
              class="absolute inset-x-0 bottom-0 -z-1 h-[calc(max(var(--mobile-chrome-gutter),var(--safe-bottom,0px)-14px)+1.5rem)] bg-linear-to-t from-surface from-60% to-transparent"
            />
          </Layer>
        </Show>
        <For each={FLOAT_REGIONS}>
          {(region) => (
            <div
              data-float-region={region}
              ref={(el) => FloatRegions.setMount(region, el)}
              class={cn(
                'flex w-full flex-col empty:hidden',
                // Solid's Portal adds a wrapper between this slot and the dock.
                region === 'dock' &&
                  props.navigationEdge !== 'bottom' &&
                  props.navigationEdge !== undefined &&
                  '[&>div]:h-full [&>div]:min-h-0'
              )}
              style={
                region === 'accessory'
                  ? accessoryStyle()
                  : region === 'dock' &&
                      (props.navigationEdge === 'left' ||
                        props.navigationEdge === 'right')
                    ? {
                        position: 'fixed',
                        top: 'var(--native-navigation-top, calc(var(--safe-top, 0px) + var(--mobile-chrome-gutter)))',
                        bottom:
                          'var(--native-navigation-bottom, calc(var(--safe-bottom, 0px) + var(--mobile-chrome-gutter)))',
                        left:
                          props.navigationEdge === 'left'
                            ? 'var(--native-navigation-left, calc(var(--safe-left, 0px) + var(--mobile-chrome-gutter)))'
                            : undefined,
                        right:
                          props.navigationEdge === 'right'
                            ? 'var(--native-navigation-right, calc(var(--safe-right, 0px) + var(--mobile-chrome-gutter)))'
                            : undefined,
                        width: 'var(--mobile-chrome-button-size)',
                        'justify-content': 'flex-end',
                      }
                    : undefined
              }
            />
          )}
        </For>
      </div>
    </Layer>
  );
}
