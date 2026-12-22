import { describe, expect, it } from 'vitest';
import {
  afterDecision,
  decisionsOpen,
  guestStatus,
  shareView,
} from './share-model';

const file = (name: string, mime: string | null) => ({
  name,
  mime,
  url: `https://media.example.com/${name}`,
});

describe('/share/<token>', () => {
  it('plays the first video and lists every file', () => {
    const view = shareView({
      title: 'Spring cut',
      scope: 'project',
      files: [
        file('notes.pdf', 'application/pdf'),
        file('cut.mp4', 'video/mp4'),
        file('still.jpg', 'image/jpeg'),
      ],
    });
    expect(view.title).toBe('Spring cut');
    expect(view.main?.name).toBe('cut.mp4');
    expect(view.main?.kind).toBe('video');
    expect(view.files.map((f) => f.kind)).toEqual([
      'document',
      'video',
      'image',
    ]);
  });

  it('shows an image when there is no video, and nothing to play for documents only', () => {
    expect(
      shareView({
        title: '',
        scope: 'folder',
        files: [file('a.png', 'image/png')],
      }).main?.kind
    ).toBe('image');
    expect(
      shareView({
        title: '',
        scope: 'folder',
        files: [file('a.pdf', 'application/pdf')],
      }).main
    ).toBeNull();
  });

  it('carries the guest state of a link the owner sent, and none for an old link', () => {
    const files = [file('a.mp4', 'video/mp4')];
    expect(shareView({ title: '', scope: 'file', files }).guest).toBeNull();
    expect(
      shareView({
        title: '',
        scope: 'file',
        files,
        guest: { approved: true, approvedBy: 'Dana' },
      }).guest
    ).toEqual({ approved: true, approvedBy: 'Dana' });
  });

  it('names the link after its first file when it has no title', () => {
    expect(
      shareView({
        title: '',
        scope: 'task',
        files: [file('cut.mp4', 'video/mp4')],
      }).title
    ).toBe('cut.mp4');
  });
});

describe('client link decisions', () => {
  it('approval wins over earlier revision requests and closes decisions', () => {
    const status = guestStatus({
      approved: true,
      approvedBy: 'Dana',
      approvalNote: 'ship it',
      revisions: { name: 'Dana', note: 'louder', at: 1 },
      revisionRounds: 2,
    });
    expect(status).toEqual({ kind: 'approved', by: 'Dana', note: 'ship it' });
    expect(decisionsOpen(status)).toBe(false);
  });

  it('shows the newest revision request with its round, still open', () => {
    const status = guestStatus({
      approved: false,
      approvedBy: null,
      revisions: { name: 'Dana', note: 'logo bigger', at: 1 },
      revisionRounds: 2,
    });
    expect(status).toEqual({
      kind: 'revisions',
      by: 'Dana',
      note: 'logo bigger',
      round: 2,
    });
    expect(decisionsOpen(status)).toBe(true);
  });

  it('a link from an older server is simply open', () => {
    expect(guestStatus({ approved: false, approvedBy: null })).toEqual({
      kind: 'open',
    });
  });

  it('counts rounds and never reopens an approval', () => {
    const one = afterDecision(
      { kind: 'open' },
      { kind: 'revisions', name: 'Dana', note: 'a' }
    );
    expect(one).toMatchObject({ kind: 'revisions', round: 1 });
    const two = afterDecision(one, {
      kind: 'revisions',
      name: 'Dana',
      note: 'b',
    });
    expect(two).toMatchObject({ kind: 'revisions', round: 2, note: 'b' });
    const done = afterDecision(two, {
      kind: 'approved',
      name: 'Eve',
      note: '',
    });
    expect(done).toEqual({ kind: 'approved', by: 'Eve', note: null });
    expect(
      afterDecision(done, { kind: 'revisions', name: 'X', note: 'c' })
    ).toEqual(done);
  });
});
