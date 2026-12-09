import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SharePanel } from './SharePanel';

afterEach(cleanup);

// A tab that is not open is display:none (the `hidden` class), still mounted.
const isShown = (name: string) =>
  !screen.getByRole('tabpanel', { name }).classList.contains('hidden');

const tabs = () => [
  { value: 'share', label: 'Share', content: () => <p>send form</p> },
  { value: 'people', label: 'People', content: () => <p>who has access</p> },
  {
    value: 'link',
    label: 'Link',
    content: () => <button type="button">Copy Link</button>,
  },
];

describe('SharePanel', () => {
  it('is a real tab list: each tab names its panel and the open one is selected', () => {
    render(() => <SharePanel title="Share" tabs={tabs()} />);
    expect(screen.getByRole('tablist', { name: 'Share options' })).toBeTruthy();
    const tab = screen.getByRole('tab', { name: 'Link' });
    expect(
      screen.getByRole('tab', { name: 'Share' }).getAttribute('aria-selected')
    ).toBe('true');
    expect(tab.getAttribute('aria-selected')).toBe('false');
    const panel = screen.getByRole('tabpanel', { name: 'Link' });
    expect(tab.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(tab.id);
  });

  it('moves between tabs with the arrow keys, Home and End', () => {
    render(() => <SharePanel title="Share" tabs={tabs()} />);
    const strip = screen.getByRole('tablist');
    const press = (key: string) =>
      fireEvent.keyDown(document.activeElement ?? strip, { key });
    screen.getByRole('tab', { name: 'Share' }).focus();
    press('ArrowRight');
    expect(isShown('People')).toBe(true);
    expect(document.activeElement).toBe(
      screen.getByRole('tab', { name: 'People' })
    );
    press('End');
    expect(isShown('Link')).toBe(true);
    press('ArrowRight');
    expect(isShown('Share')).toBe(true);
    press('ArrowLeft');
    expect(isShown('Link')).toBe(true);
    press('Home');
    expect(isShown('Share')).toBe(true);
  });

  it('is one panel: a title row, a tab strip and the open tab', () => {
    render(() => (
      <SharePanel title={<span>Share: Agenda</span>} tabs={tabs()} />
    ));
    expect(screen.getByText('Share: Agenda')).toBeTruthy();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Share',
      'People',
      'Link',
    ]);
  });

  it('opens on the first tab and shows only that tab', () => {
    render(() => <SharePanel title="Share" tabs={tabs()} />);
    expect(isShown('Share')).toBe(true);
    expect(isShown('Link')).toBe(false);
    expect(isShown('People')).toBe(false);
  });

  it('puts Copy Link in the Link tab', () => {
    render(() => <SharePanel title="Share" tabs={tabs()} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Link' }));
    expect(isShown('Link')).toBe(true);
    expect(isShown('Share')).toBe(false);
    expect(
      within(screen.getByRole('tabpanel', { name: 'Link' })).getByRole(
        'button',
        { name: 'Copy Link' }
      )
    ).toBeTruthy();
  });

  it('keeps a tab mounted when you leave it, so a half-typed invite survives', () => {
    render(() => (
      <SharePanel
        title="Share"
        tabs={[
          {
            value: 'share',
            label: 'Share',
            content: () => <input aria-label="To" />,
          },
          { value: 'link', label: 'Link', content: () => <p>link</p> },
        ]}
      />
    ));
    const input = screen.getByLabelText('To') as HTMLInputElement;
    input.value = 'ada@example.com';
    fireEvent.click(screen.getByRole('tab', { name: 'Link' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Share' }));
    expect((screen.getByLabelText('To') as HTMLInputElement).value).toBe(
      'ada@example.com'
    );
  });

  it('opens on the tab it is told to and reports changes', () => {
    const onChange = vi.fn();
    render(() => (
      <SharePanel
        title="Share"
        tabs={tabs()}
        value="people"
        onChange={onChange}
      />
    ));
    expect(screen.getByText('who has access')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Link' }));
    expect(onChange).toHaveBeenCalledWith('link');
  });

  it('does not rebuild an open tab when something else on the panel changes', () => {
    const [label, setLabel] = createSignal('People');
    const [offered, setOffered] = createSignal(true);
    render(() => (
      <SharePanel
        title="Share"
        tabs={[
          {
            value: 'share',
            label: 'Share',
            content: () => <input aria-label="To" />,
          },
          { value: 'people', label, show: offered, content: () => <p>who</p> },
        ]}
      />
    ));
    const before = screen.getByLabelText('To');
    setLabel('Owner');
    setOffered(false);
    setOffered(true);
    expect(screen.getByLabelText('To')).toBe(before);
    expect(screen.getByRole('tab', { name: 'Owner' })).toBeTruthy();
  });

  it('drops a tab that has nothing to show', () => {
    const [offered, setOffered] = createSignal(false);
    render(() => (
      <SharePanel
        title="Share"
        tabs={[
          { value: 'share', label: 'Share', content: () => <p>a</p> },
          {
            value: 'link',
            label: 'Link',
            show: offered,
            content: () => <p>b</p>,
          },
        ]}
      />
    ));
    expect(screen.queryByRole('tab', { name: 'Link' })).toBeNull();
    setOffered(true);
    expect(screen.getByRole('tab', { name: 'Link' })).toBeTruthy();
  });

  it('with a single tab shows no tab strip', () => {
    render(() => (
      <SharePanel
        title="Share"
        tabs={[{ value: 'share', label: 'Share', content: () => <p>only</p> }]}
      />
    ));
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByText('only')).toBeTruthy();
  });

  it('uses dark app tokens, not hardcoded light colours', () => {
    const { container } = render(() => (
      <SharePanel title="Share" tabs={tabs()} />
    ));
    const html = container.innerHTML;
    expect(html).toMatch(/bg-dialog|bg-menu|bg-panel/);
    expect(html).not.toMatch(/bg-white|text-black|#fff|#ffffff|bg-\[#/i);
  });
});
