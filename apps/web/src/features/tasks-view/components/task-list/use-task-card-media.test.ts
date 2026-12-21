import type { EntityReference } from '@service-properties/generated/schemas/entityReference';
import { createRoot, createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';
import {
  firstTaskCardMedia,
  type TaskCardMediaCandidate,
  type TaskCardMediaDeps,
  useTaskCardMedia,
} from './use-task-card-media';

const doc = (id: string): EntityReference => ({
  entity_id: id,
  entity_type: 'DOCUMENT',
});

/** Previews answered at once; each signed URL resolves when the test says. */
function fakeReads(files: Record<string, Omit<TaskCardMediaCandidate, 'id'>>) {
  const signed: string[] = [];
  const deps: TaskCardMediaDeps = {
    preview: (id) => () => ({
      id,
      ...(files[id] ?? { loading: true, accessible: false }),
    }),
    signedUrl: async (id) => {
      signed.push(id);
      return `https://files.test/${id}`;
    },
  };
  return { deps, signed };
}

describe('firstTaskCardMedia', () => {
  it('picks the first image or video in link order', () => {
    expect(
      firstTaskCardMedia([
        { id: 'a', loading: false, accessible: true, fileType: 'pdf' },
        { id: 'b', loading: false, accessible: true, fileType: 'mp4' },
        { id: 'c', loading: false, accessible: true, fileType: 'png' },
      ])
    ).toEqual({ id: 'b', kind: 'video' });
  });

  it('skips files the viewer cannot open', () => {
    expect(
      firstTaskCardMedia([
        { id: 'a', loading: false, accessible: false },
        { id: 'b', loading: false, accessible: true, fileType: 'jpg' },
      ])
    ).toEqual({ id: 'b', kind: 'image' });
  });

  it('waits while an earlier link is still loading', () => {
    expect(
      firstTaskCardMedia([
        { id: 'a', loading: true, accessible: false },
        { id: 'b', loading: false, accessible: true, fileType: 'jpg' },
      ])
    ).toBeUndefined();
  });

  it('has nothing for no links or no media', () => {
    expect(firstTaskCardMedia([])).toBeUndefined();
    expect(
      firstTaskCardMedia([
        { id: 'a', loading: false, accessible: true, fileType: 'md' },
      ])
    ).toBeUndefined();
  });
});

describe('useTaskCardMedia', () => {
  it('signs only the first linked image', async () => {
    const { deps, signed } = fakeReads({
      pdf: { loading: false, accessible: true, fileType: 'pdf' },
      png: { loading: false, accessible: true, fileType: 'png' },
    });
    const media = createRoot(() =>
      useTaskCardMedia(() => [doc('pdf'), doc('png')], deps)
    );
    expect(media.kind()).toBe('image');
    await deps.signedUrl('settle');
    expect(media.url()).toBe('https://files.test/png');
    expect(signed).toEqual(['png', 'settle']);
  });

  it('shows nothing when no linked file is a picture', () => {
    const { deps, signed } = fakeReads({
      pdf: { loading: false, accessible: true, fileType: 'pdf' },
    });
    const media = createRoot(() => useTaskCardMedia(() => [doc('pdf')], deps));
    expect(media.kind()).toBeUndefined();
    expect(media.url()).toBeUndefined();
    expect(signed).toEqual([]);
  });

  it('ignores links that are not files and follows link changes', async () => {
    const { deps } = fakeReads({
      vid: { loading: false, accessible: true, fileType: 'mov' },
    });
    const [refs, setRefs] = createSignal<EntityReference[]>([
      { entity_id: 'chan', entity_type: 'CHANNEL' },
    ]);
    const media = createRoot(() => useTaskCardMedia(refs, deps));
    expect(media.url()).toBeUndefined();
    setRefs([doc('vid')]);
    expect(media.kind()).toBe('video');
    await deps.signedUrl('settle');
    expect(media.url()).toBe('https://files.test/vid');
  });
});
