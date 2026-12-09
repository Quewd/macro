import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { EmailProviderDialog } from './ProviderDialog';

// jsdom has no scrollTo; the dialog's scroll lock calls it when it closes.
beforeAll(() => vi.stubGlobal('scrollTo', () => {}));
afterEach(cleanup);

function openChooser() {
  const onSelect = vi.fn();
  render(() => (
    <EmailProviderDialog
      open
      onOpenChange={() => {}}
      onSelect={onSelect}
      outlookAvailable
    />
  ));
  return onSelect;
}

describe('EmailProviderDialog', () => {
  it('starts the Gmail flow from the Gmail row', () => {
    const onSelect = openChooser();
    fireEvent.click(screen.getByRole('button', { name: 'Gmail' }));
    expect(onSelect.mock.calls).toEqual([['GMAIL']]);
  });

  it('starts the Outlook flow from the Microsoft row', () => {
    const onSelect = openChooser();
    fireEvent.click(
      screen.getByRole('button', { name: 'Outlook / Microsoft 365' })
    );
    expect(onSelect.mock.calls).toEqual([['OUTLOOK']]);
  });

  it('explains iCloud instead of starting a sign-in, with nothing to fill in', () => {
    const onSelect = openChooser();
    fireEvent.click(screen.getByRole('button', { name: 'iCloud' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      screen.getByRole('dialog', { name: 'Connect iCloud Mail' })
    ).toBeTruthy();
    expect(screen.getByText(/can't connect iCloud Mail yet/)).toBeTruthy();
    expect(screen.queryAllByRole('textbox')).toEqual([]);
    expect(document.querySelector('input')).toBeNull();
  });

  it('returns from the iCloud explanation to the providers', () => {
    const onSelect = openChooser();
    fireEvent.click(screen.getByRole('button', { name: 'iCloud' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Choose another provider' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Gmail' }));
    expect(onSelect.mock.calls).toEqual([['GMAIL']]);
  });
});
