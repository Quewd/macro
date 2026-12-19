import { describeToolCall } from '@app/features/block-agent/state/tool-approval-wording';
import { describe, expect, it } from 'vitest';
import create from './create';
import drive from './drive';
import entityActions from './entity-actions';

// Quewd shares like a drive: a file or folder with a person. Copy that only
// describes things never says team, teammates or workspace.
const TEAM_WORDS = /\bteam(s|mates?)?\b|\bworkspace\b/i;

const texts = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(texts)
      : [];

describe('copy without team or workspace wording', () => {
  it('the Create menu describes things by group, project or person', () => {
    const copy = texts(create).filter((text) => TEAM_WORDS.test(text));
    // Task templates still share with the account's team, which exists.
    expect(copy).toEqual(['Share with team', 'Team']);
  });

  it('Shared and project deletion say where things are, not a workspace', () => {
    expect(drive.emptySharedDescription).not.toMatch(TEAM_WORDS);
    expect(
      texts(entityActions.deleteProjectsDescription).join(' ')
    ).not.toMatch(TEAM_WORDS);
  });

  it('agent approvals name Quewd, not a workspace', () => {
    const quewd = { slug: 'macro', name: 'Quewd' };
    for (const tool of ['ContentSearch', 'CreateDocument', 'DeleteTag']) {
      const words = describeToolCall(quewd, tool, 'your');
      expect(words).toContain('your Quewd');
      expect(words).not.toMatch(TEAM_WORDS);
    }
  });
});
