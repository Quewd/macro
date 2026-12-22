import type { EntityData } from '@app/features/entity/types/entity';
import { describe, expect, it } from 'vitest';
import { searchRecentName } from './search-recent';

const entity = (fields: Record<string, unknown>) =>
  ({ id: 'x', name: '', ...fields }) as unknown as EntityData;

describe('search recent names', () => {
  it('keeps a real name', () => {
    expect(searchRecentName(entity({ type: 'document', name: 'Plan' }))).toBe(
      'Plan'
    );
  });

  it('names an unnamed item by its own key per kind', () => {
    expect(searchRecentName(entity({ type: 'document' }))).toBe(
      'Untitled document'
    );
    expect(
      searchRecentName(entity({ type: 'document', subType: { type: 'task' } }))
    ).toBe('Untitled task');
    expect(searchRecentName(entity({ type: 'crm_contact' }))).toBe(
      'Unnamed contact'
    );
    expect(searchRecentName(entity({ type: 'team' }))).toBe('Untitled item');
  });
});
