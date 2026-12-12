/**
 * The service posters' art, copied from quewd.com (marketplace/service-posters,
 * version 8) into V2's own build, so Explore's offers never load from the old app.
 */
const FILES = import.meta.glob<string>('./posters/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** The built address of `posters/<name>.webp`, or null when V2 has no such file. */
export function posterFile(name: string): string | null {
  return FILES[`./posters/${name}.webp`] ?? null;
}

const AVATARS = import.meta.glob<string>('./avatars/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** The built address of a creator's `avatars/<name>.jpg`, or null. */
export function avatarFile(name: string): string | null {
  return AVATARS[`./avatars/${name}.jpg`] ?? null;
}
