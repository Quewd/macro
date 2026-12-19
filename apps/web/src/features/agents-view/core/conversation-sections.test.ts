import { describe, expect, it } from 'vitest';
import {
  acceptSuggestion,
  applyAssignments,
  createSection,
  EMPTY_SECTIONS,
  findNewConversation,
  MAX_SECTIONS,
  organizeCandidates,
  parseOrganizeReply,
  parseSectionsDocument,
  placeConversation,
  removeSection,
  renameSection,
  sectionConversations,
  sectionOf,
  setSectionSort,
  suggestedIdentities,
  titleHash,
  undoSuggestion,
} from './conversation-sections';

const row = (id: string, name: string, updated: string, created = updated) =>
  ({
    type: 'agent_session',
    id,
    name,
    updatedAt: updated,
    createdAt: created,
  }) as const;

const withSections = () => {
  let doc = createSection(EMPTY_SECTIONS, 'Client Production', 's1').doc;
  doc = createSection(doc, 'Production History', 's2').doc;
  return doc;
};

describe('sections', () => {
  it('creates, renames and removes sections, ignoring blank and clashing names', () => {
    let doc = withSections();
    expect(createSection(doc, '   ').id).toBeUndefined();
    expect(createSection(doc, 'client   production').id).toBe('s1');
    expect(renameSection(doc, 's2', 'Client Production')).toBe(doc);
    doc = renameSection(doc, 's2', 'Archive');
    expect(doc.sections.map((s) => s.name)).toEqual([
      'Client Production',
      'Archive',
    ]);
    doc = placeConversation(doc, 'agent_session:a', 's1');
    doc = removeSection(doc, 's1');
    expect(doc.sections.map((s) => s.id)).toEqual(['s2']);
    expect(doc.placements['agent_session:a']).toBeUndefined();
  });

  it('caps the number of sections', () => {
    let doc = EMPTY_SECTIONS;
    for (let i = 0; i < MAX_SECTIONS + 5; i += 1)
      doc = createSection(doc, `Section ${i}`, `id${i}`).doc;
    expect(doc.sections).toHaveLength(MAX_SECTIONS);
  });

  it('places a conversation by hand and returns it to Recent', () => {
    let doc = withSections();
    doc = placeConversation(doc, 'agent_session:a', 's2');
    expect(sectionOf(doc, 'agent_session:a')?.name).toBe('Production History');
    expect(placeConversation(doc, 'agent_session:a', 'nope')).toBe(doc);
    doc = placeConversation(doc, 'agent_session:a', null);
    expect(sectionOf(doc, 'agent_session:a')).toBeUndefined();
  });

  it('splits conversations into sections and Recent, sorted per section', () => {
    let doc = withSections();
    doc = placeConversation(doc, 'agent_session:a', 's1');
    doc = placeConversation(doc, 'agent_session:b', 's1');
    doc = placeConversation(doc, 'agent_session:c', 's2');
    const items = [
      row('a', 'Zed', '2026-01-01'),
      row('b', 'Alpha', '2026-01-03'),
      row('c', 'Gamma', '2026-01-02'),
      row('d', 'Loose', '2026-01-04'),
    ];
    const byUpdated = sectionConversations(items, doc);
    expect(byUpdated.sections.map((s) => s.items.map((i) => i.id))).toEqual([
      ['b', 'a'],
      ['c'],
    ]);
    expect(byUpdated.recent.map((i) => i.id)).toEqual(['d']);
    const byName = sectionConversations(
      items,
      setSectionSort(doc, 's1', 'name')
    );
    expect(byName.sections[0]?.items.map((i) => i.id)).toEqual(['b', 'a']);
    const byCreated = sectionConversations(
      [
        row('a', 'Zed', '2026-01-09', '2026-01-01'),
        row('b', 'Alpha', '2026-01-02', '2026-01-05'),
      ],
      setSectionSort(doc, 's1', 'created')
    );
    expect(byCreated.sections[0]?.items.map((i) => i.id)).toEqual(['b', 'a']);
  });

  it('a conversation whose section is gone shows in Recent', () => {
    const doc = {
      ...withSections(),
      placements: {
        'agent_session:a': { section: 'gone', by: 'user' as const },
      },
    };
    expect(
      sectionConversations([row('a', 'A', '2026-01-01')], doc).recent
    ).toHaveLength(1);
  });
});

describe('the document from the server', () => {
  it('reads a valid document and drops what does not belong', () => {
    const doc = parseSectionsDocument({
      version: 1,
      sections: [
        { id: 's1', name: ' Work ', sort: 'name', collapsed: true },
        { id: 's1', name: 'Dup' },
        { id: 's3', name: '' },
        'junk',
      ],
      placements: {
        'chat:a': { section: 's1', by: 'user' },
        'chat:b': { section: 'missing', by: 'auto' },
        'chat:c': { section: null, by: 'user' },
        'chat:d': 4,
      },
      classified: { 'chat:a': 'x', 'chat:z': 3 },
    });
    expect(doc.sections).toEqual([
      { id: 's1', name: 'Work', sort: 'name', collapsed: true },
    ]);
    expect(Object.keys(doc.placements).sort()).toEqual(['chat:a', 'chat:c']);
    expect(doc.classified).toEqual({ 'chat:a': 'x' });
  });

  it('treats anything else as empty', () => {
    expect(parseSectionsDocument(null)).toBe(EMPTY_SECTIONS);
    expect(parseSectionsDocument({ version: 2 })).toBe(EMPTY_SECTIONS);
  });
});

describe('auto-organize', () => {
  const read = [
    { identity: 'agent_session:a', title: 'Invoice for Acme' },
    { identity: 'agent_session:b', title: 'Acme logo' },
    { identity: 'agent_session:c', title: 'Acme call notes' },
    { identity: 'agent_session:d', title: 'Dinner ideas' },
  ];

  it('reads only titled threads the user has not placed and not yet read', () => {
    let doc = placeConversation(EMPTY_SECTIONS, 'agent_session:a', null);
    doc = {
      ...doc,
      classified: { 'agent_session:b': titleHash('Acme logo') },
    };
    const found = organizeCandidates(
      [
        row('a', 'Invoice for Acme', 'x'),
        row('b', 'Acme logo', 'x'),
        row('c', 'Acme call notes', 'x'),
        row('e', '  ', 'x'),
      ],
      doc
    );
    expect(found.map((c) => c.identity)).toEqual(['agent_session:c']);
    const renamed = organizeCandidates([row('b', 'Acme brand', 'x')], doc);
    expect(renamed.map((c) => c.identity)).toEqual(['agent_session:b']);
  });

  it('parses the reply by position and ignores nonsense', () => {
    const reply =
      'ok {"assignments":[{"id":"0","section":"Acme"},{"id":"1","section":" Acme "},{"id":"3","section":null},{"id":"9","section":"x"},{"id":"0","section":"Dup"}]} done';
    expect(parseOrganizeReply(reply, read)).toEqual([
      { identity: 'agent_session:a', section: 'Acme' },
      { identity: 'agent_session:b', section: 'Acme' },
      { identity: 'agent_session:d', section: null },
    ]);
    expect(parseOrganizeReply('no json', read)).toEqual([]);
    expect(parseOrganizeReply('{"assignments":4}', read)).toEqual([]);
  });

  it('places into an existing section as a suggestion', () => {
    const doc = withSections();
    const next = applyAssignments(
      doc,
      read,
      [{ identity: 'agent_session:a', section: 'client production' }],
      () => 'new'
    );
    expect(next.placements['agent_session:a']).toEqual({
      section: 's1',
      by: 'auto',
      suggested: true,
    });
    expect(suggestedIdentities(next)).toEqual(['agent_session:a']);
    expect(next.classified['agent_session:d']).toBe(titleHash('Dinner ideas'));
  });

  it('makes a new section only when three threads share it', () => {
    const three = applyAssignments(
      EMPTY_SECTIONS,
      read,
      [
        { identity: 'agent_session:a', section: 'Acme' },
        { identity: 'agent_session:b', section: 'Acme' },
        { identity: 'agent_session:c', section: 'Acme' },
        { identity: 'agent_session:d', section: null },
      ],
      () => 'acme'
    );
    expect(three.sections.map((s) => s.name)).toEqual(['Acme']);
    expect(Object.keys(three.placements)).toHaveLength(3);
    expect(three.placements['agent_session:d']).toBeUndefined();

    const two = applyAssignments(
      EMPTY_SECTIONS,
      read,
      [
        { identity: 'agent_session:a', section: 'Acme' },
        { identity: 'agent_session:b', section: 'Acme' },
      ],
      () => 'acme'
    );
    expect(two.sections).toEqual([]);
    expect(two.placements).toEqual({});
  });

  it('never moves a thread the user placed', () => {
    const doc = placeConversation(withSections(), 'agent_session:a', 's2');
    const next = applyAssignments(doc, read, [
      { identity: 'agent_session:a', section: 'Client Production' },
    ]);
    expect(next.placements['agent_session:a']).toEqual({
      section: 's2',
      by: 'user',
    });
  });

  it("keep makes a suggestion the user's; undo returns it to Recent for good", () => {
    const doc = applyAssignments(withSections(), read, [
      { identity: 'agent_session:a', section: 'Client Production' },
      { identity: 'agent_session:b', section: 'Client Production' },
    ]);
    const kept = acceptSuggestion(doc, 'agent_session:a');
    expect(kept.placements['agent_session:a']).toEqual({
      section: 's1',
      by: 'user',
    });
    const undone = undoSuggestion(doc, 'agent_session:b');
    expect(undone.placements['agent_session:b']).toEqual({
      section: null,
      by: 'user',
    });
    // A later pass leaves it alone.
    const again = applyAssignments(undone, read, [
      { identity: 'agent_session:b', section: 'Client Production' },
    ]);
    expect(again.placements['agent_session:b']?.section).toBeNull();
    expect(organizeCandidates([row('b', 'Acme logo', 'x')], undone)).toEqual(
      []
    );
  });
});

describe('new chat in a section', () => {
  const doc = withSections();
  const items = [
    row('old', 'Old', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
    row('new', 'New', '2026-01-02T12:00:10Z', '2026-01-02T12:00:10Z'),
  ];
  const since = new Date('2026-01-02T12:00:00Z').getTime();

  it('finds the chat created after the click, not the ones that were there', () => {
    const known = new Set(['agent_session:old']);
    expect(findNewConversation(items, known, since, doc)?.id).toBe('new');
    expect(
      findNewConversation(
        items,
        new Set(['agent_session:old']),
        since + 60_000,
        doc
      )
    ).toBeUndefined();
  });

  it('leaves a chat that is already placed alone', () => {
    const placed = placeConversation(doc, 'agent_session:new', 's1');
    expect(
      findNewConversation(items, new Set(['agent_session:old']), since, placed)
    ).toBeUndefined();
  });
});
