import HeadphonesIcon from '@icon/system/regular/headphones.svg';
import TextTIcon from '@icon/system/regular/text-t.svg';
import type { JSX } from 'solid-js';
import type { DriveMediaAlbum } from '../../core/drive-media-albums';

/** The icon a Media tile shows when it has no picture: the audio and text
 * icons the sidebar uses for those albums, else the file's own kind icon. */
export function AlbumGlyph(props: {
  album: DriveMediaAlbum;
  kindIcon: JSX.Element;
}) {
  return props.album === 'audio' ? (
    <HeadphonesIcon class="size-full" aria-hidden="true" />
  ) : props.album === 'text' ? (
    <TextTIcon class="size-full" aria-hidden="true" />
  ) : (
    props.kindIcon
  );
}

/** Audio and Text tiles badge their own file type (MP3, TXT, MD), not DOC. */
export function albumBadge(
  album: DriveMediaAlbum,
  fileType: string | undefined,
  kindBadge: string
): string {
  return (album === 'audio' || album === 'text') &&
    fileType &&
    fileType.length <= 6
    ? fileType.toUpperCase()
    : kindBadge;
}
