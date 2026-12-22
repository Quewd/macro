import { SYSTEM_PROPERTY_IDS } from '@property/constants';
import { describe, expect, it } from 'vitest';
import { usesLegacyCreate } from './legacy-create';

describe("must not break: legacy's create sheet never hides what is saved", () => {
  it('opens only where it is asked for', () => {
    expect(usesLegacyCreate({ legacyCreate: true }, false)).toBe(true);
    expect(usesLegacyCreate({ reminder: true }, false)).toBe(true);
    // Every other caller (client records, project pages, board columns,
    // channels, chat, the Launcher with a page's context) asks for nothing.
    expect(usesLegacyCreate({}, false)).toBe(false);
  });

  it('gives way to any context the person would not see', () => {
    const asked = { legacyCreate: true };
    // A template keeps its own fields.
    expect(usesLegacyCreate(asked, true)).toBe(false);
    // A project page, a subtask's parent, a link back to the source.
    expect(usesLegacyCreate({ ...asked, initialProjectId: 'p1' }, false)).toBe(
      false
    );
    expect(
      usesLegacyCreate(
        { ...asked, createTask: async () => undefined as never },
        false
      )
    ).toBe(false);
    expect(
      usesLegacyCreate(
        { ...asked, linkInSource: { label: 'Link', insert: () => {} } },
        false
      )
    ).toBe(false);
    // A board column's or client record's preset status, project or contact.
    expect(
      usesLegacyCreate(
        {
          ...asked,
          composerContext: {
            key: 'column',
            initialPropertyValues: {
              [SYSTEM_PROPERTY_IDS.STATUS]: [] as never,
            },
          },
        },
        false
      )
    ).toBe(false);
    expect(
      usesLegacyCreate(
        {
          ...asked,
          composerContext: {
            key: 'c',
            visiblePropertyIds: [SYSTEM_PROPERTY_IDS.PROJECT],
          },
        },
        false
      )
    ).toBe(false);
  });

  it('keeps presets it shows: Assign and Delivery time', () => {
    expect(
      usesLegacyCreate(
        {
          reminder: true,
          composerContext: {
            key: 'reminder',
            visiblePropertyIds: [
              SYSTEM_PROPERTY_IDS.ASSIGNEES,
              SYSTEM_PROPERTY_IDS.DUE_DATE,
            ],
          },
        },
        false
      )
    ).toBe(true);
  });
});
