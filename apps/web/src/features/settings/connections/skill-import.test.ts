import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseSkillMarkdown, readZip, skillsFromFiles } from './skill-import';

describe('parseSkillMarkdown', () => {
  it('reads name and description from front matter', () => {
    expect(
      parseSkillMarkdown(
        '---\nname: release-notes\ndescription: "Use when drafting release notes"\n---\n# Steps\nWrite them.',
        'folder'
      )
    ).toEqual({
      name: 'release-notes',
      description: 'Use when drafting release notes',
      markdown: '# Steps\nWrite them.',
    });
  });

  it('folds a multi-line description and adds "Use when" when missing', () => {
    const draft = parseSkillMarkdown(
      '---\nname: a\ndescription: >\n  Drafts release notes\n  from commits\n---\nbody',
      'x'
    );
    expect(draft.description).toBe(
      'Use when drafts release notes from commits'
    );
  });

  it('falls back to the folder name and first heading with no front matter', () => {
    expect(parseSkillMarkdown('# Weekly report\nDo it.', 'reports')).toEqual({
      name: 'reports',
      description: 'Use when weekly report',
      markdown: '# Weekly report\nDo it.',
    });
  });
});

describe('skillsFromFiles', () => {
  it('names each SKILL.md by its folder and skips empty and duplicate ones', () => {
    const skills = skillsFromFiles([
      {
        path: 'vault/a/SKILL.md',
        text: '---\ndescription: Use when A\n---\nA body',
      },
      { path: 'vault/b/SKILL.md', text: 'B body' },
      { path: 'vault/b/references/notes.md', text: 'not a skill' },
      { path: 'vault/c/SKILL.md', text: '   ' },
      { path: 'other/a/SKILL.md', text: 'dupe' },
    ]);
    expect(skills.map((skill) => skill.name)).toEqual(['a', 'b']);
  });

  it('names a SKILL.md picked without its folder by its heading, not "SKILL"', () => {
    const skills = skillsFromFiles([
      { path: 'SKILL.md', text: '# Triage inbox\nSort it.' },
      { path: 'SKILL.md', text: '# Weekly report\nSummarize.' },
    ]);
    expect(skills.map((skill) => skill.name)).toEqual([
      'Triage inbox',
      'Weekly report',
    ]);
  });

  it('treats loose markdown files as skills only when no SKILL.md exists', () => {
    expect(
      skillsFromFiles([{ path: 'prompt-one.md', text: 'Do one thing.' }]).map(
        (skill) => skill.name
      )
    ).toEqual(['prompt-one']);
  });
});

describe('readZip', () => {
  it('reads markdown from an archive, ignoring macOS metadata', () => {
    const bytes = zipSync({
      'vault/a/SKILL.md': strToU8('A body'),
      '__MACOSX/vault/a/._SKILL.md': strToU8('junk'),
      'vault/a/logo.png': strToU8('png'),
    });
    expect(readZip(bytes).map((file) => file.path)).toEqual([
      'vault/a/SKILL.md',
    ]);
  });
});
