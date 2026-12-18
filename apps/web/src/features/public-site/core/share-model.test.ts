import { describe, expect, it } from 'vitest';
import { shareView } from './share-model';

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
