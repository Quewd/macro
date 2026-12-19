import { cleanup, render, screen } from '@solidjs/testing-library';
import { afterEach, describe, expect, it } from 'vitest';
import { setComposerMode } from '../primitives/workspace-mode';
import { ComposerModeTitle } from './ComposerModeItems';

afterEach(() => {
  cleanup();
  setComposerMode('chat');
});

describe('ComposerModeTitle', () => {
  it('names the page, not the mode, so phone Home is not called Chat', () => {
    render(() => <ComposerModeTitle title="Home" />);
    const trigger = document.querySelector('[data-composer-mode-title]');
    expect(trigger?.textContent).toBe('Home');
    expect(screen.queryByText('Chat')).toBeNull();
  });

  it('adds the mode when Code is in use', () => {
    setComposerMode('code');
    render(() => <ComposerModeTitle title="Home" />);
    const trigger = document.querySelector('[data-composer-mode-title]');
    expect(trigger?.textContent).toBe('Home · Code');
  });
});
