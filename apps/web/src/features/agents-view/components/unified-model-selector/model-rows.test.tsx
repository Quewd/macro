import { fireEvent, render, screen } from '@solidjs/testing-library';
import { describe, expect, it, vi } from 'vitest';
import { ModelRows } from './model-rows';

describe('ModelRows', () => {
  it('a locked row asks for an upgrade and never picks the model', () => {
    const onPick = vi.fn();
    const onLocked = vi.fn();
    render(() => (
      <ModelRows
        models={[
          { id: 'google/gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
          {
            id: 'anthropic/claude-sonnet-5-5',
            label: 'Sonnet 5.5',
            locked: true,
          },
        ]}
        onPick={onPick}
        onLocked={onLocked}
      />
    ));
    fireEvent.click(screen.getByText('Sonnet 5.5'));
    expect(onLocked).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Gemini 4 Hydrogen'));
    expect(onPick).toHaveBeenCalledWith('google/gemini-4-hydrogen');
  });
});
