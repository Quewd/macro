import { navSectionOf } from '@components/app/sidebar-next/nav-map';
import { describe, expect, it } from 'vitest';
import { driveHostedContent } from './drive-hosted-content';

const TASK = { type: 'task', id: 'task-1' };

describe('driveHostedContent', () => {
  it('keeps a task opened from the Quew list a task page, so Quew stays lit', () => {
    const content = driveHostedContent(TASK, {
      allowDocuments: true,
      referredFrom: 'tasks',
    });
    expect(content).toBeUndefined();
    expect(navSectionOf(TASK.type)).toBe('quew');
  });

  it('still hosts a task opened from Assets inside Drive', () => {
    const content = driveHostedContent(TASK, {
      allowDocuments: true,
      referredFrom: 'documents',
    });
    expect(content).toMatchObject({ type: 'component', id: 'documents' });
  });

  it('still hosts documents opened from the Quew list inside Drive', () => {
    expect(
      driveHostedContent(
        { type: 'md', id: 'doc-1' },
        { allowDocuments: true, referredFrom: 'tasks' }
      )
    ).toMatchObject({ type: 'component', id: 'documents' });
  });
});
