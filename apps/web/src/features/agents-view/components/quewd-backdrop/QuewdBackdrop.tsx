import { PRESS_EVENT, type PressEventDetail } from '@core/util/pressFeedback';
import { onCleanup, onMount } from 'solid-js';
import { createBackdrop } from './backdrop-controller';
import { findPane, fitToPane } from './pane-fit';

/**
 * Faint grey cell field behind every page but Explore (Eric's "desktop explore"
 * artifact background). Cells drift, glow Quewd blue near the pointer or finger, and
 * ripple outward from a pressed button. Paints nothing in the light theme, pauses while
 * the tab is hidden, and is one still frame under reduced motion.
 *
 * `cover="parent"` fills the positioned parent (a split's body); the default fills the
 * nearest scrolling pane around a narrow centred column.
 */
export function QuewdBackdrop(props: { cover?: 'pane' | 'parent' } = {}) {
  let canvas!: HTMLCanvasElement;

  onMount(() => {
    // Environments without these browser APIs (jsdom, very old webviews) just get no backdrop.
    if (
      typeof ResizeObserver === 'undefined' ||
      typeof matchMedia !== 'function'
    )
      return;
    const backdrop = createBackdrop(canvas, {
      requestFrame: (cb) => requestAnimationFrame(cb),
      cancelFrame: (id) => cancelAnimationFrame(id),
      now: () => performance.now(),
      prefersReducedMotion: () =>
        matchMedia('(prefers-reduced-motion: reduce)').matches,
      tabHidden: () => document.hidden,
      lightTheme: () => document.documentElement.dataset.themeLight === 'true',
    });

    // The Home column is narrow and centred; the backdrop belongs to the whole pane around it.
    const host = canvas.parentElement ?? canvas;
    const pane = props.cover === 'parent' ? host : findPane(canvas);
    const layout = () => {
      const p = pane.getBoundingClientRect();
      const h = host.getBoundingClientRect();
      const fit = fitToPane(
        {
          left: p.left,
          top: p.top,
          width: pane.clientWidth,
          height: pane.clientHeight,
        },
        { left: h.left, top: h.top, width: h.width, height: h.height }
      );
      canvas.style.left = `${fit.left}px`;
      canvas.style.top = `${fit.top}px`;
      canvas.style.width = `${fit.width}px`;
      canvas.style.height = `${fit.height}px`;
    };
    const paintBackground = () => {
      // Quewd black behind the cells; the light theme keeps its own panel colour.
      canvas.style.backgroundColor =
        document.documentElement.dataset.themeLight === 'true'
          ? 'transparent'
          : '#121212';
    };
    const size = () => {
      layout();
      const box = canvas.getBoundingClientRect();
      backdrop.resize(box.width, box.height, window.devicePixelRatio || 1);
    };
    const local = (clientX: number, clientY: number) => {
      const box = canvas.getBoundingClientRect();
      return { x: clientX - box.left, y: clientY - box.top };
    };
    const onPointer = (e: PointerEvent) =>
      backdrop.setPointer(local(e.clientX, e.clientY));
    const onTouch = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) backdrop.setPointer(local(t.clientX, t.clientY));
    };
    const onLeave = () => backdrop.setPointer(null);
    // A touch scroll ends with pointercancel + pointerleave while the finger is still down:
    // only a mouse leaving the page clears the glow; touch ends on touchend/touchcancel.
    const onMouseLeave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') backdrop.setPointer(null);
    };
    // pointerleave does not bubble to document, so also watch pointerout: a null relatedTarget
    // means the mouse left the window.
    const onMouseOut = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.relatedTarget === null)
        backdrop.setPointer(null);
    };
    const onScroll = (e: Event) => {
      const el = e.target;
      if (!(el instanceof Element) || !el.contains(canvas)) return;
      layout(); // keep the canvas pinned to the pane while its content scrolls under it
      backdrop.setScrollTop(el.scrollTop);
    };
    const onPress = (e: Event) => {
      const r = (e as CustomEvent<PressEventDetail>).detail;
      const box = canvas.getBoundingClientRect();
      backdrop.addRipple(
        {
          left: r.left - box.left,
          right: r.right - box.left,
          top: r.top - box.top,
          bottom: r.bottom - box.top,
        },
        r.kind
      );
    };
    const refresh = () => {
      paintBackground();
      backdrop.refresh();
    };
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const theme = new MutationObserver(refresh);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme-light'],
    });
    const resizer = new ResizeObserver(size);
    resizer.observe(pane);
    resizer.observe(host);

    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('pointerdown', onPointer, { passive: true });
    window.addEventListener('touchstart', onTouch, { passive: true });
    window.addEventListener('touchmove', onTouch, { passive: true });
    window.addEventListener('touchend', onLeave, { passive: true });
    window.addEventListener('touchcancel', onLeave, { passive: true });
    document.documentElement.addEventListener('pointerleave', onMouseLeave);
    document.addEventListener('pointerout', onMouseOut);
    window.addEventListener('scroll', onScroll, {
      capture: true,
      passive: true,
    });
    window.addEventListener(PRESS_EVENT, onPress);
    document.addEventListener('visibilitychange', refresh);
    motion.addEventListener('change', refresh);

    size();
    refresh();
    // Read by browser checks: cost of the last painted frame and whether the loop is running.
    const probe = !import.meta.env.DEV
      ? 0
      : window.setInterval(() => {
          canvas.dataset.frameMs = String(backdrop.lastFrameMs());
          canvas.dataset.running = String(backdrop.isRunning());
        }, 500);

    onCleanup(() => {
      window.clearInterval(probe);
      backdrop.dispose();
      resizer.disconnect();
      theme.disconnect();
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('touchstart', onTouch);
      window.removeEventListener('touchmove', onTouch);
      window.removeEventListener('touchend', onLeave);
      window.removeEventListener('touchcancel', onLeave);
      document.documentElement.removeEventListener(
        'pointerleave',
        onMouseLeave
      );
      document.removeEventListener('pointerout', onMouseOut);
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener(PRESS_EVENT, onPress);
      document.removeEventListener('visibilitychange', refresh);
      motion.removeEventListener('change', refresh);
    });
  });

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      data-quewd-backdrop
      style={{
        position: 'absolute',
        left: '0',
        top: '0',
        width: '100%',
        height: '100%',
        'pointer-events': 'none',
        'z-index': '-1',
      }}
    />
  );
}
