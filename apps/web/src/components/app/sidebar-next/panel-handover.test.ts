/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPanelHandover, hasPanelRows } from './panel-handover';

const frame = () =>
  new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const page = (text: string) => {
  const element = document.createElement('div');
  element.textContent = text;
  return element;
};

vi.stubGlobal('matchMedia', () => ({ matches: false }));

function setup(maxMs = 10_000) {
  const slot = document.createElement('div');
  const layer = document.createElement('div');
  layer.animate = vi.fn(
    () => ({ finished: Promise.resolve(), cancel: vi.fn() }) as never
  );
  document.body.append(slot, layer);
  const stop = createPanelHandover({
    slot,
    layer,
    hasContent: hasPanelRows,
    settleFrames: 2,
    maxMs,
    fadeMs: 0,
  });
  return { slot, layer, stop };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('createPanelHandover', () => {
  it('keeps the last page on screen until the next one has rows', async () => {
    const { slot, layer, stop } = setup();
    const last = page('Last page');
    slot.append(last);
    await frame();
    last.remove();
    await frame();
    expect(layer.textContent).toBe('Last page');
    await frame();
    await frame();
    await frame();
    expect(layer.textContent).toBe('Last page');
    slot.append(page('Next page'));
    await vi.waitFor(() => expect(layer.textContent).toBe(''));
    expect(slot.textContent).toBe('Next page');
    stop();
  });

  it('does not count a loading skeleton as rows', () => {
    const loading = page('Loading');
    loading.innerHTML = '<i class="skeleton-shimmer"></i>Loading';
    expect(hasPanelRows(loading)).toBe(false);
    expect(hasPanelRows(page('Row'))).toBe(true);
  });

  it('lets go of the last page when the next never loads', async () => {
    const { slot, layer, stop } = setup(40);
    const last = page('Last page');
    slot.append(last);
    await frame();
    last.remove();
    await frame();
    expect(layer.textContent).toBe('Last page');
    await vi.waitFor(() => expect(layer.textContent).toBe(''));
    stop();
  });
});
