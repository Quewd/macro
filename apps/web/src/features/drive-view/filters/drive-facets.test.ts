import { describe, expect, it } from 'vitest';
import {
  DRIVE_FACETS,
  type DriveFacetEntity,
  driveSearchFileTypes,
} from './drive-facets';

const typeOptions = () => {
  const facet = DRIVE_FACETS.find((f) => f.id === 'type');
  if (!facet || typeof facet.options === 'function')
    throw new Error('type facet has static options');
  return facet.options;
};
const option = (id: string) => {
  const found = typeOptions().find((o) => o.id === id);
  if (!found) throw new Error(`missing type option ${id}`);
  return found;
};
const matches = (id: string, entity: DriveFacetEntity) => {
  const predicate = option(id).predicate;
  if (!predicate) throw new Error(`option ${id} has no predicate`);
  return predicate(entity, {} as never);
};
const dfOf = (id: string) => {
  const clause = option(id).clause;
  if (!clause || typeof clause === 'function') throw new Error('static clause');
  return clause.df;
};
const doc = (
  fileType: string | undefined,
  subType?: string | null
): DriveFacetEntity =>
  ({
    type: 'document',
    id: 'd',
    name: 'n',
    fileType,
    subType: subType ? { type: subType } : undefined,
  }) as never;

describe('Audio type facet', () => {
  it('is a type option backed by the backend audio association', () => {
    expect(dfOf('file-audio')).toEqual({
      field: 'fileAssoc',
      value: 'assoc:audio',
    });
  });

  it('matches every audio extension, in any case', () => {
    for (const ext of [
      'mp3',
      'wav',
      'ogg',
      'flac',
      'aac',
      'm4a',
      'wma',
      'mid',
      'midi',
      'MP3',
      'Wav',
    ])
      expect(matches('file-audio', doc(ext)), ext).toBe(true);
  });

  it('does not match video, images, documents, or an untyped file', () => {
    for (const ext of ['mp4', 'mov', 'png', 'pdf', 'docx', 'txt', undefined])
      expect(matches('file-audio', doc(ext)), String(ext)).toBe(false);
  });

  it('does not match a non-document entity', () => {
    expect(
      matches('file-audio', { type: 'project', fileType: 'mp3' } as never)
    ).toBe(false);
  });
});

describe('Text type facet', () => {
  it('matches plain text, markdown files, and plain markdown documents', () => {
    expect(matches('file-text', doc('txt'))).toBe(true);
    expect(matches('file-text', doc('TXT'))).toBe(true);
    expect(matches('file-text', doc('markdown'))).toBe(true);
    expect(matches('file-text', doc('md'))).toBe(true);
  });

  it('leaves tasks, snippets and skills out even though they are markdown', () => {
    for (const sub of ['task', 'snippet', 'skill'])
      expect(matches('file-text', doc('md', sub)), sub).toBe(false);
  });

  it('keeps PDF, Word and other documents where they are', () => {
    for (const ext of ['pdf', 'docx', 'doc', 'rtf', 'odt', 'epub', 'xlsx'])
      expect(matches('file-text', doc(ext)), ext).toBe(false);
  });

  it('keeps data and code files in Code, not Text', () => {
    for (const ext of ['csv', 'tsv', 'json', 'log', 'ts', 'py', 'html'])
      expect(matches('file-text', doc(ext)), ext).toBe(false);
  });

  it('does not match an untyped file or media', () => {
    for (const ext of [undefined, '', 'mp3', 'mp4', 'png'])
      expect(matches('file-text', doc(ext)), String(ext)).toBe(false);
  });

  it('queries txt, markdown and md-without-a-subtype', () => {
    const df = JSON.stringify(dfOf('file-text'));
    expect(df).toContain('"txt"');
    expect(df).toContain('"markdown"');
    expect(df).toContain('"md"');
    expect(df).toContain('"task"');
    expect(df).not.toContain('pdf');
    expect(df).not.toContain('docx');
  });
});

describe('type facet search file types', () => {
  it('maps Audio and Text to a safe extension superset', () => {
    expect(driveSearchFileTypes(['file-audio'])).toEqual(
      expect.arrayContaining(['mp3', 'wav', 'flac'])
    );
    expect(driveSearchFileTypes(['file-text'])).toEqual(
      expect.arrayContaining(['txt', 'md', 'markdown'])
    );
  });

  it('does not let Audio or Text leak into Images or Videos', () => {
    expect(driveSearchFileTypes(['file-image'])).not.toContain('mp3');
    expect(driveSearchFileTypes(['file-video'])).not.toContain('mp3');
  });
});
