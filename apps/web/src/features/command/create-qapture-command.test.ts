import { expect, it, vi } from 'vitest';
import { createQaptureCommand } from './create-qapture-command';

it('closes the create menu, then shows the recorder options', () => {
  const calls: string[] = [];
  const command = createQaptureCommand({
    close: vi.fn(() => calls.push('close')),
    open: vi.fn(() => calls.push('open')),
  });

  expect(command.keyDownHandler?.(new KeyboardEvent('keydown'))).toBe(true);

  expect(calls).toEqual(['close', 'open']);
});

it('is listed as Qapture and found by the words people would type', () => {
  const command = createQaptureCommand({ close: () => {}, open: () => {} });
  expect(command.label).toBe('Qapture');
  expect(command.keywords).toEqual(
    expect.arrayContaining(['record', 'screen', 'qapture'])
  );
});
