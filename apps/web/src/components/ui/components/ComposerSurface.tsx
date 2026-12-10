import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { splitProps } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { cn } from '../utils/classname';
import { Surface, type SurfaceProps } from './Surface';

type ComposerPanelProps = Omit<SurfaceProps, 'depth' | 'hideBorder'>;

function ComposerPanel(props: ComposerPanelProps) {
  const [local, rest] = splitProps(props, ['class']);
  return (
    <Surface
      {...rest}
      class={cn('touch:rounded-3xl touch:island touch:bg-chrome', local.class)}
      // Glass draws its own 1px rim; a Surface border would inset that rim
      // and create a second outline around the composer.
      hideBorder
      depth={isTouchDevice() ? 3 : 2}
      solid
    />
  );
}

/**
 * Shared composer chrome. Use `as="div"` to style an existing card or layout
 * root without adding Surface sizing, clipping, depth, or touch styling.
 * `card` draws a card on it (the sidebar promo card and the Quew task card
 * share it): the composer chrome on desktop, a plain bordered card on touch.
 */
export function ComposerSurface(
  props: ComposerPanelProps & {
    as?: 'div';
    card?: boolean;
  }
) {
  const [local, rest] = splitProps(props, ['as', 'card', 'class']);
  return (
    <Dynamic
      component={local.as ?? ComposerPanel}
      {...rest}
      class={cn(
        // Light mode keeps the composer's wide halo: a fine outline alone
        // vanishes against near-white content.
        !isTouchDevice() &&
          'rounded-[28px] border-0 bg-composer text-composer-ink glass-input light-mode:composer-shadow',
        local.card &&
          isTouchDevice() &&
          'rounded-xl border border-edge-muted bg-control',
        local.class
      )}
    />
  );
}
