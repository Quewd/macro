import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { afterEach, expect, it } from 'vitest';
import { IQMascotPicker } from './IQMascotPicker';
import { DEFAULT_MASCOT, type Mascot } from './mascot';

afterEach(cleanup);

it('builds iQ from every choice in Eric’s panel', () => {
  const [mascot, setMascot] = createSignal<Mascot>(DEFAULT_MASCOT);
  const view = render(() => (
    <IQMascotPicker
      mascot={mascot()}
      onChange={(change) => setMascot({ ...mascot(), ...change })}
    />
  ));
  const drawn = () => view.container.querySelector('svg[data-iq-mascot]')!;
  const uses = () =>
    [...drawn().querySelectorAll('use')].map((u) => u.getAttribute('href'));

  fireEvent.click(screen.getByRole('button', { name: 'Phantom' }));
  expect(drawn().getAttribute('data-iq-mascot')).toBe('P');
  expect(uses()).toContain('#q9headP');

  fireEvent.click(screen.getByRole('button', { name: 'Floating' }));
  expect(drawn().getAttribute('data-iq-form')).toBe('float');

  fireEvent.click(screen.getByRole('button', { name: 'Cap' }));
  fireEvent.click(screen.getByRole('button', { name: 'Shades' }));
  expect(uses()).toEqual(expect.arrayContaining(['#acc_cap', '#acc_shades']));
  fireEvent.click(screen.getByRole('button', { name: 'Cap' }));
  expect(uses()).not.toContain('#acc_cap');

  fireEvent.click(screen.getByRole('button', { name: 'Panda' }));
  expect(uses()).toContain('#an_panda_f_P');

  fireEvent.click(screen.getByRole('button', { name: 'Party' }));
  expect(uses()).toContain('#em23l');
  expect(mascot()).toEqual({
    character: 'P',
    form: 'float',
    face: 23,
    gear: ['shades'],
    animal: 'panda',
  });
  // 4 characters, 4 forms, 5 gear, 11 animals, 39 faces.
  expect(view.container.querySelectorAll('[data-iq-face-tile]').length).toBe(
    39
  );
});

it('leaves the title to the dialog header (no second title in the preview)', () => {
  render(() => <IQMascotPicker mascot={DEFAULT_MASCOT} onChange={() => {}} />);
  expect(screen.queryByText('Customize iQ')).toBeNull();
});
