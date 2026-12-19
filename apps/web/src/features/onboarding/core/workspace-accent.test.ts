import { expect, it } from 'vitest';
import {
  DEFAULT_WORKSPACE_ACCENT,
  WORKSPACE_ACCENTS,
  workspaceAccentNamed,
} from './workspace-accent';

it('offers no gold or violet accent: Quewd is the blue ramp', () => {
  const colors = WORKSPACE_ACCENTS.map((accent) => accent.color.toLowerCase());
  expect(colors).not.toContain('#f4c65c');
  expect(colors).not.toContain('#b8a1ed');
  expect(WORKSPACE_ACCENTS.map((accent) => accent.name)).not.toContain('Amber');
  expect(WORKSPACE_ACCENTS.map((accent) => accent.name)).not.toContain('Lilac');
});

it('sends a saved gold or violet choice back to Quewd blue', () => {
  expect(workspaceAccentNamed('Amber')).toEqual(DEFAULT_WORKSPACE_ACCENT);
  expect(workspaceAccentNamed('Lilac')).toEqual(DEFAULT_WORKSPACE_ACCENT);
  expect(DEFAULT_WORKSPACE_ACCENT.color).toBe('#089DEF');
});
